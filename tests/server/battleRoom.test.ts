/**
 * Phase 1 integration test (docs/MULTIPLAYER.md → Verification). Proves the
 * server pipe end-to-end WITHOUT a browser, using @colyseus/testing: boot the
 * BattleRoom in-process, join as a client, and assert that
 *   1. the room replicates a populated battle (AI backfill — both fleets present),
 *   2. a joining human takes an AI seat on their faction (the isAI honesty flag),
 *   3. the shared sim actually advances on the server (launches clear → playing,
 *      ships move),
 *   4. client InputState replays into that seat's Ship over the wire (the
 *      NetworkController seam — the human ship turns under held input),
 *   5. a protocol-version mismatch is rejected.
 *
 * The pure NetworkController → Ship seam is unit-proven separately in
 * tests/sim/networkController.test.ts; here we prove the NETWORK transport
 * carries the input to that seam.
 *
 * This is the doorstep the [human] two-tab acceptance test stands on.
 */

import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import { boot, ColyseusTestServer } from "@colyseus/testing";
import { createGameServer } from "../../server/src/createGameServer";

import {
  BATTLE_ROOM,
  PROTOCOL_VERSION,
  FACTION_FULL,
  RATE_LIMITED,
  MSG,
  NEUTRAL_INPUT,
  GameConfig,
  type JoinOptions,
  type InputMessage,
  type EventsMessage,
} from "../../shared/src/index";
import { BattleRoom, DEFAULT_FRONTIER_POLICY } from "../../server/src/rooms/BattleRoom";
import { FrontierStore } from "../../server/src/frontier/FrontierStore";
import { ConnectionGuard } from "../../server/src/security/ConnectionGuard";

/** Expected total fleet size = both factions' configured fleet counts. */
const fleetCount = (f: "humans" | "machines"): number =>
  GameConfig.fleets[f].fleet.reduce((n, e) => n + e.count, 0);
const TOTAL_SHIPS = fleetCount("humans") + fleetCount("machines");

const TEST_TIMEOUT = 30_000;

const joinOpts = (over: Partial<JoinOptions> = {}): JoinOptions => ({
  protocolVersion: PROTOCOL_VERSION,
  faction: "humans",
  shipType: "spitfire",
  pilotName: "",
  // Pin the arena + AI skill level: a "random" board (midline rocks, storm
  // zaps, concealment nebulas over the test's fixed drag points) would make
  // these sims flaky. NOTE: onCreate reads the CREATE options, not a joiner's
  // — the pins only hold because every colyseus.createRoom in this file
  // passes joinOpts() too (creating with {} rolled a random map for years).
  mapSelection: "openVoid",
  difficulty: "medium",
  ...over,
});

/** Shortest signed angle from a to b (radians), wrap-safe. */
const angleDelta = (a: number, b: number): number =>
  Math.atan2(Math.sin(b - a), Math.cos(b - a));

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/** Poll `cond` until true or the cap elapses (real timers; the sim runs on them). */
async function waitUntil(cond: () => boolean, capMs = 15_000): Promise<boolean> {
  const t0 = Date.now();
  while (!cond() && Date.now() - t0 < capMs) await sleep(25);
  return cond();
}

let colyseus: ColyseusTestServer;
let frontierStore: FrontierStore;

const TEST_FRONTIER_POLICY = { minDurationMs: 0, requireHumanInput: false };

beforeAll(async () => {
  colyseus = await boot(
    createGameServer(
      {
        recordVictory: (result) => frontierStore.recordVictory(result),
        snapshot: () => frontierStore.snapshot(),
      },
      {
        // High test ceilings so multi-client loopback tests (e.g. faction-full
        // seating all 7 humans from 127.0.0.1) stay fast; dedicated tests below
        // exercise the strict production policy and rate limits explicitly.
        guard: { maxJoinsPerWindow: 200, maxConcurrentPerIp: 32, maxFrontierRequestsPerWindow: 200 },
        frontierPolicy: TEST_FRONTIER_POLICY,
        featuredSector: "theCrossfire",
      },
    ),
  );
});

afterAll(async () => {
  await colyseus.shutdown();
  frontierStore?.close();
  BattleRoom.frontierStore = undefined;
  BattleRoom.liveRegistry = undefined;
  BattleRoom.connectionGuard = undefined;
  BattleRoom.frontierPolicy = DEFAULT_FRONTIER_POLICY;
});

beforeEach(async () => {
  await colyseus.cleanup();
  frontierStore?.close();
  frontierStore = new FrontierStore(":memory:");
  BattleRoom.frontierStore = frontierStore;
  BattleRoom.liveRegistry?.clear();
  BattleRoom.connectionGuard?.reset();
  BattleRoom.frontierPolicy = { ...TEST_FRONTIER_POLICY };
});

