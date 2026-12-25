import { JumpBuffer } from './jumpBuffer';
import { stickAxes, smoothSteer, DriftSwipe, FlickDetector } from './touchStick';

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
  rightHeld?: boolean;
  /** A digital DOWN press (key or D-pad), for the hill bomb. Not the analog stick. */
  down?: boolean;
  /** The finger that swiped is still down (hold: keep spinning / pressing). */
  trickHold?: boolean;
  /** Stick plus held jump may wind up spins and flips (keyboard, gamepad). Off on touch: swipes do it. */
  stickWindUp?: boolean;
  /**
   * Drift (DRIFT button, F, gamepad B): the edge lets go and the board slides
   * through the turn. A plain hold does not jump.
   */
  drift?: boolean;
  /** A single upward gesture while holding the touch DRIFT button. */
  driftPop?: boolean;
  /**
   * A stick flick (a quick push from the centre to the edge), given to
   * exactly one physics step: its direction (x right, y down = toward
   * you, unit length). The stick is the main trick control: a flick
   * while holding jump loads a trick, in the air it throws one.
   */
  flick?: { x: number; y: number } | null;
  /**
   * Where the stick or the direction keys are right now (x right, y down,
   * -1..1), before curves, smoothing and triggers. Tells a direction still
   * held at takeoff from one just let go, whose steering is still easing out.
   */
  holdX?: number;
  holdY?: number;
}

export class Input implements RideInput {
  steer = 0;
  tuck = 0;
  brake = 0;
  jump = false;
  grab = false;
  /** Set by on-screen buttons (phone). */
  onCancelJump: (() => void) | null = null;
  private readonly releaseActions: (() => void)[] = [];
  private readonly lookDelta: [number, number] = [0, 0];
  touchJump = false;
  /** Short jump taps that happen between physics steps still count (see JumpBuffer). */
  readonly jumpBuffer = new JumpBuffer();
  /** Drift: the DRIFT button (phone), F (keyboard) or gamepad B. Set each step in update(). */
  drift = false;
  /** Digital DOWN (S, down arrow, D-pad): the hill bomb's push. Set each step in update(). */
  down = false;
  private touchDrift = false;
  private readonly driftSwipe = new DriftSwipe();
  private driftPopPending = false;
  private driftId: number | null = null;
  private padJumpWas = false;
  touchGrab = false;
  stickWindUp = true;
  holdX = 0;
  holdY = 0;
  private readonly flicks = new FlickDetector();
  private readonly flickOut = { x: 0, y: 0 };
  private flickPending = false;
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
  private readonly restartKeys = ['KeyR', 'Enter', 'pad9'];
  private readonly cameraKeys = ['KeyC', 'pad8'];
  private pressed = new Set<string>();
  private padPrev: boolean[] = [];

