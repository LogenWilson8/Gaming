import { JumpBuffer } from './jumpBuffer';
/**
 * Unified player input for SEND IT: keyboard, gamepad and touch all feed the
 * same small set of analog values the rider reads every physics step.
 *
 *   steer  -1 (left) .. +1 (right)
 *   tuck    0 .. 1   lean forward: less drag, push off on flats
 *   brake   0 .. 1   skid the board sideways to scrub speed
 */
export interface RideInput {
  steer: number;
  tuck: number;
  brake: number;
  /** Held to load an ollie; released to pop. */
  jump: boolean;
  /** Held in the air to grab. */
  grab: boolean;
}

export class Input implements RideInput {
  steer = 0;
  tuck = 0;
  brake = 0;
  jump = false;
  grab = false;
  /** Set by on-screen buttons (phone). */
  touchJump = false;
  /** Short jump taps that happen between physics steps still count (see JumpBuffer). */
  readonly jumpBuffer = new JumpBuffer();
  private padJumpWas = false;
  touchGrab = false;
  /** Stick sensitivity from settings: 0.5 (fine) .. 1.5 (twitchy). */
  sensitivity = 1;
  /** Which device was used last, for on-screen hints. */
  lastDevice: 'keyboard' | 'gamepad' | 'touch' = 'keyboard';

  /** Camera look-around accumulated since the last read (radians); see takeLook(). */
  private lookX = 0;
  private lookY = 0;
  private lookId: number | null = null;
  private lookLast = { x: 0, y: 0 };
  private keys = new Set<string>();
  private keySteer = 0;
  private keyBrake = 0;
  private touchVec = { x: 0, y: 0 };
  private touchId: number | null = null;
  private touchOrigin = { x: 0, y: 0 };
  private stick: HTMLDivElement;
  private knob: HTMLDivElement;
  private pressed = new Set<string>();
  private padPrev: boolean[] = [];

