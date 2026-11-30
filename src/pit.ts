/**
 * The pit lane: a second lane on the right of the main straight, behind a pit
 * wall, with six garages, one for each part of the story. Stop in a garage's
 * glowing box and its door rolls up and the section opens.
 *
 * Everything is measured in the main straight's frame:
 *   sr  = metres along the lap relative to the start line (negative before it)
 *   lat = metres to the right of the centreline
 */
import * as THREE from 'three/webgpu';
import { abs, color, float, fract, mix, positionWorld, smoothstep, step, uniform, uv, vec3 } from 'three/tsl';
import type { Track } from './track';

export const PIT = {
  /** Entry taper: the lane opens out between these two points. */
  entryA: -45,
  entryB: -20,
  /** Exit taper. */
  exitA: 76,
  exitB: 100,
  /** Pit wall (between the track and the lane) and the garage line. */
  wall: 13,
  outer: 22,
  /** Where the autopilot drives, and the line between fast and working lanes. */
  lane: 17.4,
  workLine: 18.3,
  garage0: -15.3,
  garageLen: 12,
  garageDepth: 9,
  /** Pit lane speed limit, m/s (60 km/h). */
  limit: 60 / 3.6,
} as const;

export type GarageKind = 'intro' | 'experience' | 'projects' | 'skills' | 'resume' | 'contact';

export interface GarageDef {
  kind: GarageKind;
  name: string;
  line: string;
  color: string;
}

/** In driving order. */
export const GARAGES: GarageDef[] = [
  { kind: 'intro', name: 'DRIVER', line: 'Who I am', color: '#8b5cff' },
  { kind: 'experience', name: 'EXPERIENCE', line: "Where I've worked", color: '#00e5ff' },
  { kind: 'projects', name: 'PROJECTS', line: "Things I've built", color: '#ff2bd6' },
  { kind: 'skills', name: 'SKILLS', line: 'What I work with', color: '#ffb000' },
  { kind: 'resume', name: 'RÉSUMÉ', line: 'Everything + PDF', color: '#9dff3c' },
  { kind: 'contact', name: 'CONTACT', line: "Let's talk", color: '#ff4d6d' },
];

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const smooth01 = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

/** Metres along the lap relative to the start line, in (-L/2, L/2]. */
export const sRel = (s: number, L: number) => (s > L / 2 ? s - L : s);

export const inPitZone = (sr: number) => sr > PIT.entryA && sr < PIT.exitB;

/** How far right the drivable ground reaches (the barrier, or the garage line). */
export function pitReach(sr: number): number {
  return PIT.wall + (PIT.outer - PIT.wall) * smooth01(PIT.entryA, PIT.entryB, sr) * (1 - smooth01(PIT.exitA, PIT.exitB, sr));
}

/** Inner edge of the pit surface: a diagonal line in the tapers, the pit wall in between. */
export function laneInner(sr: number): number {
  const tIn = clamp01((sr - PIT.entryA) / (PIT.entryB - PIT.entryA));
  const tOut = clamp01((sr - PIT.exitA) / (PIT.exitB - PIT.exitA));
  return 7 + (PIT.wall - 7) * Math.min(tIn, 1 - tOut);
}

/** On pit tarmac (lane or tapers): not off-track, even though it's far from the centreline. */
export const onPitSurface = (sr: number, lat: number) => inPitZone(sr) && lat > laneInner(sr) - 0.6;

/** In the speed-limited lane proper, behind the pit wall. */
export const inPitLane = (sr: number, lat: number) => sr > PIT.entryB && sr < PIT.exitA && lat > PIT.wall - 0.5;

/** The line the autopilot follows through the pit lane (0 = racing line). */
export function pitPath(sr: number): number {
  return PIT.lane * smooth01(PIT.entryA - 15, PIT.entryB, sr) * (1 - smooth01(PIT.exitA, PIT.exitB + 15, sr));
}

export function garageAt(sr: number): number {
  const i = Math.floor((sr - PIT.garage0) / PIT.garageLen);
  return i >= 0 && i < GARAGES.length ? i : -1;
}

export const garageCentre = (i: number) => PIT.garage0 + (i + 0.5) * PIT.garageLen;

/** The garage span along the lap, with a little margin. */
export const inGarageSpan = (sr: number) => sr > PIT.garage0 - 0.5 && sr < PIT.garage0 + GARAGES.length * PIT.garageLen + 0.5;

/**
 * Where a world point sits relative to the pit (sr, lat, road height), or null
 * if it's nowhere near. Cheap enough for terrain and tree placement.
 */
