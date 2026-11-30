import * as THREE from 'three/webgpu';
import type { Track } from './track';
import type { Controls } from './input';
import type { Car } from './car';

/**
 * A simple racing-line follower: aims at a point ahead on the centreline and
 * picks a target speed from the tightest curvature coming up.
 *
 * Used for the "let it drive" mode and for automated handling checks.
 */
export class Autopilot {
  readonly controls: Controls = { throttle: 0, brake: 0, steer: 0 };
  /** Lateral grip budget, m/s². Lower = more conservative. */
  grip = 26;
  /** How hard to pull back towards the centreline (pure pursuit alone cuts corners). */
  crossTrack = 1.2;
  /** Line to follow, metres right of the centreline at sample i (the pit lane). */
  laneOffset: ((i: number) => number) | null = null;
  /** Speed cap at sample i, m/s (pit limiter, or 0 at the spot to stop). */
  speedCap: ((i: number) => number) | null = null;
  private readonly tmp = new THREE.Vector3();
  private readonly aimPt = new THREE.Vector3();

  constructor(private readonly track: Track) {}

  update(car: Car, idx: number): Controls {
    const { samples } = this.track;
    const n = samples.length;
    const speed = Math.max(0, car.telemetry.speed);

    // Steering: aim at a point further ahead the faster we go, but closer in
    // tight corners — a long look-ahead is what makes pure pursuit cut the apex.
    let kMax = 0;
    for (let j = 0; j < 14; j++) kMax = Math.max(kMax, Math.abs(samples[(idx + j) % n].k));
    const reach = Math.min(8 + speed * 0.45, 5 + 0.9 / Math.max(kMax, 0.02));
    const ai = (idx + Math.round(reach / 1.5)) % n;
    const aim = this.aimPt.copy(samples[ai].p);
    if (this.laneOffset) aim.addScaledVector(samples[ai].r, this.laneOffset(ai));
    const fwd = car.forward(this.tmp).setY(0).normalize();
    const toAim = new THREE.Vector3(aim.x - car.position.x, 0, aim.z - car.position.z).normalize();
    const cross = fwd.z * toAim.x - fwd.x * toAim.z; // >0: target is to the left
    const err = Math.atan2(-cross, fwd.dot(toAim));
    // Cross-track term (Stanley-style): steer back towards the centreline in
    // proportion to how far off it we are, gentler at speed.
    const lat = this.track.lateral(car.position, idx) - (this.laneOffset ? this.laneOffset(idx) : 0);
    const xt = Math.atan2(-this.crossTrack * lat, speed + 4);
    this.controls.steer = THREE.MathUtils.clamp((err + xt) * 2.6, -1, 1);

    // Speed: the slowest corner within braking distance sets the target.
    let target = 90;
    const horizon = Math.round((20 + speed * speed / 30) / 1.5);
    for (let j = 2; j < horizon; j++) {
      const k = Math.abs(samples[(idx + j) % n].k);
      if (k < 1e-4) continue;
      const vCorner = Math.sqrt(this.grip / k);
      const dist = j * 1.5;
      // Allow for braking at ~18 m/s² before the corner.
      const vAllowed = Math.sqrt(vCorner * vCorner + 2 * 18 * dist);
      if (vAllowed < target) target = vAllowed;
    }
    // Speed caps (pit limiter, stopping point): brake gently towards them.
    if (this.speedCap) {
      const capHorizon = Math.max(horizon, 60);
      for (let j = 0; j < capHorizon; j++) {
        const cap = this.speedCap((idx + j) % n);
        if (!Number.isFinite(cap)) continue;
        const vAllowed = Math.sqrt(cap * cap + 2 * 5 * Math.max(0, j * 1.5 - 1));
        if (vAllowed < target) target = vAllowed;
      }
    }
    const diff = target - speed;
    this.controls.throttle = diff > 0 ? Math.min(1, diff / 4) : 0;
    this.controls.brake = diff < -1.5 ? Math.min(1, -diff / 6) : 0;
    // Asked to stop: hold the brake once we're crawling (brake alone would reverse at a standstill).
    if (target < 0.3) {
      this.controls.throttle = 0;
      this.controls.brake = speed > 0.8 ? Math.max(this.controls.brake, 0.6) : 0;
    }
    return this.controls;
  }
}
