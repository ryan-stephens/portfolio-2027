import * as THREE from 'three/webgpu';
import {
  abs, color, floor, fract, hash, max, mix, normalize, positionLocal, positionWorld,
  pow, sin, smoothstep, step, texture, time, uniform, uv, vec3, dot,
} from 'three/tsl';
import type { Track } from './track';
import { Terrain } from './terrain';
import { POLE_SPACING } from './track';
import { BARRIER_OFFSET, CANOPY_AT, SECTOR_MARKS } from './layout';

const SUN_DIR = new THREE.Vector3(-0.8, 0.06, 0.6).normalize();
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _v = new THREE.Vector3();
const _s = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

/** Things that animate or respond to the game, handed back to main.ts. */
export interface Scenery {
  group: THREE.Group;
  /** 0–5 start lights lit; -1 = all off. */
  setStartLights(n: number): void;
  update(dt: number): void;
}

export function buildScenery(track: Track, quality: { high: boolean }): Scenery {
  const group = new THREE.Group();
  const terrain = new Terrain(track, quality);
  group.add(sky());
  group.add(terrain.group);
  group.add(floodlights(track, terrain, quality.high));
  group.add(grandstand(track));
  group.add(canopy(track));
  group.add(boards(track, terrain));
  const start = gantries(track);
  group.add(start.group);
  return { group, setStartLights: start.setLights, update: (dt) => terrain.update(dt) };
}

/** Equirectangular night environment for reflections on the car and water. */
export function environmentTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 512;
  const g = c.getContext('2d')!;
  const grd = g.createLinearGradient(0, 0, 0, 512);
  grd.addColorStop(0, '#05060f');
  grd.addColorStop(0.42, '#1a1440');
  grd.addColorStop(0.5, '#6a2c5e');
  grd.addColorStop(0.53, '#1a1220');
  grd.addColorStop(1, '#050508');
  g.fillStyle = grd;
  g.fillRect(0, 0, 1024, 512);
  // Floodlight banks and neon smudges so glossy surfaces have something to catch.
  for (let i = 0; i < 26; i++) {
    const x = (i / 26) * 1024 + Math.random() * 20;
    g.fillStyle = 'rgba(255,240,215,0.95)';
    g.fillRect(x, 150 + Math.random() * 40, 16, 6);
  }
  for (let i = 0; i < 10; i++) {
    g.fillStyle = i % 2 ? 'rgba(0,229,255,0.6)' : 'rgba(255,43,214,0.6)';
    g.fillRect(Math.random() * 1024, 250 + Math.random() * 10, 120, 4);
  }
  const t = new THREE.CanvasTexture(c);
  t.mapping = THREE.EquirectangularReflectionMapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// ------------------------------------------------------------------ sky

function sky(): THREE.Mesh {
  const mat = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, fog: false, depthWrite: false });
  const dir = normalize(positionLocal);
  const h = dir.y;
  const zenith = color(0x04050d);
  const mid = color(0x15123a);
  const horizon = color(0x4a2154);
  let c = mix(horizon, mid, smoothstep(0.0, 0.18, h));
  c = mix(c, zenith, smoothstep(0.18, 0.7, h));
  // Last of the sunset glow, low in the west.
  const sun = max(dot(dir, vec3(SUN_DIR.x, SUN_DIR.y, SUN_DIR.z)), 0);
  c = c.add(color(0xff5a36).mul(pow(sun, 6).mul(0.9)).mul(smoothstep(0.35, -0.02, h)));
  // Sparse stars.
  const cell = floor(dir.mul(420));
  const star = step(0.9975, hash(cell.x.add(cell.y.mul(131)).add(cell.z.mul(7919))));
  c = c.add(vec3(star.mul(smoothstep(0.12, 0.5, h)).mul(0.9)));
  // Below the horizon, fade to the fog colour.
  c = mix(c, color(0x1c1328), smoothstep(0.0, -0.05, h));
  mat.colorNode = c;
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(2500, 48, 24), mat);
  mesh.renderOrder = -1;
  mesh.frustumCulled = false;
  return mesh;
}

// ------------------------------------------------------------------ floodlights

