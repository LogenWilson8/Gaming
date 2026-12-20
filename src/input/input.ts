import { JumpBuffer } from './jumpBuffer';
import { stickAxes, smoothSteer, classifySwipe, FlickDetector, SWIPE } from './touchStick';

/** DRIFT push: px up for a full charge; a flick is this many px up within DRIFT_FLICK_MS. */
const DRIFT_PULL = 140;
const DRIFT_FLICK_PX = 40;
const DRIFT_FLICK_MS = 120;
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
  /**
   * A trick swipe, given to exactly one physics step: its direction on
   * screen (x right, y down, unit length). Up/down flip, left/right spin,
   * diagonals both. Null otherwise.
   */
  trick?: { x: number; y: number; power?: number } | null;
  /** Right-side touch held FEEL.maxHoldJump with no swipe: one max jump, given to one physics step. */
  maxJump?: boolean;
  /** DRIFT held and pulled down: how far, 0..1 (the jump charge). */
  driftCharge?: number;
  /** DRIFT released or flicked up: a jump at this charge, 0..1. */
  driftPop?: number | null;
  /** A quick right-side tap: a small pop. */
  tapJump?: boolean;
  /** A right-side touch is held with no swipe yet (for the bomb: hold, then push down). */
  rightHeld?: boolean;
  /** A digital DOWN press (key or D-pad), for the hill bomb. Not the analog stick. */
  down?: boolean;
  /** The finger that swiped is still down (hold: keep spinning / pressing). */
  trickHold?: boolean;
  /** Stick plus held jump may wind up spins and flips (keyboard, gamepad). Off on touch: swipes do it. */
  stickWindUp?: boolean;
  /**
   * Drift (DRIFT button, F, gamepad B): the edge lets go and the board slides
   * through the turn. It never jumps and is not a brake.
   */
  drift?: boolean;
  /**
   * A stick flick (a quick push from the centre to the edge), given to
   * exactly one physics step: its direction (x right, y down = toward
   * you, unit length). The stick is the main trick control: a flick
   * while holding jump loads a trick, in the air it throws one.
   */
  flick?: { x: number; y: number } | null;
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
  /** Drift: the DRIFT button (phone), F (keyboard) or gamepad B. Set each step in update(). */
  drift = false;
  /** Digital DOWN (S, down arrow, D-pad): the hill bomb's push. Set each step in update(). */
  down = false;
  private touchDrift = false;
  private driftId: number | null = null;
  private padJumpWas = false;
  touchGrab = false;
  trickHold = false;
  stickWindUp = true;
  /** A swipe not yet handed to a physics step. */
  private trickPending: { x: number; y: number; power: number } | null = null;
  private readonly flicks = new FlickDetector();
  private readonly flickOut = { x: 0, y: 0 };
  private flickPending = false;
  /** Right-half finger: undecided until it either flicks (trick) or drags slowly (camera). */
  private swipe: { id: number; x: number; y: number; t: number; kind: 'new' | 'look' | 'trick'; lx: number; ly: number } | null = null;
  /** Stick sensitivity from settings: 0.5 (fine) .. 1.5 (twitchy). */
  sensitivity = 1;
  /** Which device was used last, for on-screen hints. */
  lastDevice: 'keyboard' | 'gamepad' | 'touch' = 'keyboard';

  /** Camera look-around accumulated since the last read (radians); see takeLook(). */
  private lookX = 0;
  private lookY = 0;
  private lookId: number | null = null;
  /** When the right-side finger went down, and whether its hold already fired a max jump. */
  private maxPending = false;
  /** The right-side touch started on the JUMP or GRAB buttons: it only counts as a swipe up. */
  private lookFromButton = false;
  private tapPending = false;
  /** DRIFT press start, to spot an upward swipe on the DRIFT button. */
  private driftStart: { x: number; y: number; t: number } | null = null;
  private drift0 = { x: 0, y: 0 };
  /** Downward pull on DRIFT: 0..1 charge, and a pending jump (released or flicked up). */
  driftCharge = 0;
  private driftPopPending: number | null = null;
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

    // Drift button (phone). It sits above the canvas, so a press never reaches the camera or swipe code.
    const drift = document.getElementById('drift');
    if (drift) {
      drift.addEventListener('pointerdown', (e) => {
        e.stopPropagation(); // the zone underneath never sees this press
        e.preventDefault();
        drift.setPointerCapture?.(e.pointerId);
        this.driftId = e.pointerId;
        this.touchDrift = true;
        this.driftStart = { x: e.clientX, y: e.clientY, t: performance.now() };
        this.drift0 = { x: e.clientX, y: e.clientY };
        this.lastDevice = 'touch';
        drift.classList.add('on');
      });
      // An upward swipe on the DRIFT button is a max jump and overrides the drift hold.
      drift.addEventListener('pointermove', (e) => {
        const d = this.driftStart;
        if (e.pointerId !== this.driftId || !d || !this.touchDrift) return;
        // Measure the swipe from a reference point that restarts every SWIPE.ms,
        // so an upward swipe works at any point of a long drift hold.
        const now = performance.now();
        // A slow push up while holding DRIFT charges the jump (0..1 over DRIFT_PULL px). The DRIFT button sits at
        // the bottom, so the push goes up; a quick flick up is the jump itself. Small free moves never jump.
        this.driftCharge = clamp((this.drift0.y - e.clientY) / DRIFT_PULL, 0, 1);
        if (now - d.t > DRIFT_FLICK_MS) {
          d.x = e.clientX;
          d.y = e.clientY;
          d.t = now;
          return;
        }
        const dy = e.clientY - d.y, dx = e.clientX - d.x;
        // A quick flick up releases the charge into a jump; a slow move up does nothing.
        if (dy < -DRIFT_FLICK_PX && Math.abs(dx) < -dy) {
          this.driftPopPending = Math.max(0.2, this.driftCharge);
          this.touchDrift = false;
          this.driftCharge = 0;
          this.driftStart = null;
          drift.classList.remove('on');
        }
      });
      const driftUp = (e: PointerEvent) => {
        e.stopPropagation();
        if (e.pointerId !== this.driftId) return;
        this.driftId = null;
        this.driftStart = null;
        this.touchDrift = false;
        // Let go after a pull: jump at that charge.
        if (this.driftCharge > 0.25) this.driftPopPending = this.driftCharge;
        this.driftCharge = 0;
        drift.classList.remove('on');
      };
      drift.addEventListener('pointerup', driftUp);
      drift.addEventListener('pointercancel', driftUp);
    }

    // Floating thumb-stick on the left half of the screen.
    this.stick = document.createElement('div');
    this.stick.className = 'stick';
    this.knob = document.createElement('div');
    this.knob.className = 'knob';
    this.stick.appendChild(this.knob);
    document.body.appendChild(this.stick);

    canvas.addEventListener('pointerdown', (e) => this.onDown(e));
    // Right half (touch): a quick flick is a trick swipe; a slower drag looks
    // around. One finger, one gesture: it fires one trick at most. The mouse
    // (or a finger on the left half, which is the stick) only looks around.
    canvas.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'touch' && e.clientX < innerWidth * 0.5) return;
      this.startRight(e, false);
    });
    // JUMP and GRAB sit on the right too: a touch that starts on them can still swipe up.
    document.getElementById('touchButtons')?.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'touch') this.startRight(e, true);
    });
    addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.lookId) return;
      if (this.lookFromButton) {
        // A button touch never moves the camera. Only a clear upward swipe counts: a max jump.
        const sw = this.swipe;
        if (sw && sw.id === e.pointerId && sw.kind === 'new') {
          const dx = e.clientX - sw.x, dy = e.clientY - sw.y;
          const dist = Math.hypot(dx, dy);
          if (dy < 0 && -dy > Math.abs(dx) && classifySwipe(dist, performance.now() - sw.t) === 'trick') {
            sw.kind = 'trick';
            this.trickPending = { x: dx / dist, y: dy / dist, power: 1 };
            this.trickHold = true;
            this.lastDevice = 'touch';
          }
        }
        return;
      }
      const k = e.pointerType === 'touch' ? 0.0065 : 0.0045;
      const ddx = -(e.clientX - this.lookLast.x) * k;
      const ddy = (e.clientY - this.lookLast.y) * k;
      this.lookLast = { x: e.clientX, y: e.clientY };
      const sw = this.swipe;
      if (sw && sw.id === e.pointerId && sw.kind !== 'look') {
        if (sw.kind === 'trick') return; // the rest of a swipe never moves the camera
        const dx = e.clientX - sw.x, dy = e.clientY - sw.y;
        const dist = Math.hypot(dx, dy);
        const ms = performance.now() - sw.t;
        const g = classifySwipe(dist, ms);
        if (g === 'trick') {
          sw.kind = 'trick';
          // An upward swipe is always a max jump, whatever its length.
          this.trickPending = { x: dx / dist, y: dy / dist, power: 1 };
          this.trickHold = true;
          this.lastDevice = 'touch';
          return;
        }
        if (g === 'wait') { sw.lx += ddx; sw.ly += ddy; return; }
        // Too slow for a flick: it's a camera drag, including the bit so far.
        sw.kind = 'look';
        this.lookX += sw.lx;
        this.lookY += sw.ly;
      }
      this.lookX += ddx;
      this.lookY += ddy;
    });
    const endLook = (e: PointerEvent) => {
      if (e.pointerId !== this.lookId) return;
      this.lookId = null;
      this.lookFromButton = false;
      // A quick press and release on the right, with no swipe or drag: a small pop.
      const sw = this.swipe;
      if (!this.lookFromButton && sw?.id === e.pointerId && sw.kind === 'new' && e.type === 'pointerup' && performance.now() - sw.t < SWIPE.ms * 1.5 && Math.hypot(e.clientX - sw.x, e.clientY - sw.y) < SWIPE.dist) {
        this.tapPending = true;
      }
      if (this.swipe?.id === e.pointerId) {
        this.swipe = null;
        this.trickHold = false;
      }
    };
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

  /** The pending trick swipe, once: call for one physics step only. */
  /** A max jump from holding the right side: call once per physics step. */
  /** Right-side touch held with no swipe yet. */
  get rightHeld() {
    return this.lookId !== null && this.swipe?.kind === 'new';
  }

  takeTapJump() {
    const t = this.tapPending;
    this.tapPending = false;
    return t;
  }

  /** A DRIFT jump (released after a pull, or a flick up) at this charge: call once per physics step. */
  takeDriftPop(): number | null {
    const p = this.driftPopPending;
    this.driftPopPending = null;
    return p;
  }

  /** A max jump from an upward swipe on the DRIFT button: call once per physics step. */
  takeMaxJump() {
    const m = this.maxPending;
    this.maxPending = false;
    return m;
  }

  takeTrick() {
    const t = this.trickPending;
    this.trickPending = null;
    return t;
  }
  /** Forget a pending swipe or flick (paused, menus). */
  clearTrick() {
    this.trickPending = null;
    this.flickPending = false;
  }

  /** The pending stick flick, once: call for one physics step only (the object is reused). */
  takeFlick() {
    if (!this.flickPending) return null;
    this.flickPending = false;
    return this.flickOut;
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

  /** A right-side touch starts: a swipe (trick or camera look) or, from a button, only an upward swipe. */
  private startRight(e: PointerEvent, fromButton: boolean) {
    if (this.lookId !== null || e.pointerId === this.touchId) return;
    this.lookId = e.pointerId;
    this.lookFromButton = fromButton;
    this.lookLast = { x: e.clientX, y: e.clientY };
    this.swipe = e.pointerType === 'touch' ? { id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now(), kind: 'new', lx: 0, ly: 0 } : null;
  }

  update(dt: number) {
    const k = (c: string) => this.keys.has(c);
    // Keyboard: ramp steering so taps give small corrections and holds carve hard.
    const target = (k('KeyD') || k('ArrowRight') ? 1 : 0) - (k('KeyA') || k('ArrowLeft') ? 1 : 0);
    const rate = target === 0 ? 10 : Math.sign(target) !== Math.sign(this.keySteer) ? 12 : 4.5;
    this.keySteer += Math.max(-rate * dt, Math.min(rate * dt, target - this.keySteer));
    let steer = this.keySteer;
    let tuck = k('KeyW') || k('ArrowUp') ? 1 : 0;
    // The raw stick (before curves and smoothing) for spotting flicks.
    let rawX = target, rawY = (k('KeyS') || k('ArrowDown') ? 1 : 0) - tuck;
    // Keyboard brake ramps up: a tap scrubs speed, holding it stops you.
    const brakeKey = k('KeyS') || k('ArrowDown');
    this.keyBrake = brakeKey ? Math.min(1, Math.max(0.3, this.keyBrake) + dt * 1.2) : 0;
    let brake = this.keyBrake;
    let jump = k('Space') || this.touchJump;
    let grab = k('KeyK') || k('ShiftLeft') || k('ShiftRight') || this.touchGrab;

    // Gamepad: left stick steers, stick up/RT tucks, stick down/LT brakes.
    let padDrift = false;
    let padDown = false;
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
      if (Math.hypot(sx, sy) > Math.hypot(rawX, rawY)) { rawX = sx; rawY = sy; }
      const vert = Math.abs(sy) > 0.45 && Math.abs(sy) > Math.abs(sx) * 0.9 ? (Math.abs(sy) - 0.45) / 0.55 : 0;
      tuck = Math.max(tuck, rt, sy < 0 ? vert : 0);
      brake = Math.max(brake, lt, sy > 0 ? vert : 0);
      // Right stick looks around.
      const rx = dz(pad.axes[2] ?? 0), ry = dz(pad.axes[3] ?? 0);
      if (rx || ry) { this.lookX -= rx * 2.6 * dt; this.lookY += ry * 1.6 * dt; }
      if (pad.buttons[1]?.pressed) padDrift = true;
      if (pad.buttons[13]?.pressed) padDown = true;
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
      const a = stickAxes(this.touchVec.x, this.touchVec.y, this.sensitivity);
      steer = a.steer;
      tuck = Math.max(tuck, a.tuck);
      brake = Math.max(brake, a.brake);
      rawX = this.touchVec.x;
      rawY = this.touchVec.y;
    }
    if (this.flicks.feed(rawX, rawY, dt)) {
      this.flickOut.x = this.flicks.dir.x;
      this.flickOut.y = this.flicks.dir.y;
      this.flickPending = true;
    }
    // Drift: the DRIFT button, F, or gamepad B. It only changes how the edge grips.
    this.drift = this.touchDrift || k('KeyF') || padDrift;
    this.down = k('KeyS') || k('ArrowDown') || padDown;
    // Light smoothing on every device so steering never twitches.
    this.steer = smoothSteer(this.steer, clamp(steer, -1, 1), dt);
    this.tuck = clamp(tuck, 0, 1);
    this.brake = clamp(brake, 0, 1);
    this.jump = jump;
    this.grab = grab;
    this.stickWindUp = true;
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
    // The centre stays where your thumb first touched, so bringing your thumb
    // back there is always straight ahead. (It used to slide after a thumb
    // that pushed past the edge, which moved "straight" without you knowing
    // and kept you turning.) Past the edge the knob just stays at full lock.
    if (len > r) {
      dx = (dx / len) * r;
      dy = (dy / len) * r;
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
