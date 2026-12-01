import { FRONTIER_SECTORS, type SectorId } from "@space-duel/shared";

export interface SectorLiveCounts {
  humans: number;
  machines: number;
}

interface LiveRoomEntry {
  sectorId: SectorId;
  humans: number;
  machines: number;
  open: boolean;
}

/**
 * In-memory tracker of live human pilots per frontier sector across open
 * BattleRooms on this server. Counts are overwritten from each room's live
 * seat map (never incremented/decremented), so drops and reconnects cannot
 * drift out of sync.
 */
export class LiveSectorRegistry {
  private readonly rooms = new Map<string, LiveRoomEntry>();

  registerRoom(roomId: string, sectorId: SectorId): void {
    this.rooms.set(roomId, { sectorId, humans: 0, machines: 0, open: true });
  }

  updateRoomCounts(roomId: string, humans: number, machines: number): void {
    const entry = this.rooms.get(roomId);
    if (!entry) return;
    entry.humans = Math.max(0, Math.floor(humans));
    entry.machines = Math.max(0, Math.floor(machines));
  }

  /** Mark a room closed once its match ends so lingering banners don't
   *  advertise the sector as an open battle to join. */
  closeRoom(roomId: string): void {
    const entry = this.rooms.get(roomId);
    if (entry) entry.open = false;
  }

  removeRoom(roomId: string): void {
    this.rooms.delete(roomId);
  }

  countsBySector(): Record<SectorId, SectorLiveCounts> {
    const totals = Object.fromEntries(
      FRONTIER_SECTORS.map(({ id }) => [id, { humans: 0, machines: 0 }]),
    ) as Record<SectorId, SectorLiveCounts>;
    for (const room of this.rooms.values()) {
      if (!room.open) continue;
      totals[room.sectorId].humans += room.humans;
      totals[room.sectorId].machines += room.machines;
    }
    return totals;
  }

  clear(): void {
    this.rooms.clear();
  }
}
