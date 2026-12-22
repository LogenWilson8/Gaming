/** What a solid obstacle is made of: a trunk or post, a flat wall, or a rock. */
export type SolidKind = 'tree' | 'wall' | 'rock';

/**
 * Hard hits on something unbreakable: flat against it, a dazed beat, flat on
 * the back in the snow, then a kip-up onto the board. Seconds from the hit,
 * metres, radians. The clock waits at `flat` until the body is on the ground.
 */
export const SPLAT = {
  // Pressed on until, start of the topple, flat on the back, legs start over, back in control.
  stick: 0.3, topple: 0.52, flat: 0.8, kip: 0.9, finish: 1.5,
  /** JUMP hurries the recovery by this much, as in the other wipeouts. */
  quickRate: 1.45,
  // How square a hit has to be (share of the speed that goes into the surface), and the steepest snow-like face.
  minSquare: 0.5, faceNormal: 0.5,
  // Forward speed a rock's leaning face has to take in one step to knock you down (m/s).
  rockStop: 3.5,
  // Backwards speed of the falling body (m/s), how fast it stops once down (1/s), slip down the surface in the air (m/s²).
  fallBack: 2.1, drag: 9, slip: 4,
  // Walking pace the kip-up leaves with (m/s).
  roll: 1.6,
  // Give up on the kip-up and just fall if there is still nothing to lie on after this long (s).
  maxWait: 2.5,
  // Cartoon squash: how thin and how much taller and wider the body gets.
  thin: 0.5, wide: 0.14,
  // Middle of the chest to the surface when pressed on, height of the body's axis lying down, and the ride height standing.
  chest: 0.17, lie: 0.185, stand: 0.85,
  // The heading the rider gets up on has to be clear for this far (m).
  clear: 3.5,
} as const;

/**
 * The few designated small trees that a fast, square hit can snap.
 * `speed` is the speed into the trunk (m/s). Measured on Alpine Park
 * (straight line, 25 starts, 3 glades): an upright rider reaches the glades at
 * 18.6 to 20.0 m/s in the middle case, a tucked one at 19.7 to 21.5. So 20 takes
 * a straight, committed run; carving, braking or a skid leaves the usual splat.
 */
export const SNAP = {
  speed: 20, square: 0.85,
  // Share of the speed into the trunk the rider keeps. The rest breaks the tree and goes with it.
  keep: 0.45,
  // Length of the surprised head shake (s). Only a pose: the controls work throughout.
  shake: 1.1,
} as const;

const P = SPLAT;
const smooth = (x: number, a: number, b: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const kipPart = (t: number) => Math.min(1, Math.max(0, (t - P.kip) / (P.finish - P.kip)));

/** Backwards lean of the body: 0 standing, 90° flat on the back, past that rolled up onto the shoulders. */
export function splatAngle(t: number) {
  const fall = Math.min(1, Math.max(0, (t - P.topple) / (P.flat - P.topple)));
  const k = kipPart(t);
  return Math.PI / 2 * fall * fall + 0.7 * smooth(k, 0, 0.3) - (Math.PI / 2 + 0.7) * smooth(k, 0.27, 0.86);
}

/** Height of the body's middle above the snow, once the feet or the back are on it. */
export function splatHeight(t: number) {
  if (t < P.kip) {
    const a = splatAngle(t);
    return P.stand * Math.max(0, Math.cos(a)) + P.lie * Math.sin(a);
  }
  const k = kipPart(t);
  const up = 0.48;
  return P.lie + up * smooth(k, 0, 0.3) + (P.stand - P.lie - up) * smooth(k, 0.27, 0.6)
    + 0.24 * Math.sin(Math.PI * Math.min(1, Math.max(0, (k - 0.38) / 0.5)));
}

/** 0..1 how flattened the body is: slams on in three frames, springs back out before the daze. */
export const splatSquash = (t: number) => smooth(t, 0, 0.05) * (1 - smooth(t, P.stick * 0.55, P.stick));
/** 0..1 how far the body is moved up against the surface. */
export const splatPress = (t: number) => smooth(t, 0, 0.05) * (1 - smooth(t, P.stick, P.topple));
/** 0..1 knees pulled over the chest, then whipped out. */
export const splatTuck = (t: number) => smooth(kipPart(t), 0, 0.26) * (1 - smooth(kipPart(t), 0.3, 0.5));
/** 0..1 how much of the turn from facing the obstacle to the way out is done. */
export const splatTwist = (t: number) => smooth(kipPart(t), 0.42, 0.9);
/** 0..1 knees taking the landing. */
export const splatLand = (t: number) => smooth(kipPart(t), 0.7, 0.88);
