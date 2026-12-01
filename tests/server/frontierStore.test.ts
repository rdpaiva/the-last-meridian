import { afterEach, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FrontierStore, type BattleResult } from "../../server/src/frontier/FrontierStore";

const directories: string[] = [];
afterEach(() => { for (const dir of directories.splice(0)) rmSync(dir, { recursive: true, force: true }); });
const result = (over: Partial<BattleResult> = {}): BattleResult => ({
  matchId: "battle-1", sectorId: "nebulaVeil", winner: "humans", endedAt: 1000, durationMs: 500,
  ...over,
});

describe("frontier victory ledger", () => {
  it("persists across reopening, deduplicates delivery and keeps sectors/factions separate", () => {
    const dir = mkdtempSync(join(tmpdir(), "meridian-frontier-test-"));
    directories.push(dir);
    const path = join(dir, "frontier.sqlite");
    let store = new FrontierStore(path);
    try {
      store.recordVictory(result());
      store.recordVictory(result());
      // A duplicate cannot overwrite an already-recorded winner or sector.
      store.recordVictory(result({ sectorId: "theEye", winner: "machines" }));
      store.recordVictory(result({ matchId: "battle-2", winner: "machines" }));
      store.recordVictory(result({ matchId: "battle-3", sectorId: "theEye", winner: "machines" }));
    } finally { store.close(); }
    store = new FrontierStore(path);
    try {
      const { sectors, recent } = store.snapshot();
      expect(sectors.find((s) => s.id === "nebulaVeil")).toEqual({ id: "nebulaVeil", humans: 1, machines: 1 });
      expect(sectors.find((s) => s.id === "theEye")).toEqual({ id: "theEye", humans: 0, machines: 1 });
      expect(sectors.find((s) => s.id === "asteroidBelt")).toEqual({ id: "asteroidBelt", humans: 0, machines: 0 });
      expect(sectors.reduce((n, s) => n + s.humans + s.machines, 0)).toBe(3);
      expect(recent).toHaveLength(3);
    } finally { store.close(); }
  });

  it("returns the 5 most recent victories newest-first without exposing PII", () => {
    const store = new FrontierStore(":memory:");
    try {
      for (let i = 1; i <= 7; i++) {
        store.recordVictory(
          result({
            matchId: `m-${i}`,
            sectorId: i % 2 === 0 ? "theCrossfire" : "asteroidBelt",
            winner: i % 2 === 0 ? "machines" : "humans",
            endedAt: i * 10_000,
            durationMs: 60_000 + i,
          }),
        );
      }
      const { recent } = store.snapshot();
      expect(recent).toHaveLength(5);
      expect(recent!.map((r) => r.endedAt)).toEqual([70_000, 60_000, 50_000, 40_000, 30_000]);
      expect(recent![0]).toEqual({
        sectorId: "asteroidBelt",
        winner: "humans",
        endedAt: 70_000,
        durationMs: 60_007,
      });
    } finally { store.close(); }
  });

  it("rejects malformed or non-public results without changing totals", () => {
    const store = new FrontierStore(":memory:");
    try {
      for (const over of [
        { matchId: "" }, { sectorId: "theCanyon" }, { winner: "neutral" },
        { durationMs: -1 }, { endedAt: NaN },
      ]) expect(() => store.recordVictory(result(over as Partial<BattleResult>))).toThrow();
      expect(store.snapshot().sectors.every((s) => s.humans === 0 && s.machines === 0)).toBe(true);
    } finally { store.close(); }
  });
});
