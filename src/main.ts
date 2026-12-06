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
import { ALL_SECTIONS, CONTACT, INTRO, PIT_INFO, SECTORS, type Section } from './content';
import { GARAGES, PIT, garageAt, garageCentre, inPitLane, inPitZone, onPitSurface, pitPath, sRel } from './pit';
import { initAnalytics, track as trackEvent } from './analytics';
import { initErrors, reportError } from './errors';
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
  if (sec.tag === 'PIT') return 'PIT LANE';
  return `SECTOR ${sec.tag.slice(1)}`;
}

function openSection(sec: Section, tag = sectionTag(sec)) {
  trackEvent('open-section', { section: sec.id });
  $('#panel-tag').textContent = tag;
  $('#panel-title').textContent = sec.title;
  $('#panel-body').innerHTML = sec.body;
  showPanel();
}

// A résumé PDF is optional: drop one at public/resume.pdf and a download link appears.
let resumePdf: string | null = null;
fetch('/resume.pdf', { method: 'HEAD' })
  .then((r) => {
    if (r.ok && (r.headers.get('content-type') ?? '').includes('pdf')) resumePdf = '/resume.pdf';
  })
  .catch(() => {});

function openPitWall(from = 'hud') {
  trackEvent('open-resume', { from });
  $('#panel-tag').textContent = 'PIT WALL · RÉSUMÉ';
  $('#panel-title').textContent = 'Everything, no driving required';
  const pdf = resumePdf ? `<p class="pdf"><a href="${resumePdf}" download>Download résumé (PDF) ↓</a></p>` : '';
  $('#panel-body').innerHTML = pdf + ALL_SECTIONS.map(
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
$('#btn-skip').addEventListener('click', () => openPitWall('intro'));
$('#btn-pitwall').addEventListener('click', () => openPitWall('hud'));
$('#btn-contact').addEventListener('click', () => openSection(CONTACT));
// HUD buttons clicked with a mouse shouldn't keep focus (or get a focus ring back when a panel closes).
document.addEventListener('pointerup', (e) => {
  const b = (e.target as Element | null)?.closest?.('#hud button, #card button');
  if (b instanceof HTMLElement) b.blur();
});
initErrors();
initAnalytics();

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
  /** Guided tour: autopilot drives one lap with the board glances, then shows contact info. */
  let touring = false;
  /** Simulation speed: drops for the autopilot's slow-motion pass of each board. */
  let timeScale = 1;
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

  // Trackside boards: which ones have been passed this lap (for analytics).
  const boards = scenery.boards;
  const boardIdx = boards.map((b) => Math.round(b.f * n) % n);
  const boardSeen = new Set<number>();
  /** Metres from the car to board i along the track (negative once passed). */
  const aheadOf = (i: number) => {
    let d = boardIdx[i] - idx;
    if (d < -n / 2) d += n;
    if (d > n / 2) d -= n;
    return d * (track.length / n);
  };

  input.on('open', () => {
    if (panel.open) return closePanel();
    if (phase === 'racing' && cardSection) openSection(cardSection);
  });
  input.on('close', closePanel);
  input.on('mute', () => toggleMute());
  input.on('reset', () => phase === 'racing' && !paused && respawn());

  const showMute = () => {
    const b = $('#btn-mute');
    b.textContent = sound.muted ? '🔇' : '🔊';
    b.title = sound.muted ? 'Sound on (M)' : 'Sound off (M)';
    b.setAttribute('aria-label', sound.muted ? 'Turn sound on' : 'Turn sound off');
  };
  const toggleMute = () => {
    sound.setMuted(!sound.muted);
    try { localStorage.setItem('rs-sound', sound.muted ? 'off' : 'on'); } catch { /* storage blocked */ }
    showMute();
  };
  try { if (localStorage.getItem('rs-sound') === 'on') sound.muted = false; } catch { /* storage blocked */ }
  showMute();
  $('#btn-mute').addEventListener('click', toggleMute);

  const setAuto = (on: boolean) => {
    if (on && !autoOn) trackEvent('autopilot');
    autoOn = on;
    const b = $('#btn-auto');
    b.textContent = on ? '■ Take the wheel' : '▶ Autopilot';
    b.classList.toggle('on', on);
    $('#touch').classList.toggle('auto', on);
  };
  $('#btn-auto').addEventListener('click', () => phase === 'racing' && setAuto(!autoOn));
  input.on('auto', () => phase === 'racing' && setAuto(!autoOn));

  const respawn = () => {
    const sm = track.samples[idx];
    // In the pit lane, put the car back in the lane rather than out on the track.
    const sr = srOf(idx);
    const lat = inPitZone(sr) && track.lateral(car.position, idx) > 9 ? pitPath(sr) : 0;
    car.place(sm.p.clone().addScaledVector(sm.r, lat > 3 ? lat : 0), sm.t);
    flippedFor = 0;
  };

  // ---------------------------------------------------------------- pit lane
  const pitB = scenery.pit;
  const srOf = (i: number) => sRel(track.samples[i].s, track.length);
  const contactBox = GARAGES.findIndex((g) => g.kind === 'contact');
  /** The tour ends by pulling into the pit lane and stopping at the contact garage. */
  let pitTour = false;
  let wasInLane = false;
  let shownPitAhead = false;
  let boxLatch = -1;
  let stopFor = 0;
  const openGarage = (i: number) => {
    const g = GARAGES[i];
    trackEvent('garage', { garage: g.kind, auto: autoOn });
    const tag = `PIT BOX ${i + 1} · ${g.name}`;
    if (touring && g.kind === 'contact') {
      touring = false;
      pitTour = false;
      setAuto(false);
      trackEvent('tour-complete');
      return openSection(CONTACT, 'TOUR COMPLETE');
    }
    if (g.kind === 'resume') return openPitWall('garage');
    const sec = g.kind === 'intro' ? INTRO : g.kind === 'contact' ? CONTACT
      : SECTORS[g.kind === 'experience' ? 0 : g.kind === 'projects' ? 1 : 2];
    openSection(sec, tag);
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
  // The pit lane, as a thin green line beside the main straight.
  const pitPts = track.samples
    .map((s) => ({ s, sr: sRel(s.s, track.length) }))
    .filter(({ sr }) => sr > PIT.entryA - 15 && sr < PIT.exitB + 15)
    .sort((a, b) => a.sr - b.sr)
    .map(({ s, sr }) => {
      const p = s.p.clone().addScaledVector(s.r, pitPath(sr));
      return `${p.z.toFixed(1)},${(-p.x).toFixed(1)}`;
    }).join(' ');
  const pitLine = `<polyline points="${pitPts}" fill="none" stroke="#9dff3c" stroke-width="7" stroke-linecap="round" opacity="0.85"/>`;
  mm.innerHTML = `<polygon points="${pts}" fill="none" stroke="rgba(255,255,255,0.75)" stroke-width="14" stroke-linejoin="round"/>${pitLine}${startLine}${sectorDots}<circle id="mm-car" r="22" fill="#00e5ff" stroke="#07060f" stroke-width="6"/>`;
  const mmCar = mm.querySelector('#mm-car')!;

  // ---------------------------------------------------------------- start sequence
  const lightsEl = $('#lights');
  const lightEls = [...lightsEl.querySelectorAll('i')];
  const setLights = (k: number) => {
    scenery.setStartLights(k);
    lightEls.forEach((el, i) => el.classList.toggle('on', i < k));
  };

  const startRace = (tour = false) => {
    if (phase !== 'intro') return;
    touring = tour;
    trackEvent(tour ? 'start-tour' : 'start-drive');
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
    if (touring) setAuto(true);
    const go = $('#go');
    go.textContent = 'LIGHTS OUT';
    go.classList.remove('show');
    void go.offsetWidth;
    go.classList.add('show');
    setTimeout(() => lightsEl.classList.remove('show'), 1200);
  };

  const startBtn = $<HTMLButtonElement>('#btn-start');
  startBtn.addEventListener('click', () => startRace(false));
  const tourBtn = $<HTMLButtonElement>('#btn-tour');
  tourBtn.addEventListener('click', () => startRace(true));
  setLoad(1, `Ready · ${backend}`);
  startBtn.disabled = false;
  tourBtn.disabled = false;
  startBtn.focus();

  // Dev hook for automated checks.
  if (import.meta.env.DEV) {
    (window as unknown as Record<string, unknown>).__game = {
      car, track, input, world, lightsOut, setAuto, autopilot, boards, startRace, pitB, openGarage,
      get pitTour() { return pitTour; },
      set pitTour(v: boolean) { pitTour = v; },
      get timeScale() { return timeScale; },
      get touring() { return touring; },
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
  const limited = { throttle: 0, brake: 0, steer: 0 };
  const limiterEl = $('#limiter');

  renderer.setAnimationLoop(() => {
    const now = performance.now();
    const dt = Math.min((now - last) / 1000, 0.1);
    last = now;

    input.update(dt);
    const lat = track.lateral(car.position, idx);
    const sr = srOf(idx);
    const offTrack = Math.abs(lat) > ROAD_HALF_WIDTH + 1.4 && !onPitSurface(sr, lat);
    const inLane = phase === 'racing' && inPitLane(sr, lat);
    const carInPit = inPitZone(sr) && lat > 9;

    // Autopilot through the pit: follow the lane when already in it, or when the
    // tour is heading for the contact garage, and respect the limiter.
    const followPit = autoOn && (carInPit || pitTour);
    autopilot.laneOffset = followPit ? (i) => pitPath(srOf(i)) : null;
    autopilot.speedCap = followPit
      ? (i) => {
          const s = srOf(i);
          if (pitTour && s > garageCentre(contactBox) - 0.6 && s < PIT.exitB) return 0;
          return s > PIT.entryB - 4 && s < PIT.exitA + 2 ? (pitTour ? 13 : PIT.limit - 1) : Infinity;
        }
      : null;

    if (!paused) {
      acc += dt * timeScale;
      while (acc >= PHYS_STEP) {
        let controls = autoOn && phase === 'racing' ? autopilot.update(car, idx) : input.controls;
        // Pit limiter: no throttle above 60 km/h, and a firm brake if well over.
        const v = car.telemetry.speed;
        if (inLane && v > PIT.limit - 0.4) {
          limited.steer = controls.steer;
          limited.throttle = 0;
          limited.brake = v > PIT.limit + 0.5 ? Math.min(1, Math.max(controls.brake, (v - PIT.limit) / 4)) : controls.brake;
          controls = limited;
        }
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
          trackEvent('lap', { auto: autoOn });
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
        shownPitAhead = false;
        sectorDone.fill(false);
        boardSeen.clear();
      }
      // The grid slot sits at the end of sector 3; sectors only count once we cross the line.
      const s = !firstLapStarted ? -1 : f < SECTOR_MARKS[1] ? 0 : f < SECTOR_MARKS[2] ? 1 : 2;
      if (s !== sector) {
        if (sector >= 0 && s === (sector + 1) % 3) sectorDone[sector] = true;
        sector = s;
        // In the pit lane the pit card stays up; the sector card would cover the garages.
        if (s >= 0 && !carInPit) showCard(SECTORS[s]);
      }
      if (!shownContact && lapArmed && f > CANOPY_AT && f < 0.99) {
        shownContact = true;
        showCard(CONTACT);
      }
      // Coming up to the pit entry: point it out (the tour heads in by itself).
      if (!shownPitAhead && lapArmed && sr > PIT.entryA - 140 && sr < PIT.entryA) {
        shownPitAhead = true;
        showCard(PIT_INFO);
      }
      if (touring && lapArmed && f > 0.75) pitTour = true;

      // Garages: doors roll up as a car comes down the lane; stopping in a box opens it.
      const gHere = inLane && lat > PIT.workLine - 1.2 ? garageAt(sr) : -1;
      if (gHere < 0 || sp > 3) boxLatch = -1;
      stopFor = gHere >= 0 && sp < 1.0 ? stopFor + dt : 0;
      if (gHere >= 0 && stopFor > 0.45 && boxLatch !== gHere) {
        boxLatch = gHere;
        openGarage(gHere);
      }
      for (let i = 0; i < GARAGES.length; i++) {
        const ahead = garageCentre(i) - sr;
        const near = carInPit && ahead > -10 && ahead < 45;
        pitB.setDoor(i, near || boxLatch === i ? 1 : 0.72, gHere === i);
      }
      if (inLane && !wasInLane && !pitTour) showCard(PIT_INFO);
      wasInLane = inLane;
      sectorEls.forEach((el, i) => {
        el.classList.toggle('active', i === sector);
        el.classList.toggle('done', sectorDone[i] && i !== sector);
      });

      // Boards: on autopilot, slow time and glance at each one so it can be read.
      let glance = 0;
      for (let i = 0; i < boards.length; i++) {
        const a = aheadOf(i);
        if (a < -30 || a > 140) continue;
        if (!boardSeen.has(i) && a < 0) {
          boardSeen.add(i);
          trackEvent('board', { board: boards[i].board.title, auto: autoOn });
        }
        // 1 from 75 m out to 12 m out, easing in before and out after.
        const w = a > 110 ? 0 : a > 75 ? (110 - a) / 35 : a > 12 ? 1 : Math.max(0, a / 12);
        if (w > glance) {
          glance = w;
          chase.focus.copy(boards[i].panel);
        }
      }
      // No board glance or slow-mo in the pit lane: the car is already slow and the garages are the show.
      if (!autoOn || carInPit) glance = 0;
      // In the pit lane on autopilot, look into each garage as it goes by (no slow-mo: it's already slow).
      let garageGlance = 0;
      if (autoOn && carInPit) {
        for (let i = 0; i < GARAGES.length; i++) {
          const a = garageCentre(i) - sr;
          const w = a > 34 || a < -2 ? 0 : a > 22 ? (34 - a) / 12 : a > 6 ? 1 : Math.max(0, (a + 2) / 8);
          if (w * 0.55 > garageGlance) {
            garageGlance = w * 0.55;
            chase.focus.copy(pitB.garages[i].sign);
          }
        }
      }
      const ease = 1 - Math.exp(-dt * 3);
      timeScale += (1 - 0.6 * glance - timeScale) * ease;
      chase.focusMix += ((reducedMotion ? 0 : Math.max(glance, garageGlance)) - chase.focusMix) * ease;

      // Auto-recover from a flip, a tumble, or falling out of the world.
      if (car.isUpsideDown() || car.isTumbling() || car.position.y < track.samples[idx].p.y - 6) flippedFor += dt;
      else flippedFor = 0;
      if (flippedFor > 1.2) respawn();
    }

    // Camera: swoop from the orbit into the chase position as the lights come on.
    const targetOrbit = phase === 'intro' ? 1 : 0;
    chase.orbitMix += (targetOrbit - chase.orbitMix) * Math.min(1, dt * (phase === 'intro' ? 2 : 1.1));
    chase.update(reducedMotion ? Math.min(dt, 0.016) : dt, car.position, car.forward(fwd), t.speed, offTrack && !reducedMotion);
    scenery.update(paused ? 0 : dt, car.position);

    // Keep the shadow frustum on the car.
    moon.position.copy(car.position).add(shadowOffset);
    moon.target.position.copy(car.position);

    // HUD.
    if (phase === 'racing') lapEl.textContent = fmt(lapTime);
    speedEl.textContent = String(t.kmh);
    limiterEl.hidden = !inLane;
    gearEl.textContent = t.gear < 0 ? 'R' : sp < 0.3 && t.throttle === 0 ? 'N' : String(t.gear);
    rpmEl.style.width = `${Math.min(100, Math.max(0, (t.rpm - 2000) / 7500) * 100)}%`;
    mmCar.setAttribute('cx', car.position.z.toFixed(1));
    mmCar.setAttribute('cy', (-car.position.x).toFixed(1));

    sound.update(t, phase === 'racing' && !paused, timeScale);
    pipeline.render();
  });
}

boot().catch((err) => {
  console.error(err);
  reportError(err, { stage: 'boot', ua: navigator.userAgent });
  trackEvent('fallback', { reason: 'boot-failed' });
  setLoad(0, 'This browser can’t run the 3D circuit — here’s everything as a page.');
  $<HTMLButtonElement>('#btn-start').hidden = true;
  openPitWall();
});
