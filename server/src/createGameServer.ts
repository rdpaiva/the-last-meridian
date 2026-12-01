import { Server, WebSocketTransport } from "colyseus";
import { BATTLE_ROOM } from "@space-duel/shared";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { FrontierRepository } from "./frontier/FrontierStore";
import { BattleRoom } from "./rooms/BattleRoom";

/** Shared by the real entry point and the transport integration tests. */
export function createGameServer(store: FrontierRepository): Server {
  BattleRoom.frontierStore = store;
  const transport = new WebSocketTransport();
  // Public, read-only totals. No credentials or player details are exposed.
  transport.getExpressApp().get("/frontier", (_request: IncomingMessage, response: ServerResponse) => {
    response.setHeader("Access-Control-Allow-Origin", "*");
    response.setHeader("Cache-Control", "no-store");
    response.setHeader("Content-Type", "application/json");
    try {
      response.end(JSON.stringify(store.snapshot()));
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