export function pitLocal(track: Track, x: number, z: number): { sr: number; lat: number; y: number } | null {
  const pit = pitSamples(track);
  if (x < pit.box.min.x || x > pit.box.max.x || z < pit.box.min.y || z > pit.box.max.y) return null;
  let best = -1;
  let bestD = Infinity;
  for (const i of pit.idx) {
    const p = track.samples[i].p;
    const d = (p.x - x) ** 2 + (p.z - z) ** 2;
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  const sm = track.samples[best];
  const lat = (x - sm.p.x) * sm.r.x + (z - sm.p.z) * sm.r.z;
  return { sr: sRel(sm.s, track.length), lat, y: sm.p.y };
}

const pitCache = new WeakMap<Track, { idx: number[]; box: THREE.Box2 }>();
function pitSamples(track: Track) {
  let c = pitCache.get(track);
  if (!c) {
    const idx: number[] = [];
    const box = new THREE.Box2();
    track.samples.forEach((sm, i) => {
      const sr = sRel(sm.s, track.length);
      if (sr < PIT.entryA - 30 || sr > PIT.exitB + 30) return;
      idx.push(i);
      box.expandByPoint(new THREE.Vector2(sm.p.x, sm.p.z));
    });
    box.expandByScalar(45);
    c = { idx, box };
    pitCache.set(track, c);
  }
  return c;
}

/** Sample at a given sr. */
export function pitSample(track: Track, sr: number) {
  return track.at(((sr / track.length) % 1 + 1) % 1);
}

// ------------------------------------------------------------------ the building

export interface GarageSpot {
  def: GarageDef;
  /** Centre of the garage along the lap (sr). */
  sr: number;
  /** Where the autopilot's camera glances: into the bay, towards the back screen. */
  sign: THREE.Vector3;
}

type LedSign = (lines: Array<{ text: string; size: number; color: string }>, w?: number, h?: number, bg?: string) => THREE.MeshBasicNodeMaterial;

const UP = new THREE.Vector3(0, 1, 0);

/**
 * The pit building: six garages in a row, each with a lit interior, a big
 * screen on the back wall, a roller door, and a sign above. Doors idle half
 * open so the interiors glow from the track; they roll up as a car arrives.
 */
export function buildPitBuilding(track: Track, ledSign: LedSign) {
  const group = new THREE.Group();
  group.name = 'pit';
  const spots: GarageSpot[] = [];
  const doors: Array<{ mesh: THREE.Mesh; open: number; target: number; glow: { value: number }; active: { value: number } }> = [];

  // Shared materials.
  const concrete = new THREE.MeshStandardNodeMaterial({ color: 0x1b1d25, roughness: 0.9 });
  const panelMat = new THREE.MeshStandardNodeMaterial({ color: 0x14161d, roughness: 0.55, metalness: 0.5 });
  const rubber = new THREE.MeshStandardNodeMaterial({ color: 0x0b0b0d, roughness: 0.95 });
  const windows = new THREE.MeshBasicNodeMaterial();
  {
    // Hospitality glazing: dim warm/cool panes with mullions, a few lit brighter.
    const u = uv().x.mul(14);
    const v = uv().y;
    const mullion = step(0.92, fract(u)).max(step(0.94, fract(v.mul(2))));
    const pane = fract(positionWorld.x.mul(0.37).add(positionWorld.z.mul(0.23)).floor().mul(0.618));
    const lit = mix(color(0x1a2450), color(0x6a4a9a), step(0.7, pane));
    windows.colorNode = mix(lit.mul(1.3), color(0x0a0b10), mullion);
  }

  const W = PIT.garageLen;
  const D = PIT.garageDepth;
  const DOOR_H = 5.2;

  GARAGES.forEach((def, i) => {
    const sr = garageCentre(i);
    const sm = pitSample(track, sr);
    const g = new THREE.Group();
    // Local frame: +x along the track, +y up, +z away from the track; origin at the garage line.
    g.matrixAutoUpdate = false;
    const m = new THREE.Matrix4().makeBasis(sm.t, UP, sm.r);
    m.setPosition(sm.p.clone().addScaledVector(sm.r, PIT.outer).setY(sm.p.y));
    g.matrix.copy(m);

    const col = new THREE.Color(def.color);
    const glow = uniform(0.6);
    const active = uniform(0);
    const tint = vec3(col.r, col.g, col.b);

    const box = (w: number, h: number, d: number, x: number, y: number, z: number, mat: THREE.Material) => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      mesh.position.set(x, y, z);
      g.add(mesh);
      return mesh;
    };
    const plane = (w: number, h: number, x: number, y: number, z: number, mat: THREE.Material) => {
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
      mesh.position.set(x, y, z);
      mesh.rotation.y = Math.PI; // face the track (-z)
      g.add(mesh);
      return mesh;
    };

    // Foundations (the ground falls away towards the valley behind).
    box(W, 12, D + 1, 0, -6.02, D / 2, concrete);

    // Floor: pale epoxy lit by the ceiling strips, with a team-colour border.
    const floorMat = new THREE.MeshStandardNodeMaterial({ roughness: 0.35, metalness: 0.1 });
    const fu = uv().x;
    const fv = uv().y;
    const border = step(fu, 0.02).max(step(0.98, fu)).max(step(0.97, fv));
    floorMat.colorNode = mix(color(0x2c3040), tint, border);
    floorMat.emissiveNode = mix(color(0x3a3f52).mul(0.35), tint.mul(1.4), border).mul(glow);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(W - 0.4, D), floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(0, 0.03, D / 2);
    g.add(floor);

    // Walls, ceiling and the strip lights.
    box(0.3, 6.6, D, -W / 2, 3.3, D / 2, panelMat);
    box(0.3, 6.6, D, W / 2, 3.3, D / 2, panelMat);
    const backMat = new THREE.MeshStandardNodeMaterial({ roughness: 0.6 });
    backMat.colorNode = color(0x1a1d27);
    backMat.emissiveNode = color(0x1a1d27).mul(glow).mul(0.8);
    box(W, 6.6, 0.3, 0, 3.3, D, backMat);
    box(W, 0.3, D, 0, 6.45, D / 2, panelMat);
    const stripMat = new THREE.MeshBasicNodeMaterial();
    stripMat.colorNode = vec3(1, 0.97, 0.92).mul(glow.mul(3.2));
    for (const x of [-3.6, 0, 3.6]) box(0.22, 0.06, D - 1.2, x, 6.26, D / 2, stripMat);

    // The screen on the back wall.
    const screen = ledSign([
      { text: def.name, size: 150, color: def.color },
      { text: def.line, size: 70, color: '#ffffff' },
      { text: `PIT BOX ${i + 1} · STOP HERE TO OPEN`, size: 40, color: '#9aa3c0' },
    ], 1024, 400);
    const screenMesh = plane(9, 3.5, 0, 3.1, D - 0.17, screen);
    // Colour accent along the back wall.
    const accent = new THREE.MeshBasicNodeMaterial();
    accent.colorNode = tint.mul(glow.mul(3));
    box(W - 0.6, 0.12, 0.06, 0, 0.9, D - 0.16, accent);

    // Props: tyre stacks and a tool cabinet.
    const tyreGeo = new THREE.CylinderGeometry(0.34, 0.34, 0.3, 18);
    const tyres = new THREE.InstancedMesh(tyreGeo, rubber, 16);
    let k = 0;
    for (const [x, z] of [[-5.0, 7.6], [-4.1, 7.9], [-5.0, 6.7], [4.9, 6.4]] as const) {
      for (let j = 0; j < 4; j++) tyres.setMatrixAt(k++, new THREE.Matrix4().makeTranslation(x, 0.15 + j * 0.31, z));
    }
    g.add(tyres);
    const tyreBand = new THREE.MeshBasicNodeMaterial();
    tyreBand.colorNode = tint.mul(1.6);
    const bands = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.345, 0.345, 0.04, 18), tyreBand, 16);
    for (let j = 0; j < 16; j++) {
      const mtx = new THREE.Matrix4();
      tyres.getMatrixAt(j, mtx);
      bands.setMatrixAt(j, mtx);
    }
    g.add(bands);
    box(1.8, 1.1, 0.65, 3.9, 0.55, D - 0.6, panelMat);
    const drawer = new THREE.MeshBasicNodeMaterial();
    drawer.colorNode = tint.mul(1.2);
    for (let j = 0; j < 3; j++) box(1.6, 0.04, 0.02, 3.9, 0.3 + j * 0.3, D - 0.95, drawer);

    // Fascia with the garage's name, and the roller door.
    box(W, 1.4, 0.45, 0, DOOR_H + 0.7, 0, panelMat);
    const sign = ledSign([{ text: `${i + 1} · ${def.name}`, size: 150, color: def.color }], 1024, 200);
    const signMesh = plane(10, 1.15, 0, DOOR_H + 0.7, -0.24, sign);
    const doorMat = new THREE.MeshStandardNodeMaterial({ roughness: 0.5, metalness: 0.6 });
    const slat = step(0.85, fract(positionWorld.y.mul(4)));
    doorMat.colorNode = mix(color(0x2a2e3a), color(0x111319), slat);
    doorMat.emissiveNode = tint.mul(step(abs(fract(positionWorld.y.mul(0.5)).sub(0.5)), 0.03)).mul(0.6);
    const door = box(W - 0.4, DOOR_H, 0.12, 0, DOOR_H / 2, 0.1, doorMat);

    // Upper floor: hospitality glass, a roof, and a neon edge.
    box(W, 3.4, D, 0, 6.6 + 1.7, D / 2, concrete);
    plane(W - 0.3, 2.2, 0, 8.2, -0.02, windows);
    box(W + 0.02, 0.35, D + 0.6, 0, 10.15, D / 2 - 0.3, panelMat);
    const neon = new THREE.MeshBasicNodeMaterial({ fog: false });
    neon.colorNode = tint.mul(2.4);
    box(W, 0.14, 0.14, 0, 10.0, -0.62, neon);

    // Light spilling out onto the pit lane, brighter when the door is up and
    // pulsing while a car sits in the box.
    const spillMat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
    const across = float(1).sub(uv().y); // 1 at the garage, 0 towards the track
    const along = abs(uv().x.sub(0.5)).mul(2);
    const pulse = float(1).add(active.mul(0.6));
    spillMat.colorNode = tint.mul(smoothstep(0.0, 1.0, across).mul(smoothstep(1.0, 0.6, along)).mul(glow.mul(0.2)).mul(pulse));
    const spill = new THREE.Mesh(new THREE.PlaneGeometry(W - 1, 7), spillMat);
    spill.rotation.x = -Math.PI / 2;
    spill.position.set(0, 0.05, -3.5);
    g.add(spill);

    g.updateMatrixWorld(true);
    group.add(g);
    // Glance at a point between the door and the back screen, so the camera looks into the bay.
    const look = screenMesh.getWorldPosition(new THREE.Vector3()).lerp(signMesh.getWorldPosition(new THREE.Vector3()), 0.25);
    spots.push({ def, sr, sign: look });
    doors.push({ mesh: door, open: 0.72, target: 0.72, glow: glow as unknown as { value: number }, active: active as unknown as { value: number } });
  });

  // "PIT LANE" sign at the entry, facing the cars coming out of the chicane.
  {
    const sr = PIT.entryA - 28;
    const sm = pitSample(track, sr);
    const b = new THREE.Group();
    const base = sm.p.clone().addScaledVector(sm.r, 16.5);
    b.position.set(base.x, sm.p.y, base.z);
    const facing = sm.t.clone().multiplyScalar(-0.9).addScaledVector(sm.r, -0.42).normalize();
    b.rotation.y = Math.atan2(facing.x, facing.z);
    const panel = new THREE.Mesh(new THREE.PlaneGeometry(12, 4), ledSign([
      { text: 'PIT LANE ▸', size: 120, color: '#ffffff' },
      { text: 'KEEP RIGHT · 6 GARAGES', size: 58, color: '#9dff3c' },
    ]));
    panel.position.y = 5;
    b.add(panel);
    const back = new THREE.Mesh(new THREE.BoxGeometry(12.4, 4.4, 0.3), panelMat);
    back.position.set(0, 5, -0.2);
    b.add(back);
    for (const x of [-4.5, 4.5]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.35, 3.2, 0.35), panelMat);
      post.position.set(x, 1.6, -0.2);
      b.add(post);
    }
    group.add(b);
  }

  return {
    group,
    garages: spots,
    /** 0 = shut, 1 = fully up (idle is ~0.72). `active` pulses the light in the box. */
    setDoor(i: number, target: number, active: boolean) {
      doors[i].target = target;
      doors[i].active.value = active ? 1 : 0;
    },
    update(dt: number) {
      for (const d of doors) {
        d.open += (d.target - d.open) * (1 - Math.exp(-dt * 3));
        const shown = Math.max(0.02, 1 - d.open);
        d.mesh.scale.y = shown;
        d.mesh.position.y = DOOR_H - (DOOR_H * shown) / 2;
        d.glow.value = 0.55 + d.open * 0.8;
      }
    },
  };
}

export type PitBuilding = ReturnType<typeof buildPitBuilding>;
