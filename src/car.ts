import * as THREE from 'three/webgpu';
import { color, float, mix, select, sin, time, uniform } from 'three/tsl';
import RAPIER from '@dimforge/rapier3d';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import type { Controls } from './input';

export interface CarModel {
  body: THREE.Object3D;
  wheelF: THREE.Object3D;
  wheelR: THREE.Object3D;
}

/** Load the Blender-built car (tools/blender/build_car.py → public/models/car.glb). */
export async function loadCarModel(url = '/models/car.glb'): Promise<CarModel> {
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  const gltf = await loader.loadAsync(url);
  const get = (name: string) => {
    const o = gltf.scene.getObjectByName(name);
    if (!o) throw new Error(`car.glb is missing "${name}"`);
    return o;
  };
  return { body: get('Body'), wheelF: get('Wheel_F'), wheelR: get('Wheel_R') };
}

/**
 * The car. Physics is Rapier's ray-cast vehicle; the body is an original,
 * stylised open-wheeler modelled by tools/blender/build_car.py.
 *
 * Local frame: +x forward, +y up, +z right.
 */

export const TUNING = {
  mass: 790,
  engineForce: 9800,
  reverseForce: 2600,
  brakeForce: 150,
  maxSteer: 0.42,
  steerAtSpeed: 0.12,
  steerSpeedRef: 60,
  steerRate: 5.5,
  drag: 0.62,
  downforce: 1.15,
  rollingResistance: 45,
  frictionSlip: 3.4,
  sideFriction: 1.25,
  // Stiffer than before so fast compressions (Eau Rouge) don't bottom out;
  // ride height raised slightly so the floor clears the road under full downforce.
  suspensionStiffness: 60,
  suspensionCompression: 5.4,
  suspensionRelaxation: 4.6,
  suspensionRest: 0.21,
  suspensionTravel: 0.16,
  /** Progressive bump stop: extra spring (N/m) once compression passes 55% of travel. */
  bumpStop: 90000,
  offTrackDrag: 2400,
};

const WHEEL_R = 0.36;
// Wheel hard points: front-left, front-right, rear-left, rear-right.
const WHEELS: Array<{ x: number; z: number; front: boolean }> = [
  { x: 1.62, z: -0.82, front: true },
  { x: 1.62, z: 0.82, front: true },
  { x: -1.48, z: -0.84, front: false },
  { x: -1.48, z: 0.84, front: false },
];

/** Speeds (m/s) at which each gear tops out. 8 gears like the real thing. */
const GEAR_TOP = [14, 23, 32, 41, 50, 60, 71, 86];
const IDLE_RPM = 2400;
const BAND_BOTTOM = 7600;
const BAND_TOP = 9200;

export interface Telemetry {
  speed: number;
  kmh: number;
  gear: number;
  rpm: number;
  throttle: number;
  slip: number;
  offTrack: boolean;
}

export class Car {
  readonly body: RAPIER.RigidBody;
  readonly vehicle: RAPIER.DynamicRayCastVehicleController;
  readonly root = new THREE.Group();
  private readonly wheelPivots: THREE.Object3D[] = [];
  private readonly wheelSpinners: THREE.Object3D[] = [];
  private steer = 0;
  private readonly brakeGlow = uniform(0);
  readonly telemetry: Telemetry = { speed: 0, kmh: 0, gear: 1, rpm: IDLE_RPM, throttle: 0, slip: 0, offTrack: false };

  // Render interpolation between physics steps.
  private readonly prevPos = new THREE.Vector3();
  private readonly prevQuat = new THREE.Quaternion();
  private readonly currPos = new THREE.Vector3();
  private readonly currQuat = new THREE.Quaternion();

