import { JumpBuffer } from './jumpBuffer';
import { stickAxes, smoothSteer } from './touchStick';
import { ActionStick, type GrabPick, type Where } from './actionStick';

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
  rightHeld?: boolean;
  /** A digital DOWN press (key or D-pad), for the hill bomb. Not the analog stick. */
  down?: boolean;
  /**
   * The same stick or keys for spins (right +) and flips (up +), before the
   * steering's smoothing and the keys' ramps, so a push turns the rider on
   * the physics step it arrives.
   */
  airX?: number;
  airY?: number;
  /**
   * Drift (ACTION on the snow, F, gamepad B): the edge lets go and the board slides
   * through the turn. A plain hold does not jump.
   */
  drift?: boolean;
  /** A single upward gesture on a drift control: pops at once. Nothing sends it since ACTION (the labs do). */
  driftPop?: boolean;
  /** ACTION, a drift or a grab control held while down. Only the steered falls of the private test read it. */
  curl?: boolean;
  /**
   * Only while the touch ACTION stick is held: +1 or -1 turns the board round on
   * the snow, 0 never does. Undefined (keys, gamepad): steering hard while drifting does.
   */
  butter?: number;
  /** Explicit hand selection, independent of the rotation axes. */
  pick?: GrabPick | null;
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
  /** Drift: ACTION (phone), F (keyboard) or gamepad B. Set each step in update(). */
  drift = false;
  /** Digital DOWN (S, down arrow, D-pad): the hill bomb's push. Set each step in update(). */
  down = false;
  /** The right thumb's ACTION stick, and where the rider is, which decides what it does. Set by the game each frame. */
  readonly action = new ActionStick();
  /** Steered falls (private test): ACTION curls up in a fall, so its icon stays lit. */
  looseFalls = false;
  where: Where = 'snow';
  butter: number | undefined;
  pick: GrabPick | null | undefined;
  private readonly actionBtn: HTMLElement;
  private readonly actionKnob: HTMLElement;
  private actionAt = { x: 0, y: 0, r: 1 };
  private shownMode = '';
  private shownPick = '';
  private padJumpWas = false;
  private pickingWithStick = false;
  airX = 0;
  airY = 0;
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
  private readonly restartKeys = ['KeyR', 'Enter'];
  private readonly cameraKeys = ['KeyC', 'pad8'];
  private pressed = new Set<string>();
  private padPrev: boolean[] = [];

  mouseMode = 'ride';
  mouseEnabled = false;
  driftKey = 'KeyF';
  private mousePick?: GrabPick;
  private slide = false;
  private menuKeys = ['pad9'];
  /** The race test's power-up: any time, and only on the snow (in the air Y is the two-hand grab). */
  private readonly powerKeys = ['KeyE', 'pad12'];
  private readonly powerSnowKeys = ['pad3'];

  constructor(canvas: HTMLCanvasElement) {
    addEventListener('keydown', (e) => {
      if (e.repeat || (e.target instanceof HTMLElement && e.target.closest('input,select,textarea,[contenteditable]'))) return;
      if (e.ctrlKey || e.altKey || e.metaKey) return;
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
    // ACTION: the centre is wherever the thumb touches down, so a press alone never picks anything.
    this.actionBtn = document.getElementById('actionBtn')!;
    this.actionKnob = document.getElementById('actionKnob')!;
    this.bindAction('actionBtn', (on, e) => {
      if (!on) this.action.end(e?.type === 'pointerup' ? e.timeStamp : undefined);
      else {
        this.action.start(this.where, e!.timeStamp);
        this.actionAt.x = e!.clientX;
        this.actionAt.y = e!.clientY;
        this.actionAt.r = Math.max(40, this.actionBtn.clientWidth * 0.46);
      }
      this.actionKnob.style.removeProperty('transform');
    }, (e) => {
      const a = this.action, at = this.actionAt;
      a.move((e.clientX - at.x) / at.r, (e.clientY - at.y) / at.r);
      this.actionKnob.style.transform = `translate(${a.x * 26}%, ${a.y * 26}%)`;
    });

    // The CSS ring defines both the visible centre and the input radius.
    this.stick = document.createElement('div');
    this.stick.className = 'stick';
    this.stick.setAttribute('aria-hidden', 'true');
    this.knob = document.createElement('div');
    this.knob.className = 'knob';
    this.stick.appendChild(this.knob);
    document.body.appendChild(this.stick);

    canvas.addEventListener('pointerdown', (e) => this.onDown(e, canvas.clientWidth * 0.5));
    let x0 = 0, y0 = 0;
    canvas.addEventListener('contextmenu', e => {
      if (this.mouseEnabled && this.mouseMode !== 'look') e.preventDefault();
    });
    const endMouse = (e: PointerEvent) => {
      if (e.pointerType === 'mouse') { this.mousePick = undefined; this.slide = false; }
    };
    canvas.addEventListener('lostpointercapture', endMouse);
    addEventListener('pointerup', endMouse);
    addEventListener('pointercancel', endMouse);
    addEventListener('pointermove', e => {
      if (e.pointerType !== 'mouse') return;
      const primary = this.mouseMode === 'ride';
      if (!(e.buttons & (primary ? 1 : 2))) this.mousePick = undefined;
      if (!(e.buttons & (primary ? 2 : 1))) this.slide = false;
      if (!this.mousePick) return;
      const x = e.clientX - x0, y = e.clientY - y0;
      this.mousePick = Math.max(Math.abs(x), Math.abs(y)) < 24 ? 'indy'
        : Math.abs(y) > Math.abs(x) ? (y < 0 ? 'nose' : 'tail') : (x < 0 ? 'stale' : 'melon');
    });
    // Right half: a drag looks around. Buttons and the stick never reach here.
    canvas.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'touch' && e.clientX < canvas.clientWidth * 0.5) return;
      if (e.pointerType === 'mouse' && this.mouseMode !== 'look' && e.button !== 1) {
        if (!this.mouseEnabled || (e.button !== 0 && e.button !== 2)) return;
        e.preventDefault();
        this.lastDevice = 'keyboard';
        canvas.setPointerCapture(e.pointerId);
        if ((e.button === 0) === (this.mouseMode === 'ride')) {
          x0 = e.clientX;
          y0 = e.clientY;
          this.mousePick = 'indy';
        } else this.slide = true;
        return;
      }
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
  private bindAction(id: string, set: (on: boolean, e?: PointerEvent) => void, move?: (e: PointerEvent) => void) {
    const el = document.getElementById(id)!;
    let owner: number | null = null;
    const clear = (e?: PointerEvent) => {
      const held = owner;
      owner = null;
      if (held !== null && el.hasPointerCapture(held)) el.releasePointerCapture(held);
      set(false, e);
      el.classList.remove('on');
    };
    this.releaseActions.push(clear);
    el.addEventListener('pointerdown', e => {
      e.preventDefault();
      if (owner !== null) return;
      owner = e.pointerId;
      el.setPointerCapture(e.pointerId);
      if (e.pointerType === 'touch') this.lastDevice = 'touch';
      set(true, e);
      el.classList.add('on');
    });
    if (move) el.addEventListener('pointermove', e => { if (owner === e.pointerId) move(e); });
    const end = (e: PointerEvent) => {
      if (owner !== e.pointerId) return;
      clear(e);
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
  consume(action: 'menu' | 'restart' | 'camera' | 'power' | 'powerOnSnow'): boolean {
    const codes = action === 'power' ? this.powerKeys : action === 'powerOnSnow' ? this.powerSnowKeys : action === 'menu' ? this.menuKeys : action === 'restart' ? this.restartKeys : this.cameraKeys;
    let hit = false;
    for (const c of codes) if (this.pressed.delete(c)) hit = true;
    return hit;
  }

  /** Drop contacts when a menu or orientation change interrupts a gesture. */
  resetTouch() {
    this.mousePick = undefined;
    this.slide = false;
    this.releaseStick();
    for (const release of this.releaseActions) release();
    this.jumpBuffer.clear();
    this.onCancelJump?.();
    this.lookX = this.lookY = 0;
    this.lookId = null;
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
    // Keyboard brake ramps up: a tap scrubs speed, holding it stops you.
    const brakeKey = k('KeyS') || k('ArrowDown');
    this.keyBrake = brakeKey ? Math.min(1, Math.max(0.3, this.keyBrake) + dt * 1.2) : 0;
    let brake = this.keyBrake;
    // The air skips the ramps and the smoothing (see RideInput.airX).
    let airSide = target, airUp = tuck, airDown = brakeKey ? 1 : 0;
    let jump = k('Space') || this.touchJump;
    const shift = k('ShiftLeft') || k('ShiftRight');
    // Right hand selects a hold. Left hand always stays on the riding / rotation axes.
    let pick: GrabPick | undefined = k('KeyU') ? 'double' : k('KeyI') ? 'nose' : k('Comma') ? 'tail'
      : k('KeyJ') ? 'stale' : k('KeyL') ? 'melon' : k('KeyK') || shift ? 'indy' : undefined;

    // Gamepad: left stick steers, stick up/RT tucks, stick down/LT brakes.
    let padDrift = false;
    let padDown = false;
    const pads = navigator.getGamepads?.() ?? [];
    let connected = false;
    for (const pad of pads) {
      if (!pad) continue;
      connected = true;
      const dz = (v: number) => (Math.abs(v) < 0.15 ? 0 : (v - Math.sign(v) * 0.15) / 0.85);
      const sx = dz(pad.axes[0] ?? 0);
      const sy = dz(pad.axes[1] ?? 0);
      const rt = Math.max(0, ((pad.buttons[7]?.value ?? 0) - 0.06) / 0.94);
      const lt = Math.max(0, ((pad.buttons[6]?.value ?? 0) - 0.06) / 0.94);
      if (Math.abs(sx) > 0 || Math.abs(sy) > 0 || rt > 0.05 || lt > 0.05) this.lastDevice = 'gamepad';
      const px = Math.sign(sx) * Math.min(1, Math.pow(Math.abs(sx), THREE_clamp(1.4 - (this.sensitivity - 1), 0.9, 2)));
      if (Math.abs(px) > Math.abs(steer)) steer = px;
      if (Math.abs(px) > Math.abs(airSide)) airSide = px;
      const vert = Math.abs(sy) > 0.45 && Math.abs(sy) > Math.abs(sx) * 0.9 ? (Math.abs(sy) - 0.45) / 0.55 : 0;
      tuck = Math.max(tuck, rt, sy < 0 ? vert : 0);
      brake = Math.max(brake, lt, sy > 0 ? vert : 0);
      // Triggers control speed, never flip intent.
      airUp = Math.max(airUp, sy < 0 ? vert : 0);
      airDown = Math.max(airDown, sy > 0 ? vert : 0);
      // Right stick looks around.
      const rx = dz(pad.axes[2] ?? 0), ry = dz(pad.axes[3] ?? 0);
      const padGrab = pad.buttons[2]?.pressed || pad.buttons[5]?.pressed;
      if (padGrab || pad.buttons[3]?.pressed) {
        pick = pad.buttons[3]?.pressed ? 'double' : Math.max(Math.abs(rx), Math.abs(ry)) < 0.4 ? 'indy'
          : Math.abs(ry) > Math.abs(rx) ? (ry < 0 ? 'nose' : 'tail') : (rx < 0 ? 'stale' : 'melon');
        this.pickingWithStick = true;
        this.lastDevice = 'gamepad';
      }
      // Don't swing the camera if the bumper comes up before the stick springs back.
      if (!rx && !ry) this.pickingWithStick = false;
      else if (!this.pickingWithStick) { this.lookX -= rx * 2.6 * dt; this.lookY += ry * 1.6 * dt; }
      if (pad.buttons[1]?.pressed || pad.buttons[4]?.pressed) padDrift = true;
      if (pad.buttons[13]?.pressed) padDown = true;
      const padJump = !!pad.buttons[0]?.pressed;
      if (padJump && !this.padJumpWas) this.jumpBuffer.press();
      this.padJumpWas = padJump;
      jump = jump || padJump;
      if (padJump) this.lastDevice = 'gamepad';
      pad.buttons.forEach((b, i) => {
        if (b.pressed) this.lastDevice = 'gamepad';
        if (b.pressed && !this.padPrev[i]) this.pressed.add('pad' + i);
        this.padPrev[i] = b.pressed;
      });
      break;
    }

    if (!connected && this.padPrev.length) {
      if (this.padJumpWas) { this.jumpBuffer.clear(); this.onCancelJump?.(); }
      this.padJumpWas = this.pickingWithStick = false;
      this.padPrev.length = 0;
    }

    // Touch stick.
    if (this.touchId !== null) {
      const a = stickAxes(this.touchVec.x, this.touchVec.y, this.sensitivity);
      steer = airSide = a.steer;
      airUp = Math.max(airUp, a.tuck);
      tuck = Math.max(tuck, a.tuck);
      brake = Math.max(brake, a.brake);
      airDown = Math.max(airDown, a.brake);
    }
    // The ACTION stick: a drift or a butter on the snow, a grab in the air.
    const action = this.action;
    action.update(dt, this.where, clamp(airSide, -1, 1));
    this.butter = action.held ? action.butter : undefined;
    this.pick = action.pick ?? this.mousePick ?? pick;
    this.showAction();
    // Drift: ACTION, F, or gamepad B. It only changes how the edge grips.
    this.drift = action.drift || this.slide || k(this.driftKey) || padDrift;
    this.down = k('KeyS') || k('ArrowDown') || padDown;
    // Light smoothing on every device so steering never twitches.
    this.steer = smoothSteer(this.steer, clamp(steer, -1, 1), dt);
    this.tuck = clamp(tuck, 0, 1);
    this.brake = clamp(brake, 0, 1);
    this.jump = jump;
    this.grab = !!this.pick;
    this.airX = clamp(airSide, -1, 1);
    this.airY = clamp(airUp, 0, 1) - clamp(airDown, 0, 1);
  }

  /** ACTION's icon and selector follow what it does now. Only touches the page when that changes. */
  private showAction() {
    const a = this.action, pick = a.pick ?? '', mode = this.looseFalls && this.where === 'off' ? 'drift' : a.mode;
    if (mode !== this.shownMode) this.actionBtn.dataset.mode = this.shownMode = mode;
    if (pick !== this.shownPick) this.actionBtn.dataset.pick = this.shownPick = pick;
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
