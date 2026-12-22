/**
 * Small natural differences between crashes and landings. Pose only: nothing
 * here moves the rider. The cause picks the side and the weight, and the rest
 * comes from the numbers of the crash itself, so the same ride always looks
 * the same and two different crashes do not.
 */
export type RideOff = 'shake' | 'steeze' | 'groggy' | 'brush';

/** -1..1, fixed by the seed and the slot. */
export function vary(seed: number, slot: number) {
  const x = Math.sin(seed * 12.9898 + slot * 78.233) * 43758.5453;
  return 2 * (x - Math.floor(x)) - 1;
}

/** Seconds of the loose pose after getting back on the board: in, start to fade, gone. */
export const RIDE_OFF = { in: 0.16, hold: 0.5, out: 1.05 } as const;
