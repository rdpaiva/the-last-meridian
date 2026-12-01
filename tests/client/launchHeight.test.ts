import { describe, expect, it } from "vitest";
import { Matrix, Vector3 } from "@babylonjs/core/Maths/math.vector";
import { NullEngine } from "@babylonjs/core/Engines/nullEngine";
import { Scene } from "@babylonjs/core/scene";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { GameConfig, Mothership, type Faction } from "@space-duel/shared";
import { LaunchPath, sampleLaunchPath } from "../../client/src/game/LaunchPath";
import { ShipView } from "../../client/src/game/view/ShipView";

function launchPose(home: Mothership, position: { x: number; z: number }, launching = true) {
  const out = { height: 0, pitch: 0 };
  sampleLaunchPath(home, position, launching, out);
  return out;
}
function launchHeight(home: Mothership, position: { x: number; z: number }, launching: boolean) {
  return launchPose(home, position, launching).height;
}

describe("launch bay flight path", () => {
  it.each(["humans", "machines"] as Faction[])("keeps the %s queue low, then rises only beyond its bay mouth", faction => {
    const home = new Mothership(new Vector3(12, GameConfig.mothership.yLevel, -80), faction === "humans" ? 0 : Math.PI, faction);
    const forward = home.getLaunchForward();
    const cfg = GameConfig.launch.bayFlightPath[faction];
    const point = (distance: number) => ({ x: home.position.x + forward.x * distance, z: home.position.z + forward.z * distance });
    const low = home.position.y + cfg.height;
    for (const bay of [0, 1]) {
      const p = home.getLaunchStartPosition(bay);
      expect(launchHeight(home, p, true)).toBeCloseTo(-6.5);
      p.x -= forward.x * GameConfig.launch.queueSpacing * 4;
      p.z -= forward.z * GameConfig.launch.queueSpacing * 4;
      expect(launchHeight(home, p, true)).toBeCloseTo(low);
    }
    expect(launchHeight(home, point(cfg.riseStart), true)).toBe(low);
    expect(launchHeight(home, point(cfg.riseStart + GameConfig.launch.riseDistance / 2), true)).toBeCloseTo(low / 2);
    expect(launchHeight(home, point(cfg.riseStart + GameConfig.launch.riseDistance), true)).toBeCloseTo(0);
    const end = point(cfg.riseStart + GameConfig.launch.riseDistance);
    expect(launchHeight(home, end, true)).toBeCloseTo(launchHeight(home, end, false));
    // Ordinary flight/jump arrivals do not drop back into the launch path.
    expect(launchHeight(home, home.getLaunchStartPosition(), false)).toBe(0);
  });

  it.each(["humans", "machines"] as Faction[])("smoothly aligns the %s nose with the climb", faction => {
    const yaw = faction === "humans" ? 0 : Math.PI;
    const home = new Mothership(new Vector3(0, GameConfig.mothership.yLevel, 0), yaw, faction);
    const forward = home.getLaunchForward();
    const start = GameConfig.launch.bayFlightPath[faction].riseStart;
    const end = start + GameConfig.launch.riseDistance;
    const point = (d: number) => ({ x: forward.x * d, z: forward.z * d });
    const sample = (d: number) => launchPose(home, point(d));
    // The visual nose follows the actual path tangent throughout the climb.
    for (const t of [0.01, 0.1, 0.25, 0.5, 0.75, 0.9, 0.99]) {
      const d = start + (end - start) * t;
      const slope = (sample(d + 0.001).height - sample(d - 0.001).height) / 0.002;
      const nose = Vector3.TransformNormal(Vector3.Forward(), Matrix.RotationYawPitchRoll(yaw, sample(d).pitch, 0));
      expect(nose.y).toBeGreaterThan(0);
      expect(nose.y / Math.hypot(nose.x, nose.z)).toBeCloseTo(slope, 6);
      expect(Math.atan2(nose.x, nose.z)).toBeCloseTo(yaw);
    }
    for (const d of [start - 1, start, end, end + 1]) expect(sample(d).pitch).toBeCloseTo(0);
    // Pitch rate also eases to zero at both joins (no sudden tilt/level snap).
    expect(Math.abs(sample(start + 0.001).pitch / 0.001)).toBeLessThan(0.00001);
    expect(Math.abs(sample(end - 0.001).pitch / 0.001)).toBeLessThan(0.00001);
    const out = sample((start + end) / 2);
    sampleLaunchPath(home, point(start), false, out);
    expect(out).toEqual({ height: 0, pitch: 0 });
  });

  it.each(["humans", "machines"] as Faction[])("gives %s enough time to tilt and level gently", faction => {
    const home = new Mothership(new Vector3(0, GameConfig.mothership.yLevel, 0), 0, faction);
    const start = GameConfig.launch.bayFlightPath[faction].riseStart;
    // Sample at maximum catapult speed: slower ships only make this gentler.
    const dt = 1 / 120;
    const duration = GameConfig.launch.riseDistance / GameConfig.launch.launchSpeed;
    expect(duration).toBeGreaterThan(1.3);
    let previousPitch = 0;
    let maxRate = 0;
    let maxPitch = 0;
    for (let time = 0; time < duration + dt; time += dt) {
      const pose = launchPose(home, { x: 0, z: start + time * GameConfig.launch.launchSpeed });
      maxRate = Math.max(maxRate, Math.abs(pose.pitch - previousPitch) / dt);
      maxPitch = Math.max(maxPitch, Math.abs(pose.pitch));
      previousPitch = pose.pitch;
    }
    expect(maxPitch * 180 / Math.PI).toBeLessThan(6);
    expect(maxRate * 180 / Math.PI).toBeLessThan(14);
    expect(launchPose(home, { x: 0, z: start + GameConfig.launch.riseDistance }).pitch).toBeCloseTo(0);
  });

  it.each(["humans", "machines"] as Faction[])("finishes the %s climb through handoff and turns without snapping or reversing", faction => {
    const home = new Mothership(new Vector3(0, GameConfig.mothership.yLevel, 0), 0, faction);
    const start = GameConfig.launch.bayFlightPath[faction].riseStart;
    const path = new LaunchPath();
    const pose = { position: new Vector3(0, 0, start), rotationY: 0, bankAngle: 0, isAlive: true };
    path.update(home, pose, true);
    pose.position.z += 30;
    path.update(home, pose, true);
    const height = path.height, pitch = path.pitch;
    path.update(home, pose, false); // network launch flag can clear between poses
    expect(path.height).toBe(height);
    expect(path.pitch).toBe(pitch);
    // Turn sideways, then back toward home: progress must stay monotonic.
    for (let i = 0; i < 120; i++) {
      const previous = path.height;
      if (i < 60) pose.position.x += 1; else pose.position.z -= 1;
      path.update(home, pose, false);
      expect(path.height).toBeGreaterThanOrEqual(previous);
    }
    expect(path.height).toBeCloseTo(0);
    expect(path.pitch).toBeCloseTo(0);
    // Returning to the bay during ordinary flight must not replay the climb.
    pose.position.set(0, 0, start);
    path.update(home, pose, false);
    expect(path.height).toBe(0);
    // Respawn starts a fresh launch; death and jump arrivals clear it.
    path.update(home, pose, true);
    expect(path.height).toBe(-6.5);
    pose.isAlive = false;
    path.update(home, pose, true);
    expect(path.height).toBe(0);
    pose.isAlive = true;
    path.update(home, pose, true);
    pose.position.x += GameConfig.net.teleportSnapUnits + 1;
    path.update(home, pose, false);
    expect(path.height).toBe(0);
    expect(path.pitch).toBe(0);
  });

  it.each([30, 60, 144])("settles after handoff even without thrust at %i fps, while respecting pause", fps => {
    const home = new Mothership(new Vector3(0, GameConfig.mothership.yLevel, 0), 0, "humans");
    const path = new LaunchPath();
    const pose = { position: new Vector3(0, 0, GameConfig.launch.bayFlightPath.humans.riseStart + 30), rotationY: 0, bankAngle: 0, isAlive: true };
    path.update(home, pose, true);
    const height = path.height;
    path.update(home, pose, false, 0);
    expect(path.height).toBe(height);
    for (let i = 0; i < fps; i++) path.update(home, pose, false, 1 / fps);
    expect(path.height).toBeGreaterThan(height);
    expect(path.height).toBeLessThan(0);
    for (let i = 0; i < fps * 2; i++) path.update(home, pose, false, 1 / fps);
    expect(path.height).toBeCloseTo(0);
    expect(path.pitch).toBeCloseTo(0);
  });

  it("keeps launch height out of the combat pose and clears it for normal flight", () => {
    const engine = new NullEngine();
    try {
      const view = new ShipView(new TransformNode("ship", new Scene(engine)));
      const pose = { position: new Vector3(1, 0, 2), rotationY: 0, bankAngle: 0, isAlive: true };
      view.update(pose, -6.5, -0.2);
      expect(view.root.rotation.x).toBe(-0.2);
      expect(view.root.position.y).toBe(-6.5);
      expect(pose.position.y).toBe(0);
      view.update(pose);
      expect(view.root.position.y).toBe(0);
      expect(view.root.rotation.x).toBe(0);
    } finally { engine.dispose(); }
  });
});
