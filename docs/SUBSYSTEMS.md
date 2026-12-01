# Subsystem deep-dives

> Reference detail for individual subsystems. Read the relevant entry
> **before editing that subsystem** — each documents non-obvious
> invariants you can't recover from the code alone. For orientation
> (architecture, render loop, gotchas, conventions) start in `CLAUDE.md`.

---

## Ship + Controllers (the faction spine)

> Replaces the old `PlayerShip`/`EnemyShip` split. The key idea:
> **control is decoupled from the ship.** One `Ship` sim is driven by a
> `ShipController` that *emits* an `InputState` — keyboard, AI, or (future)
> network. The "player" is just the Ship wearing a `LocalInputController`.
> That decoupling is what makes the two factions interchangeable and the
> game multiplayer-ready.

- **`Faction`** (`Faction.ts`) — `"humans" | "machines"`. `opposing()` flips
  it; `FACTION_THEME` holds per-side laser color + fighter-mesh colors + label.
  Humans = blue/pink (old player), machines = crimson/green (old enemy).
- **`Ship`** (`Ship.ts`) — self-controlled sim (NOT Babylon physics). Owns
  position, velocity, rotationY, HP, cooldowns, missile ammo, muzzle index, and
  a `faction`. `update(dt, input, …)` integrates motion from an `InputState`
  and syncs the visual `root`. `tryFire()` returns world-space muzzle positions
  (0 = on cooldown, 1 = alternate, N = salvo). Movement/weapon tuning is
  **injected** via `ShipOptions.movement` (a `ShipMovementConfig`); every
  entry in the `GameConfig.shipTypes` catalog satisfies that shape, so the
  same sim drives the human pilot and the AI fighters — Game just wires in a
  different catalog entry. Per-type combat knobs (`maxHp`, `laserDamage`,
  `missileAmmo`, `hitRadius`, `fireSound`, `model`) ride along in
  `ShipTypeConfig`; `laserDamage`/`hitRadius` land on the Ship as readonly
  fields (defaulting to `GameConfig.combat` when absent). Implements
  `DamageTarget`.
- **`ShipController`** (`ShipController.ts`) — interface: `update(dt, self,
  world) → InputState`. `ControllerWorld` is a per-faction read-only view
  (opposing ships + opposing mothership + arena bounds + a `leader` ref — the
  human pilot's ship for that faction, used by cover/formation wingmen, else
  null). Implementations must return a **stable** `InputState` (mutate in place —
  no per-frame allocation).
