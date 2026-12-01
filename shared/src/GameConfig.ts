// Type-only import — erased at compile time, so no runtime cycle with Ship.ts
// (which imports the GameConfig value from here).
import type { ShipTypeConfig } from "./sim/Ship";
// Type-only as well — keys the per-faction records below (fleets, rosters).
import type { Faction } from "./Faction";

/**
 * Central tuning constants. Adjust to tune feel.
 *
 * IMPORTANT: rates are expressed per second (not per frame), so behavior is
 * identical at 60 Hz, 144 Hz, or any other refresh rate. Anything that ends
 * in `Rate` should be fed into the helpers in `math.ts` (exponentialDecay /
 * exponentialMultiplier), never multiplied raw per frame.
 */

/**
 * THE SHIP CATALOG — one entry per flyable ship type, each a complete,
 * self-contained profile: movement, weapons, HP, per-bolt laser damage,
 * missile rack, collision radius, model file, and fire sound. The player picks
 * a type via `GameConfig.player.shipType`; the enemy fleet mixes types via
 * `GameConfig.enemy.fleet`. Adding a ship = adding ONE entry here (plus a GLB
 * in /public/models/ and its orientation entry in `GameConfig.shipModels`).
 *
 * Muzzle coordinates are SHIP-LOCAL (+Z forward, +X starboard). When a type's
 * GLB carries `muzzle.*` empties, those markers override this list for ships
 * loaded through `AssetLoader.loadPlayerShip` (the player + wingmen); fleet
 * CLONES read only this config list, so keep it in sync with the GLB's
 * empties (scaled by the model's `shipModels` scale).
 */
const shipTypes = {
  /**
   * Spitfire — the human dogfighter. The baseline profile: fast, agile,
   * modest punch. (Values were GameConfig.player before the catalog existed.)
   */
  spitfire: {
    model: "spitfire.glb",
    /** Forward acceleration (units / sec^2) while thrust is held. */
    thrust: 48,
    /** Reverse acceleration (units / sec^2) while reverse is held. */
    reverseThrust: 18,
    /**
     * Lateral (sideways) acceleration (units / sec^2) while strafe is held.
     * Tuned below forward thrust so strafing reads as a dodge, not a sprint.
     */
    strafeThrust: 34,
    /** Cap on velocity magnitude (units / sec). */
    maxSpeed: 24,
    /** Exponential drag rate (1/sec) — see math.ts helpers. */
    dragRate: 0.9,
    /** Angular speed (radians / sec). */
    rotationSpeed: 4.5,
    /** Minimum time between consecutive laser shots. */
    fireCooldownMs: 120,
    /** Dual wing blasters (fallback — the GLB's muzzle.* markers override). */
    muzzles: [
      { x: -0.85, y: 0, z: 0.1 },
      { x: 0.85, y: 0, z: 0.1 },
    ],
    /**
     * "alternate" — round-robin one muzzle per shot (same DPS as a single
     * muzzle; fireCooldownMs governs total rate). "salvo" — every muzzle
     * fires per shot (multiplies DPS by the muzzle count; rebalance
     * fireCooldownMs if you flip this).
     */
    fireMode: "alternate",
    maxHp: 100,
    /** Damage per bolt. */
    laserDamage: 20,
    /** Heat-seeker rack size. */
    missileAmmo: 10,
    /** Single-tube launcher. */
    missileSalvo: 1,
    /**
     * Cannon magazine (laser rounds). ~240 ≈ 30s of sustained fire at the
     * 120ms cycle — a disciplined pilot rarely empties it; a trigger-holder
     * runs dry partway through an engagement (the anti-spam lever).
     */
    cannonAmmo: 240,
    /** X/Z collision radius (world units). */
    hitRadius: 1.2,
    fireSound: "playerGuns",
    heavy: false,
  },

  /**
   * Breaker — the human HEAVY GUNSHIP (see the story bible: built to crack
   * capital ships and mothership subsystems). Slower and far less nimble than
   * the Spitfire, but it has the best sustained gun DPS in the catalog, soaks
   * twice the damage, and carries double the missile rack. Versus the Reaver
   * it's slightly faster on all fronts — quicker hull, better strafe, equal
   * turn, smaller target — the Reaver answers with more armor, heavier
   * alpha, and twin missile tubes. Four gun muzzles (two nose pairs + two
   * wing turrets) ripple in alternate mode.
   */
  breaker: {
    model: "breaker.glb",
    thrust: 34,
    reverseThrust: 14,
    strafeThrust: 22,
    /** Noticeably slower than the Spitfire's 24 — a weapons truck, not a racer. */
    maxSpeed: 17,
    dragRate: 0.9,
    /**
     * Ponderous next to the fighters, but matched to the Reaver (3.2): the
     * gunships turn as equals, so the Breaker's speed/strafe edge — not a
     * turn deficit — decides the knife fight (raised from 2.9, 2026-07-07).
     */
    rotationSpeed: 3.2,
    /** Heavy bolts on a brisk cycle — 227 DPS, the catalog's best guns. */
    fireCooldownMs: 150,
    /**
     * Mirrors the GLB's muzzle.FL/FR (nose gun pairs, at the barrel tips) +
     * muzzle.WL/WR (wing turret barrel tips, slightly aft of center) empties
     * at shipModels scale 0.35 — used by fleet clones, which don't read GLB
     * markers.
     */
    muzzles: [
      { x: -0.33, y: 0, z: 1.65 },
      { x: 0.33, y: 0, z: 1.65 },
      { x: -0.89, y: 0, z: -0.26 },
      { x: 0.89, y: 0, z: -0.26 },
    ],
    fireMode: "alternate",
    /** Armored: more than twice the Spitfire's hull. */
    maxHp: 220,
    /** Heavy bolts — ~1.7× the fighter guns. */
    laserDamage: 34,
    /** Double rack for the strike role. */
    missileAmmo: 20,
    /** Single-tube launcher — the Reaver is the twin-launch barge. */
    missileSalvo: 1,
    /** Big drum for the gunship's sustained-fire role (~63s at the 150ms cycle). */
    cannonAmmo: 420,
    /** Physically bigger ship, bigger capture circle. */
    hitRadius: 1.7,
    fireSound: "breakerLaser",
    heavy: true,
  },

  /**
   * Wraith — the Novari KNIFE-FIGHTER. The fastest, most agile, hardest-to-hit
   * ship in the catalog, with the best fighter guns — paid for with the
   * lightest hull and no missile rack. It out-runs and out-turns the Spitfire;
   * the Spitfire answers with +30 hull, heat-seekers, and forgiveness.
   */
  wraith: {
    model: "wraith.glb",
    /** Hottest engines in the catalog — above the Spitfire's 48. */
    thrust: 54,
    reverseThrust: 20,
    strafeThrust: 38,
    /** Fastest ship in the game (Spitfire: 24). */
    maxSpeed: 27,
    dragRate: 0.9,
    /** Out-turns everything (Spitfire: 4.5). */
    rotationSpeed: 5.4,
    /** Fastest gun cycle in the catalog — 200 DPS to the Spitfire's 167. */
    fireCooldownMs: 100,
    /** Dual wing muzzles — matches the Spitfire layout. */
    muzzles: [
      { x: -0.85, y: 0, z: 0.1 },
      { x: 0.85, y: 0, z: 0.1 },
    ],
    fireMode: "alternate",
    /** Lightest hull in the game — speed IS the Wraith's armor. */
    maxHp: 70,
    laserDamage: 20,
    /** A light rack — guns and agility are still the core, with a few missiles to fall back on. */
    missileAmmo: 5,
    /** Single-tube launcher. */
    missileSalvo: 1,
    /**
     * Smaller drum than the Spitfire — a pure knife-fighter rewards burst
     * discipline (~18s at its hot 100ms cycle). Only a slim missile rack to
     * fall back on.
     */
    cannonAmmo: 180,
    /** Slim airframe, hardest target in the catalog to hit. */
    hitRadius: 1.0,
    fireSound: "laserGun",
    heavy: false,
  },

  /**
   * Reaver — the Novari HEAVY GUNSHIP (story bible: the machines' answer to
   * the Breaker — more aggressive and alien, built to crack the Bastion).
   * The ARMORED MISSILE BARGE: biggest hull, heaviest alpha per bolt, the
   * biggest missile rack in the catalog, and a TWIN missile launcher (two
   * rounds per trigger pull) — but the slowest guns, the slowest hull, and
   * the biggest target. Versus the Breaker it trades gun DPS and mobility
   * (the Breaker is slightly faster on all fronts; turn is equal) for armor
   * and double ordnance. Four muzzles (twin long chin cannons + the two
   * wing gun pods) ripple in alternate mode. Reverse/strafe sit at
   * Breaker-class authority so a human can fly it off the loadout menu.
   */
  reaver: {
    model: "reaver.glb",
    thrust: 36,
    reverseThrust: 12,
    strafeThrust: 18,
    /** Slowest hull in the catalog (Breaker: 17) — armor over engines. */
    maxSpeed: 16,
    dragRate: 0.9,
    /**
     * Matched to the Breaker (3.2) — the gunships turn as equals, and the
     * Reaver's edge is armor + the twin missile tubes, not handling. Raised
     * from 2.7 after playtests found the old value left the Reaver with no
     * answer at all (2026-07-07).
     */
    rotationSpeed: 3.2,
    /** Slow cycle — 190 DPS, below the Breaker; each bolt hits hardest. */
    fireCooldownMs: 200,
    /**
     * Mirrors the GLB's muzzle.NL/NR (chin cannon tips) + muzzle.WL/WR (wing
     * gun pod tips) empties at shipModels scale 0.35 — used by fleet clones,
     * which don't read GLB markers. Keep in sync with art/reaver.blend.
     */
    muzzles: [
      { x: -0.15, y: 0, z: 1.58 },
      { x: 0.15, y: 0, z: 1.58 },
      { x: -0.86, y: 0, z: 0.81 },
      { x: 0.86, y: 0, z: 0.81 },
    ],
    fireMode: "alternate",
    /** The toughest fighter-class hull in the game. */
    maxHp: 280,
    /** Heaviest bolts in the catalog — a step above the Breaker's 34. */
    laserDamage: 38,
    /** Biggest rack in the game (matters when the player flies one). */
    missileAmmo: 24,
    /**
     * TWIN LAUNCH — the Reaver's signature: every trigger pull ripples two
     * missiles (each spends one ammo, both home on the same lock), so the
     * 24-rack is 12 double punches. The launcher cooldown still paces pulls;
     * this doubles the alpha, not the sustained missile rate.
     */
    missileSalvo: 2,
    /** Biggest drum to match the barge role (~96s at its slow 200ms cycle). */
    cannonAmmo: 480,
    /** Big scythe-winged silhouette, big capture circle. */
    hitRadius: 1.9,
    fireSound: "breakerLaser",
    heavy: true,
  },
} satisfies Record<string, ShipTypeConfig>;

/** A key into the ship catalog: "spitfire" | "breaker" | "wraith". */
export type ShipTypeId = keyof typeof shipTypes;

/** A standing order an AI wingman can fly (mirrors AIController's AIOrder). */
export type WingOrder = "cover" | "formation" | "hunt" | "strike" | "defend";

/**
 * A placed battlefield hazard (docs/ARENA-MAPS.md slice 5). The first net-new
 * persistent mid-match entity beyond ships/bolts/scenery. Maps inject these via
 * applyMap → `GameConfig.hazards`; stock config has none (so the headless
 * baseline is unaffected). The union grows as more hazard kinds land.
 *
 * `hulk` — a derelict capital-ship wreck: indestructible static cover that
 * blocks weapons line-of-sight and keeps ships out, reusing a carrier's hull
 * footprint (`source` = which carrier's hullRects + mesh). Collision is a
 * rotation-invariant circle cluster, so the wreck can slowly drift-rotate
 * (`rotationRate`, rad/sec; `rotationY` = start facing) without the cover
 * desyncing from the mesh. `scale` (default 1) sizes it.
 */
export interface HulkHazard {
  kind: "hulk";
  source: Faction;
  x: number;
  z: number;
  rotationY?: number;
  /** Slow yaw drift-spin, radians/sec (default 0.03 ≈ 1.7°/s). 0 = static. */
  rotationRate?: number;
  /** Start pitch (radians, about the keel-cross axis). Default 0. */
  rotationX?: number;
  /**
   * Slow PITCH tumble, radians/sec — somersaults the wreck about its BEAM axis
   * (nose dives/rises). Default 0. VIEW-ONLY (see rollRate).
   */
  pitchRate?: number;
  /** Start roll (radians, about the keel / long axis). Default 0. */
  rotationZ?: number;
  /**
   * Slow ROLL, radians/sec — BARREL-ROLLS the wreck about its long (keel) axis
   * so the deck rotates round to the belly while the nose keeps its heading
   * (default 0). This is the "show top then belly while lying sideways" spin.
   * VIEW-ONLY: like yaw/pitch it never touches the collision footprint (the flat
   * XZ circle cluster), so cover/keep-out never desync as the mesh rolls.
   */
  rollRate?: number;
  scale?: number;
}

/**
 * `wall` — a static terrain wall (canyon flank, trench side, maze rib): an
 * indestructible capsule-chain collider along a world-space polyline. Weapons
 * die against it (line-of-sight cover), ships are bumped off it (with scrape
 * damage, the hulk pattern), and the AI steers around it. The sim expands each
 * polyline edge into short capsule CHUNKS (sim/Wall.ts) so the AI's circle
 * avoidance sees a string of small keep-outs instead of one corridor-swallowing
 * circle — that chunking is what makes narrow lanes between walls flyable.
 * `width`/`height` default from GameConfig.walls; height is VIEW-ONLY (the sim
 * is 2D on the flight plane).
 */
export interface WallHazard {
  kind: "wall";
  /** Polyline vertices in world X/Z (≥ 2). Consecutive points form edges. */
  points: ReadonlyArray<{ x: number; z: number }>;
  /** Total wall thickness (capsule diameter). Default: walls.width. */
  width?: number;
  /** Ridge height above the flight plane (view-only). Default: walls.height. */
  height?: number;
  /**
   * VIEW-ONLY (planet maps): which side of the polyline — "left"/"right"
   * relative to walking the points in order — carries the raised MESA
   * surface (PlanetTerrain lifts the ground there to planet.mesaTopY, wall
   * crest height, so the wall reads as the carved edge of a trench instead
   * of a ridge standing on a plain). Omit for a free-standing ridge with
   * low ground on both sides. The sim never reads this.
   */
  mesa?: "left" | "right";
}
export type HazardSpec = HulkHazard | WallHazard;

