import { GameConfig, PILOT_NAME_MAX, type ShipTypeId } from "@space-duel/shared";
import { FACTION_THEME, opposing, type Faction } from "@space-duel/shared";
import {
  hasSavedLoadout,
  hasCompletedFlightSchool,
  hasSeenIntro,
  loadPilotName,
  loadSavedLoadout,
  loadSavedMode,
  saveLoadout,
  saveMode,
  savePilotName,
  type PlayerLoadout,
} from "./Loadout";
import {
  EXPOSED_MAP_IDS,
  MAPS,
  loadSavedMapSelection,
  saveMapSelection,
  type MapId,
} from "./Maps";
import {
  DIFFICULTIES,
  DIFFICULTY_ORDER,
  loadSavedDifficulty,
  saveDifficulty,
  type DifficultyId,
} from "./Difficulty";
import type { ShipPreview } from "./ShipPreview";
import {
  isGraphicsQuality,
  loadGraphicsQuality,
  saveGraphicsQuality,
  type GraphicsQuality,
} from "./GraphicsQuality";
import { inviteRoomId } from "../net/NetClient";
import { overrideCount } from "./ConfigOverrides";
import {
  FRONTIER_SECTORS,
  isSectorId,
  pickRecommendedSector,
  type FrontierSnapshot,
  type SectorId,
} from "@space-duel/shared";
import { fetchFrontier, renderFrontier } from "./FrontierMap";

/** How a launch leaves the splash: offline solo, or a server match. */
export type LaunchMode = "solo" | "online";

/** Splash-owned transitions the loadout hands off to — main.ts supplies
 *  them (it owns the splash state machine). */
export interface LoadoutActions {
  replayIntro(): void;
  openSettings(): void;
  /** Open the map editor (MapEditor.ts — arena authoring, admin tooling). */
  openMapEditor(): void;
  /** Open the Field Manual card deck (FieldManual.ts). */
  openManual(): void;
  /** Launch the guided solo training scenario. */
  startFlightSchool(): void;
}

/**
 * The loadout stage of the splash flow — and the splash's front door:
 *   1 — HOME: atmospheric title screen with direct-entry Solo / Multiplayer
 *       cards (plus one-click Quick Play / Frontier for returning pilots) and
 *       a compact utility strip for Flight School, Field Manual, Story Primer,
 *       and Controls.
 *   2 — HANGAR: faction portrait cards, compact ship roster, and live 3D
 *       turntable preview with stats.
 *   3 — MISSION: art-first 4×2 arena gallery + compact difficulty/seat bar
 *       (solo), or the zero-scroll 2-column Frontier command table (online).
 *
 * Persistent chrome stays lean: one top bar (brand/breadcrumbs + inline
 * editable pilot callsign + Options popover) and one single-row bottom rail.
 */

const FACTION_PORTRAIT: Record<Faction, string | null> = {
  humans: null,
  machines: null,
};

/** Video (no extension) played once on faction select (null = use still portrait). */
const FACTION_VIDEO: Record<Faction, string | null> = {
  humans: "videos/human-pilot-selection",
  machines: "videos/novari-pilot",
};

/** One-word flavor tag shown above each faction's name on its card. */
const FACTION_TAG: Record<Faction, string> = {
  humans: "BASELINE HUMANITY",
  machines: "THE ASCENDANCY",
};

/** One-line pitch for the selected side (story bible §2). */
const FACTION_DESC: Record<Faction, string> = {
  humans:
    "Surviving baseline humanity. Disciplined carrier fleets holding the line of the Severance — fighting to prevent a second collapse.",
  machines:
    "Enhanced humans bound by the Thread the Loom wove into them. Cast out as a threat — fighting for their freedom along the Last Meridian.",
};

/** Display strings per catalog ship (canon naming — story bible §8). */
export const SHIP_INFO: Record<
  ShipTypeId,
  { name: string; role: string; summary: string; blurb: string }
> = {
  spitfire: {
    name: "Spitfire",
    role: "Interceptor",
    summary: "Fast Commonwealth dogfighter",
    blurb:
      "Fast and agile, with a forgiving hull and a full heat-seeker rack — the Commonwealth's all-rounder.",
  },
  breaker: {
    name: "Breaker",
    role: "Heavy Gunship",
    summary: "Armored Commonwealth weapons truck",
    blurb:
      "Armored weapons truck. The best sustained guns in the catalog, double missile rack, ponderous turn — lead your targets.",
  },
  wraith: {
    name: "Wraith",
    role: "Interceptor",
    summary: "Fast Novari strike craft",
    blurb:
      "Novari knife-fighter built for speed, precision, and close-range dogfighting. Fastest ship there is — light hull, no missiles.",
  },
  reaver: {
    name: "Reaver",
    role: "Heavy Gunship",
    summary: "Heavy Novari siege platform",
    blurb:
      "Scythe-winged siege platform. The toughest hull, the heaviest bolts, and the biggest missile rack — paid for in speed.",
  },
};

const GRAPHICS_OPTIONS: readonly { id: GraphicsQuality; label: string }[] = [
  { id: "performance", label: "Perf" },
  { id: "balanced", label: "Balanced" },
  { id: "sharp", label: "Sharp" },
];

/** The arena-picker options: public maps (catalog order) then Random. */
const MAP_OPTIONS: MapId[] = [...EXPOSED_MAP_IDS, "random"];

/** Cinematic arena artwork; paths are resolved against Vite's /play/ base. */
const MAP_ART: Partial<Record<MapId, string>> = {
  openVoid: "map-art/openVoid.webp",
  asteroidBelt: "map-art/asteroidBelt.webp",
  theCrossfire: "map-art/theCrossfire.webp",
  nebulaVeil: "map-art/nebulaVeil.webp",
  theWreck: "map-art/theWreck.webp",
  theTempest: "map-art/theTempest.webp",
  theEye: "map-art/theEye.webp",
};

/** Observer is developer doctrine tooling, like Match Settings/Map Editor —
 *  available from the local Vite dev server, stripped from production builds. */
const SHOW_OBSERVER = import.meta.env.DEV;

function mapCardInfo(id: MapId): { name: string; blurb: string } {
  if (id === "random") {
    return { name: "Random", blurb: "A different arena every match." };
  }
  const m = MAPS[id];
  return { name: m.name, blurb: m.blurb };
}

const THUMB_WORLD_HALF = 900;

/**
 * A top-down tactical schematic of a map, drawn straight from its MapConfig.
 */