  constructor(private readonly world: RAPIER.World, model: CarModel) {
    const bodyDesc = RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(0, 1, 0)
      .setCcdEnabled(true)
      .setLinearDamping(0.05)
      .setAngularDamping(0.6);
    this.body = world.createRigidBody(bodyDesc);
    const collider = RAPIER.ColliderDesc.cuboid(2.35, 0.24, 0.92)
      .setTranslation(0, 0.18, 0)
      .setFriction(0.2)
      .setRestitution(0.1)
      .setMassProperties(
        TUNING.mass,
        { x: 0.05, y: -0.12, z: 0 },
        { x: 230, y: 1700, z: 1500 },
        { x: 0, y: 0, z: 0, w: 1 },
      );
    world.createCollider(collider, this.body);

    this.vehicle = world.createVehicleController(this.body);
    WHEELS.forEach((w, i) => {
      this.vehicle.addWheel({ x: w.x, y: 0, z: w.z }, { x: 0, y: -1, z: 0 }, { x: 0, y: 0, z: 1 }, TUNING.suspensionRest, WHEEL_R);
      this.vehicle.setWheelSuspensionStiffness(i, TUNING.suspensionStiffness);
      this.vehicle.setWheelSuspensionCompression(i, TUNING.suspensionCompression);
      this.vehicle.setWheelSuspensionRelaxation(i, TUNING.suspensionRelaxation);
      this.vehicle.setWheelMaxSuspensionTravel(i, TUNING.suspensionTravel);
      this.vehicle.setWheelMaxSuspensionForce(i, 60000);
      this.vehicle.setWheelFrictionSlip(i, TUNING.frictionSlip);
      this.vehicle.setWheelSideFrictionStiffness(i, TUNING.sideFriction);
    });

    this.buildVisual(model);
  }

  /** Place the car at rest at a position, facing along `dir` (XZ). */
  place(pos: THREE.Vector3, dir: THREE.Vector3): void {
    const yaw = Math.atan2(-dir.z, dir.x);
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
    this.body.setTranslation({ x: pos.x, y: pos.y + 0.75, z: pos.z }, true);
    this.body.setRotation({ x: q.x, y: q.y, z: q.z, w: q.w }, true);
    this.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    this.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    this.body.resetForces(true);
    this.body.resetTorques(true);
    this.steer = 0;
    this.snapshot();
    this.prevPos.copy(this.currPos);
    this.prevQuat.copy(this.currQuat);
  }