  constructor(canvas: HTMLCanvasElement) {
    addEventListener('keydown', (e) => {
      if (e.repeat) return;
      this.keys.add(e.code);
      this.pressed.add(e.code);
      if (e.code === 'Space') this.jumpBuffer.press();
      this.lastDevice = 'keyboard';
      if (e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault();
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => this.keys.clear());

    // Floating thumb-stick on the left half of the screen.
    this.stick = document.createElement('div');
    this.stick.className = 'stick';
    this.knob = document.createElement('div');
    this.knob.className = 'knob';
    this.stick.appendChild(this.knob);
    document.body.appendChild(this.stick);

    canvas.addEventListener('pointerdown', (e) => this.onDown(e));
    // Look around: drag with the mouse anywhere, or with a thumb on the right half of the screen.
    canvas.addEventListener('pointerdown', (e) => {
      if (this.lookId !== null || e.pointerId === this.touchId) return;
      if (e.pointerType === 'touch' && e.clientX < innerWidth * 0.5) return;
      this.lookId = e.pointerId;
      this.lookLast = { x: e.clientX, y: e.clientY };
    });
    addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.lookId) return;
      const k = e.pointerType === 'touch' ? 0.0065 : 0.0045;
      this.lookX -= (e.clientX - this.lookLast.x) * k;
      this.lookY += (e.clientY - this.lookLast.y) * k;
      this.lookLast = { x: e.clientX, y: e.clientY };
    });
    const endLook = (e: PointerEvent) => { if (e.pointerId === this.lookId) this.lookId = null; };
    addEventListener('pointerup', endLook);
    addEventListener('pointercancel', endLook);
    addEventListener('pointermove', (e) => this.onMove(e));
    addEventListener('pointerup', (e) => this.onUp(e));
    addEventListener('pointercancel', (e) => this.onUp(e));
  }

  /** True once per key/button press. Names: 'restart', 'camera'. */
  consume(action: 'restart' | 'camera'): boolean {
    const codes = action === 'restart' ? ['KeyR', 'Enter', 'pad9'] : ['KeyC', 'pad8'];
    let hit = false;
    for (const c of codes) if (this.pressed.delete(c)) hit = true;
    return hit;
  }

  /** Look-around since the last call (yaw, pitch in radians), then cleared. */
  takeLook(): [number, number] {
    const r: [number, number] = [this.lookX, this.lookY];
    this.lookX = this.lookY = 0;
    return r;
  }

  /** Whether the left-thumb stick currently owns this pointer (so the camera ignores it). */
  get touchActive() {
    return this.touchId !== null;
  }

  update(dt: number) {
    const k = (c: string) => this.keys.has(c);
    // Keyboard: ramp steering so taps give small corrections and holds carve hard.
    const target = (k('KeyD') || k('ArrowRight') ? 1 : 0) - (k('KeyA') || k('ArrowLeft') ? 1 : 0);
    const rate = target === 0 ? 10 : Math.sign(target) !== Math.sign(this.keySteer) ? 12 : 4.5;
    this.keySteer += Math.max(-rate * dt, Math.min(rate * dt, target - this.keySteer));
    let steer = this.keySteer;
    let tuck = k('KeyW') || k('ArrowUp') ? 1 : 0;
    // Keyboard brake ramps up: a tap scrubs speed, holding it stops you.
    const brakeKey = k('KeyS') || k('ArrowDown');
    this.keyBrake = brakeKey ? Math.min(1, Math.max(0.3, this.keyBrake) + dt * 1.2) : 0;
    let brake = this.keyBrake;
    let jump = k('Space') || this.touchJump;
    let grab = k('KeyK') || k('ShiftLeft') || k('ShiftRight') || this.touchGrab;

    // Gamepad: left stick steers, stick up/RT tucks, stick down/LT brakes.
    const pads = navigator.getGamepads?.() ?? [];
    for (const pad of pads) {
      if (!pad) continue;
      const dz = (v: number) => (Math.abs(v) < 0.15 ? 0 : (v - Math.sign(v) * 0.15) / 0.85);
      const sx = dz(pad.axes[0] ?? 0);
      const sy = dz(pad.axes[1] ?? 0);
      const rt = pad.buttons[7]?.value ?? 0;
      const lt = pad.buttons[6]?.value ?? 0;
      if (Math.abs(sx) > 0 || Math.abs(sy) > 0 || rt > 0.05 || lt > 0.05) this.lastDevice = 'gamepad';
      const px = Math.sign(sx) * Math.min(1, Math.pow(Math.abs(sx), THREE_clamp(1.4 - (this.sensitivity - 1), 0.9, 2)));
      if (Math.abs(px) > Math.abs(steer)) steer = px;
      const vert = Math.abs(sy) > 0.45 && Math.abs(sy) > Math.abs(sx) * 0.9 ? (Math.abs(sy) - 0.45) / 0.55 : 0;
      tuck = Math.max(tuck, rt, sy < 0 ? vert : 0);
      brake = Math.max(brake, lt, sy > 0 ? vert : 0);
      // Right stick looks around.
      const rx = dz(pad.axes[2] ?? 0), ry = dz(pad.axes[3] ?? 0);
      if (rx || ry) { this.lookX -= rx * 2.6 * dt; this.lookY += ry * 1.6 * dt; }
      const padJump = !!pad.buttons[0]?.pressed;
      if (padJump && !this.padJumpWas) this.jumpBuffer.press();
      this.padJumpWas = padJump;
      jump = jump || padJump;
      grab = grab || !!pad.buttons[2]?.pressed || !!pad.buttons[5]?.pressed;
      if (pad.buttons[0]?.pressed || pad.buttons[2]?.pressed) this.lastDevice = 'gamepad';
      pad.buttons.forEach((b, i) => {
        if (b.pressed && !this.padPrev[i]) this.pressed.add('pad' + i);
        this.padPrev[i] = b.pressed;
      });
      break;
    }

    // Touch stick.
    if (this.touchId !== null) {
      const { x, y } = this.touchVec;
      // Precision curve: small thumb moves give gentle carves, the edge of
      // the stick gives a hard turn.
      const ax = Math.max(0, (Math.abs(x) - 0.1) / 0.9);
      const curve = THREE_clamp(1.5 - (this.sensitivity - 1), 0.9, 2.1);
      steer = Math.sign(x) * Math.min(1, Math.pow(ax, curve) * (0.85 + 0.15 * this.sensitivity));
      // Tuck/brake only when you clearly push up or down, so a sideways
      // steer that drifts a little never slows you down by accident.
      const vertical = Math.abs(y) > 0.5 && Math.abs(y) > Math.abs(x) * 0.9 ? (Math.abs(y) - 0.5) / 0.5 : 0;
      if (y < 0) tuck = Math.max(tuck, vertical);
      else brake = Math.max(brake, vertical);
    }

    // Light smoothing on every device so steering never twitches.
    const sk = 1 - Math.exp(-16 * dt);
    this.steer += (clamp(steer, -1, 1) - this.steer) * sk;
    this.tuck = clamp(tuck, 0, 1);
    this.brake = clamp(brake, 0, 1);
    this.jump = jump;
    this.grab = grab;
  }

  // ------------------------------------------------------------ touch stick

  private readonly stickRadius = 62;

  private onDown(e: PointerEvent) {
    if (e.pointerType !== 'touch' || this.touchId !== null) return;
    if (e.clientX > innerWidth * 0.5) return; // right half is reserved for trick buttons
    this.lastDevice = 'touch';
    this.touchId = e.pointerId;
    this.touchOrigin = { x: e.clientX, y: e.clientY };
    this.touchVec = { x: 0, y: 0 };
    this.stick.style.left = `${e.clientX}px`;
    this.stick.style.top = `${e.clientY}px`;
    this.stick.classList.add('on');
    this.knob.style.transform = 'translate(-50%, -50%)';
    e.stopImmediatePropagation();
  }

  private onMove(e: PointerEvent) {
    if (e.pointerId !== this.touchId) return;
    let dx = e.clientX - this.touchOrigin.x;
    let dy = e.clientY - this.touchOrigin.y;
    const len = Math.hypot(dx, dy);
    const r = this.stickRadius;
    if (len > r) {
      // The stick follows your thumb, so swinging back the other way is
      // instant instead of having to travel back across a stale centre.
      dx = (dx / len) * r;
      dy = (dy / len) * r;
      this.touchOrigin = { x: e.clientX - dx, y: e.clientY - dy };
      this.stick.style.left = `${this.touchOrigin.x}px`;
      this.stick.style.top = `${this.touchOrigin.y}px`;
    }
    this.touchVec = { x: dx / r, y: dy / r };
    this.knob.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
  }

  private onUp(e: PointerEvent) {
    if (e.pointerId !== this.touchId) return;
    this.touchId = null;
    this.touchVec = { x: 0, y: 0 };
    this.stick.classList.remove('on');
  }
}

const THREE_clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

function clamp(v: number, a: number, b: number) {
  return Math.max(a, Math.min(b, v));
}