- **`LocalInputController`** — surfaces `InputManager.state` (the keyboard).
- **`AIController`** (`AIController.ts`) — the computer pilot for BOTH sides'
  fighters; **emits an `InputState`** instead of mutating the ship (inputs are
  exactly what a network controller sends). Steering is the one **analog** input:
  the controller sets `InputState.turn` ∈ [-1, 1] (the rest stay boolean
  buttons). Constructed with a standing **order**
  (`AIOrder`) + optional formation slot:
  - `patrol` (default = the original enemy behavior): wander leashed toward the
    objective mothership, engage the nearest opponent in `engagementRange`.
  - `strike`: press the enemy mothership and fire on it — aims at the **nearest
    point on the carrier's hull boxes** (not the carrier center) and fires
    within `carrierFireStandoff` of that surface point; the carrier's steering
    circles are avoidance obstacles, so a striker opens fire on approach and
    gets peeled into a strafing run along the hull instead of entering it.
    Self-defense fire only.
  - `hunt`: chase the nearest enemy fighter, ignore the carrier; with no prey,
    **loiter on the leader** (station-keep on an escort slot trailing it via the
    shared `stationKeep` servo) instead of charging its position and looping back.
  - `cover` / `formation`: hold a slot on the leader's wing (`cover` also breaks
    to engage threats within `ai.coverBreakRange` of the leader, then reforms).
  Most orders resolve to a steer-heading + thrust + aim target, then a shared tail
  turns that into thrust/reverse/strafe/fire and a **proportional turn command**.
  Decision tuning is shared in `GameConfig.ai`. **Formation is the subtle part** —
  see the next entry.
  - **Steering is proportional, not bang-bang.** The shared tail sets
    `out.turn = clamp(headingDiff / ai.steerBand, -1, 1)` above a thin
    `ai.steerDeadband`: full turn rate beyond `steerBand` of heading error, easing
    linearly to zero as the nose lines up, so the pilot *decelerates into* its
    target heading. This is what makes turns smooth. A purely boolean (full-rate
    on/off) tail can't track a moving heading without a limit cycle — a tight
    deadband shows it as a high-frequency **shake**, a wide one as a low-frequency
    **"clock-hands" stepping** (snap to target, stop, wait for the error to
    rebuild, snap again). Both are the same bug; proportional control removes it.
    `Ship.update` sums `turn` with the keyboard's rotate booleans, so the human
    still turns full-rate (keyboard leaves `turn` at 0) while the AI eases.
  - **Missiles (any order, any pilot with a rack).** After the gun gate, the
    shared tail runs the missile doctrine (knobs in `GameConfig.ai` →
    "Missiles"): launch only at a **fresh** sensor contact (ghosts/concealed
    ships never draw a round — the AI mirror of the player's lock denial),
    inside the launch envelope (`missileMinRange..missileMaxRange`, within
    `missileLaunchConeAngle` of the nose), with a **clear line of fire** past
    asteroids (a rock would eat the round), paced by a jittered per-pilot
    `missileCooldownSec`. `strike` pilots additionally ripple **ballistic**
    rounds into the enemy carrier's hull from the same envelope. The chosen
    real ship is surfaced as `AIController.missileTarget` on the launch frame;
    `Game` passes it to the faction's `MissileSystem` as the homing target.
- **Player wingmen** (Phase 5) — there is no separate wingman class: a wingman is
  a player-faction `Ship` wearing an `AIController` with a `cover`/`hunt`/etc.
  order, built in `Game.start()` from `GameConfig.player.wingmen`. Two non-obvious
  invariants:
  - **They CLONE the player's loaded ship mesh** (`loaded.modelRoot.instantiate
    Hierarchy(root, { doNotInstantiate: true })`), not a separate mesh, so they
    track whatever the player flies (procedural `shipDesign` or a real
    `fighter.glb`). Clone the *model* root (not the ship root) so the player-only
    damage-flash doesn't tag along; `doNotInstantiate` = real meshes (not GPU
    instances) so a wingman survives the player ship being disabled on death.
    Each wingman is then given its **own** `EngineGlow` + `SecondaryThrusters` on
    its root (the player's are separate instances), driven from the inputs the
    wingman emits each frame — so it lights its exhaust under thrust instead of
    floating silently.
  - **"self"-role wingmen fly the player's EXACT ship type** (`movement:
    GameConfig.shipTypes[player.shipType]`), so an ally is mechanically
    identical to you — same thrust, drag (currently none), top speed, guns,
    HP. The wing mix is ROLE COUNTS (`player.wingmen.composition`, resolved
    by the shared `resolveWingPlan` in WingPlan.ts); a wingman resolved to a
    DIFFERENT type than the player's ("other"/"gunship" roles) is built
    like an enemy fleet clone (config muzzles, bounds-derived engine glow,
    config-position RCS plumes), and one slower than your ship can't hold a
    slot at your full speed.
    This is deliberate: they can never out-run you, and with the player's zero
    drag a wingman coasts at your velocity once matched and doesn't have to puff
    its engine on an interval just to hold a cruise speed.
  - **Formation follows the leader's PATH, not its nose** — and this holds for the
    SLOT too: the slot is placed relative to the leader's *course* (velocity
    direction), NOT its facing (`leader.rotationY`). That matters because the
    player constantly nudges their nose to hold a line; if the slot rode the
    facing, every nose-twitch would whip the slots sideways and the wing would
    scramble to chase them (the "shake at certain angles while following"). Riding
    the course, a nose-swing with no course change leaves the slots — and the wing
    — completely still. Below `ai.formationHeadingMinSpeed` velocity stops
    defining a course, so the servo **holds the last well-defined course**
    (`lastCourse`) rather than falling back to the leader's facing — a slow
    leader pivoting in place (a hovering Breaker lining up a shot) would
    otherwise sweep the slots around itself faster than a wingman can fly and
    send the wing orbiting through the leader's position. Each frame the wingman then computes the velocity it needs
    (`leaderVel + speed-capped approach to the slot`), points its nose along *that*
    (`steerHeading = atan2(desiredVel)`), and
    flies there like a pilot, trimming cross-track error with strafe. Because it
    steers by where it needs to **go**, a turn the leader makes without changing
    course doesn't drag the wing around — it only banks when the leader's actual
    travel direction shifts. The forward thrusters are gated to a cone around the
    desired-velocity direction (`formationThrustConeAngle`) so it coasts while
    turning to line up rather than thrusting off-course, and each jet runs through
    a **Schmitt trigger** (`formationVelEngageBand` to light / `formationVel
    Deadband` to release) so a stable slot doesn't chatter. Crucially the heading
    is steered by the leader's *velocity* (the path), **not** the desired velocity
    — the slot-approach (a position correction) is left out of the nose so it
    doesn't yaw back and forth chasing small off-slot errors; it's blended into
    the heading only as the wingman gets far from its slot (`formationHeading
    BlendRange`), so it still turns nose-first to fly up to formation. Tuning lives
    in `GameConfig.ai` (`formationPosGain`, `formationApproachSpeed`, `formationVel
    Deadband`, `formationVelEngageBand`, `formationHeadingMinSpeed`,
    `formationHeadingBlendRange`, `formationThrustConeAngle`,
    `formationCourseSmooth`). One more subtlety: the whole formation flies off a
    **low-passed** copy of the leader's velocity (`formationCourseSmooth`), not
    the raw value — a hand-flown leader holding a line at speed thrusts while
    tapping its nose, so the raw velocity (and the course-placed slot) wobbles,
    and wingmen at their speed limit would chase the wobble and weave. The
    low-pass makes them follow the average path instead. This whole servo lives in
  `AIController.stationKeep` and is SHARED: the `hunt` order's no-prey loiter
  calls it too (with an escort slot), so an idle hunter holds a trailing station
  on the leader with the same easing/braking instead of ramming it. It must run
  every frame (the low-pass and Schmitt jets need continuity), which is why
  `hunt` joins `cover`/`formation` in the per-frame set (exempt from the
  reaction-timer cache).
- **`FighterMesh.ts`** — `buildFighterMesh(scene, glow, faction)` is the old
  `EnemyShip.buildMesh`, themed by faction (used for ENEMY AI fighters; the human
  player and its wingmen come from `AssetLoader`). `randomFighterSpawn()` is
  the spawn-away-from-player helper (was `EnemyShip.randomSpawnPosition`).

Game wires each Ship as a target of the **opposing** faction's `LaserSystem`
and `MissileSystem`, so collisions are faction-correct and
friendly-fire-free without per-bolt faction checks.

## MouseSteering (mouse input for the local pilot)
- CLIENT-ONLY input source that merges into the same `InputState` the keyboard
  fills — the sim, the wire protocol, and the server never know a mouse exists.
  `Game.tick` and `NetworkGame.tick` both call `mouse.apply(input.state, ship,
  nowMs)` right after `InputManager.update()`, before anything reads the state.
- **Heading control, not aim control.** The cursor is unprojected onto the
  fighter plane (y = 0, via `Vector3.UnprojectToRef` near/far points — no
  picking, no side-effect ray import) and the bearing error drives
  `InputState.turn` with the same proportional P-controller shape the AI uses.
  The ship still turns at its per-type `rotationSpeed`, so mouse and keyboard
  pilots are physically identical — this is the balance invariant; don't
  "upgrade" the mouse to instant heading snaps.
- **Last-touched device wins**: steering engages for `mouse.activeTimeoutMs`
  after a move/click; a held rotate key overrides immediately AND disengages
  the mouse until it moves again (no snap-back to a stale cursor). A world-unit
  deadzone around the ship keeps a parked cursor from commanding bearing swings
  as the ship flies past it.
- Buttons: left = `fire`, right = `fireMissile` (canvas `contextmenu`
  suppressed). Presses must START on the game canvas (listener is on the
  canvas, so DOM HUD overlays swallow their own clicks); releases are tracked
  window-wide so drags off-canvas can't stick a button.
- `InputManager.update()` zeroes `state.turn` every frame — MouseSteering
  re-writes it after. Keep that reset: without it the last mouse-commanded
  turn sticks forever once the mouse goes idle.
- In multiplayer the mouse-commanded `turn` rides the existing input message
  untouched; the server sim clamps summed turn to ±1, so out-of-range values
  from a modified client can't exceed keyboard turn rates.
- Tuning lives in `GameConfig.mouse`.

## GamepadSteering (gamepad input for the local pilot)
- CLIENT-ONLY input source, same contract as MouseSteering: merges into the
  keyboard's `InputState` after `InputManager.update()` and `mouse.apply()`
  each frame (`Game.tick` + `NetworkGame.tick`) — the sim, the wire protocol,
  and the server never know a pad exists. No new sim/protocol surface.
- **Left stick = desired heading, screen-relative** (twin-stick style). The
  stick vector maps to world X/Z through the view's `flipped` flag (the
  north-end pilot's 180° camera — one sign negation, same trick as
  CameraRig/Radar), then the heading error drives `InputState.turn` with the
  same P-controller shape as mouse/AI steering. The ship still turns at its
  per-type `rotationSpeed` — pad, mouse, and keyboard pilots are physically
  identical. Same balance invariant as the mouse: no heading snaps.
- **Arbitration is self-gating**: a released stick re-centers inside
  `gamepad.stickDeadzone` and leaves the turn channel alone (keyboard/mouse
  keep it); a deflected stick is explicit intent and overwrites the mouse's
  turn (pad applies last). A held rotate key wins outright, mirroring the
  mouse rule. Buttons always OR-merge regardless of stick state.
- **Standard mapping**: RT thrust, LT reverse (analog triggers count as held
  past `triggerThreshold`), A/Cross fire, X/Square missile, Y/Triangle jump
  (edge-detected like the J key), LB/RB strafe, d-pad up/down zoom.
- The Gamepad API is poll-based: `apply()` snapshots via
  `navigator.getGamepads()` per frame; connect/disconnect listeners just
  maintain an "any pad present" early-out so padless players never pay the
  poll. A pad connected before page load only surfaces after its first
  button press (browser privacy rule) — that press fires `gamepadconnected`.
- Tuning lives in `GameConfig.gamepad`. Menu/splash navigation is still
  keyboard-only — the pad is a flight input, not a UI device.

## SensorSystem (per-faction awareness)
- The keystone of the stealth loop: each faction has ONE shared sensor picture
  (`sensors.contacts[faction]`, an array of `SensorContact`), and **every AI
  pilot targets that picture, never ground truth** — `ControllerWorld.opponents`
  is the contact array, held by reference and rebuilt in place each frame.
- A `SensorContact.position` is the **last-known** position: it follows the
  real ship only while the track is `fresh`, then freezes where contact was
  lost. `contact.isAlive` mirrors `DamageTarget.isAlive` (ship alive AND track
  unexpired) so contacts slot into the same nearest-target scans Ships did.
- Detection rule (per sweep, throttled by `sensors.sweepIntervalSec`; fresh
  positions still copy **every frame** so AI aim doesn't lag a sweep): a ship
  is detected if within `shipRange` of any live enemy fighter or
  `mothershipRange` of the enemy carrier (the AWACS). **Concealment**: inside
  a combat-nebula zone a ship is invisible to radar entirely — only the
  unconditional `visualRange` eyeball check finds it — and its own radar is
  degraded by `nebulaSensorFactor` (hiding costs awareness). Lost tracks
  linger `memorySec` as targetable ghosts (AI flies there and searches), then
  expire. Dead ships drop instantly (the explosion is observable).
- Symmetric by construction: the player hides from the machines exactly the
  way machines hide from the player's wing. The player-facing consequences:
  the radar draws the picture, the HUD `sig` cue asks the ENEMY's picture
  about the player, and missile locks are denied on concealed ships beyond
  visual range (`Game.computeLockTarget`).

## FleetCommander (enemy doctrine)
- Runtime re-tasking for the AI fleet — `AIController.setOrder()` is the seam
  (it zeroes the reaction timer and clears the formation servo's jet latches).
  The player's own wing keeps its static configured orders.
- Role split by spawn order, set at construction: the first
  `fleets.*.strikeCount` ships are permanent **strikers** (the first one is
  the fleet's wing leader, wired into `ControllerWorld.leader`), the next
  `commander.escortCount` fly **cover** on that leader (escorted strike
  package), and the rest form the dynamic **pool**.
- Every `commander.thinkIntervalSec` the pool re-tasks by priority: carrier
  threatened (hull dropped since last think, or a contact within
  `defendAlertRadius`) → up to `defendCount` nearest ships `defend` (held for
  `defendHoldThinks` thinks); any live contact → up to `huntCount` ships
  `hunt` (ghost contacts make this a search of the last-known position); rest
  `patrol`.
- **Fair play:** the commander reads only its faction's `ControllerWorld` —
  the same sensor picture its pilots fly on. Break contact and the commander
  is as blind as the fleet.
- **Leader failover (2026-08-08):** each think, `world.leader` is re-pointed
  at the senior LIVE striker (else a live escort). Without it, the lead
  striker dying dropped every escort into lone-wolf fallback for its whole
  respawn window. An escort promoted to leader reads `leader === self` in
  its own cover order and prosecutes as the spearhead while the others cover
  it (the `AIController` cover/hunt branches guard against forming on
  yourself).

## WingCommander (player-side wing doctrine, 2026-08-08)
- The FleetCommander's small sibling for the PLAYER's faction — before it,
  the wing flew its static WingPlan orders forever and went brain-dead the
  moment the player died. Same think cadence and alarm knobs
  (`commander.thinkIntervalSec` / `defendAlertRadius` / `defendHoldThinks` /
  `defendCount` — doctrine is symmetric by nature). Draws NO RNG, so wiring
  it in never shifts the seeded sim stream (the determinism contract).
- **Roles from the configured orders:** pilots whose WingPlan order is
  `defend` are permanent carrier **guards**; the rest are **escorts**.
- **Leader failover:** player alive → `world.leader` = player, escorts fly
  `cover` as configured. Player dead → the senior live un-scrambled escort
  becomes acting leader (it prosecutes via the `leader === self` rule; the
  rest of the wing covers IT — the wing hunts as a pack instead of
  scattering). Snaps back on the think after the player relaunches.
- **Carrier scramble:** same alarm as the enemy fleet's (hull+hangar HP drop
  since last think, or a contact inside `defendAlertRadius` on the faction's
  own picture) → up to `defendCount` escorts, nearest the carrier first, are
  pulled onto `defend` until the alert has been quiet `defendHoldThinks`
  thinks.
- Wired in `Game.start` (solo) and `tests/sim/HeadlessBattle.ts` (harness
  parity); `BattleSim.addCommander` takes any `{ update(nowMs) }`.
- **Dead-leader fallback (AIController):** even with no commander, a
  cover/formation pilot whose leader is gone now chases the nearest contact
  anywhere on the sensor picture (hunt behavior) instead of the old patrol
  wander — the between-thinks safety net.

## Mothership (the objective)
- Implements `DamageTarget`, but weapons never test the carrier itself —
  collision is per **hull section** (`Mothership.hullSections`,
  `MothershipSection.ts`): world-space axis-aligned **rectangles** stacked
  along the keel, **per faction** (`GameConfig.mothership.hullRects` — the
  Bastion and the Choirship are different shapes), fitted near-exactly to
  each GLB's measured footprint by `scripts/measure-carrier-footprint.mjs`
  (re-run it after re-exporting a carrier model). A single center circle had
  left the bow/stern intangible and let fighters fly (and fire from) inside
  the model. Weapons broad-phase against each section's bounding circle
  (`hitRadius`), then resolve the exact hit with the optional
  `DamageTarget.intersectsSegmentXZ` hook (segment-vs-box; a zero-length
  segment = the missile point test). Each section forwards `takeDamage` to
  the carrier's **one HP pool** — the ship is damaged as a whole; sections
  have no HP of their own. The carrier's own `hitRadius` is legacy, kept for
  the `DamageTarget` interface.
- The boxes are also the carrier's **solid footprint**:
  `Game.resolveMothershipCollisions` bumps any overlapping ship back to the
  nearest box surface (no ram damage, unlike rocks). The AI's circle-only
  avoidance pass steers around `Mothership.avoidanceCircles` — coarse circles
  auto-derived from the boxes (roughly-square slices, circumscribed) and fed
  to `Game.refreshAiObstacles`. The asymmetry is deliberate: over-covering is
  harmless for steering (a wide berth looks natural) but broken-looking for
  damage (bolts dying in empty space), so steering and damage use different
  shapes. **Launching ships are exempt from the bump** — the catapult starts
  them inside the hull; the forward rects stop short of the launch exit
  distance, so control hands back outside the keep-out. Mind that invariant
  if you grow a faction's `hullRects` toward the bow or shrink the launch
  exit margin (the measure script prints both numbers).
- Each SECTION is registered as a target of the **opposing** faction's
  lasers/missiles. Destroying the enemy's mothership → **victory**; losing
  yours → **defeat** (see `Game.checkObjectives` / `endMatch`).
- `onLaserHit` deliberately gives mothership chips only a light hit cue (no
  trauma/hitstop) — otherwise sustained fire on the stationary 1500-HP target
  would spam hitstop and crawl the whole game.

## Carrier defense turrets (Turret / TurretView)
Auto-tracking flak the carriers shoot back with. Read before touching them.

- **Sim/view split, like everything else.** `sim/Turret.ts` is pure
  (Maths-only): aim slew, fire cooldown, hp, sensor targeting. `view/TurretView.ts`
  is the mesh. `Mothership` OWNS its turrets (built from
  `GameConfig.mothership.turrets.mounts[faction]`); `Mothership.updateTurrets()`
  ticks them and returns fire commands the CALLER spawns into the faction
  `LaserSystem` — the turret never references a weapon system (no
  construction-order coupling, trivially headless). Both `Game.advanceSim` AND
  the smoke harness do this wiring; keep them in lockstep.
- **Sub-emitter, not a Ship.** Turret bolts spawn with shooter `null` (a turret
  isn't a `Ship`). `onLaserHit`/feedback already handle a null shooter, so no
  kill attribution — fine.
- **Targets the faction SENSOR PICTURE, FRESH contacts only.** A ghost/last-known
  track never draws flak; a ship concealed in a combat nebula is invisible to
  it. Mirrors the AI pilots — and stays correct under Phase-2 sensor-filtered
  replication. No `Math.random` (deterministic / server-clean).
- **Individually destructible — placement is gameplay, not cosmetics.** Each
  turret is a `DamageTarget` with its own hp, registered on the OPPOSING
  faction's laser + missile systems **before** the hull sections (first-overlap-
  consumes ordering) so a bolt grazing a turret kills it instead of passing to
  the carrier. **INVARIANT: mount |x| + `hitRadius` must exceed the
  hull-collider silhouette's half-width at the mount** — a hit circle fully
  inside the footprint is UNREACHABLE (bolts die on the hull boundary in an
  earlier tick; registration order only wins when one tick-segment crosses
  both). This silently broke when the mounts moved inboard to the GLB
  pod-ridge/sponson positions with `hitRadius` still 8 — every turret was
  immune until 2026-07-18 (now 15; the bound is documented at the config).
  `mountY` is cosmetic only (collision is X/Z). Death latches on the
  per-turret `explosionFired` flag (re-armable): the T3 TURRET OVERDRIVE
  unlock revives dead turrets, `TurretView` un-stumps them (and puts out
  the fire), and a dead turret wears the persistent `BurnFX` fire at
  `burnFx.turretScale` (see "BurnFX" below).
- **Fire point comes from the model's `muzzle` empty, derived not guessed.** The
  GLB (`turret_human.glb` / `turret_novari.glb`, per faction) carries a `muzzle`
  empty parented to the rotating `TurretBody`. On load `TurretView.applyModel`
  measures it for THREE things: the pivot→muzzle distance (sim `muzzleForward`),
  the muzzle's world height (bolts spawn at the barrel tip, not the base), and
  the barrel's world heading — from which it derives the `yawOffset` that aligns
  the visible barrel with the bolt (`yawOffset = carrierRotationY −
  atan2(dx, dz)`). This is handedness-agnostic: whatever way the glTF import
  lands the barrel, it cancels it, so there's no magic orientation constant.
  **Gotcha:** `applyModel` runs BEFORE the first render, so it force-recomputes
  the whole world-matrix chain (root→mount→gun→body→muzzle) first — reading
  stale/identity matrices there gives a zero/garbage muzzle (bolts from the
  pivot, mis-angled). The static base hangs off the carrier; only the
  `TurretBody` node rotates.
- **Bolts SLOPE DOWN onto the fighter plane.** The muzzle sits up on the carrier
  deck (`muzzleHeight`, ~8+ units) but fighters fly Y=0, and bolt collision is
  X/Z only — so a flat bolt sails *above* a ship yet still tags it (an on-screen
  "hit without touching", worsened by the angled top-down camera's parallax).
  Fix: `Turret.update` launches each bolt with a downward `velocityY` sized to
  cross Y=0 at the target's horizontal distance (X/Z speed unchanged, so heading
  + the swept test are identical to a ship bolt). `Laser` integrates `velocity.y`
  (zero for every other bolt). Belt-and-braces, `LaserSystem` gates a turret
  bolt's ship hit on `|bolt.y − target.y| ≤ turrets.boltVerticalHitRange` — a
  bolt still high overhead can't damage a ship it's only passing above. The view
  streak stays flat (a short descending dash); no Euler pitch (heading-dependent
  near ±90°).
- **Own sound + FX, distinct from fighter lasers.** Turret fire plays
  `cannon.mp3` (`SoundSystem.playTurretFire`, spatial) and pops a muzzle flash
  (`ExplosionSystem.spawnMuzzleFlash`, a debris-less hot-orange `Explosion`),
  both off the `turretFired` SimEvent. Bolts carry a view-only `turret` flag so
  `LaserSystemView` tints them with a second **dark-orange flak** material
  (`turrets.boltEmissive`) — both factions' turrets share it (a carrier-battery
  read, not a faction colour). Flash + bolt + vertical-hit knobs all live under
  `GameConfig.mothership.turrets` (`muzzleFlash`, `boltEmissive`,
  `boltVerticalHitRange`).
- **Asset pipeline:** `art/turret.blend` (top-down planar UV unwrap, barrel
  along +Y) → two GLBs with the per-faction skin baked in
  (`art/textures/turret_{human,novari}.png`). Re-export both after editing the
  model; the fire point re-derives itself from the `muzzle` empty, no code
  change. A procedural box turret is the fallback if a GLB is missing.

## Hangar bays (MothershipSubsystem / SubsystemView)

Each carrier's two launch bays as destructible strategic targets
(2026-07-18 owner-driven design; the record lives in the AGENT_KICKOFF
state paragraphs of that date).

- **DIEGETIC — no marker geometry, ever.** While healthy, the carrier GLB's
  own modelled bay IS the hangar; the sim mounts
  (`GameConfig.mothership.subsystems.hangar.mounts`, carrier-local) are
  anchored to the real bay footprints (Bastion: bay-floor center biased
  toward the mouth so frontal shots INTO the bay clear the bow-taper hull
  rect; Choirship: the side bay housings). The owner rejected placeholder
  boxes AND ember-blob damage states — feedback is spark FX only.
- **Two INDEPENDENT bays per carrier**, each its own `MothershipSubsystem`
  (own 350-hp pool, `DamageTarget`, the Turret-minus-the-gun pattern).
  Registered on opposing weapons AFTER turrets, BEFORE hull sections. The
  same reachability INVARIANT as turrets applies: bay |x| + `hitRadius`
  (22) must clear the hull silhouette.
- **Effects graduate per destroyed bay** (`StrategicSystem.respawnScale`,
  declarative each tick): respawn delay × 1 → `destroyedRespawnDelayScale`
  (2.5) as dead/total climbs — one of two down = ×1.75. Respawn relaunches
  RE-ROUTE around dead bays (`Mothership.getLiveLaunchBayIndices`,
  nearest-mount bay pairing; ALL bays when the whole complex is down —
  launches never stop, anti-stall). Nothing repairs a bay (T3 is turret
  overdrive). Toasts graduate: "HANGAR BAY DESTROYED" per bay, "HANGAR
  DESTROYED — LAUNCH CREWS CRIPPLED" on the last (`remaining` rides the
  NetEvent); HUD shows one pip per bay.
- **Damage FX = fire-palette hit bursts** (`impactSpark.hangar` profile:
  ~0.5-unit streaks, 420ms, per-sliver white/yellow/orange/red `palette` —
  sized between the fighter-scale stock `impactSpark`, which is invisible
  on a carrier, and a full explosion, which stamped too heavy under
  sustained fire).
  Every hp DROP throws a burst; ONLY a fully destroyed bay burns, via the
  persistent `BurnFX` particle fire (flame + spark streaks + smoke,
  `GameConfig.burnFx` — see "BurnFX"). `SubsystemView` holds no
  gameplay truth — it diffs the replicated/sim hp fraction per frame, so
  online works unchanged. FX plumbing: `MothershipView.setExplosions`
  hands the `ExplosionSystem` to subsystem + turret views AFTER
  construction (carrier views build before the FX block in both loops).
- **Wire:** per-bay `hangar0Hp`/`hangar1Hp` schema slots (index-aligned
  with the config mounts; `BattleRoom.syncSubsystems` ↔
  `NetworkGame.applySubsystemHp`). Turret HP is NOT replicated — the
  mirror turrets die via the `turretDestroyed` NetEvent (nearest-match)
  and revive on `upgradeUnlocked(turretOverdrive)`.
- **Death wreck (VIEW only, `GameConfig.mothership.deathWreck`):** when a
  carrier dies, `MothershipView.syncWreck` (called per frame beside
  `syncTurrets`/`syncSubsystems` in BOTH loops) latches on `sim.isAlive`
  going false: it hides every live child of the carrier root (model,
  turrets, bay mounts) and reveals the faction's burned-out wreck GLB —
  `GameConfig.hulk.model`, the SAME file + correction the map hulk hazards
  use, so it lands exactly on the carrier footprint — then ignites
  `fireCount` persistent `BurnFX` deck fires at area-weighted random points
  inside `hullRects`, staggered over `igniteStaggerSec` so the burn spreads.
  The wreck is PRELOADED disabled at boot (`prepareWreck`, fire-and-forget)
  so the swap is an instant toggle under the death-barrage explosions — no
  mid-spectacle fetch. Degrades gracefully: a missing/failed wreck GLB keeps
  the live model visible (never an empty hole) and only the fires play.
  Sim/server untouched; online it replays off the replicated carrier HP.

## Radar
- Player-centered, **north-up** circular minimap on its own canvas
  (bottom-right), redrawn every frame (read-only — it never feeds gameplay).
- **Friendlies draw from ground truth** (your wing shares telemetry);
  **hostiles draw from the player faction's sensor picture**: fresh contacts
  are solid dots, stale tracks are hollow ghost rings fading out over the
  memory window at their last-known position, and ships that broke contact
  simply aren't there. Motherships are always-known diamonds (stationary,
  pre-briefed). Nebula concealment zones render as faint violet discs so the
  player can see where hiding is possible.
- Orientation matches the world camera (which doesn't rotate with the ship):
  world +Z → screen up, +X → right by default; when the player's VIEW IS
  FLIPPED (north-end carrier — see CameraRig) the constructor's `flipped` flag
  mirrors both axes (`viewSign`) so **up on the radar is always up on the
  screen**. `project(dx,dz)` maps a world offset from
  the player to a radar pixel and **clamps** beyond `GameConfig.radar.rangeWorld`
  to the rim (clamped contacts drawn dimmer) so you always get a bearing to far
  things — chiefly the enemy mothership objective.
- Player = heading triangle at center; fighters = faction dots; motherships =
  faction diamonds. Blip colors are canvas-friendly (`Radar.BLIP`), NOT the
  emissive `FACTION_THEME` values (those blow out > 1.0).
- Canvas backing store is sized at `devicePixelRatio` and the ctx pre-scaled, so
  draw code works in logical pixels and stays crisp on HiDPI.

## LaserSystem
- One instance **per faction** (`humansLasers` pink, `machinesLasers` green),
  each firing that faction's bolts and targeting every opposing-faction ship +
  the opposing mothership (`addTarget` supports many targets).
- Shared material per system; one `Laser` instance per bolt with its
  own mesh.
- `spawn(origin, rotationY, shooter?, damage?)` creates a bolt with velocity
  along forward. `shooter` is the firing **Ship reference** — per-pilot
  attribution, deliberately NOT a "was it the player" boolean, so it stays
  correct with any number of human pilots (multiplayer-ready). `damage` is
  carried **per bolt** (the firing ship's `shipTypes[*].laserDamage`) because
  one faction system serves mixed ship types — a Breaker's bolts hit harder
  than a Spitfire's; omitted = the system's default (`combat.laserDamage`).
- `update()` advances bolts, runs a **swept** X/Z segment-vs-target collision
  (the bolt's pre-move→post-move path is tested against each circle, not just
  its end position), calls `onHit(target, shooter)` on impact. The struck
  target lets Game scale feedback (heavy flash/hitstop for the player's own
  ship, light cue for a mothership); Game derives `fromPlayer` by comparing
  `shooter === playerShip` at the edge, gating the "you landed a hit" jolt +
  hitstop to the LOCAL pilot's own shots (3 wingmen firing don't spam hitstop
  on the shared system) and crediting kills to the shooter (`recordKill`).
- `Laser.kill()` marks a bolt expired (it'll be swept on the next pass).

## MissileSystem
- Scarce homing weapon, parallel to `LaserSystem`: **one instance per faction**
  (like the lasers), each registering every opposing ship + opposing carrier
  hull section as targets. Any ship whose TYPE carries a rack
  (`shipTypes[*].missileAmmo > 0`) fires from its faction's system — the
  player (key **R**), wingmen, and the enemy fleet alike. Each missile carries
  its SHOOTER (like `Laser.shooter`), so `Game.onMissileHit` attributes kills
  and scales feedback per-pilot.
- **Ammo + cooldown live on `Ship`**, not the system: `missileAmmo`
  (starts at the ship type's `missileAmmo`, refilled in `respawn()`) and a
  `fireCooldownMs` gate so a held key can't dump the pool in one frame.
  `Ship.tryFireMissile()` returns the nose spawn point or `null`.
- **The player's lock is computed in `Game.computeLockTarget()`** (once per
  tick, shared by the launch and the HUD): nearest live enemy within
  `missile.lockRange` AND inside the frontal `lockConeAngle` (same idea as the
  enemy fire cone). The HUD shows green `LOCK` only when a lock exists AND
  ammo > 0. **An AI pilot's "lock" is its own doctrine gate** — see
  `AIController` (fresh sensor track + launch envelope + clear line of fire +
  per-pilot pacing, knobs in `GameConfig.ai` "Missiles"); the chosen ship is
  surfaced as `AIController.missileTarget` on the launch frame.
- `spawn(origin, rotationY, target, shooter)` — pass the locked enemy to home,
  or `null` to fire ballistic. **A no-lock missile still flies and still
  detonates** on any enemy it contacts (collision tests all targets, same X/Z
  **point**-test as lasers *used* to use).
- **TODO (known gap):** unlike `LaserSystem`, this still uses a point-at-new-
  position collision test, which can tunnel through a target on a large step.
  Missiles are slow (`missile.speed` 45 u/s) and homing, so the gap is tiny in
  practice — but if missile speed is ever raised, port `LaserSystem`'s swept
  segment-vs-circle test here.
- **Homing** (`Missile.update`): while it has a live target it steers
  `rotationY` toward the bearing to that target, capped at `turnRate`/sec (the
  same `wrapAngle` + `turnStep` math as the enemy AI). If the target dies it
  drops to `null` and coasts straight from there.
- **Damage is rolled per hit** in `[minDamage, maxDamage]`.
  `onHit(position, target, shooter)` carries the impact point (unlike
  `LaserSystem`'s position-less `onHit`) so `Game.onMissileHit` pops an
  `explosions.spawn(pos)`, then attributes like the laser path: the player
  TAKING a missile gets the heaviest non-death trauma/hitstop
  (`traumaPlayerMissileHit`/`playerMissileHitMs`), the player LANDING one gets
  the hit-confirm freeze (`traumaMissileHit`/`missileHitMs`), AI-on-AI just
  flashes the victim.
- **Mesh** is a small composite (root `TransformNode` named `missile`): gray
  cylinder body + tapered nose cone + four red `+`-cross tail fins, oriented
  along local +Z, built in `buildMissileMesh()`. Kept ~0.7 long so it reads as
  a sub-munition next to the ~1.6-unit ship. Body/fins are lit (faint emissive
  so they read in the dark) and are NOT in the GlowLayer — only the exhaust
  blooms. Disposing the root recurses into the children; shared materials
  survive.
- **Trail = a per-missile `TrailMesh`** generated from the root, with its own
  orange emissive (`trailEmissive`, picked up by GlowLayer). Three gotchas:
  (1) it's NOT parented to its generator (gotcha #4), so `Missile.dispose()`
  disposes it explicitly or it lingers after detonation; (2) the root is built
  this frame, so `spawn()` calls `computeWorldMatrix(true)` before constructing
  the trail — otherwise the trail seeds at the world origin and the first frame
  draws a stray streak from (0,0,0) to the spawn point; (3) **`Missile.dispose()`
  must call `trail.stop()` BEFORE `trail.dispose()`** — `TrailMesh` registers a
  per-frame `onBeforeRenderObservable` callback in `start()`/autoStart and has
  no `dispose()` override to remove it (it inherits `Mesh.dispose`). Only
  `stop()` unhooks the observer; skip it and every fired missile leaks a
  permanent per-frame callback, piling up into progressive slowdown.

## MissileWarning (the player's RWR)
- **Trigger**: ANY live enemy missile currently HOMING on the player — a
  per-frame poll of the enemy faction's MissileSystem via
  `collectHomingOn(player, out)` (write-in-place into a reusable array, no
  per-frame allocation). A ballistic round doesn't warn; one that REACQUIRES
  the player mid-flight warns from that frame; a round that loses its target
  (or detonates) stops warning. Adds NO new mechanic — it makes the existing
  counterplay legible (out-turn: `missile.turnRate` < fighter rotation
  speeds; cover: rocks eat missiles; stealth: the AI only launches on a
  fresh track). Chaff/flares deliberately rejected — see ROADMAP.
- **Three channels, one rhythm** (knobs in `GameConfig.missileWarning`):
  1. *Beep* — `SoundSystem.playMissileWarning()` on a cadence that lerps
     `beepIntervalFarSec → beepIntervalCloseSec` as the NEAREST tracking
     round closes through `rampStartDistance → rampEndDistance` (RWR-style:
     proximity through rhythm). Threat onset beeps immediately (the first
     beep IS the launch cue), and a pending beep is pulled IN whenever the
     tempo tightens mid-interval — never pushed out.
  2. *HUD border pulse + label* — each beep snaps the `#incoming-overlay`
     border to `pulsePeakAlpha`; it decays at `pulseDecayRate` between
     beeps, so the far tempo reads as discrete blips and the close tempo
     fuses into a near-steady glow — the visual urgency ramps with the audio
     for free, and the sustained pulse train can't be mistaken for the
     one-shot damage flash. `Hud.setMissileWarning` owns the DOM and is
     called every frame (NOT 10 Hz-throttled): the `INCOMING` label (by the
     sig line; not "MISSILE LOCK" — there's no pre-launch lock phase to
     detect) writes only on state flips, and the border opacity
     (compositor-only) skips sub-1% deltas.
  3. *Radar blips* — the threat array is exposed as `threats` and drawn by
     `Radar.plotMissile` as small amber dots (`radar.missileBlip`).
     Deliberately GROUND TRUTH, not the sensor picture: a warning channel
     must be reliable to be trusted, and a blip means a round tracking YOU —
     enemy missiles chasing wingmen don't show.
- **Update placement**: Game.tick's always-block (presentation), so the
  warning runs THROUGH hitstop like the rest of audio/HUD; Game passes
  `player = null` outside live play (launch sequence, end screens, death
  gaps), which fades any remaining pulse out rather than snapping it off.
- **Asset**: expects `public/sounds/missile_warning.mp3` — a SHORT blip
  (≲0.3 s; at the fastest tempo each of the 4 pool slots replays every
  ~0.45 s and a longer file would cut itself off). Code degrades silently
  while the file is absent (Babylon's `Sound` never reports ready and
  `play()` no-ops).

## ExplosionSystem
- Spawns short-lived explosions: 1 flash **flare** + N debris pieces.
- **Every flash is a billboarded flare plane, not a sphere** (2026-07-18,
  owner rejected the "expanding circles" read): a shared procedural soft
  radial sprite (`FlareTexture.ts` — code-drawn `DynamicTexture`, not a
  repo art asset) through the emissive+opacity channels with
  `ALPHA_ADD` blending (`makeFlareMat`). The sprite's gradient IS the
  glow falloff, so flare planes deliberately stay OUT of the GlowLayer
  (the layer would re-bloom the quad's square silhouette). Plane size =
  old sphere diameter × `explosion.flareSizeFactor` (the visible hot core
  is ~half the quad).
- **Burst slivers are velocity-aligned STREAKS**: thin boxes (0.35× thick,
  2.6× long) oriented along their fling direction, no tumble — they trace
  their trajectory like sparks. Kill-explosion debris stays tumbling cubes
  (hull chunks, deliberate contrast).
- Shared materials reused across every active explosion. To fade
  per-explosion without per-material alpha, we scale meshes toward 0
  instead of fading alpha.
- Debris/streak meshes opt into GlowLayer on spawn for bloom.
- **Ship breakup on death** (`spawnShipBreakup`, `explosion.breakup` knobs):
  the dead ship's own larger hull meshes (top-N by world bounding volume)
  are `clone()`d — clones share geometry + materials, so this costs draw
  calls only — unparented with their WORLD transform baked into local
  (two-tier-root corrections + the glTF mirror ride in `scaling`, hence
  `Debris.baseScaling`: shrink multiplies it, never overwrites), then flung
  with inherited ship momentum + a radial kick as flash-less `Explosion`
  debris. MONO-MESH GLBs (the Wraith is one fused hull; the Spitfire is
  material shells) would fling "the largest piece" = the intact ship, which
  reads as the whole ship tumbling away — so any picked piece whose bounding
  volume spans ≥ `shatter.wholeShipRatio` of the union bounds of all parts is
  instead shattered into random box fragments wearing the piece's own
  material (`shatterPiece`; `breakup.shatter` knobs; `fragmentCount` is a
  per-KILL budget split across shattered pieces by volume — mono-mesh ships
  qualify with 2-3 whole-ship shells, and per-piece counts would multiply
  their wreckage vs part-split ships). Part-split models
  (Reaver/Breaker, ~30-44 meshes) never trigger it. Pieces hold full size for
  `holdFraction` of their life before shrinking; a couple pop a fire-palette
  ember spark mid-flight (`pendingEmbers`). Each kill also schedules `breakup.secondaries` —
  staggered fire-palette pops (spawnSpark bursts with their own flash)
  scattered around the death point and drifted with the ship's momentum
  (`pendingSecondaries`), so a kill reads as a rolling chain of blasts, not
  one beat. Scheduled BEFORE the piece scan's early-return, so the cook-off
  fires even when no hull pieces qualify. FX meshes riding the ship root
  (damage-flash shell,
  engine/RCS cores + plumes) are excluded BY NAME — cloning those flings
  invisible spheres that light up when their shared material animates.
  Rotation is converted quaternion→Euler on the clone because the debris
  tumble integrates `mesh.rotation`, which Babylon ignores while
  `rotationQuaternion` is set. Fired from both `Game` (sim ship velocity)
  and `NetworkGame` (velocity derived from the last two snapshots, with a
  dt floor so the teleport-snap duplicate pair can't fling pieces across
  the map).
- `createBurnFX(scale)` hands out `BurnFX` instances sharing the flare
  sprite (see below); callers own start/stop/dispose.

## BurnFX (persistent burn-site fire)
- One instance per destroyed hangar bay (`SubsystemView`) or dead turret
  (`TurretView`, at `burnFx.turretScale`): three looping particle systems
  sharing the flare sprite — additive **flame** licks (white-hot→yellow→
  orange→deep-red color ramp over each particle's life, size swells then
  gutters), fast **spark streaks** (`BILLBOARDMODE_STRETCHED` elongates
  each particle along its velocity), and dark alpha-blended **smoke**.
  All knobs in `GameConfig.burnFx`.
- Needs the side-effect import
  `@babylonjs/core/Particles/particleSystemComponent` — only the barrel
  index pulls it in; without it particle systems construct but never draw.
- Size gradients are ABSOLUTE particle sizes in Babylon (they override
  `minSize`/`maxSize`); the `(factor, factor2)` pair keeps per-particle
  variance at each stop.
- `preWarmCycles` makes a burn that starts mid-match (join, replicated
  state) appear established instead of fading in.
- `stop()` cuts emission and lets live particles finish; `dispose(false)`
  everywhere — the flare texture is SHARED (ExplosionSystem owns it) and
  ParticleSystem.dispose defaults to destroying its texture.
- Particles tick with `scene.render()`, so like camera shake they keep
  animating through hitstop — consistent with the hitstop asymmetry.

## SoundSystem
- 4 one-shot pools (player_laser × 4, enemy_laser × 4, hit × 4, explosion × 2).
- Pools use N independent Sound instances (not clones).
- Engine hum: looping `Sound` with volume modulated by `EngineGlow.currentIntensity`.
- `unlock()` is idempotent and self-healing: it retries each frame until
  the audio context's `state === "running"` (some browsers need
  `audioContext.resume()` after Babylon's `unlock()`).
- Two `console.info` lines confirm unlock + engine-hum start in DevTools.
- **Jump drive lifecycle** (`startJumpDrive`/`stopJumpDrive`/`releaseJumpDrive`):
  the spool clip is tracked per `Ship` (own = non-spatial, others = spatial pool).
  `stopJumpDrive` fades it on a cancel or a death mid-spool; `releaseJumpDrive`
  drops the handle on a completed jump so the trigger + tail ring out. `PooledSound`
  re-asserts its base volume on each play so a faded-then-reused slot isn't silent.

## Jump drive, finite ammo & carrier service
Full design + as-built notes: `docs/JUMP-DRIVE-AND-RESUPPLY.md`. Built sim/view-split:
- **Sim (`Ship`):** `cannonAmmo`/`maxCannonAmmo` (mirrors `missileAmmo`; gates `tryFire`,
  refills on respawn/service); a jump state machine (`idle→spooling→cooldown`) on `dt`
  (`onJumpIntent` arms/cancels, `tickJump` returns true the frame the spool fires,
  `jumpTeleport` snaps home preserving HP/ammo); `serviceTick` heals + rearms over time.
  `Mothership.serviceZoneContains` is the speed-gated proximity test (per launch-bay).
- **Input:** `InputState.jumpPressed` is an EDGE (not a held bool); `InputManager`
  edge-detects `KeyJ` (auto-repeat-guarded), `AIController` emits it from doctrine.
- **Sensors:** a spooling ship returns `true` from `SensorSystem.detect` unconditionally
  — the signature spike overrides nebula concealment, in the sim so Phase 2 replicates it.
- **AI doctrine (`AIController`):** `caution`/`hpJumpFrac`/`ammoJumpFrac` rolled ONCE per
  pilot from the seeded sim RNG (constructor body — fixed draw order vs. the harness);
  `retreating` latches on low HP **or** ammo; `retreatMovement` docks (close) or flees
  (far, cautious) / blazes (hotshot); `nearestSpoolingOpponent` drives "finish the runner".
- **Dock geometry (2026-08-08, two stuck-ship bugs' worth of invariants):** the dock
  approach steers for the NEAREST bay's `getJumpArrivalPosition` — never the raw bay
  staging coordinate, which sits INSIDE the hull colliders (aiming there pinned pilots
  against the keep-out face, hovering unserviced forever), and never a fixed bay (bay 0
  can sit across the hull from the approach; the beeline parks the ship motionless on
  the wrong face — thrust exactly cancelled by the bump). Braking keys on
  `serviceZoneContains`, not distance-to-aim-point. Own-carrier avoidance circles
  (tagged `AvoidObstacle.carrierFaction`) are skipped ONLY on final approach (within
  2×`service.radius` of the dock point): further out they must stay live to walk the
  pilot AROUND the hull; suppressed there they'd let it beeline into a face, and live
  up close they'd blockade the service bubble with full-thrust dodges (speed never
  drops under the loiter gate). The physical keep-out bump protects it throughout.
- **View:** `Game.advanceSim`'s per-combatant loop runs jump + service for every ship and
  emits `jumpSpoolStarted`/`jumpFired`(carries from/to)/`jumpCancelled` on the `SimEventBus`;
  `Game.wireSimEventFeedback` turns those into audio, HUD ring (`Hud.setJumpSpool`), radar
  filling-ring (`Radar.plotSpoolRing`, both your marker and hostiles), camera snap
  (`CameraRig.snapTo`), trail flush, and the `JumpFlash`/`JumpRipple` FX. Headless never
  subscribes — the smoke harness mirrors the sim half only.

## CameraRig
- Top-down with `(offsetY, -offsetZ)` from player position.
- **Flipped view (multiplayer symmetry):** the constructor's `flipped` flag
  puts the camera at `+offsetZ` instead (a 180° view rotation) for the pilot
  whose carrier is at the NORTH (+Z) end, so both players fight "up-screen".
  `Game.viewFlipped` derives it from the player carrier's spawn end (config
  `mothership.playerZ/enemyZ`), not the faction. View-only — the sim is
  untouched. The one sign on `this.offset` carries everything (tracking,
  zoom, shake, `snapTo`). Three screen-oriented consumers must agree:
  CameraRig, Radar (`flipped` ctor flag), and the Backdrop parallax
  (`viewSign` ctor param). Mouse steering, nameplates, and JumpRipple
  project through the live camera matrices, so they follow for free.
- Position smooths toward `playerPos + velocity * velocityLead`.
- **Zoom**: the `+`/`-` keys drive a live `zoom` factor that multiplies the
  base offset (1.0 = default; clamped to `camera.minZoom..maxZoom`, changed
  at `camera.zoomRate`/sec). `update()` takes a `zoomInput` of -1/0/+1 from
  `Game.tick`. Shake rides on top unscaled, no HUD element.
- **Zoom is a persisted preference** (`lastMeridian_zoom`): restored by the
  constructor (clamped to the live min/max; `camera.defaultZoom` is only the
  first-run fallback) and saved on zoom-key RELEASE — one write per
  adjustment, never per frame, and only from interactive input (`setZoom()`,
  the cinematic driver, never persists). The launch cinematic eases down onto
  it via `LaunchSequence.landingZoom` (stamped from `cameraRig.currentZoom`
  in `Game.makeLaunchSequence`; `NetworkGame`'s opening shot captures the
  same landing point before overwriting the rig with `introZoom`). Respawn
  relaunches stamp the live zoom, which turns the per-frame
  `setZoom(desiredZoom)` into a no-op — a respawn never resets the pilot's
  dialed-in zoom.
- **Shake**: trauma 0..1, decays at `decayRate`/sec. Per-frame offset =
  `maxOffset × trauma² × sine-noise`. Position-only shake (target stays
  on `trackedTarget`) gives a slight angular tilt that reads as a
  camera-mount jolt.
- Continues updating during hitstop so the freeze-frame trembles.

## Launch bay height

Launch height is a shared client depiction (`LaunchPath.ts`, used by both
Game and NetworkGame). Ships hold/launch near the bay floor at world Y=-6.5
for the current carrier models, then ease up after clearing each mouth
(human forward distance 125, Choirship 25; 120-unit rise). `GameConfig.launch`
owns these per-carrier settings. `ShipView` applies the offset to the root so
attached engine effects follow; simulation, network poses, weapons, and jump
arrivals remain on the combat plane. Initial queues and respawn catapults use
the same path. The visual rise can continue after normal steering resumes.
A quintic curve eases vertical motion and pitch rate to zero at the joins;
nose pitch follows the shallow arc, then returns to level. The long arc limits peak pitch
to about 6° and takes at least 1.3 seconds at maximum catapult speed.
Each ShipView owns a LaunchPath that preserves climb progress when the launch flag clears, using
distance flown after handoff so turns cannot rewind the arc. A minimum
settling pace (`riseMinSpeed`, 45 units/s) finishes the motion even if the
pilot releases thrust or stops; solo hitstop pauses this advance. Deaths
and teleports reset it; ordinary bay visits never start a climb. Catapult
control timing and simulation collision handling are unchanged.

## SpectatorCamera (death spectate)

- While the player is dead and the redeploy clock runs, the camera follows a
  live ship instead of freezing on the wreck. Client-only view behavior —
  the sim and the wire protocol never see it (`GameConfig.spectator`).
- **Ownership split:** `SpectatorCamera` owns target selection only. The
  coordinator (Game offline / NetworkGame online) decides WHEN spectating
  applies (dead + phase "playing" + match not ended), detects the
  death/respawn edges (`begin()` / `end()` + `rig.snapTo(own ship)` on the
  way back), and builds the per-frame roster of watchable ships (live,
  launched, not the player).
- **Subjects are adapters:** `SpectateSubject` = `{position, isAlive,
  callsign}` read live. Offline Game lazily wraps sim Ships (one stable
  object per ship — roster identity is what cycling and killer-matching
  compare). Online the replicated `ShadowShip` satisfies the shape directly.
- **Flow:** linger `deathHoldMs` on the wreck (the explosion beat; any cycle
  press cuts early) → hard-cut (`snapTo`, not a pan) to the killer if
  watchable, else the nearest live ship. Rotate keys cycle prev/next, fire
  key cycles next (all edge-detected — the fire button held while dying must
  release first). Zoom keys pass through. If the followed ship dies, auto-cut
  to whoever is nearest to it; if NOBODY is watchable, hold the last framed
  position frozen — never keep reading a dead subject's position (its respawn
  teleports it across the map and would streak the camera).
