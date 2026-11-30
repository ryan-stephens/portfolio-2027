import * as THREE from 'three/webgpu';
import { attribute, color, floor, fract, hash, mix, positionWorld, sin, step, time, vec3 } from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Track } from './track';
import { BARRIER_OFFSET } from './layout';
import { PIT, pitLocal } from './pit';

/**
 * The Ardennes: a forested valley that hugs the circuit. Near the track the
 * ground sits just below the road (so it never pokes through); further away it
 * rises into wooded hills, with distant ridges, village lights and wind turbines.
 */
export class Terrain {
  readonly group = new THREE.Group();
  private readonly turbineRotors: THREE.Object3D[] = [];
  private readonly bounds: THREE.Box2;

  constructor(private readonly track: Track, quality: { high: boolean }) {
    this.bounds = new THREE.Box2();
    for (const s of track.samples) this.bounds.expandByPoint(new THREE.Vector2(s.p.x, s.p.z));
    this.bounds.expandByScalar(420);
    this.group.add(this.buildGround(quality.high ? 7 : 10));
    this.group.add(this.buildTrees(quality.high ? 7000 : 2600));
    this.group.add(this.buildRidges());
    this.group.add(this.buildTurbines());
  }

  /** Ground height at a point. Pure function of (x, z); safe to call anywhere. */
  heightAt(x: number, z: number): number {
    const { y, d } = this.track.nearestXZ(x, z);
    const away = smooth(BARRIER_OFFSET + 2, BARRIER_OFFSET + 110, d);
    const hills = (fbm(x * 0.0045, z * 0.0045) * 0.5 + 0.5) * 34 + fbm(x * 0.02 + 7, z * 0.02 - 3) * 4;
    const valley = Math.max(0, d - BARRIER_OFFSET) * 0.07;
    const h = y - 0.6 + away * (hills + valley);
    // Keep the ground under the pit lane and garages below their floor.
    const pit = pitLocal(this.track, x, z);
    if (pit && pit.lat > 5 && pit.lat < PIT.outer + PIT.garageDepth + 4 && pit.sr > PIT.entryA - 12 && pit.sr < PIT.exitB + 12) {
      return Math.min(h, pit.y - 0.6);
    }
    return h;
  }

  update(dt: number): void {
    for (const r of this.turbineRotors) r.rotation.x += dt * 0.6;
  }

  // ---------------------------------------------------------------- ground