function mapThumbnailSvg(id: MapId): string {
  const back = `<rect x="2" y="2" width="96" height="96" rx="4" fill="#0a0c15" stroke="rgba(120,140,200,0.3)" stroke-width="1"/>`;
  const wrap = (inner: string): string =>
    `<svg viewBox="0 0 100 100" preserveAspectRatio="xMidYMid meet" xmlns="http://www.w3.org/2000/svg">${back}${inner}</svg>`;

  if (id === "random") {
    return wrap(
      `<text x="50" y="50" dy="0.35em" text-anchor="middle" font-size="46" font-weight="700" fill="rgba(180,190,254,0.85)" font-family="ui-sans-serif, system-ui, sans-serif">?</text>`,
    );
  }

  const m = MAPS[id];
  const ax = GameConfig.arena.halfWidth;
  const az = GameConfig.arena.halfDepth;
  const sx = (x: number): string => (50 + (x / THUMB_WORLD_HALF) * 48).toFixed(1);
  const sy = (z: number): string => (50 - (z / THUMB_WORLD_HALF) * 48).toFixed(1);
  const sr = (r: number): string => ((r / THUMB_WORLD_HALF) * 48).toFixed(1);

  const parts: string[] = [];
  for (const z of m.nebulaZones) {
    parts.push(
      `<circle cx="${sx(z.xFrac * ax)}" cy="${sy(z.zFrac * az)}" r="${sr(z.radius)}" fill="rgba(150,90,210,0.32)"/>`,
    );
  }
  const regions = m.asteroids.regions;
  if (regions && regions.length > 0) {
    for (const rg of regions) {
      parts.push(
        `<circle cx="${sx(rg.x)}" cy="${sy(rg.z)}" r="${sr(rg.radius)}" fill="rgba(150,150,165,0.28)"/>`,
      );
    }
  } else if (m.asteroids.count > 0) {
    const n = Math.min(18, m.asteroids.count);
    for (let i = 0; i < n; i++) {
      const ang = i * 2.4;
      const rad = Math.sqrt((i + 0.5) / n) * 520;
      parts.push(
        `<circle cx="${sx(Math.cos(ang) * rad)}" cy="${sy(Math.sin(ang) * rad)}" r="1.6" fill="rgba(150,150,165,0.5)"/>`,
      );
    }
  }
  for (const h of m.hazards ?? []) {
    if (h.kind !== "hulk") continue;
    const rects = GameConfig.mothership.hullRects[h.source];
    let hw = 0;
    let z0 = Infinity;
    let z1 = -Infinity;
    for (const rc of rects) {
      hw = Math.max(hw, rc.halfWidth);
      z0 = Math.min(z0, rc.z0);
      z1 = Math.max(z1, rc.z1);
    }
    const sc = h.scale ?? 1;
    const wpx = ((2 * hw * sc) / THUMB_WORLD_HALF) * 48;
    const dpx = (((z1 - z0) * sc) / THUMB_WORLD_HALF) * 48;
    parts.push(
      `<rect x="${(parseFloat(sx(h.x)) - wpx / 2).toFixed(1)}" y="${(parseFloat(sy(h.z)) - dpx / 2).toFixed(1)}" width="${wpx.toFixed(1)}" height="${dpx.toFixed(1)}" rx="1" fill="rgba(70,72,82,0.9)"/>`,
    );
  }
  for (const station of m.stations ?? []) {
    const x = parseFloat(sx(station.xFrac * ax));
    const y = parseFloat(sy(station.zFrac * az));
    parts.push(
      `<path d="M ${x} ${y - 2} L ${x + 2} ${y} L ${x} ${y + 2} L ${x - 2} ${y} Z" fill="#b7e6b4" stroke="#14251c" stroke-width="0.6"/>`,
    );
  }
  const cx = (parseFloat(sx(0)) - 8).toFixed(1);
  for (const cz of [m.carrierZ.player, m.carrierZ.enemy]) {
    parts.push(
      `<rect x="${cx}" y="${(parseFloat(sy(cz)) - 2).toFixed(1)}" width="16" height="4" rx="1.5" fill="#9aa6c8"/>`,
    );
  }
  return wrap(parts.join(""));
}

function gunsDps(id: ShipTypeId): number {
  const t = GameConfig.shipTypes[id];
  return (t.laserDamage * 1000) / t.fireCooldownMs;
}

const ALL_IDS = Object.keys(GameConfig.shipTypes) as ShipTypeId[];
const MAX_STAT = {
  speed: Math.max(...ALL_IDS.map((id) => GameConfig.shipTypes[id].maxSpeed)),
  turn: Math.max(...ALL_IDS.map((id) => GameConfig.shipTypes[id].rotationSpeed)),
  hull: Math.max(...ALL_IDS.map((id) => GameConfig.shipTypes[id].maxHp)),
  guns: Math.max(...ALL_IDS.map(gunsDps)),
  missiles: Math.max(...ALL_IDS.map((id) => GameConfig.shipTypes[id].missileAmmo)),
};

type Row = "mode" | "faction" | "ship" | "difficulty" | "map" | "role";
type Step = 1 | 2 | 3;

export class LoadoutMenu {
  private mode: LaunchMode;
  private faction: Faction;
  private shipType: ShipTypeId;
  private difficulty: DifficultyId;
  private mapSelection: MapId;
  private spectate = false;
  private step: Step = 1;
  private activeRow: Row = "mode";
  private detached = false;
  private optionsOpen = false;
  private onlineStatus: string | null = null;
  private frontierSnapshot: FrontierSnapshot | null = null;
  private frontierRequested = false;
  private frontierLoading = false;
  private frontierFailed = false;
  private frontierManualPick = false;
  private frontierPollTimer: number | null = null;

  constructor(
    private readonly root: HTMLElement,
    private readonly preview: ShipPreview,
    private readonly onPlay: (mode: LaunchMode) => void,
    private readonly actions: LoadoutActions,
  ) {
    const saved = loadSavedLoadout();
    this.faction = saved.faction;
    this.shipType = saved.shipType;
    this.difficulty = loadSavedDifficulty();
    this.mapSelection = loadSavedMapSelection();
    this.mode = inviteRoomId() ? "online" : loadSavedMode();
    this.wireControlsOverlay();
    this.render();
    window.addEventListener("keydown", this.onKeyDown);
    document.addEventListener("pointerdown", this.onDocPointerDown);
  }

  get loadout(): PlayerLoadout {
    return { faction: this.faction, shipType: this.shipType };
  }

  get spectateSelected(): boolean {
    return SHOW_OBSERVER && this.spectate;
  }

  commit(): PlayerLoadout {
    this.stopFrontierPolling();
    this.optionsOpen = false;
    if (!this.detached) {
      this.detached = true;
      window.removeEventListener("keydown", this.onKeyDown);
      document.removeEventListener("pointerdown", this.onDocPointerDown);
      this.saveAll();
    }
    return this.loadout;
  }

