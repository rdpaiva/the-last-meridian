import type { TransformNode } from "@babylonjs/core/Meshes/transformNode";

import type { ShipPose, Mothership } from "@space-duel/shared";
import { LaunchPath } from "../LaunchPath";

/**
 * The Babylon depiction of one ship — the view half of the Ship/ShipView
 * split (docs/MULTIPLAYER.md, Phase 0). Owns the ship's scene root (the
 * loaded GLB clone or procedural mesh hierarchy) and, once per frame, copies
 * a ShipPose into it: position, heading, bank roll, enabled state.
 *
 * It reads the POSE INTERFACE, not the Ship class — today Game feeds it the
 * local sim's ships; in Phase 2 a network snapshot interpolation buffer
 * feeds remote ships through the exact same seam.
 *
 * Client-only player extras (EngineGlow, SecondaryThrusters, DamageFlash)
 * attach to `root` exactly as they did when Ship owned it.
 */
export class ShipView {
  private readonly launchPath = new LaunchPath();
  constructor(readonly root: TransformNode) {}

  /** Keep the gentle visual climb running after normal steering resumes. */
  updateLaunch(pose: ShipPose, home: Mothership, launching: boolean, deltaSeconds: number): void {
    this.launchPath.update(home, pose, launching, deltaSeconds);
    this.update(pose, this.launchPath.height, this.launchPath.pitch);
  }

  /** Copy the pose, with optional view-only launch height and nose pitch. */
  update(pose: ShipPose, heightOffset = 0, pitch = 0): void {
    this.root.position.x = pose.position.x;
    this.root.position.y = pose.position.y + heightOffset;
    this.root.position.z = pose.position.z;
    this.root.rotation.x = pitch;
    this.root.rotation.y = pose.rotationY;
    this.root.rotation.z = -pose.bankAngle;
    // setEnabled only on change: Babylon walks descendants on every call.
    if (this.root.isEnabled(false) !== pose.isAlive) {
      this.root.setEnabled(pose.isAlive);
    }
  }

  /** Tear down the scene nodes (match end / ship removal). */
  dispose(): void {
    this.root.dispose(false, false);
  }
}
