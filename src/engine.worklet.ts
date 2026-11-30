/**
 * Engine sound for a naturally aspirated cross-plane V8, synthesised in an
 * AudioWorklet.
 *
 * Built on published engine-sound analysis rather than by ear:
 *
 *  - An engine's sound is almost entirely harmonic: partials at multiples of
 *    half the crank rate (engine orders 0.5, 1, 1.5, …), i.e. multiples of
 *    rpm/120 Hz. Evenly spaced firings produce the firing order and its
 *    multiples; cylinder-to-cylinder differences fill in the orders between
 *    them, more weakly. For a V8 the firing order is 4 → rpm/15 Hz.
 *  - A cross-plane crank fires each bank unevenly, which puts strong energy
 *    on orders 1 and 2 — the low, lumpy V8 burble. Those orders carry the
 *    perceived pitch, an octave or two below the firing frequency.
 *  - Real partials are slightly inharmonic (mechanical coupling, combustion
 *    irregularity), so each gets a small fixed detune.
 *  - Turbulence is modelled as slow random *amplitude modulation* of the
 *    harmonic sum — not as added noise. (Added noise is what makes synthetic
 *    engines sound like wind or a jet.)
 *  - The half orders are emphasised on overrun (off throttle) for crackle.
 *  - The spectral envelope rolls off above ~1.6–2.3 kHz to keep it deep.
 *
 * Ref: Doerfler & Wyse, "Analysis-Driven Procedural Generation of an Engine
 * Sound Dataset" (arXiv 2603.07584).
 *
 * Parameters: rpm, throttle (k-rate). Messages: 'shift' (brief dip).
 */

declare const sampleRate: number;
declare function registerProcessor(name: string, ctor: unknown): void;
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
}

const TAU = Math.PI * 2;
const MAX_PARTIALS = 96;
const TOP_HZ = 5000;

/** Exhaust/body resonances: [centre Hz, gain, width in octaves]. */
const FORMANTS: Array<[number, number, number]> = [
  [110, 0.9, 1.0],
  [260, 1.0, 0.8], // orders 1–2 band: the chest-thump of a V8
  [600, 0.55, 0.8], // firing-order band
  [1300, 0.18, 0.7],
];

function envelope(f: number, load: number): number {
  let a = 0.03;
  for (const [fc, g, w] of FORMANTS) {
    const o = Math.log2(f / fc) / w;
    a += g * Math.exp(-o * o);
  }
  // Steep roll-off up top keeps it deep; load opens it slightly.
  const corner = 1600 + 700 * load;
  if (f > corner) a *= Math.pow(corner / f, 3);
  return a;
}

/** Relative weight of partial n (n × rpm/120 Hz, i.e. engine order n/2). */
function orderWeight(n: number, load: number): number {
  if (n % 8 === 0) return 1.0; // firing order 4 and multiples
  if (n % 4 === 0) return 0.8; // order 2: cross-plane bank imbalance
  if (n === 2) return 0.7; // order 1: the lumpy burble
  if (n % 2 === 0) return 0.35; // other integer orders
  return 0.12 + 0.25 * (1 - load); // half orders, up on overrun
}

class EngineProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      { name: 'rpm', defaultValue: 2400, minValue: 500, maxValue: 16000, automationRate: 'k-rate' },
      { name: 'throttle', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
    ];
  }

  // Each partial is a rotating phasor (cos, sin) — stepping it costs a few
  // multiplies per sample instead of a Math.sin call.
  private readonly cL = new Float64Array(MAX_PARTIALS);
  private readonly sL = new Float64Array(MAX_PARTIALS);
  private readonly cR = new Float64Array(MAX_PARTIALS);
  private readonly sR = new Float64Array(MAX_PARTIALS);
  private readonly rotC = new Float64Array(MAX_PARTIALS);
  private readonly rotS = new Float64Array(MAX_PARTIALS);
  private readonly detune = new Float32Array(MAX_PARTIALS);
  private readonly amp = new Float32Array(MAX_PARTIALS);
  private readonly target = new Float32Array(MAX_PARTIALS);
  private load = 0;
  private rpm = 2400;
  private dip = 0;
  private seed = 2463534242;
  // Turbulence: pink-ish noise (two cascaded one-poles on white), used only
  // to modulate amplitude.
  private t1 = 0;
  private t2 = 0;

  constructor() {
    super();
    for (let i = 0; i < MAX_PARTIALS; i++) {
      const a = TAU * this.rand();
      const b = TAU * this.rand();
      this.cL[i] = Math.cos(a);
      this.sL[i] = Math.sin(a);
      this.cR[i] = Math.cos(b);
      this.sR[i] = Math.sin(b);
      // Small fixed inharmonicity, larger on the weak in-between orders.
      const n = i + 1;
      this.detune[i] = (this.rand() * 2 - 1) * (n % 8 === 0 ? 0.0006 : 0.0025);
    }
    this.port.onmessage = (e: MessageEvent) => {
      if (e.data === 'shift') this.dip = 1;
    };
  }

  private rand(): number {
    let s = this.seed;
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    this.seed = s;
    return (s >>> 0) / 4294967296;
  }

  process(_in: Float32Array[][], outputs: Float32Array[][], params: Record<string, Float32Array>): boolean {
    const out = outputs[0];
    const L = out[0];
    const R = out[1] ?? out[0];
    const block = L.length;
    const dt = 1 / sampleRate;

    this.rpm += (params.rpm[0] - this.rpm) * 0.3;
    this.load += (params.throttle[0] - this.load) * 0.1;
    const f0 = this.rpm / 120;
    const count = Math.min(MAX_PARTIALS, Math.floor(TOP_HZ / f0));

    let norm = 0;
    for (let i = 0; i < MAX_PARTIALS; i++) {
      const n = i + 1;
      const a = i < count ? orderWeight(n, this.load) * envelope(n * f0, this.load) : 0;
      this.target[i] = a;
      norm += a * a;
      if (i < count) {
        const w = TAU * n * f0 * (1 + this.detune[i]) * dt;
        this.rotC[i] = Math.cos(w);
        this.rotS[i] = Math.sin(w);
        // Renormalise once per block so the phasors never drift in size.
        const kl = 1 / Math.hypot(this.cL[i], this.sL[i]);
        this.cL[i] *= kl;
        this.sL[i] *= kl;
        const kr = 1 / Math.hypot(this.cR[i], this.sR[i]);
        this.cR[i] *= kr;
        this.sR[i] *= kr;
      }
    }
    // Constant loudness across rpm, louder on throttle (~6 dB).
    const level = (0.5 + 0.5 * this.load) / Math.sqrt(norm + 1e-9);
    const alpha = 0.12 + 0.18 * this.load; // turbulence depth

    for (let s = 0; s < block; s++) {
      const w = this.rand() * 2 - 1;
      this.t1 += (w - this.t1) * 0.02; // ~150 Hz
      this.t2 += (this.t1 - this.t2) * 0.05;
      const turb = 1 - alpha + alpha * (1 + this.t2 * 6);

      if (this.dip > 0) this.dip = Math.max(0, this.dip - dt / 0.035);
      const shift = 1 - 0.5 * Math.sin(Math.PI * this.dip);

      let l = 0;
      let r = 0;
      for (let i = 0; i < count; i++) {
        this.amp[i] += (this.target[i] - this.amp[i]) * 0.003;
        const rc = this.rotC[i];
        const rs = this.rotS[i];
        const cl = this.cL[i];
        const sl = this.sL[i];
        this.cL[i] = cl * rc - sl * rs;
        this.sL[i] = cl * rs + sl * rc;
        const cr = this.cR[i];
        const sr = this.sR[i];
        this.cR[i] = cr * rc - sr * rs;
        this.sR[i] = cr * rs + sr * rc;
        const a = this.amp[i];
        l += a * this.sL[i];
        r += a * this.sR[i];
      }
      const g = level * turb * shift;
      L[s] = Math.tanh(l * g * 0.8) * 0.5;
      R[s] = Math.tanh(r * g * 0.8) * 0.5;
    }
    return true;
  }
}

registerProcessor('engine', EngineProcessor);
