/**
 * Falls you steer (private test, off in the public game). The stick turns a fall from
 * its first moment, holding ACTION curls Hunter into a snowball that rolls and grows
 * until it is let go, and any jump or drop throws him back into the air to ride out.
 */
export const LOOSE = {
  /** Sideways grip in g, the tightest turn (rad/s), how quickly the body answers (1/s) and when steering starts (s). */
  steerG: 1.25, steerRate: 1.9, steerEase: 10, steerFrom: 0.06, steerFull: 0.25,
  /** ACTION has to be held this long (s), so letting go of a grab as you crash does nothing. */
  settle: 0.18,
  /** Seconds on the snowball's own clock: it waits closed here while held, and opens from here. Too late to curl up after `last` on the fall's. */
  closed: 0.9, open: 1.62, last: 1.35,
  /** Slowest speed that keeps the ball rolling (m/s). */
  slow: 4,
  /** Growth of the ball per second held, and the most it grows. */
  grow: 0.16, most: 0.6,
  /** Leaving the snow: earliest (s), slowest at a kicker and at a natural drop (m/s), extra width at the lip (m), how fast the snow must fall away (m/s). */
  lipFrom: 0.12, lipSpeed: 4, dropSpeed: 7, wide: 1.2, away: 1.8,
  /** The camera follows a steered fall round this quickly (1/s). */
  camera: 2.4,
  /** The race's snowball power-up: how fast it drives itself (m/s) and gets there (m/s²), its growth and limit, and the pop out of it (m/s). */
  rollSpeed: 27, rollPush: 9, rollGrow: 0.8, rollMost: 0.9, rollPop: 5,
  /** How far the camera rises to see over it (m, for each time the size). */
  rollView: 2.4,
} as const;
