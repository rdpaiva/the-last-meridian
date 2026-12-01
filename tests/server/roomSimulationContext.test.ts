import { expect, it } from "vitest";
import { GameConfig, applyMap, applyDifficulty, seedSimRng, simRandom } from "../../shared/src/index";
import { RoomSimulationContext } from "../../server/src/RoomSimulationContext";

it("keeps room configuration and RNG streams independent across interleaved ticks", () => {
  const a = new RoomSimulationContext();
  const b = new RoomSimulationContext();
  const originalCarrier = GameConfig.mothership.playerZ;
  let expectedA: number[] = [];
  a.run(() => {
    applyMap("asteroidBelt"); applyDifficulty("easy"); seedSimRng(42);
    expectedA = [simRandom(), simRandom()]; seedSimRng(42);
  });
  b.run(() => { applyMap("theCrossfire"); applyDifficulty("hard"); seedSimRng(99); });
  const configA = a.run(() => [GameConfig.mothership.playerZ, GameConfig.ai.reactionSec]);
  expect(a.run(simRandom)).toBe(expectedA[0]);
  b.run(() => { simRandom(); simRandom(); });
  expect(a.run(simRandom)).toBe(expectedA[1]);
  expect(a.run(() => [GameConfig.mothership.playerZ, GameConfig.ai.reactionSec])).toEqual(configA);
  expect(b.run(() => GameConfig.ai.reactionSec)).not.toBe(configA[1]);
  expect(GameConfig.mothership.playerZ).toBe(originalCarrier);
  expect(() => a.run(() => { throw new Error("simulation error"); })).toThrow();
  expect(GameConfig.mothership.playerZ).toBe(originalCarrier);
});
