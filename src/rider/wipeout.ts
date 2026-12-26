/** Grounded wipeout timeline, seconds from first snow contact. Distances in metres. */
export const WIPEOUT = {
  tuckTime: 0.27, swell: 1.33, breach: 1.53, burst: 1.66, crest: 1.87, slap: 2.14, finish: 2.5,
  // Visual only. Allow more of the tumble to show through the gathering snow.
  packSpeed: 7, packed: 0.96,
  quickRate: 1.45, minNormal: 0.55, maxGap: 0.16,
  // A solid ball rolling without slipping gets 5/7 of gravity's pull down the slope.
  gravityShare: 5 / 7, gather: 0.15, cover: 0.68, radius: 1.04, squash: 0.17,
  rollDrag: 0.075, rollPop: 0.17, rollTilt: 0.42,
  // Stick steering: sideways grip in g, the tightest turn (rad/s) and how quickly the ball answers (1/s).
  steerG: 0.55, steerRate: 0.6, steerEase: 5,
  // Tumble out onto the board: the most the last roll can turn (rad).
  tumbleMax: 3.6, tumbleTuck: 0.62,
  // Kicker lips: earliest burst (s, the shell is half grown), slowest burst (m/s), how near the lip counts (m), how far past it a ramp's steep back can still fool the ground check (m), arms-wide hold and fade (s).
  lipFrom: 0.4, lipSpeed: 6, lipReach: 1.2, lipBack: 2.2, lipArms: 0.42, lipFade: 0.85, lipTwist: 1.05, lipCarry: 0.5, launchSpeed: 2.2,
  pop: 0.39, extraPop: 0.17, exitPitch: -0.16, exitRoll: 0.12, slapBend: 0.94,
  exitSpread: 0.92, exitTwist: 0.23, exitCrouch: 0.62, exitSpring: 24,
  burstSpeed: 4.2, slapSpeed: 2.6, powderCarry: 0.85, trailRate: 32,
} as const;
