/**
 * The phone's right-hand touch zone (the whole right side of the screen,
 * except the drift button), as plain logic with no DOM so the controls lab
 * can test it.
 *
 *  - Hold on the snow: the jump loads (the rider's charge, up to CHARGE_MAX s).
 *    Let go to pop. A tap is a small jump; a full hold is the biggest.
 *  - Hold in the air: a grab. The stick picks which grab while you hold.
 *
 * The zone only tracks whether a finger is down; the rider decides what
 * the hold means from whether it is on the snow or in the air.
 */
export class JumpZone {
  /** A finger is on the zone. */
  held = false;

  /** A finger went down. */
  press() {
    this.held = true;
  }

  /** The finger lifted (or was cancelled). */
  release() {
    this.held = false;
  }

  /** Jump input for the rider: held (the rider loads it on snow and pops on release). */
  get jump() {
    return this.held;
  }

  /** Grab input for the rider: held (it only grabs in the air). */
  get grab() {
    return this.held;
  }
}
