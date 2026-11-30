import * as THREE from 'three/webgpu';
import {
  abs, attribute, color, exp, float, floor, fract, hash, max, mix, mod, positionWorld,
  select, sin, smoothstep, step, time, uv, vec3,
} from 'three/tsl';
import RAPIER from '@dimforge/rapier3d';
import { BARRIER_OFFSET, CENTRELINE, ROAD_HALF_WIDTH } from './layout';

/** Spacing of floodlight poles along the lap, in metres. Shared with the road shader. */
export const POLE_SPACING = 45;
const STEP = 1.5;
const KERB_WIDTH = 1.2;
const KERB_RADIUS = 70;
const WALL_HEIGHT = 1.05;

export interface Sample {
  p: THREE.Vector3;
  /** Unit tangent in driving direction. */
  t: THREE.Vector3;
  /** Unit vector to the driver's right. */
  r: THREE.Vector3;
  /** Distance along the lap, metres. */
  s: number;
  /** Signed curvature (1/m); positive is a left-hander. */
  k: number;
  /** How far the barrier can sit on each side without folding over itself. */
  reachL: number;
  reachR: number;
  kerb: boolean;
}

export class Track {
  readonly curve: THREE.CatmullRomCurve3;
  readonly length: number;
  readonly samples: Sample[] = [];

  constructor() {
    this.curve = new THREE.CatmullRomCurve3(
      CENTRELINE.map(([x, z, y]) => new THREE.Vector3(x, y, z)),
      true,
      'centripetal',
    );
    this.length = this.curve.getLength();
    const n = Math.round(this.length / STEP);
    const up = new THREE.Vector3(0, 1, 0);
    for (let i = 0; i < n; i++) {
      const f = i / n;
      const p = this.curve.getPointAt(f);
      const t = this.curve.getTangentAt(f).setY(0).normalize();
      const r = new THREE.Vector3().crossVectors(t, up).normalize();
      this.samples.push({ p, t, r, s: f * this.length, k: 0, reachL: BARRIER_OFFSET, reachR: BARRIER_OFFSET, kerb: false });
    }
    const ds = this.length / n;
    for (let i = 0; i < n; i++) {
      const a = this.samples[i].t;
      const b = this.samples[(i + 1) % n].t;
      this.samples[i].k = (a.z * b.x - a.x * b.z) / ds;
    }
    // Smooth curvature, then derive kerbs and how far each side can extend.
    const W = 6;
    for (let i = 0; i < n; i++) {
      let sum = 0;
      let peakL = 0;
      let peakR = 0;
      for (let j = -W; j <= W; j++) {
        const k = this.samples[(i + j + n) % n].k;
        sum += k;
        if (k > peakL) peakL = k;
        if (-k > peakR) peakR = -k;
      }
      const sm = this.samples[i];
      sm.kerb = Math.abs(sum / (2 * W + 1)) > 1 / KERB_RADIUS;
      // The inside of a left-hander is the left side; keep 85% of the radius.
      if (peakL > 0) sm.reachL = Math.min(BARRIER_OFFSET, 0.85 / peakL);
      if (peakR > 0) sm.reachR = Math.min(BARRIER_OFFSET, 0.85 / peakR);
    }
  }

  /** Point on the centreline at a fraction of the lap (wraps). */
  at(fraction: number): Sample {
    const n = this.samples.length;
    const i = Math.round((((fraction % 1) + 1) % 1) * n) % n;
    return this.samples[i];
  }

