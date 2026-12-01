import { GameConfig } from "@space-duel/shared";

export type GraphicsQuality = keyof typeof GameConfig.rendering.pixelRatioCaps;
const STORAGE_KEY = "lastMeridian_graphicsQuality";

export function isGraphicsQuality(value: unknown): value is GraphicsQuality {
  return typeof value === "string" && Object.hasOwn(GameConfig.rendering.pixelRatioCaps, value);
}

export function loadGraphicsQuality(): GraphicsQuality {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (isGraphicsQuality(saved)) return saved;
  } catch { /* Storage can be unavailable in private/embedded browsers. */ }
  return GameConfig.rendering.defaultQuality;
}

export function saveGraphicsQuality(value: GraphicsQuality): void {
  try { localStorage.setItem(STORAGE_KEY, value); } catch { /* Best effort. */ }
}

/** Render at native density up to the chosen cap; never supersample a 1× display. */
export function renderPixelRatio(quality: GraphicsQuality, devicePixelRatio: number): number {
  const native = Number.isFinite(devicePixelRatio) && devicePixelRatio > 0 ? devicePixelRatio : 1;
  return Math.min(native, GameConfig.rendering.pixelRatioCaps[quality]);
}

