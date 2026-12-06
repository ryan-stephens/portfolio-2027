import type { Telemetry } from './car';
import engineWorkletUrl from './engine.worklet.ts?worker&url';

/**
 * Fully procedural sound — no audio files to download or license.
 *
 * Engine: additive synthesis of a cross-plane V8's engine orders in an
 * AudioWorklet (see engine.worklet.ts), with a brief dip on upshifts.
 * Plus: tyre scrub (band-passed noise) and wind (low-passed noise).
 */
export class Sound {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  /** Slow-motion duck, separate from mute/pause so they don't fight. */
  private slowGain!: GainNode;
  private engine: AudioWorkletNode | null = null;
  private engineGain!: GainNode;
  private tyreGain!: GainNode;
  private windGain!: GainNode;
  private windFilter!: BiquadFilterNode;
  private lastGear = 1;
  muted = true; // off by default; the visitor opts in (remembered in localStorage)

  /** Must run inside a user gesture (browsers only start audio on one). */
  start(): void {
    if (this.ctx) return;
    const ctx = new AudioContext({ latencyHint: 'interactive' });
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.7;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.ratio.value = 3;
    this.slowGain = ctx.createGain();
    this.master.connect(this.slowGain).connect(comp).connect(ctx.destination);

    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0.9;
    this.engineGain.connect(this.master);
    ctx.audioWorklet
      .addModule(engineWorkletUrl)
      .then(() => {
        this.engine = new AudioWorkletNode(ctx, 'engine', { numberOfInputs: 0, outputChannelCount: [2] });
        this.engine.connect(this.engineGain);
      })
      .catch((err) => console.warn('Engine sound unavailable:', err));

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
    if (this.ctx) this.master.gain.setTargetAtTime(m ? 0 : 0.7, this.ctx.currentTime, 0.05);
  }

  /** Duck everything while a panel is open. */
  setPaused(p: boolean): void {
    if (!this.ctx || this.muted) return;
    this.master.gain.setTargetAtTime(p ? 0.08 : 0.7, this.ctx.currentTime, 0.15);
  }

  /** `timeScale` < 1 is slow motion: pitch and volume drop with it, like a film slow-mo. */
  update(t: Telemetry, running: boolean, timeScale = 1): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const now = ctx.currentTime;
    // Full slow-mo (0.4×) sits about 9 dB down.
    this.slowGain.gain.setTargetAtTime(Math.min(1, 0.35 + 0.65 * Math.max(0, (timeScale - 0.4) / 0.6)), now, 0.1);

    if (this.engine) {
      const rpm = this.engine.parameters.get('rpm')!;
      const thr = this.engine.parameters.get('throttle')!;
      rpm.setTargetAtTime(t.rpm * Math.sqrt(timeScale), now, 0.03);
      thr.setTargetAtTime(running ? t.throttle : 0, now, 0.04);
      if (t.gear > this.lastGear && t.gear > 1) this.engine.port.postMessage('shift');
    }
    this.lastGear = t.gear;

    const speed = Math.abs(t.speed);
    const scrub = Math.min(1, Math.max(0, (t.slip - 25) / 140)) * Math.min(1, speed / 8);
    this.tyreGain.gain.setTargetAtTime(scrub * 0.3, now, 0.05);
    this.windGain.gain.setTargetAtTime(Math.min(1, speed / 85) * 0.3, now, 0.2);
    this.windFilter.frequency.setTargetAtTime(250 + speed * 14, now, 0.2);
  }
}
