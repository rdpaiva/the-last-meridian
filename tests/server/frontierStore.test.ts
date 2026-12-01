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
      const { sectors } = store.snapshot();
      expect(sectors.find((s) => s.id === "nebulaVeil")).toEqual({ id: "nebulaVeil", humans: 1, machines: 1 });
      expect(sectors.find((s) => s.id === "theEye")).toEqual({ id: "theEye", humans: 0, machines: 1 });
      expect(sectors.find((s) => s.id === "asteroidBelt")).toEqual({ id: "asteroidBelt", humans: 0, machines: 0 });
      expect(sectors.reduce((n, s) => n + s.humans + s.machines, 0)).toBe(3);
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
