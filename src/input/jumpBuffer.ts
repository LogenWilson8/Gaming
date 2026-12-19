/**
 * Makes sure a jump tap reaches the physics.
 *
 * The jump button is read once per rendered frame, and physics steps at a
 * fixed 60 Hz. On a fast screen (120 Hz) some frames run no physics step, and
 * a quick tap can start and end inside one of those gaps, or inside a
 * single frame. The physics then never sees the button down, so the ollie
 * is lost. This buffer remembers that a press happened and holds "jump"
 * down for exactly one physics step, so the release on the next step pops a
 * light ollie. It never invents a press: no press, no jump.
 */
export class JumpBuffer {
  private pending = false;

  /** Call on every press (key down, touch down, pad button down). */
  press() {
    this.pending = true;
  }

  /** Forget a buffered press (paused, menus, the drop-in latch). */
  clear() {
    this.pending = false;
  }

  /** The jump state to give one physics step, given the live button state. */
  step(held: boolean): boolean {
    const jump = held || this.pending;
    // A press counts once: once a step has seen the button down, the buffer
    // is spent (holding keeps it down through `held`).
    if (jump) this.pending = false;
    return jump;
  }
}
