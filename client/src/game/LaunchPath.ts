import { GameConfig, type Mothership, type ShipPose } from "@space-duel/shared";

export interface LaunchPose {
  height: number;
  pitch: number;
}

function forwardDistance(home: Mothership, position: { x: number; z: number }): number {
  return (position.x - home.position.x) * Math.sin(home.rotationY)
    + (position.z - home.position.z) * Math.cos(home.rotationY);
}

function sampleDistance(home: Mothership, distance: number, out: LaunchPose): void {
  const cfg = GameConfig.launch.bayFlightPath[home.faction];
  const length = GameConfig.launch.riseDistance;
  const t = length > 0 ? Math.max(0, Math.min(1, (distance - cfg.riseStart) / length)) : 1;
  // Zero vertical velocity AND acceleration at both ends: tilt and level
  // gently. The full arc may continue beyond the automatic catapult's exit.
  const eased = t * t * t * (t * (t * 6 - 15) + 10);
  const height = home.position.y + cfg.height;
  out.height = height * (1 - eased);
  const slope = length > 0 ? -height * 30 * t * t * (1 - t) * (1 - t) / length : 0;
  out.pitch = -Math.atan(slope); // Babylon +Z nose: negative X is nose-up.
}

/** Stateless path sample, also used to check geometry and pitch continuity. */
export function sampleLaunchPath(
  home: Mothership,
  position: { x: number; z: number },
  launching: boolean,
  out: LaunchPose,
): void {
  out.height = out.pitch = 0;
  if (launching) sampleDistance(home, forwardDistance(home, position), out);
}

/** Per-ship visual climb that survives the handoff from catapult to steering. */
export class LaunchPath implements LaunchPose {
  height = 0;
  pitch = 0;
  private active = false;
  private wasLaunching = false;
  private distance = 0;
  private lastX = 0;
  private lastZ = 0;

  update(home: Mothership, pose: ShipPose, launching: boolean, deltaSeconds = 0): void {
    launching = launching && pose.isAlive;
    const freshLaunch = launching && !this.wasLaunching;
    const step = Math.hypot(pose.position.x - this.lastX, pose.position.z - this.lastZ);
    if (freshLaunch) {
      this.active = true;
      this.distance = forwardDistance(home, pose.position);
    } else if (!pose.isAlive || step > GameConfig.net.teleportSnapUnits) {
      // Death/jump arrivals must not inherit the previous launch's attitude.
      this.active = false;
    } else if (this.active) {
      // Once steering resumes, use distance actually flown, even around a
      // turn, with a minimum settling pace if the pilot coasts/stops. Never
      // run the climb backward or snap flat when launching clears.
      this.distance = launching
        ? Math.max(this.distance, forwardDistance(home, pose.position))
        : this.distance + Math.max(step, GameConfig.launch.riseMinSpeed * Math.max(0, deltaSeconds));
    }
    this.wasLaunching = launching;
    this.lastX = pose.position.x;
    this.lastZ = pose.position.z;
    this.height = this.pitch = 0;
    if (!this.active) return;
    sampleDistance(home, this.distance, this);
    if (this.distance >= GameConfig.launch.bayFlightPath[home.faction].riseStart + GameConfig.launch.riseDistance) {
      this.active = false;
    }
  }
}