function floodlights(track: Track, terrain: Terrain, cones: boolean): THREE.Group {
  const g = new THREE.Group();
  const count = Math.floor(track.length / POLE_SPACING);
  const placements: Array<{ base: THREE.Vector3; aim: THREE.Vector3 }> = [];
  for (let k = 0; k < count; k++) {
    // Same rule as the road shader: even poles on the right, odd on the left.
    const side = k % 2 === 0 ? 1 : -1;
    const sm = track.at((k * POLE_SPACING) / track.length);
    const base = sm.p.clone().addScaledVector(sm.r, side * (BARRIER_OFFSET + 3.5));
    if (track.clearance(base) < BARRIER_OFFSET + 1) continue;
    base.y = terrain.heightAt(base.x, base.z);
    const aim = sm.p.clone().addScaledVector(sm.r, side * 3.5);
    placements.push({ base, aim });
  }
  const H = 15;
  const poles = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.18, 0.28, H, 8).translate(0, H / 2, 0),
    new THREE.MeshStandardNodeMaterial({ color: 0x2a2e38, roughness: 0.5, metalness: 0.6 }),
    placements.length,
  );
  const headMat = new THREE.MeshBasicNodeMaterial({ fog: false });
  headMat.colorNode = color(0xfff1dc).mul(9);
  const heads = new THREE.InstancedMesh(new THREE.BoxGeometry(2.8, 0.7, 0.35), headMat, placements.length);
  placements.forEach(({ base, aim }, i) => {
    const headY = aim.y + H;
    poles.setMatrixAt(i, _m.compose(_v.set(base.x, base.y, base.z), _q.identity(), _s.set(1, Math.max(2, headY - base.y) / H, 1)));
    const head = new THREE.Vector3(base.x, headY, base.z);
    const look = new THREE.Matrix4().lookAt(head, aim, UP);
    _q.setFromRotationMatrix(look);
    heads.setMatrixAt(i, _m.compose(head, _q, _s.set(1, 1, 1)));
  });
  g.add(poles, heads);

  if (cones) {
    // Fake volumetric beams: additive cones from each head down to its pool.
    const coneMat = new THREE.MeshBasicNodeMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
    });
    const along = uv().y; // 1 at the lamp, 0 at the ground
    coneMat.colorNode = color(0xfff0d8).mul(pow(along, 2.2).mul(0.11));
    const len = 1;
    const coneGeo = new THREE.CylinderGeometry(0.4, 7, len, 24, 1, true).translate(0, -len / 2, 0);
    const beams = new THREE.InstancedMesh(coneGeo, coneMat, placements.length);
    placements.forEach(({ base, aim }, i) => {
      const head = new THREE.Vector3(base.x, aim.y + H - 0.4, base.z);
      const target = aim.clone();
      const d = head.distanceTo(target);
      const dir = target.clone().sub(head).normalize();
      _q.setFromUnitVectors(new THREE.Vector3(0, -1, 0), dir);
      beams.setMatrixAt(i, _m.compose(head, _q, _s.set(1, d, 1)));
    });
    beams.renderOrder = 2;
    g.add(beams);
  }
  return g;
}

// ------------------------------------------------------------------ skyline

/** Main grandstand along the start/finish straight, built in the track's frame. */
function grandstand(track: Track): THREE.Group {
  const g = new THREE.Group();
  const sm = track.at(0.025);
  // Pick the side with more room; build with local +x along the track, +z away from it.
  const left = sm.p.clone().addScaledVector(sm.r, -(BARRIER_OFFSET + 14));
  const side = track.clearance(left) > BARRIER_OFFSET + 8 ? -1 : 1;
  g.position.copy(sm.p).addScaledVector(sm.r, side * (BARRIER_OFFSET + 1.5));
  g.position.y = sm.p.y - 0.2;
  g.rotation.y = Math.atan2(-sm.t.z, sm.t.x) + (side < 0 ? Math.PI : 0);
  const len = 150;
  const tiers = 10;
  const seatMat = new THREE.MeshStandardNodeMaterial({ roughness: 0.8 });
  const seat = step(0.5, fract(positionWorld.x.add(positionWorld.z).div(0.6)));
  seatMat.colorNode = mix(color(0x1a2240), color(0x27306a), seat).mul(1.2);
  const concrete = new THREE.MeshStandardNodeMaterial({ color: 0x1c1e26, roughness: 0.9 });
  for (let t = 0; t < tiers; t++) {
    const box = new THREE.Mesh(new THREE.BoxGeometry(len, 0.55 * (t + 1), 1.2), t === 0 ? concrete : seatMat);
    box.position.set(0, 0.275 * (t + 1), 4 + t * 1.2);
    g.add(box);
  }
  // Under-structure so the stand doesn't float on slopes.
  const base = new THREE.Mesh(new THREE.BoxGeometry(len, 12, tiers * 1.2), concrete);
  base.position.set(0, -6, 4 + tiers * 0.6);
  g.add(base);
  const roofMat = new THREE.MeshStandardNodeMaterial({ color: 0x15171f, roughness: 0.5, metalness: 0.5 });
  const roof = new THREE.Mesh(new THREE.BoxGeometry(len + 6, 0.4, 15), roofMat);
  roof.position.set(0, 10, 9);
  g.add(roof);
  const ledMat = new THREE.MeshBasicNodeMaterial({ fog: false });
  ledMat.colorNode = mix(color(0x00e5ff), color(0xff2bd6), sin(positionWorld.x.add(positionWorld.z).mul(0.05).sub(time.mul(1.5))).mul(0.5).add(0.5)).mul(3);
  const led = new THREE.Mesh(new THREE.BoxGeometry(len + 6, 0.18, 0.2), ledMat);
  led.position.set(0, 9.75, 1.6);
  g.add(led);
  return g;
}

