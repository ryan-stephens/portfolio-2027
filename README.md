# portfolio-2027 — Night Circuit

Ryan Stephens' portfolio as a drivable night race through the Ardennes. You
start on the grid, the five start lights go out, and you drive a neon-lit
forest circuit with ~30 m of elevation change — a hairpin, a plunge into a
left-right compression and a steep climb to a blind crest, a long uphill
straight, a flat-out return leg. Each sector of the lap is a chapter:
**Experience → Projects → Skills**, with the contact card waiting under the
LED canopy near the end of the lap.

**The pit lane** runs beside the main straight, behind a pit wall, with six
garages: Driver, Experience, Projects, Skills, Résumé, Contact. Keep right
after the last chicane (a "PIT LANE" sign points the way, and it's the green
line on the minimap). A 60 km/h limiter cuts in, the doors roll up as you
arrive, and stopping in a garage's glowing box opens that section.

Anyone who doesn't want to drive has three ways in:

- **Watch the tour** (start screen): autopilot drives one lap (~1½ min with the
  countdown), turns into the pit lane, glances into each garage and stops at
  the Contact garage, which opens the contact card.
- **Autopilot** (any time): on autopilot, time slows (and the sound drops in
  pitch and volume) while the camera glances at each trackside board. Boards
  are auto-placed on the straightest nearby approach, clear of floodlight
  poles. There's no glance or slow-mo while you're driving.
- **Résumé** and **Contact** buttons, always in the HUD. Résumé opens the pit
  wall (everything as a plain page). Drop a `public/resume.pdf` and a download
  link appears there.

## Run it

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # type-check + production build into dist/
npm run preview    # serve dist/ on http://localhost:4173
```

Append `?webgl` to the URL to force the WebGL 2 fallback renderer.

## Controls

| | Desktop | Gamepad | Phone |
|---|---|---|---|
| Drive | `W A S D` / arrows | sticks + triggers | on-screen pedals and steering pads |
| Open info card | `P` / `Enter` | A / ✕ | tap **read more** |
| Reset car | `R` | Y / △ | — (auto-recovers when flipped) |
| Autopilot | `O` | — | **Autopilot** button |
| Mute | `M` | — | 🔊 button |

## Stack

- **three.js r187** with `WebGPURenderer` + TSL shaders. Uses WebGPU when the
  browser has it and falls back to WebGL 2 automatically.
- **Rapier 0.21** (`@dimforge/rapier3d`, WASM) with its ray-cast vehicle controller.
- **Vite 8 + TypeScript**, `vite-plugin-wasm` for the physics module.
- No other runtime dependencies. The world is generated in code: the track,
  kerbs, floodlight pools, terrain, forest, LED signs and canopy. The car is a
  ~190 KB glTF built by a Blender script (see below).
- Sound is procedural Web Audio, no audio files. The engine (`src/engine.worklet.ts`)
  is additive synthesis on engine orders (multiples of rpm/120) for a cross-plane
  V8 (7,600–9,200 rpm band): firing order 4 plus strong orders 1 and 2 for the
  burble, weaker in-between orders, slight inharmonicity, turbulence as
  amplitude modulation (never added noise), and a rolled-off top end. Based on Doerfler & Wyse, arXiv 2603.07584.

## Layout

```
src/
  layout.ts     circuit centreline [x, z, height], widths, sector positions
  track.ts      road/kerb/runoff surface shader, barrier walls, physics colliders, lap progress
  terrain.ts    forested valley that hugs the track, distant ridges, village lights, wind turbines
  scenery.ts    sky, floodlights, grandstand + crowd, gantries + start lights, boards, LED canopy
  pit.ts        pit lane geometry (shared by track, terrain, autopilot), garage building, doors
  car.ts        vehicle physics, gearbox/telemetry, loads the Blender-built car model
  camera.ts     spring-damped chase camera + intro orbit
  input.ts      keyboard, gamepad, touch (and optional tilt)
  autopilot.ts  line-follower used for "Autopilot" and handling checks
  audio.ts      procedural engine, tyre and wind sound
  content.ts    every word the site says about Ryan
  main.ts       boot, render pipeline (bloom + vignette), game loop, HUD, panels
```

To change what the site says, edit `src/content.ts` (panel text) and the
`boards()` list in `src/scenery.ts` (trackside LED boards).

## Deploy

`Dockerfile` builds with Node and serves `dist/` with nginx (Coolify-ready).
Vite emits content-hashed filenames, so `/assets/` is cached forever.

Analytics (optional, self-hosted Umami, cookieless, honours Do Not Track): set
the `VITE_UMAMI_SRC` (script URL) and `VITE_UMAMI_WEBSITE_ID` build variables.
With them unset nothing loads. Events: `start-drive`, `start-tour`,
`tour-complete`, `autopilot`, `board` (each board passed), `lap`, `garage`
(stopped in a pit box), `open-section`, `open-resume`, `outbound`
(email/GitHub/LinkedIn/project links), `fallback` (3D couldn't start).

Error reporting (optional, GlitchTip/Sentry): set `VITE_SENTRY_DSN`. Unset, the
SDK isn't even bundled.

## Design guardrails

- Original circuit and car. The track is *inspired by* Spa-Francorchamps'
  famous sequence but is not a replica of it. Don't add F1/FIA marks, real team
  liveries or sponsor logos.
- The content is honest: no invented employers, dates, metrics or testimonials.

## Roadmap

1. Car detail pass: livery decals, bargeboards, brake glow, number.
2. **Lap leaderboard + ghost car** (small API + Postgres on Coolify).
3. Tyre smoke, skid marks, sparks on wall contact.
4. Performance pass on mid-range phones; quality tiers via GPU detection.
5. Real-device QA: iPhone Safari, Android Chrome, low-end laptops.

### Blender asset pipeline

The car is generated by `tools/blender/build_car.py` — no hand modelling.

```bash
npm run build:car            # Blender (headless) → glTF → meshopt → public/models/car.glb
npm run build:car -- preview # also renders preview PNGs into tools/blender/.out/
```

Set `BLENDER=/path/to/blender` if it isn't at the default Windows install path.
Materials are named in Blender (`Paint`, `Accent`, `NeonCyan`, …) and swapped
for the site's own shaders in `car.ts`, so neon stays HDR and the rain light blinks.
