import { describe, expect, it, vi, afterEach } from "vitest";
import { isGraphicsQuality, loadGraphicsQuality, renderPixelRatio, saveGraphicsQuality } from "../../client/src/game/GraphicsQuality";

afterEach(() => vi.unstubAllGlobals());

describe("browser graphics preferences", () => {
  it("caps high-density rendering without supersampling ordinary displays", () => {
    expect(renderPixelRatio("performance", 2)).toBe(1);
    expect(renderPixelRatio("balanced", 2)).toBe(1.5);
    expect(renderPixelRatio("sharp", 3)).toBe(2);
    expect(renderPixelRatio("sharp", 1)).toBe(1);
    expect(renderPixelRatio("balanced", NaN)).toBe(1);
    expect(renderPixelRatio("balanced", 0)).toBe(1);
  });

  it("round-trips a browser preference and rejects invalid saved values", () => {
    const storage = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
    });
    expect(loadGraphicsQuality()).toBe("balanced");
    saveGraphicsQuality("performance");
    expect(loadGraphicsQuality()).toBe("performance");
    storage.set("lastMeridian_graphicsQuality", "toString");
    expect(loadGraphicsQuality()).toBe("balanced");
    expect(isGraphicsQuality("__proto__")).toBe(false);
  });

  it("can launch when browser storage is blocked", () => {
    vi.stubGlobal("localStorage", {
      getItem: () => { throw new Error("Storage blocked"); },
      setItem: () => { throw new Error("Storage blocked"); },
    });
    expect(loadGraphicsQuality()).toBe("balanced");
    expect(() => saveGraphicsQuality("sharp")).not.toThrow();
  });

});
