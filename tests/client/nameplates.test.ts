import { describe, expect, it } from "vitest";
import { GameConfig } from "../../shared/src/index";
import { nameplateAlpha } from "../../client/src/game/Nameplates";

describe("nameplateAlpha", () => {
  it("fades AI callsigns past zoomFadeStart → zoomFadeEnd", () => {
    const { zoomFadeStart, zoomFadeEnd, maxAlpha } = GameConfig.nameplates;
    expect(nameplateAlpha(GameConfig.camera.defaultZoom, "ai")).toBeCloseTo(maxAlpha);
    expect(nameplateAlpha(zoomFadeStart, "ai")).toBeCloseTo(maxAlpha);
    expect(nameplateAlpha((zoomFadeStart + zoomFadeEnd) / 2, "ai")).toBeCloseTo(maxAlpha / 2);
    expect(nameplateAlpha(zoomFadeEnd, "ai")).toBe(0);
    expect(nameplateAlpha(GameConfig.camera.maxZoom, "ai")).toBe(0);
  });

  it("keeps human pilot nameplates visible through combat maxZoom and fades on cinematic wide shots", () => {
    const { maxAlpha } = GameConfig.nameplates;
    expect(nameplateAlpha(GameConfig.camera.defaultZoom, "human")).toBeCloseTo(maxAlpha);
    expect(nameplateAlpha(GameConfig.camera.maxZoom, "human")).toBeCloseTo(maxAlpha);
    expect(nameplateAlpha(GameConfig.launch.introZoom, "human")).toBe(0);
  });
});
