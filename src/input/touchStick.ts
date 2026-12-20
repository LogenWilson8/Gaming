/**
 * Phone thumb-stick maths, kept free of the DOM so the controls lab can
 * test it. `x`, `y` are the thumb's offset from where it touched down,
 * as a share of the stick radius (clamped to the unit circle).
 */
export const STICK = {
  /** Sideways dead zone (share of the radius): a resting thumb's wobble never steers. */
  deadX: 0.14,
  /** Up/down only counts past this, and only when clearly more up/down than sideways. */
  deadY: 0.5,
};

/** Curve exponent for a sensitivity setting (0.5 fine .. 1.5 twitchy). */
export function stickCurve(sensitivity: number) {
  return Math.max(0.9, Math.min(2.1, 1.5 - (sensitivity - 1)));
}

export function stickAxes(x: number, y: number, sensitivity: number) {
  const len = Math.hypot(x, y);
  if (len > 1) { x /= len; y /= len; }
  // Precision curve: small thumb moves give gentle carves, the edge of the
  // stick gives a hard turn.
  const ax = Math.max(0, (Math.abs(x) - STICK.deadX) / (1 - STICK.deadX));
  const steer = Math.sign(x) * Math.min(1, Math.pow(ax, stickCurve(sensitivity)) * (0.85 + 0.15 * sensitivity));
  // Tuck/brake only when you clearly push up or down, so a sideways steer
  // that drifts a little never slows you down by accident.
  const vertical = Math.abs(y) > STICK.deadY && Math.abs(y) > Math.abs(x) * 0.9 ? (Math.abs(y) - STICK.deadY) / (1 - STICK.deadY) : 0;
  return { steer, tuck: y < 0 ? vertical : 0, brake: y > 0 ? vertical : 0 };
}

/**
 * Light steering smoothing: rises over ~60 ms so it never twitches, but
 * lets go about twice as fast, so a centred or released stick stops
 * steering at once instead of trailing off.
 */
export function smoothSteer(current: number, target: number, dt: number) {
  const easing = Math.abs(target) < Math.abs(current) || target * current < 0;
  const k = 1 - Math.exp(-(easing ? 32 : 16) * dt);
  return current + (target - current) * k;
}

/** Trick swipe thresholds (right half of the screen). */
export const SWIPE = {
  /** px the finger must travel to count as a swipe. */
  dist: 30,
  /** ...within this many ms of touching down; slower is a camera drag. */
  ms: 220,
};

/** A drag can start after any length of time holding DRIFT.
 * Measure from the lowest point so a down-then-up motion still works. */
export class DriftSwipe {
  private x = 0;
  private y = 0;
  private fired = false;

  start(x: number, y: number) {
    this.x = x;
    this.y = y;
    this.fired = false;
  }

  move(x: number, y: number) {
    if (this.fired) return false;
    if (y > this.y) this.start(x, y);
    const rise = this.y - y;
    if (rise < SWIPE.dist || rise <= Math.abs(x - this.x)) return false;
    this.fired = true;
    return true;
  }
}

/** A right-half finger so far: a trick swipe, a camera drag, or not yet clear. */
export function classifySwipe(distPx: number, ms: number): 'trick' | 'look' | 'wait' {
  if (distPx >= SWIPE.dist && ms <= SWIPE.ms) return 'trick';
  if (ms > SWIPE.ms) return 'look';
  return 'wait';
}

/** Stick flick thresholds: from near the centre to near full lock, fast. */
export const FLICK = {
  /** Under this share of full lock the stick counts as resting. */
  rest: 0.35,
  /** It has to reach this far... */
  full: 0.8,
  /** ...within this many seconds of leaving rest. */
  time: 0.16,
};

/**
 * Spots intentional stick flicks (a quick push from the centre to the
 * edge), as opposed to a slow carve. Works on any stick: the phone thumb
 * stick, a gamepad, or keys (which go to full lock at once). Allocation
 * free: `dir` is reused, read it before the next call.
 */
export class FlickDetector {
  readonly dir = { x: 0, y: 0 };
  private restT = 0;
  private armed = true;

  /** Feed the raw stick (x right, y down, -1..1) for this frame; true when a flick happened. */
  feed(x: number, y: number, dt: number): boolean {
    const m = Math.hypot(x, y);
    if (m < FLICK.rest) {
      this.restT = 0;
      this.armed = true;
      return false;
    }
    this.restT += dt;
    if (this.armed && m >= FLICK.full) {
      this.armed = false;
      if (this.restT <= FLICK.time + 1e-6) {
        this.dir.x = x / m;
        this.dir.y = y / m;
        return true;
      }
    }
    return false;
  }

  reset(armed = true) {
    this.restT = 0;
    this.armed = armed;
  }
}
