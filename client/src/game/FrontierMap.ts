import {
  FRONTIER_SECTORS,
  MAPS,
  currentFeaturedSector,
  formatRelativeTime,
  isSectorId,
  pickRecommendedSector,
  sectorActivePilots,
  sectorStanding,
  totalActivePilots,
  type FrontierSnapshot,
  type RecentBattle,
  type SectorId,
  type SectorScore,
} from "@space-duel/shared";
import { SERVER_URL } from "../net/NetClient";
import "./frontier.css";

function validCount(value: unknown): number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : 0;
}

function parseRecent(raw: unknown): RecentBattle[] {
  if (!Array.isArray(raw)) return [];
  const out: RecentBattle[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const r = item as Partial<RecentBattle>;
    if (
      isSectorId(r.sectorId) &&
      (r.winner === "humans" || r.winner === "machines") &&
      typeof r.endedAt === "number" &&
      Number.isFinite(r.endedAt) &&
      typeof r.durationMs === "number" &&
      Number.isFinite(r.durationMs) &&
      r.durationMs >= 0
    ) {
      out.push({
        sectorId: r.sectorId,
        winner: r.winner,
        endedAt: r.endedAt,
        durationMs: r.durationMs,
      });
    }
  }
  return out;
}

export async function fetchFrontier(): Promise<FrontierSnapshot> {
  const url = new URL(SERVER_URL);
  url.protocol = url.protocol === "wss:" ? "https:" : "http:";
  url.pathname = `${url.pathname.replace(/\/$/, "")}/frontier`;
  url.search = "";
  url.hash = "";
  const response = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(5000) });
  if (!response.ok) throw new Error("Frontier unavailable");
  const data = (await response.json()) as FrontierSnapshot;
  if (
    !Array.isArray(data.sectors) ||
    data.sectors.length !== FRONTIER_SECTORS.length ||
    new Set(data.sectors.map((s) => s.id)).size !== FRONTIER_SECTORS.length ||
    !data.sectors.every(
      (s) =>
        isSectorId(s.id) &&
        Number.isSafeInteger(s.humans) &&
        s.humans >= 0 &&
        Number.isSafeInteger(s.machines) &&
        s.machines >= 0,
    )
  ) {
    throw new Error("Invalid frontier totals");
  }
  return {
    sectors: data.sectors.map((s) => ({
      id: s.id,
      humans: s.humans,
      machines: s.machines,
      activeHumans: validCount(s.activeHumans),
      activeMachines: validCount(s.activeMachines),
    })),
    featuredSector: isSectorId(data.featuredSector)
      ? data.featuredSector
      : currentFeaturedSector(),
    recent: parseRecent(data.recent),
    updatedAt: typeof data.updatedAt === "string" ? data.updatedAt : new Date().toISOString(),
  };
}

function leadClass(score?: SectorScore): string {
  return !score || score.humans === score.machines ? "even" : score.humans > score.machines ? "humans" : "machines";
}

function pilotWord(count: number): string {
  return count === 1 ? "pilot" : "pilots";
}

