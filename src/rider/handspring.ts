/**
 * Fast snow crashes without a flip: slide head first on the belly or the back,
 * plant both hands, spring over them and land on the board.
 * Seconds from first snow contact, metres above the snow, radians.
 */
export const HANDSPRING = {
  // Down on the snow, first turn of the hips, hands take the weight, hands leave, board lands, back in control.
  down: 0.3, turn: 0.82, plant: 0.94, push: 1.12, land: 1.6, finish: 1.82,
  // Slowest slide that carries a handspring over (m/s), and a tilt that counts as a failed flip (rad).
  minSpeed: 9, flipTilt: 0.35,
  // A body on packed snow against the board's 0.035, and what the stick can still turn (g).
  mu: 0.075, steerG: 0.28,
  // Height of the body's axis lying down and of the shoulders at full push, and of the wrists sliding and planted.
  lie: 0.185, reach: 0.36, wrist: { belly: [0.05, 0.12], back: [0.02, 0.05] },
  // Hips to shoulders, and the ankles' ride height standing (the rider's centre to the snow).
  shoulder: 0.68, stand: 0.85,
  // Powder per second off the sliding body: desktop, phone.
  powder: [250, 100],
  // Skip the slide when a kicker lip is this close (s): the snowball can burst off it.
  lipAhead: 2.6,
} as const;

const S = HANDSPRING;
const smooth = (x: number, a: number, b: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Forward turn of the whole body: 0 standing, 90° head first on the snow, 180° over the hands, 360° on the board. */
export function springAngle(t: number) {
  return Math.PI / 2 * (smooth(t, 0, S.down) + 3 * smooth(t, S.turn, S.land));
}

/** Height of the rider's centre above the snow. */
export function springHeight(t: number) {
  if (t >= S.land) return S.stand;
  const a = springAngle(t);
  // Topple over the caught edge, then lie on the snow.
  if (t < S.turn) return S.stand * Math.max(0, Math.cos(a)) + S.lie * Math.sin(a);
  if (t < S.push) return pushHeight(t);
  // Off the hands: free fall from the push to the landing.
  const T = S.land - S.push, s = t - S.push, from = pushHeight(S.push);
  return from + ((S.stand - from) / T + 4.905 * T) * s - 4.905 * s * s;
}

/** The hips swing over the shoulders while the arms push them up. */
function pushHeight(t: number) {
  const x = Math.min(1, Math.max(0, (t - S.turn) / (S.push - S.turn)));
  return S.lie + (S.reach - S.lie) * x * x * x - S.shoulder * Math.cos(springAngle(t));
}

/** 0..1 how much of the crossed board has been brought round to the line of travel. */
export const springTwist = (t: number) => smooth(t, S.push - 0.04, S.land - 0.03);
