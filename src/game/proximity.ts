import { CLOSE_TRICK as C } from '../config/tuning';
import type { CloseKind } from './closeTrick';

/** One continuous approach and exit. A clock belongs to one collider.
 * Keep only the strongest confirmed passage until touchdown. */
export class Proximity {
  ticks = 0;
  weight = 0;
  kind: CloseKind = 'snow';
  bestTicks = 0;
  best = 0;
  bestKind: CloseKind = 'snow';
  private id = -1;
  private high = -Infinity;
  private low = Infinity;

  reset() {
    this.best = this.bestTicks = 0;
    this.end();
  }

  private end() {
    this.weight = this.ticks = 0;
    this.high = -Infinity;
    this.low = Infinity;
    this.id = -1;
  }

  sample(gap: number, kind: CloseKind, id: number, active: boolean) {
    // No nearby collider means a measured exit. A different one proves nothing.
    if (this.id >= 0 && id >= 0 && this.id !== id) this.end();
    if (gap < C.touch) return this.reset();
    const inside = active && id >= 0 && gap <= (kind === 'snow' ? C.cameraGap : 1.5);
    if (inside && (this.ticks || gap + C.turn < this.high)) {
      this.kind = kind;
      this.low = Math.min(this.low, gap);
      this.ticks++;
      // Each 25 cm closer doubles that step's contribution, never the whole pass.
      this.weight += 2 ** (-gap / 0.25);
    }
    if (this.ticks >= 3 && gap > this.low + C.turn && this.weight > this.best) {
      this.best = this.weight;
      this.bestTicks = this.ticks;
      this.bestKind = this.kind;
    }
    if (!inside && this.ticks) this.end();
    if (!this.ticks) this.high = Math.max(this.high, gap);
    this.id = id;
  }
}
