/** Normalised driver inputs, merged from keyboard, gamepad and touch. */
export interface Controls {
  throttle: number; // 0..1
  brake: number; // 0..1 (also reverse when stopped)
  steer: number; // -1 (left) .. 1 (right)
}

type Action = 'reset' | 'open' | 'mute' | 'close' | 'auto';

export class Input {
  readonly controls: Controls = { throttle: 0, brake: 0, steer: 0 };
  enabled = false;
  private keys = new Set<string>();
  private kbSteer = 0;
  private touch = { left: false, right: false, gas: false, brake: false };
  private tilt: number | null = null;
  private listeners: Partial<Record<Action, () => void>> = {};
  private padButtonsPrev: boolean[] = [];

  constructor() {
    addEventListener('keydown', (e) => {
      if ((e.target as HTMLElement)?.closest?.('input, textarea')) return;
      const k = e.key.toLowerCase();
      if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) e.preventDefault();
      if (!e.repeat) {
        if (k === 'r') this.emit('reset');
        if (k === 'enter' || k === 'p') this.emit('open');
        if (k === 'm') this.emit('mute');
        if (k === 'escape') this.emit('close');
        if (k === 'o') this.emit('auto');
      }
      this.keys.add(k);
    });
    addEventListener('keyup', (e) => this.keys.delete(e.key.toLowerCase()));
    addEventListener('blur', () => this.keys.clear());
  }

  on(action: Action, fn: () => void): void {
    this.listeners[action] = fn;
  }

  private emit(a: Action) {
    this.listeners[a]?.();
  }

  /** Wire up the on-screen pedals and steering pads. */
  bindTouch(root: HTMLElement): void {
    const bind = (sel: string, key: keyof typeof this.touch) => {
      const el = root.querySelector<HTMLElement>(sel);
      if (!el) return;
      const on = (e: PointerEvent) => {
        e.preventDefault();
        this.touch[key] = true;
        el.classList.add('down');
        try {
          el.setPointerCapture(e.pointerId); // keep the pedal held if the thumb drifts
        } catch {
          /* capture is best-effort */
        }
      };
      const off = () => {
        this.touch[key] = false;
        el.classList.remove('down');
      };
      el.addEventListener('pointerdown', on);
      el.addEventListener('pointerup', off);
      el.addEventListener('pointercancel', off);
      el.addEventListener('lostpointercapture', off);
    };
    bind('[data-touch=left]', 'left');
    bind('[data-touch=right]', 'right');
    bind('[data-touch=gas]', 'gas');
    bind('[data-touch=brake]', 'brake');
  }

  /** Optional tilt steering (phones). Must be called from a user gesture on iOS. */
  async enableTilt(): Promise<boolean> {
    const DOE = window.DeviceOrientationEvent as unknown as { requestPermission?: () => Promise<string> };
    try {
      if (DOE?.requestPermission && (await DOE.requestPermission()) !== 'granted') return false;
    } catch {
      return false;
    }
    addEventListener('deviceorientation', (e) => {
      const landscape = Math.abs((screen.orientation?.angle ?? 0)) === 90;
      const raw = landscape ? (e.beta ?? 0) * Math.sign(screen.orientation.angle) : (e.gamma ?? 0);
      this.tilt = Math.max(-1, Math.min(1, raw / 28));
    });
    return true;
  }

  update(dt: number): void {
    const c = this.controls;
    if (!this.enabled) {
      c.throttle = 0;
      c.brake = 0;
      c.steer = 0;
      return;
    }
    const k = this.keys;
    const up = k.has('w') || k.has('arrowup') || this.touch.gas;
    const down = k.has('s') || k.has('arrowdown') || k.has(' ') || this.touch.brake;
    const left = k.has('a') || k.has('arrowleft') || this.touch.left;
    const right = k.has('d') || k.has('arrowright') || this.touch.right;

    // Keyboard steering ramps rather than snapping: digital keys, analogue feel.
    const target = (right ? 1 : 0) - (left ? 1 : 0);
    const rate = target === 0 ? 7 : Math.sign(target) !== Math.sign(this.kbSteer) ? 9 : 4.2;
    this.kbSteer += (target - this.kbSteer) * Math.min(1, rate * dt);
    if (Math.abs(this.kbSteer) < 0.002) this.kbSteer = 0;

    c.throttle = up ? 1 : 0;
    c.brake = down ? 1 : 0;
    c.steer = this.kbSteer;
    if (this.tilt !== null && !left && !right) c.steer = this.tilt;

    // Gamepad overrides when it is being used.
    const pad = navigator.getGamepads?.().find((p) => p && p.connected);
    if (pad) {
      const ax = pad.axes[0] ?? 0;
      const rt = pad.buttons[7]?.value ?? 0;
      const lt = pad.buttons[6]?.value ?? 0;
      if (Math.abs(ax) > 0.08) c.steer = Math.sign(ax) * ((Math.abs(ax) - 0.08) / 0.92) ** 1.4;
      if (rt > 0.02) c.throttle = rt;
      if (lt > 0.02) c.brake = lt;
      const pressed = pad.buttons.map((b) => b.pressed);
      const edge = (i: number) => pressed[i] && !this.padButtonsPrev[i];
      if (edge(3)) this.emit('reset'); // Y / triangle
      if (edge(0)) this.emit('open'); // A / cross
      if (edge(1)) this.emit('close'); // B / circle
      this.padButtonsPrev = pressed;
    }
  }
}
