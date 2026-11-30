import * as THREE from 'three/webgpu';

const damp = (a: number, b: number, lambda: number, dt: number) => THREE.MathUtils.lerp(a, b, 1 - Math.exp(-lambda * dt));

/**
 * Spring-damped chase camera. Its heading lags the car's a little, so slides and
 * hard turn-in read on screen; the field of view opens up with speed.
 */
export class ChaseCamera {
  readonly camera: THREE.PerspectiveCamera;
  private heading = new THREE.Vector3(1, 0, 0);
  private pos = new THREE.Vector3();
  private look = new THREE.Vector3();
  private shake = 0;
  private orbit = 0;
  /** 0 = chase, 1 = cinematic orbit (grid / menus). */
  orbitMix = 1;
  /** A point of interest (a trackside board) to glance towards, and how much (0–1). */
  readonly focus = new THREE.Vector3();
  focusMix = 0;
  /** Road height under a point, so the camera never dips into a crest. */
  groundAt: (p: THREE.Vector3) => number = () => -Infinity;

  constructor(aspect: number) {
    this.camera = new THREE.PerspectiveCamera(60, aspect, 0.1, 5000);
  }

  snap(carPos: THREE.Vector3, carFwd: THREE.Vector3): void {
    this.heading.copy(carFwd).setY(0).normalize();
    this.pos.copy(carPos).addScaledVector(this.heading, -7).setY(carPos.y + 2.4);
    this.look.copy(carPos);
  }

  bump(amount: number): void {
    this.shake = Math.min(1, this.shake + amount);
  }

  update(dt: number, carPos: THREE.Vector3, carFwd: THREE.Vector3, speed: number, offTrack: boolean): void {
    const f = carFwd.clone().setY(0);
    if (f.lengthSq() > 1e-4) {
      f.normalize();
      this.heading.lerp(f, 1 - Math.exp(-5.5 * dt)).normalize();
    }
    const s = Math.abs(speed);
    const dist = 5.7 + Math.min(s, 80) * 0.01;
    const height = 1.85 + Math.min(s, 80) * 0.003;

    // Chase target.
    const chase = carPos.clone().addScaledVector(this.heading, -dist);
    chase.y = carPos.y + height;
    // Look along the car's real (pitched) direction so hills read as hills.
    const lookChase = carPos.clone().addScaledVector(this.heading, 4.5);
    lookChase.y += 0.9 + carFwd.y * 4.5;

    // Slow orbit for the grid / intro shot.
    this.orbit += dt * 0.16;
    const orbitPos = carPos.clone().add(new THREE.Vector3(Math.cos(this.orbit) * 7.5, 2.0 + Math.sin(this.orbit * 0.7) * 0.6, Math.sin(this.orbit) * 7.5));
    const lookOrbit = carPos.clone().setY(carPos.y + 0.5);

    // Glance: turn the view part of the way towards the board and swing the
    // camera a little to that side, so the panel reads face-on for longer.
    if (this.focusMix > 0.001) {
      const g = this.focusMix;
      lookChase.lerp(this.focus, 0.42 * g);
      const toFocus = this.focus.clone().sub(carPos).setY(0);
      const side = Math.sign(toFocus.x * -this.heading.z + toFocus.z * this.heading.x);
      chase.addScaledVector(new THREE.Vector3(-this.heading.z, 0, this.heading.x), -side * 1.6 * g);
      chase.y += 0.5 * g;
    }

    const desired = chase.lerp(orbitPos, this.orbitMix);
    const lookAt = lookChase.lerp(lookOrbit, this.orbitMix);

    const stiff = THREE.MathUtils.lerp(9, 3, this.orbitMix);
    this.pos.x = damp(this.pos.x, desired.x, stiff, dt);
    this.pos.z = damp(this.pos.z, desired.z, stiff, dt);
    this.pos.y = damp(this.pos.y, desired.y, stiff * 0.7, dt);
    const floor = this.groundAt(this.pos) + 1.1;
    if (this.pos.y < floor) this.pos.y = floor;
    this.look.lerp(lookAt, 1 - Math.exp(-14 * dt));

    // Kerb / off-track rumble and a whisper of high-speed vibration.
    if (offTrack && s > 5) this.shake = Math.min(1, this.shake + dt * 2.5);
    this.shake = Math.max(0, this.shake - dt * 2.2);
    const jitter = this.shake * 0.09 + Math.min(s / 85, 1) * 0.012;
    const t = performance.now() * 0.001;
    this.camera.position.set(
      this.pos.x + Math.sin(t * 47) * jitter,
      this.pos.y + Math.sin(t * 61 + 1) * jitter,
      this.pos.z + Math.sin(t * 53 + 2) * jitter,
    );
    this.camera.lookAt(this.look);

    const fov = 58 + Math.min(s / 80, 1) ** 1.3 * 14;
    // A slight zoom while glancing helps the board text read.
    const glanceFov = THREE.MathUtils.lerp(fov, 48, this.focusMix * 0.6);
    this.camera.fov = damp(this.camera.fov, THREE.MathUtils.lerp(glanceFov, 50, this.orbitMix), 4, dt);
    this.camera.updateProjectionMatrix();
  }
}