  setOnlineStatus(text: string | null): void {
    this.onlineStatus = text;
    if (this.detached) {
      this.detached = false;
      window.addEventListener("keydown", this.onKeyDown);
      document.addEventListener("pointerdown", this.onDocPointerDown);
      this.syncFrontierPolling();
    }
    this.render();
  }

  refresh(): void {
    this.render();
  }

  private rows(): readonly Row[] {
    if (this.step === 1) return ["mode"];
    if (this.step === 2) return ["faction", "ship"];
    if (this.mode === "solo") {
      return SHOW_OBSERVER ? ["map", "difficulty", "role"] : ["map", "difficulty"];
    }
    return inviteRoomId() ? [] : ["map"];
  }

  private readonly onDocPointerDown = (e: PointerEvent): void => {
    if (!this.optionsOpen) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest(".lo-options-wrap")) return;
    this.optionsOpen = false;
    this.render();
  };

  private readonly onKeyDown = (e: KeyboardEvent): void => {
    if (document.getElementById("splash")?.dataset.state !== "factionSelect") return;
    const overlay = document.getElementById("controls-overlay");
    if (overlay?.classList.contains("open")) {
      if (e.code === "Escape" || e.code === "Enter") {
        e.preventDefault();
        overlay.classList.remove("open");
      }
      return;
    }
    if (document.getElementById("field-manual")?.classList.contains("open")) return;
    const target = e.target as HTMLElement | null;
    if (target && ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName)) return;

    if (this.optionsOpen && e.code === "Escape") {
      e.preventDefault();
      this.optionsOpen = false;
      this.render();
      return;
    }

    switch (e.code) {
      case "Enter":
        if (target?.tagName === "BUTTON") return;
        e.preventDefault();
        if (this.step === 1 && this.canContinue()) this.continueSaved(this.mode);
        else if (this.step < 3) this.advance();
        else this.onPlay(this.mode);
        break;
      case "Escape":
      case "Backspace":
        if (this.step > 1) {
          e.preventDefault();
          this.goStep((this.step - 1) as Step);
        }
        break;
      case "ArrowUp":
      case "ArrowDown": {
        const rows = this.rows();
        if (rows.length === 0) break;
        const dir = e.code === "ArrowDown" ? 1 : -1;
        const i = Math.max(0, rows.indexOf(this.activeRow));
        this.activeRow = rows[(i + dir + rows.length) % rows.length];
        e.preventDefault();
        this.render();
        this.scrollActiveSelectionIntoView();
        break;
      }
      case "ArrowLeft":
      case "ArrowRight": {
        const dir = e.code === "ArrowRight" ? 1 : -1;
        if (this.rows().length === 0) break;
        if (this.activeRow === "mode") {
          this.mode = this.mode === "solo" ? "online" : "solo";
        } else if (this.activeRow === "faction") {
          this.setFaction(opposing(this.faction));
        } else if (this.activeRow === "ship") {
          const ships = GameConfig.factionShips[this.faction];
          const idx = (ships.indexOf(this.shipType) + dir + ships.length) % ships.length;
          this.shipType = ships[idx];
        } else if (this.activeRow === "difficulty") {
          const idx =
            (DIFFICULTY_ORDER.indexOf(this.difficulty) + dir + DIFFICULTY_ORDER.length) %
            DIFFICULTY_ORDER.length;
          this.difficulty = DIFFICULTY_ORDER[idx];
        } else if (this.activeRow === "role") {
          this.spectate = !this.spectate;
        } else {
          const options: readonly MapId[] =
            this.mode === "online" ? FRONTIER_SECTORS.map((s) => s.id) : MAP_OPTIONS;
          const idx = (options.indexOf(this.mapSelection) + dir + options.length) % options.length;
          this.mapSelection = options[idx];
          if (this.mode === "online") this.frontierManualPick = true;
        }
        e.preventDefault();
        this.saveAndRender();
        this.scrollActiveSelectionIntoView();
        break;
      }
    }
  };

  private scrollActiveSelectionIntoView(): void {
    this.root
      .querySelector<HTMLElement>(".loadout-row.active .selected, .frontier-sector.selected")
      ?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }

  private goStep(next: Step): void {
    this.optionsOpen = false;
    this.step = next;
    if (next === 3) {
      this.frontierManualPick = false;
      if (!this.frontierLoading) this.frontierRequested = false;
      this.syncFrontierPolling();
    } else {
      this.stopFrontierPolling();
    }
    this.activeRow = this.rows()[0] ?? "map";
    this.render();
  }

  private advance(): void {
    this.goStep((this.step + 1) as Step);
  }

  private canContinue(): boolean {
    return hasSavedLoadout();
  }

  private continueSaved(mode: LaunchMode): void {
    this.mode = mode;
    this.saveAll();
    if (mode === "online" && !inviteRoomId()) this.goStep(3);
    else this.onPlay(mode);
  }

  private setFaction(f: Faction): void {
    if (f === this.faction) return;
    const roleIdx = Math.max(0, GameConfig.factionShips[this.faction].indexOf(this.shipType));
    this.faction = f;
    const ships = GameConfig.factionShips[f];
    this.shipType = ships[Math.min(roleIdx, ships.length - 1)];
  }

  private saveAll(): void {
    if (this.mode === "online" && !isSectorId(this.mapSelection)) {
      this.mapSelection = "asteroidBelt";
    }
    saveLoadout(this.loadout);
    saveDifficulty(this.difficulty);
    saveMapSelection(this.mapSelection);
    saveMode(this.mode);
  }

  private saveAndRender(): void {
    this.saveAll();
    this.render();
  }

  private wireControlsOverlay(): void {
    const overlay = document.getElementById("controls-overlay");
    if (!overlay) return;
    overlay.addEventListener("click", (e) => {
      if (e.target === overlay) overlay.classList.remove("open");
    });
    overlay
      .querySelector<HTMLButtonElement>("#controls-close")
      ?.addEventListener("click", () => overlay.classList.remove("open"));
  }

  private render(): void {
    const sameStep = this.root.dataset.step === String(this.step);
    const scrollTop = sameStep ? this.root.querySelector(".lo-stage")?.scrollTop ?? 0 : 0;
    const mapFocused = document.activeElement?.matches(".map-card, .frontier-sector");
    this.root.dataset.step = String(this.step);
    this.root.dataset.mode = this.mode;
    const stage =
      this.step === 1
        ? this.stageMode()
        : this.step === 2
          ? this.stageHangar()
          : this.stageMission();
    this.root.innerHTML = `
      ${this.railTop()}
      <div class="lo-stage"><div class="lo-stage-inner">${stage}</div></div>
      ${this.railBottom()}`;
    this.bind();
    const stageEl = this.root.querySelector(".lo-stage");
    if (stageEl) stageEl.scrollTop = scrollTop;
    if (mapFocused && this.activeRow === "map") {
      const selected = this.root.querySelector<HTMLButtonElement>(
        ".map-card.selected, .frontier-sector.selected",
      );
      selected?.focus({ preventScroll: true });
      selected?.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
  }

  private stepLabel(step: Step): string {
    if (step === 1) return "HOME";
    if (step === 2) return "HANGAR";
    if (this.mode === "online") return inviteRoomId() ? "INVITE" : "FRONTIER";
    return "MISSION";
  }

  /** Lean top rail: brand/breadcrumbs + inline editable pilot pill + Options drawer. */
  private railTop(): string {
    const n = overrideCount();
    const showBreadcrumbs = this.step > 1;
    const left = showBreadcrumbs
      ? `<button type="button" class="lo-brand-btn" id="loadout-home" title="Return to Home">The Last Meridian</button>`
      : `<div class="lo-top-spacer" aria-hidden="true"></div>`;

    const center = showBreadcrumbs
      ? `<nav class="lo-steps" aria-label="Setup steps">${([1, 2, 3] as Step[])
          .map((s) => {
            const cls = s < this.step ? " done" : s === this.step ? " now" : "";
            const current = s === this.step ? ' aria-current="step"' : "";
            return `<button type="button" class="lo-step-dot${cls}" data-goto-step="${s}"${current}>${this.stepLabel(s)}</button>`;
          })
          .join('<span class="lo-step-sep" aria-hidden="true"></span>')}</nav>`
      : "";

    const badge =
      import.meta.env.DEV && n > 0
        ? `<span class="lo-opt-badge" aria-label="${n} match setting overrides">${n}</span>`
        : "";

    return `
      <header class="lo-rail lo-rail-top">
        <div class="lo-top-left">${left}</div>
        <div class="lo-top-center">${center}</div>
        <div class="lo-top-right">
          <label class="lo-pilot" title="Click to edit your pilot callsign">
            <span class="lo-pilot-label">PILOT</span>
            <input id="pilot-name" class="lo-pilot-input" type="text" maxlength="${PILOT_NAME_MAX}"
              placeholder="CALLSIGN" autocomplete="off" spellcheck="false" aria-label="Pilot callsign">
          </label>
          <div class="lo-options-wrap">
            <button type="button" class="lo-options-btn${this.optionsOpen ? " open" : ""}" id="loadout-options-btn"
              aria-expanded="${this.optionsOpen}" aria-haspopup="menu">
              <svg viewBox="0 0 20 20" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true">
                <circle cx="10" cy="10" r="3.1"/>
                <path d="M10 2.2v2.1M10 15.7v2.1M2.2 10h2.1M15.7 10h2.1M4.5 4.5l1.5 1.5M14 14l1.5 1.5M15.5 4.5L14 6M6 14l-1.5 1.5"/>
              </svg>
              <span>Options</span>${badge}
            </button>
            ${this.optionsOpen ? this.optionsPopover(n) : ""}
          </div>
        </div>
      </header>`;
  }

  private optionsPopover(overrides: number): string {
    const quality = loadGraphicsQuality();
    const qualityPills = GRAPHICS_OPTIONS.map(
      (opt) =>
        `<button type="button" class="lo-pop-seg${opt.id === quality ? " active" : ""}" data-quality="${opt.id}" aria-pressed="${opt.id === quality}">${opt.label}</button>`,
    ).join("");

    const devSection = import.meta.env.DEV
      ? `<div class="lo-pop-sep"></div>
         <div class="lo-pop-heading">Developer Tools</div>
         <button type="button" class="lo-pop-item" id="loadout-settings">
           <span>Match Settings</span>
           ${overrides > 0 ? `<span class="lo-pop-pill">${overrides} active</span>` : `<span class="lo-pop-meta">Tuning</span>`}
         </button>
         <button type="button" class="lo-pop-item" id="loadout-mapeditor">
           <span>Map Editor</span>
           <span class="lo-pop-meta">Arenas</span>
         </button>`
      : "";

    return `
      <div class="lo-popover" role="menu" aria-label="Options and reference">
        <div class="lo-pop-section">
          <div class="lo-pop-heading">Graphics Quality</div>
          <div class="lo-pop-segs" role="group" aria-label="Graphics quality">${qualityPills}</div>
        </div>
        <div class="lo-pop-sep"></div>
        <button type="button" class="lo-pop-item" id="loadout-controls" role="menuitem">
          <span>Flight Controls</span>
          <span class="lo-pop-meta">Keys · Mouse · Pad</span>
        </button>
        <button type="button" class="lo-pop-item" id="loadout-manual" role="menuitem">
          <span>Field Manual</span>
          <span class="lo-pop-meta">Guide</span>
        </button>
        <button type="button" class="lo-pop-item" id="loadout-replay" role="menuitem">
          <span>${hasSeenIntro() ? "Replay Story Primer" : "Watch Story Primer"}</span>
          <span class="lo-pop-meta">2 min</span>
        </button>
        ${devSection}
        <div class="lo-pop-sep"></div>
        <div class="lo-pop-links">
          <a href="https://www.youtube.com/@livinginthesky2" target="_blank" rel="noopener noreferrer">YouTube ↗</a>
          <a href="/privacy.html" target="_blank" rel="noopener">Privacy</a>
        </div>
      </div>`;
  }

  /** Single-row bottom rail — never wraps, never duplicates stage CTAs. */
  private railBottom(): string {
    const invite = inviteRoomId() !== null;
    const ship = SHIP_INFO[this.shipType];
    const factionTheme = FACTION_THEME[this.faction];

    if (this.step === 1) {
      const hint = this.canContinue()
        ? "←/→ SELECT · ENTER CONTINUE"
        : "←/→ SELECT · ENTER START";
      return `
        <footer class="lo-rail lo-rail-bot lo-rail-home">
          <div class="lo-bot-left">
            <a class="lo-dev-link" href="https://www.youtube.com/@livinginthesky2" target="_blank" rel="noopener noreferrer">
              <span class="lo-dev-dot" aria-hidden="true"></span>In active development · YouTube ↗
            </a>
            <span class="lo-bot-dot" aria-hidden="true">·</span>
            <a class="lo-util" href="/privacy.html" target="_blank" rel="noopener">Privacy</a>
          </div>
          <div class="lo-hint-side"><span class="loadout-hint">${hint}</span></div>
        </footer>`;
    }

    if (this.step === 2) {
      const nextLabel =
        this.mode === "online"
          ? invite
            ? "INVITE BRIEFING ▸"
            : "CHOOSE SECTOR ▸"
          : "MISSION SETUP ▸";
      return `
        <footer class="lo-rail lo-rail-bot">
          <div class="lo-bot-left">
            <button type="button" id="loadout-back" class="loadout-back">◂ HOME</button>
          </div>
          <div class="lo-ctas">
            <button type="button" id="loadout-next" class="loadout-cta ${this.faction}">${nextLabel}</button>
          </div>
          <div class="lo-hint-side"><span class="loadout-hint">←/→ SELECT · ↑/↓ ROW · ENTER NEXT · ESC BACK</span></div>
        </footer>`;
    }

    if (this.mode === "solo") {
      const launchLabel = this.spectateSelected ? "LAUNCH OBSERVER ▸" : "LAUNCH SORTIE ▸";
      return `
        <footer class="lo-rail lo-rail-bot">
          <div class="lo-bot-left">
            <button type="button" id="loadout-back" class="loadout-back">◂ HANGAR</button>
          </div>
          <div class="lo-ctas">
            <button type="button" class="lo-loadout-pill ${this.faction}" id="loadout-pill-hangar" title="Change faction or ship">
              <span class="lo-loadout-dot" aria-hidden="true"></span>
              <span>${factionTheme.label}</span>
              <span class="lo-pill-sep">·</span>
              <strong>${ship.name.toUpperCase()}</strong>
            </button>
            <button type="button" id="loadout-play" class="loadout-cta ${this.faction}">${launchLabel}</button>
          </div>
          <div class="lo-hint-side"><span class="loadout-hint">←/→ SELECT · ↑/↓ ROW · ENTER LAUNCH · ESC BACK</span></div>
        </footer>`;
    }

    // Step 3 — Online (Frontier or Invite): the deploy CTA lives in the
    // Frontier sidebar (or invite card), so the bottom rail stays clean.
    const onlineHint = invite ? "ENTER JOIN · ESC BACK" : "←/→ SECTOR · ENTER DEPLOY · ESC BACK";
    return `
      <footer class="lo-rail lo-rail-bot">
        <div class="lo-bot-left">
          <button type="button" id="loadout-back" class="loadout-back">◂ HANGAR</button>
        </div>
        <div class="lo-ctas">
          <button type="button" class="lo-loadout-pill ${this.faction}" id="loadout-pill-hangar" title="Change faction or ship">
            <span class="lo-loadout-dot" aria-hidden="true"></span>
            <span>${factionTheme.fullName}</span>
            <span class="lo-pill-sep">·</span>
            <strong>${ship.name} ${ship.role}</strong>
          </button>
        </div>
        <div class="lo-hint-side"><span class="loadout-hint">${onlineHint}</span></div>
      </footer>`;
  }

  /** Step 1 — atmospheric title screen with direct-entry mode cards & compact reference strip. */
  private stageMode(): string {
    const sel = (m: LaunchMode): string => (m === this.mode ? " selected" : "");
    const active = this.activeRow === "mode" ? " active" : "";
    const returning = this.canContinue();
    const invite = inviteRoomId() !== null;
    const shipName = SHIP_INFO[this.shipType].name;
    const schoolDone = hasCompletedFlightSchool();

    const soloActions = returning
      ? `<div class="mode-actions">
           <button type="button" class="mode-btn-primary" id="loadout-quick-solo">▶ Play ${shipName}</button>
           <button type="button" class="mode-btn-secondary" id="loadout-config-solo">Hangar ▸</button>
         </div>`
      : `<div class="mode-actions"><span class="mode-enter-cue">Enter Hangar →</span></div>`;

    const onlinePrimaryLabel = invite
      ? this.onlineStatus === "CONNECTING…"
        ? "CONNECTING…"
        : "▶ Join Friends"
      : "▶ Enter Frontier";

    const onlineActions = returning
      ? `<div class="mode-actions">
           <button type="button" class="mode-btn-primary" id="loadout-quick-online">${onlinePrimaryLabel}</button>
           <button type="button" class="mode-btn-secondary" id="loadout-config-online">Hangar ▸</button>
         </div>`
      : `<div class="mode-actions"><span class="mode-enter-cue">${invite ? "Join Squadron →" : "Choose Loadout →"}</span></div>`;

    const statusLine =
      this.onlineStatus && this.onlineStatus !== "CONNECTING…"
        ? `<div class="home-status-error" role="status">${this.onlineStatus}</div>`
        : "";

    return `
      <div class="home-hero">
        <div class="home-rule" aria-hidden="true"><span></span></div>
        <h1 class="home-title">The Last Meridian</h1>
        <p class="home-subtitle">Fleet carrier combat at the edge of known space.</p>
      </div>

      <div class="loadout-row mode-row${active}" id="loadout-modes">
        <div class="loadout-card mode-card${sel("solo")}" data-mode="solo" role="button" tabindex="0">
          <div class="mode-glyph" aria-hidden="true">
            <svg viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M32 9 L45 42 L32 35 L19 42 Z"/>
              <circle cx="32" cy="51" r="2.8" fill="currentColor" stroke="none"/>
            </svg>
          </div>
          <div class="mode-name">SOLO</div>
          <p class="mode-desc">Command your wing against an AI fleet commander. Pick your arena and difficulty.</p>
          ${soloActions}
        </div>

        <div class="loadout-card mode-card${sel("online")}${invite ? " invite-highlight" : ""}" data-mode="online" role="button" tabindex="0">
          ${invite ? `<div class="mode-invite-tag">SQUADRON INVITE</div>` : ""}
          <div class="mode-glyph" aria-hidden="true">
            <svg viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M21 12 L29 34 L21 30 L13 34 Z"/>
              <path d="M43 29 L51 51 L43 47 L35 51 Z"/>
              <path d="M29 24 L37 37" stroke-dasharray="3 3"/>
            </svg>
          </div>
          <div class="mode-name">MULTIPLAYER</div>
          <p class="mode-desc">Deploy to the persistent Frontier with live pilots and AI squadrons. Every battle counts.</p>
          ${onlineActions}
        </div>
      </div>

      ${statusLine}

      <div class="home-strip" aria-label="Training and reference">
        <button type="button" class="home-chip${schoolDone ? " done" : " highlight"}" id="loadout-flight-school">
          <span class="home-chip-head">
            <strong>Flight School</strong>
            <span class="home-chip-tag">${schoolDone ? "✓ Certified" : "Start Here"}</span>
          </span>
          <span class="home-chip-sub">5-step flight &amp; combat course</span>
        </button>
        <button type="button" class="home-chip" id="loadout-manual-home">
          <span class="home-chip-head"><strong>Field Manual</strong></span>
          <span class="home-chip-sub">Ships, relays &amp; tactics</span>
        </button>
        <button type="button" class="home-chip" id="loadout-primer">
          <span class="home-chip-head">
            <strong>Story Primer</strong>
            <span class="home-chip-tag muted">${hasSeenIntro() ? "Replay" : "2 min"}</span>
          </span>
          <span class="home-chip-sub">The Commonwealth &amp; Novari</span>
        </button>
        <button type="button" class="home-chip" id="loadout-controls-home">
          <span class="home-chip-head"><strong>Controls</strong></span>
          <span class="home-chip-sub">Keyboard, mouse &amp; gamepad</span>
        </button>
      </div>`;
  }

  /** Step 2 — faction portrait cards + compact roster + live 3D hangar. */
  private stageHangar(): string {
    const factionCards = (["humans", "machines"] as Faction[])
      .map((f) => {
        const t = FACTION_THEME[f];
        const sel = f === this.faction ? " selected" : "";
        const videoBase = FACTION_VIDEO[f];
        const portrait = FACTION_PORTRAIT[f];
        const portraitEl = videoBase
          ? `<video class="faction-portrait faction-portrait-video" muted playsinline data-faction-video="${f}">
               <source src="${import.meta.env.BASE_URL}${videoBase}.webm" type="video/webm">
               <source src="${import.meta.env.BASE_URL}${videoBase}.mp4" type="video/mp4">
             </video>`
          : `<div class="faction-portrait" style="background-image: url('${import.meta.env.BASE_URL}${portrait}')"></div>`;
        return `
          <div class="loadout-card faction-card ${f}${sel}" data-faction="${f}">
            ${portraitEl}
            <div class="faction-scrim"></div>
            <div class="faction-check">SELECTED</div>
            <div class="faction-body">
              <div class="faction-tag">${FACTION_TAG[f]}</div>
              <div class="faction-name">${t.fullName}</div>
              <div class="faction-mothership">${t.mothershipClass} · ${t.mothershipName}</div>
            </div>
          </div>`;
      })
      .join("");

    const shipCards = GameConfig.factionShips[this.faction]
      .map((id) => this.shipCard(id))
      .join("");

    return `
      <div class="stage-kicker">Choose Your Faction &amp; Craft</div>
      <div class="loadout-row${this.activeRow === "faction" ? " active" : ""}" id="loadout-factions">${factionCards}</div>
      <div class="faction-desc">${FACTION_DESC[this.faction]}</div>
      <div class="hangar-grid">
        <div class="loadout-row loadout-roster${this.activeRow === "ship" ? " active" : ""}" id="loadout-ships">${shipCards}</div>
        ${this.previewPanel()}
      </div>`;
  }

  /** Step 3 — art-first solo mission setup, or zero-scroll Frontier command table. */
  private stageMission(): string {
    if (this.mode === "online") {
      const invite = inviteRoomId() !== null;
      if (!isSectorId(this.mapSelection)) {
        this.mapSelection = "asteroidBelt";
        saveMapSelection(this.mapSelection);
      }
      if (!invite && !this.frontierRequested) void this.loadFrontier();

      if (invite) {
        const info = SHIP_INFO[this.shipType];
        const statusErr =
          this.onlineStatus && this.onlineStatus !== "CONNECTING…"
            ? `<div class="invite-error" role="status">${this.onlineStatus}</div>`
            : "";
        const btnLabel =
          this.onlineStatus === "CONNECTING…" ? "CONNECTING…" : "JOIN FRIENDS ↗";
        return `
          <div class="invite-card">
            <span class="stage-kicker">Squadron Invite</span>
            <h2 class="invite-title">Join your friend's battle</h2>
            <p class="invite-copy">You'll deploy straight into your friend's active sector at Normal AI difficulty. If their room has already ended, return to the Frontier to pick another battle.</p>
            <div class="invite-loadout ${this.faction}">
              <span class="lo-loadout-dot" aria-hidden="true"></span>
              <span>${FACTION_THEME[this.faction].fullName}</span>
              <span class="lo-pill-sep">·</span>
              <strong>${info.name} ${info.role}</strong>
            </div>
            ${statusErr}
            <button type="button" id="loadout-play" class="invite-cta">${btnLabel}</button>
          </div>`;
      }

      return renderFrontier(
        this.mapSelection,
        this.frontierSnapshot,
        this.frontierLoading,
        this.frontierFailed,
        { onlineStatus: this.onlineStatus },
      );
    }

    const mapCards = MAP_OPTIONS.map((id) => this.mapCard(id)).join("");
    const selectedMap = mapCardInfo(this.mapSelection);
    const diffPills = DIFFICULTY_ORDER.map((id) => {
      const d = DIFFICULTIES[id];
      const sel = id === this.difficulty ? " selected" : "";
      return `<button type="button" class="seg-pill diff-card${sel}" data-diff="${id}" aria-pressed="${id === this.difficulty}">${d.name}</button>`;
    }).join("");
    const diffBlurb = DIFFICULTIES[this.difficulty].blurb;

    const roleGroup = SHOW_OBSERVER
      ? `<div class="mc-divider" aria-hidden="true"></div>
         <div class="mc-group mc-role-group">
           <span class="mc-label">Seat</span>
           <div class="loadout-row seg-track${this.activeRow === "role" ? " active" : ""}" id="loadout-role">
             <button type="button" class="seg-pill role-card${!this.spectate ? " selected" : ""}" data-role="fly" aria-pressed="${!this.spectate}" title="Lead your wing from the cockpit">Fly</button>
             <button type="button" class="seg-pill role-card${this.spectate ? " selected" : ""}" data-role="observe" aria-pressed="${this.spectate}" title="Hand your seat to an AI and spectate">Observe</button>
           </div>
         </div>`
      : "";

    return `
      <div class="stage-kicker">Solo Mission · Choose Arena &amp; Difficulty</div>
      <div class="loadout-row${this.activeRow === "map" ? " active" : ""}" id="loadout-maps">${mapCards}</div>
      <div class="arena-briefing">
        <span class="arena-briefing-svg" aria-hidden="true">${mapThumbnailSvg(this.mapSelection)}</span>
        <div class="arena-briefing-copy">
          <strong>${selectedMap.name}</strong>
          <span>${selectedMap.blurb}</span>
        </div>
      </div>
      <div class="mission-controls">
        <div class="mc-group mc-diff-group">
          <span class="mc-label">AI Difficulty</span>
          <div class="loadout-row seg-track${this.activeRow === "difficulty" ? " active" : ""}" id="loadout-difficulty">${diffPills}</div>
          <span class="mc-blurb">${diffBlurb}</span>
        </div>
        ${roleGroup}
      </div>`;
  }

  private async loadFrontier(silent = false): Promise<void> {
    if (this.frontierLoading) return;
    this.frontierRequested = true;
    this.frontierLoading = true;
    if (!silent) this.frontierFailed = false;
    try {
      this.frontierSnapshot = await fetchFrontier();
      this.frontierFailed = false;
      if (!this.frontierManualPick && this.mode === "online" && inviteRoomId() === null) {
        const fallback: SectorId = isSectorId(this.mapSelection)
          ? this.mapSelection
          : "asteroidBelt";
        const recommended = pickRecommendedSector(this.frontierSnapshot, fallback);
        if (recommended !== this.mapSelection) {
          this.mapSelection = recommended;
          saveMapSelection(recommended);
        }
      }
    } catch {
      if (!silent) {
        this.frontierFailed = true;
        this.frontierSnapshot = null;
      }
    } finally {
      this.frontierLoading = false;
      if (!this.detached && this.step === 3) this.render();
    }
  }

  private syncFrontierPolling(): void {
    this.stopFrontierPolling();
    if (
      this.step === 3 &&
      this.mode === "online" &&
      inviteRoomId() === null &&
      !this.detached
    ) {
      this.frontierPollTimer = window.setInterval(() => {
        if (!this.detached && this.step === 3 && this.mode === "online") {
          void this.loadFrontier(true);
        }
      }, 15_000);
    }
  }

  private stopFrontierPolling(): void {
    if (this.frontierPollTimer !== null) {
      window.clearInterval(this.frontierPollTimer);
      this.frontierPollTimer = null;
    }
  }

  private bind(): void {
    // Top rail navigation & breadcrumbs
    this.root.querySelector("#loadout-home")?.addEventListener("click", () => this.goStep(1));
    for (const el of this.root.querySelectorAll<HTMLButtonElement>("[data-goto-step]")) {
      el.addEventListener("click", () => {
        const targetStep = Number(el.dataset.gotoStep) as Step;
        if (targetStep !== this.step) this.goStep(targetStep);
      });
    }
    this.root.querySelector("#loadout-pill-hangar")?.addEventListener("click", () => this.goStep(2));

    // Options popover
    this.root.querySelector("#loadout-options-btn")?.addEventListener("click", () => {
      this.optionsOpen = !this.optionsOpen;
      this.render();
    });
    for (const seg of this.root.querySelectorAll<HTMLButtonElement>(".lo-pop-seg")) {
      seg.addEventListener("click", () => {
        const q = seg.dataset.quality;
        if (isGraphicsQuality(q)) {
          saveGraphicsQuality(q);
          for (const other of this.root.querySelectorAll<HTMLButtonElement>(".lo-pop-seg")) {
            const active = other.dataset.quality === q;
            other.classList.toggle("active", active);
            other.setAttribute("aria-pressed", String(active));
          }
        }
      });
    }

    // Frontier controls
    this.root.querySelector("#frontier-refresh")?.addEventListener("click", () => {
      void this.loadFrontier();
      this.render();
    });
    this.root
      .querySelector<HTMLButtonElement>("#frontier-join-active")
      ?.addEventListener("click", (e) => {
        const target = (e.currentTarget as HTMLButtonElement).dataset.sector;
        if (isSectorId(target)) this.mapSelection = target;
        this.saveAll();
        this.onPlay("online");
      });
    this.root.querySelector("#frontier-deploy")?.addEventListener("click", () => {
      this.saveAll();
      this.onPlay("online");
    });

    // Step 1 Mode cards — direct entry + returning quick play
    this.root.querySelector("#loadout-quick-solo")?.addEventListener("click", (e) => {
      e.stopPropagation();
      this.continueSaved("solo");
    });
    this.root.querySelector("#loadout-config-solo")?.addEventListener("click", (e) => {
      e.stopPropagation();
      this.mode = "solo";
      this.saveAll();
      this.goStep(2);
    });
    this.root.querySelector("#loadout-quick-online")?.addEventListener("click", (e) => {
      e.stopPropagation();
      this.continueSaved("online");
    });
    this.root.querySelector("#loadout-config-online")?.addEventListener("click", (e) => {
      e.stopPropagation();
      this.mode = "online";
      this.saveAll();
      this.goStep(2);
    });
    for (const el of this.root.querySelectorAll<HTMLElement>(".mode-card")) {
      const activateCard = (): void => {
        const picked = el.dataset.mode as LaunchMode;
        this.activeRow = "mode";
        this.mode = picked;
        this.saveAll();
        if (this.canContinue()) this.continueSaved(picked);
        else this.goStep(2);
      };
      el.addEventListener("click", activateCard);
      el.addEventListener("keydown", (e) => {
        if (e.code === "Enter" || e.code === "Space") {
          e.preventDefault();
          activateCard();
        }
      });
    }

    // Step 2 Factions & Ships
    for (const el of this.root.querySelectorAll<HTMLElement>(".faction-card")) {
      el.addEventListener("click", () => {
        this.activeRow = "faction";
        this.setFaction(el.dataset.faction as Faction);
        this.saveAndRender();
      });
    }
    for (const el of this.root.querySelectorAll<HTMLElement>(".ship-card")) {
      el.addEventListener("click", () => {
        this.activeRow = "ship";
        this.shipType = el.dataset.ship as ShipTypeId;
        this.saveAndRender();
      });
    }

    // Step 3 Difficulty, Role, Maps / Frontier sectors
    for (const el of this.root.querySelectorAll<HTMLElement>(".diff-card")) {
      el.addEventListener("click", () => {
        this.activeRow = "difficulty";
        this.difficulty = el.dataset.diff as DifficultyId;
        this.saveAndRender();
      });
    }
    for (const el of this.root.querySelectorAll<HTMLElement>(".role-card")) {
      el.addEventListener("click", () => {
        this.activeRow = "role";
        this.spectate = el.dataset.role === "observe";
        this.render();
      });
    }
    for (const el of this.root.querySelectorAll<HTMLElement>(".map-card, .frontier-sector")) {
      el.addEventListener("click", () => {
        this.activeRow = "map";
        this.mapSelection = el.dataset.map as MapId;
        if (el.classList.contains("frontier-sector")) this.frontierManualPick = true;
        this.saveAndRender();
      });
    }

    // Step navigation + launch
    this.root
      .querySelector<HTMLButtonElement>("#loadout-next")
      ?.addEventListener("click", () => this.advance());
    this.root
      .querySelector<HTMLButtonElement>("#loadout-back")
      ?.addEventListener("click", () => this.goStep((this.step - 1) as Step));
    this.root
      .querySelector<HTMLButtonElement>("#loadout-play")
      ?.addEventListener("click", () => this.onPlay(this.mode));

    // Utility actions (both Home strip and Options popover)
    const openControls = (): void => {
      this.optionsOpen = false;
      this.render();
      document.getElementById("controls-overlay")?.classList.add("open");
    };
    const openManual = (): void => {
      this.optionsOpen = false;
      this.render();
      this.actions.openManual();
    };
    const openPrimer = (): void => {
      this.optionsOpen = false;
      this.render();
      this.actions.replayIntro();
    };

    this.root.querySelector("#loadout-controls")?.addEventListener("click", openControls);
    this.root.querySelector("#loadout-controls-home")?.addEventListener("click", openControls);
    this.root.querySelector("#loadout-manual")?.addEventListener("click", openManual);
    this.root.querySelector("#loadout-manual-home")?.addEventListener("click", openManual);
    this.root.querySelector("#loadout-replay")?.addEventListener("click", openPrimer);
    this.root.querySelector("#loadout-primer")?.addEventListener("click", openPrimer);
    this.root.querySelector("#loadout-flight-school")?.addEventListener("click", () => {
      this.optionsOpen = false;
      this.actions.startFlightSchool();
    });
    this.root.querySelector("#loadout-settings")?.addEventListener("click", () => {
      this.optionsOpen = false;
      this.render();
      this.actions.openSettings();
    });
    this.root.querySelector("#loadout-mapeditor")?.addEventListener("click", () => {
      this.optionsOpen = false;
      this.render();
      this.actions.openMapEditor();
    });

    // Inline editable pilot callsign pill in top rail (value set as DOM property)
    const nameInput = this.root.querySelector<HTMLInputElement>("#pilot-name");
    if (nameInput) {
      nameInput.value = loadPilotName();
      nameInput.addEventListener("input", () => {
        savePilotName(nameInput.value);
      });
      nameInput.addEventListener("keydown", (e) => {
        if (e.code === "Escape" || e.code === "Enter") {
          e.preventDefault();
          nameInput.blur();
        }
      });
    }

    // Play the portrait video for the selected faction from the start.
    for (const vid of this.root.querySelectorAll<HTMLVideoElement>(".faction-portrait-video")) {
      if (vid.dataset.factionVideo === this.faction) {
        vid.currentTime = 0;
        void vid.play();
      }
    }

    // Re-adopt the live preview canvas on step 2.
    const stage = this.root.querySelector<HTMLElement>("#ship-preview-stage");
    if (stage) {
      stage.appendChild(this.preview.canvas);
      this.preview.resize();
      void this.preview.show(this.shipType);
    }

    // Static thumbnails for ship roster cards.
    for (const el of this.root.querySelectorAll<HTMLElement>(".ship-thumb")) {
      const id = el.dataset.thumbFor as ShipTypeId;
      void this.preview.thumbnail(id).then((url) => {
        if (url && el.isConnected) el.style.backgroundImage = `url(${url})`;
      });
    }
  }

  /** Compact roster card: thumbnail + name + role (full blurb lives in preview panel). */
  private shipCard(id: ShipTypeId): string {
    const info = SHIP_INFO[id];
    const sel = id === this.shipType ? " selected" : "";
    return `
      <div class="loadout-card ship-card ${this.faction}${sel}" data-ship="${id}">
        <div class="ship-thumb" data-thumb-for="${id}"></div>
        <div class="ship-card-info">
          <div class="card-title">${info.name.toUpperCase()}</div>
          <div class="card-sub">${info.role}</div>
        </div>
      </div>`;
  }

  /** Art-first arena tile: clean artwork, bottom title, hover/selected schematic inset. */
  private mapCard(id: MapId): string {
    const info = mapCardInfo(id);
    const sel = id === this.mapSelection ? " selected" : "";
    const art = MAP_ART[id];
    const image = (path: string): string =>
      `<img src="${import.meta.env.BASE_URL}${path}" alt="" decoding="async" width="768" height="432">`;
    const artwork =
      id === "random"
        ? `<span class="map-art map-art-mosaic" aria-hidden="true">${[
            MAP_ART.asteroidBelt!,
            MAP_ART.nebulaVeil!,
            MAP_ART.theEye!,
          ]
            .map(image)
            .join("")}</span>`
        : art
          ? `<span class="map-art" aria-hidden="true">${image(art)}</span>`
          : `<span class="map-art map-art-fallback" aria-hidden="true">${mapThumbnailSvg(id)}</span>`;
    return `
      <button type="button" class="loadout-card map-card${sel}" data-map="${id}" aria-pressed="${id === this.mapSelection}">
        ${artwork}
        <span class="map-scrim" aria-hidden="true"></span>
        <span class="map-selected" aria-hidden="true">✓ SELECTED</span>
        <span class="map-tactical" aria-hidden="true">${mapThumbnailSvg(id)}</span>
        <span class="map-card-body">
          <span class="card-title">${info.name}</span>
        </span>
      </button>`;
  }

  /** The hangar panel: live 3D turntable + specs for the selected ship. */
  private previewPanel(): string {
    const t = GameConfig.shipTypes[this.shipType];
    const info = SHIP_INFO[this.shipType];
    const theme = FACTION_THEME[this.faction];
    const bars = this.statRows([
      ["SPD", t.maxSpeed, MAX_STAT.speed],
      ["TRN", t.rotationSpeed, MAX_STAT.turn],
      ["HULL", t.maxHp, MAX_STAT.hull],
      ["GUNS", gunsDps(this.shipType), MAX_STAT.guns],
      ["MSLS", t.missileAmmo, MAX_STAT.missiles],
    ]);
    return `
      <div id="ship-preview" class="${this.faction}">
        <div id="ship-preview-stage"></div>
        <div id="ship-preview-info">
          <div class="preview-name">${info.name} <span class="preview-class">${info.role}</span></div>
          <div class="preview-role">${theme.fullName}</div>
          <div class="preview-blurb">${info.blurb}</div>
          <div class="preview-stats">${bars}</div>
        </div>
      </div>`;
  }

  private statRows(bars: Array<[string, number, number]>): string {
    return bars
      .map(
        ([label, value, max]) => `
          <div class="stat-row">
            <span class="stat-label">${label}</span>
            <div class="stat-track"><div class="stat-fill" style="width: ${Math.min(100, Math.round((value / max) * 100))}%"></div></div>
          </div>`,
      )
      .join("");
  }
}
