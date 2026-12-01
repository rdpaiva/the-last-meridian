import { describe, expect, it } from "vitest";
import { isMobileTouchViewport } from "../../client/src/game/MobileNotice";

describe("isMobileTouchViewport", () => {
  it("matches coarse-pointer narrow viewports and stays false on desktop or absent matchMedia", () => {
    expect(isMobileTouchViewport(undefined)).toBe(false);
    expect(
      isMobileTouchViewport((q) => ({ matches: q === "(pointer: coarse) and (max-width: 900px)" })),
    ).toBe(true);
    expect(isMobileTouchViewport(() => ({ matches: false }))).toBe(false);
  });
});