  /**
   * Index of the sample closest to `pos`. Searches a window around `hint`
   * (fast, used every frame) or the whole lap when `hint` is negative.
   */
  nearest(pos: THREE.Vector3, hint = -1, window = 40): number {
    const n = this.samples.length;
    let best = 0;
    let bestD = Infinity;
    const from = hint < 0 ? 0 : hint - window;
    const to = hint < 0 ? n - 1 : hint + window;
    for (let j = from; j <= to; j++) {
      const i = ((j % n) + n) % n;
      const p = this.samples[i].p;
      const d = (p.x - pos.x) ** 2 + (p.z - pos.z) ** 2;
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    return best;
  }

  /**
   * Nearest centreline sample to (x, z), ignoring height: its index, horizontal
   * distance and road height. Coarse pass then a local refine — fast enough to
   * call for every terrain vertex.
   */
  nearestXZ(x: number, z: number): { i: number; d: number; y: number } {
    const n = this.samples.length;
    let best = 0;
    let bestD = Infinity;
    for (let i = 0; i < n; i += 4) {
      const p = this.samples[i].p;
      const d = (p.x - x) ** 2 + (p.z - z) ** 2;
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    for (let j = best - 4; j <= best + 4; j++) {
      const i = ((j % n) + n) % n;
      const p = this.samples[i].p;
      const d = (p.x - x) ** 2 + (p.z - z) ** 2;
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    return { i: best, d: Math.sqrt(bestD), y: this.samples[best].p.y };
  }

  /**
   * Road height under a point, interpolated between samples (they're 1.5 m
   * apart, so using the nearest sample alone gives a staircase on slopes).
   */
  heightAt(pos: THREE.Vector3, hint: number): number {
    const n = this.samples.length;
    const i = this.nearest(pos, hint, 30);
    const a = this.samples[i];
    // Which neighbour is the point heading towards?
    const along = (pos.x - a.p.x) * a.t.x + (pos.z - a.p.z) * a.t.z;
    const b = this.samples[(i + (along >= 0 ? 1 : -1) + n) % n];
    const seg = Math.hypot(b.p.x - a.p.x, b.p.z - a.p.z) || 1;
    const k = Math.min(1, Math.abs(along) / seg);
    return a.p.y + (b.p.y - a.p.y) * k;
  }

  /** Smallest distance from a point to the centreline, for placing scenery. */
  clearance(pos: THREE.Vector3): number {
    let bestD = Infinity;
    for (const { p } of this.samples) {
      const d = (p.x - pos.x) ** 2 + (p.z - pos.z) ** 2;
      if (d < bestD) bestD = d;
    }
    return Math.sqrt(bestD);
  }

  /** Lateral offset of `pos` from the centreline at sample `i` (positive = right). */
  lateral(pos: THREE.Vector3, i: number): number {
    const { p, r } = this.samples[i];
    return (pos.x - p.x) * r.x + (pos.z - p.z) * r.z;
  }

  // ---------------------------------------------------------------- visuals

  buildMeshes(): THREE.Group {
    const group = new THREE.Group();
    group.name = 'track';
    group.add(this.buildSurface());
    group.add(this.buildWalls());
    return group;
  }

  /**
   * One ribbon from barrier to barrier. Everything on it — asphalt, edge lines,
   * kerbs, painted runoff, the start line and the floodlight pools — is drawn by
   * the shader from two attributes: uv = (lateral metres, distance metres).
   */
  private surfaceGeo: THREE.BufferGeometry | null = null;

  /** The drivable ribbon, barrier to barrier, following the road's height. */
  private surfaceGeometry(): THREE.BufferGeometry {
    if (this.surfaceGeo) return this.surfaceGeo;
    const n = this.samples.length;
    const rows = n + 1;
    const lanes = (s: Sample) => [-s.reachL, -ROAD_HALF_WIDTH, 0, ROAD_HALF_WIDTH, s.reachR];
    const cols = 5;
    const pos = new Float32Array(rows * cols * 3);
    const uvs = new Float32Array(rows * cols * 2);
    const kerb = new Float32Array(rows * cols);
    for (let row = 0; row < rows; row++) {
      const sm = this.samples[row % n];
      const s = row === n ? this.length : sm.s;
      lanes(sm).forEach((lat, c) => {
        const v = row * cols + c;
        pos[v * 3] = sm.p.x + sm.r.x * lat;
        pos[v * 3 + 1] = sm.p.y;
        pos[v * 3 + 2] = sm.p.z + sm.r.z * lat;
        uvs[v * 2] = lat;
        uvs[v * 2 + 1] = s;
        kerb[v] = sm.kerb ? 1 : 0;
      });
    }
    const idx: number[] = [];
    for (let row = 0; row < n; row++) {
      for (let c = 0; c < cols - 1; c++) {
        const a = row * cols + c;
        const b = a + cols;
        idx.push(a, a + 1, b, a + 1, b + 1, b); // counter-clockwise seen from above
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geo.setAttribute('kerb', new THREE.BufferAttribute(kerb, 1));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    this.surfaceGeo = geo;
    return geo;
  }

  private buildSurface(): THREE.Mesh {
    const geo = this.surfaceGeometry();

    const lat = uv().x;
    const s = uv().y;
    const alat = abs(lat);
    // Coarse, low-contrast patching (fine noise shimmers at a distance), plus a
    // darker rubbered-in band where the cars actually drive.
    const patch = hash(floor(positionWorld.xz.div(3))).mul(0.012);
    const rubber = smoothstep(3.5, 0.5, abs(lat)).mul(0.35);
    const grain = patch;

    const asphalt = mix(color(0x2c2f37), color(0x1d1f25), rubber).add(patch);
    const runoffBase = color(0x161b30);
    // Diagonal painted bands on the tarmac run-off.
    const band = step(0.5, fract(s.add(alat).div(6)));
    const runoff = mix(runoffBase, color(0x26346a), band.mul(0.45)).add(grain);

    let base = mix(asphalt, runoff, step(ROAD_HALF_WIDTH, alat));

    // White edge lines.
    const edge = step(ROAD_HALF_WIDTH - 0.55, alat).mul(step(alat, ROAD_HALF_WIDTH - 0.3));
    base = mix(base, color(0xd8dbe2), edge);

    // Kerbs: red/white blocks just outside the white line, only through corners.
    const isKerb = attribute('kerb', 'float').greaterThan(0.5);
    const inKerbBand = step(ROAD_HALF_WIDTH, alat).mul(step(alat, ROAD_HALF_WIDTH + KERB_WIDTH));
    const kerbColour = mix(color(0xe8e8ec), color(0xd01e2e), step(0.5, fract(s.div(3))));
    base = select(isKerb, mix(base, kerbColour, inKerbBand), base);

    // Chequered start/finish line across the asphalt at s ∈ [0, 1.6].
    const onLine = step(s, 1.6).mul(step(alat, ROAD_HALF_WIDTH));
    const checker = mod(floor(s.div(0.4)).add(floor(lat.div(0.4))), 2);
    base = mix(base, mix(color(0x111111), color(0xf2f2f2), checker), onLine);

    // Floodlight pools: poles stand every POLE_SPACING metres, alternating sides,
    // aimed a few metres onto the track. Matches the placement in scenery.ts.
    const k = floor(s.div(POLE_SPACING).add(0.5));
    const dS = s.sub(k.mul(POLE_SPACING));
    const side = select(mod(k, 2).lessThan(0.5), float(1), float(-1));
    const dL = lat.sub(side.mul(3.5));
    const pool = exp(dS.mul(dS).mul(0.5).add(dL.mul(dL).mul(0.35)).div(-2 * 12 * 12));
    // Night circuits are lit hard and evenly; the pools add warmth and rhythm on top.
    const onTrack = float(1).sub(step(ROAD_HALF_WIDTH + KERB_WIDTH, alat).mul(0.55));
    const lightLevel = float(0.12).add(pool.mul(0.75)).mul(onTrack);

    const mat = new THREE.MeshStandardNodeMaterial({ roughness: 0.82, metalness: 0.0 });
    mat.colorNode = base;
    mat.emissiveNode = base.mul(lightLevel).mul(vec3(1.0, 0.93, 0.82));
    mat.roughnessNode = float(0.8).sub(pool.mul(0.3));
    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = true;
    mesh.name = 'surface';
    return mesh;
  }

  /** Barrier walls with a neon strip along the top that pulses towards the driver. */
  private buildWalls(): THREE.Group {
    const group = new THREE.Group();
    const wallMat = new THREE.MeshStandardNodeMaterial({ roughness: 0.6, metalness: 0.2, side: THREE.DoubleSide });
    const seam = step(0.96, fract(uv().x.div(4)));
    wallMat.colorNode = mix(color(0x16181f), color(0x0b0c10), seam);

    const pulse = (base: THREE.Color) => {
      const m = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide, fog: false });
      const travel = fract(uv().x.div(60).sub(time.mul(0.9)));
      const glow = smoothstep(0.0, 0.08, travel).mul(smoothstep(0.35, 0.08, travel));
      const flicker = sin(time.mul(3).add(uv().x.mul(0.05))).mul(0.15).add(1);
      m.colorNode = vec3(base.r, base.g, base.b).mul(max(float(1.6), glow.mul(6)).mul(flicker));
      return m;
    };
    const neonL = pulse(new THREE.Color(0x00e5ff));
    const neonR = pulse(new THREE.Color(0xff2bd6));

    for (const side of [-1, 1] as const) {
      const wall = this.ribbon(side, 0, WALL_HEIGHT);
      const strip = this.ribbon(side, WALL_HEIGHT, WALL_HEIGHT + 0.14, 0.02);
      const w = new THREE.Mesh(wall, wallMat);
      w.receiveShadow = true;
      group.add(w);
      group.add(new THREE.Mesh(strip, side < 0 ? neonL : neonR));
    }
    return group;
  }

  /** Vertical ribbon following one barrier line. uv.x = distance along it. */
  private ribbon(side: -1 | 1, y0: number, y1: number, inset = 0): THREE.BufferGeometry {
    const n = this.samples.length;
    const pos: number[] = [];
    const uvs: number[] = [];
    for (let row = 0; row <= n; row++) {
      const sm = this.samples[row % n];
      const reach = (side < 0 ? sm.reachL : sm.reachR) - inset;
      const x = sm.p.x + sm.r.x * reach * side;
      const z = sm.p.z + sm.r.z * reach * side;
      const s = row === n ? this.length : sm.s;
      pos.push(x, sm.p.y + y0, z, x, sm.p.y + y1, z);
      uvs.push(s, 0, s, 1);
    }
    const idx: number[] = [];
    for (let row = 0; row < n; row++) {
      const a = row * 2;
      idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    return geo;
  }

  // ---------------------------------------------------------------- physics

  buildColliders(world: RAPIER.World): void {
    // The road itself (barrier to barrier) is the only ground the car can reach.
    const geo = this.surfaceGeometry();
    const flags = RAPIER.TriMeshFlags.FIX_INTERNAL_EDGES | RAPIER.TriMeshFlags.MERGE_DUPLICATE_VERTICES;
    world.createCollider(
      RAPIER.ColliderDesc.trimesh(
        new Float32Array((geo.getAttribute('position') as THREE.BufferAttribute).array),
        new Uint32Array(geo.getIndex()!.array),
        flags,
      ).setFriction(1),
    );
    // One tall trimesh wall per side; taller than the visual wall so cars never hop it.
    const n = this.samples.length;
    for (const side of [-1, 1] as const) {
      const v: number[] = [];
      const ix: number[] = [];
      for (let i = 0; i < n; i++) {
        const sm = this.samples[i];
        const reach = side < 0 ? sm.reachL : sm.reachR;
        const x = sm.p.x + sm.r.x * reach * side;
        const z = sm.p.z + sm.r.z * reach * side;
        v.push(x, sm.p.y - 1, z, x, sm.p.y + 3, z);
        const a = i * 2;
        const b = ((i + 1) % n) * 2;
        ix.push(a, b, a + 1, a + 1, b, b + 1);
      }
      world.createCollider(
        RAPIER.ColliderDesc.trimesh(new Float32Array(v), new Uint32Array(ix))
          .setFriction(0.15)
          .setRestitution(0.2),
      );
    }
  }
}
