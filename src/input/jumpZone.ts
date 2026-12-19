/**
 * The phone's right-thumb jump and grab zone, as plain logic (no DOM) so the
 * controls lab can test it.
 *
 *  - On the snow: a swipe up (a deliberate push of JUMP_ZONE.swipeUp px within
 *    JUMP_ZONE.swipeWindow s) starts the jump. Holding after the swipe loads the
 *    ollie (the rider's charge). Letting go pops it. A quick swipe and release
 *    is a small ollie.
 *  - Holding the zone on the snow without a swipe for JUMP_ZONE.bombAfter s
 *    goes into bomb mode (tuck for speed). A tap does nothing.
 *  - In the air, holding the zone is a grab.
 *
 * Only the zone's own pointer is tracked; the drift button sits inside the
 * zone's box and stops its own pointer events, so it never starts a jump.
 */
export const JUMP_ZONE = {
  /** px the finger must travel up to count as a swipe. */
  swipeUp: 36,
  /** s the swipe may take (measured back from now). */
  swipeWindow: 0.4,
  /** s held without swiping on snow before bomb mode starts. */
  bombAfter: 0.3,
};

export class JumpZone {
  /** A finger is on the zone. */
  held = false;
  /** The finger swiped up this press: the jump is armed. */
  swiped = false;
  /** Seconds since the press. */
  private heldT = 0;
  /** Recent finger heights (y, t) for the swipe window. */
  private ys: { y: number; t: number }[] = [];
  private t = 0;

  /** A finger went down at y. */
  press(y: number) {
    this.held = true;
    this.swiped = false;
    this.heldT = 0;
    this.ys.length = 0;
    this.ys.push({ y, t: this.t });
  }

  /**
   * The finger moved to y. Returns true on the frame it swipes up (so the
   * caller can buffer the jump press).
   */
  move(y: number): boolean {
    if (!this.held || this.swiped) return false;
    this.ys.push({ y, t: this.t });
    // Keep the last sample at or before the window's start, so the rise is
    // measured over at most swipeWindow seconds, however long the finger was still.
    while (this.ys.length > 2 && this.ys[1].t <= this.t - JUMP_ZONE.swipeWindow) this.ys.shift();
    const first = this.ys[0];
    if (first.y - y >= JUMP_ZONE.swipeUp) {
      this.swiped = true;
      return true;
    }
    return false;
  }

  /** Advance the zone's clock by dt seconds (once per rendered frame). */
  update(dt: number) {
    this.t += dt;
    if (this.held) this.heldT += dt;
  }

  /** The finger lifted (or was cancelled). */
  release() {
    this.held = false;
    this.swiped = false;
    this.heldT = 0;
    this.ys.length = 0;
  }

  /** Jump input for the rider: held after a swipe. */
  get jump() {
    return this.held && this.swiped;
  }

  /** Bomb mode on snow: held without a swipe long enough. */
  get bomb() {
    return this.held && !this.swiped && this.heldT >= JUMP_ZONE.bombAfter;
  }

  /** Grab in the air: any hold of the zone. */
  get grab() {
    return this.held;
  }
}
