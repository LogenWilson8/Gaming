/** Grounded wipeout timeline, seconds from first snow contact. Distances in metres. */
export const WIPEOUT = {
  plunge: 0.27, submerged: 1.03, swell: 1.33, breach: 1.53, burst: 1.66, crest: 1.87, slap: 2.14, finish: 2.5,
  quickRate: 1.45, minNormal: 0.55, maxGap: 0.16,
  initialSpin: 6.5, spinPerSpeed: 0.14, maxSpin: 9, tilt: 0.31, angularDrag: 9, slideDrag: 0.11, gravityShare: 0.38,
  // Sideways impacts pack into a rolling shell. Slow grazes sink instead.
  minRollSpeed: 5, gather: 0.15, cover: 0.68, radius: 1.04, squash: 0.17,
  rollDrag: 0.075, rollPop: 0.17, rollTilt: 0.42,
  depth: 2.25, chestDrop: 0.5, bob: 0.19, bobHz: 2.65, struggle: 0.16,
  swirlRate: 9, puffRate: 22, swellHeight: 0.21,
  pop: 0.39, extraPop: 0.17, exitPitch: -0.16, exitRoll: 0.12, slapBend: 0.94,
  exitSpread: 0.92, exitTwist: 0.23, exitCrouch: 0.62, exitSpring: 24,
  burstSpeed: 4.2, slapSpeed: 2.6, powderCarry: 0.85, trailRate: 32,
} as const;
