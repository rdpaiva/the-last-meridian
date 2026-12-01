import { Encoder, schema, type SchemaType } from "@colyseus/schema";

/**
 * Encoder buffer headroom. @colyseus/schema defaults to 8KB, and a room that
 * uses StateView (our sensor-filtered `ships` map) SILENTLY TRUNCATES a
 * joining client's initial full state when it overflows that: `encode()`
 * resizes into a fresh buffer on overflow, but `encodeAllView()` slices the
 * STALE one it was handed (`SchemaSerializer.fullEncodeBuffer`, sized once at
 * room creation from this constant). Symptom: the last entries of a big
 * initial state decode with undefined fields — a dense-map join (The Belt's
 * 95 asteroids) shipped NaN rocks that poisoned the client's prediction and
 * blanked the scene. Sized here, next to the schema it protects, so every
 * hosting process (server entry AND the @colyseus/testing boot) gets it
 * before the first room constructs. 64KB ≈ 8× the worst current map.
 */
Encoder.BUFFER_SIZE = 64 * 1024;

/**
 * Replicated state, defined with the v4 decorator-free `schema()` factory (no
 * experimentalDecorators flag needed — the server bundles via tsx/esbuild, which
 * doesn't transform TC39 decorators). Kept deliberately small: sent at the patch
 * rate to every client, N ships × this struct, so every field is one the
 * renderer/HUD actually consumes. `isAI` is replicated for the honesty rule
 * (docs/MULTIPLAYER.md) so the HUD/radar can tag bots.
 */
export const ShipSchema = schema(
  {
    id: "string",
    /** Owning client sessionId while a human flies this seat, else "". */
    owner: "string",
    faction: "string",
    shipType: "string",
    x: "float32",
    z: "float32",
    /** Velocity — the client's prediction seeds its replay from this. */
    vx: "float32",
    vz: "float32",
    rotationY: "float32",
    bankAngle: "float32",
    hp: "float32",
    maxHp: "float32",
    /** Ammo (fractional while the carrier service refills) — the owner's
     *  predicted fire re-syncs from these so its depiction can't drift. */
    cannonAmmo: "float32",
    missileAmmo: "float32",
    /** Last InputMessage.seq applied to this seat (prediction ack; 0 = none). */
    lastInputSeq: "number",
    alive: "boolean",
    /** Still in the launch catapult (view shows the ramp / suppresses some FX). */
    launching: "boolean",
    /** AI-flown seat (honesty rule: HUD + radar tag bots). */
    isAI: "boolean",
    /** Pilot identity for nameplates: the occupant's sanitized name while a
     *  human flies this seat, else the seat's generated AI callsign
     *  (Callsigns.ts). Swaps with isAI on join/leave. */
    callsign: "string",
    /** RCS bits of the input the last sim tick applied — clients depict
     *  reverse/strafe plumes on FRIENDLY ships from these (offline parity:
     *  the wing's plumes ride each pilot's emitted input, the enemy's don't
     *  show). False while dead / in the launch tube. */
    reverse: "boolean",
    strafeLeft: "boolean",
    strafeRight: "boolean",
  },
  "ShipSchema",
);
export type ShipSchema = SchemaType<typeof ShipSchema>;

/**
 * One asteroid's SPAWN STATE — written once when the rock enters the sim
 * (field layout at room creation, or a shatter chunk later) and never
 * patched again: drift and spin are constant, so the client reconstructs a
 * real AsteroidSim from this and integrates its pose locally on the shared
 * sim clock (`t0` = sim time of capture). Death = entry deleted from the map.
 */
export const AsteroidSchema = schema(
  {
    id: "string",
    /** Pose at capture time t0 (sim clock, ms). */
    t0: "number",
    x: "float32",
    z: "float32",
    rotX: "float32",
    rotY: "float32",
    rotZ: "float32",
    /** Constant motion. */
    driftX: "float32",
    driftZ: "float32",
    spinX: "float32",
    spinY: "float32",
    spinZ: "float32",
    /** Shape. */
    visualRadius: "float32",
    squashX: "float32",
    squashY: "float32",
  },
  "AsteroidSchema",
);
export type AsteroidSchema = SchemaType<typeof AsteroidSchema>;

/**
 * One pilot's running match tally — the scoreboard/leaderboard row. Identity
 * (callsign/faction/isAI) is carried HERE rather than joined from ShipSchema
 * because the ships map is sensor-filtered: a stealthed enemy's ShipSchema may
 * never replicate to a client, but its scoreboard row must.
 *
 * SCORE IDENTITY IS NOT SEAT IDENTITY. Rows are keyed `ai:<seatId>` (a seat's
 * bot ledger) or `pilot:<key>` (a human's own ledger, which follows them from
 * seat to seat) — see BattleRoom.pilotRowKey. Rows used to be one-per-seat and
 * merely RENAMED on occupancy swaps, which credited a human's whole match to
 * the seat's bot the moment they dropped or reloaded.
 */
