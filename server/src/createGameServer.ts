import { Server, WebSocketTransport } from "colyseus";
import { BATTLE_ROOM, currentFeaturedSector, type FrontierSnapshot } from "@space-duel/shared";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { FrontierRepository } from "./frontier/FrontierStore";
import { LiveSectorRegistry } from "./frontier/LiveSectorRegistry";
import { ConnectionGuard, type ConnectionGuardOptions } from "./security/ConnectionGuard";
import {
  BattleRoom,
  DEFAULT_FRONTIER_POLICY,
  type FrontierScoringPolicy,
} from "./rooms/BattleRoom";

export interface GameServerOptions {
  guard?: ConnectionGuardOptions;
  frontierPolicy?: Partial<FrontierScoringPolicy>;
  /** Override the weekly Priority Frontline sector (defaults to FRONTIER_FEATURED_SECTOR env). */
  featuredSector?: string;
  now?: () => number;
}

/** Shared by the real entry point and the transport integration tests. */
export function createGameServer(
  store: FrontierRepository,
  options: GameServerOptions = {},
): Server {
  const liveRegistry = new LiveSectorRegistry();
  const guard = new ConnectionGuard(options.guard);
  BattleRoom.frontierStore = store;
  BattleRoom.liveRegistry = liveRegistry;
  BattleRoom.connectionGuard = guard;
  BattleRoom.frontierPolicy = { ...DEFAULT_FRONTIER_POLICY, ...options.frontierPolicy };

  const transport = new WebSocketTransport();
  // Public, read-only totals + live pilot counts. No credentials or pilot names exposed.
  transport.getExpressApp().get("/frontier", (request: IncomingMessage, response: ServerResponse) => {
    response.setHeader("Access-Control-Allow-Origin", "*");
    response.setHeader("Cache-Control", "no-store");
    response.setHeader("Content-Type", "application/json");
    const ip = guard.resolveIp(request);
    if (!guard.allowFrontierRequest(ip)) {
      response.statusCode = 429;
      response.end(JSON.stringify({ error: "Too many requests" }));
      return;
    }
    try {
      const base = store.snapshot();
      const live = liveRegistry.countsBySector();
      const nowMs = (options.now ?? Date.now)();
      const featuredSector = currentFeaturedSector(
        nowMs,
        options.featuredSector ?? process.env.FRONTIER_FEATURED_SECTOR,
      );
      const payload: FrontierSnapshot = {
        ...base,
        featuredSector,
        sectors: base.sectors.map((sector) => ({
          ...sector,
          activeHumans: live[sector.id].humans,
          activeMachines: live[sector.id].machines,
        })),
      };
      response.end(JSON.stringify(payload));
    } catch (error) {
      console.error("[frontier] Could not read totals", error);
      response.statusCode = 503;
      response.end(JSON.stringify({ error: "Frontier totals unavailable" }));
    }
  });
  const server = new Server({ transport });
  server.define(BATTLE_ROOM, BattleRoom).filterBy(["mapSelection"]);
  return server;
}
