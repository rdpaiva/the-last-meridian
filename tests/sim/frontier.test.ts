import { describe, expect, it } from "vitest";
import {
  FRONTIER_SECTORS,
  currentFeaturedSector,
  formatRelativeTime,
  pickRecommendedSector,
  sectorActivePilots,
  totalActivePilots,
  type FrontierSnapshot,
} from "../../shared/src/index";

function makeSnapshot(over: Partial<FrontierSnapshot> = {}): FrontierSnapshot {
  return {
    sectors: FRONTIER_SECTORS.map(({ id }) => ({
      id,
      humans: 0,
      machines: 0,
      activeHumans: 0,
      activeMachines: 0,
    })),
    featuredSector: "theCrossfire",
    recent: [],
    updatedAt: "2026-12-01T00:00:00.000Z",
    ...over,
  };
}

describe("frontier helpers", () => {
  it("rotates the weekly featured sector deterministically and honors valid pins", () => {
    const weekMs = 7 * 24 * 60 * 60 * 1000;
    const week0 = currentFeaturedSector(0);
    const week1 = currentFeaturedSector(weekMs);
    const week7 = currentFeaturedSector(weekMs * FRONTIER_SECTORS.length);
    expect(week0).toBe(FRONTIER_SECTORS[0].id);
    expect(week1).toBe(FRONTIER_SECTORS[1].id);
    expect(week7).toBe(week0);

    expect(currentFeaturedSector(0, "theTempest")).toBe("theTempest");
    // Unknown or non-public map ids fall back to the weekly rotation.
    expect(currentFeaturedSector(0, "theCanyon")).toBe(week0);
    expect(currentFeaturedSector(0, "")).toBe(week0);
  });

  it("recommends the hottest live sector, breaks ties with featured, and falls back to featured when empty", () => {
    const empty = makeSnapshot({ featuredSector: "theCrossfire" });
    expect(pickRecommendedSector(empty)).toBe("theCrossfire");
    expect(pickRecommendedSector(null, "theEye")).toBe("theEye");
    expect(totalActivePilots(empty)).toBe(0);

    // A live sector beats an empty featured sector.
    const oneLive = makeSnapshot({
      featuredSector: "theCrossfire",
      sectors: FRONTIER_SECTORS.map(({ id }) => ({
        id,
        humans: 0,
        machines: 0,
        activeHumans: id === "nebulaVeil" ? 1 : 0,
        activeMachines: id === "nebulaVeil" ? 1 : 0,
      })),
    });
    expect(sectorActivePilots(oneLive.sectors.find((s) => s.id === "nebulaVeil"))).toBe(2);
    expect(totalActivePilots(oneLive)).toBe(2);
    expect(pickRecommendedSector(oneLive)).toBe("nebulaVeil");

    // Ties in live pilot count prefer the featured frontline sector.
    const tied = makeSnapshot({
      featuredSector: "theCrossfire",
      sectors: FRONTIER_SECTORS.map(({ id }) => ({
        id,
        humans: 0,
        machines: 0,
        activeHumans: id === "asteroidBelt" || id === "theCrossfire" ? 2 : 0,
        activeMachines: 0,
      })),
    });
    expect(pickRecommendedSector(tied)).toBe("theCrossfire");
    expect(totalActivePilots(tied)).toBe(4);
  });

  it("formats relative battle timestamps cleanly", () => {
    const now = 1_000_000_000;
    expect(formatRelativeTime(now + 5_000, now)).toBe("just now");
    expect(formatRelativeTime(now - 45_000, now)).toBe("just now");
    expect(formatRelativeTime(now - 12 * 60_000, now)).toBe("12m ago");
    expect(formatRelativeTime(now - 3 * 3_600_000, now)).toBe("3h ago");
    expect(formatRelativeTime(now - 2 * 86_400_000, now)).toBe("2d ago");
  });
});
