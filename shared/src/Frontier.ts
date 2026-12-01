import type { Faction } from "./Faction";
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
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

export function isSectorId(value: unknown): value is SectorId {
  return FRONTIER_SECTORS.some((sector) => sector.id === value);
}

export interface SectorScore {
  id: SectorId;
  humans: number;
  machines: number;
  /** Human pilots currently fighting in open rooms in this sector. */
  activeHumans?: number;
  activeMachines?: number;
}

/** Public summary of one completed frontier victory (no pilot names or PII). */
export interface RecentBattle {
  sectorId: SectorId;
  winner: Faction;
  endedAt: number;
  durationMs: number;
}

export interface FrontierSnapshot {
  sectors: SectorScore[];
  updatedAt: string;
  /** Priority Frontline sector (weekly rotation or env pin) to concentrate empty-server traffic. */
  featuredSector?: SectorId;
  /** Most recent completed frontier victories, newest first. */
  recent?: RecentBattle[];
}

export function sectorActivePilots(score?: SectorScore): number {
  return (score?.activeHumans ?? 0) + (score?.activeMachines ?? 0);
}

export function totalActivePilots(snapshot: FrontierSnapshot | null): number {
  if (!snapshot) return 0;
  return snapshot.sectors.reduce((sum, s) => sum + sectorActivePilots(s), 0);
}

/** Deterministic weekly Priority Frontline rotation, with an optional server pin. */
export function currentFeaturedSector(nowMs = Date.now(), override?: string): SectorId {
  if (override && isSectorId(override)) return override;
  const week = Math.floor(nowMs / WEEK_MS);
  const idx = ((week % FRONTIER_SECTORS.length) + FRONTIER_SECTORS.length) % FRONTIER_SECTORS.length;
  return FRONTIER_SECTORS[idx].id;
}

/** Choose the best default sector for a joining pilot: hottest live combat
 *  first (tie-breaking on the featured frontline), else the featured frontline. */
export function pickRecommendedSector(
  snapshot: FrontierSnapshot | null,
  fallback: SectorId = "asteroidBelt",
): SectorId {
  if (!snapshot) return fallback;
  const featured =
    snapshot.featuredSector && isSectorId(snapshot.featuredSector)
      ? snapshot.featuredSector
      : fallback;
  let bestId: SectorId | null = null;
  let bestCount = 0;
  for (const score of snapshot.sectors) {
    const active = sectorActivePilots(score);
    if (active <= 0) continue;
    if (
      active > bestCount ||
      (active === bestCount && score.id === featured)
    ) {
      bestCount = active;
      bestId = score.id;
    }
  }
  return bestId ?? featured;
}

export function formatRelativeTime(endedAt: number, nowMs = Date.now()): string {
  const diffSec = Math.max(0, Math.floor((nowMs - endedAt) / 1000));
  if (diffSec < 60) return "just now";
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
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