// ------------------------------------------------------------------ the LED canopy

/**
 * The circuit's signature: a lattice canopy arching over the track, its LED
 * diamonds rippling through colour. An original take on the "light-up building
 * over the track" idea — not a model of any real hotel.
 */
function canopy(track: Track): THREE.Group {
  const g = new THREE.Group();
  const sm = track.at(CANOPY_AT);
  const span = 46;
  const len = 90;
  const geo = new THREE.CylinderGeometry(span / 2, span / 2, len, 64, 24, true, -Math.PI / 2, Math.PI);
  geo.rotateZ(Math.PI / 2).rotateX(-Math.PI / 2); // axis along local x, arch rising over the track
  geo.scale(1, 0.85, 1);
  const mat = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide, transparent: true, depthWrite: false, fog: false });
  const u = uv().x.mul(34);
  const v = uv().y.mul(22);
  const d1 = abs(fract(u.add(v)).sub(0.5));
  const d2 = abs(fract(u.sub(v)).sub(0.5));
  const line = smoothstep(0.43, 0.49, max(d1, d2));
  const cellId = floor(u.add(v)).add(floor(u.sub(v)).mul(37));
  const wave = sin(uv().y.mul(9).sub(time.mul(1.3)).add(uv().x.mul(4))).mul(0.5).add(0.5);
  const hueA = mix(color(0x00e5ff), color(0x7a3cff), wave);
  const hueB = mix(hueA, color(0xff2bd6), smoothstep(0.6, 1.0, sin(time.mul(0.7).add(cellId.mul(0.13))).mul(0.5).add(0.5)));
  // Mostly lattice; only a few cells glow faintly so the sky still shows through.
  const fill = step(0.82, hash(cellId)).mul(hash(cellId.add(7)).mul(0.25)).add(0.015);
  mat.colorNode = hueB.mul(line.mul(3.4).add(fill));
  mat.opacityNode = line.mul(0.9).add(fill.mul(1.6));
  const shell = new THREE.Mesh(geo, mat);
  shell.position.copy(sm.p).setY(sm.p.y - 0.2);
  shell.rotation.y = Math.atan2(-sm.t.z, sm.t.x);
  g.add(shell);

  return g;
}

// ------------------------------------------------------------------ gantries, signs & boards

function ledSign(lines: Array<{ text: string; size: number; color: string }>, w = 1024, h = 256, bg = '#05060c'): THREE.MeshBasicNodeMaterial {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d')!;
  g.fillStyle = bg;
  g.fillRect(0, 0, w, h);
  const total = lines.reduce((a, l) => a + l.size * 1.15, 0);
  let y = (h - total) / 2;
  for (const l of lines) {
    g.font = `700 ${l.size}px "Segoe UI", system-ui, sans-serif`;
    g.fillStyle = l.color;
    g.textAlign = 'center';
    g.textBaseline = 'top';
    g.fillText(l.text, w / 2, y);
    y += l.size * 1.15;
  }
  // LED dot mask.
  g.globalCompositeOperation = 'destination-in';
  const dot = document.createElement('canvas');
  dot.width = dot.height = 6;
  const dg = dot.getContext('2d')!;
  dg.fillStyle = '#fff';
  dg.beginPath();
  dg.arc(3, 3, 2.4, 0, Math.PI * 2);
  dg.fill();
  g.fillStyle = g.createPattern(dot, 'repeat')!;
  g.fillRect(0, 0, w, h);
  g.globalCompositeOperation = 'destination-over';
  g.fillStyle = bg;
  g.fillRect(0, 0, w, h);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  const m = new THREE.MeshBasicNodeMaterial({ fog: false, side: THREE.DoubleSide });
  m.colorNode = texture(tex).rgb.mul(2.6);
  return m;
}