  /** One fixed physics step's worth of driving. Call before world.step(). */
  drive(c: Controls, dt: number, offTrack: boolean): void {
    this.snapshot();
    this.prevPos.copy(this.currPos);
    this.prevQuat.copy(this.currQuat);

    const fwdSpeed = this.vehicle.currentVehicleSpeed();
    const speed = Math.abs(fwdSpeed);

    // Steering: less lock at speed, eased towards the target.
    const lock = THREE.MathUtils.lerp(TUNING.maxSteer, TUNING.steerAtSpeed, Math.min(speed / TUNING.steerSpeedRef, 1));
    const target = -c.steer * lock;
    this.steer += (target - this.steer) * Math.min(1, TUNING.steerRate * dt);
    this.vehicle.setWheelSteering(0, this.steer);
    this.vehicle.setWheelSteering(1, this.steer);

    // Throttle / brake / reverse.
    let engine = 0;
    let brake = 0;
    if (c.throttle > 0) engine = c.throttle * TUNING.engineForce;
    if (c.brake > 0) {
      if (fwdSpeed > 1) brake = c.brake * TUNING.brakeForce;
      else engine = -c.brake * TUNING.reverseForce;
    }
    if (c.throttle === 0 && c.brake === 0 && speed < 0.6) brake = 4; // hold still
    // Fade engine force near the top of the last gear.
    engine *= 1 - Math.max(0, (fwdSpeed - GEAR_TOP[7] * 0.9) / (GEAR_TOP[7] * 0.15));
    this.vehicle.setWheelEngineForce(2, engine / 2);
    this.vehicle.setWheelEngineForce(3, engine / 2);
    for (let i = 0; i < 4; i++) this.vehicle.setWheelBrake(i, brake * (i < 2 ? 0.6 : 0.4));
    this.brakeGlow.value = c.brake > 0 && fwdSpeed > 1 ? 1 : 0;

    // Aero: drag against velocity, downforce along the car's up axis.
    // Both accumulators persist across steps in Rapier. addForceAtPoint (the
    // bump stops) also adds torque, so torques must be cleared too, or they
    // pile up until the car spins itself into the air.
    this.body.resetForces(true);
    this.body.resetTorques(true);
    const v = this.body.linvel();
    const vLen = Math.hypot(v.x, v.y, v.z);
    if (vLen > 0.1) {
      let k = TUNING.drag * vLen + TUNING.rollingResistance / vLen;
      if (offTrack) k += TUNING.offTrackDrag / Math.max(vLen, 4);
      this.body.addForce({ x: -v.x * k, y: 0, z: -v.z * k }, true);
    }
    const rot = this.body.rotation();
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(new THREE.Quaternion(rot.x, rot.y, rot.z, rot.w));
    // Downforce needs air flowing along the car and the car the right way up;
    // a spinning or flipped car gets none (it would otherwise shove it around).
    const down = up.y > 0.5 ? TUNING.downforce * fwdSpeed * fwdSpeed * up.y : 0;
    this.body.addForce({ x: -up.x * down, y: -up.y * down, z: -up.z * down }, true);

    this.vehicle.updateVehicle(dt);

    // Bump stops: push back hard near the end of travel instead of letting the
    // suspension bottom out (which drops the floor through the road).
    const bumpStart = TUNING.suspensionRest - TUNING.suspensionTravel * 0.55;
    const q = new THREE.Quaternion(rot.x, rot.y, rot.z, rot.w);
    const origin = this.body.translation();
    for (let i = 0; i < 4 && up.y > 0.5; i++) {
      if (!this.vehicle.wheelIsInContact(i)) continue;
      const len = this.vehicle.wheelSuspensionLength(i) ?? TUNING.suspensionRest;
      const x = bumpStart - len;
      if (x <= 0) continue;
      const f = TUNING.bumpStop * x * (1 + x * 20);
      const at = new THREE.Vector3(WHEELS[i].x, 0, WHEELS[i].z).applyQuaternion(q);
      this.body.addForceAtPoint(
        { x: up.x * f, y: up.y * f, z: up.z * f },
        { x: origin.x + at.x, y: origin.y + at.y, z: origin.z + at.z },
        true,
      );
    }

    // Telemetry.
    let gear = GEAR_TOP.findIndex((top) => speed < top);
    if (gear < 0) gear = GEAR_TOP.length - 1;
    const lo = gear === 0 ? 0 : GEAR_TOP[gear - 1];
    const hi = GEAR_TOP[gear];
    const frac = THREE.MathUtils.clamp((speed - lo) / (hi - lo), 0, 1);
    let slip = 0;
    for (let i = 0; i < 4; i++) {
      if (this.vehicle.wheelIsInContact(i)) slip += Math.abs(this.vehicle.wheelSideImpulse(i) ?? 0);
    }
    const t = this.telemetry;
    t.speed = fwdSpeed;
    t.kmh = Math.round(speed * 3.6);
    t.gear = fwdSpeed < -0.5 ? -1 : gear + 1;
    // Race engines live in a narrow rev band and shift with only a small drop;
    // sweeping the whole range every gear sounds like a siren.
    if (gear === 0) {
      const launch = c.throttle > 0 ? 6400 : IDLE_RPM;
      t.rpm = THREE.MathUtils.lerp(launch, BAND_TOP, frac);
    } else {
      t.rpm = THREE.MathUtils.lerp(BAND_BOTTOM, BAND_TOP, frac);
    }
    if (speed < 0.5 && c.throttle === 0) t.rpm = IDLE_RPM;
    t.throttle = c.throttle;
    t.slip = slip;
    t.offTrack = offTrack;
  }

  /** Copy the physics transform after world.step(). */
  snapshot(): void {
    const p = this.body.translation();
    const r = this.body.rotation();
    this.currPos.set(p.x, p.y, p.z);
    this.currQuat.set(r.x, r.y, r.z, r.w);
  }

  /** Interpolate the visual between the last two physics states. */
  render(alpha: number, dt: number): void {
    this.root.position.lerpVectors(this.prevPos, this.currPos, alpha);
    this.root.quaternion.slerpQuaternions(this.prevQuat, this.currQuat, alpha);
    for (let i = 0; i < 4; i++) {
      const pivot = this.wheelPivots[i];
      const susp = this.vehicle.wheelSuspensionLength(i) ?? TUNING.suspensionRest;
      pivot.position.y = -susp;
      pivot.rotation.y = WHEELS[i].front ? this.steer : 0;
      const spin = this.wheelSpinners[i];
      spin.rotation.z -= (this.telemetry.speed / WHEEL_R) * dt;
    }
  }

