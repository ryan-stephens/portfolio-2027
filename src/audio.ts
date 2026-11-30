import type { Telemetry } from './car';

/**
 * Fully procedural sound — no audio files to download.
 *
 * Engine: a turbo-hybrid V6 fires three times per revolution, so the
 * fundamental is rpm/20 Hz. A few detuned oscillators through a waveshaper and
 * a throttle-opened low-pass give a convincing high-revving whine.
 * Plus: tyre scrub (band-passed noise) and wind (low-passed noise).
 *
 * This is the placeholder; recorded engine loops can replace it later.
 */
export class Sound {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private oscs: OscillatorNode[] = [];
  private engineGain!: GainNode;
  private engineFilter!: BiquadFilterNode;
  private tyreGain!: GainNode;
  private windGain!: GainNode;
  private windFilter!: BiquadFilterNode;
  private lastGear = 1;
  muted = false;

  /** Must run inside a user gesture. */
  start(): void {
    if (this.ctx) return;
    const ctx = new AudioContext();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.55;
    const comp = ctx.createDynamicsCompressor();
    this.master.connect(comp).connect(ctx.destination);

    // Engine.
    this.engineFilter = ctx.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.Q.value = 2.5;
    const shaper = ctx.createWaveShaper();
    shaper.curve = distortionCurve(18);
    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0;
    const mix = ctx.createGain();
    mix.gain.value = 0.22;
    const parts: Array<[OscillatorType, number, number]> = [
      ['sawtooth', 1, 0.5],
      ['sawtooth', 1.005, 0.35],
      ['square', 0.5, 0.25],
      ['triangle', 2, 0.18],
    ];
    for (const [type, ratio, gain] of parts) {
      const o = ctx.createOscillator();
      o.type = type;
      (o as OscillatorNode & { ratio: number }).ratio = ratio;
      const g = ctx.createGain();
      g.gain.value = gain;
      o.connect(g).connect(mix);
      o.start();
      this.oscs.push(o);
    }
    mix.connect(shaper).connect(this.engineFilter).connect(this.engineGain).connect(this.master);

    // Noise source shared by tyres and wind.
    const noise = ctx.createBufferSource();
    const buf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    noise.buffer = buf;
    noise.loop = true;
    noise.start();

    const tyreF = ctx.createBiquadFilter();
    tyreF.type = 'bandpass';
    tyreF.frequency.value = 1400;
    tyreF.Q.value = 3;
    this.tyreGain = ctx.createGain();
    this.tyreGain.gain.value = 0;
    noise.connect(tyreF).connect(this.tyreGain).connect(this.master);

    this.windFilter = ctx.createBiquadFilter();
    this.windFilter.type = 'lowpass';
    this.windFilter.frequency.value = 400;
    this.windGain = ctx.createGain();
    this.windGain.gain.value = 0;
    noise.connect(this.windFilter).connect(this.windGain).connect(this.master);
  }

  setMuted(m: boolean): void {
    this.muted = m;
    if (this.ctx) this.master.gain.setTargetAtTime(m ? 0 : 0.55, this.ctx.currentTime, 0.05);
  }

  /** Duck everything while a panel is open. */
  setPaused(p: boolean): void {
    if (!this.ctx || this.muted) return;
    this.master.gain.setTargetAtTime(p ? 0.08 : 0.55, this.ctx.currentTime, 0.15);
  }

  update(t: Telemetry, running: boolean): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const now = ctx.currentTime;
    const f0 = t.rpm / 20;
    for (const o of this.oscs) {
      const ratio = (o as OscillatorNode & { ratio: number }).ratio;
      o.frequency.setTargetAtTime(f0 * ratio, now, 0.03);
    }
    const thr = running ? t.throttle : 0;
    this.engineFilter.frequency.setTargetAtTime(500 + thr * 3200 + (t.rpm / 12500) * 1500, now, 0.05);
    this.engineGain.gain.setTargetAtTime(0.25 + thr * 0.45, now, 0.06);

    // A short dip on each upshift sells the gearbox.
    if (t.gear > this.lastGear && t.gear > 1) {
      this.engineGain.gain.cancelScheduledValues(now);
      this.engineGain.gain.setValueAtTime(0.08, now);
      this.engineGain.gain.setTargetAtTime(0.25 + thr * 0.45, now + 0.06, 0.05);
    }
    this.lastGear = t.gear;

    const speed = Math.abs(t.speed);
    const scrub = Math.min(1, Math.max(0, (t.slip - 25) / 140)) * Math.min(1, speed / 8);
    this.tyreGain.gain.setTargetAtTime(scrub * 0.32, now, 0.05);
    this.windGain.gain.setTargetAtTime(Math.min(1, speed / 85) * 0.35, now, 0.2);
    this.windFilter.frequency.setTargetAtTime(250 + speed * 14, now, 0.2);
  }
}

function distortionCurve(k: number): Float32Array<ArrayBuffer> {
  const n = 1024;
  const curve = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = (i * 2) / n - 1;
    curve[i] = ((1 + k) * x) / (1 + k * Math.abs(x));
  }
  return curve;
}