function gantry(track: Track, at: number, sign: THREE.Material): { group: THREE.Group; frame: THREE.Object3D } {
  const sm = track.at(at);
  const g = new THREE.Group();
  g.position.copy(sm.p);
  g.rotation.y = Math.atan2(-sm.t.z, sm.t.x) + Math.PI / 2; // local x across the track
  const steel = new THREE.MeshStandardNodeMaterial({ color: 0x23262f, roughness: 0.45, metalness: 0.7 });
  const half = BARRIER_OFFSET + 0.6;
  for (const s of [-1, 1]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.7, 8.6, 0.7), steel);
    leg.position.set(s * half, 4.3, 0);
    g.add(leg);
  }
  const beam = new THREE.Mesh(new THREE.BoxGeometry(half * 2 + 0.7, 1.1, 0.9), steel);
  beam.position.y = 8.3;
  g.add(beam);
  const panel = new THREE.Mesh(new THREE.PlaneGeometry(16, 4), sign);
  panel.position.set(0, 6.0, 0.5);
  // Face the oncoming car: the car approaches from -tangent, local +z points backwards.
  panel.rotation.y = Math.PI;
  panel.position.z = -0.5;
  g.add(panel);
  return { group: g, frame: beam };
}

function gantries(track: Track): { group: THREE.Group; setLights(n: number): void } {
  const group = new THREE.Group();
  const startSign = ledSign([
    { text: 'RYAN STEPHENS', size: 120, color: '#ffffff' },
    { text: 'SECTOR 1 · EXPERIENCE', size: 56, color: '#00e5ff' },
  ]);
  const start = gantry(track, 0.004, startSign);
  group.add(start.group);

  // Five start-light columns, two lamps each, above the sign.
  const lamps: THREE.MeshBasicNodeMaterial[] = [];
  const box = new THREE.MeshStandardNodeMaterial({ color: 0x08090c, roughness: 0.6 });
  for (let i = 0; i < 5; i++) {
    const housing = new THREE.Mesh(new THREE.BoxGeometry(1.2, 2.6, 0.6), box);
    housing.position.set((i - 2) * 1.7, 10.4, -0.2);
    start.group.add(housing);
    const intensity = uniform(0);
    const mat = new THREE.MeshBasicNodeMaterial({ fog: false });
    mat.colorNode = mix(color(0x220406), color(0xff1a1a).mul(14), intensity);
    (mat as unknown as { intensity: typeof intensity }).intensity = intensity;
    lamps.push(mat);
    for (const y of [9.8, 11.0]) {
      const lamp = new THREE.Mesh(new THREE.CircleGeometry(0.42, 20), mat);
      lamp.position.set((i - 2) * 1.7, y, -0.55);
      lamp.rotation.y = Math.PI;
      start.group.add(lamp);
    }
  }

  const s2 = gantry(track, SECTOR_MARKS[1], ledSign([
    { text: 'SECTOR 2', size: 70, color: '#ff2bd6' },
    { text: 'PROJECTS', size: 120, color: '#ffffff' },
  ]));
  const s3 = gantry(track, SECTOR_MARKS[2], ledSign([
    { text: 'SECTOR 3', size: 70, color: '#ffb000' },
    { text: 'SKILLS', size: 120, color: '#ffffff' },
  ]));
  group.add(s2.group, s3.group);

  return {
    group,
    setLights(n: number) {
      lamps.forEach((m, i) => {
        (m as unknown as { intensity: { value: number } }).intensity.value = i < n ? 1 : 0;
      });
    },
  };
}

