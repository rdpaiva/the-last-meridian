import { MAPS, type ConcreteMapId } from "./Maps";

/** Phase 1: each existing public arena is one sector. No capture or power bonus. */
export const FRONTIER_SECTORS = [
  { id: "asteroidBelt", x: 22, y: 37, designation: "01" },
  { id: "nebulaVeil", x: 48, y: 20, designation: "02" },
  { id: "theEye", x: 80, y: 40, designation: "03" },
  { id: "theWreck", x: 59, y: 76, designation: "04" },
  { id: "theCrossfire", x: 76, y: 69, designation: "05" },
  { id: "theTempest", x: 91, y: 58, designation: "06" },
  { id: "openVoid", x: 43, y: 54, designation: "07" },
] as const satisfies readonly { id: ConcreteMapId; x: number; y: number; designation: string }[];

export type SectorId = (typeof FRONTIER_SECTORS)[number]["id"];
export const FRONTIER_DIFFICULTY = "medium" as const;
export function isSectorId(value: unknown): value is SectorId {
  return FRONTIER_SECTORS.some((sector) => sector.id === value);
}
export interface SectorScore {
  id: SectorId;
  humans: number;
  machines: number;
}
export interface FrontierSnapshot {
  sectors: SectorScore[];
  updatedAt: string;
}
export function sectorStanding(score: SectorScore): string {
  if (score.humans + score.machines === 0) return "No battles recorded";
  if (score.humans === score.machines) return "Even";
  return score.humans > score.machines ? "Commonwealth leading" : "Novari leading";
}
export function frontierResultText(mapId: unknown, winner: unknown, result: unknown): string {
  if (!isSectorId(mapId)) return "";
  if (result === "saved") {
    return `${winner === "humans" ? "Commonwealth" : "Novari"} victory recorded in ${MAPS[mapId].name}.`;
  }
  if (result === "failed") return "Sector victory could not be saved. This battle is not counted.";
  return "This battle did not count toward the frontier.";
}