  constructor(canvas: HTMLCanvasElement) {
    addEventListener('keydown', (e) => {
      if (e.repeat || (e.target instanceof HTMLElement && e.target.closest('input,select,textarea,[contenteditable]'))) return;
      this.keys.add(e.code);
      this.pressed.add(e.code);
      if (e.code === 'Space') this.jumpBuffer.press();
      this.lastDevice = 'keyboard';
      if (e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault();
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => { this.keys.clear(); this.pressed.clear(); this.resetTouch(); });

    this.bindAction('jumpBtn', on => {
      this.touchJump = on;
      if (on) this.jumpBuffer.press();
    });
    this.bindAction('grabBtn', on => { this.touchGrab = on; });

    // Drift button (phone). It sits above the canvas, so a press never reaches the camera.
    // Capture the button finger even when the swipe leaves the circle.
    const drift = document.getElementById('drift');
    if (drift) {
      drift.addEventListener('pointerdown', (e) => {
        e.stopPropagation(); // the zone underneath never sees this press
        e.preventDefault();
        if (this.driftId !== null) return;
        drift.setPointerCapture?.(e.pointerId);
        this.driftSwipe.start(e.clientX, e.clientY);
        this.driftId = e.pointerId;
        this.touchDrift = true;
        this.lastDevice = 'touch';
        drift.classList.add('on');
      });
      const trackDrift = (e: PointerEvent) => {
        if (e.pointerId === this.driftId && e.pointerType === 'touch' &&
            this.driftSwipe.move(e.clientX, e.clientY)) this.driftPopPending = true;
      };
      drift.addEventListener('pointermove', trackDrift);
      const driftUp = (e: PointerEvent) => {
        e.stopPropagation();
        if (e.pointerId !== this.driftId) return;
        if (e.type === 'pointerup') trackDrift(e);
        else this.driftPopPending = false;
        this.driftId = null;
        this.touchDrift = false;
        drift.classList.remove('on');
      };
      drift.addEventListener('pointerup', driftUp);
      drift.addEventListener('pointercancel', driftUp);
      drift.addEventListener('lostpointercapture', driftUp);
    }

    // The CSS ring defines both the visible centre and the input radius.
    this.stick = document.createElement('div');
    this.stick.className = 'stick';
    this.stick.setAttribute('aria-hidden', 'true');
    this.knob = document.createElement('div');
    this.knob.className = 'knob';
    this.stick.appendChild(this.knob);
    document.body.appendChild(this.stick);

    canvas.addEventListener('pointerdown', (e) => this.onDown(e, canvas.clientWidth * 0.5));
    // Right half: a drag looks around. Buttons and the stick never reach here.
    canvas.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'touch' && e.clientX < canvas.clientWidth * 0.5) return;
      this.startRight(e);
    });
    addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.lookId) return;
      const k = e.pointerType === 'touch' ? 0.0065 : 0.0045;
      this.lookX += -(e.clientX - this.lookLast.x) * k;
      this.lookY += (e.clientY - this.lookLast.y) * k;
      this.lookLast.x = e.clientX; this.lookLast.y = e.clientY;
    });
    const endLook = (e: PointerEvent) => {
      if (e.pointerId === this.lookId) this.lookId = null;
    };
    addEventListener('pointerup', endLook);
    addEventListener('pointercancel', endLook);
    addEventListener('pointermove', (e) => this.onMove(e));
    addEventListener('pointerup', (e) => this.onUp(e));
    addEventListener('pointercancel', (e) => this.onUp(e));
  }

  /** Each action belongs to its pressing finger until release, even off the circle. */
  private bindAction(id: string, set: (on: boolean) => void) {
    const el = document.getElementById(id)!;
    let owner: number | null = null;
    const clear = () => {
      const held = owner;
      owner = null;
      if (held !== null && el.hasPointerCapture(held)) el.releasePointerCapture(held);
      set(false);
      el.classList.remove('on');
    };
    this.releaseActions.push(clear);
    el.addEventListener('pointerdown', e => {
      e.preventDefault();
      if (owner !== null) return;
      owner = e.pointerId;
      el.setPointerCapture(e.pointerId);
      set(true);
      el.classList.add('on');
    });
    const end = (e: PointerEvent) => {
      if (owner !== e.pointerId) return;
      clear();
      if (id === 'jumpBtn' && e.type !== 'pointerup') {
        this.jumpBuffer.clear();
        this.onCancelJump?.();
      }
    };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
    el.addEventListener('lostpointercapture', end);
  }

  /** True once per key/button press. Names: 'restart', 'camera'. */
  consume(action: 'restart' | 'camera'): boolean {
    const codes = action === 'restart' ? this.restartKeys : this.cameraKeys;
    let hit = false;
    for (const c of codes) if (this.pressed.delete(c)) hit = true;
    return hit;
  }

  /** Drop contacts when a menu or orientation change interrupts a gesture. */
  resetTouch() {
    this.releaseStick();
    for (const release of this.releaseActions) release();
    this.jumpBuffer.clear();
    this.onCancelJump?.();
    this.lookX = this.lookY = 0;
    this.flicks.reset();
    const drift = document.getElementById('drift');
    if (this.driftId !== null && drift?.hasPointerCapture(this.driftId)) drift.releasePointerCapture(this.driftId);
    this.lookId = this.driftId = null;
    this.touchDrift = false;
    drift?.classList.remove('on');
    this.clearFlick();
  }

  takeDriftPop() {
    const pop = this.driftPopPending;
    this.driftPopPending = false;
    return pop;
  }

  /** Discard one-shot gestures on pause. */
  clearFlick() {
    this.driftPopPending = false;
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
    const r = this.lookDelta;
    r[0] = this.lookX; r[1] = this.lookY;
    this.lookX = this.lookY = 0;
    return r;
  }

  /** Whether the left-thumb stick currently owns this pointer (so the camera ignores it). */
  get touchActive() {
    return this.touchId !== null;
  }

  /** A right-side touch starts: it only looks around. */
  private startRight(e: PointerEvent) {
    if (this.lookId !== null || e.pointerId === this.touchId) return;
    this.lookId = e.pointerId;
    this.lookLast.x = e.clientX; this.lookLast.y = e.clientY;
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
    this.holdX = rawX;
    this.holdY = rawY;
  }

  // ------------------------------------------------------------ touch stick

  // The stick floats: its centre is wherever the left thumb first touches down,
  // so a thumb brought back to that spot is always straight ahead (CLAUDE.md §4).
  private readonly stickRadius = 62;

  private onDown(e: PointerEvent, half: number) {
    if (e.pointerType !== 'touch' || this.touchId !== null) return;
    if (e.clientX > half) return; // right half is the camera and buttons
    this.lastDevice = 'touch';
    this.touchId = e.pointerId;
    this.touchOrigin = { x: e.clientX, y: e.clientY };
    this.touchVec = { x: 0, y: 0 };
    this.flicks.reset();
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
    // back there is always straight ahead. Past the edge the knob stays at full lock.
    if (len > r) {
      dx = (dx / len) * r;
      dy = (dy / len) * r;
    }
    this.touchVec.x = dx / r; this.touchVec.y = dy / r;
    this.knob.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
  }

  private onUp(e: PointerEvent) {
    if (e.pointerId !== this.touchId) return;
    this.releaseStick();
  }

  private releaseStick() {
    this.touchId = null;
    this.touchVec = { x: 0, y: 0 };
    this.knob.style.removeProperty('transform');
    this.stick.classList.remove('on');
  }
}

const THREE_clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

function clamp(v: number, a: number, b: number) {
  return Math.max(a, Math.min(b, v));
}
