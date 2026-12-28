import { MathUtils, type Vector3 } from 'three';
import type { BodyDrive } from './bodyMotion';
import type { PoseParams } from './riderModel';

const step = MathUtils.smoothstep;
const mix = MathUtils.lerp;

/**
 * Pressure changes between turns. The eyes pick a line, weight passes
 * between the feet, then the free hands drift into balance. No changes
 * to the board, bindings, steering, collision or trick clock.
 */
export class RideLine {
  weight = 0;
  flex = 0;
  turn = 0;
  reach = 0;
  float = 0;
  look = 0;
  nod = 0;
  response = 0;
  private phase = 0;
  private count = 0;
  private from = 0;
  private to = 0.82;
  private duration = 1.25;
  private side = 0;
  private bed = 0;
  private sampleIn = 0;
  private amount = 0;
  private outcome = 0;

  reset() {
    this.weight = this.flex = this.turn = this.reach = this.float = this.look = 0;
    this.nod = this.response = this.phase = this.count = this.from = 0;
    this.amount = this.side = this.bed = this.sampleIn = this.outcome = 0;
    this.to = 0.82;
    this.duration = 1.25;
  }

  /** A separate ride-out accent. Let the existing landing absorb the hit first. */
  landing(cleanTrick: boolean, sketchy: boolean, impact: number) {
    this.outcome = (sketchy ? -1 : cleanTrick ? 1 : 0) * (0.55 + 0.45 * step(impact, 2, 9));
  }

  update(dt: number, d: BodyDrive, p: PoseParams, riding: boolean, steer: number,
    age: number, sample?: () => number) {
    if (dt <= 0) return;
    const occupied = Math.max(p.grabAmount, p.load, p.plant, p.touch, p.cross, p.seat,
      p.flail, p.spread, Math.abs(p.bomb), Math.abs(p.tip), Math.abs(p.tweakPitch) * 3, d.brake);
    const free = riding ? step(d.speed, 0.16, 0.33) * (1 - step(occupied, 0.02, 0.42)) : 0;
    const target = free * step(age, 0.53, 1.03);
    const edge = Math.abs(d.turn);
    this.amount = mix(this.amount, target, 1 - Math.exp(-(target < this.amount ? 17 : 4.4) * dt));
    if (!riding) this.outcome = this.sampleIn = this.bed = 0;
    else if (target > 0 && (this.sampleIn -= dt) <= 0) {
      this.bed = sample?.() ?? 0;
      this.sampleIn = 0.12;
    }
    // Travel and edge pressure change the duration of each transfer. A
    // reproducible sequence leaves the random stream for terrain and bails alone.
    this.phase += dt * target * (0.58 + d.speed + 0.31 * edge) / this.duration;
    if (this.phase >= 1) {
      this.phase -= 1;
      this.from = this.to;
      const n = ++this.count;
      this.to = (n % 2 ? -1 : 1) * (0.74 + 0.24 * Math.sin(n * 2.32));
      this.duration = 1.56 + 0.47 * Math.sin(1.79 * n + 0.8);
    }
    const arc = mix(this.from, this.to, step(this.phase, 0.03, 0.9));
    const w = this.amount;
    const pressure = arc * (1 - 0.72 * edge);
    const aim = MathUtils.clamp(1.85 * steer, -1, 1);
    const intent = d.lead * aim;
    // Entering soft snow moves the seat back and frees the front hand.
    // Don't stamp a new pose on every change of snow depth.
    this.float = mix(this.float, w * this.bed, 1 - Math.exp(-(riding ? 3.4 : 19) * dt));
    this.side = mix(this.side, w * d.turn, 1 - Math.exp(-5 * dt));
    const release = this.side - w * d.turn;
    const tail = this.outcome * step(age, 0.74, 1.24) * (1 - step(age, 1.28, 2.04)) * w;
    this.response = tail;
    this.weight = w * (0.062 * pressure + 0.02 * intent) - 0.067 * this.float - 0.03 * release;
    this.flex = w * (0.064 - 0.15 * pressure) + 0.074 * this.float - 0.09 * tail;
    this.turn = w * (-0.19 * pressure - 0.1 * intent) - 0.09 * this.float - 0.1 * tail;
    this.reach = w * (0.44 + 0.45 * pressure + 0.19 * edge) + 0.32 * this.float + 0.22 * tail;
    this.look = mix(this.look, w * (-0.31 * aim + d.lead * (0.19 * pressure - 0.12 * release)),
      1 - Math.exp(-(riding ? 12 : 21) * dt));
    this.nod = 0.078 * w * pressure - 0.11 * tail - 0.055 * this.float;
  }

  /** Offsets in the pelvis frame, before arm length and wrist constraints. */
  balance(hand: Vector3, lead: number, sign: number) {
    const trail = 1 - lead, open = this.reach, back = this.amount - open;
    hand.x += lead * (0.13 * open + 0.04 * this.float) + trail * (0.083 * back + 0.025 * this.float);
    hand.y += lead * (0.19 * open - 0.048 * back) + trail * (0.15 * back + 0.095 * this.float)
      + 0.085 * this.side * (lead - trail) + 0.06 * Math.abs(this.response);
    hand.z += sign * (lead * (0.19 * open + 0.04 * this.float)
      + trail * (0.14 * back + 0.13 * this.float + 0.07 * Math.abs(this.response)));
  }
}
