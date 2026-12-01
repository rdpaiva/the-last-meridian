import { loadGraphicsQuality, renderPixelRatio } from "./GraphicsQuality";
import { Engine } from "@babylonjs/core/Engines/engine";
import { Scene } from "@babylonjs/core/scene";
import { Color3, Color4 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { HemisphericLight } from "@babylonjs/core/Lights/hemisphericLight";
import { DirectionalLight } from "@babylonjs/core/Lights/directionalLight";
import { GlowLayer } from "@babylonjs/core/Layers/glowLayer";
// Builds a cube/IBL environment from an equirectangular image — used to light
// the PBR (metallic) GLB ships, which need an environment to reflect.
import { EquiRectangularCubeTexture } from "@babylonjs/core/Materials/Textures/equiRectangularCubeTexture";

import { GameConfig, NEUTRAL_INPUT, aiCallsign, factionExhaust, resolveWingPlan, type ShipTypeId } from "@space-duel/shared";
import { InputManager } from "./InputManager";
import { Arena } from "./Arena";
import { AssetLoader } from "./AssetLoader";
import { Ship } from "@space-duel/shared";
import type { ShipTypeConfig } from "@space-duel/shared";
import { ShipView } from "./view/ShipView";
import { LaserSystem } from "@space-duel/shared";
import { LaserSystemView } from "./view/LaserSystemView";
import { MissileSystem } from "@space-duel/shared";
import { MissileSystemView } from "./view/MissileSystemView";
import { SimEventBus } from "@space-duel/shared";
import { wrapAngle } from "@space-duel/shared";
import { CameraRig } from "./CameraRig";
import { OpeningLaunchCamera } from "./OpeningLaunchCamera";
import { SpectatorCamera, type SpectateSubject } from "./SpectatorCamera";
import { buildPostPipeline } from "./PostPipeline";
import { Hud, UPGRADE_LABELS, captureStatusFor, type CaptureStatus } from "./Hud";
import { Radar } from "./Radar";
import { MissileWarning } from "./MissileWarning";
import { Starfield } from "./Starfield";
import { EngineGlow } from "./EngineGlow";
import { SecondaryThrusters } from "./SecondaryThrusters";
import { CapitalShips } from "./CapitalShips";
import { AsteroidFieldView } from "./view/AsteroidFieldView";
import { Nebulas } from "./Nebulas";
import { CombatNebulas } from "./CombatNebulas";
import { StormClouds } from "./StormClouds";
import { LightningSystem } from "./LightningSystem";
import { StormSystem } from "@space-duel/shared";
import { StrategicSystem } from "@space-duel/shared";
import { StationView } from "./view/StationView";
import { Backdrop, selectBackdropUrl } from "./Backdrop";
import { PlanetTerrain } from "./PlanetTerrain";
import { ExplosionSystem } from "./ExplosionSystem";
import { JumpFlashSystem } from "./JumpFlashSystem";
import { ShieldHitFlashSystem } from "./ShieldHitFlashSystem";
import { JumpGhostSystem } from "./JumpGhostSystem";
import { JumpRipple } from "./JumpRipple";
import { SoundSystem } from "./SoundSystem";
import { MusicSystem } from "./MusicSystem";
import { DamageFlash } from "./DamageFlash";
import { Nameplates } from "./Nameplates";
import { Mothership } from "@space-duel/shared";
import { MothershipSection } from "@space-duel/shared";
import { Turret } from "@space-duel/shared";
import { MothershipView } from "./view/MothershipView";
import { Hulk } from "@space-duel/shared";
// The shared wreck keep-out resolver — the SAME function the server's
// BattleSim and the networked client's prediction run, so solo bumps match.
import { bumpShipOutOfHulkSection } from "@space-duel/shared";
import { HulkView } from "./view/HulkView";
import { Wall, bumpShipOutOfWallSegment } from "@space-duel/shared";
import { WallView } from "./view/WallView";
import { LaunchSequence } from "@space-duel/shared";
import { opposing, FACTION_THEME, type Faction } from "@space-duel/shared";
import { LocalInputController } from "./LocalInputController";
import { MouseSteering } from "./MouseSteering";
import { GamepadSteering } from "./GamepadSteering";
import { AIController } from "@space-duel/shared";
import { loadPilotName, type PlayerLoadout } from "./Loadout";
import { ScoreBoard } from "./ScoreBoard";
import { SensorSystem } from "@space-duel/shared";
import { FleetCommander, WingCommander, type CommandedPilot } from "@space-duel/shared";
import type { ShipController, ControllerWorld, AvoidObstacle } from "@space-duel/shared";
import { buildFighterMesh } from "./FighterMesh";
import type { DamageTarget, InputState } from "@space-duel/shared";
import { FlightSchool, TrainingTargetController } from "./FlightSchool";

/** Match lifecycle. The match has a beginning (launch), middle (playing), end. */
type GameState = "launching" | "playing" | "victory" | "defeat";

/**
 * sessionStorage flag set just before the end-of-match restart reload.
 * main.ts checks it on load to skip the splash and start the game directly.
 */
export const RESTART_FLAG = "space-duel-restart";

/** localStorage key for the all-time best score (survives reloads/sessions). */
// Exported: NetworkGame shares the same all-time best (same scoring rule).
export const BEST_SCORE_KEY = "space-duel-best-score";

/** A ship plus whatever drives it (keyboard / AI / future network). */
interface Combatant {
  ship: Ship;
  /**
   * The ship's Babylon depiction. The sim half (`ship`) never touches the
   * scene; tick()'s view section copies ship → view once per frame.
   */
  view: ShipView;
  controller: ShipController;
  /**
   * Active catapult launch, or null once flying normally. While set (and not
   * complete) the sequence drives the ship and its controller is suppressed —
   * this is what freezes every ship in the tube until its own launch fires.
   */
  launch: LaunchSequence | null;
  /**
   * Which carrier launch bay this ship flies from (index into
   * GameConfig.mothership.launchBays). Assigned at launch; reused so a respawn
   * streams back out of the same tube.
   */
  bayIndex: number;
  /**
   * The InputState this ship flew on in the last advanced sim step — the bridge
   * that lets updateViews drive the ship's engine FX (glow + maneuvering plumes)
   * from the inputs the (scene-free) sim already consumed. `null` means the ship
   * was mid-launch this step, where the engine FX is forced dark (it's occluded
   * by the carrier; a lit glow bleeds through the hull via the GlowLayer).
   */
  lastInput: InputState | null;
  /**
   * Carrier-service state from the last sim step: "servicing" while the
   * bubble is actively refilling this ship, "docked" once it's topped up,
   * null when out of the bubble (or too fast). Written for every ship each
   * step — the player HUD's dock line and the spectate HUD both read it.
   */
  serviceState: "servicing" | "docked" | null;
}

/**
 * Top-level game coordinator. Owns the engine, scene, and every subsystem; runs
 * a single render loop that ticks input → combatants (player + AI) → lasers →
 * missiles → explosions → win/lose → camera → hud → render.
 *
 * The two factions (humans vs machines) are symmetric: each ship is a `Ship`
 * sim driven by a `ShipController`, and the "player" is just the ship wearing a
 * LocalInputController. Which side that is comes from GameConfig.player.faction.
 *
 * Objective: destroy the opposing mothership (victory); lose yours (defeat).
 *
 * Babylon coordinate system: default left-handed. Forward = +Z, up = +Y.
 */
export class Game {
  private readonly graphicsQuality = loadGraphicsQuality();
  private readonly engine: Engine;
  private readonly scene: Scene;
  private readonly glowLayer: GlowLayer;
  private readonly input: InputManager;
  /** Mouse heading-steer + fire buttons, merged into input.state each tick. */
  private readonly mouse: MouseSteering;
  /** Gamepad stick-steer + buttons, merged into input.state after the mouse. */
  private readonly gamepad: GamepadSteering;
  private readonly arena: Arena;
  private readonly asteroids: AsteroidFieldView;
  /** Placed derelict wrecks (map hazards) — indestructible, slowly-rotating
   *  cover. Empty unless the active map configures hazards. Their circles wire
   *  into the weapon-obstacle list (LOS cover), the keep-out bump, and AI
   *  avoidance; update() spins them each sim step. */
  private readonly hulks: Hulk[] = [];
  private readonly hulkViews: HulkView[] = [];
  /** Placed terrain walls (map hazards) + their ridge-mesh views. */
  private readonly walls: Wall[] = [];
  private readonly wallViews: WallView[] = [];
  /**
   * Combined weapon line-of-sight cover: the asteroid field's live rocks plus
   * every hulk's cover circles. Rebuilt in place each sim step (the weapon
   * systems hold it BY REFERENCE). Without hulks it's a per-frame copy of the
   * rocks — same contents/order, so the headless baseline is unaffected.
   */
  private readonly weaponObstacles: DamageTarget[] = [];
  private readonly explosions: ExplosionSystem;
  private readonly jumpFlashes: JumpFlashSystem;
  /** Tinted splashes where shots land on a SHIELDED carrier (shieldFx.hitFlash). */
  private readonly shieldHitFlashes: ShieldHitFlashSystem;
  /** Spectral hull streaks at both ends of a jump (phase-out / phase-in). */
  private readonly jumpGhosts: JumpGhostSystem;
  private readonly jumpRipple: JumpRipple;
  private readonly sound: SoundSystem;
  /**
   * Sim→view event channel. Sim sites EMIT facts; the client-side feedback
   * listeners (wireSimEventFeedback) depict them. See sim/SimEvents.ts.
   */
  private readonly events = new SimEventBus();
  private readonly music: MusicSystem;
  private readonly cameraRig: CameraRig;
  /** Null on "planet" maps — the space stack is replaced by PlanetTerrain. */
  private readonly starfield: Starfield | null;
  private readonly backdrop: Backdrop | null;
  private readonly hud: Hud;
  private readonly radar: Radar;
  /** Player's RWR — beep + HUD pulse + radar blips while a missile homes on them. */
  private readonly missileWarning: MissileWarning;

  /** Which side the human pilot flies, and the side they fight. */
  private readonly playerFaction: Faction;
  /** True when the player's carrier is at the north (+Z) end — the camera,
   * radar, and backdrop parallax all rotate 180° so THIS pilot also fights
   * "up-screen". View-only; the sim never sees it. */
  private readonly viewFlipped: boolean;
  private readonly enemyFaction: Faction;
  /** Which catalog ship the pilot (and, by default, their wing) flies. */
  private readonly playerShipTypeId: ShipTypeId;

  /** Each faction's own laser bolts (humans fire humansLasers, etc.). */
  private readonly factionLasers: Record<Faction, LaserSystem>;
  /** Mesh-pooling depictions of the two laser systems (sim/view split). */
  private readonly factionLaserViews: Record<Faction, LaserSystemView>;
  /** Each faction's heat-seekers — any ship whose type carries a rack fires. */
  private readonly factionMissiles: Record<Faction, MissileSystem>;
  /** Per-round mesh+trail depictions of the two missile systems. */
  private readonly factionMissileViews: Record<Faction, MissileSystemView>;
  private readonly motherships: Record<Faction, Mothership>;
  /** Babylon depictions of the two carriers (sim/view split); the GLB swap lives here. */
  private readonly mothershipViews: Record<Faction, MothershipView>;

  /** All ships, regardless of side, plus their controllers. */
  private readonly combatants: Combatant[] = [];
  /**
   * Engine visuals for AI ships (glow + optional maneuvering-thruster plumes),
   * keyed by Ship. Driven each frame from that ship's emitted input so its
   * exhaust lights when it burns. Wingmen get both glow + thrusters (glow is
   * absent for a procedural mixed-wing type, which carries its own emissive
   * engine); enemy GLB fighters get a glow only (they don't strafe). The
   * player uses the standalone engineGlow/secondaryThrusters fields instead.
   */
  private readonly aiVisuals = new Map<
    Ship,
    { glow?: EngineGlow; thrusters?: SecondaryThrusters }
  >();
  /** Live roster per faction, refilled each frame; backs the controller world. */
  private readonly shipsByFaction: Record<Faction, Ship[]> = {
    humans: [],
    machines: [],
  };
  /**
   * Per-faction sensor picture. AI controllers (and, for the player's side,
   * the radar) target what THEIR faction's sensors report — last-known
   * contact positions — never the opposing ships' ground truth.
   */
  private readonly sensors: SensorSystem;
  /** Gameplay stealth clouds; their zones feed the sensors and the radar. */
  private readonly combatNebulas: CombatNebulas;
  /** Ion-storm cloud visuals + flicker (zones drawn on the radar). */
  private readonly stormClouds: StormClouds;
  /** Ion-storm damage sim (zaps, concealment zones, AI keep-outs). */
  private readonly storms: StormSystem;
  /** Capture stations + Energy + upgrade effects (strategic layer M2). */
  private readonly strategic: StrategicSystem;
  /** One depiction per capture station (empty on station-free maps). */
  private readonly stationViews: StationView[] = [];
  /** Procedural in-storm lightning (ambient + stormZap strikes). */
  private readonly lightning: LightningSystem;
  /** Runtime re-tasking for the ENEMY fleet (built with it in start()). */
  private fleetCommander: FleetCommander | null = null;
  /** Player-side wing doctrine: leader failover + carrier scramble (WingCommander.ts). */
  private wingCommander: WingCommander | null = null;
  /** AI-exhibition mode: the player's seat is AI-flown, the camera spectates. */
  private readonly spectateMode: boolean;
  /** Guided solo course: one inert target, normal player systems, no battle. */
  private readonly flightSchoolMode: boolean;
  private flightSchool: FlightSchool | null = null;
  private flightSchoolTarget: Ship | null = null;
  /** The HUD text-cluster root — OBSERVE mode toggles it per-frame to track
   *  whether the camera is following a ship (stats) or holding a wide shot. */
  private readonly hudRoot: HTMLDivElement;
  /** Per-faction read-only world view handed to that faction's controllers. */
  private readonly worldByFaction: Record<Faction, ControllerWorld>;
  /**
   * Combined obstacle list the AI avoidance pass flies around: live asteroids
   * plus BOTH carriers' hull sections. Rebuilt in place each frame (the
   * asteroid array mutates as rocks shatter); both factions share it — every
   * pilot should steer around every carrier, its own included.
   */
  private readonly aiObstacles: AvoidObstacle[] = [];

  /** The locally-controlled ship (built on async asset load). */
  private playerShip: Ship | null = null;
  private readonly playerController: LocalInputController;

  /** Death spectate: follows a live ship while the redeploy clock runs. */
  private readonly spectator = new SpectatorCamera();
  /** Killer captured at the player's death edge (ScoreBoard.lastAttacker),
   *  consumed when the spectate camera begins; null = environment kill. */
  private playerKiller: Ship | null = null;
  /** One stable SpectateSubject adapter per ship (lazy; see subjectFor). */
  private readonly spectateSubjects = new Map<Ship, SpectateSubject>();
  /** Scratch roster rebuilt each spectating frame (held only within the frame). */
  private readonly spectateRoster: SpectateSubject[] = [];

  /** DEBUG god mode (Backquote toggle): player invuln + boosted speed. */
  private debugGodMode = false;
  private debugBadgeEl: HTMLElement | null = null;
  private engineGlow: EngineGlow | null = null;
  private secondaryThrusters: SecondaryThrusters | null = null;
  private playerDamageFlash: DamageFlash | null = null;
  private nameplates: Nameplates | null = null;
  /** AI callsigns by ship (Callsigns.ts schemes) — the nameplate labels. */
  private readonly shipCallsigns = new Map<Ship, string>();
  /** Hit-confirm flash for every non-player ship (enemies + wingmen). */
  private readonly aiDamageFlashes = new Map<Ship, DamageFlash>();

  private state: GameState = "launching";
  private started = false;
  private openingLaunchCamera: OpeningLaunchCamera | null = null;
  /**
   * The player's combatant, set once the ship loads. Its `launch` field is the
   * cinematic launch sequence the 3-2-1 overlay reads from (via `playerLaunch`).
   * OpeningLaunchCamera separately watches the whole friendly roster.
   */
  private playerCombatant: Combatant | null = null;

  /**
   * Run stats — the progression readout. Kills the player personally landed
   * (lasers tagged fromPlayer + all missiles) score points; the wing's kills
   * are tallied separately and don't score. Score per kill = the victim's max
   * hull, so heavies are worth more. Best score persists in localStorage.
   */
  private playerKills = 0;
  private wingKills = 0;
  private score = 0;
  /**
   * Per-pilot kill/death/score ledger for the end-of-game leaderboard —
   * a PARALLEL accumulator to the personal fields above (same scoring rule,
   * so the player's board row matches the HUD line by construction).
   */
  private readonly scoreBoard = new ScoreBoard();
  /** Player's carrier-service state this frame (HUD cue); null = not docked. */
  private playerServiceState: "servicing" | "docked" | null = null;
  private bestScore = 0;

  /**
   * Wall-clock timestamp until which the simulation is paused. While
   * `nowMs < hitstopUntilMs`, the tick skips simulation but still updates the
   * camera (so shake animates) and renders.
   */
  private hitstopUntilMs = 0;

  /**
   * The enemy a player missile would currently lock onto (computeLockTarget),
   * refreshed every frame in advanceSim. Drives both the launched missile's
   * homing target (sim) and the HUD lock indicator (view), so it's cached here
   * rather than threaded as a local.
   */
  private lockTarget: Ship | null = null;

  /**
   * Per-ship wall-clock timestamp of the last asteroid ram-damage, so a ship
   * pinned against a rock takes damage on a cooldown (asteroids.bumpCooldownSec)
   * instead of every frame.
   */
  private readonly lastBumpMs = new Map<Ship, number>();
  /** Per-ship wreck-scrape damage cooldown (own clock — separate knob from rocks). */
  private readonly lastHulkBumpMs = new Map<Ship, number>();
  private readonly lastWallBumpMs = new Map<Ship, number>();

  constructor(
    canvas: HTMLCanvasElement,
    hudRoot: HTMLDivElement,
    loadout?: PlayerLoadout,
    opts?: {
      /**
       * AI-exhibition mode ("OBSERVE" on the mission step): the player's seat
       * is flown by an AIController and the camera lives in the spectator
       * from the first frame — a full AI-vs-AI battle to watch. Per-launch
       * only (never persisted), so CONTINUE/quick-play always fly normally.
       */
      spectate?: boolean;
      /** Launch the guided five-lesson training range. */
      flightSchool?: boolean;
    },
  ) {
    this.spectateMode = opts?.spectate ?? false;
    this.flightSchoolMode = opts?.flightSchool ?? false;
    this.hudRoot = hudRoot;
    this.engine = new Engine(
      canvas,
      true,
      {
        preserveDrawingBuffer: false,
        stencil: false,
        audioEngine: true,
      },
      false, // Resolution is capped by the player's graphics preference.
    );
    this.engine.setHardwareScalingLevel(1 / renderPixelRatio(this.graphicsQuality, window.devicePixelRatio));

    this.scene = new Scene(this.engine);
    // Exposed for the Babylon Inspector recipe in CLAUDE.md and ad-hoc debugging.
    (window as unknown as { __BABYLON_SCENE__: Scene }).__BABYLON_SCENE__ =
      this.scene;
    // Live debug toggle for the wreck collider wireframes (see GameConfig.hulk
    // .debugColliders): `window.__showHulkColliders(true)` from the console.
    (window as unknown as { __showHulkColliders: (on: boolean) => void })
      .__showHulkColliders = (on: boolean) => {
      for (const v of this.hulkViews) v.setDebugColliders(on);
    };
    // Live wall-look tuner (dev console, solo only): merge overrides into
    // GameConfig.walls and rebuild every WallView in place — e.g.
    // `__tuneWalls({ tiers: [{ topFrac: 0.3, width: 1.6, texture: "floor" },
    // { topFrac: 1, width: 0.9, texture: "wall" }] })`. SHALLOW merge: pass
    // nested objects/arrays (texture, tiers) complete, not partially.
    // Dev-tool exception to the GameConfig-read-only rule (same spirit as
    // ConfigOverrides): once dialed in, COMMIT the values into GameConfig.
    (window as unknown as {
      __tuneWalls: (o?: Partial<typeof GameConfig.walls>) => void;
    }).__tuneWalls = (o = {}) => {
      Object.assign(GameConfig.walls, o);
      for (const v of this.wallViews) v.dispose();
      this.wallViews.length = 0;
      for (const wall of this.walls) {
        this.wallViews.push(new WallView(this.scene, wall));
      }
    };
    this.scene.skipPointerMovePicking = true;
    // "planet" maps (scenery.environment, written by applyMap) trade the
    // deep-space stack for a landscape below the flight plane; the clear
    // color becomes the beyond-the-terrain-edge dusk tone to match.
    const planetside = GameConfig.scenery.environment === "planet";
    const c = planetside ? GameConfig.planet.clearColor : GameConfig.scene.clearColor;
    this.scene.clearColor = new Color4(c.r, c.g, c.b, 1);

    this.glowLayer = new GlowLayer("glow", this.scene, {
      mainTextureRatio: GameConfig.glow.mainTextureRatio,
      blurKernelSize: GameConfig.glow.blurKernelSize,
    });
    this.glowLayer.intensity = GameConfig.glow.intensity;

    // --- Lights ---
    // Intensities/colors live in GameConfig.lighting — tuned together with
    // postProcess.exposure so lit hulls stay bright while the frame is pulled
    // down to keep the background dark.
    const lcfg = GameConfig.lighting;
    const hemi = new HemisphericLight("hemi", new Vector3(0, 1, 0), this.scene);
    hemi.intensity = lcfg.hemiIntensity;
    // Planetside BOTH hemispheric fills go warm: the ground bounce is sand
    // (ships' undersides pick it up — the "flying over a lit landscape" cue)
    // and the sky fill is dusty-atmosphere light instead of space blue —
    // near-vertical surfaces (canyon wall faces) are lit mostly by the sky
    // fill, so a blue fill makes walls read cool against the sun-warm ground.
    const ground = planetside ? GameConfig.planet.hemiGround : lcfg.hemiGround;
    hemi.groundColor = new Color3(ground.r, ground.g, ground.b);
    const sky = planetside ? GameConfig.planet.hemiSky : lcfg.hemiSky;
    hemi.diffuse = new Color3(sky.r, sky.g, sky.b);

    const sun = new DirectionalLight(
      "sun",
      new Vector3(lcfg.sunDirection.x, lcfg.sunDirection.y, lcfg.sunDirection.z),
      this.scene,
    );
    sun.intensity = lcfg.sunIntensity;
    sun.diffuse = new Color3(lcfg.sunColor.r, lcfg.sunColor.g, lcfg.sunColor.b);

    // --- Environment (IBL) ---
    // The GLB ships use PBR materials — some are strongly metallic — and
    // a metal surface is rendered almost entirely by what it REFLECTS. With no
    // environment those metals come out flat/dark. Reuse the space backdrop as
    // the environment map so ships pick up a subtle space-colored sheen (and any
    // future PBR model benefits automatically). This sets reflections only — it
    // does NOT draw a skybox, so the visible background (Backdrop) is unchanged.
    const backdropUrl = planetside
      ? `${import.meta.env.BASE_URL}textures/space-backdrop.jpg`
      : selectBackdropUrl();
    this.scene.environmentTexture = new EquiRectangularCubeTexture(
      backdropUrl,
      this.scene,
      256,
    );
    this.scene.environmentIntensity = lcfg.environmentIntensity;

    // --- Factions + loadout ---
    // The splash menu hands in the pilot's chosen side + ship; GameConfig
    // holds the defaults (used in tests/dev paths with no menu). Copied here
    // once — GameConfig itself stays read-only at runtime.
    this.playerFaction = loadout?.faction ?? GameConfig.player.faction;
    this.enemyFaction = opposing(this.playerFaction);
    this.playerShipTypeId = loadout?.shipType ?? GameConfig.player.shipType;
    // Every pilot attacks "up-screen": if the player's carrier sits at the
    // NORTH end (+Z — the machines' side on the default layout), the whole
    // view rotates 180° so their carrier is at the bottom of THEIR screen,
    // same as the south-end player. Keyed off the carrier's spawn end (not
    // the faction) so future map layouts stay correct. Purely client-side —
    // the sim/world coordinates are untouched; CameraRig, Radar, and the
    // Backdrop parallax are the three screen-oriented consumers.
    this.viewFlipped =
      (this.playerFaction === "humans"
        ? GameConfig.mothership.playerZ
        : GameConfig.mothership.enemyZ) > 0;

    try {
      this.bestScore = Number(localStorage.getItem(BEST_SCORE_KEY)) || 0;
    } catch {
      this.bestScore = 0; // storage unavailable — best just won't persist
    }

    // --- Subsystems ---
    this.input = new InputManager();
    this.input.attach();
    this.playerController = new LocalInputController(this.input);
    window.addEventListener("keydown", this.onKeyDown);

    this.arena = new Arena(this.scene);
    if (planetside) {
      // The landscape replaces the whole deep-space stack (Backdrop layer,
      // scenery Nebulas, CapitalShips, Starfield below). Fire-and-forget,
      // like Nebulas — self-registers with the scene.
      new PlanetTerrain(this.scene);
      this.backdrop = null;
    } else {
      this.backdrop = new Backdrop(this.scene, this.viewFlipped ? -1 : 1, backdropUrl);
      new Nebulas(this.scene, this.arena.halfWidth, this.arena.halfDepth);
    }
    this.combatNebulas = new CombatNebulas(
      this.scene,
      this.arena.halfWidth,
      this.arena.halfDepth,
    );
    // Ion storms: cloud visuals + the damage sim (both no-ops when the active
    // map placed no storm zones).
    this.stormClouds = new StormClouds(
      this.scene,
      this.arena.halfWidth,
      this.arena.halfDepth,
    );
    this.storms = new StormSystem(this.arena.halfWidth, this.arena.halfDepth);
    if (!planetside) {
      new CapitalShips(
        this.scene,
        this.arena.halfWidth,
        this.arena.halfDepth,
        this.glowLayer,
      );
    }

    // Two BSG-style motherships — humans at the south end (bow faces +Z, into
    // the arena), machines at the north (bow faces -Z). Built now so they
    // appear immediately, before asset load.
    const ms = GameConfig.mothership;
    this.motherships = {
      humans: new Mothership(new Vector3(0, ms.yLevel, ms.playerZ), 0, "humans"),
      machines: new Mothership(new Vector3(0, ms.yLevel, ms.enemyZ), Math.PI, "machines"),
    };
    // Depictions of the carriers: the sim objects above hold no scene state, so
    // each view owns the procedural mesh build (and the later GLB swap), reading
    // its carrier's static position/rotationY. Built now so the carriers appear
    // immediately, before asset load.
    this.mothershipViews = {
      humans: new MothershipView(this.scene, this.glowLayer, this.motherships.humans),
      machines: new MothershipView(this.scene, this.glowLayer, this.motherships.machines),
    };

    // Drifting destructible asteroid field — the arena terrain. Rocks keep
    // clear of both carriers at spawn so nobody launches into one. Its obstacle
    // list is handed to the weapon systems below for line-of-sight cover.
    this.asteroids = new AsteroidFieldView(
      this.scene,
      this.arena.halfWidth,
      this.arena.halfDepth,
      [
        { x: this.motherships.humans.position.x, z: this.motherships.humans.position.z, radius: GameConfig.asteroids.mothershipClearance },
        { x: this.motherships.machines.position.x, z: this.motherships.machines.position.z, radius: GameConfig.asteroids.mothershipClearance },
      ],
    );

    // Placed wrecks (map hazards). Sim entities built now (their sections wire
    // into weapons + collision in start()); each gets a dead-block view. Empty
    // unless the active map configured hazards, so stock runs build no hulks.
    for (const hazard of GameConfig.hazards) {
      if (hazard.kind === "hulk") {
        const hulk = new Hulk(hazard);
        this.hulks.push(hulk);
        this.hulkViews.push(new HulkView(this.scene, this.glowLayer, hulk));
      } else if (hazard.kind === "wall") {
        const wall = new Wall(hazard);
        this.walls.push(wall);
        this.wallViews.push(new WallView(this.scene, wall));
      }
    }

    this.sound = new SoundSystem(this.scene);
    this.music = new MusicSystem(this.scene);

    // Faction-keyed heat-seeker systems (sim, parallel to the lasers) + their
    // per-round views. Each side fires from its own pool — the player and any
    // wingman with a rack on the player faction's system, the enemy fleet on
    // theirs — and every missile carries its shooter, so onMissileHit
    // attributes kills and scales feedback exactly like the laser path.
    // Built BEFORE the lasers so each laser system can hold the opposing
    // pool's live missiles by reference for point defense (see below).
    const humansMissiles = new MissileSystem({
      minDamage: GameConfig.missile.minDamage,
      maxDamage: GameConfig.missile.maxDamage,
      obstacles: this.weaponObstacles,
      onHit: (pos, struck, shooter) =>
        this.events.emit("missileHit", { position: pos, struck, shooter }),
    });
    const machinesMissiles = new MissileSystem({
      minDamage: GameConfig.missile.minDamage,
      maxDamage: GameConfig.missile.maxDamage,
      obstacles: this.weaponObstacles,
      onHit: (pos, struck, shooter) =>
        this.events.emit("missileHit", { position: pos, struck, shooter }),
    });
    this.factionMissiles = { humans: humansMissiles, machines: machinesMissiles };
    // Visuals are faction-themed: Commonwealth rounds keep the classic
    // gray/red hull with a hot orange exhaust; Novari rounds fly darker hulls
    // with the Ascendancy's electric-green exhaust (matching their lasers).
    this.factionMissileViews = {
      humans: new MissileSystemView(this.scene, humansMissiles, {
        bodyColor: new Color3(0.62, 0.66, 0.7),
        finColor: new Color3(0.78, 0.16, 0.16),
        trailEmissive: new Color3(2.2, 0.7, 0.1),
        materialName: "humans_missile_mat",
      }),
      machines: new MissileSystemView(this.scene, machinesMissiles, {
        bodyColor: new Color3(0.4, 0.38, 0.44),
        finColor: new Color3(0.5, 0.12, 0.14),
        trailEmissive: new Color3(0.5, 2.2, 0.6),
        materialName: "machines_missile_mat",
      }),
    };

    // Faction-keyed laser systems (sim) + their mesh-pooling views. onHit
    // scales feedback by what was struck: hitting the player's ship flashes +
    // jolts hard; chipping the (huge, stationary) mothership only plays a
    // light hit cue so sustained fire on it doesn't spam hitstop and crawl
    // the whole game.
    // Each side's bolts also act as point defense against the OPPOSING
    // faction's missiles (interceptables): a led shot can swat an incoming
    // heat-seeker out of the air. Symmetric, so the AI's fire can clip yours
    // too — though it doesn't aim for them on purpose.
    const humansLasers = new LaserSystem({
      damage: GameConfig.combat.laserDamage,
      onHit: (target, shooter, position) =>
        this.events.emit("laserHit", { target, shooter, position }),
      obstacles: this.weaponObstacles,
      interceptables: machinesMissiles.interceptables,
      onIntercept: (pos) =>
        this.events.emit("missileIntercepted", { position: pos }),
    });
    const machinesLasers = new LaserSystem({
      damage: GameConfig.combat.laserDamage,
      onHit: (target, shooter, position) =>
        this.events.emit("laserHit", { target, shooter, position }),
      obstacles: this.weaponObstacles,
      interceptables: humansMissiles.interceptables,
      onIntercept: (pos) =>
        this.events.emit("missileIntercepted", { position: pos }),
    });
    this.factionLasers = { humans: humansLasers, machines: machinesLasers };
    // Dark-orange flak tint shared by both carriers' turret bolts (distinct from
    // each faction's fighter laser colour) — see GameConfig.mothership.turrets.
    const tb = GameConfig.mothership.turrets.boltEmissive;
    const turretBoltEmissive = new Color3(tb.r, tb.g, tb.b);
    this.factionLaserViews = {
      humans: new LaserSystemView(this.scene, humansLasers, {
        emissive: FACTION_THEME.humans.laserEmissive,
        heavyEmissive: FACTION_THEME.humans.laserHeavyEmissive,
        materialName: FACTION_THEME.humans.laserMaterialName,
        turretEmissive: turretBoltEmissive,
      }),
      machines: new LaserSystemView(this.scene, machinesLasers, {
        emissive: FACTION_THEME.machines.laserEmissive,
        heavyEmissive: FACTION_THEME.machines.laserHeavyEmissive,
        materialName: FACTION_THEME.machines.laserMaterialName,
        turretEmissive: turretBoltEmissive,
      }),
    };

    this.explosions = new ExplosionSystem(this.scene, this.glowLayer);
    // Hangar-bay damage feedback is spark bursts — hand the FX system to the
    // carrier views (built earlier, before the FX block).
    this.mothershipViews.humans.setExplosions(this.explosions);
    this.mothershipViews.machines.setExplosions(this.explosions);
    this.jumpFlashes = new JumpFlashSystem(this.scene, this.glowLayer);
    this.shieldHitFlashes = new ShieldHitFlashSystem(this.scene);
    this.jumpGhosts = new JumpGhostSystem(this.scene, this.glowLayer);
    this.lightning = new LightningSystem(this.scene, this.glowLayer, this.stormClouds);

    // A rock shattered — the feedback (explosion + sound + trauma) is depicted
    // by the asteroidShattered listener.
    this.asteroids.onShatter = (pos, radius) =>
      this.events.emit("asteroidShattered", { position: pos, radius });

    // Wire the client-side feedback listeners now that the FX systems exist.
    this.wireSimEventFeedback();

    // Enemy AI fighters are built in start(), not here: each fleet type
    // (GameConfig.fleets → GameConfig.shipTypes) clones a GLB template
    // that has to be loaded async first, the same way the player's wingmen
    // clone the player's loaded ship.

    this.cameraRig = new CameraRig(this.scene, this.viewFlipped);
    // Mouse steering needs the camera to unproject the cursor, so it's built
    // after the rig. It merges into input.state each tick (see tick()).
    this.mouse = new MouseSteering(this.cameraRig.camera);
    this.mouse.attach(canvas);
    // Gamepad steering maps the stick into screen-relative headings, so it
    // shares the camera's flipped flag rather than the camera itself.
    this.gamepad = new GamepadSteering(this.viewFlipped);
    this.gamepad.attach();
    // Jump shockwave refraction — needs the camera, so it's built after the rig
    // (the jumpFired handler wired above reads it lazily, only at jump time).
    this.jumpRipple = new JumpRipple(this.scene, this.cameraRig.camera);
    // Self-registers with the scene (like Nebulas/CapitalShips) — no handle kept.
    buildPostPipeline(this.scene, this.cameraRig.camera);
    this.starfield = planetside ? null : new Starfield(this.scene, this.cameraRig.camera);
    this.hud = new Hud(hudRoot);
    // OBSERVE mode: hide the seat-centric HUD text cluster (hp/ammo/sig/…) —
    // the overlays that still apply (carrier bars, toasts, end banner,
    // spectate label) live outside hudRoot and keep running.
    if (this.spectateMode) hudRoot.style.display = "none";
    this.radar = new Radar(this.viewFlipped);
    this.nameplates = new Nameplates(this.scene, this.cameraRig.camera, hudRoot);
    this.missileWarning = new MissileWarning(this.sound, this.hud);

    // Per-faction sensor pictures — built before the controller worlds, which
    // hold the contact arrays by reference. The combat nebulas' footprints
    // are what the sensors treat as concealment — and the storm zones conceal
    // the same way (hide in the storm, pay in HP).
    this.sensors = new SensorSystem(this.motherships);
    this.sensors.concealmentZones = [
      ...this.combatNebulas.zones,
      ...this.storms.zones,
    ];

    // Strategic layer: capture stations + Energy + upgrade effects (mirrors
    // BattleSim — map-placed like storms; zero placements = only the
    // declarative effect recompute runs).
    this.strategic = new StrategicSystem(
      this.events,
      this.arena.halfWidth,
      this.arena.halfDepth,
    );
    for (const station of this.strategic.stations) {
      this.stationViews.push(new StationView(this.scene, station));
    }

    // Each faction's controllers see the OTHER faction as opponents — through
    // their own faction's SENSOR PICTURE, not ground truth. The contact
    // arrays are rebuilt in place each frame, so these views stay current
    // without reallocation.
    this.worldByFaction = {
      humans: {
        opponents: this.sensors.contacts.humans,
        opponentMothership: this.motherships.machines,
        homeMothership: this.motherships.humans,
        leader: null, // set in start(): the player ship (player side) or the lead striker (AI side)
        obstacles: this.aiObstacles,
        stations: this.strategic.stations,
        arenaHalfX: this.arena.halfWidth,
        arenaHalfZ: this.arena.halfDepth,
      },
      machines: {
        opponents: this.sensors.contacts.machines,
        opponentMothership: this.motherships.humans,
        homeMothership: this.motherships.machines,
        leader: null, // set in start(): the player ship (player side) or the lead striker (AI side)
        obstacles: this.aiObstacles,
        stations: this.strategic.stations,
        arenaHalfX: this.arena.halfWidth,
        arenaHalfZ: this.arena.halfDepth,
      },
    };
  }

  async start(): Promise<void> {
    if (this.started) return;
    this.started = true;

    // start() is called from the splash Start-button click, so this runs
    // inside a user gesture — resume the WebAudio context NOW. Waiting for
    // the first gameplay keypress (the tick() unlock) leaves the context
    // suspended when the music's play() fires, and Babylon drops a locked
    // play() for non-loop/non-autoplay sounds instead of queueing it,
    // showing the unmute icon and silencing music for the whole match.
    this.sound.unlock();

    const loader = new AssetLoader(this.scene);
    // Resolve the player's ship TYPE from the catalog — every stat (movement,
    // HP, per-bolt damage, missile rack, hit radius, model, fire sound) flows
    // from this one entry, chosen on the splash loadout menu.
    const playerType = GameConfig.shipTypes[this.playerShipTypeId];
    const loaded = await loader.loadPlayerShip(playerType.model);
    // The AI opposition flies the OTHER faction's fleet; the wing list is the
    // player's faction's.
    const enemyFleet = this.flightSchoolMode
      ? {
          fleet: [
            {
              type: GameConfig.factionShips[this.enemyFaction][
                GameConfig.factionShips[this.enemyFaction].length - 1
              ],
              count: 1,
            },
          ],
          strikeCount: 0,
        }
      : GameConfig.fleets[this.enemyFaction];
    // The wing is resolved from the RUNTIME loadout (role counts → concrete
    // types), so "2 of your ship + 2 of the other type + 2 gunship guards"
    // tracks the ship you actually picked. See WingPlan.resolveWingPlan.
    const wingPlan = this.flightSchoolMode
      ? []
      : resolveWingPlan(this.playerFaction, this.playerShipTypeId);
    // One clone template per unique GLB an AI ship needs: the enemy fleet
    // composition, plus any wingman flying a type OTHER than the player's
    // (same-type wingmen clone the player's loaded model instead). A type
    // with model: null falls back to the procedural FighterMesh.
    const templateTypeIds: ShipTypeId[] = [
      ...enemyFleet.fleet.map((e) => e.type),
      ...wingPlan.filter((w) => w.typeId !== this.playerShipTypeId).map((w) => w.typeId),
    ];
    const shipTemplates = new Map<string, TransformNode | null>();
    for (const id of templateTypeIds) {
      const file = GameConfig.shipTypes[id].model;
      if (file && !shipTemplates.has(file)) {
        shipTemplates.set(file, await loader.loadModelTemplate(file));
      }
    }
    // Mount points authored into the player model (empties named thruster*/
    // muzzle*/rcs.*). Empty when the model has none → systems use their config
    // defaults. Wingmen clone the same model, so they share these markers.
    const markers = loaded.markers;
    // Sim and depiction built side by side: the Ship never sees the scene;
    // the ShipView owns the loaded model root and copies the pose each frame.
    const playerShipView = new ShipView(loaded.root);
    this.playerShip = new Ship({
      faction: this.playerFaction,
      maxHp: playerType.maxHp,
      respawnDelayMs: GameConfig.combat.playerRespawnDelayMs,
      startMissileAmmo: playerType.missileAmmo,
      missileSalvo: playerType.missileSalvo,
      startCannonAmmo: playerType.cannonAmmo,
      movement: playerType,
      laserDamage: playerType.laserDamage,
      hitRadius: playerType.hitRadius,
      muzzles: markers.muzzles.length > 0 ? markers.muzzles : undefined,
      fireSound: playerType.fireSound,
      heavy: playerType.heavy,
    });

    // Player-side AI wingmen (Phase 5): real fighters like the player, each
    // carrying a standing order/slot. A "self"-role wingman flies the
    // player's TYPE and gets a CLONE of the player's actual loaded model, so
    // the wing always looks like whatever you fly. A wingman resolved to a
    // DIFFERENT type ("other"/"gunship" roles) is built like an enemy fleet
    // clone of that type instead (config muzzles, derived rear glow).
    const wcfg = GameConfig.player.wingmen;
    const wingPilots: CommandedPilot[] = [];
    for (let i = 0; i < wingPlan.length; i++) {
      const typeId = wingPlan[i].typeId;
      let ship: Ship;
      let view: ShipView;
      if (typeId === this.playerShipTypeId) {
        // Two-tier root like the player's: gameplay drives `root.rotation.y`, the
        // cloned model carries its own alignment. Clone modelRoot (the visual) — NOT
        // the player root — so the player-only engine glow / thrusters / damage
        // flash don't tag along. doNotInstantiate = independent copies (not GPU
        // instances), so a wingman stays visible when the player ship is disabled
        // on death.
        const root = new TransformNode(`wingmanRoot${i}`, this.scene);
        loaded.modelRoot.instantiateHierarchy(root, { doNotInstantiate: true });
        view = new ShipView(root);
        ship = new Ship({
          faction: this.playerFaction,
          maxHp: playerType.maxHp,
          respawnDelayMs: GameConfig.combat.enemyRespawnDelayMs,
          startMissileAmmo: playerType.missileAmmo,
          missileSalvo: playerType.missileSalvo,
          startCannonAmmo: playerType.cannonAmmo,
          movement: playerType,
          laserDamage: playerType.laserDamage,
          hitRadius: playerType.hitRadius,
          muzzles: markers.muzzles.length > 0 ? markers.muzzles : undefined,
          fireSound: playerType.fireSound,
          heavy: playerType.heavy,
        });
        // Each wingman gets its own engine glow + RCS plumes on its outer root,
        // so it reads as a real fighter under thrust instead of floating. Driven
        // from the wingman's emitted input in the sim loop (see tick()). Same
        // model as the player = same thruster/RCS markers.
        this.aiVisuals.set(ship, {
          glow: new EngineGlow(
            this.scene,
            view.root,
            this.glowLayer,
            markers.thrusters,
            factionExhaust(this.playerFaction),
          ),
          thrusters: new SecondaryThrusters(this.scene, view.root, this.glowLayer, markers.rcs),
        });
      } else {
        // Mixed-wing type: built exactly like an enemy fleet clone of that
        // type, just on the player's faction. No GLB markers — the engine glow
        // nozzle is derived from the mesh bounds (GLB) or skipped (procedural,
        // which carries its own emissive engine); RCS plumes fall back to the
        // config nozzle positions.
        const type = GameConfig.shipTypes[typeId];
        const template = type.model ? (shipTemplates.get(type.model) ?? null) : null;
        ({ ship, view } = this.makeFighter(this.playerFaction, type, template));
        this.aiVisuals.set(ship, {
          glow: template
            ? new EngineGlow(
                this.scene,
                view.root,
                this.glowLayer,
                this.rearEmitters(view.root),
                factionExhaust(this.playerFaction),
              )
            : undefined,
          thrusters: new SecondaryThrusters(this.scene, view.root, this.glowLayer, {}),
        });
      }
      const controller = new AIController({
        order: wingPlan[i].order,
        slot: wcfg.formationSlot(i),
      });
      wingPilots.push({ ship, ai: controller });
      this.combatants.push({ ship, view, controller, launch: null, bayIndex: 0, lastInput: null, serviceState: null });
      this.aiDamageFlashes.set(ship, new DamageFlash(this.scene, view.root, this.glowLayer, new Color3(2.5, 1.5, 0.2)));
      // Wing callsigns: deterministic per (faction, seat index) — the same
      // scheme the server names its AI seats with (Callsigns.ts).
      this.shipCallsigns.set(ship, aiCallsign(this.playerFaction, i));
    }

    // The player's own burn wears the own-ship tint (teal) — the "this one
    // is you" cue. Everyone else burns their FACTION's exhaust color (blue
    // wing vs red fleet — see FACTION_THEME.engineIdle/engineHot).
    this.engineGlow = new EngineGlow(
      this.scene,
      loaded.root,
      this.glowLayer,
      markers.thrusters,
      GameConfig.ownShipTint,
    );
    this.secondaryThrusters = new SecondaryThrusters(
      this.scene,
      loaded.root,
      this.glowLayer,
      markers.rcs,
    );
    this.playerDamageFlash = new DamageFlash(this.scene, loaded.root, this.glowLayer);

    this.playerCombatant = {
      ship: this.playerShip,
      view: playerShipView,
      // OBSERVE mode: an AI flies the seat (the harness's stand-in pattern —
      // it leads the wing on "strike" like the enemy's lead heavy). The
      // keyboard then only drives the spectator camera.
      controller: this.spectateMode
        ? new AIController({ order: "strike" })
        : this.playerController,
      launch: null,
      bayIndex: 0,
      lastInput: null,
      serviceState: null,
    };
    this.combatants.push(this.playerCombatant);

    // The player ship is the wing leader its faction's wingmen form on.
    this.worldByFaction[this.playerFaction].leader = this.playerShip;
    // Wing doctrine: keeps the leader pointer live across the player's
    // deaths (senior escort becomes the acting leader) and scrambles
    // escorts to "defend" while the home carrier is under threat.
    this.wingCommander = new WingCommander(
      this.playerShip,
      wingPilots,
      this.worldByFaction[this.playerFaction],
    );

    // Enemy AI fleet, composed from the opposing faction's fleet default.
    // Initial orders implement the FleetCommander's role split: the first
    // `strikeCount` ships fly "strike" at the player's mothership (the first
    // of them doubles as the fleet's wing LEADER), the next
    // `commander.escortCount` fly "cover" on that leader (an escorted strike
    // package), and the rest start on "patrol" — the dynamic pool the
    // commander re-tasks at runtime (hunt/defend/patrol). Each ship is a
    // clone of its TYPE's GLB template (or the procedural mesh if none).
    const enemyPilots: CommandedPilot[] = [];
    const escortEnd = enemyFleet.strikeCount + GameConfig.commander.escortCount;
    let fleetIndex = 0;
    for (const entry of enemyFleet.fleet) {
      const type = GameConfig.shipTypes[entry.type];
      const template = type.model ? (shipTemplates.get(type.model) ?? null) : null;
      for (let i = 0; i < entry.count; i++, fleetIndex++) {
        const { ship, view } = this.makeFighter(this.enemyFaction, type, template);
        let controller: ShipController;
        const isTrainingTarget = this.flightSchoolMode && fleetIndex === 0;
        if (isTrainingTarget) {
          controller = new TrainingTargetController();
          this.flightSchoolTarget = ship;
        } else if (fleetIndex < enemyFleet.strikeCount) {
          controller = new AIController({ order: "strike" });
        } else if (fleetIndex < escortEnd) {
          // Escorts reuse the wing's slot generator — a generic expanding V
          // around any leader, not something player-specific.
          controller = new AIController({
            order: "cover",
            slot: GameConfig.player.wingmen.formationSlot(
              fleetIndex - enemyFleet.strikeCount,
            ),
          });
        } else {
          controller = new AIController({ order: "patrol" });
        }
        if (controller instanceof AIController) {
          enemyPilots.push({ ship, ai: controller });
        }
        this.combatants.push({
          ship,
          view,
          controller,
          launch: null,
          bayIndex: 0,
          lastInput: null,
          serviceState: null,
        });
        // GLB enemies have no emissive engine of their own, so give them an
        // EngineGlow at their rear so they read in combat. Procedural fighters
        // already carry an emissive engine box, so skip those. Fleet clones
        // carry no thruster markers, so derive the rear nozzle from the mesh
        // bounding box.
        if (template) {
          this.aiVisuals.set(ship, {
            glow: new EngineGlow(
              this.scene,
              view.root,
              this.glowLayer,
              this.rearEmitters(view.root),
              factionExhaust(this.enemyFaction),
            ),
          });
        }
        this.aiDamageFlashes.set(ship, new DamageFlash(this.scene, view.root, this.glowLayer, new Color3(2.5, 1.5, 0.2)));
        this.shipCallsigns.set(
          ship,
          isTrainingTarget
            ? "TARGET DRONE"
            : aiCallsign(this.enemyFaction, fleetIndex),
        );
      }
    }

    // The lead striker is the enemy wing leader its escorts form on; the
    // doctrine that re-tasks the rest of the fleet is the FleetCommander's,
    // reading the SAME sensor picture the fleet flies on (fair play).
    if (enemyPilots.length > 0) {
      this.worldByFaction[this.enemyFaction].leader = enemyPilots[0].ship;
    }
    if (!this.flightSchoolMode) {
      this.fleetCommander = new FleetCommander(
        enemyPilots,
        enemyFleet.strikeCount,
        this.worldByFaction[this.enemyFaction],
      );
    }

    // Wire combat targets: every ship is a target of the opposing faction's
    // lasers AND missiles. Every pilot also gets a scoreboard row (the player
    // wears their typed pilot name, like online; AI seats their callsigns).
    const pilotName = loadPilotName();
    for (const c of this.combatants) {
      this.factionLasers[opposing(c.ship.faction)].addTarget(c.ship);
      this.factionMissiles[opposing(c.ship.faction)].addTarget(c.ship);
      const isPlayer = c === this.playerCombatant;
      this.scoreBoard.register(
        c.ship,
        isPlayer
          ? pilotName || "YOU"
          : (this.shipCallsigns.get(c.ship) ?? "UNKNOWN"),
        { isPlayer, isHuman: isPlayer },
      );
    }
    // Carrier turrets are shootable: register each on the opposing faction's
    // weapons BEFORE the hull sections so a bolt grazing a turret destroys it
    // (the turret sits proud of the hull) rather than passing through to the
    // carrier behind it — first-overlap-consumes ordering.
    for (const f of ["humans", "machines"] as Faction[]) {
      for (const turret of this.motherships[f].turrets) {
        this.factionLasers[opposing(f)].addTarget(turret);
        this.factionMissiles[opposing(f)].addTarget(turret);
      }
    }
    // Named subsystems (the hangar) register like turrets — shootable,
    // ahead of the hull sections (they sit proud of the hull).
    for (const f of ["humans", "machines"] as Faction[]) {
      for (const sub of this.motherships[f].subsystems) {
        this.factionLasers[opposing(f)].addTarget(sub);
        this.factionMissiles[opposing(f)].addTarget(sub);
      }
    }
    // Carriers are targeted per HULL SECTION (overlapping circles covering the
    // full hull, each forwarding damage to the one HP pool) — not via the
    // center hitRadius, which left the bow/stern intangible.
    for (const f of ["humans", "machines"] as Faction[]) {
      for (const section of this.motherships[f].hullSections) {
        this.factionLasers[opposing(f)].addTarget(section);
        this.factionMissiles[opposing(f)].addTarget(section);
      }
    }
    // (Wrecks block fire as NEUTRAL cover via the shared weaponObstacles list —
    // see refreshWeaponObstacles — not as weapon TARGETS, since they're
    // indestructible and their circular footprint rotates with the wreck.)

    // Upgrade both carriers from the procedural box build to their faction's
    // Blender GLB — Bastion Carrier for the humans, Choirship for the Novari
    // (the launch bays are read from `launch.*` empties authored into each
    // model). Awaited BEFORE assigning launches so the fleet stages in the
    // model's bays. Falls back to the procedural carrier if a file is missing.
    await Promise.all(
      (["humans", "machines"] as Faction[]).map((f) => {
        const file = GameConfig.mothership.model.file[f];
        return file ? this.mothershipViews[f].applyModel(file) : Promise.resolve(false);
      }),
    );

    // Swap each carrier's procedural box turrets for the shared turret GLB
    // (static base + rotating gun, tinted per faction). Each turret's `muzzle`
    // empty fire point is fed to its sim turret inside applyTurretModel, so
    // bolts spawn at that barrel's tip. Falls back to the procedural turrets.
    await Promise.all(
      (["humans", "machines"] as Faction[]).map((f) =>
        this.mothershipViews[f].applyTurretModel(),
      ),
    );

    // Preload each carrier's burned-out wreck GLB (hidden under its root) so
    // the death swap is an instant toggle inside the death barrage. Fire-and-
    // forget: nothing at match start depends on it, and a carrier can't
    // realistically die before the load lands.
    for (const f of ["humans", "machines"] as Faction[]) {
      void this.mothershipViews[f].prepareWreck();
    }

    // Swap each wreck's placeholder blocks for its battle-damaged GLB (per
    // source faction). Falls back to the procedural placeholder if the file is
    // missing/fails. Not gated on launches — wrecks don't launch.
    await Promise.all(
      this.hulks.map((hulk, i) =>
        this.hulkViews[i].applyModel(GameConfig.hulk.model.file[hulk.source]),
      ),
    );

    // Both fleets launch from their carriers (the player runs the full
    // cinematic; everyone else holds and streams out behind them). This freezes
    // every ship in the tube until its own catapult fires and keeps the enemy
    // wing on its own carrier instead of pre-scattered next to the player.
    this.state = "launching";
    this.assignInitialLaunches();

    if (this.flightSchoolMode && this.playerShip && this.flightSchoolTarget) {
      const targetCombatant = this.combatants.find(
        (c) => c.ship === this.flightSchoolTarget,
      );
      if (targetCombatant) targetCombatant.launch = null;
      this.flightSchool = new FlightSchool({
        player: this.playerShip,
        target: this.flightSchoolTarget,
        home: this.motherships[this.playerFaction],
        input: this.input.state,
        events: this.events,
        resetPlayerTrails: () => this.engineGlow?.resetTrails(),
      });
    }

    this.music.playPlaylist("game");
    this.engine.runRenderLoop(this.tick);
  }

  // ─── Combat feedback ───────────────────────────────────────────────────────

  /**
   * Subscribe the client-side feedback (sound, explosions, camera trauma,
   * hitstop, damage flash) to the sim event channel. The sim sites only
   * EMIT facts; everything depicted here is presentation, so a headless/
   * server run never registers these (sim/SimEvents.ts). Listeners run
   * synchronously in emit order, so this is a behavior-identical move of
   * the formerly-inline FX calls.
   */
  private wireSimEventFeedback(): void {
    this.events.on("laserHit", ({ target, shooter, position }) =>
      this.onLaserHit(target, shooter, position),
    );
    this.events.on("missileHit", ({ position, struck, shooter }) =>
      this.onMissileHit(position, struck, shooter),
    );
    this.events.on("missileIntercepted", ({ position }) =>
      this.onMissileIntercepted(position),
    );

    // Fire SFX — player fire is full-volume (no position); everyone else is
    // spatial, attenuating with distance from the player/listener.
    this.events.on("shipFiredLaser", ({ ship }) => {
      const isPlayer = this.isHumanSeat(ship);
      this.sound.playFireSound(
        ship.fireSound,
        isPlayer ? undefined : ship.position,
      );
    });
    this.events.on("missileFired", ({ ship }) => {
      const isPlayer = this.isHumanSeat(ship);
      this.sound.playMissileLaunch(isPlayer ? undefined : ship.position);
    });

    // Catapult fire: the player's launch is full-volume trauma; everyone
    // else's scales with distance (a far enemy catapult barely registers).
    this.events.on("shipLaunched", ({ ship }) => {
      const isPlayer = this.isHumanSeat(ship);
      this.cameraRig.addTrauma(
        isPlayer
          ? GameConfig.launch.launchTrauma
          : this.traumaAtDistance(GameConfig.launch.launchTrauma, ship.position),
      );
    });

    // Ram: the player gets the heavy cue (trauma + hit SFX). The per-hit
    // damage flash is parked (see onLaserHit), so an AI ram has no extra cue.
    this.events.on("shipRammedAsteroid", ({ ship }) => {
      if (this.isHumanSeat(ship)) {
        this.cameraRig.addTrauma(GameConfig.shake.traumaPlayerLaserHit);
        this.sound.playHit(ship.position);
      }
    });

    // Wreck scrape: same ram-weight cue as the asteroid bump.
    this.events.on("shipRammedHulk", ({ ship }) => {
      if (this.isHumanSeat(ship)) {
        this.cameraRig.addTrauma(GameConfig.shake.traumaPlayerLaserHit);
        this.sound.playHit(ship.position);
      }
    });

    // Terrain-wall scrape: same ram-weight cue.
    this.events.on("shipRammedWall", ({ ship }) => {
      if (this.isHumanSeat(ship)) {
        this.cameraRig.addTrauma(GameConfig.shake.traumaPlayerLaserHit);
        this.sound.playHit(ship.position);
      }
    });

    // Storm zap: lightning cracks from the cloud onto the victim (any ship —
    // it ties the HP tick to a visible cause) + an impact spark; the player
    // additionally gets the ram-weight cue (trauma + hit SFX).
    this.events.on("stormZap", ({ ship }) => {
      this.lightning.strike(ship.position);
      this.explosions.spawnSpark(ship.position);
      if (this.isHumanSeat(ship)) {
        this.cameraRig.addTrauma(GameConfig.shake.traumaPlayerLaserHit);
        this.sound.playHit(ship.position);
      }
    });

    // Ship death: explosion + sound + (distance-scaled for AI) trauma/hitstop.
    this.events.on("shipDied", ({ ship }) => {
      const isPlayer = this.isHumanSeat(ship);
      // Death spectate opens on the killer: peek the attribution BEFORE
      // noteDeath consumes it. Null for turret/asteroid/storm deaths.
      if (isPlayer) this.playerKiller = this.scoreBoard.lastAttacker(ship);
      // Leaderboard: count the death, credit the last shooter to hit it.
      this.scoreBoard.noteDeath(ship);
      // Destroyed mid-spool: cut its jump-drive clip (no-op if it wasn't
      // spooling — a ship that already jumped was released and rings out).
      this.sound.stopJumpDrive(ship);
      if (isPlayer) this.hud.clearJumpSpool();
      this.explosions.spawn(ship.position);
      // The ship comes apart: its own hull meshes fly off as wreckage (the
      // view root still holds the last rendered pose — views sync after the
      // sim block, so it isn't disabled yet when this event lands).
      const combatant = this.combatants.find((c) => c.ship === ship);
      if (combatant) {
        this.explosions.spawnShipBreakup(
          combatant.view.root,
          ship.position,
          ship.velocity,
        );
      }
      this.sound.playExplosion(ship.position);
      this.cameraRig.addTrauma(
        isPlayer
          ? GameConfig.shake.traumaPlayerExplosion
          : this.traumaAtDistance(GameConfig.shake.traumaEnemyExplosion, ship.position),
      );
      this.applyHitstop(
        isPlayer
          ? GameConfig.hitstop.playerExplosionMs
          : GameConfig.hitstop.enemyExplosionMs,
      );
    });

    // Mothership death spectacle: a scatter of explosions + sound + the
    // heaviest trauma/hitstop in the game.
    this.events.on("mothershipDied", ({ mothership }) => {
      const cfg = GameConfig.mothership;
      const center = mothership.position;
      for (let i = 0; i < cfg.deathExplosionCount; i++) {
        const ox = (Math.random() * 2 - 1) * cfg.deathExplosionSpread;
        const oz = (Math.random() * 2 - 1) * cfg.deathExplosionSpread;
        this.explosions.spawn(
          new Vector3(center.x + ox, center.y, center.z + oz),
        );
      }
      this.sound.playExplosion(center);
      this.cameraRig.addTrauma(cfg.deathTrauma);
      this.applyHitstop(cfg.deathHitstopMs);
    });

    // Carrier turret fire: a spatial cannon report at the muzzle (attenuates
    // with distance from the player) plus a brief muzzle flash. The bolt itself
    // is the main read; these give the carriers some presence. The pooled sound
    // caps overlap so a full battery can't drown the mix.
    this.events.on("turretFired", ({ origin }) => {
      this.sound.playTurretFire(origin);
      this.explosions.spawnMuzzleFlash(origin);
    });
    // A turret was shot off: explosion + sound + distance-scaled trauma (a
    // smaller cue than a ship death — it's a sub-part, not a kill).
    this.events.on("turretDestroyed", ({ position }) => {
      this.explosions.spawn(position);
      this.sound.playExplosion(position);
      this.cameraRig.addTrauma(
        this.traumaAtDistance(GameConfig.mothership.turrets.destroyTrauma, position),
      );
    });
    // A carrier subsystem (the hangar) fell: a slightly bigger cue than a
    // turret — it moves the strategic picture — plus a HUD toast colored by
    // whose carrier lost it.
    this.events.on("subsystemDestroyed", ({ mothership, subsystem }) => {
      this.explosions.spawn(subsystem.position);
      this.sound.playExplosion(subsystem.position);
      this.cameraRig.addTrauma(
        this.traumaAtDistance(
          GameConfig.mothership.subsystems.destroyTrauma,
          subsystem.position,
        ),
      );
      // Per-bay milestone toast; the LAST bay escalates to the full headline
      // (each bay is an independent destructible — mirrors the NetEvent's
      // `remaining` in NetworkGame.applyFxEvent).
      let remaining = 0;
      for (const s of mothership.subsystems) {
        if (s.kind === subsystem.kind && s.isAlive) remaining++;
      }
      const name = FACTION_THEME[mothership.faction].mothershipName.toUpperCase();
      this.hud.showStrategicToast(
        remaining > 0
          ? `${name} HANGAR BAY DESTROYED`
          : `${name} HANGAR DESTROYED — LAUNCH CREWS CRIPPLED`,
        mothership.faction === this.playerFaction ? "bad" : "good",
      );
    });
    // Station-power shield edges (StrategicSystem): losing the last powered
    // station exposes the carrier hull; the first capture shields it again.
    this.events.on("shieldsDown", ({ faction }) => {
      const name = FACTION_THEME[faction].mothershipName.toUpperCase();
      this.hud.showStrategicToast(
        `${name} SHIELDS OFFLINE — NO STATION POWER`,
        faction === this.playerFaction ? "bad" : "good",
      );
    });
    this.events.on("shieldsOnline", ({ faction }) => {
      const name = FACTION_THEME[faction].mothershipName.toUpperCase();
      this.hud.showStrategicToast(
        `${name} SHIELDS ONLINE — STATION POWER`,
        faction === this.playerFaction ? "good" : "bad",
      );
    });
    // Capture-station beats (station maps only — the events never fire
    // elsewhere). Toast text is from the player's perspective.
    this.events.on("stationCaptured", ({ faction }) => {
      const own = faction === this.playerFaction;
      this.hud.showStrategicToast(
        own ? "STATION CAPTURED — ENERGY ONLINE" : "ENEMY CAPTURED A STATION",
        own ? "good" : "bad",
      );
    });
    this.events.on("stationNeutralized", ({ faction }) => {
      const own = faction === this.playerFaction;
      this.hud.showStrategicToast(
        own ? "ENEMY STATION NEUTRALIZED" : "STATION LOST — BEING NEUTRALIZED",
        own ? "good" : "bad",
      );
    });
    this.events.on("upgradeUnlocked", ({ faction, effect }) => {
      const own = faction === this.playerFaction;
      const label = UPGRADE_LABELS[effect];
      this.hud.showStrategicToast(
        own ? `UPGRADE ONLINE — ${label}` : `ENEMY UPGRADE — ${label}`,
        own ? "good" : "bad",
      );
    });

    // Jump drive. The PLAYER's own drive sound is the 8s clip (build = spool,
    // trigger on teleport, 2s tail = whoosh); a cancel fades it. On a completed
    // jump the trails are flushed so no streak follows the teleport across the
    // map, and the player's camera hard-snaps to the arrival point. (The RWR
    // whine + radar ring for DETECTING an enemy spool are the detection slice.)
    this.events.on("jumpSpoolStarted", ({ ship }) => {
      // Your own drive is full-volume at the listener; everyone else's winds up
      // spatially (the "runner charging" telegraph — distinct from the RWR).
      this.sound.startJumpDrive(
        ship,
        this.isHumanSeat(ship) ? null : ship.position,
      );
    });
    this.events.on("jumpCancelled", ({ ship }) => {
      this.sound.cancelJumpDrive(ship);
      if (this.isHumanSeat(ship)) this.hud.cancelJumpSpool();
    });
    this.events.on("jumpDenied", ({ ship, remainingMs }) => {
      if (!this.isHumanSeat(ship)) return;
      this.sound.playJumpDenied();
      this.hud.showJumpCooldown(remainingMs);
    });
    this.events.on("jumpFired", ({ ship, fromX, fromZ, toX, toZ }) => {
      // BSG "FTL crack" at BOTH ends — where the ship left and where it
      // arrived — so it reads whether you watch a ship vanish or appear.
      const y = ship.position.y;
      const fromPos = new Vector3(fromX, y, fromZ);
      const toPos = new Vector3(toX, y, toZ);
      this.jumpFlashes.spawn(fromPos);
      this.jumpFlashes.spawn(toPos);
      this.jumpRipple.spawn(fromPos);
      this.jumpRipple.spawn(toPos);
      // Spectral hull ghosts: the view root still holds the DEPARTURE pose
      // (views copy sim → scene after this sim step), so snapshot it in place
      // for the phase-out streak; the arrival ghost is the same snapshot
      // re-posed at the jump exit (the sim's rotationY is already the
      // arrival heading — jumpTeleport ran before this event fired).
      const view = this.combatants.find((cb) => cb.ship === ship)?.view;
      if (view?.root.isEnabled()) {
        this.jumpGhosts.spawnDeparture(view.root);
        this.jumpGhosts.spawnArrival(view.root, toX, toZ, ship.rotationY);
      }
      // Completed jump: let the drive ring out (trigger hit + departure tail).
      this.sound.releaseJumpDrive(ship);
      if (ship === this.playerShip) {
        this.engineGlow?.resetTrails();
        // Camera rides the jump only when a human is in the seat — in
        // OBSERVE mode the spectator owns the camera.
        if (!this.spectateMode) {
          this.cameraRig.snapTo(ship.position);
          this.cameraRig.addTrauma(GameConfig.jump.arrivalTrauma);
        }
      } else {
        this.aiVisuals.get(ship)?.glow?.resetTrails();
      }
    });

    // Rock shatter: explosion + sound + trauma scaled by distance AND size.
    this.events.on("asteroidShattered", ({ position, radius }) => {
      this.explosions.spawn(position);
      this.sound.playExplosion(position);
      this.cameraRig.addTrauma(
        this.traumaAtDistance(GameConfig.asteroids.shatterTrauma, position) *
          Math.min(1, radius / GameConfig.asteroids.radiusMax),
      );
    });
  }

  /**
   * True when `ship` is the HUMAN-flown player ship — the seat that earns
   * first-person feedback (full-volume audio, heavy trauma/hitstop, RWR,
   * death-spectate attribution). In OBSERVE mode the seat is AI-flown, so
   * nothing qualifies and every cue falls back to the spatial/scaled path.
   * Structural identity checks (respawn wiring, state transitions, engine
   * glow resets) still compare against playerShip directly — those concern
   * the SHIP, not who is flying it.
   */
  private isHumanSeat(ship: unknown): boolean {
    return !this.spectateMode && ship !== null && ship === this.playerShip;
  }

  /**
   * A laser struck `target`; scale feedback to the hit (and to who fired).
   * `shooter` is the firing SHIP — "is this the local pilot's shot" is
   * derived here by comparing against the local player ship, so attribution
   * stays per-pilot (multiplayer-ready) rather than a baked-in boolean.
   */
  private onLaserHit(
    target: DamageTarget,
    shooter: Ship | null,
    position: Vector3,
  ): void {
    const fromPlayer = this.isHumanSeat(shooter);
    // Leaderboard attribution: remember the last shooter to land a hit on
    // each ship (any faction); shipDied consumes it.
    this.scoreBoard.noteHit(target, shooter);
    this.sound.playHit(target.position);
    // Subtle glint at the point of impact — every laser hit, on any target
    // (ship, carrier hull, turret), so impacts read on the surface and not
    // just through the victim's damage flash.
    this.explosions.spawnSpark(position);
    // Chipping a mothership: light cue only (avoid hitstop spam on the
    // objective). Carriers are hit through their hull-section proxies. While
    // the carrier's shields are up, add the tinted splash — "the shield ate
    // most of that" (the sim's hull-damage gate, made visible).
    if (target instanceof MothershipSection) {
      if (target.owner.shieldsUp) {
        this.shieldHitFlashes.spawn(position, target.owner.faction);
      }
      return;
    }
    // Chipping a carrier turret: light cue (no hitstop spam). The player gets a
    // subtle camera confirm; the turret's destruction explosion is the payoff.
    if (target instanceof Turret) {
      if (fromPlayer) this.cameraRig.addTrauma(GameConfig.shake.traumaEnemyLaserHit);
      return;
    }
    // NOTE: the per-hit damage flash (the glowing sphere that pulsed around a
    // ship on every hit) is intentionally parked — impacts now read via the
    // spark burst + sound + camera shake. The DamageFlash system is still
    // built/updated; re-add the trigger() calls here and below to restore it.
    if (this.isHumanSeat(target)) {
      // The player's own ship took a hit — the heavy feedback.
      this.cameraRig.addTrauma(GameConfig.shake.traumaPlayerLaserHit);
      this.applyHitstop(GameConfig.hitstop.playerLaserHitMs);
    } else {
      if (fromPlayer) {
        // The player (not an AI wingman) landed the hit — add camera confirm.
        this.cameraRig.addTrauma(GameConfig.shake.traumaEnemyLaserHit);
        this.applyHitstop(GameConfig.hitstop.enemyLaserHitMs);
      }
      // The bolt landed on a live target (LaserSystem skips dead ones), so
      // "dead now" means THIS shot was the killing blow.
      if (
        target instanceof Ship &&
        target.faction === this.enemyFaction &&
        !target.isAlive
      ) {
        this.recordKill(target, shooter);
      }
    }
  }

  /**
   * A missile from `shooter` detonated at `pos`, striking `struck` (null =
   * it spent itself on an asteroid). Every detonation pops an explosion +
   * proximity-scaled shake (it IS an explosion); attribution then follows
   * the laser rules — the player TAKING a missile gets the heaviest non-death
   * feedback, the player LANDING one gets the hit-confirm freeze, and
   * AI-on-AI impacts just flash the victim.
   */
  private onMissileHit(
    pos: Vector3,
    struck: DamageTarget | null,
    shooter: Ship | null,
  ): void {
    const fromPlayer = this.isHumanSeat(shooter);
    this.scoreBoard.noteHit(struck, shooter);
    this.explosions.spawn(pos);
    this.sound.playExplosion(pos);
    // Missile into a shielded carrier hull: the same tinted splash as lasers.
    if (struck instanceof MothershipSection && struck.owner.shieldsUp) {
      this.shieldHitFlashes.spawn(pos, struck.owner.faction);
    }
    if (this.isHumanSeat(struck)) {
      this.cameraRig.addTrauma(GameConfig.shake.traumaPlayerMissileHit);
      this.applyHitstop(GameConfig.hitstop.playerMissileHitMs);
      return;
    }
    this.cameraRig.addTrauma(
      this.traumaAtDistance(GameConfig.shake.traumaMissileHit, pos),
    );
    if (fromPlayer) this.applyHitstop(GameConfig.hitstop.missileHitMs);
    if (struck instanceof Ship) {
      if (struck.faction === this.enemyFaction && !struck.isAlive) {
        this.recordKill(struck, shooter);
      }
    }
  }

  /**
   * A laser bolt shot a missile out of the air (point defense). Pop a small
   * explosion + sound at the kill and a light, proximity-scaled jolt — the
   * same vocabulary as a missile detonation, just no damage/kill bookkeeping
   * since the round died harmlessly. Trauma is distance-scaled so the AI
   * swatting a round across the arena doesn't shake the player's camera.
   */
  private onMissileIntercepted(pos: Vector3): void {
    this.explosions.spawn(pos);
    this.sound.playExplosion(pos);
    this.cameraRig.addTrauma(
      this.traumaAtDistance(GameConfig.shake.traumaMissileHit, pos),
    );
  }

  /**
   * Credit a confirmed kill of an enemy fighter to `shooter`. Only the LOCAL
   * pilot's own kills score (and roll the persistent best); other
   * player-faction shooters tally as wing kills. Attribution is per-SHIP so
   * a future networked build can credit any human pilot the same way.
   */
  private recordKill(target: Ship, shooter: Ship | null): void {
    if (shooter === null || shooter !== this.playerShip) {
      this.wingKills++;
      return;
    }
    this.playerKills++;
    this.score += target.maxHp;
    if (this.score > this.bestScore) {
      this.bestScore = this.score;
      try {
        localStorage.setItem(BEST_SCORE_KEY, String(this.bestScore));
      } catch {
        // Storage unavailable — the in-session best still shows.
      }
    }
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    // A real keydown is a user gesture, so resuming the audio context here
    // always succeeds. Covers the restart path, where start() runs on page
    // load without a gesture. No-op once unlocked.
    this.sound.unlock();
    if (e.code === "KeyM") {
      this.sound.toggleMute();
      this.hud.setMuted(this.sound.isMuted);
    }
    // Restart after the match ends. Enter isn't a gameplay key, so no conflict.
    // A full reload is the reset (guaranteed-clean state); the flag tells
    // main.ts to skip the splash and drop the player straight back in.
    if (e.code === "Enter" && (this.state === "victory" || this.state === "defeat")) {
      sessionStorage.setItem(RESTART_FLAG, "1");
      window.location.reload();
    }
    // Escape returns to the splash menu at any time. Same clean-reset reload as
    // the restart above, but WITHOUT the RESTART_FLAG — so main.ts shows the
    // loadout menu instead of dropping straight back in.
    if (e.code === "Escape") {
      window.location.reload();
    }
  };

  /**
   * Scale a base trauma value by how close `pos` is to the player.
   * Returns the full value at distance 0, zero at GameConfig.sound.maxDistance.
   * Used so distant explosions and missile impacts don't shake the camera.
   */
  private traumaAtDistance(base: number, pos: Vector3): number {
    const player = this.playerShip;
    if (!player) return base;
    const dx = pos.x - player.position.x;
    const dz = pos.z - player.position.z;
    const dist = Math.sqrt(dx * dx + dz * dz);
    return base * Math.max(0, 1 - dist / GameConfig.sound.maxDistance);
  }

  /**
   * Extend the hitstop window. Stacked impacts in one frame don't compound past
   * `maxStackedMs` — keeps long chains from freezing the action for too long.
   */
  private applyHitstop(durationMs: number): void {
    const nowMs = performance.now();
    const desiredEnd = nowMs + durationMs;
    const maxEnd = nowMs + GameConfig.hitstop.maxStackedMs;
    this.hitstopUntilMs = Math.min(maxEnd, Math.max(this.hitstopUntilMs, desiredEnd));
  }

  /**
   * The enemy a missile would lock onto right now, or null: the nearest live
   * enemy fighter within lockRange and inside the frontal lock cone. Drives
   * both the launched missile's homing target and the HUD lock indicator.
   */
  private computeLockTarget(): Ship | null {
    if (!this.playerShip || !this.playerShip.isAlive) return null;
    const cfg = GameConfig.missile;
    const px = this.playerShip.position.x;
    const pz = this.playerShip.position.z;

    let best: Ship | null = null;
    let bestDist = Infinity;
    for (const enemy of this.shipsByFaction[this.enemyFaction]) {
      if (!enemy.isAlive) continue;
      const dx = enemy.position.x - px;
      const dz = enemy.position.z - pz;
      const dist = Math.hypot(dx, dz);
      if (dist > cfg.lockRange || dist >= bestDist) continue;
      // A nebula denies the seeker head its sensor return: a ship inside a
      // combat nebula can't be locked at all, even at point-blank. (Symmetric
      // with the AI's radar — hiding breaks new missile locks too. An existing
      // lock is unaffected: the missile keeps homing on its true position.)
      if (this.sensors.isConcealed(enemy.position)) continue;
      const angleToEnemy = Math.atan2(dx, dz);
      if (Math.abs(wrapAngle(angleToEnemy - this.playerShip.rotationY)) > cfg.lockConeAngle) {
        continue;
      }
      best = enemy;
      bestDist = dist;
    }
    return best;
  }

  /**
   * Hard-bump any ship overlapping a rock back to the rock's surface, kill the
   * inward velocity component (so it doesn't keep boring in), and deal ram
   * damage on a per-ship cooldown. Ships still in the launch tube are exempt
   * (their catapult drives them past the carrier's keep-clear zone anyway).
   */
  private resolveAsteroidCollisions(nowMs: number): void {
    const cfg = GameConfig.asteroids;
    const bumpCooldownMs = cfg.bumpCooldownSec * 1000;
    for (const c of this.combatants) {
      const ship = c.ship;
      if (!ship.isAlive) continue;
      if (c.launch && !c.launch.isComplete) continue;
      for (const rock of this.asteroids.asteroids) {
        if (!rock.isAlive) continue;
        const dx = ship.position.x - rock.position.x;
        const dz = ship.position.z - rock.position.z;
        const distSq = dx * dx + dz * dz;
        // Broad phase vs. the conservative max-extent circle, then the exact
        // directional silhouette — a squashed rock's short axis shouldn't
        // bump a ship that's visibly clear of it.
        const maxDist = ship.hitRadius + rock.radius;
        if (distSq >= maxDist * maxDist) continue;
        const minDist = ship.hitRadius + rock.surfaceRadiusToward(dx, dz);
        if (distSq >= minDist * minDist) continue;

        const dist = Math.sqrt(distSq) || 0.0001;
        const nx = dx / dist;
        const nz = dz / dist;
        // Shove the ship out to the rock's surface (its view re-reads the
        // pose at the end of the frame).
        ship.position.x = rock.position.x + nx * minDist;
        ship.position.z = rock.position.z + nz * minDist;
        // Cancel the velocity component pointing INTO the rock (vn < 0 = inward).
        const vn = ship.velocity.x * nx + ship.velocity.z * nz;
        if (vn < 0) {
          ship.velocity.x -= vn * nx;
          ship.velocity.z -= vn * nz;
        }

        // Ram damage, cooldowned so a ship pinned against a rock isn't shredded.
        const last = this.lastBumpMs.get(ship) ?? -Infinity;
        if (nowMs - last >= bumpCooldownMs) {
          this.lastBumpMs.set(ship, nowMs);
          ship.takeDamage(cfg.collisionDamage, nowMs);
          this.events.emit("shipRammedAsteroid", { ship });
        }
        break; // one bump per ship per frame
      }
    }
  }

  /** Zap every ship loitering in a storm. Mid-launch ships are exempt like
   *  the asteroid rams — the catapult owns them until they clear the bow. */
  private resolveStormZaps(nowMs: number): void {
    if (!this.storms.hasZones) return;
    for (const c of this.combatants) {
      if (c.launch && !c.launch.isComplete) continue;
      if (this.storms.tryZap(c.ship, nowMs)) {
        this.events.emit("stormZap", { ship: c.ship });
      }
    }
  }

  /** Refill the per-faction ship rosters that back the controller world. */
  private refreshRosters(): void {
    this.shipsByFaction.humans.length = 0;
    this.shipsByFaction.machines.length = 0;
    for (const c of this.combatants) {
      this.shipsByFaction[c.ship.faction].push(c.ship);
    }
  }

  /**
   * Rebuild the shared AI obstacle list in place: the asteroid field's live
   * rocks (its array mutates as rocks shatter into chunks) plus both
   * carriers' steering circles, so pilots steer around the motherships with
   * the same avoidance pass that dodges asteroids. (The circles deliberately
   * over-cover the hull boxes — see Mothership.avoidanceCircles.)
   */
  private refreshAiObstacles(): void {
    this.aiObstacles.length = 0;
    for (const rock of this.asteroids.asteroids) this.aiObstacles.push(rock);
    for (const f of ["humans", "machines"] as Faction[]) {
      for (const circle of this.motherships[f].avoidanceCircles) {
        this.aiObstacles.push(circle);
      }
    }
    // Wrecks steer pilots the same way carriers do. Their cover circles double
    // as the steering circles (same objects), and they move as the wreck spins,
    // so the list is rebuilt each frame to pick up the current positions.
    for (const hulk of this.hulks) {
      for (const section of hulk.sections) this.aiObstacles.push(section);
    }
    // Wall chunks: short capsules whose steering circles hug the wall face,
    // so pilots thread the lanes between walls instead of refusing them.
    for (const wall of this.walls) {
      for (const seg of wall.segments) this.aiObstacles.push(seg);
    }
    // Storm keep-outs: pilots route around the banks instead of eating zaps.
    for (const o of this.storms.obstacles) this.aiObstacles.push(o);
  }

  /**
   * Rebuild the combined weapon line-of-sight cover in place: the asteroid
   * field's live rocks plus every wreck's (rotated) cover circles. The weapon
   * systems hold this array BY REFERENCE. Pushing the rocks in their existing
   * order means that without wrecks this is contents-identical to the old
   * `asteroids.obstacles` reference, so the headless baseline is unchanged.
   */
  private refreshWeaponObstacles(): void {
    this.weaponObstacles.length = 0;
    for (const rock of this.asteroids.obstacles) this.weaponObstacles.push(rock);
    for (const hulk of this.hulks) {
      for (const section of hulk.sections) this.weaponObstacles.push(section);
    }
    for (const wall of this.walls) {
      for (const seg of wall.segments) this.weaponObstacles.push(seg);
    }
  }

  /**
   * Bump any ship overlapping a carrier hull box back to its surface and
   * cancel the inward velocity component — the carriers are solid, so nothing
   * can sit inside the model (where the top-down camera loses it under the
   * superstructure). Unlike asteroid bumps this deals no ram damage: brushing
   * the objective shouldn't shred a fighter, it just can't get in. Ships in
   * the launch tube are exempt — the catapult starts them INSIDE the hull and
   * its exit distance hands control back past the bow boxes.
   */
  private resolveMothershipCollisions(): void {
    for (const c of this.combatants) {
      const ship = c.ship;
      if (!ship.isAlive) continue;
      if (c.launch && !c.launch.isComplete) continue;
      for (const f of ["humans", "machines"] as Faction[]) {
        for (const s of this.motherships[f].hullSections) {
          this.bumpShipOutOfSection(ship, s);
        }
      }
    }
  }

  /**
   * Keep ships out of every wreck: nearest-face bump off each oriented hull
   * box via the shared bumpShipOutOfHulkSection (one resolver for solo,
   * server, and prediction), plus scrape damage on a per-ship cooldown
   * (hulk.collisionDamage — gentler than the asteroid ram; hugging the wreck
   * for cover stays viable, loitering against it grinds you down). Ships
   * mid-launch are exempt, same as the carrier/asteroid passes.
   */
  private resolveHulkCollisions(nowMs: number): void {
    const cfg = GameConfig.hulk;
    const bumpCooldownMs = cfg.bumpCooldownSec * 1000;
    for (const c of this.combatants) {
      const ship = c.ship;
      if (!ship.isAlive) continue;
      if (c.launch && !c.launch.isComplete) continue;
      let scraped = false;
      for (const hulk of this.hulks) {
        for (const section of hulk.sections) {
          if (bumpShipOutOfHulkSection(ship, section)) scraped = true;
        }
      }
      if (!scraped) continue;
      const last = this.lastHulkBumpMs.get(ship) ?? -Infinity;
      if (nowMs - last >= bumpCooldownMs) {
        this.lastHulkBumpMs.set(ship, nowMs);
        ship.takeDamage(cfg.collisionDamage, nowMs);
        this.events.emit("shipRammedHulk", { ship });
      }
    }
  }

  /**
   * Keep ships out of every terrain wall: capsule bump off each chunk via the
   * shared bumpShipOutOfWallSegment (one resolver for solo, server, and
   * prediction) + scrape damage on a per-ship cooldown — walls line the lanes
   * on their maps, so a graze stings without shredding (the hulk balance).
   */
  private resolveWallCollisions(nowMs: number): void {
    if (this.walls.length === 0) return;
    const cfg = GameConfig.walls;
    const bumpCooldownMs = cfg.bumpCooldownSec * 1000;
    for (const c of this.combatants) {
      const ship = c.ship;
      if (!ship.isAlive) continue;
      if (c.launch && !c.launch.isComplete) continue;
      let scraped = false;
      for (const wall of this.walls) {
        // Full edges, not chunks — chunk seams nudge a wall-hugging ship
        // sideways (see the WallSegment keep-out doc).
        for (const seg of wall.edges) {
          if (bumpShipOutOfWallSegment(ship, seg)) scraped = true;
        }
      }
      if (!scraped) continue;
      const last = this.lastWallBumpMs.get(ship) ?? -Infinity;
      if (nowMs - last >= bumpCooldownMs) {
        this.lastWallBumpMs.set(ship, nowMs);
        ship.takeDamage(cfg.collisionDamage, nowMs);
        this.events.emit("shipRammedWall", { ship });
      }
    }
  }

  /**
   * Push one ship out of one solid hull box and cancel the velocity component
   * driving it in. No early-out across boxes: at a seam between two the next
   * call resolves any remaining penetration. (The ship's view re-reads the
   * corrected pose at end of frame.)
   */
  private bumpShipOutOfSection(ship: Ship, s: MothershipSection): void {
    const r = ship.hitRadius;
    // Closest point on the box to the ship center.
    const px = Math.min(Math.max(ship.position.x, s.minX), s.maxX);
    const pz = Math.min(Math.max(ship.position.z, s.minZ), s.maxZ);
    const dx = ship.position.x - px;
    const dz = ship.position.z - pz;
    const distSq = dx * dx + dz * dz;
    if (distSq > 0) {
      // Center outside the box: overlapping iff closer than the ship's radius.
      // Push out along the surface normal and kill the inward velocity (vn < 0).
      if (distSq >= r * r) return;
      const dist = Math.sqrt(distSq);
      const nx = dx / dist;
      const nz = dz / dist;
      ship.position.x = px + nx * r;
      ship.position.z = pz + nz * r;
      const vn = ship.velocity.x * nx + ship.velocity.z * nz;
      if (vn < 0) {
        ship.velocity.x -= vn * nx;
        ship.velocity.z -= vn * nz;
      }
    } else {
      // Center INSIDE the box (deep overlap in one frame): exit through the
      // nearest face and zero the velocity component driving in.
      const left = ship.position.x - s.minX;
      const right = s.maxX - ship.position.x;
      const near = ship.position.z - s.minZ;
      const far = s.maxZ - ship.position.z;
      const min = Math.min(left, right, near, far);
      if (min === left) {
        ship.position.x = s.minX - r;
        if (ship.velocity.x > 0) ship.velocity.x = 0;
      } else if (min === right) {
        ship.position.x = s.maxX + r;
        if (ship.velocity.x < 0) ship.velocity.x = 0;
      } else if (min === near) {
        ship.position.z = s.minZ - r;
        if (ship.velocity.z > 0) ship.velocity.z = 0;
      } else {
        ship.position.z = s.maxZ + r;
        if (ship.velocity.z < 0) ship.velocity.z = 0;
      }
    }
  }

  /**
   * DEBUG/test cheat (Backquote `` ` ``): toggle player invulnerability +
   * boosted speed so you can blaze across a live match to inspect things (e.g.
   * carrier turrets up close) without being shot down. Client-only — flips
   * fields on the player Ship and shows a corner badge. Persists across
   * respawns; no effect on the AI or the headless sim.
   */
  private toggleGodMode(): void {
    this.debugGodMode = !this.debugGodMode;
    const ship = this.playerShip;
    if (ship) {
      ship.debugInvulnerable = this.debugGodMode;
      ship.debugSpeedMultiplier = this.debugGodMode
        ? GameConfig.debug.godSpeedMultiplier
        : 1;
      if (this.debugGodMode) ship.hp = ship.maxHp;
    }
    if (!this.debugBadgeEl) {
      const el = document.createElement("div");
      el.style.cssText =
        "position:fixed;top:8px;left:50%;transform:translateX(-50%);z-index:50;" +
        "font:600 13px/1.4 monospace;letter-spacing:1px;color:#ffd166;" +
        "background:rgba(0,0,0,0.55);border:1px solid #ffd166;border-radius:4px;" +
        "padding:3px 10px;pointer-events:none;text-shadow:0 0 6px #ffae00;";
      document.body.appendChild(el);
      this.debugBadgeEl = el;
    }
    this.debugBadgeEl.textContent = `GOD MODE — invuln + ${GameConfig.debug.godSpeedMultiplier}× speed`;
    this.debugBadgeEl.style.display = this.debugGodMode ? "block" : "none";
    console.info(`[debug] god mode ${this.debugGodMode ? "ON" : "OFF"}`);
  }

  private readonly tick = (): void => {
    try {
      const deltaSeconds = Math.min(
        this.engine.getDeltaTime() / 1000,
        GameConfig.scene.maxDeltaSeconds,
      );
      const deltaMs = deltaSeconds * 1000;
      const nowMs = performance.now();
      const inHitstop = nowMs < this.hitstopUntilMs;
      const ended = this.state === "victory" || this.state === "defeat";
      // Did the gameplay sim actually advance this frame? Drives the engine-FX
      // gate in updateViews (those used to live inside the now-extracted sim
      // loop, so they only ran when it did).
      const simStepRan = !inHitstop && !ended;

      this.input.update();
      if (this.input.consumeDebugToggle()) this.toggleGodMode();
      // Merge mouse then gamepad steering + buttons into the same InputState
      // the keyboard filled — everything downstream (controller, sim, HUD)
      // sees one state. Pad goes last: a deflected stick is explicit intent
      // and overrides a parked-but-recent mouse on the turn channel.
      this.mouse.apply(this.input.state, this.playerShip, nowMs);
      this.gamepad.apply(this.input.state, this.playerShip);

      const anyInputHeld =
        this.input.state.thrust ||
        this.input.state.reverse ||
        this.input.state.rotateLeft ||
        this.input.state.rotateRight ||
        this.input.state.fire;
      if (anyInputHeld) this.sound.unlock();
      // Keep steering/fire neutral until the camera has returned to the pilot.
      // The catapults and the rest of the battle continue normally.
      if (this.openingLaunchCamera?.active) Object.assign(this.input.state, NEUTRAL_INPUT);

      // --- Simulation (server-safe). Hitstop is a CLIENT-only freeze, so the
      // browser gates it here rather than inside advanceSim: during a freeze
      // frame we still refresh the sensor picture (so the radar keeps aging
      // tracks honestly) and the player's missile lock, but hold the rest of
      // the sim. Otherwise advance the full step — which itself no-ops the
      // gameplay body once the match has ended. The headless harness has no
      // hitstop and calls advanceSim() unconditionally.
      if (inHitstop) {
        this.updateSensorPicture(nowMs);
        this.lockTarget = this.computeLockTarget();
      } else {
        this.advanceSim(deltaSeconds, deltaMs, nowMs);
      }

      this.updateViews(deltaSeconds, deltaMs, nowMs, inHitstop, simStepRan);

      this.flightSchool?.update(
        this.state === "playing" && this.playerLaunch === null && !this.openingLaunchCamera?.active,
        this.playerServiceState,
      );

      this.scene.render();
    } catch (err) {
      console.error("[Game] render loop frame failed", err);
    }
  };

  /**
   * Refresh the sensor picture: the per-faction rosters that back the
   * controller world, the shared AI avoidance obstacles, then the sensor
   * sweep. Runs even during a client hitstop freeze (the radar keeps aging
   * tracks honestly while the sim is paused); detection itself is throttled
   * inside SensorSystem.
   */
  private updateSensorPicture(nowMs: number): void {
    this.refreshRosters();
    this.refreshAiObstacles();
    this.sensors.update(nowMs, this.shipsByFaction);
  }

  /**
   * Advance the gameplay simulation one fixed step — the server-safe half of
   * the old monolithic tick(). Touches NO scene/view state: controllers →
   * ships → weapons fire → collisions → death/respawn → projectile sim →
   * win/lose, all driving sim objects only. Transient FX (explosions, SFX,
   * shake, hitstop, damage flash) are EMITTED on the SimEventBus, never fired
   * inline; the engine-glow/plume visuals are bridged to updateViews via each
   * combatant's `lastInput`. This is the method a future Colyseus room runs on
   * its tick, and the method the headless smoke harness mirrors.
   */
  private advanceSim(deltaSeconds: number, deltaMs: number, nowMs: number): void {
    this.updateSensorPicture(nowMs);
    this.lockTarget = this.computeLockTarget();

    // The match is over — the sensor picture above keeps ticking, but the
    // gameplay sim freezes on the end screen.
    if (this.state === "victory" || this.state === "defeat") return;

    // Drift-spin every wreck, then rebuild the combined weapon-cover list (the
    // asteroid field's live rocks + the wrecks' freshly-rotated cover circles)
    // the weapon systems read this step. Runs every active step so the list is
    // populated with rocks even when there are no wrecks.
    for (const hulk of this.hulks) hulk.update(deltaSeconds);
    this.refreshWeaponObstacles();

    // Enemy fleet doctrine: re-task the dynamic pool (throttled internally).
    this.fleetCommander?.update(nowMs);
    // Player-side wing doctrine: leader failover + carrier scramble.
    this.wingCommander?.update(nowMs);

    for (const c of this.combatants) {
      const ship = c.ship;
      const isPlayer = ship === this.playerShip;

      // Catapult launch: the sequence drives the ship and its controller is
      // suppressed (frozen in the tube, then flung out) until it clears the
      // bow. Every launching ship runs this — player, wingmen, and enemy
      // fleet alike — so nobody moves until their own launch fires.
      if (c.launch && !c.launch.isComplete) {
        if (ship.isAlive) {
          c.launch.update(deltaSeconds, ship);
          if (c.launch.justLaunched) {
            this.events.emit("shipLaunched", { ship });
          }
          // Engine FX stays dark for the whole launch (updateViews reads this):
          // the ship is occluded by the carrier, and the GlowLayer composites
          // emissive over the hull with no depth test, so a lit glow would
          // bleed through as "ghost lights". Cleared input = forced-off FX.
          c.lastInput = null;
          if (c.launch.isComplete) {
            // The match goes live the instant the PLAYER clears the bow;
            // the rest of the wing may still be launching behind them.
            if (isPlayer && this.state === "launching") this.state = "playing";
            c.launch = null;
          }
          continue;
        }
        // Died mid-launch (a stray hit) — abandon the catapult and fall
        // through to normal death handling below.
        c.launch = null;
      }

      const input = c.controller.update(deltaSeconds, ship, this.worldByFaction[ship.faction]);
      ship.update(deltaSeconds, input);
      // Record the input the ship flew on so updateViews can light its exhaust
      // from it (the engine glow + maneuvering plumes are view-only).
      c.lastInput = input;

      if (ship.isAlive && input.fire) {
        const positions = ship.tryFire();
        for (const p of positions) {
          // Each bolt carries ITS shooter + per-type damage (a Breaker's
          // bolts hit harder than a Spitfire's on the same faction system).
          this.factionLasers[ship.faction].spawn(p, ship.rotationY, ship, ship.laserDamage);
        }
        if (positions.length > 0) {
          this.events.emit("shipFiredLaser", { ship, muzzles: positions });
        }
      }

      // Missiles: any ship whose type carries a rack. The player's round
      // homes on their HUD lock; an AI pilot's homes on the fresh contact
      // its controller chose (AIController.missileTarget). No lock =
      // ballistic (it may still reacquire mid-flight). Like the lasers,
      // the round spawns into the SHOOTER's faction system carrying the
      // shooter for attribution.
      if (ship.isAlive && input.fireMissile) {
        const missilePositions = ship.tryFireMissile();
        if (missilePositions.length > 0) {
          const homing = isPlayer
            ? this.lockTarget
            : c.controller instanceof AIController
              ? c.controller.missileTarget
              : null;
          for (const p of missilePositions) {
            this.factionMissiles[ship.faction].spawn(
              p,
              ship.rotationY,
              homing,
              ship,
            );
          }
          this.events.emit("missileFired", { ship, target: homing });
        }
      }

      // Jump drive: a key edge (player) or the AI jump-out doctrine arms or
      // cancels the spool; completing it teleports the ship home into its
      // service bubble at zero velocity (docs/JUMP-DRIVE-AND-RESUPPLY.md).
      if (ship.isAlive) {
        if (input.jumpPressed) {
          const ev = ship.onJumpIntent();
          if (ev === "spool-started") {
            this.events.emit("jumpSpoolStarted", { ship });
          } else if (ev === "spool-cancelled") {
            this.events.emit("jumpCancelled", { ship });
          } else if (ev === "cooldown-denied") {
            this.events.emit("jumpDenied", {
              ship,
              remainingMs: ship.jumpCooldownRemainingMs,
            });
          }
        }
        if (ship.tickJump(deltaSeconds)) {
          const home = this.motherships[ship.faction];
          if (home.isAlive) {
            const fromX = ship.position.x;
            const fromZ = ship.position.z;
            // Arrival point, NOT the raw bay staging coordinate — the bay sits
            // inside the hull colliders and an unprotected teleport there
            // wedges the ship (no launch sequence to suspend the keep-out).
            const bay = home.getJumpArrivalPosition(c.bayIndex);
            ship.jumpTeleport(bay.x, bay.z, home.rotationY);
            this.events.emit("jumpFired", {
              ship,
              fromX,
              fromZ,
              toX: ship.position.x,
              toZ: ship.position.z,
            });
          }
        }
      }

      // Carrier service: a ship loitering (slowed below loiterMaxSpeed) inside
      // its OWN carrier's service bubble repairs + rearms over time. The same
      // service a jump arrival drops into (docs/JUMP-DRIVE-AND-RESUPPLY.md).
      if (ship.isAlive) {
        const home = this.motherships[ship.faction];
        const docked =
          home.isAlive &&
          ship.speed <= GameConfig.service.loiterMaxSpeed &&
          home.serviceZoneContains(ship.position.x, ship.position.z);
        const state: "servicing" | "docked" | null = docked
          ? ship.serviceTick(deltaSeconds)
            ? "servicing"
            : "docked"
          : null;
        c.serviceState = state;
        if (isPlayer) this.playerServiceState = state;
      }
    }

    // Carrier defense turrets: each live turret tracks its faction's sensor
    // picture and fires into that faction's LaserSystem (shooter = null — a
    // turret isn't a Ship; onHit/feedback handle a null shooter). Bolts go
    // into the carrier's OWN faction system, so a humans turret hits machines.
    if (!this.flightSchoolMode) {
      for (const f of ["humans", "machines"] as Faction[]) {
        const ms = this.motherships[f];
        const fires = ms.updateTurrets(deltaSeconds, this.sensors.contacts[f], nowMs);
        for (const cmd of fires) {
          this.factionLasers[f].spawn(cmd.origin, cmd.rotationY, null, cmd.damage, true, cmd.velocityY);
          this.events.emit("turretFired", {
            faction: f,
            origin: cmd.origin,
            rotationY: cmd.rotationY,
          });
        }
      }
    }

    // Ships that rammed a rock this frame: hard-bump them off it + damage.
    this.resolveAsteroidCollisions(nowMs);
    // The carriers are solid: bump out anyone overlapping a hull section.
    this.resolveMothershipCollisions();
    // Wrecks are solid too: oriented keep-out bump + cooldowned scrape damage.
    this.resolveHulkCollisions(nowMs);
    // Terrain walls: capsule keep-out bump + cooldowned scrape damage.
    this.resolveWallCollisions(nowMs);
    // Ion storms zap anyone loitering inside (per-ship cadence in StormSystem).
    this.resolveStormZaps(nowMs);
    // Strategic layer: capture/energy (station maps only) + declarative
    // effect application — same fixed tick position as BattleSim.advance
    // (after storm zaps, before death/respawn).
    this.strategic.update(deltaSeconds, this.combatants, this.sensors, this.motherships);

    // Death FX + respawn, per combatant.
    for (const c of this.combatants) {
      const ship = c.ship;
      const isPlayer = ship === this.playerShip;
      if (!ship.isAlive && !ship.explosionFired) {
        this.events.emit("shipDied", { ship });
        ship.explosionFired = true;
      }
      if (ship.shouldRespawn(nowMs)) this.respawnShip(c, isPlayer);
    }

    // Turret death FX (fires once per turret, gated by its explosionFired
    // latch — same shape as ship death). The strategic "turretOverdrive"
    // repair re-arms the latch, so a revived-then-redestroyed gun announces
    // again (mirrors BattleSim.advance).
    for (const f of ["humans", "machines"] as Faction[]) {
      for (const turret of this.motherships[f].turrets) {
        if (!turret.isAlive && !turret.explosionFired) {
          this.events.emit("turretDestroyed", { position: turret.position });
          turret.explosionFired = true;
        }
      }
      // Subsystem death latch (mirrors BattleSim.advance): announce once on
      // the subsystem's explosionFired flag. Destruction EFFECTS (hangar
      // respawn penalty) are applied declaratively by StrategicSystem.update,
      // not here.
      for (const sub of this.motherships[f].subsystems) {
        if (!sub.isAlive && !sub.explosionFired) {
          sub.explosionFired = true;
          this.events.emit("subsystemDestroyed", {
            mothership: this.motherships[f],
            subsystem: sub,
          });
        }
      }
    }

    this.factionLasers.humans.update(deltaSeconds, deltaMs, nowMs);
    this.factionLasers.machines.update(deltaSeconds, deltaMs, nowMs);
    this.factionMissiles.humans.update(deltaSeconds, deltaMs, nowMs);
    this.factionMissiles.machines.update(deltaSeconds, deltaMs, nowMs);

    // Drift/tumble the rocks + process any shattered by the fire above.
    this.asteroids.update(deltaSeconds);

    this.checkObjectives();
  }

  /**
   * Depict the current sim state — the client-only half of the old tick().
   * Copies sim poses into scene nodes, drives every transient/continuous FX,
   * camera, HUD, radar, and renders. `inHitstop` is the freeze frame (sim
   * static, but camera shake / audio / HUD keep animating — the intentional
   * hitstop asymmetry); `simStepRan` is whether advanceSim advanced the
   * gameplay body this frame, which gates the engine FX that used to live
   * inside the sim loop.
   */
  private updateViews(
    deltaSeconds: number,
    deltaMs: number,
    nowMs: number,
    inHitstop: boolean,
    simStepRan: boolean,
  ): void {
    // --- Depictions: copy every ship's sim pose into its scene root, and
    // every weapon system's live projectiles onto its mesh pool. Runs
    // every frame (during hitstop the poses simply haven't changed) and
    // BEFORE the camera/FX below so anything parented to a ship root sees
    // this frame's transform.
    for (const c of this.combatants) {
      c.view.updateLaunch(
        c.ship, this.motherships[c.ship.faction], c.launch !== null,
        simStepRan && !inHitstop ? deltaSeconds : 0,
      );
    }
    // Spin each wreck's mesh to match its (sim-owned) rotation. Reads rotationY
    // every frame so the drift-spin is smooth even though it only advances in
    // advanceSim (frozen during hitstop / after the match, like the rest).
    for (let i = 0; i < this.hulks.length; i++) {
      this.hulkViews[i].update(
        this.hulks[i].rotationY,
        this.hulks[i].rotationX,
        this.hulks[i].rotationZ,
      );
    }
    // Swing each carrier's turret barrels to their sim aim (carriers are static,
    // so only the turrets need a per-frame sync).
    this.mothershipViews.humans.syncTurrets();
    this.mothershipViews.machines.syncTurrets();
    this.mothershipViews.humans.syncSubsystems();
    this.mothershipViews.machines.syncSubsystems();
    // Death-wreck swap + staggered deck-fire ignition (latched internally;
    // a no-op while both carriers live).
    this.mothershipViews.humans.syncWreck(nowMs);
    this.mothershipViews.machines.syncWreck(nowMs);
    // Capture stations: retint beacons/rings from ownership + capture state.
    for (const sv of this.stationViews) sv.update(nowMs);
    this.factionLaserViews.humans.update();
    this.factionLaserViews.machines.update();
    this.factionMissileViews.humans.update();
    this.factionMissileViews.machines.update();

    // Light each AI ship's exhaust (engine glow + maneuvering plumes) from the
    // input it flew on this sim step. Only when the sim actually advanced —
    // these used to sit inside the sim loop, so they froze during hitstop and
    // after the match ends. Dead ships pass all-false (the AIController emits
    // that), so the FX tapers off rather than freezing lit. The player uses the
    // standalone engineGlow/secondaryThrusters below, so it has no aiVisuals
    // entry and is skipped here.
    if (simStepRan) {
      for (const c of this.combatants) {
        const vis = this.aiVisuals.get(c.ship);
        if (!vis) continue;
        if (c.lastInput === null) {
          // Mid-launch: keep the glow dark (occluded by the carrier; a lit glow
          // bleeds through the hull via the GlowLayer). Re-shows next step.
          vis.glow?.hide();
          vis.thrusters?.update(deltaSeconds, false, false, false);
        } else {
          const alive = c.ship.isAlive;
          vis.glow?.update(
            deltaSeconds,
            c.ship.speed,
            c.ship.maxSpeed,
            alive && c.lastInput.thrust,
          );
          vis.thrusters?.update(
            deltaSeconds,
            alive && c.lastInput.reverse,
            alive && c.lastInput.strafeLeft,
            alive && c.lastInput.strafeRight,
          );
        }
      }
    }

    // Explosions animate through the end screen (so the death spectacle plays
    // out) but pause during hitstop, like the rest of the sim.
    if (!inHitstop) this.explosions.update(deltaSeconds, deltaMs);
    // Jump cracks + hull ghosts ride the same hitstop gate as explosions.
    if (!inHitstop) this.jumpFlashes.update(deltaMs);
    if (!inHitstop) this.shieldHitFlashes.update(deltaMs);
    if (!inHitstop) this.jumpGhosts.update(deltaMs);
    // Storm flicker + lightning ride it too (a freeze-frame mid-strike is fine).
    if (!inHitstop) {
      this.stormClouds.update(deltaSeconds);
      this.lightning.update(deltaSeconds, deltaMs);
    }
    // The shockwave refraction animates THROUGH hitstop (like camera shake —
    // it's a screen distortion, not a simulated object).
    this.jumpRipple.update(deltaMs);

    // --- Animations that continue THROUGH hitstop ---
    const zoomInput =
      (this.input.state.zoomIn ? 1 : 0) - (this.input.state.zoomOut ? 1 : 0);
    if (this.playerShip && !this.playerShip.isAlive) this.openingLaunchCamera?.cancel();
    this.openingLaunchCamera?.update();
    if (this.spectateMode && this.playerShip && this.state !== "victory" && this.state !== "defeat") {
      // OBSERVE mode: the spectator owns the camera from the first frame.
      // Opens on the friendly carrier deck (the seat's launch position) for
      // an establishing beat, then cuts to the nearest live ship; the usual
      // cycle keys walk the roster — which here includes the AI-flown seat.
      if (!this.spectator.active) {
        this.spectator.begin(nowMs, this.playerShip.position, null);
      }
      this.spectateRoster.length = 0;
      for (const c of this.combatants) {
        if (!c.ship.isAlive || c.launch !== null) continue;
        this.spectateRoster.push(this.subjectFor(c.ship));
      }
      this.spectator.update(
        deltaSeconds,
        nowMs,
        this.cameraRig,
        zoomInput,
        this.input.state,
        this.spectateRoster,
      );
      this.starfield?.update();
      this.backdrop?.update(this.cameraRig.camera.getTarget());
      // The AI-flown seat's exhaust rides its emitted input, exactly like a
      // wingman's (the seat has the standalone player glow, not an aiVisuals
      // entry, so it's driven here rather than in the aiVisuals loop).
      if (!inHitstop && simStepRan) {
        const li = this.playerCombatant?.lastInput ?? null;
        if (li === null) {
          this.engineGlow?.hide();
          this.secondaryThrusters?.update(deltaSeconds, false, false, false);
        } else {
          const alive = this.playerShip.isAlive;
          this.engineGlow?.update(
            deltaSeconds,
            this.playerShip.speed,
            this.playerShip.maxSpeed,
            alive && li.thrust,
          );
          this.secondaryThrusters?.update(
            deltaSeconds,
            alive && li.reverse,
            alive && li.strafeLeft,
            alive && li.strafeRight,
          );
        }
      }
    } else if (!this.spectateMode && this.playerShip && this.playerShip.isAlive) {
      if (this.spectator.active) {
        // Respawn edge: hard-cut from the spectate subject back to our own
        // catapult (a smoothed pan would streak the whole arena past).
        this.spectator.end();
        this.cameraRig.snapTo(this.playerShip.position);
      }
      const playerLaunch = this.playerLaunch;
      if (playerLaunch && !this.openingLaunchCamera?.active) {
        this.cameraRig.setZoom(playerLaunch.desiredZoom);
      }
      this.cameraRig.update(
        deltaSeconds,
        this.playerShip.position,
        this.playerShip.velocity,
        zoomInput,
      );
      this.starfield?.update();
      this.backdrop?.update(this.cameraRig.camera.getTarget());
      if (!inHitstop) {
        // Keep the glow off through the player's launch (it's occluded by the
        // carrier; a lit glow would bleed through the hull via the GlowLayer).
        // update() re-shows it the first frame after the catapult completes.
        if (playerLaunch) {
          this.engineGlow?.hide();
        } else {
          this.engineGlow?.update(
            deltaSeconds,
            this.playerShip.speed,
            this.playerShip.maxSpeed,
            this.input.state.thrust,
          );
        }
        const alive = this.playerShip.isAlive;
        this.secondaryThrusters?.update(
          deltaSeconds,
          alive && this.input.state.reverse,
          alive && this.input.state.strafeLeft,
          alive && this.input.state.strafeRight,
        );
      }
    } else if (this.playerShip && this.state === "playing") {
      // Death spectate: while the redeploy clock runs, follow a live ship
      // (killer first) instead of freezing on the wreck. Once the match ends
      // neither branch runs — the end banner owns the screen, camera holds.
      if (!this.spectator.active) {
        this.spectator.begin(
          nowMs,
          this.playerShip.position,
          this.playerKiller ? this.subjectFor(this.playerKiller) : null,
        );
        this.playerKiller = null;
      }
      // This frame's watchable roster: live, out of the launch tube, not us.
      this.spectateRoster.length = 0;
      for (const c of this.combatants) {
        if (c.ship === this.playerShip || !c.ship.isAlive || c.launch !== null)
          continue;
        this.spectateRoster.push(this.subjectFor(c.ship));
      }
      this.spectator.update(
        deltaSeconds,
        nowMs,
        this.cameraRig,
        zoomInput,
        this.input.state,
        this.spectateRoster,
      );
      this.starfield?.update();
      this.backdrop?.update(this.cameraRig.camera.getTarget());
    }
    this.playerDamageFlash?.update();
    for (const flash of this.aiDamageFlashes.values()) flash.update();

    const engineIntensity =
      this.playerShip && this.playerShip.isAlive
        ? (this.engineGlow?.currentIntensity ?? 0)
        : 0;
    this.sound.updateEngine(deltaSeconds, engineIntensity);

    // Incoming-missile warning (RWR). Presentation, so it runs THROUGH
    // hitstop with the rest of this block (audio + HUD continue during
    // freeze frames; the threat picture is simply static while the sim is
    // paused). Passing player = null outside live play — launch countdown,
    // end screens, death gaps — forces it quiet, fading any active pulse.
    const rwrActive =
      !this.spectateMode && // OBSERVE mode: nobody's in the seat to warn
      this.state === "playing" &&
      this.playerShip !== null &&
      this.playerShip.isAlive;
    this.missileWarning.update(
      deltaSeconds,
      nowMs,
      this.factionMissiles[this.enemyFaction],
      rwrActive ? this.playerShip : null,
    );

    // HUD.
    if (this.spectateMode) {
      // OBSERVE mode: the stat cluster tracks whoever the camera follows —
      // hp/ammo/sig/service state read from THAT ship's sim, kills/score
      // from its leaderboard row — so you can watch a wounded pilot dock,
      // refill, and sortie again. The cluster hides during the establishing
      // shot and wreck-holds (no subject); the spectate label names the ship.
      const subject = this.spectator.currentSubject;
      let followed: Combatant | null = null;
      if (subject) {
        for (const c of this.combatants) {
          if (this.spectateSubjects.get(c.ship) === subject) {
            followed = c;
            break;
          }
        }
      }
      this.hudRoot.style.display = followed ? "" : "none";
      if (followed) {
        const ship = followed.ship;
        // The signature cue is asked of the FOLLOWED ship's enemy — the same
        // DETECTED/HIDDEN/NO TRACK line its own pilot would see.
        const signature = this.sensors.isTracked(opposing(ship.faction), ship)
          ? "detected"
          : this.sensors.isConcealed(ship.position)
            ? "hidden"
            : "untracked";
        const row = this.scoreBoard.rowFor(ship);
        this.hud.update(
          ship,
          nowMs,
          false, // lock is a first-person cue — meaningless from outside
          this.cameraRig.currentZoom,
          signature,
          row?.kills ?? 0,
          0, // wing kills are a player-seat notion
          row?.score ?? 0,
          0, // no persistent best for a spectated pilot
        );
        this.hud.setServiceStatus(followed.serviceState);
        this.hud.setJumpSpool(
          ship.isSpoolingJump ? ship.jumpSpoolProgress : null,
        );
        // The pilot's current AI command — every observed ship is AI-flown,
        // but guard anyway (controller is the ShipController interface).
        const ai =
          followed.controller instanceof AIController
            ? followed.controller
            : null;
        this.hud.setCommand(
          ai
            ? ai.currentOrder.toUpperCase() + (ai.isRetreating ? " · RTB" : "")
            : null,
        );
      }
      this.hud.setObserving(
        this.state === "playing" || this.state === "launching"
          ? this.spectator.subjectLabel
          : null,
      );
    } else if (this.playerShip) {
      // The stealth cue asks the ENEMY's sensor picture about the player.
      const signature = this.sensors.isTracked(this.enemyFaction, this.playerShip)
        ? "detected"
        : this.sensors.isConcealed(this.playerShip.position)
          ? "hidden"
          : "untracked";
      this.hud.update(
        this.playerShip,
        nowMs,
        this.lockTarget !== null,
        this.cameraRig.currentZoom,
        signature,
        this.playerKills,
        this.wingKills,
        this.score,
        this.bestScore,
      );
      this.hud.setServiceStatus(this.playerServiceState);
      this.hud.setJumpSpool(
        this.playerShip.isSpoolingJump ? this.playerShip.jumpSpoolProgress : null,
      );
      // Redeploy countdown while dead (hidden once the match is decided —
      // the end banner owns the screen).
      this.hud.setRespawnCountdown(
        this.state === "playing"
          ? this.playerShip.respawnRemainingMs(nowMs)
          : null,
        this.playerShip.respawnTotalMs,
      );
      // Who the death-cam is following (null hides the line — alive, still
      // lingering on the wreck, or the match ended and the banner owns the
      // screen — the end state freezes the camera but never calls end()).
      this.hud.setSpectating(
        this.state === "playing" ? this.spectator.subjectLabel : null,
      );
    }
    this.hud.setMothershipHp(
      this.motherships.humans.hp / this.motherships.humans.maxHp,
      this.motherships.machines.hp / this.motherships.machines.maxHp,
    );
    this.hud.setSubsystems(
      this.motherships.humans.subsystems,
      this.motherships.machines.subsystems,
    );
    {
      // Station-power shield segments under the carrier bars: one per
      // station, lit while this faction owns it.
      let ownedHumans = 0;
      let ownedMachines = 0;
      for (const st of this.strategic.stations) {
        if (st.owner === "humans") ownedHumans++;
        else if (st.owner === "machines") ownedMachines++;
      }
      this.hud.setShieldPower(
        ownedHumans,
        ownedMachines,
        this.strategic.stations.length,
      );
    }
    this.hud.setEnergy(
      this.strategic.active,
      this.strategic.energy.humans,
      this.strategic.tier.humans,
      this.strategic.energy.machines,
      this.strategic.tier.machines,
    );
    // Capture status: while the player sits inside a station's dock ring,
    // say exactly what's happening — live meter %, contested, or the
    // "you're too fast to dock" teach.
    let captureStatus: CaptureStatus | null = null;
    if (
      this.playerShip?.isAlive &&
      !this.playerLaunch &&
      this.strategic.active
    ) {
      for (const st of this.strategic.stations) {
        const dx = this.playerShip.position.x - st.position.x;
        const dz = this.playerShip.position.z - st.position.z;
        if (dx * dx + dz * dz > st.radius * st.radius) continue;
        captureStatus =
          this.playerShip.speed > GameConfig.stations.dockMaxSpeed
            ? { text: "REDUCE SPEED TO DOCK", tone: "neutral" }
            : captureStatusFor(st, this.playerFaction);
        break;
      }
    }
    this.hud.setCaptureStatus(captureStatus);
    if (this.playerShip) {
      this.radar.update(
        this.playerShip,
        this.shipsByFaction[this.playerFaction],
        this.sensors.contacts[this.playerFaction],
        this.missileWarning.threats,
        this.motherships,
        this.asteroids.asteroids,
        this.combatNebulas.zones,
        this.stormClouds.zones,
        this.strategic.stations,
        this.walls,
        nowMs,
      );
    }
    // Nameplates: wing callsigns always, an enemy's only while it's the
    // current missile-lock target, never the player's own (the own-ship
    // engine tint is that cue). Launch-gated — a plate for a ship still in the
    // tube would float over the carrier hull (DOM ignores occlusion).
    if (this.nameplates && this.playerShip) {
      this.nameplates.begin(this.cameraRig.currentZoom);
      for (const c of this.combatants) {
        if (c === this.playerCombatant || c.launch !== null || !c.ship.isAlive) continue;
        const friendly = c.ship.faction === this.playerFaction;
        if (
          !friendly &&
          c.ship !== this.lockTarget &&
          c.ship !== this.flightSchoolTarget
        ) continue;
        const sign = this.shipCallsigns.get(c.ship);
        if (!sign) continue;
        this.nameplates.show(sign, sign, c.ship.position.x, c.ship.position.z, "ai", c.ship.faction);
      }
      this.nameplates.end();
    }
    this.hud.setLaunchOverlay(this.playerLaunch?.overlayText ?? null);
    const matchOver = this.state === "victory" || this.state === "defeat";
    this.hud.setEndBanner(
      this.state === "victory" ? "victory" : this.state === "defeat" ? "defeat" : null,
      `KILLS ${this.playerKills} · SCORE ${this.score}${
        this.score > 0 && this.score >= this.bestScore ? " · NEW BEST" : ""
      }`,
      // The match leaderboard — computed only once the banner will show
      // (setEndBanner is idempotent, so this renders exactly once).
      matchOver ? this.scoreBoard.rows() : undefined,
    );
  }

  /** The player's countdown and respawn zoom; the opening camera watches the fleet. */
  private get playerLaunch(): LaunchSequence | null {
    return this.playerCombatant?.launch ?? null;
  }

  /**
   * Build a catapult sequence for the given carrier, derived from its facing so
   * either mothership launches correctly (humans fire +Z, machines fire -Z).
   * `holdSec` is the time frozen in the tube before the catapult fires (the
   * player's cinematic countdown, plus a per-ship stagger for the rest of the
   * wing); `cinematic` (player only) drives the camera zoom + 3-2-1 overlay.
   */
  private makeLaunchSequence(
    home: Mothership,
    holdSec: number,
    cinematic: boolean,
    skipIntro = false,
  ): LaunchSequence {
    const fwd = home.getLaunchForward();
    const seq = new LaunchSequence(
      fwd.x,
      fwd.z,
      home.position.x,
      home.position.z,
      home.getLaunchExitDistance(),
      holdSec,
      cinematic,
      skipIntro,
    );
    // Land the camera on the pilot's own (persisted) zoom, not the config
    // default. At match start the rig holds the restored preference, so the
    // intro eases down onto it; on a respawn relaunch this equals the live
    // zoom, so the per-frame setZoom(desiredZoom) is a no-op instead of a
    // reset of whatever the pilot had dialed in.
    if (cinematic) seq.landingZoom = this.cameraRig.currentZoom;
    return seq;
  }

  /**
   * Launch both fleets from their carriers at match start. The player runs the
   * full cinematic and catapults first; their wingmen stream out one behind the
   * other, and the enemy fleet does the same from its own carrier — so no ship
   * moves until its own catapult fires (the wing no longer leaks out during the
   * countdown), and the enemy starts at its carrier instead of beside the
   * player.
   */
  private assignInitialLaunches(): void {
    // The player's queue: the player first (cinematic), then their wingmen.
    const friendly: Combatant[] = [];
    if (this.playerCombatant) friendly.push(this.playerCombatant);
    for (const c of this.combatants) {
      if (c.ship.faction === this.playerFaction && c !== this.playerCombatant) {
        friendly.push(c);
      }
    }
    const enemy = this.combatants.filter((c) => c.ship.faction === this.enemyFaction);

    const base = LaunchSequence.cinematicHoldSec();
    this.launchFleet(friendly, this.motherships[this.playerFaction], base);
    this.launchFleet(enemy, this.motherships[this.enemyFaction], base);
    if (!this.spectateMode) {
      this.openingLaunchCamera = new OpeningLaunchCamera(
        this.cameraRig,
        this.motherships[this.playerFaction],
        friendly.map(c => {
          const initialLaunch = c.launch;
          return {
            bayIndex: c.bayIndex,
            isFinished: () => !c.ship.isAlive || c.launch !== initialLaunch || !initialLaunch || initialLaunch.isComplete,
          };
        }),
      );
    }
  }

  /**
   * Stage a fleet `queue` in the bays of `home` and give each ship a launch
   * sequence. Bays fill in contiguous blocks of `shipsPerBay` (the first block
   * launches from bay 0, the next from bay 1, …) so a small wing all streams out
   * of the same tube and arrives together instead of one ship peeling off the
   * far bay. Each ship launches `staggerSec` after the previous (the first at
   * `baseHoldSec`, which for the player side is the cinematic countdown). The
   * player's own launch is the cinematic one.
   */
  private launchFleet(queue: Combatant[], home: Mothership, baseHoldSec: number): void {
    const bays = home.getLaunchBayCount();
    const perBay = GameConfig.launch.shipsPerBay;
    const stagger = GameConfig.launch.staggerSec;
    const spacing = GameConfig.launch.queueSpacing;
    const fwd = home.getLaunchForward();
    queue.forEach((c, i) => {
      const bayIndex = Math.min(Math.floor(i / perBay), bays - 1);
      c.bayIndex = bayIndex;
      const start = home.getLaunchStartPosition(bayIndex);
      // Hold each ship at its QUEUE SLOT — nose-to-tail behind the tube mouth
      // along the launch axis — not at the shared bay point, so a waiting wing
      // is a visible line on the deck instead of a stack. The catapult run
      // integrates from wherever the ship holds, so a deeper slot just gets a
      // slightly longer deck run before it clears the bow.
      const slot = i - bayIndex * perBay;
      c.ship.respawn(
        start.x - fwd.x * spacing * slot,
        start.z - fwd.z * spacing * slot,
        home.rotationY,
      );
      const isPlayer = c === this.playerCombatant;
      // OBSERVE mode skips the cinematic countdown overlay/zoom — the camera
      // is in the spectator, not on this seat (launch cadence is unchanged).
      c.launch = this.makeLaunchSequence(
        home,
        baseHoldSec + i * stagger,
        isPlayer && !this.spectateMode,
      );
    });
  }

  /**
   * Derives a single engine-glow emitter at the rear-center of a ship's mesh,
   * in ship-local coordinates. Used for GLB enemies that carry no thruster
   * markers: places the glow at the model's tail (min Z, since forward is +Z)
   * regardless of the model's size. Call before the root is positioned (it's at
   * identity then, so the mesh bounds are already in ship-local space).
   */
  private rearEmitters(
    root: TransformNode,
  ): Array<{ x: number; y: number; z: number }> {
    const meshes = root.getChildMeshes(false);
    if (meshes.length === 0) return [];
    const inv = root.getWorldMatrix().clone().invert();
    let min = new Vector3(Infinity, Infinity, Infinity);
    let max = new Vector3(-Infinity, -Infinity, -Infinity);
    for (const m of meshes) {
      m.computeWorldMatrix(true);
      for (const corner of m.getBoundingInfo().boundingBox.vectorsWorld) {
        const local = Vector3.TransformCoordinates(corner, inv);
        min = Vector3.Minimize(min, local);
        max = Vector3.Maximize(max, local);
      }
    }
    // Rear = min Z; nudge slightly forward so the glow sits at the nozzle plane
    // rather than poking out behind. Centered in X, mid-height in Y.
    return [
      { x: (min.x + max.x) * 0.5, y: (min.y + max.y) * 0.5, z: min.z + 0.15 },
    ];
  }

  /**
   * Build an AI fighter — the Ship sim plus its ShipView depiction — of the
   * given catalog `type` for a faction. If `template` is given, the fighter's
   * view is a CLONE of that loaded GLB (two-tier root like the player's, so
   * the view drives the outer root while the clone carries the model's
   * alignment); otherwise it gets the procedural faction-themed FighterMesh.
   */
  private makeFighter(
    faction: Faction,
    type: ShipTypeConfig,
    template: TransformNode | null = null,
  ): { ship: Ship; view: ShipView } {
    let root: TransformNode;
    if (template) {
      root = new TransformNode(`fighter_${faction}_root`, this.scene);
      template.instantiateHierarchy(root, { doNotInstantiate: true });
      // The template is disabled so it never renders as a stray ship; force the
      // clone's whole subtree back on (clones can inherit the disabled flag).
      root.setEnabled(true);
      for (const n of root.getDescendants()) n.setEnabled(true);
    } else {
      root = buildFighterMesh(this.scene, this.glowLayer, faction);
    }
    const ship = new Ship({
      faction,
      maxHp: type.maxHp,
      respawnDelayMs: GameConfig.combat.enemyRespawnDelayMs,
      startMissileAmmo: type.missileAmmo,
      missileSalvo: type.missileSalvo,
      startCannonAmmo: type.cannonAmmo,
      movement: type,
      laserDamage: type.laserDamage,
      hitRadius: type.hitRadius,
      fireSound: type.fireSound,
      heavy: type.heavy,
    });
    return { ship, view: new ShipView(root) };
  }

  /**
   * The stable death-spectate adapter for a ship (created on first use).
   * Position/life are live getters into the sim ship; the callsign is fixed
   * at creation (callsigns never change mid-match).
   */
  private subjectFor(ship: Ship): SpectateSubject {
    let s = this.spectateSubjects.get(ship);
    if (!s) {
      s = {
        get position() {
          return ship.position;
        },
        get isAlive() {
          return ship.isAlive;
        },
        callsign: this.shipCallsigns.get(ship) ?? "UNKNOWN",
      };
      this.spectateSubjects.set(ship, s);
    }
    return s;
  }

  /**
   * Respawn a dead ship by relaunching it from its own carrier: every ship —
   * the player, their wingmen, and the enemy fleet — streams back out of its
   * mothership's bay via a streamlined (skip-intro) catapult out of the bay it
   * was assigned at match start, so reinforcements always re-enter from the
   * carrier rather than popping into the arena.
   */
  private respawnShip(c: Combatant, isPlayer: boolean): void {
    const ship = c.ship;
    const home = this.motherships[ship.faction];
    // No respawn once a carrier is gone (for the player that path ends in defeat,
    // and a fallen enemy carrier means the match is already won).
    if (!home.isAlive) return;
    // Re-route around destroyed hangar bays: keep the assigned bay while it
    // lives, else launch from a surviving one (deterministic pick).
    const liveBays = home.getLiveLaunchBayIndices();
    const bayIndex = liveBays.includes(c.bayIndex)
      ? c.bayIndex
      : liveBays[c.bayIndex % liveBays.length];
    const start = home.getLaunchStartPosition(bayIndex);
    ship.respawn(start.x, start.z, home.rotationY);
    // Flush the trail history so no streak appears on the first thrust after
    // teleporting to the respawn position.
    if (isPlayer) {
      this.engineGlow?.resetTrails();
    } else {
      this.aiVisuals.get(ship)?.glow?.resetTrails();
    }
    // skipIntro = immediate catapult, no wide shot / countdown on a respawn.
    c.launch = this.makeLaunchSequence(home, 0, isPlayer, true);
  }

  /** Win when the enemy mothership falls; lose when yours does. */
  private checkObjectives(): void {
    if (this.flightSchoolMode) return;
    if (this.state !== "playing" && this.state !== "launching") return;
    if (!this.motherships[this.enemyFaction].isAlive) {
      this.endMatch("victory", this.motherships[this.enemyFaction]);
    } else if (!this.motherships[this.playerFaction].isAlive) {
      this.endMatch("defeat", this.motherships[this.playerFaction]);
    }
  }

  /** Freeze the sim, play the mothership death spectacle, show the banner. */
  private endMatch(outcome: "victory" | "defeat", destroyed: Mothership): void {
    this.state = outcome;
    // Kill any in-progress launch (e.g. the player's cinematic) so its overlay
    // clears and the catapult stops driving a ship under the end banner.
    for (const c of this.combatants) c.launch = null;
    this.openingLaunchCamera?.cancel();

    this.events.emit("mothershipDied", { mothership: destroyed });
  }

  handleResize(): void {
    this.engine.setHardwareScalingLevel(1 / renderPixelRatio(this.graphicsQuality, window.devicePixelRatio));
    this.engine.resize();
  }
}