  private buildGround(cell: number): THREE.Mesh {
    const b = this.bounds;
    const nx = Math.ceil((b.max.x - b.min.x) / cell) + 1;
    const nz = Math.ceil((b.max.y - b.min.y) / cell) + 1;
    const pos = new Float32Array(nx * nz * 3);
    const near = new Float32Array(nx * nz);
    for (let j = 0; j < nz; j++) {
      for (let i = 0; i < nx; i++) {
        const x = b.min.x + i * cell;
        const z = b.min.y + j * cell;
        const v = j * nx + i;
        pos[v * 3] = x;
        pos[v * 3 + 1] = this.heightAt(x, z);
        pos[v * 3 + 2] = z;
        near[v] = 1 - smooth(BARRIER_OFFSET, BARRIER_OFFSET + 40, this.track.nearestXZ(x, z).d);
      }
    }
    const idx: number[] = [];
    for (let j = 0; j < nz - 1; j++) {
      for (let i = 0; i < nx - 1; i++) {
        const a = j * nx + i;
        idx.push(a, a + nx, a + 1, a + 1, a + nx, a + nx + 1);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('near', new THREE.BufferAttribute(near, 1));
    geo.setIndex(idx);
    geo.computeVertexNormals();

    const mat = new THREE.MeshStandardNodeMaterial({ roughness: 1 });
    const patch = hash(floor(positionWorld.xz.div(9))).mul(0.25);
    const forestFloor = mix(color(0x0a140f), color(0x0f1d16), patch);
    // Mown verges right by the barriers, darker forest floor further out.
    const verge = mix(color(0x1a3a26), color(0x22472d), patch);
    mat.colorNode = mix(forestFloor, verge, attribute('near', 'float'));
    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = true;
    mesh.name = 'terrain';
    return mesh;
  }

  // ---------------------------------------------------------------- forest

  private buildTrees(count: number): THREE.Group {
    const g = new THREE.Group();
    const tier = (r: number, h: number, y: number) => new THREE.ConeGeometry(r, h, 7, 1).translate(0, y + h / 2, 0);
    const geo = mergeGeometries([
      new THREE.CylinderGeometry(0.25, 0.35, 3, 5).translate(0, 1.5, 0),
      tier(3.2, 6, 2),
      tier(2.5, 5.5, 5.2),
      tier(1.7, 5, 8.4),
    ]);
    // Colour comes from per-instance colours (slight blue-green variety).
    const mat = new THREE.MeshStandardNodeMaterial({ roughness: 0.95 });
    const trees = new THREE.InstancedMesh(geo, mat, count);
    const rand = mulberry(11);
    const b = this.bounds;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const s = new THREE.Vector3();
    const v = new THREE.Vector3();
    const c = new THREE.Color();
    let placed = 0;
    let tries = 0;
    while (placed < count && tries < count * 6) {
      tries++;
      const x = b.min.x + rand() * (b.max.x - b.min.x);
      const z = b.min.y + rand() * (b.max.y - b.min.y);
      const { d } = this.track.nearestXZ(x, z);
      if (d < BARRIER_OFFSET + 9) continue;
      // Nothing grows through the pit building.
      const pit = pitLocal(this.track, x, z);
      if (pit && pit.lat > 0 && pit.lat < PIT.outer + PIT.garageDepth + 9 && pit.sr > PIT.entryA - 20 && pit.sr < PIT.exitB + 20) continue;
      // Clearings: thin the forest using low-frequency noise.
      if (fbm(x * 0.008 + 40, z * 0.008) > 0.25 && rand() < 0.75) continue;
      const k = 0.7 + rand() * 0.9;
      m.compose(v.set(x, this.heightAt(x, z) - 0.3, z), q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rand() * 6.28), s.set(k, k * (0.9 + rand() * 0.5), k));
      trees.setMatrixAt(placed, m);
      trees.setColorAt(placed, c.setHSL(0.38 + rand() * 0.1, 0.35, 0.045 + rand() * 0.05));
      placed++;
    }
    trees.count = placed;
    trees.castShadow = false;
    g.add(trees);
    return g;
  }

  // ---------------------------------------------------------------- horizon

  /** Two rings of hills beyond the terrain, with village lights at their feet. */
  private buildRidges(): THREE.Group {
    const g = new THREE.Group();
    const centre = this.bounds.getCenter(new THREE.Vector2());
    const ring = (radius: number, base: number, amp: number, seed: number, tint: number) => {
      const seg = 220;
      const pos: number[] = [];
      for (let i = 0; i <= seg; i++) {
        const a = (i / seg) * Math.PI * 2;
        const x = centre.x + Math.cos(a) * radius;
        const z = centre.y + Math.sin(a) * radius;
        const h = base + (fbm(Math.cos(a) * 2.2 + seed, Math.sin(a) * 2.2 - seed) * 0.5 + 0.5) * amp;
        pos.push(x, -60, z, x, h, z);
      }
      const idx: number[] = [];
      for (let i = 0; i < seg; i++) {
        const k = i * 2;
        idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setIndex(idx);
      const mat = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
      mat.colorNode = color(tint);
      return new THREE.Mesh(geo, mat);
    };
    g.add(ring(1350, 40, 120, 3, 0x0a0c18));
    g.add(ring(1900, 70, 170, 9, 0x0d0f1e));

    // Village lights scattered at the foot of the near ridge.
    const rand = mulberry(5);
    const n = 420;
    const lightMat = new THREE.MeshBasicNodeMaterial();
    const twinkle = sin(time.mul(1.7).add(positionWorld.x.mul(0.37))).mul(0.15).add(0.85);
    lightMat.colorNode = mix(color(0xffc27a), color(0xffe9c9), step(0.7, hash(floor(positionWorld.xz)))).mul(twinkle.mul(2.2));
    const lights = new THREE.InstancedMesh(new THREE.SphereGeometry(1.4, 6, 4), lightMat, n);
    const m = new THREE.Matrix4();
    let k = 0;
    // Clusters, like small villages.
    for (let c = 0; c < 14 && k < n; c++) {
      const a = rand() * Math.PI * 2;
      const r = 1150 + rand() * 150;
      const cx = centre.x + Math.cos(a) * r;
      const cz = centre.y + Math.sin(a) * r;
      const size = 20 + Math.floor(rand() * 30);
      for (let i = 0; i < size && k < n; i++) {
        const x = cx + (rand() - 0.5) * 160;
        const z = cz + (rand() - 0.5) * 160;
        m.makeTranslation(x, 20 + rand() * 40, z);
        lights.setMatrixAt(k++, m);
      }
    }
    lights.count = k;
    g.add(lights);
    return g;
  }

  /** Wind turbines on the surrounding hills, red beacons blinking in sync. */
  private buildTurbines(): THREE.Group {
    const g = new THREE.Group();
    const white = new THREE.MeshStandardNodeMaterial({ color: 0x8890a0, roughness: 0.6, metalness: 0.1 });
    const beaconMat = new THREE.MeshBasicNodeMaterial();
    beaconMat.colorNode = vec3(1, 0.06, 0.08).mul(step(0.5, fract(time.mul(0.5))).mul(9).add(0.3));
    const rand = mulberry(21);
    const b = this.bounds;
    let placed = 0;
    let tries = 0;
    while (placed < 9 && tries < 400) {
      tries++;
      const x = b.min.x + 60 + rand() * (b.max.x - b.min.x - 120);
      const z = b.min.y + 60 + rand() * (b.max.y - b.min.y - 120);
      if (this.track.nearestXZ(x, z).d < 230) continue;
      const y = this.heightAt(x, z);
      const t = new THREE.Group();
      t.position.set(x, y - 1, z);
      t.rotation.y = rand() * Math.PI * 2;
      const H = 78;
      t.add(new THREE.Mesh(new THREE.CylinderGeometry(1.1, 2.2, H, 10).translate(0, H / 2, 0), white));
      const nacelle = new THREE.Mesh(new THREE.BoxGeometry(9, 3.4, 3.4), white);
      nacelle.position.set(-1.5, H + 1.5, 0);
      t.add(nacelle);
      const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.9, 8, 6), beaconMat);
      beacon.position.set(-1, H + 3.8, 0);
      t.add(beacon);
      const rotor = new THREE.Group();
      rotor.position.set(3.4, H + 1.5, 0);
      rotor.rotation.x = rand() * 6;
      for (let i = 0; i < 3; i++) {
        const blade = new THREE.Mesh(new THREE.BoxGeometry(0.4, 38, 2).translate(0, 19, 0), white);
        blade.rotation.x = (i / 3) * Math.PI * 2;
        rotor.add(blade);
      }
      t.add(rotor);
      this.turbineRotors.push(rotor);
      g.add(t);
      placed++;
    }
    return g;
  }
}

// ------------------------------------------------------------------ noise

function smooth(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

function hash2(x: number, y: number): number {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return s - Math.floor(s);
}

function vnoise(x: number, y: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const a = hash2(xi, yi);
  const b = hash2(xi + 1, yi);
  const c = hash2(xi, yi + 1);
  const d = hash2(xi + 1, yi + 1);
  return (a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v) * 2 - 1;
}

/** Fractal value noise in roughly [-1, 1]. */
export function fbm(x: number, y: number): number {
  let sum = 0;
  let amp = 0.5;
  let f = 1;
  for (let o = 0; o < 4; o++) {
    sum += vnoise(x * f, y * f) * amp;
    f *= 2.03;
    amp *= 0.5;
  }
  return sum / 0.9375;
}

export function mulberry(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
