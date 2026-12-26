import { CLOSE_TRICK as C } from '../config/tuning';
import type { CloseKind } from './closeTrick';

/** One uninterrupted, approaching and then receding pass. The best one
 * survives until landing. No points for stitching separate encounters. */
export class Proximity {
  ticks = 0;
  bestTicks = 0;
  bestKind: CloseKind = 'snow';
  best = 0;
  private target = -1;
  private high = -Infinity;
  private low = Infinity;
  private weight = 0;
  private kind: CloseKind = 'snow';

  reset() {
    this.best = this.bestTicks = 0;
    this.end();
  }

  private end() {
    this.ticks = this.weight = 0;
    this.target = -1;
    this.high = -Infinity;
    this.low = Infinity;
  }

  sample(gap: number, kind: CloseKind, id: number, active: boolean) {
    const limit = kind === 'snow' ? 0.9 : 1.5;
    // A second collider must never complete a pass around the first.
    if (this.target !== id && id !== -1 && this.target !== -1) this.end();
    const inside = active && gap >= C.touch && gap <= limit;
    if (inside && (this.ticks || gap + C.turn < this.high)) {
      this.target = id;
      this.kind = kind;
      this.low = Math.min(this.low, gap);
      this.ticks++;
      // Integrate only the actual close samples. Each 25 cm closer doubles
      // that sample's value. A single lucky frame cannot boost the whole pass.
      this.weight += Math.pow(2, -gap / 0.25);
    }
    if (gap > this.low + C.turn && this.ticks >= 3 && this.weight > this.best) {
      this.best = this.weight;
      this.bestTicks = this.ticks;
      this.bestKind = this.kind;
    }
    if (!inside && this.ticks) this.end();
    if (!this.ticks) this.high = Math.max(this.high, gap);
  }

  // A soft ceiling at twice the trick's eligible value, before repeat decay.
  get bonus() { return 1 - Math.exp(-this.best / 8); }
}
