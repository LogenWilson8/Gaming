/**
 * The ACTION thumbstick (right thumb, phone). One control, and what it does
 * depends on where the rider is:
 *
 *   on snow   hold: a loose slide, the left stick steers. Both sticks pushed
 *             in or out: a butter, round the way the left stick points.
 *   in the air   hold: a grab. The thumb's direction picks it.
 *
 * A press belongs to where it began. Held from the snow into the air it only
 * grabs once the thumb has been centred and then picks a direction; held from
 * a grab down to the snow it does nothing until it is let go. So riding over
 * a lip or landing never starts a trick by itself.
 *
 * Kept free of the DOM so the controls lab can test it.
 */
export type Where = 'snow' | 'air' | 'metal' | 'off';
export type GrabPick = 'indy' | 'nose' | 'tail' | 'melon' | 'stale' | 'double';
/** What the control offers right now, for its icon: a held press that is used up is 'spent'. */
export type ActionMode = 'drift' | 'grab' | 'spent';

export const ACTION = {
  /** Share of the thumb's travel that counts as a choice, and where a choice ends. */
  pick: 0.5,
  hold: 0.32,
  /** The left stick's side of a butter: as far over as DRIFT's old butter needed. */
  steer: 0.5,
  steerHold: 0.3,
  /** s off the snow before it counts as a jump. Bumps are shorter. */
  airborne: 0.12,
  /** s a press waits for a direction before it is an Indy, so a push straight to Nose is only a Nose. */
  settle: 0.08,
  /** A press this short (s) before landing was meant for the snow. */
  early: 0.25,
  /** Milliseconds on the pointer clock, so even a tap between frames counts. */
  tap: 155,
  repeat: 260,
};

export class ActionStick {
  held = false;
  /** The thumb from where it touched down, x right and y down, share of its travel (clamped to 1). */
  x = 0;
  y = 0;
  drift = false;
  /** Board turning on the snow: +1 right, -1 left, 0 none. */
  butter = 0;
  /** The grab being held, or null. */
  pick: GrabPick | null = null;
  mode: ActionMode = 'drift';

  private home: Where = 'snow';
  private fresh = false;
  private age = 0;
  private airT = 0;
  /** The two sticks have been out of a butter since the last jump or rail, so one never starts by landing. */
  private armed = false;
  /** Carried into the air: the thumb has been centred since. */
  private centred = false;
  private dir: GrabPick = 'indy';

  private tapStart = -1;
  private tapUntil = -1;
  private double = false;

  start(where: Where, time: number) {
    const pair = where === 'air' && time <= this.tapUntil;
    this.end();
    this.double = pair;
    if (where === 'air' && !pair) this.tapStart = time;
    this.held = this.fresh = true;
  }

  move(x: number, y: number) {
    const len = Math.hypot(x, y);
    if (len > ACTION.hold) this.tapStart = -1;
    this.x = len > 1 ? x / len : x;
    this.y = len > 1 ? y / len : y;
  }

  end(upTime?: number) {
    this.tapUntil = upTime !== undefined && this.tapStart >= 0 && upTime - this.tapStart <= ACTION.tap
      ? upTime + ACTION.repeat : -1;
    this.tapStart = -1;
    this.double = false;
    this.held = this.fresh = this.drift = this.armed = this.centred = false;
    this.x = this.y = this.butter = this.age = 0;
    this.pick = null;
    this.dir = 'indy';
  }

  /** Once per frame. `side`: the left stick, or A and D, -1 to 1. */
  update(dt: number, where: Where, side: number) {
    this.airT = where === 'air' ? this.airT + dt : 0;
    if (where !== 'air') this.tapStart = this.tapUntil = -1;
    const flying = this.airT > ACTION.airborne;
    this.drift = false;
    this.pick = null;
    if (!this.held) {
      this.butter = 0;
      this.mode = flying ? 'grab' : where === 'snow' || where === 'air' ? 'drift' : 'spent';
      return;
    }
    if (this.fresh) { this.fresh = false; this.home = where; this.armed = where === 'snow'; }
    this.age += dt;
    // A press just before touching down, with no grab chosen, was meant for the snow.
    if (where === 'snow' && this.home === 'air') this.home = !this.double && this.age < ACTION.early && this.dir === 'indy' ? 'snow' : 'off';
    if (where === 'off' || (where === 'metal' && this.home === 'air')) this.home = 'off';

    if (where !== 'air') this.double = false;
    if (flying) {
      this.butter = 0;
      this.armed = false;
      this.choose();
      if (this.home === 'air') {
        if (this.double && this.dir === 'indy') this.pick = 'double';
        else if (this.dir !== 'indy' || this.age > ACTION.settle) this.pick = this.dir;
      } else if (this.home !== 'off') {
        if (this.dir === 'indy') this.centred = true;
        else if (this.centred) { this.home = 'air'; this.pick = this.dir; }
      }
      this.mode = this.home === 'off' ? 'spent' : 'grab';
      return;
    }
    this.centred = false;
    this.dir = 'indy';
    if (this.home !== 'snow' || where === 'metal') {
      this.butter = 0;
      this.armed = false;
      this.mode = this.home === 'air' ? 'grab' : 'spent';
      return;
    }
    this.mode = 'drift';
    this.drift = true;
    // A butter: both sticks well over, against each other. One stick alone is only a slide.
    const over = Math.abs(this.x), level = over > Math.abs(this.y);
    const apart = this.x * side < 0;
    if (!apart || over < ACTION.hold || Math.abs(side) < ACTION.steerHold) {
      this.butter = 0;
      this.armed = true;
    } else if (this.armed && level && over > ACTION.pick && Math.abs(side) > ACTION.steer) this.butter = Math.sign(side);
    // Both thumbs crossed over but not far enough yet for the other way.
    else if (this.butter && Math.sign(side) !== this.butter) this.butter = 0;
  }

  /** The direction under the thumb. It has to lead clearly to take over from the one that is held. */
  private choose() {
    const ax = Math.abs(this.x), ay = Math.abs(this.y);
    const sideways = this.dir === 'melon' || this.dir === 'stale', upright = this.dir === 'nose' || this.dir === 'tail';
    if (Math.max(ax, ay) < (this.dir === 'indy' ? ACTION.pick : ACTION.hold)) { this.dir = 'indy'; return; }
    if (sideways ? ax * 1.3 > ay : !upright && ax > ay) this.dir = this.x > 0 ? 'melon' : 'stale';
    else if (upright && ax > ay * 1.3) this.dir = this.x > 0 ? 'melon' : 'stale';
    else this.dir = this.y < 0 ? 'nose' : 'tail';
  }
}
