/**
 * SEND IT tuning: every number that shapes how the game feels, in one place.
 * Change values here and reload; no physics code needs to change.
 *
 *  FEEL    - board handling, air, landings, rails (used by src/rider/rider.ts)
 *  CAMERA  - chase camera framing and dynamic effects (src/camera/chaseCamera.ts)
 *  SCORING - trick points, combos, multipliers (src/game/scoring.ts)
 *  RUN     - the timed run: start, finish (src/game/run.ts)
 */

/** Tuning values for how the board feels. Kept together so they are easy to tweak. */
export const FEEL = {
  // Turning works like a real board: at a crawl you pivot it, at speed the
  // edge carves an arc, and an arc can only be as tight as the edge can grip.
  turnRateSlow: 2.4, // rad/s pivoting the board at a crawl
  carveG: 2.1, // hardest clean carve, in g (sideways force the edge can hold). Real pros ~1.5-2; a touch more keeps turns snappy like Shredders
  carveRadiusMin: 3, // m, tightest arc at low speed
  skidRadius: 0.5, // steer + brake: the turn tightens to this share of the carve radius but skids and scrubs speed
  // How the body shows a carve. Real riders turn with their legs: the board
  // goes hard on edge, hips drop inside the turn, the upper body stays fairly
  // upright over the board. Only a little of the turn is a whole-body tilt.
  bodyTilt: 0.4, // share of the physics lean angle the whole body tilts (1 = rigid bike-like lean)
  bodyTiltMax: 0.38, // rad (~22°)
  skidScrub: 0.7, // how much of the sideways slide a skid throws away (0 = none, 1 = all)
  gripSlow: 11, // how fast sideways slip is removed on a fully engaged edge, per second
  gripFast: 6.5,
  gripFlat: 3.2, // flat-based board drifts a little
  edgeRate: 9, // how quickly the board rolls onto its edge (per second)
  gripBraking: 2.2, // braking lets the board skid
  carveKeep: 0.82, // share of sideways speed turned into forward speed when the edge bites
  snowFriction: 0.28, // m/s² constant drag from the snow
  brakeBase: 3.5, // m/s² braking at a crawl (full brake)
  brakePerSpeed: 0.35, // extra braking per m/s of speed
  pumpAccel: 0.5, // m/s² a tuck adds at speed (small: most speed still comes from the hill, but you can chase speed when you want it)
  pipePump: 4.2, // m/s² from a well-timed pump in a halfpipe transition
  pushAccel: 6, // m/s² when tucking from (almost) a standstill
  pushMaxSpeed: 5, // m/s, skating/pushing only helps at a crawl (speed comes from the hill)
  dragNormal: 0.0042, // quadratic air drag
  dragTuck: 0.0016,
  dragBrake: 0.004,
  // --- air
  popBase: 3.6, // m/s upward on an ollie
  popCharged: 2.6, // extra m/s at full charge
  chargeTime: 0.35, // s to fully load an ollie
  kickerPop: 0.4, // share of the ollie you get when popping off a kicker's lip (the ramp already launches you; a full pop overshoots the landing)
  // Spins follow your momentum: the faster you leave the lip, the faster you
  // can rotate. At a crawl you get about 65% of spinMax.
  spinMax: 5.2, // rad/s (~300°/s, a 360 in about 1.3 s) at full speed
  spinSlowShare: 0.65, // share of spinMax available at low speed
  spinFullSpeed: 18, // m/s (~65 km/h) where you get the full spin rate
  spinAccel: 11, // rad/s² winding into a spin (lower = smoother build-up)
  flipAccel: 14, // rad/s² throwing a flip
  assistAccel: 10, // rad/s² most the trick assist may add or take away
  flipMax: 5.8, // rad/s (~330°/s: a backflip takes about a second, smooth not frantic)
  // --- landings (radians)
  // Intermediate rider, not a pro on day one: land within ~26° to stomp
  // it, past ~55° (or a nose/tail dig past ~50°) you go down.
  cleanYaw: 0.45,
  bailYaw: 0.95,
  cleanPitch: 0.5,
  bailPitch: 0.88,
  assistWindow: 0.32, // s before touchdown when the stick stops adding rotation and landing assist settles the board
  perfectYaw: 0.16, // within ~9° of the line of travel...
  perfectPitch: 0.2, // ...and ~11° of level: a Perfect landing (bonus points)
  hardLanding: 15.5, // m/s into the slope: legs can't absorb it (bail)
  heavyLanding: 10.5, // m/s into the slope: knees buckle (sketchy)
  // --- grinds
  grindFriction: 0.6, // m/s²
  grindMaxSpeed: 8.5, // rails are taken slower so you can see and control the trick
};


/** Chase camera. Distances in metres, angles in degrees. */
export const CAMERA = {
  distSlow: 3.1, // behind the rider at a cruise
  distFast: 6.4, // pulled back when really flying
  heightSlow: 0.75,
  heightFast: 1.5,
  fovSlow: 60,
  fovFast: 69, // narrower at speed than before so speed looks smooth, not frantic
  turnFollow: 1.2, // how quickly the camera swings round after the rider (per second; lower = smoother)
  moveSmooth: 1.6, // how quickly the shot glides to a new framing (per second; lower = smoother)
  zoomSmooth: 0.5, // how quickly zoom and distance follow your speed (per second; lower = smoother)
  // Dynamic camera (the "Dynamic" setting; "Steady" turns these down)
  bigAirFov: 6, // extra lens width at the top of a long jump
  bigAirPullBack: 1.2, // m further back on long airs so big tricks fit in frame
  landingShake: 1, // how hard the picture kicks on a heavy landing (0 = off)
  speedShake: 0, // faint high-speed shake (0 = off; off so fast riding looks smooth)
  gForceFov: 4, // degrees the lens widens at a full-g carve
  landingPunch: 5, // degrees it punches in on a heavy landing
  speedWarp: 1, // strength of the speed/g-force edge stretch (0 = off)
};

/**
 * Trick scoring. Every trick is built from parts (spin, flip, grab, grind,
 * hang time); each part earns points, and parts you keep repeating in the
 * same run earn less each time, so variety beats spamming one trick.
 */
export const SCORING = {
  spinPer180: 100, // each half turn
  flip: 450, // each full flip
  grabBase: 120, // holding a grab for at least a moment
  grabPerSec: 250, // plus this per second held...
  grabMaxSec: 1.6, // ...up to this long
  grindBase: 100,
  grindPerSec: 180,
  grindMaxSec: 3,
  airFrom: 0.7, // hang time past this (s) earns...
  airPerSec: 150, // ...this per second
  repeatFactor: 0.6, // each repeat of the same part this run is worth 60% of the last one
  repeatFloor: 0.15, // never below 15%
  perfectBonus: 0.5, // +50% for a Perfect landing
  cleanBonus: 0.2, // +20% for a clean landing
  sketchyFactor: 0.5, // sketchy landings keep half the trick and end the combo
  comboWindow: 2.6, // s of riding on the snow to start the next trick before the combo is banked
  multPerTrick: 0.5, // multiplier grows by this for each *different* trick in the combo
  multMax: 5,
};

/** The timed run on the test slope (slope-space metres down the fall line). */
export const RUN = {
  /** Score HUD, combos and the results screen. Off until the riding feels right (Logen, 2026-12-18). */
  enabled: false,
  startZ: 6, // timer starts when you cross this
  finishZ: 590, // finish line
};