describe("BattleRoom integration", () => {
  it("serves public totals and refuses client-written victories", async () => {
    const response = await colyseus.http.get("/frontier");
    expect(response.data.sectors).toHaveLength(7);
    expect(response.headers["access-control-allow-origin"]).toBe("*");
    await expect(colyseus.http.post("/frontier", { body: { winner: "humans", sectorId: "theEye" } })).rejects.toBeDefined();
    expect(frontierStore.snapshot().sectors.every((s) => s.humans + s.machines === 0)).toBe(true);
  });

  it("matches the requested sector, reuses its room, and fixes online difficulty", async () => {
    const belt = await colyseus.sdk.joinOrCreate(BATTLE_ROOM, joinOpts({ mapSelection: "asteroidBelt", difficulty: "easy" }));
    const eye = await colyseus.sdk.joinOrCreate(BATTLE_ROOM, joinOpts({ mapSelection: "theEye", difficulty: "hard" }));
    const friend = await colyseus.sdk.joinOrCreate(BATTLE_ROOM, joinOpts({ mapSelection: "asteroidBelt" }));
    expect(belt.roomId).not.toBe(eye.roomId);
    expect(friend.roomId).toBe(belt.roomId);
    const eyeRoom = colyseus.getRoomById<BattleRoom>(eye.roomId);
    const beltRoom = colyseus.getRoomById<BattleRoom>(belt.roomId);
    expect(eyeRoom.state.mapId).toBe("theEye");
    expect(beltRoom.state.mapId).toBe("asteroidBelt");
    expect(eyeRoom.state.difficulty).toBe("medium");
    expect(beltRoom.state.difficulty).toBe("medium");
    // Invite joins deliberately inherit the actual room, not the invitee's stale selection.
    const invite = await colyseus.sdk.joinById(eye.roomId, joinOpts({ mapSelection: "nebulaVeil" }));
    expect(invite.roomId).toBe(eye.roomId);
    await Promise.all([belt.leave(), eye.leave(), friend.leave(), invite.leave()]);
  });

  it("does not score an unwitnessed AI-only battle", async () => {
    const room = await colyseus.createRoom(BATTLE_ROOM, joinOpts());
    const inner = room as unknown as { sim: { motherships: { machines: { takeDamage(n: number): void } } } };
    inner.sim.motherships.machines.takeDamage(1e9);
    expect(await waitUntil(() => room.state.phase === "ended")).toBe(true);
    expect(room.state.frontierResult).toBe("not_counted");
    expect(frontierStore.snapshot().sectors.every((s) => s.humans + s.machines === 0)).toBe(true);
  });

  it("credits a Novari victory to the actual sector, not an invitee's stale selection", async () => {
    const room = await colyseus.createRoom(BATTLE_ROOM, joinOpts({ mapSelection: "theEye" }));
    const client = await colyseus.connectTo(room, joinOpts({ mapSelection: "nebulaVeil", faction: "machines", shipType: "wraith" }));
    client.send(MSG.ready, {});
    expect(await waitUntil(() => (room as unknown as { pilotReady: boolean }).pilotReady)).toBe(true);
    const inner = room as unknown as { sim: { motherships: { humans: { takeDamage(n: number): void } } } };
    inner.sim.motherships.humans.takeDamage(1e9);
    expect(await waitUntil(() => room.state.phase === "ended")).toBe(true);
    expect(room.state.frontierResult).toBe("saved");
    expect(frontierStore.snapshot().sectors.find((s) => s.id === "theEye")?.machines).toBe(1);
    expect(frontierStore.snapshot().sectors.find((s) => s.id === "nebulaVeil")?.machines).toBe(0);
    await client.leave();
  });

  it("reports a database failure without crashing or claiming the result was saved", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    BattleRoom.frontierStore = { snapshot: () => frontierStore.snapshot(), recordVictory: () => { throw new Error("disk unavailable"); } };
    try {
      const room = await colyseus.createRoom(BATTLE_ROOM, joinOpts({ mapSelection: "nebulaVeil" }));
      const client = await colyseus.connectTo(room, joinOpts());
      client.send(MSG.ready, {});
      expect(await waitUntil(() => (room as unknown as { pilotReady: boolean }).pilotReady)).toBe(true);
      const inner = room as unknown as { sim: { motherships: { machines: { takeDamage(n: number): void } } } };
      inner.sim.motherships.machines.takeDamage(1e9);
      expect(await waitUntil(() => room.state.phase === "ended")).toBe(true);
      expect(room.state.frontierResult).toBe("failed");
      expect(room.locked).toBe(true);
      expect(frontierStore.snapshot().sectors.every((s) => s.humans + s.machines === 0)).toBe(true);
      await client.leave();
    } finally { log.mockRestore(); }
  });
  it(
    "replicates a full AI-backfilled battle to a joining client",
    async () => {
      const room = await colyseus.createRoom(BATTLE_ROOM, joinOpts());
      const client = await colyseus.connectTo(room, joinOpts({ pilotName: "Maverick" }));
      // Wait for the first replicated patch to reach the client.
      expect(await waitUntil(() => (client.state?.ships?.size ?? 0) > 0)).toBe(true);

      // Both fleets present server-side (AI backfill)…
      expect(room.state.ships.size).toBe(TOTAL_SHIPS);
      // …but the CLIENT receives only its own faction plus tracked enemies:
      // at match start the enemy fleet sits parked at its carrier, outside
      // every human sensor (sensor-filtered replication — anti-wallhack).
      expect(client.state.ships.size).toBe(fleetCount("humans"));
      expect(
        [...client.state.ships.values()].every((s) => s.faction === "humans"),
      ).toBe(true);
      expect(client.state.humansMothership.maxHp).toBeGreaterThan(0);
      expect(client.state.machinesMothership.maxHp).toBeGreaterThan(0);

      // Pilot counts ride unfiltered root fields (the client can't count the
      // filtered map): one human seat, every other seat a bot.
      expect(await waitUntil(() => client.state.pilotHumans === 1)).toBe(true);
      expect(client.state.pilotBots).toBe(TOTAL_SHIPS - 1);

      // The joining human took exactly one AI seat on humans, of the requested
      // type; every other seat stays AI (the honesty flag).
      const humanSeats = [...room.state.ships.values()].filter(
        (s) => s.faction === "humans" && !s.isAI,
      );
      expect(humanSeats).toHaveLength(1);
      expect(humanSeats[0].shipType).toBe("spitfire");
      expect([...room.state.ships.values()].filter((s) => !s.isAI)).toHaveLength(1);

      // Callsigns: the human seat wears the typed pilot name; every AI seat
      // carries a generated designation (nobody flies anonymous).
      expect(humanSeats[0].callsign).toBe("Maverick");
      expect(
        [...room.state.ships.values()].every((s) => s.callsign !== ""),
      ).toBe(true);
      const humanSeatId = humanSeats[0].id;

      await client.leave();
      // The seat hands back to AI and resumes its generated callsign — the
      // departed human's name must not linger on a bot (honesty rule).
      expect(
        await waitUntil(() => {
          const s = room.state.ships.get(humanSeatId);
          return s !== undefined && s.isAI && s.callsign !== "Maverick" && s.callsign !== "";
        }),
      ).toBe(true);
    },
    TEST_TIMEOUT,
  );

  it(
    "advances the shared sim on the server (launches clear, ships move)",
    async () => {
      const room = await colyseus.createRoom(BATTLE_ROOM, joinOpts());
      const client = await colyseus.connectTo(room, joinOpts());
      // The fleets hold in their tubes until a client reports ready.
      client.send(MSG.ready, {});

      // Snapshot after the first sim tick so positions are real (not the
      // pre-sync defaults), then prove they change as the battle plays out.
      await room.waitForNextSimulationTick();
      const before = [...room.state.ships.values()].map((s) => ({ x: s.x, z: s.z }));

      // Drive sim ticks until the match leaves "launching" (proves the catapults
      // ran and time advanced).
      expect(
        await waitUntil(() => room.state.phase === "playing"),
        "match never left the launching phase",
      ).toBe(true);
      expect(room.state.tick).toBeGreaterThan(0);

      // At least one ship has moved from its launch start.
      const after = [...room.state.ships.values()].map((s) => ({ x: s.x, z: s.z }));
      const moved = after.some(
        (p, i) => Math.hypot(p.x - before[i].x, p.z - before[i].z) > 1,
      );
      expect(moved, "no ship moved after launch").toBe(true);
    },
    TEST_TIMEOUT,
  );

  it(
    "replays client input into its seat over the wire (NetworkController seam)",
    async () => {
      const room = await colyseus.createRoom(BATTLE_ROOM, joinOpts());
      const client = await colyseus.connectTo(room, joinOpts());

      // The seat this client occupies, found server-side.
      const seat = (room as unknown as { seatBySession: Map<string, { combatant: { ship: { debugInvulnerable: boolean } }; schema: { id: string } }> })
        .seatBySession.get(client.sessionId)!;
      const seatId = seat.schema.id;
      // Shield it from combat so a stray hit can't mask the input under test.
      seat.combatant.ship.debugInvulnerable = true;
      // Release the parked launch (fleets hold until a client reports ready).
      client.send(MSG.ready, {});

      // Wait until the seat clears its launch tube (the catapult suppresses the
      // controller until then).
      expect(
        await waitUntil(() => room.state.ships.get(seatId)!.launching === false),
        "seat never cleared the launch tube",
      ).toBe(true);
      expect(room.state.ships.get(seatId)!.alive).toBe(true);

      // Held rotateRight sent over the wire: the seat must turn (input reached
      // the sim through the transport + NetworkController).
      const rotBefore = room.state.ships.get(seatId)!.rotationY;
      client.send(MSG.input, {
        seq: 1,
        input: { ...NEUTRAL_INPUT, rotateRight: true },
      } satisfies InputMessage);
      for (let i = 0; i < 20; i++) await room.waitForNextSimulationTick();
      const rotAfter = room.state.ships.get(seatId)!.rotationY;
      // The applied seq must ack back through the schema (the prediction seam).
      expect(room.state.ships.get(seatId)!.lastInputSeq).toBe(1);
      expect(
        Math.abs(angleDelta(rotBefore, rotAfter)),
        "seat did not turn under held rotateRight — input did not reach the seat",
      ).toBeGreaterThan(0.1);

      await client.leave();
    },
    TEST_TIMEOUT,
  );

  it(
    "relays sim FX events to clients (Phase 2 event replication)",
    async () => {
      const room = await colyseus.createRoom(BATTLE_ROOM, joinOpts());
      const client = await colyseus.connectTo(room, joinOpts());
      const batches: EventsMessage[] = [];
      client.onMessage(MSG.events, (msg: EventsMessage) => batches.push(msg));
      // Release the parked launch (fleets hold until a client reports ready).
      client.send(MSG.ready, {});

      // The fleets catapult out after launch.mpHoldSec — every launch must
      // reach the client as a shipLaunched fact on the events channel.
      expect(
        await waitUntil(() =>
          batches.some((b) => b.events.some((e) => e.k === "shipLaunched")),
        ),
        "no shipLaunched event batch reached the client",
      ).toBe(true);

      const batch = batches.find((b) =>
        b.events.some((e) => e.k === "shipLaunched"),
      )!;
      // Batches are stamped on the sim clock (the client's FX timeline)...
      expect(batch.t).toBeGreaterThan(0);
      // ...and refer to ships by their replicated schema id.
      const launched = batch.events.find((e) => e.k === "shipLaunched")!;
      if (launched.k === "shipLaunched") {
        expect(room.state.ships.has(launched.ship)).toBe(true);
      }

      await client.leave();
    },
    TEST_TIMEOUT,
  );

  it(
    "makes a joining human the faction's formation leader (escort wing), and hands it back on leave",
    async () => {
      const room = await colyseus.createRoom(BATTLE_ROOM, joinOpts());
      const inner = room as unknown as {
        sim: { worldByFaction: Record<string, { leader: { position: unknown } | null }> };
        seatBySession: Map<string, { combatant: { ship: unknown } }>;
      };
      const aiLeader = inner.sim.worldByFaction.humans.leader;
      expect(aiLeader).not.toBeNull();

      const client = await colyseus.connectTo(room, joinOpts());
      // The human's ship now leads the wing — the commander's cover escorts
      // (and loitering hunters) station-keep on ControllerWorld.leader.
      const seat = inner.seatBySession.get(client.sessionId)!;
      expect(inner.sim.worldByFaction.humans.leader).toBe(seat.combatant.ship);
      // The other faction keeps its own AI leader.
      expect(inner.sim.worldByFaction.machines.leader).not.toBeNull();

      await client.leave();
      expect(
        await waitUntil(() => inner.sim.worldByFaction.humans.leader === aiLeader),
        "leadership never returned to the AI default after the human left",
      ).toBe(true);
    },
    TEST_TIMEOUT,
  );

  it(
    "holds a dropped seat for reconnection: AI flies it meanwhile, reclaim restores occupant + callsign + leadership",
    async () => {
      const room = await colyseus.createRoom(BATTLE_ROOM, joinOpts());
      const inner = room as unknown as {
        sim: { worldByFaction: Record<string, { leader: unknown }> };
        seatBySession: Map<string, { combatant: { ship: unknown } }>;
        seats: Array<{ schema: { id: string }; reserved: string | null }>;
      };
      const aiLeader = inner.sim.worldByFaction.humans.leader;

      const client = await colyseus.connectTo(room, joinOpts({ pilotName: "Maverick" }));
      const sessionId = client.sessionId;
      const seat = inner.seatBySession.get(sessionId)!;
      const seatId = [...room.state.ships.values()].find((s) => !s.isAI)!.id;
      expect(inner.sim.worldByFaction.humans.leader).toBe(seat.combatant.ship);

      // Drop WITHOUT consent (tab kill / wifi blip): close the socket raw.
      // The test drives the reconnect manually, so the SDK's own auto-retry
      // loop is disabled for this client.
      client.reconnection.enabled = false;
      const token = client.reconnectionToken;
      await client.leave(false);

      // The AI takes the seat immediately (match stays balanced during the
      // grace window) and the wing re-forms on its default leader…
      expect(
        await waitUntil(() => {
          const s = room.state.ships.get(seatId);
          return s !== undefined && s.isAI && s.callsign !== "Maverick";
        }),
        "seat never handed back to AI on the drop",
      ).toBe(true);
      expect(inner.sim.worldByFaction.humans.leader).toBe(aiLeader);
      // …but the seat is RESERVED: a new joiner asking for the same ship type
      // must be given a different seat while the window is open.
      const droppedSeat = inner.seats.find((s) => s.schema.id === seatId)!;
      expect(droppedSeat.reserved).toBe(sessionId);
      const other = await colyseus.connectTo(room, joinOpts({ pilotName: "Poacher" }));
      const otherSeatId = [...room.state.ships.values()].find(
        (s) => !s.isAI && s.callsign === "Poacher",
      )!.id;
      expect(otherSeatId).not.toBe(seatId);
      await other.leave(); // consented — frees that seat immediately
      expect(
        await waitUntil(() => room.state.ships.get(otherSeatId)!.isAI),
      ).toBe(true);

      // Reclaim within the window: same session resumes the SAME seat wearing
      // the pilot's name, and the escort wing re-forms on the human.
      const resumed = await colyseus.sdk.reconnect(token);
      expect(resumed.sessionId).toBe(sessionId);
      expect(
        await waitUntil(() => {
          const s = room.state.ships.get(seatId);
          return s !== undefined && !s.isAI && s.callsign === "Maverick" && s.owner === sessionId;
        }),
        "reconnection never restored the seat",
      ).toBe(true);
      expect(droppedSeat.reserved).toBeNull();
      expect(inner.sim.worldByFaction.humans.leader).toBe(seat.combatant.ship);
      expect(inner.seatBySession.get(sessionId)).toBeDefined();

      await resumed.leave();
    },
    TEST_TIMEOUT,
  );

  it(
    "locks + disposes an ended match: no new joins, no seat-holds, rematch quick-match gets a fresh room",
    async () => {
      // Shrink the post-victory linger so the disposal happens inside the
      // test (read at match end, restored below — the untouched default is
      // what production rooms use).
      const realLinger = GameConfig.net.endedRoomLingerSec;
      GameConfig.net.endedRoomLingerSec = 5;
      try {
        const room = await colyseus.createRoom(BATTLE_ROOM, joinOpts());
        const roomId = room.roomId;
        const inner = room as unknown as {
          sim: { motherships: { machines: { takeDamage(n: number): void } } };
          seats: Array<{ schema: { id: string }; reserved: string | null }>;
        };
        // Watcher idles on the end banner until the server disposes the room;
        // dropper proves post-end leaves skip the reconnection seat-hold.
        const watcher = await colyseus.connectTo(room, joinOpts({ pilotName: "Watcher" }));
        const dropper = await colyseus.connectTo(room, joinOpts({ pilotName: "Dropper" }));
        // The server's end-of-match disconnect is CONSENTED, but keep the
        // SDK's auto-retry out of the assertions either way (test gotcha).
        watcher.reconnection.enabled = false;
        dropper.reconnection.enabled = false;
        let watcherKicked = false;
        watcher.onLeave(() => (watcherKicked = true));
        watcher.send(MSG.ready, {});
        expect(await waitUntil(() => room.state.phase === "playing")).toBe(true);

        // Destroy the machines carrier: the sim declares humans the winner
        // and the room locks the moment the phase flips.
        inner.sim.motherships.machines.takeDamage(1e9);
        expect(await waitUntil(() => room.state.phase === "ended")).toBe(true);
        expect(room.state.winner).toBe("humans");
        expect(room.state.frontierResult).toBe("saved");
        expect(frontierStore.snapshot().sectors.find((s) => s.id === "openVoid")?.humans).toBe(1);
        expect(await waitUntil(() => watcher.state.frontierResult === "saved")).toBe(true);
        expect(room.locked).toBe(true);

        // A decided match accepts no new pilots: the stale invite link's
        // joinById is refused (the client degrades it to a quick match)…
        await expect(colyseus.sdk.joinById(roomId, joinOpts())).rejects.toBeDefined();
        // …and a rematch quick-match (joinOrCreate) lands in a FRESH room.
        const rematch = await colyseus.sdk.joinOrCreate(BATTLE_ROOM, joinOpts());
        expect(rematch.roomId).not.toBe(roomId);
        await rematch.leave();

        // A non-consented drop AFTER the end frees the seat immediately —
        // there is no match left to reclaim a seat into, and a held
        // reservation would only delay the disposal below.
        const dropperSeatId = [...room.state.ships.values()].find(
          (s) => s.callsign === "Dropper",
        )!.id;
        await dropper.leave(false);
        expect(
          await waitUntil(() => room.state.ships.get(dropperSeatId)!.isAI),
        ).toBe(true);
        expect(
          inner.seats.find((s) => s.schema.id === dropperSeatId)!.reserved,
        ).toBeNull();

        // The linger elapses and the room disconnects the banner-watcher.
        expect(
          await waitUntil(() => watcherKicked),
          "ended room never disposed after the linger window",
        ).toBe(true);
        expect(frontierStore.snapshot().sectors.find((s) => s.id === "openVoid")?.humans).toBe(1);
      } finally {
        GameConfig.net.endedRoomLingerSec = realLinger;
      }
    },
    TEST_TIMEOUT,
  );

  it(
    "sensor-filters enemy replication (anti-wallhack), friendlies always on the wire",
    async () => {
      const room = await colyseus.createRoom(BATTLE_ROOM, joinOpts());
      const client = await colyseus.connectTo(room, joinOpts()); // humans seat
      const inner = room as unknown as {
        seats: Array<{
          faction: string;
          occupant: string | null;
          schema: { id: string };
          combatant: {
            ship: {
              position: { set(x: number, y: number, z: number): void };
              debugInvulnerable: boolean;
              takeDamage(n: number): void;
            };
          };
        }>;
      };
      expect(await waitUntil(() => (client.state?.ships?.size ?? 0) > 0)).toBe(true);

      // Baseline: the parked enemy fleet is outside every human sensor —
      // nothing of it may reach this client's wire.
      expect(
        [...client.state.ships.values()].filter((s) => s.faction === "machines"),
      ).toHaveLength(0);

      client.send(MSG.ready, {});
      expect(await waitUntil(() => room.state.phase === "playing")).toBe(true);

      // Drag one enemy into the humans carrier's AWACS bubble (re-pinned each
      // poll against its AI): a fresh track must put it on the client's wire.
      const enemy = inner.seats.find((s) => s.faction === "machines")!;
      enemy.combatant.ship.debugInvulnerable = true; // carrier turrets fire on it here
      const enemyId = enemy.schema.id;
      expect(
        await waitUntil(() => {
          enemy.combatant.ship.position.set(200, 0, GameConfig.mothership.playerZ + 100);
          return client.state.ships.has(enemyId);
        }),
        "tracked enemy never replicated to the client",
      ).toBe(true);

      // Kill it: death drops the track instantly (the explosion is the
      // observable), and its respawn at the far carrier stays hidden — the
      // entry must LEAVE the client's map.
      enemy.combatant.ship.debugInvulnerable = false;
      enemy.combatant.ship.takeDamage(1e9);
      expect(
        await waitUntil(() => !client.state.ships.has(enemyId)),
        "dead/hidden enemy stayed on the wire",
      ).toBe(true);

      // Friendlies are never filtered: a killed humans ship stays replicated
      // (alive=false) instead of vanishing.
      const friendly = inner.seats.find(
        (s) => s.faction === "humans" && s.occupant === null,
      )!;
      friendly.combatant.ship.takeDamage(1e9);
      expect(
        await waitUntil(
          () => client.state.ships.get(friendly.schema.id)?.alive === false,
        ),
        "friendly death never replicated",
      ).toBe(true);
      expect(client.state.ships.has(friendly.schema.id)).toBe(true);

      await client.leave();
    },
    60_000,
  );

  it(
    "replicates the match scoreboard unfiltered: a bot ledger per seat, a pilot-owned row per human, kill/death tallies",
    async () => {
      const room = await colyseus.createRoom(BATTLE_ROOM, joinOpts());
      const client = await colyseus.connectTo(room, joinOpts({ pilotName: "Maverick" }));
      const inner = room as unknown as {
        lastHitBy: Map<string, string>;
        seats: Array<{
          faction: string;
          occupant: string | null;
          scoreRowId: string;
          schema: { id: string };
          combatant: { ship: { maxHp: number; takeDamage(n: number): void } };
        }>;
      };
      expect(await waitUntil(() => (client.state?.ships?.size ?? 0) > 0)).toBe(true);

      // Every seat has a BOT ledger from birth, keyed `ai:<seatId>` — and the
      // CLIENT sees ALL of them (the scores map is unfiltered root state) even
      // while the sensor filter hides the whole enemy fleet from its ships map.
      // Plus one PILOT-owned row for the human: seats no longer own tallies.
      expect(room.state.scores.size).toBe(TOTAL_SHIPS + 1);
      for (const id of room.state.ships.keys()) {
        expect(room.state.scores.has(`ai:${id}`)).toBe(true);
      }
      expect(
        await waitUntil(() => client.state.scores.size === TOTAL_SHIPS + 1),
      ).toBe(true);
      expect(
        [...client.state.ships.values()].filter((s) => s.faction === "machines"),
      ).toHaveLength(0);

      // The human flies their OWN row (stamped with their sessionId so the
      // client can find it); the seat's bot ledger parks, frozen, untouched.
      const mySeat = inner.seats.find((s) => s.occupant === client.sessionId)!;
      const myRowId = mySeat.scoreRowId;
      expect(myRowId).toBe("pilot:Maverick");
      const myRow = room.state.scores.get(myRowId)!;
      expect(myRow.callsign).toBe("Maverick");
      expect(myRow.isAI).toBe(false);
      expect(myRow.owner).toBe(client.sessionId);
      expect(myRow.frozen).toBe(false);
      const parkedBotRow = room.state.scores.get(`ai:${mySeat.schema.id}`)!;
      expect(parkedBotRow.isAI).toBe(true);
      expect(parkedBotRow.frozen).toBe(true);
      expect(parkedBotRow.callsign).not.toBe("Maverick");

      client.send(MSG.ready, {});
      expect(await waitUntil(() => room.state.phase === "playing")).toBe(true);

      // An attributed kill: stamp the last-hit ledger the way a real laserHit
      // would, then destroy the victim. lastHitBy trades in SEAT ids, so this
      // also proves the credit resolves through the seat to the PILOT's row.
      const victim = inner.seats.find((s) => s.faction === "machines")!;
      inner.lastHitBy.set(victim.schema.id, mySeat.schema.id);
      victim.combatant.ship.takeDamage(1e9);
      expect(
        await waitUntil(() => room.state.scores.get(myRowId)!.kills === 1),
        "attributed kill never tallied on the shooter's pilot row",
      ).toBe(true);
      expect(room.state.scores.get(myRowId)!.score).toBe(victim.combatant.ship.maxHp);
      expect(room.state.scores.get(victim.scoreRowId)!.deaths).toBe(1);
      // The kill went to the human, NOT to the bot whose seat they borrowed.
      expect(room.state.scores.get(`ai:${mySeat.schema.id}`)!.kills).toBe(0);

      // An unattributed death (no hit on the ledger) counts the death only —
      // no phantom kill credit anywhere.
      const bystander = inner.seats.find(
        (s) => s.faction === "humans" && s.occupant === null,
      )!;
      bystander.combatant.ship.takeDamage(1e9);
      expect(
        await waitUntil(() => room.state.scores.get(bystander.scoreRowId)!.deaths === 1),
      ).toBe(true);
      const totalKills = [...room.state.scores.values()].reduce((n, r) => n + r.kills, 0);
      expect(totalKills).toBe(1);

      // The tally reaches the client's replicated copy too.
      expect(await waitUntil(() => client.state.scores.get(myRowId)?.kills === 1)).toBe(
        true,
      );

      await client.leave();
      // The seat hands back to AI — and the kill STAYS with the pilot. The
      // bot's ledger un-freezes to resume scoring on its own, still at zero:
      // the whole bug was this handover renaming the human's row to the bot.
      expect(
        await waitUntil(() => {
          const bot = room.state.scores.get(`ai:${mySeat.schema.id}`);
          return bot !== undefined && !bot.frozen && bot.kills === 0;
        }),
        "the seat's bot ledger never resumed after the leave",
      ).toBe(true);
      const left = room.state.scores.get(myRowId)!;
      expect(left.kills).toBe(1);
      expect(left.callsign).toBe("Maverick");
      expect(left.isAI).toBe(false);
      expect(left.owner).toBe(""); // on the board, tally intact, nobody flying it
    },
    60_000,
  );

  it(
    "a pilot rejoining after a drop resumes their own tally, never a bot's",
    async () => {
      const room = await colyseus.createRoom(BATTLE_ROOM, joinOpts());
      // A second pilot keeps the room alive across Maverick's leave (an
      // emptied room auto-disposes) — and doubles as the multi-human case.
      const keepalive = await colyseus.connectTo(room, joinOpts({ pilotName: "Goose" }));
      const first = await colyseus.connectTo(room, joinOpts({ pilotName: "Maverick" }));
      const inner = room as unknown as {
        lastHitBy: Map<string, string>;
        seats: Array<{
          faction: string;
          occupant: string | null;
          scoreRowId: string;
          schema: { id: string };
          combatant: { ship: { maxHp: number; takeDamage(n: number): void } };
        }>;
      };
      expect(await waitUntil(() => (first.state?.ships?.size ?? 0) > 0)).toBe(true);
      first.send(MSG.ready, {});
      expect(await waitUntil(() => room.state.phase === "playing")).toBe(true);

      const firstSeat = inner.seats.find((s) => s.occupant === first.sessionId)!;
      const victim = inner.seats.find((s) => s.faction === "machines")!;
      inner.lastHitBy.set(victim.schema.id, firstSeat.schema.id);
      victim.combatant.ship.takeDamage(1e9);
      expect(
        await waitUntil(() => room.state.scores.get("pilot:Maverick")!.kills === 1),
      ).toBe(true);
      const earned = room.state.scores.get("pilot:Maverick")!.score;

      // The drop: a page reload arrives as a BRAND-NEW sessionId (never a
      // Colyseus reconnection), and claimSeat is free to hand out a different
      // seat — the exact path that used to dump the tally onto a bot's name.
      await first.leave();
      expect(await waitUntil(() => firstSeat.occupant === null)).toBe(true);
      const second = await colyseus.connectTo(room, joinOpts({ pilotName: "Maverick" }));
      expect(second.sessionId).not.toBe(first.sessionId);
      expect(await waitUntil(() => (second.state?.ships?.size ?? 0) > 0)).toBe(true);

      // Same row, same tally, now owned by the new session — and no bot
      // anywhere on the board is wearing the pilot's kills or name.
      const resumed = room.state.scores.get("pilot:Maverick")!;
      expect(await waitUntil(() => resumed.owner === second.sessionId)).toBe(true);
      expect(resumed.kills).toBe(1);
      expect(resumed.score).toBe(earned);
      expect(resumed.isAI).toBe(false);
      for (const row of room.state.scores.values()) {
        if (row.isAI) {
          expect(row.kills).toBe(0);
          expect(row.callsign).not.toBe("Maverick");
        }
      }
      // Rejoining creates no duplicate: the roster is the fleet's bot ledgers
      // plus exactly one row per distinct pilot name.
      expect(room.state.scores.size).toBe(TOTAL_SHIPS + 2);

      // A further kill keeps accumulating on the SAME row (continuing tally).
      const seatNow = inner.seats.find((s) => s.occupant === second.sessionId)!;
      const victim2 = inner.seats.find(
        (s) => s.faction === "machines" && s.schema.id !== victim.schema.id,
      )!;
      inner.lastHitBy.set(victim2.schema.id, seatNow.schema.id);
      victim2.combatant.ship.takeDamage(1e9);
      expect(
        await waitUntil(() => room.state.scores.get("pilot:Maverick")!.kills === 2),
        "the rejoined pilot's kills did not keep accruing on their own row",
      ).toBe(true);

      await keepalive.leave();
    },
    60_000,
  );

  it(
    "rejects a protocol-version mismatch",
    async () => {
      const room = await colyseus.createRoom(BATTLE_ROOM, joinOpts());
      await expect(
        colyseus.connectTo(room, joinOpts({ protocolVersion: PROTOCOL_VERSION + 999 })),
      ).rejects.toBeDefined();
    },
    TEST_TIMEOUT,
  );

  it(
    "refuses a faction-full join with the typed FACTION_FULL code",
    async () => {
      const room = await colyseus.createRoom(BATTLE_ROOM, joinOpts());
      // Fill every humans seat (claimSeat falls back across ship types, so
      // faction-full means ALL of the faction's seats are taken).
      const seats = fleetCount("humans");
      for (let i = 0; i < seats; i++) {
        await colyseus.connectTo(room, joinOpts({ pilotName: `Pilot${i}` }));
      }
      // The room itself still has machines seats free — this is the
      // faction-full case, NOT room-full, so the error must be the typed
      // code the client renders as "switch sides" / "starting a fresh room".
      let code: number | undefined;
      try {
        await colyseus.connectTo(room, joinOpts({ pilotName: "Latecomer" }));
      } catch (err) {
        code = (err as { code?: number }).code;
      }
      expect(code).toBe(FACTION_FULL);
      // …and the other faction still accepts a pilot.
      const machinesClient = await colyseus.connectTo(
        room,
        joinOpts({ faction: "machines", shipType: "wraith" }),
      );
      expect(machinesClient.sessionId).toBeTruthy();
    },
    TEST_TIMEOUT,
  );

  it(
    "reports live active pilot counts, featured sector, and recent victories on /frontier",
    async () => {
      const a = await colyseus.sdk.joinOrCreate(
        BATTLE_ROOM,
        joinOpts({ mapSelection: "theEye", faction: "humans" }),
      );
      const b = await colyseus.sdk.joinOrCreate(
        BATTLE_ROOM,
        joinOpts({ mapSelection: "theEye", faction: "machines", shipType: "wraith" }),
      );
      const liveRes = await colyseus.http.get("/frontier");
      expect(liveRes.data.featuredSector).toBe("theCrossfire");
      const eye = liveRes.data.sectors.find((s: { id: string }) => s.id === "theEye");
      expect(eye.activeHumans).toBe(1);
      expect(eye.activeMachines).toBe(1);

      await Promise.all([a.leave(), b.leave()]);
      expect(
        await waitUntil(() => {
          const counts = BattleRoom.liveRegistry?.countsBySector().theEye;
          return (counts?.humans ?? 0) === 0 && (counts?.machines ?? 0) === 0;
        }),
      ).toBe(true);
      const after = await colyseus.http.get("/frontier");
      const eyeAfter = after.data.sectors.find((x: { id: string }) => x.id === "theEye");
      expect(eyeAfter.activeHumans).toBe(0);
      expect(eyeAfter.activeMachines).toBe(0);
    },
    TEST_TIMEOUT,
  );

  it(
    "refuses to count instant or AFK matches when production frontier scoring policy is active",
    async () => {
      BattleRoom.frontierPolicy = { minDurationMs: 30_000, requireHumanInput: true };
      const room = await colyseus.createRoom(BATTLE_ROOM, joinOpts({ mapSelection: "theEye" }));
      const client = await colyseus.connectTo(room, joinOpts());
      client.send(MSG.ready, {});
      expect(await waitUntil(() => (room as unknown as { pilotReady: boolean }).pilotReady)).toBe(true);
      const inner = room as unknown as { sim: { motherships: { machines: { takeDamage(n: number): void } } } };
      inner.sim.motherships.machines.takeDamage(1e9);
      expect(await waitUntil(() => room.state.phase === "ended")).toBe(true);
      expect(room.state.frontierResult).toBe("not_counted");
      expect(frontierStore.snapshot().sectors.every((s) => s.humans + s.machines === 0)).toBe(true);
      await client.leave();
    },
    TEST_TIMEOUT,
  );

  it(
    "rejects joins over the per-IP connection cap with typed RATE_LIMITED",
    async () => {
      const prevGuard = BattleRoom.connectionGuard;
      BattleRoom.connectionGuard = new ConnectionGuard({ maxConcurrentPerIp: 1, maxJoinsPerWindow: 10 });
      try {
        const room = await colyseus.createRoom(BATTLE_ROOM, joinOpts());
        const first = await colyseus.connectTo(room, joinOpts({ pilotName: "First" }));
        let code: number | undefined;
        try {
          await colyseus.connectTo(room, joinOpts({ pilotName: "Second" }));
        } catch (err) {
          code = (err as { code?: number }).code;
        }
        expect(code).toBe(RATE_LIMITED);
        await first.leave();
      } finally {
        BattleRoom.connectionGuard = prevGuard;
      }
    },
    TEST_TIMEOUT,
  );
});