  get position(): THREE.Vector3 {
    return this.root.position;
  }

  forward(target = new THREE.Vector3()): THREE.Vector3 {
    return target.set(1, 0, 0).applyQuaternion(this.root.quaternion);
  }

  /** Airborne and spinning — a crash the car won't recover from by itself. */
  isTumbling(): boolean {
    for (let i = 0; i < 4; i++) if (this.vehicle.wheelIsInContact(i)) return false;
    const w = this.body.angvel();
    return Math.hypot(w.x, w.y, w.z) > 5;
  }

  isUpsideDown(): boolean {
    const r = this.body.rotation();
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(new THREE.Quaternion(r.x, r.y, r.z, r.w));
    return up.y < 0.25;
  }

  dispose(): void {
    this.world.removeVehicleController(this.vehicle);
  }

  // ---------------------------------------------------------------- visual

  private buildVisual(model: CarModel): void {
    const neon = (hex: number, k = 4) => {
      const m = new THREE.MeshBasicNodeMaterial();
      m.colorNode = color(hex).mul(k);
      return m;
    };
    const rain = new THREE.MeshBasicNodeMaterial();
    const blink = select(sin(time.mul(9)).greaterThan(0.2), float(1), float(0.15));
    rain.colorNode = color(0xff1020).mul(mix(blink.mul(3), float(8), this.brakeGlow));
    // The Blender file names its materials; the site supplies the real shaders.
    const library: Record<string, THREE.Material> = {
      Paint: new THREE.MeshPhysicalNodeMaterial({ color: 0x0e0c1c, roughness: 0.26, metalness: 0.6, clearcoat: 1, clearcoatRoughness: 0.06 }),
      Accent: new THREE.MeshPhysicalNodeMaterial({ color: 0xdfe3ec, roughness: 0.3, metalness: 0.1, clearcoat: 1, clearcoatRoughness: 0.08 }),
      Carbon: new THREE.MeshStandardNodeMaterial({ color: 0x08090c, roughness: 0.42, metalness: 0.35 }),
      Dark: new THREE.MeshStandardNodeMaterial({ color: 0x020203, roughness: 0.9 }),
      Rubber: new THREE.MeshStandardNodeMaterial({ color: 0x0c0c0e, roughness: 0.92 }),
      Rim: new THREE.MeshStandardNodeMaterial({ color: 0x1b1e26, roughness: 0.28, metalness: 0.9 }),
      NeonCyan: neon(0x00e5ff),
      NeonMagenta: neon(0xff2bd6),
      Helmet: new THREE.MeshPhysicalNodeMaterial({ color: 0xf2f2f5, roughness: 0.2, clearcoat: 1 }),
      Visor: neon(0x00e5ff, 3),
      RainLight: rain,
    };
    const dress = (o: THREE.Object3D, swap: Record<string, string> = {}) =>
      o.traverse((c) => {
        const mesh = c as THREE.Mesh;
        if (!mesh.isMesh) return;
        const name = (mesh.material as THREE.Material).name;
        mesh.material = library[swap[name] ?? name] ?? mesh.material;
        mesh.castShadow = true;
      });

    // Body sits so its origin (axle height) matches the wheels at normal ride height.
    const body = model.body.clone();
    dress(body);
    body.position.set(0, -0.08, 0);
    this.root.add(body);

    WHEELS.forEach((w) => {
      const pivot = new THREE.Group();
      pivot.position.set(w.x, 0, w.z);
      this.root.add(pivot);
      const spinner = (w.front ? model.wheelF : model.wheelR).clone();
      spinner.position.set(0, 0, 0);
      // Cyan rings on the left, magenta on the right — matching the barriers.
      dress(spinner, w.z > 0 ? { NeonCyan: 'NeonMagenta' } : {});
      pivot.add(spinner);
      this.wheelPivots.push(pivot);
      this.wheelSpinners.push(spinner);
    });

    // Neon underglow, lighting the tarmac around the car.
    const glow = new THREE.PointLight(0x00d8ff, 4, 6, 1.4);
    glow.position.set(0, -0.32, 0); // under the floor, so it lights the road, not the bodywork
    this.root.add(glow);
  }
}
