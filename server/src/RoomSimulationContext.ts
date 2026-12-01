import { GameConfig, getSimRngState, restoreSimRngState } from "@space-duel/shared";

/** Config contains a pure formation-slot function; preserve functions while
 * copying its arrays/plain objects (structuredClone rejects functions). */
function cloneConfig<T>(value: T): T {
  if (Array.isArray(value)) return value.map(cloneConfig) as T;
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([key, child]) => [key, cloneConfig(child)])) as T;
  }
  return value;
}

/** The legacy sim reads module globals. Swap room-owned values only during
 * synchronous work; never hold this context across an await. Captured nested
 * config references stay owned by the room. No per-tick deep cloning. */
export class RoomSimulationContext {
  private readonly config = cloneConfig(GameConfig);
  private rng = getSimRngState();

  run<T>(work: () => T): T {
    const previous = { ...GameConfig };
    const previousRng = getSimRngState();
    Object.assign(GameConfig, this.config);
    restoreSimRngState(this.rng);
    try {
      return work();
    } finally {
      Object.assign(this.config, GameConfig);
      this.rng = getSimRngState();
      Object.assign(GameConfig, previous);
      restoreSimRngState(previousRng);
    }
  }
}