export const ScoreSchema = schema(
  {
    /** Row key in the scores map: `ai:<seatId>` or `pilot:<key>`. */
    id: "string",
    /** Display name: the bot's designation, or the human's pilot name. */
    callsign: "string",
    faction: "string",
    isAI: "boolean",
    /** SessionId of the human flying this row RIGHT NOW, "" when nobody is
     *  (a disconnected pilot's row keeps its tally with owner cleared). The
     *  client's "which row is mine" test — never the ship id. */
    owner: "string",
    /** True while this row is parked and not accruing: a seat's bot ledger
     *  whose seat a human currently holds. Frozen rows with an all-zero tally
     *  are hidden from the board (they are pure noise); a bot that scored
     *  before the human sat down keeps its earned row visible. */
    frozen: "boolean",
    kills: "number",
    deaths: "number",
    /** Sum of victims' maxHp — same currency as the client's score line. */
    score: "number",
  },
  "ScoreSchema",
);
export type ScoreSchema = SchemaType<typeof ScoreSchema>;

export const MothershipSchema = schema(
  {
    faction: "string",
    hp: "float32",
    maxHp: "float32",
    alive: "boolean",
    /**
     * Subsystem HP, fixed slots (count + max come from the shared GameConfig,
     * which PROTOCOL_VERSION locks to the same value on both sides): one slot
     * per hangar BAY (each is an independent destructible), index-aligned
     * with the config mounts. Replicated as schema (not events) so a
     * mid-match joiner sees the correct respawn-penalty state. 0 = destroyed.
     * Carrier SHIELD state needs no slot — clients derive the
     * station-powered factor from the replicated station owners.
     */
    hangar0Hp: "float32",
    hangar1Hp: "float32",
  },
  "MothershipSchema",
);
export type MothershipSchema = SchemaType<typeof MothershipSchema>;

/**
 * One capture station (strategic layer M2). Position is written once at room
 * creation (stations are static); owner/capture state patch as they change.
 * UNFILTERED on purpose: station ownership is a strategic beacon both sides
 * always see (no positional intel about ships leaks from it).
 */
export const StationSchema = schema(
  {
    id: "number",
    x: "float32",
    z: "float32",
    /** "" = neutral, else the owning faction. */
    owner: "string",
    /** "" = idle meter, else the faction whose capture meter is filling. */
    capturing: "string",
    /** Capture meter 0..1 (belongs to `capturing`). */
    progress: "float32",
    contested: "boolean",
  },
  "StationSchema",
);
export type StationSchema = SchemaType<typeof StationSchema>;

/**
 * Root replicated state. Ships keyed by stable id (the MapSchema patches only
 * the ships that changed). Carriers are two fixed slots. `phase`/`winner` drive
 * the client's launch countdown + victory/defeat banner; `tick` seeds the
 * Phase 2 interpolation clock.
 */
export const BattleState = schema(
  {
    /**
     * VIEW-FILTERED (sensor-filtered replication, docs/MULTIPLAYER.md Phase
     * 2): entries reach a client only through its StateView. BattleRoom keeps
     * every FRIENDLY ship in the client's view permanently and diffs ENEMY
     * ships in/out per tick from the sim's SensorSystem (fresh track = in) —
     * nebula stealth and sensor range are anti-wallhack, not just UI.
     */
    ships: { map: ShipSchema, view: true },
    /** Live rocks by id — spawn states only (see AsteroidSchema). */
    asteroids: { map: AsteroidSchema },
    /** Capture stations by id (empty on station-free maps). Unfiltered. */
    stations: { map: StationSchema },
    /** Shared faction Energy pools + thresholds crossed (strategic layer —
     *  root fields, unfiltered like the scoreboard). */
    humansEnergy: "float32",
    machinesEnergy: "float32",
    humansTier: "number",
    machinesTier: "number",
    humansMothership: { type: MothershipSchema },
    machinesMothership: { type: MothershipSchema },
    /** Seat occupancy for the HUD's pilots row — root fields because the
     *  ships map is view-filtered (a client can't count what it can't see). */
    pilotHumans: "number",
    pilotBots: "number",
    /** Per-pilot match tallies (scoreboard/leaderboard), keyed by ship id.
     *  UNFILTERED on purpose: kill counts leak no positional intel, and the
     *  board must show every pilot including never-seen stealthed ones —
     *  same rationale as pilotHumans/pilotBots. */
    scores: { map: ScoreSchema },
    /** The room's resolved arena — a ConcreteMapId (shared Maps.ts). Set once
     *  at room creation from the creator's selection; every client applies
     *  this exact map before building its view, so the boards match. */
    mapId: "string",
    /** The room's AI skill level — a DifficultyId (shared Difficulty.ts).
     *  Set once at room creation from the creator's selection; the server
     *  already applied it to its sim, so clients read this for DISPLAY only
     *  (joiners see what they're flying into). */
    difficulty: "string",
    /** "launching" | "playing" | "ended" */
    phase: "string",
    /** "" | "humans" | "machines" */
    winner: "string",
    /** "" | "saved" | "failed" | "not_counted" — server persistence receipt. */
    frontierResult: "string",
    tick: "number",
    /** Accumulated sim time in ms — the client's interpolation timeline. The
     *  sim (30Hz) and patch (20Hz) rates alias, so snapshots must be
     *  timestamped on THIS clock, not client arrival time. */
    timeMs: "number",
  },
  "BattleState",
);
export type BattleState = SchemaType<typeof BattleState>;
