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
    [-0.64, 0.18, -0.91], [0.35, 0.05, 0.34], [0.11, -0.05, 0.1]),
  'Melon': shape(
    [-0.255, 0.466, 0.066], [-0.18, 0.06, -0.68], [0.073, 0.87, 0.01], [0.07, -0.24, 0.09],
    [0.71, -0.88, -0.38], [-0.27, 0.04, -0.43], [-0.16, -0.4, 0.13]),
  'Method': shape(
    [-0.61, 0.69, -0.01], [-0.28, 0.88, -1.26], [0.04, 0.91, 0.015], [0.14, -0.25, 0.08],
    [0.44, -0.83, -0.14], [0.48, 0.11, -0.25], [-0.35, -0.71, 0.32]),
  'Nose grab': shape(
    [0.105, 0.35, 0.015], [-0.48, 0.48, 0.085], [-0.045, 0.84, 0.065], [0.09, 0.03, 0],
    [0.66, 0.52, -0.4], [-0.15, -0.12, -0.5], [0.04, 0.22, 0.32]),
  'Tail grab': shape(
    [0.24, 0.24, -0.03], [0.41, 0.53, -0.21], [-0.055, 0.875, -0.035], [-0.15, 0.15, 0],
    [-0.55, 0.37, -0.37], [0.32, 0.24, 0.34], [0.13, 0.34, -0.22]),
  'Stalefish': shape(
    [0.23, 0.45, -0.08], [0.14, -0.35, -0.32], [-0.062, 0.81, 0], [-0.09, -0.1, 0],
    [-0.72, 0.65, -0.74], [0.23, 0.13, 0.42], [0.1, 0.06, -0.15]),
};

export class GrabShape {
  readonly deck = new Vector3();
  readonly tweak = new Vector3();
  readonly seat = new Vector3();
  readonly hips = new Vector3();
  readonly chest = new Vector3();
  readonly free = new Vector3();
  readonly knee = new Vector3();
  private readonly scratch = new Vector3();
  private held = 0;
  private last = 0;

  // A long Melon kicks the board up behind the hips. Freeze that tweak
  // through release so a short release cannot scrub backwards through it.
  update(name: GrabName | null, amount: number, dt: number) {
    if (name !== 'Melon' || !amount) this.held = 0;
    else if (amount >= this.last && amount > 0.99) this.held += dt;
    this.last = amount;
    if (!name || !amount) return;
    const start = lines[name], end = lines.Method;
    const w = MathUtils.smoothstep(this.held, 0.19, 0.49);
    this.deck.fromArray(start.deck).lerp(this.scratch.fromArray(end.deck), w);
    this.tweak.fromArray(start.tweak).lerp(this.scratch.fromArray(end.tweak), w);
    this.seat.fromArray(start.seat).lerp(this.scratch.fromArray(end.seat), w);
    this.hips.fromArray(start.hips).lerp(this.scratch.fromArray(end.hips), w);
    this.chest.fromArray(start.chest).lerp(this.scratch.fromArray(end.chest), w);
    this.free.fromArray(start.free).lerp(this.scratch.fromArray(end.free), w);
    this.knee.fromArray(start.knee).lerp(this.scratch.fromArray(end.knee), w);
  }
}
