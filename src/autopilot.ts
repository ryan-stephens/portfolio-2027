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
  private readonly tmp = new THREE.Vector3();

  constructor(private readonly track: Track) {}

  update(car: Car, idx: number): Controls {
    const { samples } = this.track;
    const n = samples.length;
    const speed = Math.max(0, car.telemetry.speed);

    // Steering: aim at a point further ahead the faster we go.
    const lookAhead = Math.round((8 + speed * 0.45) / 1.5);
    const aim = samples[(idx + lookAhead) % n].p;
    const fwd = car.forward(this.tmp).setY(0).normalize();
    const toAim = new THREE.Vector3(aim.x - car.position.x, 0, aim.z - car.position.z).normalize();
    const cross = fwd.z * toAim.x - fwd.x * toAim.z; // >0: target is to the left
    const err = Math.atan2(-cross, fwd.dot(toAim));
    this.controls.steer = THREE.MathUtils.clamp(err * 2.6, -1, 1);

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
    const diff = target - speed;
    this.controls.throttle = diff > 0 ? Math.min(1, diff / 4) : 0;
    this.controls.brake = diff < -1.5 ? Math.min(1, -diff / 6) : 0;
    return this.controls;
  }
}