export function renderFrontier(
  selected: SectorId,
  snapshot: FrontierSnapshot | null,
  loading: boolean,
  failed: boolean,
): string {
  const base = import.meta.env.BASE_URL;
  const score = snapshot?.sectors.find((s) => s.id === selected);
  const map = MAPS[selected];
  const total = score ? score.humans + score.machines : 0;
  const share = total && score ? (score.humans / total) * 100 : 50;

  const totalLive = totalActivePilots(snapshot);
  const featured: SectorId = snapshot?.featuredSector ?? currentFeaturedSector();
  const recommended = pickRecommendedSector(snapshot, featured);
  const recScore = snapshot?.sectors.find((s) => s.id === recommended);
  const recLive = sectorActivePilots(recScore);
  const selectedLive = sectorActivePilots(score);

  const liveSummary = loading
    ? "Updating frontier…"
    : failed
      ? "Totals unavailable"
      : totalLive > 0
        ? `${totalLive} ${pilotWord(totalLive)} in combat`
        : "Recorded battle victories";

  const spotlight = !failed
    ? totalLive > 0
      ? `<div class="frontier-spotlight active">
          <div class="frontier-spotlight-copy">
            <span class="frontier-spotlight-kicker"><span class="frontier-pulse-dot" aria-hidden="true"></span>LIVE COMBAT · ${totalLive} ${pilotWord(totalLive).toUpperCase()} ONLINE</span>
            <strong>${MAPS[recommended].name}</strong>
            <span>${recLive} ${pilotWord(recLive)} in sector (${recScore?.activeHumans ?? 0} Commonwealth · ${recScore?.activeMachines ?? 0} Novari)</span>
          </div>
          <button type="button" id="frontier-join-active" data-sector="${recommended}">Join Active Battle <span aria-hidden="true">↗</span></button>
        </div>`
      : `<div class="frontier-spotlight frontline">
          <div class="frontier-spotlight-copy">
            <span class="frontier-spotlight-kicker">PRIORITY FRONTLINE</span>
            <strong>${MAPS[featured].name}</strong>
            <span>No human pilots in sector yet — deploy here so incoming pilots meet in the same battle.</span>
          </div>
          <button type="button" id="frontier-join-active" data-sector="${featured}">Deploy to Frontline <span aria-hidden="true">↗</span></button>
        </div>`
    : "";

  const nodes = FRONTIER_SECTORS.map((sector) => {
    const tally = snapshot?.sectors.find((s) => s.id === sector.id);
    const active = sectorActivePilots(tally);
    const isFeatured = sector.id === featured;
    const name = MAPS[sector.id].name;
    const classes = [
      "frontier-sector",
      leadClass(tally),
      selected === sector.id ? "selected" : "",
      active > 0 ? "live" : "",
      isFeatured ? "featured" : "",
    ]
      .filter(Boolean)
      .join(" ");
    const badge =
      active > 0
        ? `<span class="frontier-node-live">${active} LIVE</span>`
        : isFeatured
          ? `<span class="frontier-node-tag">FRONTLINE</span>`
          : "";
    const ariaLive = active > 0 ? `, ${active} ${pilotWord(active)} in combat` : "";
    return `<button type="button" class="${classes}"
      data-map="${sector.id}" style="--sector-x:${sector.x}%;--sector-y:${sector.y}%"
      aria-pressed="${selected === sector.id}" aria-label="${name}, ${tally ? `${tally.humans} Commonwealth victories, ${tally.machines} Novari victories` : "totals unavailable"}${ariaLive}">
      <span class="frontier-beacon" aria-hidden="true"></span>
      <span class="frontier-node-label">
        <span class="frontier-designation">SECTOR ${sector.designation}${badge}</span>
        <strong>${name}</strong>
        <span class="frontier-node-score">${tally ? `${tally.humans} <span> / </span> ${tally.machines}` : "— / —"}</span>
      </span>
    </button>`;
  }).join("");

  const selectedLiveLine = failed
    ? ""
    : selectedLive > 0
      ? `<p class="frontier-sector-live live"><span class="frontier-pulse-dot" aria-hidden="true"></span>${selectedLive} ${pilotWord(selectedLive)} in combat (${score?.activeHumans ?? 0} Commonwealth · ${score?.activeMachines ?? 0} Novari)</p>`
      : `<p class="frontier-sector-live">${selected === featured ? "Priority Frontline · " : ""}No human pilots in sector yet — AI fleets standing by</p>`;

  const recentList = snapshot?.recent ?? [];
  const recentBlock =
    !failed && snapshot
      ? `<div class="frontier-recent" aria-label="Recent frontier battles">
          <span class="frontier-recent-label">RECENT BATTLES</span>
          ${
            recentList.length > 0
              ? `<ul class="frontier-recent-list">${recentList
                  .map(
                    (b) =>
                      `<li><span class="frontier-recent-dot ${b.winner}" aria-hidden="true"></span><span class="${b.winner}">${b.winner === "humans" ? "Commonwealth" : "Novari"}</span> won <strong>${MAPS[b.sectorId].name}</strong> <span class="frontier-recent-age">${formatRelativeTime(b.endedAt)}</span></li>`,
                  )
                  .join("")}</ul>`
              : `<span class="frontier-recent-empty">No battles recorded yet — claim the first victory.</span>`
          }
        </div>`
      : "";

  return `<section class="frontier" aria-label="Frontier sector selection">
    <div class="frontier-heading"><div><span class="frontier-eyebrow">MULTIPLAYER · FRONTIER RECORD</span>
      <h2>Choose where you fight.</h2></div>
      <div class="frontier-live"><span aria-live="polite">${liveSummary}</span>
        <button type="button" id="frontier-refresh" ${loading ? "disabled" : ""}>Refresh</button></div></div>
    ${spotlight}
    <div class="frontier-chart" role="group" aria-label="Seven sectors along the Meridian Approach">
      <img class="frontier-background" src="${base}map-art/frontier.webp" alt="Amber asteroid fields, violet nebulae, a desert planet and storm clouds along the edge of dark space" width="1832" height="859">
      <div class="frontier-chart-shade" aria-hidden="true"></div>
      <div class="frontier-meridian">THE LAST MERIDIAN<span>LIMIT OF KNOWN SPACE</span></div>
      <div class="frontier-planet">DESERT WORLD<span>FRONTIER LANDMARK</span></div>
      ${nodes}
      <div class="frontier-legend"><span class="humans">● Commonwealth</span><span class="machines">● Novari</span><span class="frontier-legend-live">● Live combat</span><span>Victories · lead is not ownership</span></div>
    </div>
    <div class="frontier-briefing">
      <img src="${base}map-art/${selected}.webp" alt="${map.name} battlefield" width="768" height="432">
      <div class="frontier-brief-copy"><span class="frontier-eyebrow">SELECTED SECTOR</span><h3>${map.name}</h3><p>${map.blurb}</p>
        ${selectedLiveLine}
        <p class="frontier-standing ${leadClass(score)}">${score ? sectorStanding(score) : "Victory totals unavailable"}</p></div>
      <div class="frontier-tally"><div class="frontier-counts"><div class="humans"><span>COMMONWEALTH</span><strong>${score?.humans ?? "—"}</strong></div>
        <span class="frontier-versus">VICTORIES</span><div class="machines"><span>NOVARI</span><strong>${score?.machines ?? "—"}</strong></div></div>
        <div class="frontier-balance ${total ? "" : "empty"}" aria-hidden="true"><span style="width:${share}%"></span></div>
        <button type="button" id="frontier-deploy">${selectedLive > 0 ? `Join Battle in ${map.name}` : `Deploy to ${map.name}`} <span aria-hidden="true">↗</span></button></div>
    </div>
    ${recentBlock}
    <p class="frontier-footnote">${failed ? "Could not reach the frontier record. Refresh to retry. " : ""}Each completed online battle records one faction victory. AI fills open seats. Normal difficulty for every sector. All sectors remain open.</p>
  </section>`;
}
