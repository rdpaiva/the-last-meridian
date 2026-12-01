import { FRONTIER_SECTORS, MAPS, isSectorId, sectorStanding, type FrontierSnapshot, type SectorId, type SectorScore } from "@space-duel/shared";
import { SERVER_URL } from "../net/NetClient";
import "./frontier.css";

export async function fetchFrontier(): Promise<FrontierSnapshot> {
  const url = new URL(SERVER_URL);
  url.protocol = url.protocol === "wss:" ? "https:" : "http:";
  url.pathname = `${url.pathname.replace(/\/$/, "")}/frontier`;
  url.search = "";
  url.hash = "";
  const response = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(5000) });
  if (!response.ok) throw new Error("Frontier unavailable");
  const data = await response.json() as FrontierSnapshot;
  if (!Array.isArray(data.sectors) || data.sectors.length !== FRONTIER_SECTORS.length ||
    new Set(data.sectors.map((s) => s.id)).size !== FRONTIER_SECTORS.length ||
    !data.sectors.every((s) => isSectorId(s.id) &&
      Number.isSafeInteger(s.humans) && s.humans >= 0 &&
      Number.isSafeInteger(s.machines) && s.machines >= 0)) throw new Error("Invalid frontier totals");
  return data;
}

function leadClass(score?: SectorScore): string {
  return !score || score.humans === score.machines ? "even" : score.humans > score.machines ? "humans" : "machines";
}

export function renderFrontier(selected: SectorId, snapshot: FrontierSnapshot | null, loading: boolean, failed: boolean): string {
  const base = import.meta.env.BASE_URL;
  const score = snapshot?.sectors.find((s) => s.id === selected);
  const map = MAPS[selected];
  const total = score ? score.humans + score.machines : 0;
  const share = total && score ? score.humans / total * 100 : 50;
  const nodes = FRONTIER_SECTORS.map((sector) => {
    const tally = snapshot?.sectors.find((s) => s.id === sector.id);
    const name = MAPS[sector.id].name;
    return `<button type="button" class="frontier-sector ${leadClass(tally)}${selected === sector.id ? " selected" : ""}"
      data-map="${sector.id}" style="--sector-x:${sector.x}%;--sector-y:${sector.y}%"
      aria-pressed="${selected === sector.id}" aria-label="${name}, ${tally ? `${tally.humans} Commonwealth victories, ${tally.machines} Novari victories` : "totals unavailable"}">
      <span class="frontier-beacon" aria-hidden="true"></span>
      <span class="frontier-node-label"><span class="frontier-designation">SECTOR ${sector.designation}</span>
        <strong>${name}</strong><span class="frontier-node-score">${tally ? `${tally.humans} <span> / </span> ${tally.machines}` : "— / —"}</span></span>
    </button>`;
  }).join("");
  return `<section class="frontier" aria-label="Frontier sector selection">
    <div class="frontier-heading"><div><span class="frontier-eyebrow">MULTIPLAYER · FRONTIER RECORD</span>
      <h2>Choose where you fight.</h2></div>
      <div class="frontier-live"><span aria-live="polite">${loading ? "Updating totals…" : failed ? "Totals unavailable" : "Recorded battle victories"}</span>
        <button type="button" id="frontier-refresh" ${loading ? "disabled" : ""}>Refresh</button></div></div>
    <div class="frontier-chart" role="group" aria-label="Seven sectors along the Meridian Approach">
      <img class="frontier-background" src="${base}map-art/frontier.webp" alt="Amber asteroid fields, violet nebulae, a desert planet and storm clouds along the edge of dark space" width="1832" height="859">
      <div class="frontier-chart-shade" aria-hidden="true"></div>
      <div class="frontier-meridian">THE LAST MERIDIAN<span>LIMIT OF KNOWN SPACE</span></div>
      <div class="frontier-planet">DESERT WORLD<span>FRONTIER LANDMARK</span></div>
      ${nodes}
      <div class="frontier-legend"><span class="humans">● Commonwealth</span><span class="machines">● Novari</span><span>Victories · lead is not ownership</span></div>
    </div>
    <div class="frontier-briefing">
      <img src="${base}map-art/${selected}.webp" alt="${map.name} battlefield" width="768" height="432">
      <div class="frontier-brief-copy"><span class="frontier-eyebrow">SELECTED SECTOR</span><h3>${map.name}</h3><p>${map.blurb}</p>
        <p class="frontier-standing ${leadClass(score)}">${score ? sectorStanding(score) : "Victory totals unavailable"}</p></div>
      <div class="frontier-tally"><div class="frontier-counts"><div class="humans"><span>COMMONWEALTH</span><strong>${score?.humans ?? "—"}</strong></div>
        <span class="frontier-versus">VICTORIES</span><div class="machines"><span>NOVARI</span><strong>${score?.machines ?? "—"}</strong></div></div>
        <div class="frontier-balance ${total ? "" : "empty"}" aria-hidden="true"><span style="width:${share}%"></span></div>
        <button type="button" id="frontier-deploy">Deploy to ${map.name} <span aria-hidden="true">↗</span></button></div>
    </div>
    <p class="frontier-footnote">${failed ? "Could not reach the frontier record. Refresh to retry. " : ""}Each completed online battle records one faction victory. AI fills open seats. Normal difficulty for every sector. All sectors remain open.</p>
  </section>`;
}