export const GameConfig = {
  /** The ship catalog (see the `shipTypes` doc above). */
  shipTypes,

  player: {
    /**
     * Which catalog entry (GameConfig.shipTypes) the human pilot flies — and,
     * by extension, the player's wingmen, who clone the same ship. Every stat
     * (speed, HP, per-bolt damage, missile rack) follows the type. This is the
     * DEFAULT only: the splash loadout menu picks the ship per run and
     * persists the choice in localStorage (see Loadout.ts).
     */
    shipType: "spitfire" as ShipTypeId,

    /**
     * Which procedural fallback ship to build (used when the type's GLB is
     * missing or fails to load).
     *   "classic" — sleek dart: tapered body, flat wings, blue cockpit dome,
     *               canted wingtip fins.
     *   "viper"   — Colonial-Viper silhouette: long nose, triple-engine
     *               cluster, short swept wings with winglets, red stripes.
     * Flip this value to switch between the two designs.
     */
    shipDesign: "viper" as "classic" | "viper",

    /**
     * Which faction the human pilot flies for. The player is simply the one
     * Ship wearing a LocalInputController; this flag decides which side that
     * is and which mothership is "home" — everything mirrors when it flips.
     * Like shipType above, this is the DEFAULT only: the splash loadout menu
     * chooses the side per run.
     */
    faction: "humans" as Faction,

    /**
     * AI wingmen that fly on the player's side (Phase 5). Each is an ordinary
     * player-faction `Ship` wearing an `AIController` with a standing order —
     * the same seam that drives the enemy fighters, just on the human side.
     * Orders are STATIC (assigned at spawn, no in-game command UI yet); in a
     * future multiplayer build the wing self-organizes instead.
     *
     * The wing is described by ROLE COUNTS, resolved against the player's
     * RUNTIME loadout at spawn (a static type list can't express "the same
     * ship the player chose") — see `resolveWingPlan` (WingPlan.ts), the ONE
     * place counts become concrete {shipType, order} slots for both the
     * client (Game.ts) and the headless harness (tests/sim/HeadlessBattle).
     *
     * Caveats for a wingman whose type differs from the player's:
     * - It is built like an enemy fleet clone: muzzles come from the type's
     *   config list (not GLB markers) and the engine glow sits at a nozzle
     *   derived from the mesh bounds.
     * - Formation quality depends on relative speed: a wingman SLOWER than
     *   the leader's ship (e.g. a Breaker escorting a Spitfire) cannot hold
     *   a slot at your full speed — it will trail when you burn flat-out.
     */
    wingmen: {
      /**
       * How many wingmen of each ROLE launch on the player's side (all zeros
       * disables the wing). Each role carries a fixed standing order — the
       * wing's doctrine is escorts up front, gunships on the boat:
       *   "self"    → the player's chosen ship type (a clone of the loaded
       *               model — same guns/turn/HP, never faster), order "cover":
       *               escort the player in a slot, break to engage anything
       *               within `ai.coverBreakRange` of the player, reform.
       *   "other"   → the OTHER ship type in the player's faction, order
       *               "cover" like the self escorts.
       *   "gunship" → the faction's heavy gunship (factionShips[*] last
       *               entry), order "defend": guard the mothership, intercept
       *               anything inside `ai.defendRadius` of it.
       * These are the "Your Wing" rows on the match-settings screen
       * (TuningSchema) — count knobs, not per-slot dropdowns.
       */
      composition: {
        self: 2,
        other: 2,
        gunship: 2,
      },
      /**
       * Returns the formation slot for wingman `index` in leader-local units
       * (+x = starboard, -z = behind). Generates an expanding V so any count
       * produces a reasonable layout without manual slot entries:
       *
       *   index 0,1 → close flanks  (±14, -10)
       *   index 2,3 → mid flanks    (±19, -18)
       *   index 4,5 → far flanks    (±24, -26)
       *   …and so on
       *
       * Sized for the wing to clear a HEAVY leader (the Breaker is ~3.3 units
       * long): wide enough that a return-to-slot overshoot or a slot swing
       * during a leader course change doesn't cross the leader's hull.
       *
       * Override this function if you want hand-tuned positions instead.
       */
      formationSlot(index: number): { x: number; z: number } {
        const row = Math.floor(index / 2);
        const side = index % 2 === 0 ? -1 : 1;
        return { x: side * (14 + row * 5), z: -10 - row * 8 };
      },
    },
  },

  laser: {
    /** Travel speed in world units / sec. */
    speed: 95,
    /** Time before laser is despawned. */
    lifetimeMs: 1200,
    /** Visual length along the bolt's forward axis. */
    length: 1.2,
    /** Visual half-thickness in X and Y. */
    radius: 0.08,
    /**
     * How far forward of the muzzle (along the bolt's heading) the bolt spawns.
     * The bolt mesh is centered on its position, so ~half its `length` seats the
     * rear tip at the muzzle and the streak reads as emanating from the gun.
     */
    spawnOffset: 0.6,
  },

  missile: {
    // NOTE: rack size (ammo) is PER SHIP TYPE — see shipTypes[*].missileAmmo.
    /** Travel speed (world units / sec). Constant — no acceleration. */
    speed: 45,
    /**
     * Time before an in-flight missile self-destructs. At `speed` 45 this is
     * the "outlast the motor" escape: survive ~3.2s of jukes and the missile
     * burns out. Kept above the AI launch envelope (ai.missileMaxRange 110 ≈
     * 2.4s of straight flight) so a clean, non-juking shot still connects.
     */
    lifetimeMs: 3200,
    /**
     * Body-tube length (world units). Kept well under the ~1.6-unit player
     * ship so the missile reads as a small sub-munition. Total mesh (nose +
     * body) is ~1.36× this.
     */
    length: 0.5,
    /** Body-tube radius (half its diameter). Slim hull. */
    radius: 0.06,
    /** Offset from ship origin where the missile spawns (along ship forward). */
    spawnOffset: 1.2,
    /**
     * Lateral gap (world units) between adjacent rounds of a multi-missile
     * salvo (shipTypes[*].missileSalvo > 1) — a twin launch spawns at
     * ±salvoSpread/2 so the pair reads as two tubes, then homing converges
     * them. Irrelevant to single-tube ships.
     */
    salvoSpread: 1.1,
    /**
     * Minimum time between launches (ms). Gates the held key so the whole
     * ammo pool can't dump in a single frame; tuned slow to read as a
     * deliberate, weighty shot vs. the laser's rapid fire.
     */
    fireCooldownMs: 600,
    /**
     * Homing turn limit (radians / sec). Well below every ship's rotationSpeed
     * (Spitfire 4.5, Wraith 5.4) so a hard juke at close range forces the
     * missile to overshoot — its turn radius (speed/turnRate ≈ 18 units) can't
     * follow the break, and it has to loop back around for another pass. This
     * is the main "out-maneuver it" lever; lower = easier to shake.
     */
    turnRate: 2.5,
    /**
     * Point-defense window: X/Z radius within which a laser bolt's path
     * destroys a missile in flight (one bolt kills it — missiles have no HP).
     * The missile mesh is tiny (radius ~0.06), so this is a deliberate aim-
     * assist bubble — generous enough that shooting one down is satisfying,
     * small enough that it still takes a led shot, not a spray. Any faction's
     * lasers can intercept the OPPOSING faction's missiles (so the AI can swat
     * yours too, incidentally — it doesn't aim at them on purpose).
     */
    interceptRadius: 0.9,
    /**
     * Intercept-radius multiplier for bolts fired by a `heavy`-flagged ship
     * (shipTypes[*].heavy — the gunships). Point defense is the heavy's answer
     * to missiles: a Breaker/Reaver can't dodge (maxSpeed 16-17 can't generate
     * the lateral separation the juke escape needs), so instead its flak swats
     * inbound rounds reliably — get the nose roughly on the missile and one of
     * the four muzzle streams will pass within the widened bubble. Fighters
     * keep the precision-shot base radius; the slow gunship rotation (3.2
     * rad/s) keeps the skill check at "turn to face it in time". Turret flak
     * is NOT scaled — carrier guns don't aim at missiles anyway.
     */
    heavyInterceptScale: 1.8,
    /** Damage is rolled uniformly in [minDamage, maxDamage] per hit. */
    minDamage: 30,
    maxDamage: 50,
    /**
     * Distance within which a lock can be acquired (world units). Kept AT
     * OR UNDER the missile's actual reach (speed 45 × lifetime 3.2s ≈ 144
     * of straight flight, less against a fleeing target) so the HUD "LOCK"
     * honestly means "this shot can connect" — the same discipline the AI
     * flies with (ai.missileMaxRange 110). Was 400 for a long stretch,
     * which lit the lock at ~3× the missile's endurance and invited wasted
     * rounds (2026-07-07).
     */
    lockRange: 130,
    /** Half-angle of the frontal lock cone (rad). 0.5 ≈ 28.6°. */
    lockConeAngle: 0.5,
    /**
     * Mid-flight re-acquisition — applies ONLY to missiles launched without a
     * lock (a locked missile stays on its original target). A ballistic missile
     * homes onto the nearest live enemy within `seekRange` and inside
     * `seekConeAngle` of its heading, i.e. one that crosses its path ahead.
     * Kept tighter than the launch lock so stray shots don't vacuum up the
     * whole arena.
     */
    seekRange: 60,
    /** Half-angle of the in-flight seeker cone (rad). 0.6 ≈ 34.4°. */
    seekConeAngle: 0.6,
    /** Exhaust TrailMesh tube diameter. Kept ≲ the body so it reads as a
     * thin exhaust, not a tube fatter than the missile. */
    trailDiameter: 0.1,
    /** Exhaust TrailMesh segment count — longer = lengthier streak. */
    trailLength: 28,
  },

  /**
   * Incoming-missile warning — the player's RWR. Active while ANY live enemy
   * missile is homing on the player's ship. The counterplay (out-turn it, drag
   * it into a rock, break the track in a nebula) already exists; this makes it
   * LEGIBLE. Three synced channels, all driven by MissileWarning:
   *   - a repeating warning beep whose tempo ramps as the nearest tracking
   *     missile closes (RWR-style: proximity through rhythm),
   *   - a red viewport-border pulse re-triggered ON each beep (a sustained
   *     rhythm for as long as a missile tracks — deliberately NOT a one-shot
   *     flash, which would be ambiguous with the damage flash), and
   *   - radar blips for the inbound rounds (size in radar.missileBlip).
   */
  missileWarning: {
    /**
     * Beep period (sec) while the nearest tracking missile is at or beyond
     * rampStartDistance — the "launch detected, you have time" tempo.
     */
    beepIntervalFarSec: 0.55,
    /**
     * Beep period (sec) once that missile is at or inside rampEndDistance —
     * the "break NOW" tempo. The interval lerps between the two across the
     * ramp band.
     */
    beepIntervalCloseSec: 0.11,
    /**
     * Distance (world units) at which the tempo ramp starts. Sized to the AI
     * launch envelope (ai.missileMaxRange 110) plus a margin, so even a
     * max-range launch opens with some urgency information in the rhythm.
     */
    rampStartDistance: 130,
    /** Distance (world units) of max urgency — the tempo pegs at the close interval. */
    rampEndDistance: 12,
    /** Peak opacity (0..1) of the red viewport-border pulse on each beep. */
    pulsePeakAlpha: 0.55,
    /**
     * Exponential decay rate (1/sec) of the border pulse between beeps. At
     * the far tempo a pulse fully fades before the next beep (discrete
     * blips); at the close tempo successive pulses overlap into a near-steady
     * red glow — the visual urgency ramps with the audio for free.
     */
    pulseDecayRate: 7,
  },

  /**
   * Placed battlefield hazards (docs/ARENA-MAPS.md slice 5). Empty by default
   * — the headless smoke baseline runs hazard-free. Maps inject these at
   * startup via applyMap. See HazardSpec above for the kinds.
   */
  hazards: [] as ReadonlyArray<HazardSpec>,

  /**
   * ION STORMS — the damaging sibling of the stealth nebulas
   * (scenery.combatNebulas). A ship inside a storm zone takes a discrete
   * damage ZAP every zapIntervalSec (deliberately discrete rather than a
   * smooth drain, so each hit can crack a lightning bolt and read on the HP
   * bar). Storm zones ALSO conceal exactly like combat nebulas — Game and
   * BattleSim append them to the sensor concealment list — so a desperate
   * pilot can hide in the storm, paying HP for the broken track. AI pilots
   * steer around them (StormSystem.obstacles feeds the shared avoidance
   * list), which is what lets maps use storm banks as soft walls that carve
   * navigation lanes.
   *
   * Zones default EMPTY — maps place storms via applyMap (Maps.ts), the same
   * contract as `hazards`, so the headless smoke baseline runs storm-free.
   * Storm VISUALS (cloud tint, flicker, lightning bolts) live in `stormFx`.
   */
  storms: {
    /**
     * Storm footprints: position as fractions of the arena half-extents +
     * the damage/concealment radius in world units (the same shape as
     * scenery.combatNebulas.zones). Maps overwrite this via applyMap.
     */
    zones: [] as ReadonlyArray<{ xFrac: number; zFrac: number; radius: number }>,
    /** HP lost per zap. */
    zapDamage: 6,
    /**
     * Seconds between zaps for one ship loitering inside a storm. The first
     * zap lands the moment a ship enters (instant feedback that the cloud
     * bites); the interval paces every zap after that.
     */
    zapIntervalSec: 0.8,
    /**
     * Extra keep-out radius (world units) the AI steers by beyond the damage
     * edge, so pilots don't skim the boundary and eat fringe zaps.
     */
    avoidanceMargin: 12,
  },

  /**
   * CAPTURE STATIONS — neutral strategic points a faction converts by DOCKING
   * at them (the strategic layer's M2; docs/strategic-layer-plan.md). A ship
   * inside `captureRadius` flying below `dockMaxSpeed` (the carrier
   * service-bubble loiter gate, reused deliberately: capturing means slowing
   * down and committing) drives the station's capture meter; an owned station
   * trickles `energyPerSec` into its faction's shared Energy pool (see
   * `energy` below). Both factions present → contested, progress frozen.
   * Flipping an ENEMY station is two-stage (drain to neutral, then capture),
   * so it takes ~2× a neutral grab. Ownership is GLOBAL knowledge (strategic
   * beacons — no sensor filtering) and persists until actively flipped.
   *
   * `placements` default EMPTY — maps place stations via applyMap (Maps.ts),
   * the same contract as `storms.zones`, so the headless smoke baseline runs
   * station-free. Sim: sim/CaptureStation.ts + sim/StrategicSystem.ts; view:
   * client StationView (procedural until `model` ships as a GLB).
   */
  stations: {
    /** Station positions as fractions of the arena half-extents. Maps
     *  overwrite this via applyMap; empty = the whole system is inert. */
    placements: [] as ReadonlyArray<{ xFrac: number; zFrac: number }>,
    /** Capture/dock radius (world units) around the station's center. */
    captureRadius: 60,
    /** Seconds one docked ship takes to fill the capture meter (neutral →
     *  owned; draining an enemy station costs the same again). */
    captureTimeSec: 12,
    /** A capturing ship must fly slower than this (the docking gate — same
     *  idea as service.loiterMaxSpeed; fly-throughs never capture). */
    dockMaxSpeed: 14,
    /** Extra docked allies multiply capture speed, capped here (2 = a full
     *  wing caps out at twice one ship's rate). */
    maxAssistFactor: 2,
    /** Energy per second one owned station feeds its faction's pool. */
    energyPerSec: 1.2,
    /**
     * STATION-POWERED CARRIER SHIELDS: each station a faction holds feeds its
     * carrier's shield. Hull damage is multiplied by a GRADUATED factor
     * (written per tick by StrategicSystem onto Mothership.stationShieldFactor):
     *
     *   factor = 1 - (1 - minFactor) × (ownedStations / totalStations)
     *
     * 0 stations held (or a station-free map) = 1 → full hull damage; every
     * station held = minFactor. On a 3-station map: 1.0 / 0.73 / 0.47 / 0.2.
     * `minFactor` is NONZERO on purpose: a battle must still end even against
     * a faction that holds every station (the headless smoke baseline's
     * anti-stall guarantee) — shields blunt the hull, they don't seal it.
     */
    shield: {
      /** Hull damage fraction when a faction holds EVERY station on the map. */
      minFactor: 0.2,
    },
    /**
     * Station GLB (art/station.blend → the wheel-and-spire orbital;
     * two-tier procedural-fallback pattern every model in the game uses).
     * Null/missing file = the procedural ring-and-pylon StationView build.
     * Native model: wheel Ø~13 units, spire top at +10.05, lower module to
     * -3.4 (Z-up in Blender → Y-up in Babylon via the +Y-up GLB export).
     */
    model: {
      file: "station.glb" as string | null,
      rotX: 0,
      rotY: 0,
      rotZ: 0,
      scale: 4,
      /**
       * World-space Y the GLB body sits at — SUNK below the fighter plane so
       * ships never fly through the structure (spire tip = 10.05 × scale
       * above the model origin; -44 leaves the tip ~4 units under the
       * plane). The flat dock-radius ring stays on the plane at y=0.
       */
      yOffset: -44,
      /**
       * Slow habitat-wheel spin (rad/sec) around the vertical axis — view
       * only, driven from absolute time so it's frame-rate independent.
       * 0.06 ≈ one revolution every ~105 s.
       */
      spinRadPerSec: 0.06,
    },
  },

  /**
   * FACTION ENERGY + AUTO UPGRADE THRESHOLDS — the shared resource captured
   * stations generate (see `stations`). Energy only ever ACCUMULATES (nothing
   * is spent in v1); each threshold crossed unlocks its effect for the whole
   * faction automatically, in order — the emergent "match phases" beat.
   * Effects (applied by sim/StrategicSystem.ts, both factions symmetric):
   *  - "fasterRespawn": faction respawn delay × fasterRespawnScale
   *    (composes multiplicatively with the hangar-destroyed penalty via
   *    Ship.respawnDelayScale).
   *  - "sensorBoost": faction radar ranges × sensorRangeScale
   *    (SensorSystem.rangeScale — ship + carrier radar; eyeballs unchanged).
   *  - "turretOverdrive": one-shot on unlock — revives/refills this faction's
   *    carrier turrets to repairHpFrac of max; PLUS, persistently from then
   *    on, any turret at FULL hp fires overdriveCooldownScale× faster for
   *    overdriveDamageScale× damage. Chipping a turret below full knocks it
   *    out of overdrive until repaired — the counterplay stays "shoot the
   *    guns", so the buff never hard-walls a carrier push.
   *    (The hangar is NOT repaired by anything: once destroyed it stays down.)
   */
  energy: {
    /** Cumulative-energy thresholds, unlocked strictly in order. */
    thresholds: [
      { cost: 100, effect: "fasterRespawn" },
      { cost: 250, effect: "sensorBoost" },
      { cost: 500, effect: "turretOverdrive" },
    ] as ReadonlyArray<{
      cost: number;
      effect: "fasterRespawn" | "sensorBoost" | "turretOverdrive";
    }>,
    /** Respawn-delay multiplier once "fasterRespawn" unlocks (<1 = faster). */
    fasterRespawnScale: 0.6,
    /** Radar-range multiplier once "sensorBoost" unlocks (>1 = farther). */
    sensorRangeScale: 1.35,
    /** Fraction of max HP turrets are restored to on "turretOverdrive". */
    repairHpFrac: 1.0,
    /** Overdriven turret fire-cooldown multiplier (<1 = faster; full-hp only). */
    overdriveCooldownScale: 0.8,
    /** Overdriven turret per-bolt damage multiplier (>1; full-hp only). */
    overdriveDamageScale: 1.3,
  },

  /**
   * Derelict-wreck VIEW config (slice 5b). The wreck GLBs — battle-damaged,
   * burned-out versions of the carriers — keyed by `source` faction. A hulk's
   * HulkView loads `model.file[source]` under its spinning root; a null entry
   * (or a missing/failed file) keeps the procedural dark-block placeholder.
   * Orientation/scale follow the same convention as `mothership.model` (the
   * wrecks come from the same Blender pipeline) — tune in the Inspector (the
   * `hulk_*_root` node) if a re-export lands differently. Meshes whose name
   * contains an `emberTag` get added to the GlowLayer so the glowing
   * breaches/embers bloom; everything else renders unlit-dead.
   */
  hulk: {
    model: {
      file: {
        humans: "aegis_wreck.glb",
        machines: "choirship_wreck.glb",
      } as Record<Faction, string | null>,
      rotX: 0,
      rotY: Math.PI,
      rotZ: 0,
      scale: 10.6,
    },
    emberTags: ["ember", "breach", "glow", "fire", "molten", "core"] as string[],
    /**
     * Wreck collision boxes, PER SOURCE carrier. These boxes fit the restored
     * original Bastion/Choirship designs, matching the existing wreck assets.
     * Empty/missing falls back to `mothership.colliders`.
     */
    colliders: {
      // Bastion: 18 structural boxes read from bastion_carrier.blend
      // (hulk_colliders.py). Cosmetic detail (windows, lights, masts, turret
      // barrels, engine disks) is intentionally excluded; launch bays are pod
      // recesses already covered by the pod boxes.
      humans: [
        { cx: 0, cy: 0, cz: 12.7, hx: 17, hy: 11.7, hz: 127.2 },     // hull (central body)
        { cx: 0, cy: -12.2, cz: 7.4, hx: 12.7, hy: 4.8, hz: 95.4 },  // keel
        { cx: 0, cy: 13.2, cz: 2.1, hx: 5.3, hy: 2.6, hz: 106 },     // dorsal spine
        { cx: 0, cy: 19.1, cz: 5.8, hx: 11.7, hy: 5.3, hz: 67.3 },   // deck (low)
        { cx: 0, cy: 27, cz: 2.1, hx: 7.4, hy: 4.2, hz: 37.1 },      // deck (upper)
        { cx: -38.2, cy: 0, cz: 12.7, hx: 12.7, hy: 7.4, hz: 106 },  // port pod
        { cx: 38.2, cy: 0, cz: 12.7, hx: 12.7, hy: 7.4, hz: 106 },   // stbd pod
        { cx: -38.2, cy: -9.5, cz: 7.4, hx: 8.5, hy: 2.6, hz: 74.2 },// port pod keel
        { cx: 38.2, cy: -9.5, cz: 7.4, hx: 8.5, hy: 2.6, hz: 74.2 }, // stbd pod keel
        { cx: -38.2, cy: 9.5, cz: -9.5, hx: 7.4, hy: 2.6, hz: 75.3 },// port pod ridge
        { cx: 38.2, cy: 9.5, cz: -9.5, hx: 7.4, hy: 2.6, hz: 75.3 }, // stbd pod ridge
        { cx: -22.3, cy: 0, cz: 12.7, hx: 10.6, hy: 3.7, hz: 80.6 }, // port neck (wing)
        { cx: 22.3, cy: 0, cz: 12.7, hx: 10.6, hy: 3.7, hz: 80.6 },  // stbd neck (wing)
        { cx: 0, cy: 0, cz: -118.7, hx: 15.9, hy: 13.8, hz: 13.8 },  // stern block
        { cx: 0, cy: 0, cz: -124, hx: 14.8, hy: 11.7, hz: 6.9 },     // engine mount
        { cx: 0, cy: 20.7, cz: 91.2, hx: 12.7, hy: 7.4, hz: 15.9 },  // bridge base
        { cx: 0, cy: 30.2, cz: 93.3, hx: 9, hy: 5.8, hz: 11.7 },     // bridge mid
        { cx: 0, cy: 37.6, cz: 91.2, hx: 5.3, hy: 2.1, hz: 7.9 },    // bridge cap
      ],
      // Choirship: 31 structural boxes read from choirship.blend (hulk_colliders
      // .py). Cosmetic detail (spine/cheek cells, lamps, run lights, viewports,
      // engine disks, thin trim) excluded; the side launch-bay housings are each
      // merged from their floor/roof/walls/back into one solid box.
      machines: [
        { cx: 0, cy: 0, cz: -5.3, hx: 25.4, hy: 11.1, hz: 68.9 },      // hull (central body)
        { cx: 0, cy: -12.7, cz: -10.6, hx: 14.8, hy: 4.2, hz: 58.3 },  // keel
        { cx: 0, cy: 11.1, cz: -10.6, hx: 10.6, hy: 1.9, hz: 55.6 },   // dorsal spine frame
        { cx: 0, cy: 0, cz: -90.1, hx: 40.3, hy: 10.1, hz: 31.8 },     // stern main block
        { cx: 0, cy: 10.6, cz: -95.4, hx: 23.3, hy: 2.4, hz: 26.5 },   // stern deck
        { cx: 0, cy: 0, cz: -129.3, hx: 40.3, hy: 9, hz: 9.5 },        // stern cap
        { cx: -32.3, cy: 0, cz: -128.3, hx: 15.4, hy: 7.9, hz: 14.3 }, // stern corner port
        { cx: 32.3, cy: 0, cz: -128.3, hx: 15.4, hy: 7.9, hz: 14.3 },  // stern corner stbd
        { cx: 0, cy: 0, cz: -139.9, hx: 24.4, hy: 6.9, hz: 4.8 },      // stern engine block
        { cx: 0, cy: 15.4, cz: -98.6, hx: 10.6, hy: 3.7, hz: 13.8 },   // aft module base
        { cx: 0, cy: 20.7, cz: -95.4, hx: 5.3, hy: 2.9, hz: 8.5 },     // aft module head
        { cx: -41.3, cy: 0, cz: -37.1, hx: 11.7, hy: 7.9, hz: 37.1 },  // port sponson
        { cx: 41.3, cy: 0, cz: -37.1, hx: 11.7, hy: 7.9, hz: 37.1 },   // stbd sponson
        { cx: -42.4, cy: 9, cz: -47.7, hx: 9, hy: 2.4, hz: 17 },       // port sponson step
        { cx: 42.4, cy: 9, cz: -47.7, hx: 9, hy: 2.4, hz: 17 },        // stbd sponson step
        { cx: -43.4, cy: 9.5, cz: -19.1, hx: 7.9, hy: 2.1, hz: 10.6 }, // port sponson step2
        { cx: 43.4, cy: 9.5, cz: -19.1, hx: 7.9, hy: 2.1, hz: 10.6 },  // stbd sponson step2
        { cx: -24.9, cy: 6.4, cz: -26.5, hx: 6.9, hy: 6.9, hz: 39.8 }, // port nacelle
        { cx: 24.9, cy: 6.4, cz: -26.5, hx: 6.9, hy: 6.9, hz: 39.8 },  // stbd nacelle
        { cx: -24.9, cy: 6.4, cz: 20.7, hx: 6.9, hy: 6.9, hz: 7.4 },   // port nacelle nose
        { cx: 24.9, cy: 6.4, cz: 20.7, hx: 6.9, hy: 6.9, hz: 7.4 },    // stbd nacelle nose
        { cx: 0, cy: 0, cz: 59.4, hx: 24.4, hy: 11.7, hz: 17 },        // bridge base
        { cx: -20.7, cy: 9.5, cz: 57.2, hx: 6.9, hy: 4.8, hz: 13.8 },  // port cheek
        { cx: 20.7, cy: 9.5, cz: 57.2, hx: 6.9, hy: 4.8, hz: 13.8 },   // stbd cheek
        { cx: 0, cy: 14.3, cz: 60.4, hx: 8.5, hy: 4.2, hz: 11.7 },     // head base
        { cx: 0, cy: 20.7, cz: 63.6, hx: 5.8, hy: 2.9, hz: 7.4 },      // head cap
        { cx: 0, cy: 0, cz: 94.3, hx: 18, hy: 10.1, hz: 22.3 },        // prow body
        { cx: 0, cy: 10.1, cz: 94.3, hx: 10.6, hy: 2.7, hz: 20.1 },    // prow plate
        { cx: 0, cy: 0, cz: 129.8, hx: 11.7, hy: 7.9, hz: 16.4 },      // prow tip
        { cx: -41.3, cy: 0, cz: 24.9, hx: 11.7, hy: 8.4, hz: 26 },     // port launch bay (housing)
        { cx: 41.3, cy: 0, cz: 24.9, hx: 11.7, hy: 8.4, hz: 26 },      // stbd launch bay (housing)
      ],
    } as Record<
      Faction,
      ReadonlyArray<{ cx: number; cy: number; cz: number; hx: number; hy: number; hz: number }>
    >,
    /**
     * Hull vertical HALF-height, in the same (carrier-world) units as
     * `mothership.hullRects` (scaled by the hulk's own `scale`). The wreck's
     * collision boxes (sim/HulkSection) use it as their Y half-extent, so a
     * wreck rolling edge-on thins its cover/keep-out to a ~`hullHalfHeight`-wide
     * slab instead of staying a full-beam wall. ≈ the carriers' modelled height
     * (Bastion ~6.5 Blender units × the 10.6 model scale ≈ 69 → half ≈ 35).
     */
    hullHalfHeight: 35,
    /**
     * Hull damage a ship takes when it scrapes the wreck (gated by
     * bumpCooldownSec, the asteroid ram pattern). Deliberately gentler than
     * asteroids.collisionDamage: the wreck is THE cover piece on its maps, so
     * hugging it must stay viable — a graze stings, repeated contact (or
     * loitering where the rolling hull closes on you) grinds you down.
     */
    collisionDamage: 10,
    /** Minimum seconds between scrape-damage applications to one ship. */
    bumpCooldownSec: 0.5,
    /**
     * DEBUG: draw the wreck's collision boxes (sim/HulkSection) as bright-green
     * wireframes so you can see the colliders and how they roll with the hull.
     * Off for normal play. Toggle live in the console with
     * `window.__showHulkColliders(true|false)` (set up in Game).
     */
    debugColliders: false,
  },

  /**
   * Terrain walls (the `wall` hazard kind — canyon flanks, trench sides, maze
   * ribs). Sim knobs first, then the procedural ridge VIEW recipe (WallView:
   * the asteroid look extruded — faceted, flat-shaded, matte, per-face tint).
   * Stock config places none; maps inject WallHazards via applyMap → hazards.
   */
  walls: {
    /** Default total thickness (capsule diameter) when a WallHazard omits it. */
    width: 30,
    /** Default ridge height above the flight plane when a hazard omits it. */
    height: 34,
    /**
     * Collision chunk length along each polyline edge. Shorter chunks = the
     * AI's avoidance circles hug the wall tighter (a chunk's steering circle
     * radius is chunkLength/2 + width/2 — it must circumscribe the capsule),
     * at the cost of more obstacles in the weapon/steering loops. At 12 with
     * width 30 a chunk's circle overreaches the wall face by only 6 — needed
     * since the Canyon's trench narrowed to ~110 edge-to-edge (2026-08-05);
     * the old 24 (overreach 12) was proven in ~200-wide lanes but eats a
     * quarter of the narrow lane from each side. The first knob to turn DOWN
     * if AI pilots balk at narrow bends.
     */
    chunkLength: 12,
    /**
     * Hull damage for scraping a wall (gated by bumpCooldownSec — the
     * asteroid/hulk ram pattern). Matches hulk.collisionDamage: walls line
     * every lane on their maps, so brushing one must sting, not shred.
     */
    collisionDamage: 10,
    /** Minimum seconds between scrape-damage applications to one ship. */
    bumpCooldownSec: 0.5,

    /** ── View (WallView's procedural canyon ridge) ─────────────────────── */
    /** How far the rock face extends BELOW the flight plane, so ships read as
     *  flying inside the canyon rather than skimming over a fence. */
    belowDepth: 24,
    /** Ring spacing along the path (mesh resolution; smaller = more facets). */
    ringSpacing: 14,
    /** Crest height jitter as a fraction of height (smooth noise per ring).
     *  Kept restrained on cut banks so the rim belongs to one landform. */
    crestJitter: 0.14,
    /** Lateral face jitter in world units (one shared low-frequency field for
     *  the rock face + mesa cap, so their seam cannot drift apart). */
    faceJitter: 3,
    /** Per-face diffuse darkening jitter (the asteroid faceTintJitter read). */
    faceTintJitter: 0.22,
    /**
     * The owner-authored rock TEXTURE for the ridge faces (art is
     * user-owned — drop a seamless tileable image at
     * client/public/textures/<file>). Same contract as planet.texture:
     * applied to DIFFUSE under the scene lights (never emissive, gotcha #9),
     * smooth-shaded; a missing/broken file falls back to the plain `diffuse`
     * rock color; `file: ""` opts into the texture-less faceted look.
     * UVs are world-scaled: u runs along the wall's path, v across the
     * profile (foot → crest → foot), both at `tileSize` units per repeat.
     */
    texture: {
      /** Image filename under client/public/textures/. */
      file: "canyon-wall.jpg",
      /** World units per texture repeat. Match planet.texture.tileSize so one
       *  pebble/stratum scale governs the whole landform; a finer wall tile
       *  makes the cliff read as a separately modeled prop. Must be seamless. */
      tileSize: 260,
      /** Diffuse tint multiplied into the image — the brightness dial. The
       *  wall tile is palette-matched to the ground tile at the SOURCE (it
       *  was generated with the ground image as the style reference), so the
       *  tint stays near-neutral; if the two ever drift again, lean this
       *  BLUE (b ≥ r) to counteract an over-orange rock image — a multiply
       *  can rebalance hue but can't truly desaturate. */
      tint: { r: 0.88, g: 0.86, b: 0.84 },
    },
    /**
     * FREE-STANDING fallback silhouette for a WallHazard without `mesa`.
     * Planet trench walls bypass these tiers and use WallView's asymmetric
     * cut bank (rock face on the trench side + terrain-matched mesa cap).
     * The fallback remains useful for asteroid-like ridges on future maps.
     *  - `topFrac`: slab top as a fraction of the wall's height above the
     *    flight plane (the base slab's foot always seals at -belowDepth;
     *    each upper slab's foot tucks `tierOverlap` units into the slab
     *    below, hiding the join).
     *  - `width`: slab half-width as a multiple of the wall's collision
     *    half-width. The slab spanning the flight plane (y=0) must stay
     *    ≥ ~1.1 or ships visibly stop short of the rock (capsule is 1.0).
     * Live-tunable for non-mesa walls via `__tuneWalls({ tiers: [...] })`.
     */
    tiers: [
      { topFrac: 0.24, width: 1.55, texture: "floor" },
      { topFrac: 0.65, width: 1.1, texture: "wall" },
      { topFrac: 1.0, width: 0.72, texture: "wall" },
    ] as ReadonlyArray<{ topFrac: number; width: number; texture: "floor" | "wall" }>,
    /** How far (world units) each upper slab's foot sinks into the slab
     *  below — must out-reach the lower slab's top swell or gaps open. */
    tierOverlap: 6,
    /** Matte rock diffuse (RGB 0–1) — the texture-less faceted mode's base
     *  color AND the plain fallback while the texture file is missing. */
    diffuse: { r: 0.45, g: 0.39, b: 0.35 },
    /**
     * Dim self-light floor (RGB 0–1) so the steepest faces stay readable:
     * both scene lights come from ABOVE, so a near-vertical rock face gets
     * almost no sun and would crush to black under the pulled-down tonemap
     * exposure. Keep it well below `diffuse` — it lifts the floor without
     * flattening the sun-shaded facets, and the include-only GlowLayer never
     * blooms it.
     */
    emissive: { r: 0.07, g: 0.06, b: 0.05 },
  },

  /**
   * The "planet" environment theme (scenery.environment): a procedural
   * flat-shaded landscape far below the flight plane, replacing the deep-space
   * backdrop stack on maps that opt in (MapConfig.environment = "planet" —
   * The Canyon). VIEW-ONLY: the terrain is world-space scenery (PlanetTerrain,
   * built once, frozen); nothing in the sim reads this section.
   *
   * CONTRAST BUDGET: every glowing effect (bolts, engine trails, bloom) is
   * tuned against near-black space, so the whole palette here must stay
   * dusk-dark and desaturated — think last-light desert, not noon Sahara. If
   * FX read washed-out on a planet map, DARKEN these before touching FX.
   */
  planet: {
    /** Heightfield half-extent (world units). Must comfortably out-reach the
     *  camera view at the edge of the play area (carriers sit at ~±750). */
    halfExtent: 1600,
    /** Grid cell size (world units). Smaller = more facets, more verts:
     *  vert count ≈ (2·halfExtent/cellSize)² — keep the product sane. */
    cellSize: 30,
    /** Mean OPEN-TERRAIN level (Y, world units below the y=0 flight plane) —
     *  on trench maps this is the trench/valley floor the pilots fly over. */
    baseY: -80,
    /** Height amplitude around baseY (peaks ≈ baseY + amplitude — keep peaks
     *  well below the flight plane so hills never poke into gameplay).
     *  Kept GENTLE under the texture: the image carries the surface detail,
     *  the relief just gives the parallax shading a little life. */
    amplitude: 14,
    /**
     * ── The MESA (trench-map high ground) ────────────────────────────────
     * On the mesa side of a wall (WallHazard.mesa = "left"/"right") the
     * ground does NOT fall back to baseY — it rises to this Y and stays
     * there, so the wall becomes the carved edge of a trench and the flight
     * plane (y=0) sits down INSIDE it. Keep mesaTopY a few units BELOW
     * walls.height (34) so the wall's rock crest still pokes above the mesa
     * as a natural rim lip. GAMEPLAY CAVEAT: the sim is 2D — a ship flying
     * the outboard go-around route passes visually THROUGH ground that is
     * above the flight plane. Tune this down (or below 0) if that reads
     * worse than the trench reads good.
     */
    mesaTopY: 30,
    /** Height noise amplitude ON the mesa surface (same fbm field — keep it
     *  small so the top reads as a wind-planed plateau, not rolling hills). */
    mesaAmplitude: 5,
    /**
     * Past a wall's END the mesa can't stop dead (there is no rock face to
     * hide the cliff), so the rim ramp WIDENS with distance beyond the tip:
     * ramp half-width = wall halfWidth + tipSoften × overshoot. Higher =
     * the headland sinks into the valley floor over a longer, gentler slope.
     */
    mesaTipSoften: 1.4,
    /** First-octave feature wavelength (world units) — dune/mesa size. */
    featureSize: 640,
    /**
     * The owner-authored ground TEXTURE (art is user-owned — drop a seamless
     * tileable sand/rock image at client/public/textures/<file>). Applied to
     * DIFFUSE under the scene lights, never emissive (gotcha #9: emissive
     * images + GlowLayer white out). While the file is missing or fails to
     * load, the ground falls back to a plain paletteHigh sand — never black.
     * Set `file: ""` to skip the texture entirely and use the old faceted
     * procedural look (palette bands + per-face jitter below).
     */
    texture: {
      /** Image filename under client/public/textures/. */
      file: "planet-surface.jpg",
      /** World units per texture repeat — smaller tiles = busier ground.
       *  MUST be seamless or the tiling shows at every repeat. */
      tileSize: 260,
      /** Diffuse tint multiplied into the image — the brightness/warmth dial
       *  (and the contrast-budget guard: darken THIS if FX wash out). */
      tint: { r: 0.88, g: 0.84, b: 0.78 },
    },
    /** fbm octaves (each halves the wavelength and the weight). */
    octaves: 3,
    /**
     * Near a terrain WALL the ground swells up to meet the wall's foot so the
     * ridge rises OUT of the landscape instead of hanging over it (WallView's
     * skirt ends at -walls.belowDepth = -24; tuck slightly below to seal).
     */
    wallFootY: -27,
    /** Blend distance (world units) from a wall FACE over which the ground
     *  falls from wallFootY back to the open-terrain noise height. */
    wallBlend: 130,
    /** Valley-floor color (RGB 0–1) — the LOW band, darkest. Only used by
     *  the texture-less faceted mode (`texture.file: ""`). */
    paletteLow: { r: 0.28, g: 0.22, b: 0.165 },
    /** Crest color — the HIGH band (sunstruck sand-rock). Also the plain
     *  fallback ground color while the texture file is missing. */
    paletteHigh: { r: 0.46, g: 0.375, b: 0.285 },
    /** Per-face tonal jitter (the asteroid/wall patchiness read). */
    faceTintJitter: 0.16,
    /** Dim self-light floor — same rationale as walls.emissive (steep hill
     *  flanks get no sun), scaled down for the deeper, darker layer. */
    emissive: { r: 0.05, g: 0.04, b: 0.035 },
    /** scene.clearColor on planet maps — the "beyond the terrain edge" and
     *  below-horizon tone (replaces GameConfig.scene.clearColor). */
    clearColor: { r: 0.045, g: 0.035, b: 0.028 },
    /** Hemispheric GROUND fill on planet maps (replaces lighting.hemiGround):
     *  light bouncing off sand is warm, not the cool space-black default.
     *  Applies to everything — ships' undersides pick up the bounce too,
     *  which is exactly the "flying over a lit landscape" cue. */
    hemiGround: { r: 0.14, g: 0.105, b: 0.075 },
    /**
     * Hemispheric SKY fill on planet maps (replaces lighting.hemiSky). The
     * space default is BLUE (0.6/0.7/0.95) — and near-vertical surfaces
     * (the canyon wall faces) are lit mostly by this fill, not the sun, so
     * under the space sky they render cool gray while the sun-lit ground
     * renders warm: the wall-vs-ground color mismatch. A dusty atmosphere
     * scatters warm light, so planetside the fill goes warm too — walls,
     * ground, and ship flanks all share one palette.
     */
    hemiSky: { r: 0.78, g: 0.7, b: 0.58 },
  },

  arena: {
    /**
     * The arena is UNBOUNDED — ships are no longer position-clamped (the AI
     * leash + player piloting keep the action in the corridor). halfWidth/
     * halfDepth now only size the reference grid and seed scenery + fighter
     * spawn scatter; they don't wall anything in. Kept at 600 so spawns still
     * fan out across the ~±700 carrier-to-carrier corridor.
     */
    halfWidth: 600,
    halfDepth: 600,
    /** Show the wireframe reference grid floor. Off for now. */
    showGrid: false,
  },

  /**
   * Drifting asteroid field — the arena's terrain. Rocks are DESTRUCTIBLE
   * (HP, shatter into smaller chunks) and double as line-of-sight COVER: a
   * laser/missile that reaches a rock is consumed by it (see LaserSystem /
   * MissileSystem — asteroids are checked as obstacles BEFORE the ship target
   * loop, so a bolt can't pass through a rock to the ship behind it). Ships
   * that ram a rock are hard-bumped to its surface and take damage.
   */
  asteroids: {
    /** How many rocks seed the field at match start. 0 disables the field. */
    count: 50,
    /** Visual radius range (world units). Each rock picks one in this band. */
    radiusMin: 8,
    radiusMax: 24,
    /**
     * Spawn regions (world-space circles). When non-empty, rocks seed INSIDE
     * these circles (one chosen per rock, weighted by area for even density)
     * instead of the whole arena — a row of circles reads as a belt, separate
     * circles as clusters. Empty = scatter across the full arena (the default,
     * and what the headless smoke harness runs on). Maps set this via applyMap.
     * NOTE: this is INITIAL placement only — rocks drift (driftSpeed*) and wrap
     * at the arena edge, so a belt smears out over time unless drift is low.
     */
    regions: [] as ReadonlyArray<{ x: number; z: number; radius: number }>,
    /**
     * Collision radius as a fraction of the visual radius. < 1 so clipping a
     * rock's jagged silhouette reads as a near-miss rather than a phantom hit.
     */
    collisionScale: 0.82,
    /** Y level — on the gameplay plane so rocks are real cover, not underfoot. */
    yLevel: 0,
    /** Drift speed range (units/sec). Slow — rocks creep across the arena. */
    driftSpeedMin: 1.5,
    driftSpeedMax: 5,
    /** Per-axis tumble rate range (rad/sec). */
    spinRateMin: 0.05,
    spinRateMax: 0.3,
    /** HP per unit of visual radius — bigger rocks soak more fire. */
    hpPerRadius: 15,
    /** Damage a ship takes when it rams a rock (gated by bumpCooldownSec). */
    collisionDamage: 22,
    /** Minimum seconds between ram-damage applications to one ship. */
    bumpCooldownSec: 0.5,
    /** Rocks at/below this visual radius vanish on death instead of splitting. */
    minSplitRadius: 7,
    /**
     * Chunk count scales with the parent's visual radius (chunksPerRadius ×
     * radius), then clamps to [splitCountMin, splitCountMax]. So a small rock
     * cracks into a couple of pieces while a big boulder bursts into a whole
     * spray of rubble — the count is no longer a flat constant.
     */
    chunksPerRadius: 0.24,
    splitCountMin: 2,
    splitCountMax: 8,
    /**
     * Each chunk's visual radius is the parent's × a fraction rolled in
     * [splitRadiusMin, splitRadiusMax]. The band is wide on purpose: a single
     * shatter throws a few sizeable chunks alongside small fragments. Chunks
     * that land at/below minSplitRadius are terminal (they vanish, not re-split)
     * — that's the "fragment" tier; the bigger ones can be shot apart again.
     */
    splitRadiusMin: 0.18,
    splitRadiusMax: 0.62,
    /**
     * Bias exponent applied to the size roll (rand^bias). > 1 skews the mix
     * toward the small end — mostly little fragments with the occasional big
     * chunk, the way real rubble breaks. 1 = uniform across the size band.
     */
    splitSizeBias: 2.0,
    /** Outward speed kick (units/sec) added to each chunk on shatter. */
    splitSpeed: 18,
    /**
     * Random extra outward speed (units/sec) layered on top of splitSpeed per
     * chunk, so the debris fans out at varied velocities instead of a uniform
     * ring. Each chunk gets splitSpeed + rand(0, splitSpeedVariance).
     */
    splitSpeedVariance: 14,
    /**
     * Per-axis tumble rate range (rad/sec) for SHATTER CHUNKS — far faster than
     * the ambient field spin, so fresh debris rolls and tumbles violently from
     * the blast instead of drifting serenely like the rest of the field.
     */
    chunkSpinRateMin: 1.5,
    chunkSpinRateMax: 4.5,
    /** Keep-clear radius around each mothership where rocks won't spawn. */
    mothershipClearance: 180,
    /**
     * Icosphere subdivisions. Higher = more, smaller facets = a rounder, less
     * pointy silhouette (at more verts). 3 gives a chunky-but-rounded rock; 2 is
     * sharply faceted, 4 approaches smooth.
     */
    meshDetail: 10,
    /**
     * Radial displacement as a fraction of radius (silhouette lumpiness). The
     * displacement is smooth/coherent across the surface (see Asteroid.buildMesh),
     * so this controls how bumpy the potato is — keep it modest (~0.2-0.3) or
     * the lobes grow into sharp points. Higher = craggier, lower = rounder.
     */
    lumpiness: .28,
    /**
     * Each rock squashes two of its three axes by a random factor in
     * [squashMin, 1] — this is what kills the "ball" silhouette. One axis
     * always stays at 1 so `visualRadius` remains the true max extent (keeps
     * the collision-circle derivation honest). 1 disables squash entirely.
     */
    squashMin: 0.85,
    /** How many crater dents each rock gets (random in [min, max]). */
    craterCountMin: 25,
    craterCountMax: 75,
    /** Crater footprint, as an angular radius on the rock's surface (radians). */
    craterRadiusMin: 0.15,
    craterRadiusMax: 0.95,
    /** Crater depth as a fraction of the rock's radius (each crater varies ±40%). */
    craterDepth: 0.10,
    /**
     * Per-face brightness jitter for the flat-shaded facets: each face is
     * darkened by a random amount in [0, faceTintJitter]. Breaks the uniform
     * "grey plastic" look into mineral patchiness. 0 disables.
     */
    faceTintJitter: 0.3,
    /** Camera trauma when a rock shatters (distance-scaled like other remote FX). */
    shatterTrauma: 0.4,
  },

  mothership: {
    /** Z-axis span of the central spine (world units). */
    hullLength: 280,
    /** World Z of the player mothership center (south of the arena). */
    playerZ: -700,
    /** World Z of the enemy mothership center (north of the arena). */
    enemyZ: 700,
    /**
     * Y offset for the mothership root. Negative = below the gameplay plane,
     * so the hull's top face (at localY+3) sits flush with y=0 and the player
     * ship appears to fly off the deck.
     */
    yLevel: -3,

    /**
     * Catapult launch bays (tubes), in mothership-LOCAL coordinates:
     *   +x = starboard pod, -x = port pod (the pods sit at ±65);
     *   z runs along the keel (bow = +z). More-negative z starts the fighter
     *   deeper/aft in the tube, so it gets a longer catapult run.
     * A fighter is placed here (Y forced to the gameplay plane) and flung along
     * the carrier's forward axis. Two bays let a wing launch in PARALLEL — the
     * launch queue alternates bays, so the deck clears about twice as fast as a
     * single tube would. Both factions' carriers use these (the offsets are
     * rotated by each carrier's facing). Tweak to move where ships launch from;
     * add or remove entries to change the bay count.
     */
    launchBays: [
      { x: 65, z: -80 },  // starboard pod
      { x: -65, z: -80 }, // port pod
    ] as ReadonlyArray<{ x: number; z: number }>,

    /**
     * MEASURED launch geometry per carrier GLB — each model's `launch.*`
     * empties (carrier-local x/z, sorted by x) and bow-clearing exit distance,
     * captured by `node scripts/measure-carrier-footprint.mjs`. RE-RUN + RE-FIT
     * after re-exporting a carrier model.
     *
     * Why it exists: the sim seeds itself with these at construction so a
     * HEADLESS run (the Colyseus server, tests) stages launches in the same
     * tubes the loaded model shows. Without it the server fell back to the
     * procedural `launchBays` above and online ships parked/launched beside
     * the visible bays. The browser still refines these live off the loaded
     * GLB (MothershipView → setModelLaunchData); measured-vs-live should agree
     * to rounding.
     */
    measuredLaunch: {
      humans: {
        bays: [
          { x: -38.2, z: 86.9 },
          { x: 38.2, z: 86.9 },
        ],
        exitDistance: 164.9,
      },
      machines: {
        bays: [
          { x: -41.3, z: 23.3 },
          { x: 41.3, z: 23.3 },
        ],
        exitDistance: 171.3,
      },
    } as Record<
      "humans" | "machines",
      { bays: ReadonlyArray<{ x: number; z: number }>; exitDistance: number }
    >,

    /**
     * Detailed carrier MODELS (Blender → GLB) that replace the procedural box
     * build at runtime. Loaded once per carrier in Game.start(); on success the
     * procedural meshes are disposed and the GLB takes over. `file` is
     * PER-FACTION — the humans fly the Bastion Carrier, the Novari the
     * Choirship — set an entry to null to keep that side's procedural carrier.
     *
     * Orientation/scale correction (same convention as `shipModels`). The model
     * is authored bow-along Blender +Y; EMPIRICALLY (verified in-game, not by
     * armchair axis math — Babylon's RHS→LHS handling is subtle) it lands bow-aft
     * with the bay mouths pointing AWAY from the launch axis, so rotY=π spins the
     * whole assembly 180° to face the bays/bridge down the launch direction. The
     * correction rotates the launch empties with the geometry, so ships keep
     * spawning in the bays and now exit through the mouths. `scale` brings the
     * ~26-unit Blender model up to ~`hullLength` so the existing hitRadius and
     * launch exit distance still fit. Tune in the Inspector (expand the carrier's
     * `ms_model_*` node) if a re-export changes the orientation.
     *
     * LAUNCH BAYS come from empties named `launch.*` authored into the GLB and
     * read in the carrier's local frame, so they track the art automatically;
     * the `launchBays` offsets above are only the procedural-fallback positions.
     */
    model: {
      file: {
        humans: "bastion_carrier.glb",
        machines: "choirship.glb",
      } as Record<import("./Faction").Faction, string | null>,
      rotX: 0,
      rotY: Math.PI, // bays/bridge must face the launch axis (see note above)
      rotZ: 0,
      scale: 10.6,
    },

    // --- Combat: the mothership is the win/lose objective. ---
    /**
     * Hit points. Destroying the enemy mothership wins the match; losing yours
     * ends it. Sized so a sustained strafing run (lasers ~160 dmg/sec + the
     * occasional missile) takes several seconds, not instant.
     */
    maxHp: 1500,
    /**
     * Legacy single-circle radius. Kept only for DamageTarget interface
     * compliance on Mothership itself — weapons and the ship keep-out use
     * the hull-section rectangles below instead, which cover the full hull
     * instead of just the midship.
     */
    hitRadius: 90,
    /**
     * Solid hull footprint, PER FACTION: a stack of rectangles along the keel
     * in carrier-LOCAL coordinates (z along the keel, bow = +z; symmetric in
     * x, halfWidth each side). Each becomes a MothershipSection — a
     * world-space axis-aligned box (the carriers sit at rotY 0/π) that is a
     * DamageTarget proxy forwarding to the carrier's single HP pool and the
     * keep-out box ships are bumped out of. The AI's avoidance pass steers
     * around COARSE CIRCLES derived from these boxes (Mothership.
     * avoidanceCircles) — steering tolerates over-cover, damage doesn't.
     *
     * FITTED TO THE GLBs as the game builds them (model correction rotY=π,
     * scale 10.6), measured with scripts/measure-carrier-footprint.mjs —
     * near-exact: worst slack/phantom ≈ 1 unit (the measured silhouette is
     * itself a stack of rectangles).
     *
     * INVARIANT: the forward-most rect's z1 must stay short of the launch
     * exit (model bow extent + 25: Bastion ≈ 165, Choirship ≈ 171) so a
     * fighter completing its catapult run is already outside the keep-out.
     * Re-measure with the script if a carrier GLB is re-exported.
     * NOTE: sized to the GLBs, not the procedural fallback carrier (whose
     * pods run wider, to x≈±84) — under the fallback the pod flanks are
     * partly intangible, which is acceptable for a missing-model fallback.
     */
    hullRects: {
      humans: [
        { z0: -134, z1: -100, halfWidth: 17 }, // stern spine
        { z0: -100, z1: 120, halfWidth: 51 },  // main body (pods)
        { z0: 120, z1: 130, halfWidth: 44 },   // bow taper
        { z0: 130, z1: 140, halfWidth: 17 },   // bow tip
      ],
      machines: [
        { z0: -148, z1: -110, halfWidth: 48 }, // stern block
        { z0: -110, z1: -80, halfWidth: 40 },  // waist
        { z0: -80, z1: 60, halfWidth: 53 },    // main body
        { z0: 60, z1: 80, halfWidth: 28 },     // bow taper
        { z0: 80, z1: 120, halfWidth: 18 },    // bow spike
        { z0: 120, z1: 147, halfWidth: 12 },   // spike tip
      ],
    } as Record<
      import("./Faction").Faction,
      ReadonlyArray<{ z0: number; z1: number; halfWidth: number }>
    >,

    /**
     * PER-FACTION oriented hull collision boxes — the carrier-world OBB fit that
     * SUPERSEDES the centred `hullRects` rectangles above (kept as the fallback).
     * Each box is `{ cx, cy, cz, hx, hy, hz }` (centre + half-extents in hull-
     * local X beam / Y up / Z keel). Off-centre boxes (cx≠0) hug a hull the
     * symmetric rects can't — e.g. one box per pod / neck / deck level instead
     * of a single rectangle spanning the empty channels between them.
     *
     * SINGLE SOURCE OF TRUTH for BOTH the live carrier (MothershipSection, which
     * uses each box's X/Z footprint — the carrier collides on the flat plane, so
     * cy/hy are ignored there) AND its wreck (sim/HulkSection, the SAME geometry
     * reskinned — it rolls, so it DOES use cy/hy to thin the cover edge-on). An
     * EMPTY list falls back to the hullRects-derived boxes, so an unfitted
     * faction still collides as before.
     *
     * AUTHORED VISUALLY from the carrier mesh parts (one box per structural
     * element — hull, pods, necks, keel, decks, bridge, stern) via
     * scripts/hulk_colliders.py in Blender; visualize/tune the wreck's copy with
     * the green overlay (`hulk.debugColliders` / `window.__showHulkColliders`).
     */
    colliders: {
      // Bastion: 18 structural boxes read from bastion_carrier.blend
      // (hulk_colliders.py). Cosmetic detail (windows, lights, masts, turret
      // barrels, engine disks) is intentionally excluded; launch bays are pod
      // recesses already covered by the pod boxes.
      humans: [
        { cx: 0, cy: 0, cz: 12.7, hx: 17, hy: 11.7, hz: 127.2 },     // hull (central body)
        { cx: 0, cy: -12.2, cz: 7.4, hx: 12.7, hy: 4.8, hz: 95.4 },  // keel
        { cx: 0, cy: 13.2, cz: 2.1, hx: 5.3, hy: 2.6, hz: 106 },     // dorsal spine
        { cx: 0, cy: 19.1, cz: 5.8, hx: 11.7, hy: 5.3, hz: 67.3 },   // deck (low)
        { cx: 0, cy: 27, cz: 2.1, hx: 7.4, hy: 4.2, hz: 37.1 },      // deck (upper)
        { cx: -38.2, cy: 0, cz: 12.7, hx: 12.7, hy: 7.4, hz: 106 },  // port pod
        { cx: 38.2, cy: 0, cz: 12.7, hx: 12.7, hy: 7.4, hz: 106 },   // stbd pod
        { cx: -38.2, cy: -9.5, cz: 7.4, hx: 8.5, hy: 2.6, hz: 74.2 },// port pod keel
        { cx: 38.2, cy: -9.5, cz: 7.4, hx: 8.5, hy: 2.6, hz: 74.2 }, // stbd pod keel
        { cx: -38.2, cy: 9.5, cz: -9.5, hx: 7.4, hy: 2.6, hz: 75.3 },// port pod ridge
        { cx: 38.2, cy: 9.5, cz: -9.5, hx: 7.4, hy: 2.6, hz: 75.3 }, // stbd pod ridge
        { cx: -22.3, cy: 0, cz: 12.7, hx: 10.6, hy: 3.7, hz: 80.6 }, // port neck (wing)
        { cx: 22.3, cy: 0, cz: 12.7, hx: 10.6, hy: 3.7, hz: 80.6 },  // stbd neck (wing)
        { cx: 0, cy: 0, cz: -118.7, hx: 15.9, hy: 13.8, hz: 13.8 },  // stern block
        { cx: 0, cy: 0, cz: -124, hx: 14.8, hy: 11.7, hz: 6.9 },     // engine mount
        { cx: 0, cy: 20.7, cz: 91.2, hx: 12.7, hy: 7.4, hz: 15.9 },  // bridge base
        { cx: 0, cy: 30.2, cz: 93.3, hx: 9, hy: 5.8, hz: 11.7 },     // bridge mid
        { cx: 0, cy: 37.6, cz: 91.2, hx: 5.3, hy: 2.1, hz: 7.9 },    // bridge cap
      ],
      // Choirship: 31 structural boxes read from choirship.blend (hulk_colliders
      // .py). Cosmetic detail (spine/cheek cells, lamps, run lights, viewports,
      // engine disks, thin trim) excluded; the side launch-bay housings are each
      // merged from their floor/roof/walls/back into one solid box.
      machines: [
        { cx: 0, cy: 0, cz: -5.3, hx: 25.4, hy: 11.1, hz: 68.9 },      // hull (central body)
        { cx: 0, cy: -12.7, cz: -10.6, hx: 14.8, hy: 4.2, hz: 58.3 },  // keel
        { cx: 0, cy: 11.1, cz: -10.6, hx: 10.6, hy: 1.9, hz: 55.6 },   // dorsal spine frame
        { cx: 0, cy: 0, cz: -90.1, hx: 40.3, hy: 10.1, hz: 31.8 },     // stern main block
        { cx: 0, cy: 10.6, cz: -95.4, hx: 23.3, hy: 2.4, hz: 26.5 },   // stern deck
        { cx: 0, cy: 0, cz: -129.3, hx: 40.3, hy: 9, hz: 9.5 },        // stern cap
        { cx: -32.3, cy: 0, cz: -128.3, hx: 15.4, hy: 7.9, hz: 14.3 }, // stern corner port
        { cx: 32.3, cy: 0, cz: -128.3, hx: 15.4, hy: 7.9, hz: 14.3 },  // stern corner stbd
        { cx: 0, cy: 0, cz: -139.9, hx: 24.4, hy: 6.9, hz: 4.8 },      // stern engine block
        { cx: 0, cy: 15.4, cz: -98.6, hx: 10.6, hy: 3.7, hz: 13.8 },   // aft module base
        { cx: 0, cy: 20.7, cz: -95.4, hx: 5.3, hy: 2.9, hz: 8.5 },     // aft module head
        { cx: -41.3, cy: 0, cz: -37.1, hx: 11.7, hy: 7.9, hz: 37.1 },  // port sponson
        { cx: 41.3, cy: 0, cz: -37.1, hx: 11.7, hy: 7.9, hz: 37.1 },   // stbd sponson
        { cx: -42.4, cy: 9, cz: -47.7, hx: 9, hy: 2.4, hz: 17 },       // port sponson step
        { cx: 42.4, cy: 9, cz: -47.7, hx: 9, hy: 2.4, hz: 17 },        // stbd sponson step
        { cx: -43.4, cy: 9.5, cz: -19.1, hx: 7.9, hy: 2.1, hz: 10.6 }, // port sponson step2
        { cx: 43.4, cy: 9.5, cz: -19.1, hx: 7.9, hy: 2.1, hz: 10.6 },  // stbd sponson step2
        { cx: -24.9, cy: 6.4, cz: -26.5, hx: 6.9, hy: 6.9, hz: 39.8 }, // port nacelle
        { cx: 24.9, cy: 6.4, cz: -26.5, hx: 6.9, hy: 6.9, hz: 39.8 },  // stbd nacelle
        { cx: -24.9, cy: 6.4, cz: 20.7, hx: 6.9, hy: 6.9, hz: 7.4 },   // port nacelle nose
        { cx: 24.9, cy: 6.4, cz: 20.7, hx: 6.9, hy: 6.9, hz: 7.4 },    // stbd nacelle nose
        { cx: 0, cy: 0, cz: 59.4, hx: 24.4, hy: 11.7, hz: 17 },        // bridge base
        { cx: -20.7, cy: 9.5, cz: 57.2, hx: 6.9, hy: 4.8, hz: 13.8 },  // port cheek
        { cx: 20.7, cy: 9.5, cz: 57.2, hx: 6.9, hy: 4.8, hz: 13.8 },   // stbd cheek
        { cx: 0, cy: 14.3, cz: 60.4, hx: 8.5, hy: 4.2, hz: 11.7 },     // head base
        { cx: 0, cy: 20.7, cz: 63.6, hx: 5.8, hy: 2.9, hz: 7.4 },      // head cap
        { cx: 0, cy: 0, cz: 94.3, hx: 18, hy: 10.1, hz: 22.3 },        // prow body
        { cx: 0, cy: 10.1, cz: 94.3, hx: 10.6, hy: 2.7, hz: 20.1 },    // prow plate
        { cx: 0, cy: 0, cz: 129.8, hx: 11.7, hy: 7.9, hz: 16.4 },      // prow tip
        { cx: -41.3, cy: 0, cz: 24.9, hx: 11.7, hy: 8.4, hz: 26 },     // port launch bay (housing)
        { cx: 41.3, cy: 0, cz: 24.9, hx: 11.7, hy: 8.4, hz: 26 },      // stbd launch bay (housing)
      ],
    } as Record<
      import("./Faction").Faction,
      ReadonlyArray<{ cx: number; cy: number; cz: number; hx: number; hy: number; hz: number }>
    >,

    /**
     * Defensive gun turrets — auto-tracking flak mounted on the carrier hull.
     * Each turret is a SUB-EMITTER (it fires bolts into the carrier's own
     * faction LaserSystem) AND an individually destructible DamageTarget with
     * its OWN HP, separate from the carrier's pool: a strafing run can shoot a
     * turret off the pod to open a lane before pressing the hull. Turrets read
     * their faction's SENSOR PICTURE (like AI pilots), so a ship hiding in a
     * combat nebula is invisible to the flak. Pure sim (sim/Turret.ts) — it
     * runs in advanceSim and the headless harness; sim/view-split-clean and
     * multiplayer-ready (docs/MULTIPLAYER.md). See docs/RECIPES.md.
     *
     * `mounts` are PER-FACTION, in carrier-LOCAL coordinates (the SAME frame as
     * `colliders`/`hullRects` — z along the keel, bow = +z, x = beam), rotated
     * into world space by the carrier's facing. The carrier GLBs author them as
     * `turret.*` empties (mirroring the `launch.*` launch bays): the browser
     * reads the empties live (MothershipView → setModelTurretMounts) and these
     * config entries are the HEADLESS fallback the server/tests build from —
     * re-fit them from `node scripts/measure-carrier-footprint.mjs` after
     * re-exporting a carrier model so both stay in agreement. The mount count
     * always comes from HERE (a balance knob; extra GLB empties are ignored).
     * Per-mount `y` is root-LOCAL height (falls back to `mountY`); it sets
     * where bolts spawn and thus how steeply fire slopes onto the Y=0 fighter
     * plane — an empty at deck level fires flat. `restAngle` (radians, LOCAL —
     * added to the carrier facing) is the idle/forward pose + center of the
     * slew arc; `arcHalf` limits the slew to ±that from rest (π = full 360°,
     * the default).
     */
    turrets: {
      // --- Shared combat knobs (every turret) ---
      /** Per-turret hit points (shoot a turret off the pod). */
      hp: 120,
      /**
       * Collision radius for being shot. MUST poke PAST the hull-collider
       * silhouette at the mounts — turrets register ahead of the hull
       * sections, but a circle fully inside the hull footprint never gets
       * touched: bolts die on the hull boundary first (this bit once: the
       * mounts moved inboard to the GLB pod-ridge/sponson positions while r
       * stayed 8, making every turret IMMUNE — owner-reported 2026-07-18).
       * Current mounts: humans |x|=38 vs pod-box edge 50.9 → needs r > 12.9;
       * machines |x|=42 vs sponson edge 53 → needs r > 11. 15 pokes both.
       * Re-check this bound whenever mounts or hull colliders move.
       */
      hitRadius: 15,
      /**
       * Max engagement range (world units). Deliberately OUT-RANGES the
       * fighters (a fighter bolt expires after laser.speed × laser.lifetimeMs
       * ≈ 114 units) — the carrier's guns own a bigger bubble — but stays
       * under the turret bolt's own reach (boltLifetimeMs below, ≈ 209) so
       * the flak only opens up on targets its rounds can actually get to.
       * Was 320: turrets fired at anything the AWACS saw and the bolts died
       * two-thirds of the way there (2026-07-07).
       */
      range: 180,
      /** Slew rate (radians/sec) the barrel tracks a target at. */
      turnRate: 1.8,
      /** Seconds between shots (per turret). */
      fireCooldownSec: 0.85,
      /**
       * Turret bolt lifetime (ms) — turret flak overrides the shared
       * laser.lifetimeMs (1200 ≈ 114 units of reach) so the carrier's guns
       * genuinely reach their bigger engagement bubble: 2200ms at the shared
       * bolt speed 95 ≈ 209 units, comfortably past `range` with margin for
       * a target running outward. Consumed by LaserSystem.spawn (turret=true).
       */
      boltLifetimeMs: 2200,
      /** Damage per bolt. */
      damage: 14,
      /** Fire only when aimed within this many radians of the target bearing. */
      aimTolerance: 0.12,
      /** Default slew half-arc (radians) when a mount omits its own. π = 360°. */
      arcHalf: Math.PI,
      /**
       * Distance (carrier-LOCAL units) from the turret pivot to the muzzle the
       * bolt spawns at — the procedural fallback. The turret GLB overrides this
       * from its `muzzle` empty (Turret.setMuzzleData), the same two-tier
       * pattern the carrier launch geometry uses.
       */
      muzzleForward: 6,
      /**
       * FALLBACK height (root-LOCAL Y) for a mount without its own `y` (i.e. a
       * carrier GLB without `turret.*` empties). Tuned to perch the gun on
       * top of the flight-pod / sponson deck (pod top ≈ 7.4, sponson ≈ 7.9) so
       * it reads as bolted ON the hull rather than buried inside it. Weapon
       * collision is X/Z (the gameplay plane), so this never affects
       * targetability — but it DOES set the bolt spawn height and therefore
       * the downward slope of turret fire onto the Y=0 fighter plane.
       */
      mountY: 8,
      /** Camera trauma when a turret is destroyed (distance-scaled for far ones). */
      destroyTrauma: 0.28,

      /**
       * Bolt emissive colour for turret fire — a DARK ORANGE flak round, visually
       * distinct from the faction fighter lasers (so the carrier's defensive
       * battery reads as its own threat). Both factions' turrets share it. R > 1
       * so the GlowLayer blooms it hot without washing to yellow/white; low green
       * and near-zero blue keep it a deep orange rather than amber. Consumed by
       * LaserSystemView as a second material, selected per-bolt by `Laser.turret`.
       */
      boltEmissive: { r: 1.6, g: 0.42, b: 0.04 },
      /**
       * Vertical hit window (world units) for turret bolts. Turret bolts launch
       * from the carrier deck and slope DOWN onto the Y=0 fighter plane (so they
       * visually converge on their target instead of sailing flat overhead). A
       * bolt only damages a ship when it's within this band of the target's Y —
       * i.e. once the slope has actually brought it down to the plane — so one
       * still high overhead can't tag a ship it's only passing above. Sized with
       * margin above the ship hit radius so a true firing solution (bolt reaches
       * Y≈0 at the target) always lands; tighten to make near-miss flyovers whiff.
       */
      boltVerticalHitRange: 3,
      /**
       * Muzzle flash popped at the fire point each shot (ExplosionSystem
       * .spawnMuzzleFlash). A debris-less flash sphere, tinted to match the bolt.
       */
      muzzleFlash: {
        /** Flash sphere radius (world units) before the peak-scale punch. */
        radius: 1.6,
        /** Lifetime (ms) — short; it's a pop, not an explosion. */
        durationMs: 110,
        /** Peak scale multiple at the flash's brightest frame. */
        peakScale: 2.2,
        /** Emissive colour (hot orange, matched to boltEmissive). */
        color: { r: 2.4, g: 0.8, b: 0.12 },
      },

      /**
       * Turret GLB (art/turret.blend → public/models/turret.glb): a tiered
       * static base + a rotating upper gun. TurretView loads it once per carrier
       * and instantiates one per mount, tinted per faction; the STATIC base
       * stays put and only the `TurretBody` node swings to the aim, with the
       * `muzzle` empty (child of the body) feeding the sim fire point. Falls back
       * to the procedural barrel if the file is missing.
       *
       * `scale` brings the ~5-unit Blender model up to a carrier-appropriate
       * size. `yaw` is only a FALLBACK barrel-alignment correction (radians):
       * when the model carries a `muzzle` empty (ours does), TurretView derives
       * the correction from the muzzle's actual heading so the visible gun
       * always points where the bolt flies — `yaw` is used only if a future
       * model omits the empty.
       */
      model: {
        // PER-FACTION turret GLB (same geometry, faction skin baked in):
        // humans = turret_human.glb (MCN / eagle), machines = turret_novari.glb
        // (Novari Ascendancy). Set an entry to null to fall back to the grey
        // procedural turret for that side.
        file: {
          humans: "turret_human.glb",
          machines: "turret_novari.glb",
        } as Record<import("./Faction").Faction, string | null>,
        scale: 2.5,
        yaw: Math.PI,
      },

      // --- Per-faction mount points (carrier-LOCAL x/z + optional y; see note
      // above — measured from the GLBs' `turret.*` empties, sorted x then z) ---
      // Placed on the OUTER flanks of the flight pods / sponsons (the carrier's
      // widest structures) so each turret's hit circle pokes past the hull edge
      // and a strafing run can shoot it off. Inboard mounts sit behind the hull
      // silhouette and can't be hit cleanly — keep these near the edges.
      mounts: {
        // Bastion Carrier: two per flight pod (fore + aft), on the outer edge
        // (pod outer edge ≈ ±50.9; x=±47 + r8 reaches ±55, ~4 past the hull).
        // Bastion turrets sit on the POD RIDGE (the topmost pod deck): pods
        // centered at x = ±38, ridge top at y ≈ 12.2 (carrier-LOCAL; world ≈ 9),
        // one forward (z = +48) and one aft (z = −45) per pod. The aft pair is
        // pulled forward of the pod's stern EAGLE EMBLEM (which sits ~z −63…−80)
        // so the guns don't cover it. Matches the `turret.*` empties baked into
        // bastion_carrier.glb (re-fit both from
        // `node scripts/measure-carrier-footprint.mjs` if the model changes).
        humans: [
          { x: -38, y: 12.2, z: -45 }, // port pod, aft
          { x: -38, y: 12.2, z: 48 },  // port pod, fore
          { x: 38, y: 12.2, z: -45 },  // starboard pod, aft
          { x: 38, y: 12.2, z: 48 },   // starboard pod, fore
        ],
        // Choirship turrets sit on the SPONSON STEP (the topmost sponson deck):
        // sponsons centered at x = ±42, step top at y ≈ 11.5 (carrier-LOCAL;
        // world ≈ 8.5), one forward (z = −20) and one aft (z = −50) per sponson.
        // Both are kept aft of the sponson's forward Novari KNOT emblem (which
        // sits ~z 0…+27) so the guns don't cover it. Matches the `turret.*`
        // empties baked into choirship.glb (re-fit both from
        // `node scripts/measure-carrier-footprint.mjs` if the model changes).
        machines: [
          { x: -42, y: 11.5, z: -50 }, // port sponson, aft
          { x: -42, y: 11.5, z: -20 }, // port sponson, fore
          { x: 42, y: 11.5, z: -50 },  // starboard sponson, aft
          { x: 42, y: 11.5, z: -20 },  // starboard sponson, fore
        ],
      } as Record<
        import("./Faction").Faction,
        ReadonlyArray<{
          x: number;
          z: number;
          y?: number;
          restAngle?: number;
          arcHalf?: number;
        }>
      >,
    },

    /**
     * Destructible mothership SUBSYSTEMS — named modules bolted to the hull,
     * each an individually destructible DamageTarget with its OWN hp pool
     * (the Turret pattern minus the gun; sim/MothershipSubsystem.ts). They
     * register on the opposing weapon systems AHEAD of the hull sections, so
     * like turrets they must poke past the hull silhouette to be hittable —
     * keep mounts near the edges (weapon collision is X/Z; per-mount `y` is
     * cosmetic deck height only, falls back to `mountY`).
     *
     * What destroying one MEANS:
     *  - `hangar`: once destroyed, every ship of that faction respawns
     *    `destroyedRespawnDelayScale`× slower (Ship.respawnDelayScale,
     *    applied by the death-latch scan in each sim loop).
     * (Carrier SHIELDS are not a subsystem — they're powered by capture
     * stations; see `stations.shield`.)
     *
     * `mounts` are PER-FACTION carrier-LOCAL coordinates (same frame as
     * `turrets.mounts`: z along the keel, bow = +z), rotated into world space
     * by the carrier's facing. Config is the HEADLESS truth (counts are a
     * balance knob); a future carrier GLB can refine positions via
     * `hangar.*` empties, the turret-mount pattern.
     */
    subsystems: {
      hangar: {
        /** Hit points PER BAY (each bay is an independent pool). Sized so a
         *  heavy gunship needs a real strafing run per bay (~10 Breaker
         *  bolts), not one pass — was 200 and died in 3-4 volleys. */
        hp: 350,
        /**
         * Collision radius — sized to poke past the hull edge at its mount
         * (bay |x| + hitRadius must exceed the hullRects halfWidth there:
         * humans 38.2+22 > 51, machines 41.3+22 > 53), so the bay is
         * shootable from its flank even though the mount sits ON the deck.
         */
        hitRadius: 22,
        /**
         * Respawn-delay multiplier with EVERY bay destroyed — the penalty
         * GRADUATES per bay (1 → this value as dead/total climbs, so one of
         * two bays down = halfway). Composes multiplicatively with the
         * energy-upgrade respawn scale (M2) via Ship.respawnDelayScale.
         */
        destroyedRespawnDelayScale: 2.5,
        // BOTH launch bays per carrier, anchored to the REAL launch
        // structure: the launch.* empties measured off each carrier GLB
        // (`measuredLaunch` above — re-fit here if a re-export moves the
        // bays). Each bay is an INDEPENDENT destructible (own hp pool);
        // respawn launches re-route to surviving bays
        // (Mothership.getLiveLaunchBayIndices). There is no placeholder mesh
        // anymore: the modelled bays ARE the hangar; only damage renders
        // (SubsystemView's smolder → burning breach).
        // BOTH factions' mounts are biased toward the bay MOUTH (forward of
        // the measured launch empties, where ships spawn at the bay BACK) so
        // the hit circle reaches PAST the front hull collider — shots INTO
        // the bay entrance land on the hangar instead of dying on the hull
        // boundary (bolts die on the FIRST geometry along their path, so
        // the circle must poke out of the entrance face).
        // Humans: bay-floor center (glowing deck z 84..126), circle reach
        // z 132 > pod front face 118.7 (launch empties at z 86.9).
        // Machines: housing box front face is z 50.9 (cz 24.9 + hz 26);
        // z 40 + r 22 = 62 pokes 11 units out of the mouth (launch empties
        // at z 23.3, which left the circle ending at 45.3 — INSIDE the
        // housing, so entrance shots never reached the bay).
        mounts: {
          humans: [
            { x: -38.2, y: 8, z: 110 }, // port catapult bay
            { x: 38.2, y: 8, z: 110 },  // starboard catapult bay
          ],
          machines: [
            { x: -41.3, y: 8, z: 40 }, // port launch-bay housing
            { x: 41.3, y: 8, z: 40 },  // starboard launch-bay housing
          ],
        } as Record<
          import("./Faction").Faction,
          ReadonlyArray<{ x: number; z: number; y?: number }>
        >,
      },
      /** Fallback deck height (root-LOCAL Y) for a mount without its own `y`. */
      mountY: 8,
      /** Camera trauma when a subsystem is destroyed (distance-scaled). */
      destroyTrauma: 0.35,
    },

    // --- Death spectacle (played once when a mothership is destroyed). ---
    /** Number of explosions scattered across the hull on death. */
    deathExplosionCount: 14,
    /** Half-spread (world units) over which the death explosions scatter. */
    deathExplosionSpread: 110,
    /** Camera trauma burst at the moment of destruction. */
    deathTrauma: 0.9,
    /** Hitstop (ms) at the moment of destruction. */
    deathHitstopMs: 140,

    // --- Death wreck (VIEW only). When a carrier dies, MothershipView swaps
    // the live model for the faction's burned-out wreck GLB (the same
    // hulk.model file the map hazards use — identical geometry + correction,
    // so it lands exactly on the carrier's footprint) under cover of the death
    // barrage, then ignites persistent deck fires (BurnFX) scattered across
    // the hull rectangles. The sim/server are untouched: the swap keys off
    // Mothership.isAlive, so online it replays off the replicated carrier HP.
    deathWreck: {
      /** Persistent BurnFX deck fires scattered across the hull footprint. */
      fireCount: 6,
      /** BurnFX spatial-scale band; each fire rolls a size inside it
       *  (1 = the destroyed-hangar-bay burn size). */
      fireScaleMin: 0.9,
      fireScaleMax: 1.6,
      /** Carrier-LOCAL deck height (Y) the fires sit at. */
      fireY: 10,
      /** Window (seconds) over which the fires catch one by one after the
       *  death blast — the burn spreads instead of igniting as one stamp. */
      igniteStaggerSec: 2.5,
    },

    // --- Surface detail (purely cosmetic: decks, windows, bridge glass). ---
    /**
     * Warm amber porthole glow. Faction-NEUTRAL on purpose — windows read as
     * "crew aboard" the same way on both carriers; faction color stays on the
     * hull and the running lights. Emissive, disableLighting. Carrier emitters
     * deliberately stay out of the GlowLayer so the hull depth-tests and
     * occludes them instead of letting far-side lights bleed through.
     */
    windowColor: { r: 1.3, g: 0.85, b: 0.4 },
    /** Brighter warm amber for the command-bridge viewport glass. */
    viewportColor: { r: 1.6, g: 1.05, b: 0.55 },
  },

  /**
   * Per-faction sensor model (SensorSystem) — what each side can SEE. Every
   * AI pilot targets its faction's shared sensor picture (not ground truth),
   * and the player's radar draws the same picture, so both sides can lose
   * track of ships that break contact — most deliberately, by hiding inside
   * a combat nebula (see scenery.combatNebulas, Phase 3).
   */
  sensors: {
    /** Radar radius (world units) of every live fighter. */
    shipRange: 220,
    /**
     * Radar radius of the carrier — the faction's long-range AWACS. Covers
     * the home half of the field so strikers approaching the objective are
     * seen coming; blind to concealed (nebula) ships at any range.
     */
    mothershipRange: 450,
    /**
     * EYEBALL range: a concealed (nebula) ship is still spotted this close to a
     * live enemy fighter — close enough to be gunned, but NOT missile-locked
     * (concealment denies the lock at any range). You can't be invisible in a
     * knife fight, but the cloud still spoils the seeker.
     */
    visualRange: 40,
    /**
     * How long (sec) a lost contact's last-known position stays on the
     * picture as a targetable "ghost" before the track fully expires. AI
     * pilots fly to the ghost and search there; the radar fades it out.
     */
    memorySec: 6,
    /**
     * Detection sweep cadence (sec). Detection doesn't need per-frame
     * precision; fresh contacts' POSITIONS still update every frame so AI
     * aim points don't lag a sweep behind a fast target.
     */
    sweepIntervalSec: 0.25,
    /**
     * Factor on a fighter's OWN shipRange while it sits inside a nebula —
     * hiding costs awareness, so cloud-camping isn't free. 1 = no penalty.
     */
    nebulaSensorFactor: 0.4,
  },

  radar: {
    /** Canvas edge length (px); the dish is a circle inscribed in it. */
    sizePx: 190,
    /** World-units radius mapped to the radar rim. Contacts beyond clamp to it. */
    rangeWorld: 600,
    /** Gap from the screen corner (px). */
    marginPx: 16,
    /** Fighter blip radius (px). */
    fighterBlip: 3,
    /** Inbound-missile blip radius (px) — smaller than a fighter blip. */
    missileBlip: 2.2,
    /** Mothership diamond half-size (px). */
    mothershipBlip: 6,
    /** Player heading-triangle size (px). */
    playerMarker: 6,
  },

  launch: {
    /**
     * View-only catapult path, in carrier-local coordinates. Both GLB bay
     * floors are around y=-5.6 (world y=-8.6 at the carrier's normal height).
     * Put the ship root ~2.1 units above that floor, rather than at world y=0
     * beside/above the ceiling. Keep level until the hull clears the mouth,
     * then rise to the combat plane; the 2D simulation stays at y=0.
     */
    bayFlightPath: {
      humans: { height: -3.5, riseStart: 125 },
      machines: { height: -3.5, riseStart: 25 },
    } as Record<Faction, { height: number; riseStart: number }>,
    /** Long, shallow climb: ~6° peak pitch, at least 1.3s at catapult speed. */
    riseDistance: 120,
    /** Finish leveling even if the pilot releases thrust or stops after handoff. */
    riseMinSpeed: 45,
    /**
     * Wide-shot hold time before the countdown begins. Camera stays at
     * introZoom (full mothership visible) for this duration, then smoothly
     * zooms in to normal framing as the 3-2-1 digits play.
     */
    introDuration: 2.0,
    /**
     * Camera zoom factor during the wide establishing shot. Must be larger
     * than camera.maxZoom so the whole mothership fits in frame — this is
     * a cinematic override, not accessible via the player zoom keys.
     */
    introZoom: 6.0,
    /** Seconds each countdown digit is displayed (3 → 2 → 1). */
    countdownStepSec: 1.0,
    /** Extra seconds the "LAUNCH!" banner lingers before the catapult fires. */
    launchTextSec: 0.5,
    /** Auto-catapult speed (units/sec). Well above player maxSpeed. */
    launchSpeed: 90,
    /** Camera trauma burst at the moment the catapult fires. */
    launchTrauma: 0.35,
    /**
     * Seconds between consecutive catapult firings within one fleet's launch
     * queue. At match start a whole wing streams out of the carrier one ship at
     * a time at this cadence — the player first, then each wingman; the enemy
     * fleet likewise from its own carrier. Smaller = a tighter, faster stream.
     */
    staggerSec: 0.4,
    /**
     * Aft spacing (world units) between ships queued in the SAME launch bay
     * while they wait for their catapult slot. Slot 0 holds at the tube mouth;
     * each later ship holds this far behind the one ahead, along the launch
     * axis, so a staged wing reads as a nose-to-tail line on the deck instead
     * of every ship stacked on a single point (the old behavior: every ship in
     * a bay block spawned at the SAME getLaunchStartPosition and overlapped
     * for the whole hold). A deeper slot's catapult run is longer, so this
     * also spreads the exit cadence by queueSpacing/launchSpeed per slot.
     */
    queueSpacing: 10,
    /**
     * Base launch hold (seconds) when there is NO cinematic seat — i.e.
     * multiplayer rooms. Measured from the moment the first client reports
     * READY (MSG.ready — assets loaded, render loop running); until then the
     * room holds both fleets in their tubes indefinitely. So this is pure
     * "watch the fleet sitting on the catapults" time before the first tube
     * fires. Single-player ignores this: its hold is the 3-2-1 countdown.
     */
    mpHoldSec: 3.0,
    /**
     * How many ships fill a launch bay before the queue spills to the next one.
     * Ships are assigned to bays in contiguous blocks (the first `shipsPerBay`
     * launch from bay 0, the next `shipsPerBay` from bay 1, …) rather than
     * alternating, so a small wing — the player and their wingmen — all stream
     * out of the SAME tube and arrive together instead of one wingman peeling
     * off the far side of the carrier and having to catch up. Set high enough to
     * keep a faction's whole fleet in one bay; the extra bay is used only when a
     * fleet exceeds this count (e.g. the 6-strong enemy wing → 5 + 1).
     */
    shipsPerBay: 5,
    /**
     * Distance (world units) before the bow over which the catapult eases the
     * ship from launchSpeed down to its OWN cruise speed (its maxSpeed), so
     * control hands back with no speed jump. Without this the ship snapped from
     * launchSpeed straight to its (much slower) max speed at the bow and looked
     * like it braked hard the instant it cleared the deck — most obvious on the
     * slow enemy fighters (90 → 22). The ease floors at the ship's cruise speed,
     * so the launch never drops below normal flight speed (no crawl). Larger =
     * a longer, gentler settle but a less punchy exit; 0 restores the hard snap.
     * (A separate, gentler slow-down still follows from drag as the ship settles
     * to its thrust equilibrium — tune that via the faction's dragRate.)
     */
    settleDistance: 55,
  },

  camera: {
    /** Opening view into the carrier bays; offsets use the carrier's facing. */
    launchShot: {
      /** Strong three-quarter angle: enough lateral separation that fighters
       * read at their real length instead of being foreshortened nose-on. */
      outboard: 64,
      height: 15,
      forward: 86,
      targetForward: 5,
      /** Include the mouth ahead of each staging marker and its surrounding frame. */
      bayMouthForward: 32,
      bayFrameMargin: 16,
      /** Gentle orbit during the hold, continuing into the overhead return. */
      panAngle: 0.12,
      panTime: 12,
      returnDuration: 2.6,
    },
    /**
     * Vertical field of view (radians). LOWER = more telephoto = flatter
     * perspective, so ships stay a consistent size regardless of where they are
     * on screen (a wide FOV makes near objects balloon and far ones shrink). The
     * offsets below are pulled back to compensate so the framing is preserved:
     * roughly distance ∝ 1/tan(fov/2), so halving the FOV ~doubles the offsets.
     */
    fov: 0.45,
    /** World-space Y offset above the gameplay plane. */
    offsetY: 74,
    /**
     * World-space Z offset behind the player. Camera does NOT rotate with
     * the ship — this is a fixed world-space offset, not a chase-cam length.
     */
    offsetZ: 59,
    /**
     * Smoothing rate (1/sec). With rate = 8, camera covers ~63% of remaining
     * distance every 1/8 sec. Higher = stiffer, lower = floatier.
     */
    smoothingRate: 8,
    /**
     * Seconds of look-ahead based on velocity. At velocityLead=0.25 and
     * maxSpeed=24, the camera leads the ship by up to ~6 units in the
     * direction it's moving. Subtle — gives a feel of forward momentum
     * without sliding the ship around the frame.
     */
    velocityLead: 0.25,
    /**
     * Smoothing rate (1/sec) for the velocity used in the lead calculation.
     * Raw velocity is filtered through this before the lead offset is applied,
     * so rapid direction reversals (e.g. strafing left→right) ease the lead
     * point across rather than snapping it, which would make the ship appear
     * to lurch the wrong way in the camera frame. Higher = more reactive
     * (approaches raw velocity); lower = lazier pan on direction change.
     */
    velocityLeadSmoothingRate: 5,

    /**
     * Player-controlled zoom (+/- keys). The camera's fixed offset (offsetY
     * and offsetZ) is multiplied by a live zoom factor: 1.0 = the default
     * framing above, smaller = closer in, larger = further out.
     *
     *   minZoom — closest the camera can get (most zoomed in).
     *   maxZoom — furthest the camera can pull back (most zoomed out).
     *   zoomRate — how fast the zoom factor changes per second while a
     *              zoom key is held (multiplicative units / sec).
     */
    minZoom: 0.45,
    maxZoom: 2.5,
    defaultZoom: 1.25,
    zoomRate: 1.2,

    /**
     * Camera clip planes (world units). REQUIRED — CameraRig reads these into
     * camera.minZ / camera.maxZ. If either is missing, the value becomes
     * `undefined`, the frustum collapses, and the ENTIRE 3D scene renders
     * blank (HUD survives since it's DOM). The far plane must comfortably
     * contain the deepest/farthest scenery (nebulas sit at yLevel ≈ -182 and
     * are flung ~765 units off-axis), or their far edges get sliced off by a
     * hard rectangular frustum cut — most visible when zoomed out. Keep
     * nearClip well above 0 so the near:far depth ratio stays tight enough to
     * avoid z-fighting on the gameplay plane (nearest object ~20 units away).
     */
    nearClip: 1,
    farClip: 2000,
  },

  /**
   * Death spectate (CLIENT-ONLY view behavior — the sim never sees it).
   * While the player is dead and the redeploy clock runs, the camera follows
   * a live ship instead of freezing on the wreck: your killer first (if
   * they're still flying), else the nearest live pilot, with A/D + arrows /
   * Space / left-click cycling through the roster. Same behavior offline
   * (SpectatorCamera fed by Game) and online (fed by NetworkGame's shadows).
   */
  spectator: {
    /**
     * How long the camera lingers on your own wreck before cutting to the
     * spectate subject — the explosion beat. Any cycle input cuts early.
     */
    deathHoldMs: 1600,
  },

  /**
   * Mouse steering (CLIENT-ONLY input — the sim and the wire protocol never
   * see the mouse; it merges into the same InputState the keyboard fills).
   * The cursor sets a DESIRED HEADING: it's unprojected onto the fighter
   * plane and the heading error drives `InputState.turn` through the same
   * proportional P-controller the AI uses, so the ship still turns at its
   * normal per-type rotation rate — mouse and keyboard pilots are physically
   * identical. Left button = lasers, right button = missile. Last-touched
   * device wins: a held rotate key overrides and disengages mouse steering
   * until the mouse moves again. See client MouseSteering.ts.
   */
  mouse: {
    /**
     * Steering stays engaged this long (ms) after the last mouse move or
     * click; past it the cursor counts as parked and the ship flies
     * keyboard-only. Long enough to hold a heading without stirring the
     * mouse, short enough that an abandoned cursor stops mattering fast.
     */
    activeTimeoutMs: 1500,
    /**
     * World-units radius around the ship inside which the cursor is ignored
     * (~2 ship lengths). Without it, flying past a parked cursor commands
     * wild bearing swings as the world point crosses under the ship.
     */
    deadzoneWorldUnits: 5,
    /**
     * Heading error (rad) at which the commanded turn saturates to full
     * rate; below it the rate scales linearly (same shape as ai.steerBand).
     */
    steerBand: 0.5,
    /** Heading error (rad) below which the nose holds — anti-jitter floor. */
    steerDeadband: 0.02,
  },

  /**
   * Gamepad flight (CLIENT-ONLY input, same contract as `mouse`: it merges
   * into the keyboard's InputState, so the sim and the wire protocol never
   * see the pad). The LEFT STICK sets a DESIRED HEADING relative to the
   * screen (the flipped north-end view included) and the heading error
   * drives `InputState.turn` through the same P-controller shape as
   * mouse/AI steering — pad pilots turn at the same per-type rate as
   * everyone else. Standard mapping: RT thrust, LT reverse, A fire,
   * X missile, Y jump, LB/RB strafe, d-pad up/down zoom.
   * See client GamepadSteering.ts.
   */
  gamepad: {
    /**
     * Radial deadzone on the left stick (0..1). Below it the stick counts
     * as centered and the turn channel is left to the keyboard/mouse; also
     * absorbs the resting drift cheap sticks report.
     */
    stickDeadzone: 0.25,
    /**
     * Heading error (rad) at which the commanded turn saturates to full
     * rate; below it the rate scales linearly (same shape as mouse.steerBand).
     */
    steerBand: 0.5,
    /** Heading error (rad) below which the nose holds — anti-jitter floor. */
    steerDeadband: 0.02,
    /** Analog trigger travel (0..1) past which LT/RT count as held. */
    triggerThreshold: 0.35,
  },

  starfield: {
    /**
     * The starfield is a CAMERA-LOCKED WRAPPING field. Instead of scattering
     * stars across the whole arena (which would force the count — and GPU
     * cost — to grow with arena area), it fills only what the camera can see:
     * stars that cross a screen edge wrap around to the opposite side, so the
     * field reads as infinite. Star cost is therefore decoupled from world
     * size — it's the multiplayer-safe design.
     *
     * Count is DENSITY-DRIVEN and CAPPED. The active star count is
     * `density × visible-area`, so the on-screen density stays constant even
     * if the camera zooms out (e.g. at high speed) — but it's clamped to
     * `maxCount`, giving a hard GPU ceiling no matter how far we zoom. A
     * buffer of `maxCount` stars is allocated once; we just render the active
     * slice via thinInstanceCount.
     *
     * Densities are stars per 10,000 world-units² of the (margin-padded)
     * field, tuned to reproduce the original on-screen look.
     */
    nearDensity: 39,
    /** Density of dim "far" stars (deeper parallax layer). */
    farDensity: 11.6,
    /** Hard ceiling on rendered "near" stars — the perf budget for zoom-out. */
    maxNearCount: 4000,
    /** Hard ceiling on rendered "far" stars. */
    maxFarCount: 3000,
    /**
     * Tile size multiplier over the visible footprint. The field wraps over a
     * square `viewMargin ×` the on-screen footprint, so the wrap boundary sits
     * safely off-screen and stars never visibly pop in/out. 1.0 = exactly the
     * footprint (risky near edges); 1.25 leaves a comfortable margin.
     */
    viewMargin: 1.25,
    /** Y level of the near star layer (below the play plane). */
    nearY: -8,
    /** Y level of the far star layer. */
    farY: -18,
  },

  scenery: {
    /**
     * The active environment THEME, written by applyMapConfig per map (stock
     * = "space"; a map opts into "planet" via MapConfig.environment).
     *  - "space":  deep-space stack — Backdrop layer + Starfield + scenery
     *              Nebulas + CapitalShips (everything as before this field).
     *  - "planet": low-level flight over a landscape — the client skips the
     *              space stack and builds PlanetTerrain instead (knobs in
     *              GameConfig.planet), retinting clearColor + the hemispheric
     *              ground fill from that section. View-only: the sim never
     *              reads it.
     */
    environment: "space" as "space" | "planet",
    capitalShips: {
      /** Number of background capital ships. */
      count: 3,
      /** Approximate Y level (each ship varies slightly). */
      yLevel: -26,
      /** Hull length range (world units). Each ship picks one in this band. */
      lengthMin: 26,
      lengthMax: 38,
    },
    nebulas: {
      /**
       * Number of nebula cloud patches. Pulls the first N entries from the
       * texture/color/position lists in Nebulas.ts (so the unused ones are
       * just parked at the end — bump this to bring them back).
       */
      count: 2,
      /** Y level — pushed deep so the clouds read as distant background. */
      yLevel: -182,
      /**
       * Base opacity. Per-pixel opacity is modulated by the image's own
       * alpha channel (soft feathered edges), so this is the cap, not the
       * average.
       */
      alpha: 0.25,
      /** Visual size of each nebula plane. */
      size: 320,
    },
    /**
     * COMBAT nebulas — gameplay clouds, unlike `nebulas` above (deep
     * background scenery). Each is an alpha-blended painted cloud rendered
     * slightly ABOVE the fighter plane, so ships that fly in are visibly
     * veiled by it — and its X/Z footprint registers as a SensorSystem
     * concealment zone: inside it a ship drops off the opposing radar except
     * at eyeball range (see GameConfig.sensors). Hiding works both ways —
     * enemies use the same clouds against the player's wing.
     */
    combatNebulas: {
      /** Y level of the cloud quads: above the fighters (y=0), under the camera. */
      yLevel: 7,
      /** Opacity cap (the PNG's feathered alpha modulates per-pixel). */
      alpha: 0.6,
      /**
       * The clouds: position as fractions of the arena half-extents (like the
       * background nebulas) + the CONCEALMENT radius in world units. Placed
       * midfield-ish so breaking contact is a route choice, not a spawn camp.
       */
      zones: [
        { xFrac: -0.45, zFrac: 0.05, radius: 55 },
        { xFrac: 0.5, zFrac: 0.4, radius: 48 },
        { xFrac: 0.12, zFrac: -0.45, radius: 60 },
      ] as ReadonlyArray<{ xFrac: number; zFrac: number; radius: number }>,
      /**
       * Visual quad edge = radius × this. The painted cloud feathers out well
       * inside its quad, so >2 keeps the VISIBLE cloud roughly covering the
       * hard sensor footprint. If hiding feels off (concealed while looking
       * outside the cloud, or vice versa) tune this against `radius`.
       */
      visualScale: 2.6,
    },

    /**
     * Deep-space image rendered as a full-screen background Layer (a 2D blit
     * behind the whole scene), not a 3D plane — see Backdrop.ts for why.
     */
    backdrop: {
      /** Master toggle for the backdrop image. */
      enabled: true,
      /** Set by the map at launch. All four images tile on both axes. */
      variant: "purple" as "purple" | "teal" | "amber" | "ice",
      /**
       * Brightness multiplier (0..1) applied to the backdrop blit. Lower =
       * dimmer, so the deep-space image sits behind the gameplay rather than
       * competing with it.
       */
      tint: 0.7,
      /**
       * Subtle parallax for the deep-space backdrop. The backdrop is a 2D
       * Layer with no world position, so it can't move on its own. We pan it
       * by shifting the TEXTURE's uOffset/vOffset by `cameraFocus × factor`
       * each frame (NOT layer.offset — that moves the whole on-screen quad and
       * exposes black behind it). That makes the image drift opposite the
       * ship's motion like an impossibly distant layer — the SLOWEST drift in
       * the scene, behind even the far stars.
       *
       * Keep `parallaxFactor` TINY: too large and the backdrop "sticks" to the
       * ship and reads as a painted dome rotating with you. Set it to 0 for a
       * fully static backdrop (the original behavior).
       */
      parallaxFactor: 0.0011,
      /**
       * How the pan is bounded so the texture edge never becomes visible:
       *
       *   "clamp" — the BOUNDED-ARENA default. The texture is zoomed in by
       *             `parallaxZoom` to leave an off-screen margin, and the pan
       *             is clamped to that margin (CLAMP addressing). No seam, no
       *             wrap, works with ANY image (tileable or not). The cost is a
       *             slight zoom crop of the image edges.
       *   "wrap"  — for an UNBOUNDED arena (or just to avoid the zoom crop).
       *             No zoom; `uOffset/vOffset` grow freely with the camera and
       *             the texture's WRAP addressing tiles it. REQUIRES a
       *             seamless/tileable image or the repeat shows a hard seam.
       *             `parallaxZoom` is ignored in this mode.
       */
      parallaxMode: "wrap" as "clamp" | "wrap",
      /**
       * "clamp" mode only: how far the backdrop texture is zoomed in (fraction)
       * to create pan headroom — also the hard cap on total pan travel, so the
       * image edge can never slide into view. 0.12 = zoom in 12%, giving ±6% of
       * pan room each axis. With `parallaxFactor = 0.0001` the pan hits this cap
       * right at the arena edge (halfWidth 600 × 0.0001 = 0.06 = parallaxZoom/2),
       * so the full image breadth is used across the arena.
       */
      parallaxZoom: 0.12,
    },
  },

  secondaryThrusters: {
    // Nozzle positions in ship-local space (outer shipRoot frame, nose = +Z).
    // Tuned for the spitfire (≈2.38 wide × 1.83 long, centered): nose ≈ +0.9,
    // tail ≈ -0.9, body sides ≈ ±0.55.
    /** Local Z of the reverse/nose thruster (forward of ship centre). */
    noseZ: 0.78,
    /** Absolute local X of the port/starboard strafe thrusters. */
    sideX: 0.55,
    /** Local Z of the strafe thruster nozzles (roughly mid-body). */
    sideZ: 0.0,

    // Mesh dimensions.
    /** Diameter of each nozzle glow sphere. */
    coreDiameter: 0.16,
    /** Length of the jet plume along the ejection axis (world units). */
    plumeLength: 1.05,
    /** Width / thickness of the plume ellipsoid (world units). */
    plumeWidth: 0.12,

    // Animation rates (per-second exponential).
    /** How fast a nozzle fades IN on input. Snappy — matches button press. */
    fadeInRate: 18,
    /** How fast a nozzle tapers OUT after input releases. Slow = lingering gas. */
    fadeOutRate: 4,

    // Visual.
    /** Peak trail/sphere opacity. Intentionally dim vs the main engine. */
    maxAlpha: 0.65,
    /**
     * Emissive colour. Cool blue-white (≈ compressed RCS gas) vs the hot
     * orange of the main engine. Blue component > 1 so the GlowLayer blooms
     * it into a soft halo without making it feel neon.
     */
    color: { r: 0.35, g: 0.58, b: 1.1 },
  },

  engineGlow: {
    /**
     * FALLBACK nozzle positions (ship OUTER-root frame: +x = starboard, +z =
     * forward, so aft is negative z), one glow core + trail per entry. This is
     * only used when a ship provides no thruster positions of its own: the
     * player's spitfire supplies them from its `thruster.*` model markers, and
     * GLB enemies derive theirs from the mesh bounds (Game.rearEmitters). So
     * this is just a generic single center-rear glow for a marker-less /
     * procedural fallback ship.
     */
    emitters: [
      { x: 0, y: 0, z: -0.9 },
    ] as ReadonlyArray<{ x: number; y: number; z: number }>,
    /** Diameter of each glow core sphere. */
    coreDiameter: 0.28,
    /** Trail tube diameter. */
    trailDiameter: 0.22,
    /** Number of trail segments — longer = smoother but more vertices. */
    trailLength: 40,
    /** How fast the glow intensity catches up to the target thrust state. */
    responseRate: 12,
    /** How fast the exhaust trail fades IN when thrust starts. Snappy so the
     * streak appears promptly on burn. */
    trailFadeInRate: 14,
    /** How fast the exhaust trail tapers OUT when thrust is released. Lower
     * than fade-in so the line lingers and trails off instead of snapping
     * away. */
    trailFadeOutRate: 3.5,
  },

  /**
   * Own-ship engine tint (client view only): the ship YOU are flying burns a
   * distinct exhaust color so you can re-acquire yourself at a glance in a
   * furball (owner ask 2026-07-05; owner picked the tint over a hull-ring
   * marker). Purely a depiction — offline it lands on the player's
   * EngineGlow, online on the `myKey` view's; nothing rides the wire.
   * Teal on purpose: every other burn in the game is ember-to-orange, RCS
   * plumes are blue-white, and the faction laser palettes are pink/blue vs
   * crimson/green — nothing else on the field burns this color.
   */
  ownShipTint: {
    /** Idle/coasting exhaust color (dim — mirrors the standard ember). */
    idle: { r: 0.08, g: 0.3, b: 0.26 },
    /** Full-burn exhaust color. Components > 1 bloom via the GlowLayer,
     * matching the standard hot orange's punch. */
    hot: { r: 0.45, g: 1.75, b: 1.45 },
  },

  /**
   * Ship nameplates (client view only): plain-DOM callsign labels projected
   * under the ships each frame. Friendlies always show; enemies only while
   * they're YOUR current missile-lock target (furball text clutter is the
   * failure mode this avoids); your own ship never does (the own-ship engine
   * tint is your cue). Human pilots wear their typed name, AI seats their
   * generated scheme (Callsigns.ts) — styled visibly differently per the
   * honesty rule. Works offline and online.
   */
  nameplates: {
    /** Screen-space gap (px) between the ship's projected position and the
     * top of its label. Positive = below the ship. */
    offsetPx: 34,
    /** Camera zoom factor (see camera.minZoom/maxZoom) where the labels
     * start fading out — pulled back past this, text is clutter. */
    zoomFadeStart: 1.7,
    /** Camera zoom factor where the labels are fully gone. */
    zoomFadeEnd: 2.3,
    /** Peak label opacity (friendly plates; the CSS dims AI/enemy further). */
    maxAlpha: 0.85,
  },

  /**
   * Scene lighting for the non-emissive surfaces — ship hulls, the motherships,
   * asteroids. (Emissive things — lasers, engines, the backdrop/nebulas — ignore
   * lights and are governed by their own emissive color + the GlowLayer.)
   *
   * These are tuned ALONGSIDE postProcess.exposure: the post pipeline pulls the
   * whole frame down to keep the background dark, so the lights are pushed up to
   * compensate, keeping the lit objects (the mothership especially) bright. If a
   * ship/mothership reads too dark, raise the intensities here — NOT the exposure
   * (that re-brightens the background you darkened).
   */
  lighting: {
    /** Hemispheric ambient fill — the base wash on every surface. */
    hemiIntensity: 1.1,
    /** Sky-side fill color (lights surfaces facing up). */
    hemiSky: { r: 0.6, g: 0.7, b: 0.95 },
    /** Ground-side fill color (lights surfaces facing down). Cool + dim. */
    hemiGround: { r: 0.05, g: 0.05, b: 0.12 },
    /** Key directional "sun" — the main shaping light + shadows/highlights. */
    sunIntensity: 1.45,
    /** Sun travel direction (it points roughly straight down for the top view). */
    sunDirection: { x: -0.4, y: -1, z: 0.2 },
    /** Warm sun color. */
    sunColor: { r: 1, g: 0.95, b: 0.85 },
    /**
     * IBL reflection strength for PBR (metallic) GLB ships — they're rendered
     * almost entirely by what they reflect, so this is effectively their
     * brightness. Raised with the lights so metals don't go flat under exposure.
     */
    environmentIntensity: 1.15,
  },

  glow: {
    /** Overall bloom strength. 0.5 = subtle, 1.0 = vivid, 1.5+ = neon. */
    intensity: 0.75,
    /** Bloom blur radius. Bigger = softer/wider haloes. */
    blurKernelSize: 32,
    /** GlowLayer internal texture scale. 0.5 = half-res = faster. */
    mainTextureRatio: 0.5,
  },

  /**
   * Splash-screen ship preview (ShipPreview.ts) — the slowly rotating "hangar"
   * model on the loadout menu, plus the one-frame ship-card thumbnails. Runs
   * its own small Babylon engine/scene, lit hotter than the game scene (no
   * exposure-pulling post pipeline here) so the PBR hulls read against the
   * dark UI panel.
   */
  shipPreview: {
    /** Camera polar angle (rad) — ~1.1 looks slightly down on the deck. */
    cameraBeta: 1.12,
    /** Camera distance = model bounding diagonal × this. */
    radiusFactor: 1.05,
    /** Idle turntable spin (rad/sec). */
    idleRotationSpeed: 0.45,
    /** Fixed 3/4 pose used for the ship-card thumbnails (rad). */
    thumbnailYaw: -0.7,
    /** Hemispheric ambient fill. */
    hemiIntensity: 1.15,
    /** Key directional light (the hangar "worklight"). */
    keyIntensity: 1.6,
    /** Cool rim/back light — the soft glow behind the hull. */
    rimIntensity: 0.9,
    /** IBL strength for the PBR metal hulls (they're mostly reflection). */
    environmentIntensity: 0.9,
  },

  /**
   * Full-screen post-processing (DefaultRenderingPipeline). This is a SEPARATE
   * pass from the GlowLayer above: the GlowLayer blooms individual emissive
   * meshes; this pipeline tone-maps and antialiases the final composited frame.
   *
   * ACES tone mapping is the point. Without it the >1.0 emissive colors that
   * lasers/engines/explosions use clip straight to flat white; ACES rolls the
   * highlights off filmically so a hot bolt keeps its colored core. FXAA then
   * smooths the low-poly hull and wireframe-grid edges on the composited image.
   *
   * Caveat ACES introduces: its S-curve also LIFTS shadows/midtones, which
   * brightens the (previously near-black) backdrop + nebulas and eats the
   * foreground/background contrast — the fighters start to blend into the lit
   * background. exposure (down), contrast (up), and the vignette below exist to
   * pull that separation back: darken the frame globally + at the edges while
   * the rolled-off lasers/engines stay hot.
   */
  postProcess: {
    /** Master switch for the whole pipeline (cheap escape hatch if it misbehaves). */
    enabled: true,
    /** ACES filmic tone mapping — tames the emissive highlight clipping. */
    toneMapping: true,
    /**
     * Scene exposure feeding the tone-mapper. 1.0 = neutral. Set BELOW 1 to pull
     * the ACES-lifted background back down toward black: midtones darken roughly
     * linearly while the highlight rolloff keeps lasers/engines hot, so this buys
     * foreground/background separation without dimming the bolts. Raise to push
     * more of the image into the rolloff.
     */
    exposure: 0.7,
    /**
     * Tonal contrast (1.0 = neutral). Slightly >1 deepens the shadows ACES
     * lifted — re-darkens the empty space around the fighters so they pop.
     */
    contrast: 1.15,
    /** Fast-approximate antialiasing on the final frame. */
    fxaa: true,
    /**
     * Edge darkening. The brightest nebulas sit at the frame perimeter, so a
     * gentle black multiply vignette both knocks those down and frames the
     * dogfight in the center. Disable for a flat, evenly-lit frame.
     */
    vignette: true,
    /** Vignette strength. Higher = darker/wider corners. ~2-3 reads as subtle. */
    vignetteWeight: 2.0,
  },

  /**
   * Per-model orientation + scale correction for imported GLBs, keyed by
   * filename in /public/models/. AssetLoader applies these to the inner model
   * root (the two-tier root pattern) so each ship's nose points along local
   * +Z at a size consistent with the fleet. Rotations are RADIANS.
   *
   * A model not listed here loads at identity (rotation 0, scale 1).
   *
   * HOW TO TUNE: see the header comment in AssetLoader.ts — open the Inspector
   * (`I`), select the inner model root, dial rotation/scaling until the nose
   * points "north" at the right size, then copy the values here (Inspector
   * shows DEGREES; multiply by π/180 for these RADIAN fields).
   */
  shipModels: {
    // Novari Wraith Mk II (Blender source: art/wraith.blend), authored
    // nose-along-Blender--Y so +Y-up export lands nose-+Z in Babylon.
    // Native length ~7.7u / span ~7.1u → fleet scale ~2.2u.
    "wraith.glb": { rotX: 0, rotY: 0, rotZ: 0, scale: 0.28 },
    // Commonwealth Spitfire Mk II (Blender source: art/spitfire.blend).
    // Authored nose-along-Blender-+Y to preserve the legacy model correction:
    // the glTF RHS→LHS Z-flip leaves it nose-aft, then rotY = π turns it
    // nose-forward. Native length ~3.85u / span ~4.1u → fleet footprint ~3u.
    "spitfire.glb": { rotX: 0, rotY: Math.PI, rotZ: 0, scale: 0.7 },
    // Breaker heavy gunship (Blender source: art/breaker.blend). Authored
    // nose-along-Blender--Y so the +Y-up glTF export lands nose-+Z in Babylon
    // — no rotation correction. ~9.3u long native → ~3.3u at fleet scale,
    // deliberately twice the Spitfire's footprint.
    "breaker.glb": { rotX: 0, rotY: 0, rotZ: 0, scale: 0.35 },
    // Reaver heavy gunship (Blender source: art/reaver.blend). Same fighter
    // convention as the breaker (nose-along-Blender--Y, +Y-up export) so no
    // rotation correction. ~9.1u long / 12.1u blade span native → ~3.2u long
    // at fleet scale, the widest fighter silhouette in the game.
    "reaver.glb": { rotX: 0, rotY: 0, rotZ: 0, scale: 0.35 },
  } as Record<string, { rotX: number; rotY: number; rotZ: number; scale: number }>,

  combat: {
    /**
     * FALLBACK hit radius for ship vs. laser tests (units) — used only when a
     * Ship is built without a type (each shipTypes entry carries its own).
     */
    shipHitRadius: 1.2,
    /**
     * FALLBACK damage per laser hit — per-bolt damage normally comes from the
     * firing ship's type (shipTypes[*].laserDamage).
     */
    laserDamage: 20,

    // NOTE: ship HP is PER SHIP TYPE — see shipTypes[*].maxHp.

    /**
     * Delay before a dead player ship comes back. Deliberately LONG (was
     * 1.5s): a death should bench you — kills need to buy the winning side
     * real time on the board. The T1 "fasterRespawn" station upgrade (×0.6)
     * and the hangar-destroyed penalty (×2.5) scale off this base, so both
     * only read as meaningful against a base worth scaling.
     */
    playerRespawnDelayMs: 20000,
    /** Delay before a dead AI ship (either faction) comes back — matched to
     * the player's: fleet battles are symmetric, and a faster-returning AI
     * fleet would erase the player's kill advantage while they sit out. */
    enemyRespawnDelayMs: 20000,
  },

  /**
   * Match scoreboard — the end-of-game leaderboard (every pilot ranked by
   * kills) and the multiplayer running-tally panel.
   */
  scoreboard: {
    /**
     * Max rows on the always-visible MP panel (the local pilot's row is
     * force-included if it falls below the cut). The end-of-game board
     * always shows everyone.
     */
    panelMaxRows: 8,
  },

  /**
   * Jump drive + carrier resupply (docs/JUMP-DRIVE-AND-RESUPPLY.md). Cannon
   * MAGAZINES are per ship type (shipTypes[*].cannonAmmo); the knobs here are
   * the shared jump-drive and service-bubble tuning. Starter values — owner
   * tunes later, these are not final balance.
   */
  jump: {
    /**
     * Spool-up before the teleport fires (ms). Matched 1:1 to the
     * jump-drive.mp3 build-up so the audio IS the audible countdown. You can
     * fly/fight/maneuver freely while spooling; enemy fire can't interrupt it.
     */
    spoolMs: 6000,
    /**
     * Drive recharge after EITHER a completed jump OR a cancel (ms). Gates
     * re-arming — stops chain-jumping and makes a cancel cost something (no
     * fake-jump baiting). Key is inert while cooling down.
     */
    cooldownMs: 12000,
    /**
     * Final commit window (ms before fire) during which a cancel is refused
     * ("coordinates locked"). 0 disables the flourish.
     */
    commitMs: 1000,
    /** Camera trauma kick when the player's jump fires (the "whoosh out" punch). */
    arrivalTrauma: 0.35,
    /**
     * Free space (world units) required between a jump-arrival point and the
     * nearest hull collider face. The raw launch-bay staging coordinate sits
     * INSIDE the carrier's solid hull boxes (that's fine for catapult launches,
     * which suspend the keep-out), but a jump arrival has no launch sequence —
     * teleporting there wedged the ship between overlapping colliders (the
     * Choirship's bay housing + nacelle nose ping-ponged it forever). So
     * Mothership.getJumpArrivalPosition pushes the arrival outboard of the bay
     * until it clears every hull box by this margin. Must comfortably exceed
     * the largest fighter hitRadius (~1.9) and stay small enough that the
     * arrival remains inside the service bubble (service.radius around the bay).
     */
    arrivalClearance: 6,

    /**
     * AI jump-out doctrine (AIController). A pilot rolls its OWN thresholds
     * ONCE at spawn from the seeded sim RNG (never Math.random()), so a fleet
     * never bugs out in unison — some pilots timid, some berserkers. A single
     * 0..1 "caution" trait drives both the HP threshold and the survival-spool
     * personality (flee vs. blaze of glory). Starter values — owner tunes.
     */
    doctrine: {
      /** HP-fraction jump trigger at caution=0 (berserker waits until ~20%). */
      hpFracMin: 0.2,
      /** HP-fraction jump trigger at caution=1 (timid bugs out by ~45%). */
      hpFracMax: 0.45,
      /**
       * Cannon-ammo-fraction trigger (late is fine — low ammo doesn't kill you
       * during the no-interrupt spool; out of ammo = defenseless, so go home).
       */
      ammoFrac: 0.1,
      /** Retreat latch RELEASES once serviced back up to this HP fraction. */
      recoverHpFrac: 0.85,
      /** …and this cannon-ammo fraction (so an ammo retreat actually rearms). */
      recoverAmmoFrac: 0.6,
      /**
       * Range split: a ship needing service that's CLOSER than this to home
       * flies in & docks (cheap, no telegraph); farther, it jumps. Mirrors
       * optimal player play.
       */
      dockRange: 260,
      /**
       * caution ≥ this → FLEE during a survival spool (full throttle for open
       * space, biased home, fire only opportunistically); below → blaze of
       * glory (keep pressing the attack while the drive charges).
       */
      fleeCautionThreshold: 0.5,
      /** How hard a fleeing ship biases toward home vs. straight away (0..1). */
      homeFleeBias: 0.5,
      /** A detected, spooling opponent within this range is pressed ("kill the runner"). */
      finishRunnerRange: 400,
    },
  },

  /**
   * Carrier service bubble — ONE service (repair HP + refill cannon/missile
   * ammo), reached by flying in & docking OR by jumping home. Loiter (slow
   * down) inside a generous proximity bubble around your carrier's bow/bays
   * and everything refills OVER TIME — not instant, not precise docking. The
   * bow faces the enemy, so the bubble sits on the contested front.
   */
  service: {
    /**
     * Radius (world units) of the service bubble around each launch bay's
     * staging point. Forgiving (no precise alignment) but tight enough that you
     * have to nuzzle up to the bow/bays — the carrier hull is ~280 units long,
     * so this should keep "docked" reading as "right at the carrier", not
     * "anywhere in the neighborhood".
     */
    radius: 40,
    /**
     * Loiter gate: a ship faster than this (units/sec) is strafing past, not
     * docking, and gets no service. Forces a real slow-down decision.
     */
    loiterMaxSpeed: 7,
    /** HP healed per second while servicing. */
    healPerSec: 30,
    /** Cannon rounds refilled per second while servicing. */
    cannonRefillPerSec: 140,
    /** Missiles refilled per second while servicing. */
    missileRefillPerSec: 4,
  },

  /**
   * Jump-FX (view only — the BSG "FTL crack"). A white flash + an expanding
   * shockwave ring play at BOTH the departure point and the arrival point of a
   * jump (so it reads whether you watch a ship leave or appear). Spawned off
   * the jumpFired SimEvent; never touches the sim. (JumpFlashSystem.)
   */
  jumpFx: {
    /** Lifetime (ms) of the central flash "pop". */
    durationMs: 420,
    /** Flash sphere base radius (world units) before the peak scale-up. */
    flashRadius: 4,
    /** Flash peaks at this × base radius, then collapses (kept modest — the
     *  shockwave is carried by the ripple distortion below, not a bright ball). */
    flashPeakScale: 2.4,
    /** Cool flash tint (>1 so a small core still punches through the bloom). */
    flashColor: { r: 1.4, g: 1.7, b: 2.2 },

    /**
     * Shockwave RIPPLE — a screen-space refraction post-process (JumpRipple),
     * not a mesh. A wavefront expands from the jump point and the area BEHIND
     * it ripples and settles like a pond (it displaces the rendered scene, so
     * stars/ships warp through it). Tuning is in aspect-corrected screen UV
     * (center = 0.5,0.5; ~1.1 reaches the corners).
     */
    ripple: {
      /** How long one ripple expands + settles (ms). Outlives the flash. */
      durationMs: 850,
      /** Wavefront radius at end of life (UV; ~1.1 covers the screen). */
      maxRadius: 1.15,
      /** Peak UV displacement (refraction strength) — fades over life. */
      strength: 0.022,
      /** Wavefront band thickness (UV) — the sharp leading edge. */
      width: 0.04,
      /** Ring density of the trailing pond ripples behind the front. */
      frequency: 34,
      /** How far behind the front (UV) the trailing ripples reach. */
      trailLength: 0.4,
      /** Subtle cool brightening right at the leading edge (0 = none). */
      highlight: 0.35,
    },

    /**
     * Ship GHOST at both ends of a jump (JumpGhost/JumpGhostSystem): a frozen
     * spectral clone of the hull. Departure: it stretches into a light streak
     * along the ship's heading and dissolves — the real ship relocates on the
     * teleport frame, the ghost is what the eye follows out. Arrival: the
     * same streak plays in reverse, condensing onto the materializing ship.
     */
    ghost: {
      /** Lifetime of one ghost (ms) — outlives the flash so the smear lingers. */
      durationMs: 700,
      /** Peak forward-axis stretch (× hull length) at full smear. */
      stretch: 6,
      /** How far the smear slides along the heading over its life (world units). */
      slide: 24,
      /** Ghost opacity at the solid end of the animation (additive blend). */
      peakAlpha: 0.6,
      /** Spectral tint (drives emissive through additive blend + bloom). */
      color: { r: 0.55, g: 0.85, b: 1.35 },
      /**
       * ONLINE ONLY: how recently (ms) a jumper must have been depicted for
       * its ghosts to spawn. The jumpFired event plays back an interpolation
       * delay after the state patch, and a jump home usually exits our sensor
       * picture on that very patch — the absence sweep hides the view before
       * the event fires. This window keeps the ghosts for a ship we were just
       * watching while still skipping one that was never (recently) depicted.
       */
      depictedGraceMs: 1000,
    },
  },

  /**
   * Carrier shield VIEW FX (client-only): the impact flash when a shot lands
   * on a shielded carrier (ShieldHitFlashSystem) — the ONLY in-field shield
   * cue, deliberately subtle. Sim truth (the graduated station-powered hull
   * damage factor) lives in `stations.shield` / Mothership.stationShieldFactor.
   */
  shieldFx: {
    /**
     * Impact flash on a SHIELDED carrier hull: a faction-tinted translucent
     * splash at the hit point, layered over the normal spark — the "the
     * shield ate most of that" read. Gone once station power is lost.
     */
    hitFlash: {
      /**
       * Splash tint per DEFENDING faction (the same identity palette as
       * engine exhaust: Commonwealth blue, Novari red). Components >1 give
       * the translucent splash presence without GlowLayer bloom (the system
       * is deliberately not glow-registered — it must read softer than the
       * hot orange sparks).
       */
      color: {
        humans: { r: 0.5, g: 1.0, b: 2.0 },
        machines: { r: 2.0, g: 0.45, b: 0.3 },
      } as Record<
        import("./Faction").Faction,
        { r: number; g: number; b: number }
      >,
      /** Flash sphere radius (world units) at full size. */
      radius: 7,
      /** Spawn scale as a fraction of full size (grows to 1 over life). */
      startScale: 0.55,
      durationMs: 240,
      /** Alpha at spawn, fading to 0 over the lifetime. */
      peakAlpha: 0.45,
      /** Emissive multiplier on the faction color above. */
      intensity: 1.4,
      /** Concurrent-flash cap — a fleet strafing a carrier is many hits/sec;
       *  extra hits beyond this are dropped, not queued. */
      maxActive: 16,
    },
  },

  /**
   * Ion-storm VIEW tuning (client-only): the storm clouds' electric tint +
   * interior lightning flicker (StormClouds) and the procedural bolt flashes
   * (LightningSystem). Sim truth (zones, damage) lives in `storms`.
   */
  stormFx: {
    /** Y level of the cloud quads: above the fighters, like combat nebulas. */
    yLevel: 7,
    /** Opacity cap of the cloud quad (the PNG's feathered alpha modulates). */
    alpha: 0.55,
    /** Visual quad edge = zone radius × this (see combatNebulas.visualScale). */
    visualScale: 2.6,
    /**
     * Cloud tint (emissiveColor — the texture only carries shape, gotcha #9).
     * Electric blue-cyan, deliberately far from the stealth nebulas'
     * violet/magenta band so "hurts" and "hides" never read alike.
     */
    cloudColor: { r: 0.16, g: 0.5, b: 0.68 },
    /** Ambient interior shimmer: emissive intensity wanders ±this fraction. */
    shimmerAmplitude: 0.22,
    /** Emissive intensity spike when a bolt cracks inside the cloud (added on
     *  top of the ambient 1.0, then decays — lightning lighting the cloud). */
    popBoost: 1.5,
    /** Exponential decay rate (1/sec) of the pop back to ambient shimmer. */
    popDecayRate: 6,
    /** Procedural lightning bolts (LightningSystem). */
    bolt: {
      /** Seconds between ambient in-cloud bolts, rolled per zone in [min, max]. */
      ambientIntervalMinSec: 1.2,
      ambientIntervalMaxSec: 3.2,
      /** Bolt lifetime (ms): full-bright flash, then a fast fade-out. */
      durationMs: 150,
      /** Ribbon width (world units) of the bolt core. */
      width: 1.1,
      /** Interior polyline points — more = crinklier bolt. */
      segments: 6,
      /** Sideways jitter per point, as a fraction of the bolt's length. */
      jaggedness: 0.24,
      /** Emissive tint (>1 punches through the bloom, like jumpFx.flashColor). */
      color: { r: 1.5, g: 1.9, b: 2.6 },
    },
  },

  /**
   * Which catalog ships each faction fields: fighter first, then gunship.
   * The loadout menu offers exactly this list for the chosen side, and saved
   * loadouts are validated against it (see Loadout.ts).
   */
  factionShips: {
    humans: ["spitfire", "breaker"],
    machines: ["wraith", "reaver"],
  } as Record<Faction, ReadonlyArray<ShipTypeId>>,

  /**
   * Per-faction fleet defaults. The AI opposition flies the fleet of whichever
   * faction the player did NOT pick on the loadout menu (the player's own side
   * fields the player + their wingmen instead — see player.wingmen).
   *
   * `fleet` is the COMPOSITION: how many of each catalog type
   * (GameConfig.shipTypes) launch. Entries spawn in order, so the strike ships
   * (below) are drawn from the first entries. Mix types freely. Each type's
   * GLB is loaded once and cloned per fighter; a type with `model: null` gets
   * the procedural faction-themed FighterMesh instead.
   *
   * `strikeCount`: how many fighters (counted across the whole fleet, in spawn
   * order) fly a "strike" order — pressing the player's mothership and firing
   * on it — instead of the default "patrol" (which only wanders toward the
   * carrier and dogfights your fighters). This is what actually threatens the
   * win/lose objective. The rest patrol/escort. Set 0 for a fleet that never
   * attacks the carrier.
   */
  fleets: {
    humans: {
      // Breakers FIRST so strikeCount's strike orders land on the heavies.
      fleet: [
        { type: "breaker", count: 2 },
        { type: "spitfire", count: 5 },
      ],
      strikeCount: 2,
    },
    machines: {
      // Reavers FIRST so strikeCount's strike orders land on the heavies —
      // they press the player's mothership while the wraith swarm escorts.
      fleet: [
        { type: "reaver", count: 2 },
        { type: "wraith", count: 5 },
      ],
      strikeCount: 2,
    },
  } as Record<
    Faction,
    {
      fleet: ReadonlyArray<{ type: ShipTypeId; count: number }>;
      strikeCount: number;
    }
  >,

  /**
   * FleetCommander doctrine knobs — the ENEMY fleet's runtime re-tasking
   * (the player's own wing keeps its static configured orders). See
   * FleetCommander.ts for the full doctrine; roles split strikers (the first
   * `fleets.*.strikeCount` ships) / escorts / a dynamic pool.
   */
  commander: {
    /** Seconds between command re-evaluations. */
    thinkIntervalSec: 2,
    /** Ships (after the strikers, in spawn order) flying "cover" on the lead striker. */
    escortCount: 2,
    /** Max pool ships scrambled to "defend" while the carrier is threatened. */
    defendCount: 2,
    /**
     * A contact this close to the home carrier (on the fleet's own sensor
     * picture) trips the defense scramble. Hull damage since the last think
     * trips it too, regardless of contacts.
     */
    defendAlertRadius: 240,
    /** Thinks the scramble persists after the last alert (4 × 2s = 8s calm-down). */
    defendHoldThinks: 4,
    /** Max pool ships sent to "hunt" while any contact (fresh or ghost) exists. */
    huntCount: 2,
    /**
     * Max pool ships tasked to "capture" stations the fleet doesn't own
     * (strategic layer M2). Sits BELOW the defense scramble in priority and
     * ABOVE hunt — losing the carrier outranks losing a station. 0 = the
     * commander ignores stations entirely. Only bites on maps that place
     * stations.
     */
    captureCount: 2,
  },

  /**
   * Shared AI piloting tuning, read by `AIController` for BOTH sides' computer
   * fighters: the machine fighters AND the player's human wingmen (Phase 5).
   * These are *decision* knobs (when to engage, when to fire, how to wander) —
   * the *movement* profile a fighter flies with (thrust/maxSpeed/muzzles)
   * comes from its ship type in the catalog (GameConfig.shipTypes).
   */
  ai: {
    /**
     * --- Asteroid avoidance (every order, every frame) ---
     * A pilot scans `avoidLookahead` units ahead along its intended heading;
     * if a rock's collision circle (plus the ship's radius plus avoidMargin)
     * straddles that path, the pilot steers for the tangent that clears the
     * rock on the side it's already offset toward, then resumes its order.
     */
    /** How far ahead (world units) a pilot looks for rocks on its path. */
    avoidLookahead: 55,
    /** Extra clearance (units) beyond ship + rock radii when passing a rock. */
    avoidMargin: 6,
    /**
     * How long (seconds) the chosen dodge SIDE stays latched after the last
     * frame a threat was seen. Re-choosing the side every frame flips the
     * tangent left/right whenever the pilot is aimed near an obstacle's
     * center (the signed lateral offset hovers at zero) — the visible
     * full-rate nose wag. While the latch holds, every threat is passed on
     * the same side, so a dodge is one smooth arc; after this long with no
     * threat the next dodge re-picks the cheaper side.
     */
    avoidSideHoldSec: 0.5,
    /**
     * Longest CONTINUOUS time a pilot may spend dodging before avoidance is
     * forced to stand down for avoidRefractorySec. A dodge normally ends
     * when the rock falls behind the ship — but a carrier hull is a ROW of
     * big avoidance circles, so a striker working close to one can renew its
     * dodge slice-by-slice forever, never nosing onto the hull to actually
     * shoot (the AI-vs-AI battle stalls: fighters die, carriers don't). The
     * cap turns that permanent capture into a rhythm: arc off for up to this
     * long, then get a firing window. Open-field rock dodges rarely hit the
     * cap (a pass at cruise clears in about a second). Tuned together with
     * avoidRefractorySec against the headless battle: 2.0/0.75 starved
     * carrier-strike DPS enough to stall the AI-vs-AI match; 1.5/1.25 keeps
     * strike pressure near the old level while staying wag-free.
     */
    avoidCommitMaxSec: 1.5,
    /**
     * Avoidance stand-down after a maxed-out dodge (seconds): the pilot
     * flies its ORDER (e.g. noses onto the carrier hull and fires) with the
     * threat scan suppressed, then avoidance re-arms and pushes it back out.
     * Physical keep-outs still protect it from actually ramming anything.
     * (See avoidCommitMaxSec for how the pair was tuned.)
     */
    avoidRefractorySec: 1.25,

    /**
     * Range at which a fighter stops wandering and turns toward a target.
     * Sized against the SENSOR picture, not gun range: fighters track
     * contacts out to sensors.shipRange (220), and a patrol pilot should
     * prosecute a contact its own radar shows instead of flying past it
     * (the old 35 was knife-fight scale — pilots ignored enemies their
     * faction had tracked for a minute, which read as aimless meandering).
     * Keep below shipRange so breaking radar contact still breaks pursuit.
     */
    engagementRange: 140,
    /** Range below which a fighter will fire when its cone is on target. */
    fireRange: 26,
    /** Half-angle of the fire cone (rad). 0.22 ≈ 12.6°. */
    fireConeAngle: 0.22,
    /**
     * Strike order: open fire on the enemy carrier from this far off its hull
     * SURFACE (the nearest point on any hull-section rectangle, not the
     * carrier center). Set just above avoidLookahead so a striker starts
     * shooting on approach right before the avoidance pass peels it into a
     * strafing run along the hull — it never has to (and can't) enter the
     * hull to shoot.
     */
    carrierFireStandoff: 60,

    // --- Stalemate breaker (the anti-"looping battle" doctrine) ---
    // Two pure-pursuit pilots with matched turn rates settle into a stable
    // mutual orbit: each steers straight at the other, each nose trails the
    // target by ~90°, nobody ever gets inside the fire cone, and the fight
    // circles forever. Every pilot therefore watches its own pursuit: steering
    // at a fighter contact inside stalemateRange with the nose still outside
    // the fire cone and the range barely changing (|range rate| under
    // stalemateClosureMax units/sec) accumulates "orbit time"; after roughly
    // stalemateTriggerSec of it (jittered per pilot so a locked pair doesn't
    // break in perfect sync) the pilot breaks the loop with a RANDOM maneuver
    // held for stalemateBreakMinSec..stalemateBreakMaxSec:
    //   - throttle CHOP (50%): coast while still turning — bleeding speed
    //     tightens the turn circle, so the nose finally swings onto the target;
    //   - VEER (50%): keep thrusting but steer stalemateVeerAngle off the
    //     pursuit heading to a random side, exiting the circle to re-engage
    //     from fresh geometry.
    /** Only pursuits inside this range (world units) can count as an orbit. */
    stalemateRange: 45,
    /** |range rate| (units/sec) below which the pursuit is "not closing". */
    stalemateClosureMax: 6,
    /** Sustained orbit seconds before a pilot breaks (±20% per-pilot jitter). */
    stalemateTriggerSec: 3,
    /** Shortest break-maneuver hold (seconds). */
    stalemateBreakMinSec: 1.2,
    /** Longest break-maneuver hold (seconds). */
    stalemateBreakMaxSec: 2.4,
    /** Veer maneuver: offset (rad) held off the pursuit heading. 1.9 ≈ 109°. */
    stalemateVeerAngle: 1.9,

    // --- Missiles (AI launch doctrine) ---
    // Any AI pilot whose ship type carries a rack (shipTypes[*].missileAmmo
    // > 0) uses it, gated so the limited ammo is SPENT WELL, not dumped:
    //   1. FRESH track only — the pilot launches at a contact its faction's
    //      sensors are tracking RIGHT NOW. Ghosts (last-known positions) and
    //      concealed ships never draw a missile; same rule that denies the
    //      player a lock on a hidden ship.
    //   2. Launch envelope — target between missileMinRange (closer than
    //      this, the guns already do the job; don't waste a seeker on a
    //      knife fight) and missileMaxRange (further out, a juking target
    //      can outlast the motor), inside missileLaunchConeAngle of the
    //      nose so the seeker starts with the target in its basket.
    //   3. Clear line of fire — no asteroid between pilot and target
    //      (missiles detonate on rocks; firing into one is a wasted round).
    //   4. Pacing — at most one launch per missileCooldownSec (jittered
    //      per-pilot), so a rack lasts a fight and a fleet doesn't volley
    //      in sync. Ship.tryFireMissile's own short cooldown still applies.
    // Strike-order pilots additionally ripple BALLISTIC missiles into the
    // enemy carrier's hull from inside the same envelope (no lock needed —
    // the hull doesn't dodge).
    /** Closest range (world units) at which an AI pilot fires a missile. */
    missileMinRange: 25,
    /** Furthest range (world units) at which an AI pilot fires a missile. */
    missileMaxRange: 110,
    /** Half-angle (rad) of the AI launch cone around the nose. 0.3 ≈ 17°. */
    missileLaunchConeAngle: 0.3,
    /** Minimum seconds between one pilot's missile launches (±20% jitter). */
    missileCooldownSec: 7,

    /** How often the wander heading gets nudged (seconds). */
    wanderRetargetSec: 1.4,
    /** Magnitude of a wander nudge (radians). */
    wanderJitter: 0.9,
    /**
     * Bias strength (0..1) pulling an idle fighter's wander heading toward its
     * leash anchor (see AIController — the anchor is role-specific). Now that
     * the arena is unbounded, this is what keeps fighters pressing the front
     * line instead of drifting off into empty space.
     */
    leashBias: 0.35,
    /**
     * Distance (world units) from the leash anchor at which the bias reaches
     * full strength. Inside it fighters roam freely; beyond it the pull ramps
     * up to leashBias so they turn back toward the fight. Sized to span the
     * ~700-unit gap between a fighter at world center and its anchor.
     */
    leashRadius: 700,

    // --- Formation (used by player wingmen flying "cover"/"formation") ---
    // A wingman flies its slot like a real pilot, following the leader's PATH
    // rather than copying its facing. Each frame it works out the velocity it
    // needs — the leader's velocity plus a speed-capped approach toward the slot
    // — then points its nose along that velocity and thrusts toward it, trimming
    // cross-track error with strafe. Because it steers by where it needs to GO
    // (not by the leader's nose), a turn the leader makes without changing course
    // doesn't drag the wing around; it only banks when the leader's actual travel
    // direction shifts. The approach is SPEED-CAPPED so the (weak) reverse
    // thruster can still brake it before it overshoots the slot.
    /** Approach speed per unit of slot offset (1/sec). Higher = snappier closing. */
    formationPosGain: 1.0,
    /**
     * Cap on the approach speed toward the slot (units/sec), ON TOP of matching
     * the leader's velocity. Keep it at/under what the reverse thruster can brake
     * (reverseThrust ≈ 18) or the wingman overshoots the slot and circles back.
     */
    formationApproachSpeed: 16,
    /**
     * Velocity-error RELEASE band (units/sec) — the lower edge of the
     * station-keeping Schmitt trigger. Once a jet is firing it keeps firing
     * until the error falls back under this; below it the wingman coasts. Pair
     * with formationVelEngageBand (the upper edge that must be crossed to light
     * a jet from rest) — the gap between the two is the anti-chatter hysteresis.
     */
    formationVelDeadband: 0.5,
    /**
     * Velocity-error ENGAGE band (units/sec) — the upper edge of the
     * station-keeping Schmitt trigger: a thruster won't light until the velocity
     * error exceeds this.
     *
     * MUST BE THIN now that wingmen carry NO drag. With drag, a wide band hid the
     * constant drag-fighting; without drag the band has the opposite effect — any
     * velocity error smaller than the band is left UNCORRECTED, and with nothing
     * to damp it the wingman drifts off its slot until the error finally grows
     * past the band, then the jet slams on and overshoots. That undamped cycle is
     * a slow back-and-forth WEAVE across the slot. A thin band nulls small
     * disturbances immediately, before they can grow into a weave; and because
     * there's no drag to fight, a wingman that's truly settled still sits with its
     * jets dark (its velocity error stays ~0, well inside the band). Keep it just
     * a hair above the release band — wide enough to avoid chatter, no wider.
     */
    formationVelEngageBand: 1.5,
    /**
     * Speed (units/sec) below which the desired-velocity direction is treated as
     * ill-defined and the wingman just holds its current heading instead of
     * steering by it. Without this floor, a wingman parked behind a near-
     * stationary leader would chase the noise in a tiny desired-velocity vector
     * and spin/jitter in place. Keep it small — a slow crawl, well under cruise.
     */
    formationHeadingMinSpeed: 4,
    /**
     * Distance (world units) over which the wingman's HEADING blends from "track
     * the leader's path" (in the slot) to "point nose-first at the slot" (far
     * out). Parked in formation the slot-approach is left OUT of the heading — it
     * is a translation job for the thrusters — so the nose tracks only the smooth
     * leader-velocity direction and doesn't yaw back and forth chasing small
     * position corrections. The further off-slot (up to this range), the more the
     * nose turns to fly in. Bigger = the nose stays path-aligned through bigger
     * excursions (calmer, but slower to point at a distant slot).
     */
    formationHeadingBlendRange: 25,
    /**
     * How fast the formation tracks the leader's velocity (1/sec, fed to
     * exponentialDecay) — i.e. the low-pass on the leader's course/speed that the
     * whole formation flies off. LOWER = smoother but laggier: it filters out the
     * high-frequency velocity wobble a hand-flown leader makes (thrusting while
     * tapping the nose to hold a line), which is what made wingmen at their speed
     * limit weave as they chased every twitch of the slot. Too low and the wing
     * reacts sluggishly to real course changes; ~3 (≈0.33s time constant) absorbs
     * the twitch while still following genuine maneuvers promptly.
     */
    formationCourseSmooth: 3,
    /**
     * Half-angle (rad) of the cone, around the desired-velocity direction, within
     * which the wingman will actually fire its forward/reverse thrusters. Outside
     * it the nose isn't yet lined up, so the wingman coasts and just turns rather
     * than thrusting (or braking) off-course. 0.6 ≈ 34°.
     */
    formationThrustConeAngle: 0.6,
    /**
     * "cover" wingmen break formation to engage any opponent within this radius
     * of the LEADER (not of themselves), then return to slot once it is clear.
     */
    coverBreakRange: 45,
    /**
     * Radius around the friendly mothership (measured from the carrier
     * CENTER) within which a "defend" wingman will break off its loiter and
     * engage an enemy fighter. Must reach past where carrier strikers
     * actually attack from: hull avoidance extends ~152 from center (GLB
     * carriers) and strikers pound the hull from carrierFireStandoff off its
     * SURFACE (~210 from center) — 230 covers that ring with margin. The old
     * 80 was tuned for the small procedural carrier and sat INSIDE the GLB
     * hull, so defenders could never intercept anyone.
     */
    defendRadius: 230,
    /**
     * How far a "defend" wingman may drift from the home carrier before it
     * turns back. Within this radius it wanders freely; beyond it, it heads
     * back toward the carrier. Keep below defendRadius so defenders don't
     * loiter so far out that they miss intruders slipping past — and keep it
     * ABOVE the hull's avoidance extent (~152 from center + margins): the old
     * 50 sat inside the physical hull, so the loiter zone was unreachable and
     * defenders spent the whole match flying at the hull center fighting the
     * avoidance override — the full-rate "wag" squiggle.
     */
    defendOrbitRadius: 180,
    /**
     * Radial band (world units) over which a "defend" pilot's CAP-orbit
     * heading blends from pure ring-tangent (on the ring) toward radially
     * in/out (off the ring). Defenders fly a RACETRACK around the carrier at
     * defendOrbitRadius — tangent heading plus a radial correction
     * proportional to how far off the ring they are — instead of the old
     * random wander, whose headings pointed into the hull half the time and
     * left defenders permanently fighting the avoidance override (the
     * drunken squiggle). Beyond defendOrbitRadius + 2×this band the pilot
     * just flies straight back to the carrier.
     */
    defendOrbitBand: 60,
    /**
     * "capture" order (strategic layer M2): a capturing pilot breaks its dock
     * loiter to engage any enemy within this radius of the STATION (not of
     * itself), then returns to finish the capture. A touch above defendRadius —
     * a capturer guards its whole capture bubble.
     */
    captureEngageRange: 90,
    /**
     * Where a "hunt" wingman loiters when there's no prey AND it has no
     * configured formation slot: this far (world units) directly behind the
     * leader. It station-keeps there with the formation servo — easing in and
     * holding — instead of charging the leader's exact position and looping back
     * past it. (A hunt wingman that DOES have a slot loiters on that slot
     * instead.) Keep it comfortably outside a collision; a touch behind the wing.
     */
    huntEscortDistance: 14,

    /**
     * How often non-formation AI pilots re-evaluate their heading and target
     * (seconds). Gives pilots realistic reaction lag instead of perfect-reflex
     * every-frame targeting. Formation/cover orders are exempt — their
     * velocity-matching servo requires per-frame updates to stay stable.
     * ~0.15–0.25 feels human; 0 = every frame (original behavior).
     */
    reactionSec: 0.28,

    // --- Nose-steering (PROPORTIONAL turn control) ---
    // AI pilots steer with an analog turn rate (InputState.turn), not bang-bang
    // keys. The rate is proportional to heading error: full rate beyond
    // steerBand of error, easing linearly to zero as the nose lines up. That
    // smooth deceleration into the target heading is what fixes BOTH failure
    // modes of the old bang-bang steering — the high-frequency micro-correction
    // "shake", and the low-frequency "clock-hands" stepping when it snapped to a
    // moving heading, stopped, and snapped again. Tracking a moving heading is
    // now a continuous follow, not a series of pulses.
    /**
     * Heading error (rad) at which the turn rate saturates to full. Below it the
     * rate scales linearly with error (a P-controller on heading). SMALLER =
     * snappier, more aggressive turns that saturate sooner (good for dogfight
     * tracking but can overshoot a touch); LARGER = gentler, more damped
     * easing into the heading (calmer formation following). 0.5 ≈ 29°.
     */
    steerBand: 0.5,
    /**
     * Heading error (rad) below which the nose simply holds (no turn command).
     * A thin floor so a continuously-tracked heading doesn't induce a permanent
     * sign-flipping micro-jitter on sub-degree noise. Keep it small — the
     * proportional term already eases the rate to ~0 here. 0.02 ≈ 1.1°.
     */
    steerDeadband: 0.02,
  },

  explosion: {
    /** Pieces of debris per explosion. */
    debrisCount: 12,
    /** Total time before the explosion is disposed. */
    durationMs: 700,
    /** Outward speed of debris pieces (units / sec). */
    debrisSpeedMin: 6,
    debrisSpeedMax: 16,
    /** Initial size of each debris piece (cube edge). */
    debrisSize: 0.45,
    /**
     * Each piece's edge is debrisSize × a random factor in this range, so a
     * burst mixes fine embers with chunkier fragments instead of a uniform
     * cube swarm.
     */
    debrisSizeVarMin: 0.55,
    debrisSizeVarMax: 1.5,
    /**
     * Per-piece emissive palette (fire mix, rolled per piece) — the debris
     * reads as burning wreckage in whites/yellows/oranges/reds rather than
     * one flat orange.
     */
    debrisPalette: [
      { r: 2.6, g: 2.5, b: 2.2 }, // white-hot
      { r: 2.4, g: 1.9, b: 0.5 }, // yellow
      { r: 2.0, g: 0.85, b: 0.2 }, // orange
      { r: 1.7, g: 0.35, b: 0.12 }, // deep red
    ],
    /** Initial radius of the bright central flash sphere. */
    flashRadius: 0.7,
    /** Peak scale multiplier of the flash. */
    flashPeakScale: 6.0,
    /**
     * Every flash (kill, impact spark, turret muzzle pop) renders as a soft
     * radial-gradient flare billboard, not a solid sphere. The gradient's
     * visible hot core is ~half the sprite, so the flare plane is oversized
     * by this factor relative to the old sphere diameter to keep the same
     * apparent punch.
     */
    flareSizeFactor: 2.2,

    /**
     * Ship BREAKUP on death (view-only, ExplosionSystem.spawnShipBreakup):
     * the dying ship's own larger hull meshes are cloned off the model
     * (clones share geometry + materials — no new buffers), flung outward
     * with the ship's momentum, and tumble/shrink away. Rides ALONGSIDE the
     * stock kill flash above, replacing the anonymous-orange-cube read with
     * recognizable wings/nacelles coming off the hull.
     */
    breakup: {
      /** Max hull pieces flung per kill (largest by world bounding volume). */
      maxPieces: 9,
      /**
       * Drop candidate pieces smaller than this fraction of the biggest
       * piece's volume — flings wings and engines, not antenna nubs.
       */
      minVolumeRatio: 0.02,
      /** Piece lifetime (ms) — longer than the flash; wreckage lingers. */
      durationMs: 1500,
      /**
       * Fraction of the lifetime pieces hold FULL size before the linear
       * shrink-out starts — chunks read as solid wreckage first, then burn
       * away, instead of melting from frame one.
       */
      holdFraction: 0.55,
      /** How much of the ship's velocity the pieces inherit (0..1). */
      inheritVelocityFactor: 0.65,
      /** Radial kick away from the death point (units/sec, rolled per piece). */
      speedMin: 2.5,
      speedMax: 7,
      /** Vertical scatter kick (units/sec peak, slight downward bias). */
      verticalKick: 3,
      /** Max tumble rate per axis (radians/sec, rolled per piece). */
      tumbleMax: 8,
      /**
       * MATERIAL-SHELL fallback: some ship GLBs (the Wraith and Spitfire)
       * export armor/structure as overlapping full-ship meshes. Any picked
       * piece spanning most of the union bounds is divided into spatial
       * sections made from its ACTUAL triangles. Outboard sections retain a
       * recognizable wing silhouette, UVs, and hull material instead of
       * falling back to random boxes. Part-split models (Breaker/Reaver) keep
       * throwing their authored wings/nacelles directly.
       */
      shatter: {
        /** Piece volume ÷ whole-ship union volume at/above which it fractures. */
        wholeShipRatio: 0.45,
        /**
         * TOTAL hull sections per KILL, split across every fractured material
         * shell proportionally to volume.
         */
        fragmentCount: 9,
        /** Avoid cutting one material shell into confetti-sized sectors. */
        maxFragmentsPerMesh: 5,
        /** Drop a sector with too little real geometry to read as a part. */
        minFragmentTriangles: 4,
      },
      /** Pieces that pop a small fire-palette ember burst mid-flight. */
      emberCount: 5,
      /** When the embers pop, as fractions of the piece lifetime. */
      emberDelayMinFraction: 0.15,
      emberDelayMaxFraction: 0.6,
      /**
       * SECONDARY explosions: staggered fire-palette pops scattered around
       * the death point after the main flash — the hull cooking off. What
       * turns "one flash + debris" into a rolling kill sequence. Each pop
       * is a spawnSpark burst (own flash + slivers) using the profile below
       * with emberPalette colors.
       */
      secondaries: {
        /** Pops per kill. */
        count: 3,
        /** Delay window after death (ms, rolled per pop). */
        delayMinMs: 90,
        delayMaxMs: 550,
        /** Max offset from the death point (world units, rolled per pop). */
        spreadRadius: 2.0,
        /** The pop's burst profile (SparkProfile shape, kill-scale). */
        burst: {
          countMin: 6,
          countMax: 10,
          durationMs: 300,
          durationJitter: 0.3,
          speedMin: 8,
          speedMax: 18,
          size: 0.3,
          sizeVarMin: 0.6,
          sizeVarMax: 1.5,
          flashRadius: 0.5,
          flashPeakMin: 2.6,
          flashPeakMax: 3.8,
        },
      },
      /**
       * Ember burst emissive palette (fire mix, rolled per sliver) — same
       * recipe as impactSpark.hangar.palette at fighter scale.
       */
      emberPalette: [
        { r: 2.6, g: 2.5, b: 2.2 }, // white-hot
        { r: 2.4, g: 1.9, b: 0.5 }, // yellow
        { r: 2.0, g: 0.85, b: 0.2 }, // orange
        { r: 1.7, g: 0.35, b: 0.12 }, // deep red
      ],
    },
  },

  /**
   * Impact sparks: a small, subtle glint burst at a laser bolt's point of
   * impact, fired on EVERY laser hit (ship, carrier hull, turret). Built from
   * the same Explosion entity as a kill (ExplosionSystem.spawnSpark), just tiny
   * and short-lived — sustained fire sparkles on the hull without reading as a
   * string of explosions.
   */
  impactSpark: {
    /**
     * Sliver count is rolled per burst in [countMin, countMax] so no two
     * impacts throw the same number — bursts don't read as one stamped shape.
     */
    countMin: 3,
    countMax: 7,
    /**
     * Burst lifetime is jittered ±durationJitter (fraction) around durationMs,
     * so sparks don't all wink out on the same beat under sustained fire.
     */
    durationMs: 180,
    durationJitter: 0.25,
    /** Outward speed of spark slivers (units / sec), rolled per sliver. */
    speedMin: 7,
    speedMax: 16,
    /**
     * Each sliver's edge length is size × a random factor in [sizeVarMin,
     * sizeVarMax], so a burst mixes fine glints with chunkier flecks.
     */
    size: 0.18,
    sizeVarMin: 0.6,
    sizeVarMax: 1.4,
    /** Central flash base radius (the per-burst scale is jittered below). */
    flashRadius: 0.22,
    /** Peak flash scale, rolled per burst in [flashPeakMin, flashPeakMax]. */
    flashPeakMin: 1.7,
    flashPeakMax: 2.7,

    // --- Hangar-bay HIT feedback (SubsystemView — the bays have no marker
    // geometry, so FX are the whole damage read). Every HP drop throws one
    // burst from the CARRIER-SCALE profile below — the stock profile above
    // is fighter-scale (0.18-unit slivers) and reads as nothing against a
    // 280-unit carrier. The DESTROYED state's continuous fire is separate:
    // the persistent burnFx particle burn, not repeated bursts. ---
    hangar: {
      /** Slivers per burst (same roll rule as the stock profile). */
      countMin: 5,
      countMax: 9,
      /** Burst lifetime (ms) ± jitter. */
      durationMs: 420,
      durationJitter: 0.35,
      /** Outward sliver speed (units/sec) — sprays ~6-12 units at bay scale. */
      speedMin: 12,
      speedMax: 24,
      /** Sliver edge length × [sizeVarMin, sizeVarMax]. Sized between the
       *  fighter glint (0.18) and the old carrier chunks (1.1) — visible on
       *  a carrier without every hit reading as its own explosion (the
       *  DESTROYED bay's persistent burnFx fire carries the drama now). */
      size: 0.55,
      sizeVarMin: 0.5,
      sizeVarMax: 1.6,
      /** Central flash base radius + peak-scale roll. */
      flashRadius: 1.0,
      flashPeakMin: 1.3,
      flashPeakMax: 1.8,
      /**
       * Sliver emissive palette, rolled PER SLIVER so the burn reads as
       * FIRE — white-hot core, yellow, orange, deep red — instead of the
       * stock single gold glint. Components >1 punch through bloom.
       */
      palette: [
        { r: 2.6, g: 2.5, b: 2.2 }, // white-hot
        { r: 2.4, g: 1.9, b: 0.5 }, // yellow
        { r: 2.0, g: 0.85, b: 0.2 }, // orange
        { r: 1.7, g: 0.35, b: 0.12 }, // deep red
      ],
    },
  },

  /**
   * Burn FX (view-only, client/src/game/BurnFX.ts): the persistent FIRE a
   * destroyed hangar bay or dead carrier turret wears — three looping
   * particle systems per burn site (additive flame core, fast stretched
   * spark streaks, dark smoke) built on a procedural soft-flare sprite
   * (FlareTexture.ts; no art asset). Replaces the old interval spark-burst
   * read (overlapping flash circles). All sizes/speeds are CARRIER scale;
   * smaller sites multiply everything spatial by a scale factor.
   *
   * Each `ramp` is the particle color over its lifetime `t` 0→1 (rolled per
   * particle). Flame/sparks blend ADDITIVELY — components >1 read white-hot,
   * alpha ramping 0→peak→0 fades each lick in and out. Smoke blends
   * normally (alpha = coverage).
   */
  burnFx: {
    /** Dead-turret burns reuse this whole profile at this spatial scale. */
    turretScale: 0.55,
    /** Radius (world units) of the deck patch the flames spawn across. */
    emitRadius: 3.0,
    /**
     * Particle-sim steps pre-run when a burn starts, so a site that's
     * already dead (mid-match join, respawn relaunch) shows an established
     * fire instead of fading in from nothing.
     */
    preWarmCycles: 30,
    /** Flame core: slow additive licks that grow, curl up, and gutter out. */
    flame: {
      capacity: 96,
      emitRate: 26,
      lifeSecMin: 0.35,
      lifeSecMax: 0.85,
      /** Particle diameter range (world units); grows ~in the first third. */
      sizeMin: 2.4,
      sizeMax: 5.2,
      /** Upward drift speed range (units/sec). */
      powerMin: 2.0,
      powerMax: 5.0,
      ramp: [
        { t: 0.0, r: 1.8, g: 1.7, b: 1.4, a: 0.0 },
        { t: 0.12, r: 1.9, g: 1.7, b: 1.1, a: 0.85 },
        { t: 0.35, r: 1.7, g: 1.0, b: 0.25, a: 0.8 },
        { t: 0.65, r: 1.1, g: 0.4, b: 0.08, a: 0.5 },
        { t: 1.0, r: 0.5, g: 0.12, b: 0.03, a: 0.0 },
      ],
    },
    /** Spark streaks: fast electrical-arc slivers flung out of the fire. */
    sparks: {
      capacity: 48,
      emitRate: 22,
      lifeSecMin: 0.18,
      lifeSecMax: 0.55,
      /** Base particle size (stretched along velocity into a streak). */
      sizeMin: 0.35,
      sizeMax: 0.7,
      /**
       * Streak proportions (multipliers on base size). Stretched billboards
       * align to velocity but do NOT auto-elongate — a bare quad reads as a
       * thick smeared line. widthScale thins it to a filament; lengthScale
       * (±30% per particle) draws it out into an arc.
       */
      widthScale: 0.22,
      lengthScale: 5.0,
      /** Outward fling speed range (units/sec). */
      powerMin: 9,
      powerMax: 24,
      ramp: [
        { t: 0.0, r: 2.6, g: 2.5, b: 2.2, a: 1.0 },
        { t: 0.5, r: 2.2, g: 1.6, b: 0.6, a: 0.9 },
        { t: 1.0, r: 1.2, g: 0.4, b: 0.15, a: 0.0 },
      ],
    },
    /** Smoke: slow dark puffs riding up over the flame (normal blend). */
    smoke: {
      capacity: 40,
      emitRate: 8,
      lifeSecMin: 1.1,
      lifeSecMax: 2.2,
      /** Diameter range; puffs keep growing across their whole life. */
      sizeMin: 3.5,
      sizeMax: 7.0,
      /** Rise speed range (units/sec). */
      powerMin: 1.2,
      powerMax: 2.6,
      ramp: [
        { t: 0.0, r: 0.1, g: 0.1, b: 0.11, a: 0.0 },
        { t: 0.25, r: 0.1, g: 0.1, b: 0.11, a: 0.3 },
        { t: 1.0, r: 0.06, g: 0.06, b: 0.07, a: 0.0 },
      ],
    },
  },

  shake: {
    /**
     * Trauma-based screen shake (Squirrel Eiserloh's pattern).
     *   Each impact adds to trauma (capped at 1.0).
     *   Trauma decays exponentially at decayRate per second.
     *   Shake offset = max_offset × trauma² × sine-noise.
     *
     * Squaring trauma gives nice falloff feel: big events feel huge,
     * small events feel subtle, and the tail of a shake feels graceful.
     */
    decayRate: 1.3,
    /** Max horizontal shake at trauma = 1.0 (world units). */
    maxOffsetXZ: 2.4,
    /** Max vertical shake at trauma = 1.0 (world units). */
    maxOffsetY: 0.7,

    /** Trauma added by each kind of impact (cap is 1.0). */
    traumaEnemyLaserHit: 0.2, // player laser landed on enemy
    traumaPlayerLaserHit: 0.35, // enemy laser landed on player
    traumaEnemyExplosion: 0.65,
    traumaPlayerExplosion: 0.75,
    /** Player missile detonated on an enemy — heavier than a laser hit. */
    traumaMissileHit: 0.5,
    /** Enemy missile detonated ON the player — between a laser hit and dying. */
    traumaPlayerMissileHit: 0.6,
  },

  hitstop: {
    /**
     * Pause-frame durations on impact (ms). The simulation freezes for
     * this long while rendering continues — gives every hit a tiny moment
     * of "weight" before the action resumes.
     */
    enemyLaserHitMs: 25,
    playerLaserHitMs: 50,
    enemyExplosionMs: 85,
    playerExplosionMs: 90,
    /** Player missile detonation — a beefier freeze than a laser hit. */
    missileHitMs: 70,
    /** Enemy missile detonated ON the player — the heaviest non-death freeze. */
    playerMissileHitMs: 90,
    /** Hard cap on accumulated hitstop so chained hits can't freeze indefinitely. */
    maxStackedMs: 140,
  },

  damageFlash: {
    /** Total duration of the red flash on the player ship (ms). */
    durationMs: 220,
    /** Peak alpha at the start of the flash. */
    peakAlpha: 0.9,
    /** Diameter of the flash sphere — should encompass the player ship. */
    diameter: 2.4,
  },

  music: {
    /**
     * Tracks played during gameplay, cycled in shuffled order.
     * Filenames are relative to /music/ — add more to grow the playlist.
     */
    gamePlaylist: ["Black Star Charge.mp3", "Black Star Charge 2.mp3", "Black Star Pursuit.mp3", "Black Star Pursuit 2.mp3"],
    /**
     * Tracks for the main menu (unused until a menu screen exists).
     * Empty = silence during any future menu phase.
     */
    menuPlaylist: [] as string[],
    /** Master volume for music (0..1), independent of SFX. */
    volume: 0.45,
  },

  sound: {
    /**
     * Beyond this distance (world units) non-player fire, hit, and explosion
     * sounds are completely inaudible. Camera trauma from remote events also
     * scales linearly to zero at this distance.
     */
    maxDistance: 500,
    /** Distance at which a spatial sound plays at full volume. */
    refDistance: 40,
  },

  bank: {
    /** Peak roll angle (radians) when turning at full rate. ~0.35 ≈ 20°. */
    maxAngle: 0.35,
    /** Smoothing rate (1/sec) for the bank lerp — higher = snappier response. */
    rate: 6,
  },

  /** Client-only rendering preferences; never included in match tuning or net state. */
  rendering: {
    defaultQuality: "balanced" as "performance" | "balanced" | "sharp",
    pixelRatioCaps: { performance: 1, balanced: 1.5, sharp: 2 },
  },

  scene: {
    clearColor: { r: 0.02, g: 0.03, b: 0.06 },
    /**
     * Cap on per-frame delta time. Prevents teleporting ships and
     * laser-through-wall bugs when the tab refocuses after being backgrounded.
     */
    maxDeltaSeconds: 1 / 30,
  },

  /**
   * Netcode feel (docs/MULTIPLAYER.md Phase 2). Client-side knobs except
   * `inputBacklogMax` (server input queue) — each entry says which side reads
   * it. Phase 2's rule: every feel parameter is a tunable, not a constant.
   */
  net: {
    /**
     * Render remote ships this far BEHIND the newest server sample (ms).
     * Interpolating between two already-received samples is what makes motion
     * smooth regardless of patch jitter — the price is this much added visual
     * latency. ~2 patch intervals at 20Hz, with slack for arrival jitter.
     */
    interpDelayMs: 110,
    /**
     * A position delta between consecutive snapshots larger than this (world
     * units) is a TELEPORT (jump drive, respawn at the carrier), not motion —
     * far beyond any ship's per-patch travel. Interpolation pops across it
     * instead of streaking the ship across the map for a patch interval.
     */
    teleportSnapUnits: 80,
    /**
     * Local-ship prediction: reconciliation error (predicted vs authoritative
     * + replay, world units) beyond which the client hard-snaps instead of
     * smoothing — big divergence means a collision/teleport we didn't predict.
     */
    correctionSnapUnits: 20,
    /**
     * Exponential decay rate (1/sec) of the visual correction offset that
     * hides sub-snap reconciliation errors. Higher = corrections vanish
     * faster but read as micro-jerks; lower = softer but floatier.
     */
    correctionRate: 12,
    /** Cap on remembered unacked input samples (~4s at the 30Hz send rate). */
    maxPendingInputs: 120,
    /**
     * SERVER input-queue jitter allowance: how many queued input frames may
     * remain after each sim tick consumes one (NetworkController). Client
     * frames arrive at the sim rate but clump under network jitter; the
     * backlog absorbs the clumps (each queued frame ≈ 33ms of extra input
     * latency, hidden by prediction). Beyond it, oldest frames are discarded
     * — one reconciliation blip instead of creeping input lag.
     */
    inputBacklogMax: 2,
    /**
     * Reconnection grace window (seconds): after a NON-consented disconnect
     * (tab killed, wifi blip) the server holds the seat this long for the
     * same session (`allowReconnection`). The AI flies the ship meanwhile —
     * the match stays balanced — and a successful reclaim restores the
     * occupant, callsign, and formation leadership. Consented leaves (menu
     * exit) skip the window entirely.
     */
    reconnectGraceSec: 60,
    /**
     * How long (seconds) an ENDED room lingers before the server disposes it
     * (SERVER-read). The match end locks the room immediately — a decided
     * battle accepts no new pilots, so quick matches and invite links route
     * to fresh rooms — and this window just lets the players read the
     * victory/defeat banner before the room disconnects under it. Enter
     * (rematch) and Esc (menu) both leave well within it.
     */
    endedRoomLingerSec: 60,
    /**
     * DEV-ONLY network-condition simulator (like `debug` — not part of play):
     * artificial delay on every message BOTH ways (client→server input/ready
     * sends; server→client state patches + FX event batches), so netcode feel
     * is tunable on localhost at realistic latencies. Message ORDER is
     * preserved (WebSocket = TCP; a jittered message never overtakes an
     * earlier one). Flip `enabled` here and reload. It cannot run silently:
     * NetClient prints a console banner and NetDebugOverlay pins an on-screen
     * NETSIM badge for the whole match.
     */
    sim: {
      enabled: false,
      /** Simulated ROUND-TRIP time (ms) — half is applied to each direction. */
      latencyMs: 120,
      /** Uniform-random extra delay (ms), 0..jitterMs per message, each way. */
      jitterMs: 20,
    },
  },

  /** Dev/test only — not part of normal play. */
  debug: {
    /**
     * Speed multiplier applied to the PLAYER ship while god mode (the Backquote
     * `` ` `` key) is on — lets you blaze across a live battle to inspect things
     * without being shot down. Paired with invulnerability in the same toggle.
     */
    godSpeedMultiplier: 4,
  },
};