- **Killer attribution:** offline via `ScoreBoard.lastAttacker()` peeked at
  the death edge (before `noteDeath` consumes it); online via the `shipDied`
  FX event's `by` field — which rides the FX queue and can land AFTER the
  alive→dead patch began the spectate, hence `setPreferred()` (a no-op once
  a subject is picked).
- Follow velocity is finite-differenced from the subject's rendered position
  (shadows have no sim velocity); the rig's lead smoothing absorbs the noise.
- HUD: "SPECTATING — <callsign>" line under the REDEPLOY ring
  (`Hud.setSpectating`), hidden during the wreck-hold and while alive.
- **OBSERVE mode (2026-08-08):** the solo MISSION step's Deployment row
  (FLY / OBSERVE, `LoadoutMenu.spectateSelected` — deliberately NOT
  persisted, so CONTINUE/quick-play always fly normally) launches Game with
  `{spectate: true}`: the player's seat gets an `AIController({order:
  "strike"})` (the harness stand-in pattern) and the SpectatorCamera owns
  the camera from frame one — establishing beat on the friendly carrier,
  then the usual cut/cycle flow over a roster that INCLUDES the AI-flown
  seat. First-person cues (full-volume audio, heavy trauma/hitstop, RWR,
  damage flash, jump camera-snap) are gated off via `Game.isHumanSeat()` —
  structural identity checks (respawn wiring, state flip, trail resets)
  still compare `=== playerShip` directly. The HUD stat cluster follows the
  SPECTATED ship: hp/ammo/pos/vel/sig from its sim, kills/score from
  `ScoreBoard.rowFor`, per-ship service state (`Combatant.serviceState`,
  written for every ship each step), the jump-spool ring, and the `cmd` row
  (`Hud.setCommand` — the pilot's current AI order, tagged `· RTB` while
  `AIController.isRetreating`; hidden outside OBSERVE). The cluster hides
  during wide shots (no subject); the callsign line uses the standalone
  `Hud.setObserving` element — the in-ring `setSpectating` label is only
  visible while the REDEPLOY ring is, and an observer has no redeploy
  clock.

## EngineGlow
- Core sphere + TrailMesh parented to an anchor at the ship's tail.
- Materials use emissive components > 1.0 for hot bloom.
- `intensity` (core sphere brightness/scale + audio) smooths toward
  `thrusting ? 1 : speed/maxSpeed * 0.4`, so the core keeps a soft coast glow.
- The **trail** ("thruster line") is gated separately on `trailIntensity`,
  which targets thrust input ONLY (never speed). Its alpha fades with that
  value and the mesh is `setEnabled(false)` once it's ~invisible, so the
  exhaust streak appears only while actively burning and not while coasting.
- Exposed via `currentIntensity` getter so SoundSystem can match the audio.
- **Exhaust color is a friend-or-foe channel**: AI/wing ships burn their
  faction's palette (`FACTION_THEME.engineIdle/engineHot` via the
  `factionExhaust()` helper — Commonwealth blue, Novari red); the local
  player's own ship wears `GameConfig.ownShipTint` (teal) instead, both
  offline and online. The old shared ember-orange default only remains as
  the constructor's no-palette fallback. (An earlier under-ship IFF ring
  marker was tried and REMOVED — too gamey against the space aesthetic;
  exhaust color + nameplates carry friend-or-foe instead.)

## DamageFlash
- One sphere parented to the player ship root, normally `setEnabled(false)`.
- `trigger()` enables + starts a 220ms linear-alpha fade from 0.7 to 0.
- Depth writes off so it doesn't occlude opaque geometry behind it.
- Opts into GlowLayer; emissive `(2.5, 0.2, 0.2)` blooms hot red.

## Scenery
- **Backdrop** (deepest, behind everything): the `space-backdrop.jpg`
  deep-space image rendered as a Babylon background `Layer` — a 2D blit,
  NOT a 3D plane. A large emissive plane gets multiplied by emissive +
  amplified by the GlowLayer and washes to white; a Layer is immune to
  lighting/glow and shows the whole image. See gotcha #9 and `Backdrop.ts`.
  **Subtle parallax:** `Backdrop.update(cameraFocus)` (called each frame from
  `Game.tick`, right after `Starfield.update()`) drifts the image a hair
  against the camera so it reads as impossibly distant — the slowest-moving
  layer, behind even the far stars. It pans the TEXTURE's `uOffset/vOffset`,
  NOT `layer.offset` (that moves the on-screen quad and exposes a black edge —
  the shader applies `offset` to `gl_Position`). Two modes via
  `GameConfig.scenery.backdrop.parallaxMode`: `"clamp"` (default, bounded
  arena) zooms the texture in by `parallaxZoom` and clamps the pan to that
  margin with CLAMP addressing — works with any image, costs a slight edge
  crop; `"wrap"` (unbounded arena) lets the offset run free and tiles via WRAP
  addressing — needs a seamless image. Either way the edge never shows.
  `parallaxFactor: 0` disables it entirely.
- **Nebulas** (Y per `GameConfig.scenery.nebulas.yLevel`): alpha-blended
  quads textured from the `nebula-*.png` files. Count, depth, size, and
  opacity are all in GameConfig. The PNGs come through the emissive channel
  as **luminance/detail only** — COLOR is supplied per-nebula via
  `emissiveColor` (the `COLORS` array in `Nebulas.ts`), NOT read from the
  texture (white tint would blow the pale art out). `TEXTURE_FILES`,
  `COLORS`, and `POSITIONS` are priority-ordered; `count` takes the first N.
- **Starfield** (Y -8 and -18): two parallax layers, thin-instanced
  spheres, 2 draw calls. **Camera-locked wrapping field** — NOT scattered
  across the arena. Each layer holds a periodic lattice of stars sized to the
  camera footprint; `Starfield.update()` (called each frame from `Game.tick`
  after the camera updates) re-anchors every star to the lattice image nearest
  the camera, so stars wrap off one screen edge onto the other. Star cost is
  therefore independent of arena size (multiplayer-safe). The active count is
  density × visible-area, capped at `GameConfig.starfield.maxNearCount/maxFarCount`
  via `thinInstanceCount` over a max-sized buffer, so zooming out keeps density
  constant up to a hard ceiling. Needs the camera, so it's constructed after
  `CameraRig`.
- **CombatNebulas** (Y = `scenery.combatNebulas.yLevel`, just ABOVE the
  fighter plane — these are gameplay, not background): painted alpha quads
  using the same nebula PNGs + emissiveColor-tint recipe, rendered over the
  ships so anything flying in is visibly veiled. Each quad's X/Z footprint is
  exported via `zones` as a `ConcealmentZone` consumed by the SensorSystem
  (the actual stealth mechanic) and drawn on the radar. `visualScale` keeps
  the painted cloud roughly covering the hard sensor footprint — tune it
  against `radius` if hiding "looks wrong".
- **CapitalShips** (Y ≈ -26): 3 procedural destroyers built from boxes
  (hull + spine + tower + engine + 6 running lights). Engines and
  lights are emissive and opt into GlowLayer.

## Ion storms (StormSystem + StormClouds + LightningSystem)
The damaging sibling of the combat nebulas — an electric cloud that ZAPS any
ship loitering inside while ALSO concealing it from radar (hurt-to-hide
tradeoff). Zones default empty; maps place them via `MapConfig.stormZones`
("The Tempest" is built from them), so the headless baseline runs storm-free.

- **Sim truth** (`shared/src/sim/StormSystem.ts` + `StormZones.ts`,
  `GameConfig.storms`): the CombatNebulaZones footprint math + the asteroid
  ram-damage pattern. `tryZap(ship, nowMs)` applies `zapDamage` on a per-ship
  `zapIntervalSec` cadence — the FIRST zap lands the instant a ship enters
  (legibility), and the cooldown key survives leaving the cloud so darting in
  and out earns no free zaps. Callers (Game.resolveStormZaps /
  BattleSim.resolveStormZaps) loop combatants — mid-launch ships exempt, like
  rams — and emit the `stormZap` SimEvent on a landed zap. A storm KILL
  deliberately awards no kill credit (no weapon hit → no attribution; the
  death still counts on the scoreboard).
- **Three derived surfaces**, all wired at construction: `zones` are appended
  to `SensorSystem.concealmentZones` (storms conceal exactly like nebulas —
  missile-lock denial and the HIDDEN sig cue come free); `obstacles` (zone
  radius + `avoidanceMargin`) feed the shared AI steering list so every pilot
  routes around storm banks — which is what lets maps use them as soft walls
  carving navigation lanes; and the radar draws the zones as electric-cyan
  discs (`plotStormZone`), crisper-stroked than the violet cover discs.
- **View** (`StormClouds.ts`, `GameConfig.stormFx`): the CombatNebulas quad
  recipe (emissive texture + tint, gotchas #9/#10) with ONE uniform blue-cyan
  tint — a hazard needs one consistent color read (cyan hurts, violet hides) —
  plus a per-frame interior FLICKER: two-sine shimmer per zone, and `pop(i)`
  spikes the emissive when a bolt fires inside zone i, decaying back.
- **Lightning** (`LightningSystem.ts` + `LightningBolt.ts`): procedural
  jagged emissive ribbons, flat in the XZ plane (the top-down camera sees a
  plan-view zigzag; a vertical hairline would vanish). AMBIENT bolts crack on
  a per-zone random interval so a storm looks charged before anyone's in it;
  the `stormZap` listener fires `strikeShip` — a slanted bolt from the cloud
  layer down onto the victim, tying the HP tick to a visible cause. One fresh
  mesh/material per bolt, disposed on expiry (JumpFlash lifecycle pattern);
  Math.random throughout (view-only — the sim RNG stays the sim's).

## Terrain walls (Wall / WallSegment / WallView)
Hard terrain for corridor maps — canyon flanks, trench sides, future maze
ribs. A `wall` map hazard (`WallHazard`: polyline + width + view-only height,
defaults in `GameConfig.walls`) rides the existing `MapConfig.hazards`
channel; stock config places none, so the headless baseline is untouched.
First shipped map: **The Canyon** (`theCanyon`, `shared/src/Maps.ts`).

- **Sim** (`shared/src/sim/Wall.ts`): `Wall` expands the polyline into
  CAPSULE colliders at TWO granularities from one spec, and which list a
  consumer uses is a correctness decision, not a style one:
  - `segments` — short chunks (`walls.chunkLength`) implementing both
    `DamageTarget` (indestructible cover: takeDamage no-op, EXACT convex
    `surfaceRadiusToward`, so the swept weapon loops resolve the true
    silhouette like the asteroid ellipsoids) and `AvoidObstacle`. Chunking
    is what makes lanes between walls flyable: a chunk's steering circle
    (chunkLength/2 + width/2) hugs the wall face, where one full-wall circle
    would swallow the corridor — the classic long-obstacle failure.
    `chunkLength` DOWN = tighter AI hugging; it's the first knob if pilots
    balk at narrow bends.
  - `edges` — the full un-chunked polyline edges, used ONLY for the ship
    keep-out (`bumpShipOutOfWallSegment` in BattleSim, shared by solo Game,
    the server, and the networked client's prediction). Bumping against
    chunks is WRONG: a ship straddling a chunk seam sits inside the
    neighbor's end-cap sphere, whose radial push has an along-wall component
    — a sideways nudge at every seam while wall-hugging (caught by
    `tests/sim/wallKeepOut.test.ts`). The capsule push-out (radial from the
    closest core-segment point = the true surface normal at any aspect
    ratio) needs no HulkSection-style slab logic and never flings.
  - Scrape damage: the hulk pattern verbatim — `walls.collisionDamage` on a
    per-ship `bumpCooldownSec`, `shipRammedWall` SimEvent for the FX cue.
    Walls do NOT occlude sensors (v1 decision): concealment stays the
    nebula/storm zones' job — lay a nebula along a lane for that.
- **View** (`client/src/game/view/WallView.ts`): a wall with `mesa` becomes an
  ASYMMETRIC CUT BANK, not a freestanding rounded ridge. Its trench-facing
  rock ribbon stays just outside the capsule face through the y=0 flight
  plane, terraces inward near the crest, then a separate ground-textured rim
  ribbon lands on the raised mesa. The rim uses PlanetTerrain's exact FBM
  height sample and identical world-planar UV projection, so it neither
  floats/clips nor changes texture direction at the join. The rock face uses
  path-distance/world-height UVs, preserving horizontal strata without
  wrapping the image over a tube. Face + rim share one low-frequency wander/
  crest field; the old independently drifting tier seams are gone. A wall
  without `mesa` retains `walls.tiers` as the free-standing ridge fallback.
  All materials remain diffuse, matte, double-sided, frozen, never bloomed,
  with missing-file and texture-less fallbacks. Both halves read the same
  `WallHazard`, so mesh and collider cannot desync.
- **Radar**: wall polylines stroke at true world thickness (`plotWalls`),
  clipped to the dish rather than rim-clamped — clamping a vertex would fold
  the line along the rim.
- **Not yet**: MapEditor wall brush (walls are hand-authored in Maps.ts for
  now), a "derelict trench" greeble+strip-light visual theme as an
  alternative to the rock ridge, and waypoint/lane navigation — the
  prerequisite for true MAZE layouts (reactive avoidance handles corridors,
  not dead ends; see the ROADMAP backlog entry).

## Planet environment (PlanetTerrain / scenery.environment)
Per-map environment THEME, view-only. `MapConfig.environment` (omitted =
`"space"`) is written by `applyMapConfig` into `GameConfig.scenery
.environment`; both coordinators read the flag at construction. The Canyon
is the first `"planet"` map.

- **"space"** (stock): the deep-space stack exactly as before — Backdrop
  layer, Starfield, scenery Nebulas, CapitalShips.
- **"planet"** (`client/src/game/PlanetTerrain.ts`, knobs in
  `GameConfig.planet`): the space stack is SKIPPED (Game/NetworkGame hold
  `starfield`/`backdrop` as null and guard the two tick call sites) and a
  landscape builds instead — a low-relief value-noise heightfield far below
  the flight plane (`baseY` −80). It's WORLD geometry, which is the whole
  point: real parallax under the camera, where the space Backdrop is a
  screen-space blit with none. Near a terrain WALL the TRENCH-side ground
  swells up to `wallFootY` (blend over `wallBlend`) to meet the ridge skirt;
  on a wall's MESA side (`WallHazard.mesa` = "left"/"right" relative to the
  polyline's point order) the ground instead rises to `planet.mesaTopY`
  (trench-RIM height, above the flight plane, + `mesaAmplitude` noise) and
  stays there — the TRENCH topology: the wall is the carved edge between a
  high plateau (ground tile) and the lane floor (ground tile), with the
  canyon-rock faces between and the flight plane down inside. The rim ramp
  is centered on the wall core and spans ±halfWidth (hidden inside the slab
  footprint); past a wall TIP it widens by `mesaTipSoften` × overshoot so
  the headland sinks away as a slope instead of a naked cliff. Wall
  footprints come from the same `GameConfig.hazards` spec the sim reads, so
  the seam can't desync. KNOWN TRADE-OFF: the sim is 2D, so ships flying an
  outboard go-around route pass visually through mesa ground that sits
  above the flight plane — `mesaTopY` is the dial if that reads badly. SURFACE: the owner-authored seamless tile
  (`planet.texture.file` under `client/public/textures/`, world-planar UVs
  at `tileSize` units/repeat) on DIFFUSE under the scene lights — never
  emissive (gotcha #9 white-out) — smooth-shaded, brightness/warmth via
  `texture.tint`. Failure paths never go black: a missing/broken file falls
  back to plain `paletteHigh` sand (self-heals when the file lands);
  `texture.file: ""` opts into the texture-less faceted mode (flat facets +
  height-banded palette + per-face jitter). The scene retints too:
  `planet.clearColor` replaces `scene.clearColor`, `planet.hemiGround`
  replaces the hemispheric ground fill (warm sand bounce on ship
  undersides). Storm clouds, combat nebulas, the Arena grid, and the IBL
  environment texture are untouched.
- **CONTRAST BUDGET gotcha**: all glow FX are tuned against near-black
  space. The planet palette must stay dusk-dark — if bolts/trails read
  washed out on a planet map, DARKEN `GameConfig.planet` colors, don't
  touch the FX.
- **Not yet**: scattered mesa/outcrop meshes beyond the heightfield noise, a
  MapEditor environment toggle (drafts test-fly as "space"), more themes
  (ocean, ice, derelict-hull surface).

## Scoreboard identity (ScoreSchema / ScoreBoard)

**THE INVARIANT: a scoreboard row belongs to a PILOT, never to a seat.**
Breaking this is what produced the 2026-08-21 bug report — a human finishing
with 54 kills whose whole match showed on a bot's name.

Online (`BattleRoom` + `server/src/schema/BattleState.ts`), `state.scores` is
keyed two ways:

- `ai:<seatId>` — a seat's own bot ledger. Minted for every seat in
  `buildFleet` and scored on whenever the seat is AI-flown.
- `pilot:<key>` — one human's ledger. Created in `attachPilotRow` on join,
  **resumed** on rejoin, and it follows the pilot from seat to seat.

`Seat.scoreRowId` is the indirection that makes this work. Kill attribution
(`lastHitBy`) still trades in *seat* ids, because that is what the sim's
events carry; `rowForSeat` resolves victim and shooter through the seat's
**current** occupant at `shipDied` time, so credit always lands on whoever is
actually flying. The three occupancy sites — `onJoin`, `onLeave`, and the
reconnection reclaim — call `attachPilotRow`/`detachPilotRow`; there is
deliberately no "rename the row" path any more (the old `syncScoreIdentity`
was exactly that, and was the defect).

Gotchas worth keeping:

- **A leave never renames or deletes a pilot's row.** It clears `owner` and
  hands the *seat* back to its bot ledger. The tally stays on the board.
- **Pilot rows key by sanitized NAME, not session.** A page reload — which
  both the end-banner Enter and Esc paths do — arrives as a brand-new
  sessionId and claims whatever seat is free, so name is the only handle that
  survives it. Accepted cost, documented at `pilotRowKey`: two pilots typing
  the same callsign share a row. Anonymous joins get a session-scoped row so
  they don't all collide in one bucket.
- **`owner`, not the ship id, answers "which row is mine".** The client test
  is `owner === net.sessionId` (`NetworkGame.scoreRows`). An `id === myKey`
  match is the seat-owned thinking that caused the bug.
- **`frozen`** marks a bot ledger parked while a human holds its seat. The
  client hides frozen rows whose tally is all-zero (pure noise); a bot that
  scored *before* the human sat down keeps its earned row.
- **The banner is not an independent counter.** `NetworkGame.recordKill`
  still increments locally for instant feedback, but each scoreboard rebuild
  reconciles `playerKills`/`score` against the replicated row — otherwise a
  rejoining pilot's banner reads 0 beside a row reading 10/11/1600, which is
  precisely the third symptom in the original report.

Offline (`client/src/game/ScoreBoard.ts`) needs no equivalent machinery: a
solo match has no join/leave, so a `Ship` instance *is* a stable pilot
identity for the whole match. If seat handover ever comes to solo (hot-seat,
AI takeover), that map must move off `Ship` the same way `ScoreSchema` moved
off the seat id.

## Splash flow (loadout front door / intro gate)
- `main.ts` owns a small state machine; the current state lives in
  `data-state` on `#splash` and ALL visibility is CSS keyed off that
  attribute (no JS show/hide). States: `factionSelect` (the loadout frame —
  the front door for EVERYONE), `intro` (one-iteration story crawl over the
  poster; `animationend` on `#splash-story` advances; SKIP INTRO + key hint
  live in `#splash-rail`, an intro-only copy of the loadout's footer-rail
  chrome), `settings` (the tuning overlay).
