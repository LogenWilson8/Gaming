/** Grounded wipeout timeline, seconds from first snow contact. Distances in metres. */
export const WIPEOUT = {
  // The loose roll reaches a planted glove before the deck settles.
  packSpeed: 15.5, packDepth: 0.05, packDistance: 2.5, packTurn: 2.45, downhill: 0.06, righting: 0.72,
  wrist: 0.075, full: 0.78, burst: 1.76, crest: 1.93, slap: 2.68, finish: 2.84,
  quickRate: 1.45, minNormal: 0.55, maxGap: 0.16,
  // A solid ball rolling without slipping gets 5/7 of gravity's pull down the slope.
  gravityShare: 5 / 7, gather: 0.15, cover: 0.68, radius: 1.23,
  rollDrag: 0.075,
  // Stick steering: sideways grip in g, the tightest turn (rad/s) and how quickly the ball answers (1/s).
  steerG: 0.55, steerRate: 0.6, steerEase: 5,
  // Kicker lips: earliest burst (s, the shell is half grown), slowest burst (m/s), how near the lip counts (m), how far past it a ramp's steep back can still fool the ground check (m), arms-wide hold and fade (s).
  lipFrom: 0.4, lipSpeed: 6, lipReach: 1.2, lipBack: 2.2, lipArms: 0.42, lipFade: 0.85, lipTwist: 1.05, lipCarry: 0.5, launchSpeed: 2.2,
  exitSpring: 24,
  burstSpeed: 4.2, slapSpeed: 2.6, powderCarry: 0.85, trailRate: 32,
} as const;
