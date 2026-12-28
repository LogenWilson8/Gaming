/** A sliding edge catch still uses the original friction and steering.
 * Seconds after first contact, including the short settle on the board. */
export const SLIDE = {
  turn: 0.49, push: 1.12, land: 1.6, finish: 1.82,
  minSpeed: 9, flipTilt: 0.35, mu: 0.075, steerG: 0.28,
  powder: [250, 100], lipAhead: 2.6,
} as const;