/** Trackside LED boards that carry the headline of each part of the story. */
function boards(track: Track, terrain: Terrain): THREE.Group {
  const g = new THREE.Group();
  const entries: Array<{ at: number; lines: Array<{ text: string; size: number; color: string }> }> = [
    { at: 0.035, lines: [{ text: '2012 · QAT GLOBAL', size: 64, color: '#00e5ff' }, { text: 'QA intern → developer', size: 54, color: '#fff' }] },
    { at: 0.085, lines: [{ text: '2014 · IOWA STATE', size: 64, color: '#00e5ff' }, { text: 'Head IT technician', size: 54, color: '#fff' }] },
    { at: 0.14, lines: [{ text: '2017 · QAT GLOBAL', size: 64, color: '#00e5ff' }, { text: 'Healthcare apps, .NET', size: 54, color: '#fff' }] },
    { at: 0.21, lines: [{ text: '2021 · KBX', size: 64, color: '#00e5ff' }, { text: 'Senior engineer, TMS 2.0', size: 54, color: '#fff' }] },
    { at: 0.265, lines: [{ text: '2026 · VETERANS UNITED', size: 60, color: '#00e5ff' }, { text: 'AI tooling', size: 54, color: '#fff' }] },
    { at: 0.315, lines: [{ text: 'MEDEXTRACT', size: 84, color: '#ff2bd6' }, { text: 'AI agent for underwriting', size: 48, color: '#fff' }] },
    { at: 0.36, lines: [{ text: 'AI INFRA TEMPLATE', size: 76, color: '#ff2bd6' }, { text: 'Self-hosted MLOps', size: 48, color: '#fff' }] },
    { at: 0.405, lines: [{ text: 'SPEAKEASY', size: 84, color: '#ff2bd6' }, { text: 'Voice-to-text SaaS', size: 48, color: '#fff' }] },
    { at: 0.445, lines: [{ text: 'SECOND BRAIN', size: 84, color: '#ff2bd6' }, { text: 'AI knowledge manager', size: 48, color: '#fff' }] },
    { at: 0.49, lines: [{ text: 'RC-PADDOCK.COM', size: 80, color: '#ff2bd6' }, { text: 'Community platform, live', size: 48, color: '#fff' }] },
    { at: 0.525, lines: [{ text: 'RESUME MAKER', size: 84, color: '#ff2bd6' }, { text: 'My job-search machine', size: 48, color: '#fff' }] },
    { at: 0.61, lines: [{ text: 'TYPESCRIPT · PYTHON · C#', size: 60, color: '#ffb000' }, { text: 'Languages', size: 48, color: '#fff' }] },
    { at: 0.67, lines: [{ text: 'ANGULAR · REACT · NEXT', size: 60, color: '#ffb000' }, { text: 'Front-end', size: 48, color: '#fff' }] },
    { at: 0.73, lines: [{ text: 'NODE · NEST · FASTAPI', size: 60, color: '#ffb000' }, { text: 'Back-end & APIs', size: 48, color: '#fff' }] },
    { at: 0.79, lines: [{ text: 'LANGGRAPH · BEDROCK · RAG', size: 56, color: '#ffb000' }, { text: 'AI & automation', size: 48, color: '#fff' }] },
    { at: 0.835, lines: [{ text: 'DOCKER · K8S · KAFKA', size: 60, color: '#ffb000' }, { text: 'Infrastructure', size: 48, color: '#fff' }] },
  ];
  const steel = new THREE.MeshStandardNodeMaterial({ color: 0x1d2028, roughness: 0.5, metalness: 0.6 });
  for (const e of entries) {
    const sm = track.at(e.at);
    // Put the board on whichever side has room.
    let side = 1;
    let base = sm.p.clone().addScaledVector(sm.r, BARRIER_OFFSET + 5);
    if (track.clearance(base) < BARRIER_OFFSET + 3) {
      side = -1;
      base = sm.p.clone().addScaledVector(sm.r, -(BARRIER_OFFSET + 5));
      if (track.clearance(base) < BARRIER_OFFSET + 3) continue;
    }
    const b = new THREE.Group();
    b.position.copy(base);
    b.position.y = Math.max(sm.p.y, terrain.heightAt(base.x, base.z));
    // Face the approaching driver, angled ~35° towards the track.
    const facing = sm.t.clone().multiplyScalar(-0.82).addScaledVector(sm.r, -side * 0.57).normalize();
    b.rotation.y = Math.atan2(facing.x, facing.z);
    const panel = new THREE.Mesh(new THREE.PlaneGeometry(12, 3), ledSign(e.lines));
    panel.position.y = 4.2;
    b.add(panel);
    const back = new THREE.Mesh(new THREE.BoxGeometry(12.4, 3.4, 0.3), steel);
    back.position.set(0, 4.2, -0.2);
    b.add(back);
    for (const x of [-4.5, 4.5]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.3, 2.6, 0.3), steel);
      post.position.set(x, 1.3, -0.2);
      b.add(post);
    }
    g.add(b);
  }
  return g;
}