- The intro is a GATE, not a landing: first-timers hit it when step 1 (MODE)
  advances to the hangar (`LoadoutActions.firstRunIntro` returns true,
  `introReturn = "hangar"`), and `finishIntro()` resumes the menu at step 2
  via `menu.enterHangar()` — the crawl ends on "Choose your side," and the
  hangar IS that choice. Replay Intro (`introReturn = "stay"`) returns to
  whatever step the menu was on. `markIntroSeen()` fires on finish OR skip.
- The same Enter keystroke that starts the gated intro must not also skip
  it: LoadoutMenu `preventDefault()`s its Enter, and main.ts's intro skip
  ignores `defaultPrevented` events (both handlers share `window`).
- Audio unlock: one-time `pointerdown`/`keydown` listeners call
  `unlockAudio()` on the first gesture (guarded so in-game input never
  restarts menu music). Splash music goes through a raw Web Audio
  `AudioContext` (NOT `<audio>`, which extensions auto-mute) and is
  idempotent across repeat gestures.
- The story crawl runs ONE iteration (`forwards`), paused except in the
  `intro` state; re-entry re-arms it by resetting the inline animation
  (`restartCrawl()`).

## Loadout + LoadoutMenu + ShipPreview (splash side/ship select)
- `Loadout.ts`: the `PlayerLoadout {faction, shipType}` type + localStorage
  persistence under `lastMeridian_faction` / `lastMeridian_ship` /
  `lastMeridian_introSeen` / `lastMeridian_mode` (solo|online) /
  `lastMeridian_pilotName` (the old single-JSON `space-duel-loadout` key is
  still read as a fallback and removed on save). Loads are validated against
  `GameConfig.factionShips` (a saved ship that no longer exists falls back to
  the faction's first ship). `hasSavedLoadout()` ("did the player ever pick?")
  is deliberately separate from `loadSavedLoadout()` (which falls back to
  GameConfig defaults) — only a real save (plus a seen intro) unlocks the
  step-1 CONTINUE relaunch.
  `Game` takes the loadout as a constructor param and copies it —
  `GameConfig.player.faction/shipType` remain the build-time DEFAULTS only.
- `LoadoutMenu.ts`: plain-DOM THREE-STEP flow injected into `#loadout`,
  rendered inside a fixed frame that cannot overlap on short screens: a
  3-row grid of header rail (title · step dots MODE/HANGAR/MISSION · gold
  PILOT chip) / scrollable stage / footer rail (CONTROLS + REPLAY INTRO +
  MATCH SETTINGS links · BACK + NEXT/LAUNCH · key hint). Card heights scale
  with the viewport (`clamp(..vh..)`), the stage scrolls as a last resort,
  and nothing is position:fixed — that trio is the layout contract; don't
  reintroduce hard min-heights or centered-flex overflow. The steps:
  1. MODE — solo vs. multiplayer as big headline boxes + the callsign as a
     "pilot registration" input (feeds the PILOT chip live; persists per
     keystroke via `savePilotName`, always set as a DOM property, never
     interpolated into innerHTML — sanitizePilotName allows `<>&`).
  2. HANGAR — faction cards → the selected side's roster column beside the
     live preview panel (3D turntable + full stat bars).
  3. MISSION — solo: difficulty + arena cards; online: a quick-match/invite
     briefing instead (the server owns the battlefield, so no pickers).
  Fully keyboard-driven (←/→ select, ↑/↓ row, ENTER next-then-launch, ESC
  back — LoadoutMenu owns Enter in factionSelect; a Tab-focused button keeps
  its native Enter-click). LAUNCH fires `onPlay(mode)` with the step-1
  choice; an invite link preselects online. Returning players (intro seen +
  saved loadout) get a gold CONTINUE CTA on step 1 — Enter's default — that
  fires `onPlay(mode)` immediately with the saved loadout (the old
  quick-play screen, folded into the frame); NEXT drops to the secondary
  dress beside it. Advancing MODE → HANGAR first offers main.ts the
  `firstRunIntro` gate (see "Splash flow" above).
  Stats read straight from `GameConfig.shipTypes`, normalized against
  catalog maxima. Every selection change saves immediately; `commit()`
  persists + detaches the key handler before the Game's own keys come up.
  The footer's action links come from main.ts as `LoadoutActions`
  callbacks; the flight-controls overlay (`#controls-overlay`, index.html)
  replaces the old always-visible key list — CLOSE/backdrop/Esc dismiss it.
  The nebula backdrop behind the frame is `--splash-bg` (set by main.ts
  from `images/Meridian-Splash.jpg`, BASE_URL-resolved) under a gradient
  scrim, keyed to `data-state="factionSelect"`.
- `ShipPreview.ts`: a SECOND, standalone Babylon engine/scene for the splash
  only — one live rotating GLB ("hangar" turntable) + cached one-frame
  data-URL thumbnails for the ship cards (never a render loop per card).
  Reuses `AssetLoader.loadModelTemplate` so the same `GameConfig.shipModels`
  corrections apply, and the same space-backdrop IBL so the PBR metal hulls
  don't render flat. Created lazily on first `factionSelect`, `stop()`ed when
  leaving the state, `dispose()`d at game launch. Its canvas is ONE shared
  element that LoadoutMenu re-adopts after every innerHTML re-render (engine
  needs `preserveDrawingBuffer` for the thumbnail readback). Tuning lives in
  `GameConfig.shipPreview`.
- Fast entry invariants: the saved loadout is preselected everywhere,
  a returning player relaunches with a single Enter (CONTINUE on step 1),
  and the end-of-match restart (`RESTART_FLAG`) skips the splash entirely
  and replays the saved loadout.

## Match settings (TuningSchema + ConfigOverrides + SettingsMenu)
- Dev/playtest tuning GUI, reachable as splash state `settings` (the "Match
  Settings" link in the loadout's footer rail; BACK or Esc returns to
  wherever the user came from). Three pieces:
  - `TuningSchema.ts` — the CURATED declarative knob list (`{path, label,
    kind, min, max, step, options, hint}` grouped into sections; kinds:
    `number` = slider+field, `boolean` = checkbox, `choice` = dropdown over
    `options` — currently unused but still supported end-to-end). The GUI
    renders itself from this; adding an entry is the WHOLE job of exposing
    a new knob (it auto-persists and round-trips through JSON).
    Deliberately gameplay-only (~70 knobs: arena/asteroids, per-ship stats,
    weapons, wing/fleets, AI/commander, sensors, objective) — juice/visuals
    stay out. `hint` is REQUIRED and plain-language: it feeds each row's
    clickable ⓘ popover (what the knob does in play + its default), written
    for testers who've never read GameConfig.ts. A group can carry a `note`
    — one line of shared context rendered under its header (e.g. "Enemy
    Fleet: the AI flies the side you didn't pick") — instead of repeating
    the same caveat in every row's hint. The wing is exposed as the three
    "Your Wing" ROLE-COUNT rows (`player.wingmen.composition.*`), NOT
    per-slot dropdowns — the old slot dropdowns edited legacy arrays the
    sim no longer reads.
  - `ConfigOverrides.ts` — a sparse `{dot-path: value}` override map
    persisted under `lastMeridian_tuning`, written INTO the live GameConfig
    object. Every external value (localStorage, pasted JSON) is validated
    against the schema and clamped to its bounds. Source defaults are
    captured before the first write, so reset always recovers them.
  - `SettingsMenu.ts` — the plain-DOM screen (slider + number field per
    knob, checkboxes for booleans, collapsible groups, per-row + arm-to-
    confirm global reset). COPY SETUP / PASTE SETUP round-trip the override
    blob so testers can share setups; the JSON textarea stays hidden until
    PASTE opens it (or COPY falls back to it when the clipboard is blocked)
    — raw JSON never sits on the screen by default.
- KEY INVARIANT: `applyStoredOverrides()` must run before ANYTHING reads
  GameConfig — main.ts calls it at module init, ahead of both Game-
  construction paths (splash launch and the `RESTART_FLAG` relaunch).
  Because every system copies its config at construction, that single call
  is the entire "apply" step; edits take effect on the NEXT launch, never
  mid-match (live tuning is deliberately out of scope).
- The override JSON blob is the planned MULTIPLAYER host match-config
  document (docs/MULTIPLAYER.md): the schema doubles as the server settings
  surface, and a host's blob is what the server would apply before a match.
- Gotcha: `LoadoutMenu`'s keydown handler ignores events targeting
  INPUT/TEXTAREA — the settings overlay can sit above the (still-attached)
  loadout menu, and the menu's `preventDefault` on arrows would otherwise
  freeze the sliders/number fields.

## Map editor (MapEditor.ts)
- ADMIN/AUTHORING tooling, the second sanctioned splash-menu exception
  alongside match settings: splash state `mapEditor` ("Map Editor" in the
  loadout footer rail; Esc/BACK returns). A top-down 2D canvas of the board
  (+X right, +Z up — enemy carrier at the top) plus a side panel. Brushes:
  nebula / storm / rock field / wreck / station — click stamps (hold to drag
  into place), drag moves, scroll over a shape resizes (zone radius / wreck
  scale), right-click or Delete erases. The two carriers are permanent
  singletons dragged along the lane (x = 0; `carrierZ` is Z-only by design).
  Stations are position-only markers (their dashed ring is drawn at the real
  `GameConfig.stations.captureRadius` — a global knob, so no per-station
  resize) exporting to `MapConfig.stations` fractions.
- BRUSHES ARE STICKY: editing a placed shape's attributes — zone radius
  (panel field or scroll), or any wreck field (heading/scale/spin
  rates/source) — re-seeds that kind's brush, so the next stamp repeats the
  last-tuned values and the ghost preview shows exactly what will land.
  Per-kind and session-only (reload restores the stock defaults; the sticky
  values are NOT part of the persisted draft).
- OUTPUT IS CODE, not runtime content: COPY MAP emits a paste-ready MAPS
  entry for `shared/src/Maps.ts` as TS SOURCE in the catalog's hand-written
  style (bare keys, zones inline one per line — `tsSource`), plus a comment
  reminding to extend the `ConcreteMapId` union. Committed maps work
  everywhere (solo + online) with zero wire/protocol changes; the editor
  never adds maps at runtime. IMPORT round-trips a copied snippet (or bare
  MapConfig JSON): `quoteBareKeys` re-quotes identifiers + drops trailing
  commas via a string-aware scanner, then JSON.parse — catalog entries with
  computed values (`Math.PI / 2`) won't import; use LOAD PRESET for those.
- UNIT CONVERSION IS HIDDEN: the editor works in world units everywhere;
  nebula/storm zones convert to arena-half-extent FRACTIONS on export
  (asteroid regions + hazards stay world-space), and back on import/preset
  load — the MapConfig split never reaches the author.
- The draft auto-saves to `lastMeridian_mapDraft` on every edit AS the
  exported MapConfig shape, so one load path (`loadMap`) serves presets,
  imports, and reload recovery alike.
- TEST FLIGHT launches a solo match on the draft via the shared
  `applyMapConfig` (the applier body of `applyMap`, taking a map VALUE
  instead of a catalog id) — deliberately WITHOUT the match-settings
  override hooks, so the draft plays exactly as designed. A
  `lastMeridian_testFlight` sessionStorage flag makes end-of-match
  Enter-restarts (fresh page loads) replay the draft; any normal solo
  launch clears it.
- Gotcha: the root is `display:none` until the state flips, so canvas
  sizing can't happen at construction — main.ts calls `onShown()` on every
  state entry to size the backing store (devicePixelRatio-aware).
