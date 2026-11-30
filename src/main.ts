import * as THREE from 'three/webgpu';
import { pass, uniform, uv, smoothstep, length, float } from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import RAPIER from '@dimforge/rapier3d';

import { Track } from './track';
import { buildScenery, environmentTexture } from './scenery';
import { Car, loadCarModel } from './car';
import { Input } from './input';
import { ChaseCamera } from './camera';
import { Sound } from './audio';
import { Autopilot } from './autopilot';
import { ALL_SECTIONS, CONTACT, INTRO, SECTORS, type Section } from './content';
import { CANOPY_AT, ROAD_HALF_WIDTH, SECTOR_MARKS } from './layout';

const $ = <T extends HTMLElement = HTMLElement>(sel: string) => document.querySelector<T>(sel)!;
const PHYS_STEP = 1 / 60;
const coarse = matchMedia('(pointer: coarse)').matches;
const quality = { high: !coarse };
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

type Phase = 'loading' | 'intro' | 'countdown' | 'racing';

const fmt = (ms: number) => {
  const m = Math.floor(ms / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  const x = Math.floor(ms % 1000);
  return `${m}:${String(s).padStart(2, '0')}.${String(x).padStart(3, '0')}`;
};

function setLoad(p: number, text: string) {
  $('#load-bar').style.width = `${Math.round(p * 100)}%`;
  $('#load-text').textContent = text;
}

// ------------------------------------------------------------------ panels

const panel = $<HTMLDialogElement>('#panel');
let onPanelChange: (open: boolean) => void = () => {};

function sectionTag(sec: Section): string {
  if (sec.tag === 'GRID') return 'DRIVER';
  if (sec.tag === 'FINISH') return 'CHEQUERED FLAG';
  return `SECTOR ${sec.tag.slice(1)}`;
}

function openSection(sec: Section) {
  $('#panel-tag').textContent = sectionTag(sec);
  $('#panel-title').textContent = sec.title;
  $('#panel-body').innerHTML = sec.body;
  showPanel();
}

function openPitWall() {
  $('#panel-tag').textContent = 'PIT WALL';
  $('#panel-title').textContent = 'Everything, no driving required';
  $('#panel-body').innerHTML = ALL_SECTIONS.map(
    (s) => `<section><p class="tag">${sectionTag(s)}</p><h2>${s.title}</h2>${s.body}</section>`,
  ).join('');
  showPanel();
}

function showPanel() {
  if (!panel.open) panel.showModal();
  $('#panel-body').scrollTop = 0;
  onPanelChange(true);
}

function closePanel() {
  if (panel.open) panel.close();
}
panel.addEventListener('close', () => onPanelChange(false));
panel.addEventListener('click', (e) => {
  if (e.target === panel) closePanel(); // backdrop click
});
$('#panel-close').addEventListener('click', closePanel);
$('#panel-back').addEventListener('click', closePanel);
$('#btn-skip').addEventListener('click', openPitWall);
$('#btn-pitwall').addEventListener('click', openPitWall);

// ------------------------------------------------------------------ boot

async function boot() {
  const carModel = loadCarModel(); // download in parallel with renderer start-up
  setLoad(0.25, 'Starting the renderer…');
  const canvas = $<HTMLCanvasElement>('#scene');
  // WebGPU where available, WebGL 2 otherwise. `?webgl` forces the fallback for testing.
  const forceWebGL = new URLSearchParams(location.search).has('webgl');
  const renderer = new THREE.WebGPURenderer({ canvas, antialias: quality.high, forceWebGL });
  renderer.setPixelRatio(Math.min(devicePixelRatio, quality.high ? 2 : 1.5));
  renderer.setSize(innerWidth, innerHeight);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = quality.high;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  await renderer.init();
  const backend = (renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend ? 'WebGPU' : 'WebGL 2';

  setLoad(0.4, 'Laying the asphalt…');
  const scene = new THREE.Scene();
  // Ardennes night: cool mist that thickens with distance.
  scene.fog = new THREE.FogExp2(0x161a2c, 0.0015);
  scene.environment = environmentTexture();
  scene.environmentIntensity = 0.9;

  const track = new Track();
  scene.add(track.buildMeshes());
  const scenery = buildScenery(track, quality);
  scene.add(scenery.group);

  scene.add(new THREE.HemisphereLight(0x5466b0, 0x0b0a14, 1.1));
  const moon = new THREE.DirectionalLight(0xb7c4ff, 1.3);
  moon.position.set(-60, 120, 40);
  moon.castShadow = quality.high;
  moon.shadow.mapSize.set(2048, 2048);
  const sc = moon.shadow.camera;
  sc.left = -30; sc.right = 30; sc.top = 30; sc.bottom = -30; sc.near = 1; sc.far = 300;
  moon.shadow.bias = -0.0004;
  scene.add(moon, moon.target);

  setLoad(0.55, 'Rolling the car out…');
  const world = new RAPIER.World({ x: 0, y: -16, z: 0 });
  world.timestep = PHYS_STEP;
  track.buildColliders(world);
  const car = new Car(world, await carModel);
  scene.add(car.root);

  // Grid slot: 25 m behind the line.
  const grid = track.at(1 - 25 / track.length);
  car.place(grid.p, grid.t);
  world.step();
  car.snapshot();
  car.render(1, 0);

  const chase = new ChaseCamera(innerWidth / innerHeight);
  // Keep the camera above the road over crests (e.g. looking back up a hill).
  chase.groundAt = (p) => track.heightAt(p, idx);
  const camera = chase.camera;
  chase.snap(car.position, car.forward());

  // Post: HDR scene → bloom → vignette (tone mapping is applied on output).
  const pipeline = new THREE.RenderPipeline(renderer);
  const scenePass = pass(scene, camera);
  const sceneColor = scenePass.getTextureNode('output');
  const bloomPass = bloom(sceneColor, quality.high ? 0.75 : 0.6, 0.55, 1.05);
  if (!quality.high) bloomPass.setResolutionScale(0.35);
  const vignetteAmt = uniform(0.42);
  const vignette = float(1).sub(smoothstep(0.35, 0.95, length(uv().sub(0.5)).mul(1.25)).mul(vignetteAmt));
  pipeline.outputNode = sceneColor.add(bloomPass).mul(vignette);

  setLoad(0.75, 'Compiling shaders…');
  await renderer.compileAsync(scene, camera);

  addEventListener('resize', () => {
    renderer.setSize(innerWidth, innerHeight);
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
  });

  // ---------------------------------------------------------------- game state
  const input = new Input();
  const autopilot = new Autopilot(track);
  let autoOn = false;
  const sound = new Sound();
  if (coarse) input.bindTouch($('#touch'));

  let phase: Phase = 'intro';
  let paused = false;
  let acc = 0;
  let last = performance.now();
  let idx = track.nearest(car.position);
  let prevIdx = idx;
  const n = track.samples.length;
  let lapTime = 0; // ms of simulated time, so pauses don't count
  let lapArmed = false;
  let firstLapStarted = false;
  let best = Number(localStorage.getItem('rs-best-lap-ardennes')) || 0;
  let sector = -1;
  let shownContact = false;
  let cardSection: Section | null = null;
  let flippedFor = 0;
  let prevSpeed = 0;
  const sectorDone = [false, false, false];

  if (best) $('#t-best').textContent = fmt(best);

  onPanelChange = (open) => {
    paused = open && phase !== 'intro';
    sound.setPaused(open);
    if (!open) last = performance.now();
  };

  const showCard = (sec: Section) => {
    cardSection = sec;
    $('#card-tag').textContent = sec.tag === 'GRID' ? 'ON THE GRID' : sectionTag(sec);
    $('#card-title').textContent = sec.title;
    $('#card-teaser').textContent = sec.teaser;
    const card = $('#card');
    card.hidden = false;
    card.style.animation = 'none';
    void card.offsetWidth;
    card.style.animation = '';
  };
  $('#card-open').addEventListener('click', () => cardSection && openSection(cardSection));

  input.on('open', () => {
    if (panel.open) return closePanel();
    if (phase === 'racing' && cardSection) openSection(cardSection);
  });
  input.on('close', closePanel);
  input.on('mute', () => toggleMute());
  input.on('reset', () => phase === 'racing' && !paused && respawn());

  const toggleMute = () => {
    sound.setMuted(!sound.muted);
    $('#btn-mute').textContent = sound.muted ? '🔇' : '🔊';
  };
  $('#btn-mute').addEventListener('click', toggleMute);

  const setAuto = (on: boolean) => {
    autoOn = on;
    const b = $('#btn-auto');
    b.textContent = on ? '■ Take the wheel' : '▶ Autopilot';
    b.classList.toggle('on', on);
  };
  $('#btn-auto').addEventListener('click', () => phase === 'racing' && setAuto(!autoOn));
  input.on('auto', () => phase === 'racing' && setAuto(!autoOn));

  const respawn = () => {
    const sm = track.samples[idx];
    car.place(sm.p, sm.t);
    flippedFor = 0;
  };

  // Minimap.
  const mm = $<SVGSVGElement & HTMLElement>('#minimap');
  const box = new THREE.Box2();
  // The circuit is long north–south, so the map is turned 90° to fit the wide box.
  // A rotation (not a mirror): svg x = world z, svg y = -world x.
  track.samples.forEach((s) => box.expandByPoint(new THREE.Vector2(s.p.z, -s.p.x)));
  const pad = 30;
  mm.setAttribute('viewBox', `${box.min.x - pad} ${box.min.y - pad} ${box.max.x - box.min.x + pad * 2} ${box.max.y - box.min.y + pad * 2}`);
  const pts = track.samples.filter((_, i) => i % 4 === 0).map((s) => `${s.p.z.toFixed(1)},${(-s.p.x).toFixed(1)}`).join(' ');
  // Start/finish: a white bar across the track. Sector splits: pink dots.
  const sf = track.samples[0];
  const sfA = sf.p.clone().addScaledVector(sf.r, 22);
  const sfB = sf.p.clone().addScaledVector(sf.r, -22);
  const startLine = `<line x1="${sfA.z}" y1="${-sfA.x}" x2="${sfB.z}" y2="${-sfB.x}" stroke="#fff" stroke-width="12" stroke-linecap="round"/>`;
  const sectorDots = SECTOR_MARKS.slice(1).map((f) => {
    const s = track.at(f).p;
    return `<circle cx="${s.z}" cy="${-s.x}" r="12" fill="#ff2bd6"/>`;
  }).join('');
  mm.innerHTML = `<polygon points="${pts}" fill="none" stroke="rgba(255,255,255,0.75)" stroke-width="14" stroke-linejoin="round"/>${startLine}${sectorDots}<circle id="mm-car" r="22" fill="#00e5ff" stroke="#07060f" stroke-width="6"/>`;
  const mmCar = mm.querySelector('#mm-car')!;

  // ---------------------------------------------------------------- start sequence
  const lightsEl = $('#lights');
  const lightEls = [...lightsEl.querySelectorAll('i')];
  const setLights = (k: number) => {
    scenery.setStartLights(k);
    lightEls.forEach((el, i) => el.classList.toggle('on', i < k));
  };

  const startRace = () => {
    if (phase !== 'intro') return;
    sound.start();
    if (sound.muted) sound.setMuted(true);
    phase = 'countdown';
    $('#intro').classList.add('out');
    setTimeout(() => ($('#intro').hidden = true), 800);
    $('#hud').hidden = false;
    if (coarse) {
      $('#touch').hidden = false;
      $('#rotate').hidden = false;
    }
    showCard(INTRO);
    lightsEl.classList.add('show');
    let k = 0;
    const step = () => {
      if (phase !== 'countdown') return;
      k++;
      setLights(k);
      if (k < 5) setTimeout(step, 850);
      else setTimeout(lightsOut, 700 + Math.random() * 1300);
    };
    setTimeout(step, 1300);
  };

  const lightsOut = () => {
    if (phase === 'racing') return;
    setLights(0);
    phase = 'racing';
    input.enabled = true;
    lapTime = 0;
    const go = $('#go');
    go.textContent = 'LIGHTS OUT';
    go.classList.remove('show');
    void go.offsetWidth;
    go.classList.add('show');
    setTimeout(() => lightsEl.classList.remove('show'), 1200);
  };

  const startBtn = $<HTMLButtonElement>('#btn-start');
  startBtn.addEventListener('click', startRace);
  setLoad(1, `Ready · ${backend}`);
  startBtn.disabled = false;
  startBtn.focus();

  // Dev hook for automated checks.
  if (import.meta.env.DEV) {
    (window as unknown as Record<string, unknown>).__game = {
      car, track, input, world, lightsOut, setAuto, autopilot,
      get phase() { return phase; },
      get lapTime() { return lapTime; },
      get best() { return best; },
      get idx() { return idx; },
    };
  }

  // ---------------------------------------------------------------- loop
  const sectorEls = [...document.querySelectorAll<HTMLElement>('.sectors b')];
  const lapEl = $('#t-lap');
  const speedEl = $('#speed');
  const gearEl = $('#gear');
  const rpmEl = $('#rpm-bar');
  const fwd = new THREE.Vector3();
  const shadowOffset = new THREE.Vector3(-30, 60, 20);

  renderer.setAnimationLoop(() => {
    const now = performance.now();
    const dt = Math.min((now - last) / 1000, 0.1);
    last = now;

    input.update(dt);
    const lat = track.lateral(car.position, idx);
    const offTrack = Math.abs(lat) > ROAD_HALF_WIDTH + 1.4;

    if (!paused) {
      acc += dt;
      while (acc >= PHYS_STEP) {
        const controls = autoOn && phase === 'racing' ? autopilot.update(car, idx) : input.controls;
        car.drive(controls, PHYS_STEP, offTrack);
        world.step();
        car.snapshot();
        acc -= PHYS_STEP;
        if (phase === 'racing') lapTime += PHYS_STEP * 1000;
      }
    }
    car.render(paused ? 1 : acc / PHYS_STEP, paused ? 0 : dt);
    const t = car.telemetry;

    // Big sudden speed loss = we hit something.
    const sp = Math.abs(t.speed);
    if (prevSpeed - sp > 4) chase.bump(Math.min(1, (prevSpeed - sp) / 15));
    prevSpeed = sp;

    // Progress round the lap.
    prevIdx = idx;
    idx = track.nearest(car.position, idx);
    // Lost track of the car (respawn, teleport)? Fall back to a full search.
    if (track.samples[idx].p.distanceTo(car.position) > 30) {
      idx = track.nearest(car.position);
      prevIdx = idx;
    }
    const f = idx / n;

    if (phase === 'racing' && !paused) {
      if (f > 0.45 && f < 0.55) lapArmed = true;
      const crossed = prevIdx > n * 0.9 && idx < n * 0.1;
      if (crossed) {
        if (lapArmed) {
          const lap = lapTime;
          if (!best || lap < best) {
            best = lap;
            localStorage.setItem('rs-best-lap-ardennes', String(Math.round(best)));
            $('#t-best').textContent = fmt(best);
          }
        }
        firstLapStarted = true;
        lapTime = 0;
        lapArmed = false;
        shownContact = false;
        sectorDone.fill(false);
      }
      // The grid slot sits at the end of sector 3; sectors only count once we cross the line.
      const s = !firstLapStarted ? -1 : f < SECTOR_MARKS[1] ? 0 : f < SECTOR_MARKS[2] ? 1 : 2;
      if (s !== sector) {
        if (sector >= 0 && s === (sector + 1) % 3) sectorDone[sector] = true;
        sector = s;
        if (s >= 0) showCard(SECTORS[s]);
      }
      if (!shownContact && lapArmed && f > CANOPY_AT && f < 0.99) {
        shownContact = true;
        showCard(CONTACT);
      }
      sectorEls.forEach((el, i) => {
        el.classList.toggle('active', i === sector);
        el.classList.toggle('done', sectorDone[i] && i !== sector);
      });

      // Auto-recover from a flip, a tumble, or falling out of the world.
      if (car.isUpsideDown() || car.isTumbling() || car.position.y < track.samples[idx].p.y - 6) flippedFor += dt;
      else flippedFor = 0;
      if (flippedFor > 1.2) respawn();
    }

    // Camera: swoop from the orbit into the chase position as the lights come on.
    const targetOrbit = phase === 'intro' ? 1 : 0;
    chase.orbitMix += (targetOrbit - chase.orbitMix) * Math.min(1, dt * (phase === 'intro' ? 2 : 1.1));
    chase.update(reducedMotion ? Math.min(dt, 0.016) : dt, car.position, car.forward(fwd), t.speed, offTrack && !reducedMotion);
    scenery.update(paused ? 0 : dt);

    // Keep the shadow frustum on the car.
    moon.position.copy(car.position).add(shadowOffset);
    moon.target.position.copy(car.position);

    // HUD.
    if (phase === 'racing') lapEl.textContent = fmt(lapTime);
    speedEl.textContent = String(t.kmh);
    gearEl.textContent = t.gear < 0 ? 'R' : sp < 0.3 && t.throttle === 0 ? 'N' : String(t.gear);
    rpmEl.style.width = `${Math.min(100, Math.max(0, (t.rpm - 2000) / 7500) * 100)}%`;
    mmCar.setAttribute('cx', car.position.z.toFixed(1));
    mmCar.setAttribute('cy', (-car.position.x).toFixed(1));

    sound.update(t, phase === 'racing' && !paused);
    pipeline.render();
  });
}

boot().catch((err) => {
  console.error(err);
  setLoad(0, 'This browser can’t run the 3D circuit — here’s everything as a page.');
  $<HTMLButtonElement>('#btn-start').hidden = true;
  openPitWall();
});
