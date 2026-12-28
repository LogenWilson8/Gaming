import { MathUtils, Vector3 } from 'three';
import type { GrabName } from './riderModel';

type XYZ = [number, number, number];
function shape(deck: XYZ, tweak: XYZ, seat: XYZ, hips: XYZ, chest: XYZ, free: XYZ, knee: XYZ) {
  return { deck, tweak, seat, hips, chest, free, knee };
}

// Each target is a whole body at full contact. Board and seat are in metres
// from the board's resting centre. Chest is relative to hips. Free hand is
// a shoulder offset in rider space, knee biases the two leg bend directions.
const lines = {
  'Indy': shape(
    [0.23, 0.45, -0.015], [-0.08, 0.16, 0.46], [-0.065, 0.8, 0.03], [-0.08, -0.16, 0.02],
    [-0.64, 0.18, -0.91], [0.22, -0.15, 0.44], [0.11, -0.05, 0.1]),
  // Both mitts on the toe edge. Lift the nose, drive the back knee out
  // and roll the waist of the board up to the folded chest.
  'Double': shape(
    [0.254, 0.51, 0.158], [-0.303, 0.495, 0.764], [-0.074, 0.814, -0.042], [-0.2, 0.056, -0.18],
    [-0.311, 0.181, -1.176], [0.35, 0.05, 0.34], [-0.62, 0.469, -0.287]),
  'Melon': shape(
    [-0.255, 0.466, 0.066], [-0.18, 0.06, -0.68], [0.073, 0.87, 0.01], [0.07, -0.24, 0.09],
    [0.71, -0.88, -0.38], [-0.20, -0.14, -0.47], [-0.16, -0.4, 0.13]),
  'Method': shape(
    [-0.61, 0.69, -0.01], [-0.28, 0.88, -1.26], [0.04, 0.91, 0.015], [0.14, -0.25, 0.08],
    [0.44, -0.83, -0.14], [0.46, -0.065, -0.335], [-0.35, -0.71, 0.32]),
  'Nose grab': shape(
    [0.105, 0.35, 0.015], [-0.48, 0.48, 0.085], [-0.045, 0.84, 0.065], [0.09, 0.03, 0],
    [0.66, 0.52, -0.4], [-0.24, -0.19, -0.45], [0.04, 0.22, 0.32]),
  'Tail grab': shape(
    [0.24, 0.24, -0.03], [0.41, 0.53, -0.21], [-0.055, 0.875, -0.035], [-0.15, 0.15, 0],
    [-0.55, 0.37, -0.37], [0.285, -0.055, 0.46], [0.13, 0.34, -0.22]),
  'Stalefish': shape(
    [0.23, 0.45, -0.08], [0.14, -0.35, -0.32], [-0.062, 0.81, 0], [-0.09, -0.1, 0],
    [-0.72, 0.65, -0.74], [0.32, -0.09, 0.405], [0.1, 0.06, -0.15]),
};

class Shape {
  chin = 0;
  readonly deck = new Vector3();
  readonly tweak = new Vector3();
  readonly seat = new Vector3();
  readonly hips = new Vector3();
  readonly chest = new Vector3();
  readonly free = new Vector3();
  readonly knee = new Vector3();
  copy(source: Shape) {
    this.chin = source.chin;
    this.deck.copy(source.deck);
    this.tweak.copy(source.tweak);
    this.seat.copy(source.seat);
    this.hips.copy(source.hips);
    this.chest.copy(source.chest);
    this.free.copy(source.free);
    this.knee.copy(source.knee);
  }
}

export class GrabShape extends Shape {
  private readonly scratch = new Vector3();
  private readonly release = new Shape();
  private peak = 0;
  private progress = 0;
  private opening = false;
  weight = 0;
  lift = 0;
  private held = 0;
  private last = 0;

  reset() {
    this.held = this.last = this.peak = this.weight = this.progress = this.lift = 0;
    this.opening = false;
  }

  // A long Melon kicks the board up behind the hips. Freeze that tweak
  // through release so a short release cannot scrub backwards through it.
  update(name: GrabName | null, amount: number, dt: number, second: number, room: number, changingGrip: boolean) {
    // The wrist opens on the real grip clock. Let the board and shoulders
    // finish the arc together, shortening it as the landing comes up.
    if (amount < this.last && !this.opening) {
      this.release.copy(this);
      this.peak = this.weight;
      this.progress = 0;
      this.opening = true;
    }
    if (amount > this.last) this.opening = false;
    if (this.peak) this.progress += dt / (changingGrip ? 0.215 : 0.34);
    if (!room || amount === 1 || this.progress >= 1) this.peak = 0;
    const tail = this.peak * (1 - MathUtils.smoothstep(this.progress, 0, 1)) * room;
    // On a change of grip, crossfade from the outgoing pose without
    // passing through neutral. The new grip always reaches its full pose.
    const carry = this.opening ? Math.max(0, tail - amount) : tail * (1 - amount);
    this.weight = amount + carry;
    const arc = this.weight * (1 - this.weight);
    this.lift = this.weight + arc * (this.opening ? -0.24 : 0.41);
    if (name !== 'Melon' || !amount) this.held = 0;
    else if (amount >= this.last && amount > 0.99) this.held += dt;
    this.last = amount;
    if (!name || !amount) {
      if (carry) this.copy(this.release);
      return;
    }
    this.chin = 0.53 * second;
    const start = lines[name], end = second ? lines.Double : lines.Method;
    const w = second || MathUtils.smoothstep(this.held, 0.19, 0.49);
    this.deck.fromArray(start.deck).lerp(this.scratch.fromArray(end.deck), w);
    this.tweak.fromArray(start.tweak).lerp(this.scratch.fromArray(end.tweak), w);
    this.seat.fromArray(start.seat).lerp(this.scratch.fromArray(end.seat), w);
    this.hips.fromArray(start.hips).lerp(this.scratch.fromArray(end.hips), w);
    this.chest.fromArray(start.chest).lerp(this.scratch.fromArray(end.chest), w);
    this.free.fromArray(start.free).lerp(this.scratch.fromArray(end.free), w);
    this.knee.fromArray(start.knee).lerp(this.scratch.fromArray(end.knee), w);
    if (carry) {
      const part = carry / this.weight;
      this.chin += (this.release.chin - this.chin) * part;
      this.deck.lerp(this.release.deck, part);
      this.tweak.lerp(this.release.tweak, part);
      this.seat.lerp(this.release.seat, part);
      this.hips.lerp(this.release.hips, part);
      this.chest.lerp(this.release.chest, part);
      this.free.lerp(this.release.free, part);
      this.knee.lerp(this.release.knee, part);
    }
  }
}
