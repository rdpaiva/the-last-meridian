import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import {
  FRONTIER_SECTORS,
  isSectorId,
  type FrontierSnapshot,
  type RecentBattle,
  type SectorId,
  type Faction,
} from "@space-duel/shared";

const RECENT_BATTLES_LIMIT = 5;

export interface BattleResult {
  matchId: string;
  sectorId: SectorId;
  winner: Faction;
  endedAt: number;
  durationMs: number;
}
/** Keep persistence behind this boundary for a later database migration. */
export interface FrontierRepository {
  recordVictory(result: BattleResult): void;
  snapshot(): FrontierSnapshot;
}

export class FrontierStore implements FrontierRepository {
  private readonly db: DatabaseSync;

  constructor(path: string) {
    if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
    this.db = new DatabaseSync(path);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = FULL;
      PRAGMA busy_timeout = 1000;
      CREATE TABLE IF NOT EXISTS frontier_results (
        match_id TEXT PRIMARY KEY,
        sector_id TEXT NOT NULL,
        winner TEXT NOT NULL CHECK (winner IN ('humans', 'machines')),
        ended_at INTEGER NOT NULL,
        duration_ms INTEGER NOT NULL CHECK (duration_ms >= 0)
      );
      CREATE INDEX IF NOT EXISTS frontier_sector_winner ON frontier_results(sector_id, winner);
    `);
  }

  recordVictory(result: BattleResult): void {
    if (!result.matchId || !isSectorId(result.sectorId) ||
      !["humans", "machines"].includes(result.winner) ||
      !Number.isFinite(result.endedAt) || !Number.isFinite(result.durationMs) || result.durationMs < 0) {
      throw new Error("Invalid frontier result");
    }
    // One immutable row per battle, even if delivery is retried. No client write endpoint.
    this.db.prepare(`INSERT INTO frontier_results
      (match_id, sector_id, winner, ended_at, duration_ms) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(match_id) DO NOTHING`).run(
      result.matchId, result.sectorId, result.winner, result.endedAt, result.durationMs,
    );
  }

  snapshot(): FrontierSnapshot {
    const sectors = FRONTIER_SECTORS.map(({ id }) => ({ id, humans: 0, machines: 0 }));
    const rows = this.db.prepare(`SELECT sector_id, winner, COUNT(*) AS victories
      FROM frontier_results GROUP BY sector_id, winner`).all();
    for (const row of rows) {
      const sector = sectors.find((s) => s.id === row.sector_id);
      if (sector && (row.winner === "humans" || row.winner === "machines")) {
        sector[row.winner] = Number(row.victories);
      }
    }
    const recentRows = this.db.prepare(`SELECT sector_id, winner, ended_at, duration_ms
      FROM frontier_results ORDER BY ended_at DESC, rowid DESC LIMIT ?`).all(RECENT_BATTLES_LIMIT);
    const recent: RecentBattle[] = [];
    for (const row of recentRows) {
      if (isSectorId(row.sector_id) && (row.winner === "humans" || row.winner === "machines")) {
        recent.push({
          sectorId: row.sector_id,
          winner: row.winner,
          endedAt: Number(row.ended_at),
          durationMs: Number(row.duration_ms),
        });
      }
    }
    return { sectors, recent, updatedAt: new Date().toISOString() };
  }

  close(): void { this.db.close(); }
}
