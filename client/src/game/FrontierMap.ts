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

export interface FrontierRenderOptions {
  /** Live connection/error message from main.ts (e.g. "CONNECTING…"). */
  onlineStatus?: string | null;
}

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
  return !score || score.humans === score.machines
    ? "even"
    : score.humans > score.machines
      ? "humans"
      : "machines";
}

function pilotWord(count: number): string {
  return count === 1 ? "pilot" : "pilots";
}

export function renderFrontier(
  selected: SectorId,
  snapshot: FrontierSnapshot | null,
  loading: boolean,
  failed: boolean,
  options: FrontierRenderOptions = {},
): string {
  const base = import.meta.env.BASE_URL;
  const selectedMeta = FRONTIER_SECTORS.find((s) => s.id === selected) ?? FRONTIER_SECTORS[0];
  const score = snapshot?.sectors.find((s) => s.id === selected);
  const map = MAPS[selected];
  const total = score ? score.humans + score.machines : 0;
  const share = total && score ? (score.humans / total) * 100 : 50;

  const totalLive = totalActivePilots(snapshot);
  const featured: SectorId = snapshot?.featuredSector ?? currentFeaturedSector();
  const recommended = pickRecommendedSector(snapshot, featured);
  const selectedLive = sectorActivePilots(score);
  const isSelectedFeatured = selected === featured;

  // Compact header shortcut pill — avoids duplicating the sidebar deploy CTA
  // when the user already has the quiet Priority Frontline selected.
  const headerPill = failed
    ? `<span class="frontier-status-pill error">Totals unavailable</span>`
    : totalLive > 0
      ? `<button type="button" id="frontier-join-active" class="frontier-quick-pill active" data-sector="${recommended}">
           <span class="frontier-pulse-dot" aria-hidden="true"></span>
           <span>${totalLive} live · <strong>${MAPS[recommended].name}</strong></span>
           <span class="frontier-quick-act">Join ↗</span>
         </button>`
      : !isSelectedFeatured
        ? `<button type="button" id="frontier-join-active" class="frontier-quick-pill frontline" data-sector="${featured}">
             <span class="frontier-gold-dot" aria-hidden="true"></span>
             <span>Frontline: <strong>${MAPS[featured].name}</strong></span>
             <span class="frontier-quick-act">Deploy ↗</span>
           </button>`
        : `<span class="frontier-status-pill">
             <span class="frontier-gold-dot" aria-hidden="true"></span>
             Priority Frontline · <strong>${MAPS[featured].name}</strong>
           </span>`;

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
        <span class="frontier-designation">SEC ${sector.designation}${badge}</span>
        <strong>${name}</strong>
        <span class="frontier-node-score">${tally ? `<em class="humans">${tally.humans}</em><span>/</span><em class="machines">${tally.machines}</em>` : "— <span>/</span> —"}</span>
      </span>
    </button>`;
  }).join("");

  const sideBadge =
    selectedLive > 0
      ? `<span class="frontier-side-badge live"><span class="frontier-pulse-dot" aria-hidden="true"></span>${selectedLive} LIVE</span>`
      : isSelectedFeatured
        ? `<span class="frontier-side-badge frontline">PRIORITY FRONTLINE</span>`
        : "";

  const selectedLiveLine = failed
    ? `<p class="frontier-sector-live error">Could not reach frontier server — refresh to retry.</p>`
    : selectedLive > 0
      ? `<p class="frontier-sector-live live"><span class="frontier-pulse-dot" aria-hidden="true"></span>${selectedLive} ${pilotWord(selectedLive)} in combat (${score?.activeHumans ?? 0} Commonwealth · ${score?.activeMachines ?? 0} Novari)</p>`
      : `<p class="frontier-sector-live">No human pilots in sector · AI fleets standing by</p>`;

  const recentList = (snapshot?.recent ?? []).slice(0, 3);
  const recentBlock =
    !failed && snapshot
      ? `<div class="frontier-recent" aria-label="Recent frontier battles">
           <div class="frontier-recent-label">RECENT VICTORIES</div>
           ${
             recentList.length > 0
               ? `<ul class="frontier-recent-list">${recentList
                   .map(
                     (b) =>
                       `<li><span class="frontier-recent-dot ${b.winner}" aria-hidden="true"></span><span class="frontier-recent-text"><span class="${b.winner}">${b.winner === "humans" ? "Commonwealth" : "Novari"}</span> won <strong>${MAPS[b.sectorId].name}</strong></span><span class="frontier-recent-age">${formatRelativeTime(b.endedAt)}</span></li>`,
                   )
                   .join("")}</ul>`
               : `<p class="frontier-recent-empty">No battles recorded yet — claim the first victory.</p>`
           }
         </div>`
      : "";

  const connecting = options.onlineStatus === "CONNECTING…";
  const statusError =
    options.onlineStatus && !connecting
      ? `<div class="frontier-deploy-error" role="status">${options.onlineStatus}</div>`
      : "";
  const deployLabel = connecting
    ? "CONNECTING…"
    : selectedLive > 0
      ? `Join Battle · ${map.name}`
      : `Deploy to ${map.name}`;

  return `<section class="frontier" aria-label="Frontier sector selection">
    <div class="frontier-heading">
      <div class="frontier-heading-copy">
        <span class="frontier-eyebrow">MULTIPLAYER · PERSISTENT FRONTIER</span>
        <h2>Choose where you fight</h2>
      </div>
      <div class="frontier-toolbar">
        ${headerPill}
        <button type="button" id="frontier-refresh" ${loading ? "disabled" : ""} aria-live="polite">${loading ? "Updating…" : "↻ Refresh"}</button>
      </div>
    </div>

    <div class="frontier-workspace">
      <div class="frontier-chart" role="group" aria-label="Seven sectors along the Meridian Approach">
        <img class="frontier-background" src="${base}map-art/frontier.webp" alt="Amber asteroid fields, violet nebulae, a desert planet and storm clouds along the edge of dark space" width="1832" height="859">
        <div class="frontier-chart-shade" aria-hidden="true"></div>
        <div class="frontier-meridian">THE LAST MERIDIAN<span>LIMIT OF KNOWN SPACE</span></div>
        <div class="frontier-planet">DESERT WORLD<span>FRONTIER LANDMARK</span></div>
        ${nodes}
        <div class="frontier-legend">
          <span class="humans">● Commonwealth</span>
          <span class="machines">● Novari</span>
          <span class="frontier-legend-live">● Live combat</span>
          <span class="frontier-legend-note">Victories · lead is not ownership</span>
        </div>
      </div>

      <aside class="frontier-sidebar" aria-label="Selected sector briefing">
        <div class="frontier-side-art">
          <img src="${base}map-art/${selected}.webp" alt="${map.name} battlefield" width="768" height="432">
          <div class="frontier-side-scrim" aria-hidden="true"></div>
          <div class="frontier-side-tags">
            <span class="frontier-side-sec">SECTOR ${selectedMeta.designation}</span>
            ${sideBadge}
          </div>
          <h3>${map.name}</h3>
        </div>

        <div class="frontier-side-body">
          <p class="frontier-side-blurb">${map.blurb}</p>
          ${selectedLiveLine}

          <div class="frontier-tally">
            <div class="frontier-counts">
              <div class="humans"><span>COMMONWEALTH</span><strong>${score?.humans ?? "—"}</strong></div>
              <span class="frontier-versus">${score ? sectorStanding(score) : "UNAVAILABLE"}</span>
              <div class="machines"><span>NOVARI</span><strong>${score?.machines ?? "—"}</strong></div>
            </div>
            <div class="frontier-balance ${total ? "" : "empty"}" aria-hidden="true"><span style="width:${share}%"></span></div>
          </div>

          ${recentBlock}
        </div>

        <div class="frontier-side-foot">
          ${statusError}
          <button type="button" id="frontier-deploy"${connecting ? " disabled" : ""}>
            <span>${deployLabel}</span>
            <span aria-hidden="true">↗</span>
          </button>
          <p class="frontier-side-hint">Normal AI fills open seats · Share URL after launch to invite friends.</p>
        </div>
      </aside>
    </div>
  </section>`;
}
