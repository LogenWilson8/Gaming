/**
 * SEND IT tuning: every number that shapes how the game feels, in one place.
 * Change values here and reload; no physics code needs to change.
 *
 *  FEEL    - board handling, air, landings, rails (used by src/rider/rider.ts)
 *  CAMERA  - chase camera framing and dynamic effects (src/camera/chaseCamera.ts)
 *  SLIDE   - camera shots on a rail and on a box
 *  WIPE    - camera beats for wipeouts, and the way round tree crowns
 *  SCORING - trick points, combos, multipliers (src/game/scoring.ts)
 *  RUN     - the timed run: start, finish (src/game/run.ts)
 */

/** Alpine geometry and open-snow jump timing (seconds, metres, degrees). */
export const JUMP_CONFIG = {
  slopeDeg: 16,
  landingDeg: 27,
  coyote: 0.135,
  buffer: 0.17,
  normalWindow: 0.045,
  lockout: 0.20,
  worldUpShare: 0.75,
};

export const SLOWMO_CONFIG = {
  coreRadius: 0.16,
  visualRadius: 0.27,
  outerRadius: 2.2,
  scale: 0.34,
  leadIn: 0.32,
  leadOut: 0.35,
  cooldown: 3.5,
  easeIn: 0.14,
  easeOut: 0.32,
  bonus: 200,
};

/** Tuning values for how the board feels. Kept together so they are easy to tweak. */
export const FEEL = {
  bombPoseRate: 8, // follow the leg compression without snapping at release
  grabReach: 0.18, // seconds to close a hand on the board
  grabRelease: 0.13, // seconds to clear the previous grip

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
  boardEdgeMax: 0.9, // rad (~52°): most the board tips onto its edge in a full carve, body tilt included
  /** Share of the physical carve lean the board shows on snow (visual only). Logen: board tilt -50%. */
  carveTiltShare: 0.5,
  skidScrub: 0.7, // how much of the sideways slide a skid throws away (0 = none, 1 = all)
  // Edge grip is a force limit, like real friction: each step the edge can
  // cancel sideways slide up to this many g. Inside the limit the board tracks
  // its own groove (a clean carve, no slip); past it, it skids.
  gripFlatG: 0.3, // flat base: drifts sideways easily
  gripEdgeG: 2.4, // fully on edge (a little above carveG, so a full carve holds)
  gripBrakeG: 0.6, // board thrown sideways to brake: the edge scrapes instead of holding
  // Heelside and toeside are separate edges with their own feel. Toeside has
  // more leverage (ankles and knees drive it), so it bites a little faster and
  // harder; heelside is a touch softer and wider.
  toeEdgeRate: 8.5, // how quickly the board rolls onto the toe edge (per second)
  heelEdgeRate: 7, // ...and onto the heel edge
  edgeReleaseRate: 18, // how quickly the board flattens when you ease off or switch edges (per second)
  toeGrip: 1, // share of gripEdgeG / carveG on the toe edge
  heelGrip: 0.9, // ...on the heel edge (heelside carves are a little wider)
  carveKeep: 0.97, // share of sideways speed turned into forward speed while the edge holds (a clean carve loses almost nothing)
  // Snow friction is Coulomb friction: a share of how hard the board is
  // pressed into the snow (gravity's normal part plus the turn's load).
  snowMu: 0.035, // waxed base on packed snow
  edgeMu: 0.02, // extra drag from an edge cutting in, at full edge
  brakeMu: 0.6, // a full skid stop: friction share at full brake (about 0.6 g on flat snow, a solid hockey stop)
  // Drift: the edge lets go and the board slides through the turn. It is not a brake:
  // the edge pulls less (driftEdge), grips less (driftGrip), and skids don't scrub speed.
  driftEdge: 0.45, // share of the normal edge angle while drifting
  driftGrip: 0.4, // share of the normal edge grip while drifting
  driftMu: 0.03, // sliding friction added while the board slides sideways
  // The touch ACTION stick slides further out than F or gamepad B, whose hard steer is a butter:
  // the tail swings out by the steer and the board slides round a wide turn.
  looseAngle: 0.42, // rad (24°) between the board and its path at full steer. Under 0.55, what the air still trims straight
  looseGripG: 0.85, // g the sliding edge pulls sideways at that angle (a carve holds 2.1)
  looseSwing: 6, // 1/s the board follows that angle
  looseIn: 7, // 1/s into the slide...
  looseOut: 9, // ...and out of it once the thumb lifts
  brakeLowSpeed: 1.2, // m/s² extra at a crawl so you can come to a full stop
  // Halfpipe riding still uses these simpler numbers (pipe.ts physics).
  /** Share of the lip speed that goes straight up when you leave a pipe's coping (0.8 = about a third less height). Logen: lower the pipe exit. */
  pipeLipShare: 0.8,
  /** Dropping back in over the coping cleanly: share of the energy going into the wall that the curve turns down along it (aligned tuck allowed, no brake). */
  pipeReentryKeep: 0.5,
  pipeReentryMax: 0.75, // m/s, the most speed that can add
  snowFriction: 0.28, // m/s² constant drag from the snow (halfpipe)
  brakeBase: 3.5, // m/s² braking at a crawl (halfpipe)
  brakePerSpeed: 0.35, // extra braking per m/s of speed (halfpipe)
  pipePump: 4.2, // m/s² from a well-timed pump in a halfpipe transition
  pushAccel: 2.5, // m/s² skating (tuck) from (almost) a standstill on gentle ground
  pushMaxSpeed: 4, // m/s, skating only helps at a crawl: at speed a tuck just cuts air drag
  pushMaxSlope: 0.17, // ~10°: steeper than this the hill does the work, no skating
  // Legs keep the board on the snow over small rollers: if the snow drops
  // away by less than this (m) and you aren't moving away from it fast,
  // the legs extend and the board stays in contact instead of floating.
  // --- legs: the suspension between the board and the body
  // The board follows the snow; the body rides on the legs above it. When
  // the snow shoves the board up (a roller's face, a landing) the legs fold;
  // when it falls away (a crest) they extend and keep the board on the snow.
  // The rider soaks terrain up like a low-pass filter (soft, well damped),
  // so the body takes a smoother line than the board. Only when the legs
  // run out of reach is the board pulled off the snow by the body.
  legCompress: 0.4, // m the legs can fold from the riding stance
  legExtend: 0.22, // m they can still reach down from it
  legFreq: 4.5, // rad/s how quickly the body settles back over the board
  legDamping: 1, // critically damped: no bouncing on the legs
  legExtendSpeed: 2.2, // m/s the legs can drive the board down at; snow falling away faster than that (a lip) launches you
  bodyMassShare: 0.85, // share of the rider's mass above the knees (the board and boots are the rest)
  dragNormal: 0.0042, // quadratic air drag
  dragTuck: 0.0025, // a tuck cuts frontal area by roughly 40%
  dragBrake: 0.004,
  // --- air
  // A real snowboard ollie: a quick tap lifts the board ~35 cm, a fully
  // loaded one about a metre (a strong rider's ollie). Was 3.6 + 2.6 m/s,
  // which threw a ~2 m ollie off flat snow.
  // Arcade pass (Logen, 2026-12-19: "higher, easier jumps"): a tap now
  // lifts ~0.5 m, a full load ~1.5 m.
  popBase: 3.5, // m/s upward on an ollie
  popCharged: 2.5, // extra m/s at full charge
  chargeTime: 0.65, // s to fully load an ollie (a tap is a small one, a full hold the biggest)
  kickerPop: 0.5, // share of the ollie you get when popping off a kicker's lip (the ramp already launches you; a full pop overshoots the landing)
  // Spins follow your momentum: the faster you leave the lip, the faster you
  // can rotate. Arcade freestyle (Logen, 2026-12-19): quicker than real so
  // 720s and doubles fit the air you get, but still a smooth build-up.
  spinMax: 6.3, // rad/s (~360°/s, a 360 in about a second) at full speed
  spinSlowShare: 0.78, // share of spinMax available at low speed
  spinFullSpeed: 18, // m/s (~65 km/h) where you get the full spin rate
  spinAccel: 15, // rad/s² winding into a spin (lower = smoother build-up)
  spinBuild: 3, // rad/s² a spin held past full speed still gains, up to assistBoost times that speed
  flipAccel: 19, // rad/s² throwing a flip
  assistAccel: 10, // rad/s² most the trick assist may add or take away
  flipMax: 6.8, // rad/s (~390°/s: a backflip in a bit over 0.9 s)
  assistBoost: 1.3, // the landing assist may turn you this much faster than you can yourself (arcade forgiveness)
  // --- landings (radians)
  // Intermediate rider, not a pro on day one: land within ~26° to stomp
  // it, past ~55° (or a nose/tail dig past ~50°) you go down.
  cleanYaw: 0.45,
  bailYaw: 0.95,
  cleanPitch: 0.5,
  bailPitch: 0.88,
  flipAir: 0.85, // s of air a pop needs before up or down held through it starts a flip
  flipTight: 1.1, // a pop with only just that much air tucks tighter and flips this much faster...
  flipTightAir: 1.15, // s of air ...easing off to the normal speed by here
  spinSettle: 0.6, // s before landing that a spin you ease off or let go settles straight (onto a rail or box, any spin)
  settleEase: 0.6, // stick this far over or less, or 0.15 back from its furthest, counts as easing off
  settleAccel: 18, // rad/s² the rider may brake or add to settle it: arms out, more than assistAccel
  assistWindow: 0.32, // s before touchdown when the stick stops adding rotation and landing assist settles the board
  perfectYaw: 0.16, // within ~9° of the line of travel...
  perfectPitch: 0.2, // ...and ~11° of matching the slope: a Perfect landing (bonus points)
  // How the rider controls the board in the air without pushing off anything:
  // bending and extending tilts the board to match the landing slope, and
  // counter-rotating the body trims its heading. Both are rate-limited (a
  // body can only move so fast), so a late or crooked rotation still lands
  // crooked instead of being snapped straight.
  airAttitudeRate: 1.6, // rad/s the board can tilt toward the slope it will land on
  airYawTrim: 1.1, // rad/s the rider can trim the board's heading toward the line of travel
  airPitchTrim: 1.6, // rad/s the rider can level the nose against the landing slope once a flip is done
  landAlignRate: 3, // rad/s the board swings straight after a crooked touchdown (skidding meanwhile)
  sketchySpeedKeep: 0.7, // minimum share of the lesser of approach and incoming speed before skid
  landMu: 0.05, // friction of the board slapping the snow at touchdown: speed lost along the slope per m/s of impact
  absorbTime: 0.11, // s to maximum knee compression after contact
  recoverTime: 0.48, // s until the rider stands back up after a hard hit
  openTime: 0.52, // s before contact to start extending the legs
  hardLanding: 15.5, // m/s into the slope: legs can't absorb it (bail)
  heavyLanding: 10.5, // m/s into the slope: knees buckle (sketchy)
  // --- grinds
  grindFriction: 0.6, // m/s² (P-tex on steel, about μ 0.06)
  railTurnRate: 11, // 1/s: how briskly the board swings round on a rail (sprung, no snap)
  railSpinMax: 6.5, // rad/s: fastest the board turns on a rail (a little over a full-speed air spin)
  railSpinHold: 0.22, // s a hard sideways push is held before the board keeps going round (180, 270, 360)
  railSpinKeep: 0.6, // share of an air spin that carries on once you land on a rail
  railSpinCarry: 2, // rad/s: still turning this fast when you leave the rail, the spin carries into the air
  windUpSteer: 0.8, // share of steering kept while holding jump (was 0.45: turns went soft)
  butterDelay: 0.15, // s the stick is held over (holding jump) before the board starts buttering round
  butterRate: 4.8, // rad/s fastest butter / pivot on the snow (a ground 180 in about 0.75 s)
  butterAccel: 18, // rad/s² into and out of a butter
  pressNamed: 0.45, // s a nose/tail press is held on the snow to count as a trick
  railEntryMu: 0.15, // friction while the rail stops the sideways part of your speed on contact
  boxSideDecel: 1.5, // m/s²: sideways drift across a box top slows this fast (slick plastic, a little edge bite)
  sideHitBail: 6, // m/s into the side of a rail or box that knocks you down (70% of it if you hit it square)
  sideHitBounce: 0.25, // share of that speed you bounce back out with
  sideHitScrape: 0.15, // m/s of speed along it lost per m/s into it (scraping along the side)
};


/** Chase camera. Distances in metres, angles in degrees. */
export const CAMERA = {
  distSlow: 3.25, // behind the rider at a cruise
  distFast: 4.05, // pulled back when really flying
  heightSlow: 0.72,
  heightFast: 1.05,
  fovSlow: 56,
  fovFast: 60, // narrower at speed than before so speed looks smooth, not frantic
  turnFollow: 1.2, // how quickly the camera swings round after the rider (per second; lower = smoother)
  moveSmooth: 1.6, // how quickly the shot glides to a new framing (per second; lower = smoother)
  zoomSmooth: 0.5, // how quickly zoom and distance follow your speed (per second; lower = smoother)
  // Dynamic camera (the "Dynamic" setting; "Steady" turns these down)
  airStart: 1.05, // estimated flight time (s) below which the chase shot stays still
  airFull: 2.1, // s for the full arc
  airArc: 0.035, // lateral travel as a fraction of chase distance
  airLift: 1.45, // m higher on descent to reveal the runout
  bigAirFov: 3, // extra lens width at the top of a long jump
  bigAirPullBack: 3.15, // m further back on long airs so big tricks fit in frame
  sideShare: 0.025, // sideways camera offset (1 = old chest-side framing, 0 = dead centre behind the rider)
  airFollowY: 6, // 1/s how closely the camera follows the rider's height in the air (lower = more lag, bigger swing)
  landingShake: 1, // how hard the picture kicks on a heavy landing (0 = off)
  speedShake: 0, // faint high-speed shake (0 = off; off so fast riding looks smooth)
  gForceFov: 1.5, // degrees the lens widens at a full-g carve
  landingPunch: 1.5, // degrees it punches in on a heavy landing
  speedWarp: 0, // strength of the speed/g-force edge stretch (0 = off)
};

/** Rail and box shots (Dynamic only), added to the chase shot while the board slides. Metres, 1/s, degrees. */
export const SLIDE = {
  ease: 0.25, // s the shot takes to be asked for in full, so a brush with a rail barely moves it
  rateIn: 6, // how quickly it glides out
  rateOut: 3.2, // ...and home again after the exit
  sweepFrom: 9, // m before the end the rail sweep starts to open up
  sweepStart: 0.6, // share of the sideways reach before that
  // side: how far beside the rail line the lens ends up. lead, rise: where the rider sits,
  // off centre away from the exit and up from the bottom (share of the half screen).
  rail: { side: 1.6, back: 0.3, up: 0.35, lead: 0.12, rise: 0.09, fov: 0 },
  box: { side: 0.45, back: 1.15, up: 0.75, lead: 0.03, rise: 0.05, fov: 2 },
};

/** Camera beats for special wipeouts (Dynamic only) and the way round tree crowns (both modes). Metres, 1/s. */
export const WIPE = {
  rate: 7, // how quickly the shot steps out and back
  shake: 0.013, // rad at full strength, gone in about a third of a second
  shakeFade: 8,
  ball: { back: 0.55, up: 0.16 },
  splat: { back: 0.35, side: 0.7 },
  slide: { low: 0.2, back: 0.4 },
  rescue: { back: 0.6, low: 0.35, side: 0.7 },
  away: { near: 0.25, low: 0.12 },
  crownRate: 5.5,
  crownBack: 2.6, // slower on the way back behind the rider
  crownLead: 0.9, // s ahead of a tree the shot starts to move
  crownGap: 0.2, // clear space kept beside the branches
  crownMax: 2.2,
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
  repeatFloor: 0.05, // never below 5% (tricks on the snow fade to nothing)
  groundFactor: 0.5, // a trick on the snow (butter, press) is worth half the same turn in the air
  perfectBonus: 0.5, // +50% for a Perfect landing
  cleanBonus: 0.2, // +20% for a clean landing
  sketchyFactor: 0.5, // sketchy landings keep half the trick and end the combo
  comboWindow: 2.6, // s of riding on the snow to start the next trick before the combo is banked
  multPerTrick: 0.5, // multiplier grows by this for each *different* trick in the combo
  multMax: 5,
};

/**
 * Close tricks (src/game/closeTrick.ts): a landed trick is worth more when it
 * passed this close (m) to the snow (the head, upside down) or to something
 * solid (the body). Tightest first. Measured on scripted riders, see docs/GAME_DETAILS.md.
 */
export const CLOSE_TRICK = {
  tiers: [
    { name: 'Tight', mult: 1.5, snow: 0.5, solid: 0.35 },
    { name: 'Close', mult: 1.3, snow: 0.7, solid: 0.8 },
    { name: 'Near', mult: 1.15, snow: 0.9, solid: 1.5 },
  ],
  fade: 0.6, // each paid pass of the same kind this run pays this share of the last
  turn: 0.3, // m, the gap must close and open again by this much in the air
  minSteps: 42, // physics steps in the air (0.7 s), shorter flights are hops
  touch: 0.05, // m, nearer than this to something solid counts as touching it
  head: 0.82, // m, middle of the head above the body's middle: 3 to 11 cm short of the drawn one, so a gap is never flattered
  headRadius: 0.12,
  headSide: 0.36, // m, the drawn head can lean this far to either side
  reach: 4, // m, solid things farther than this are not measured
};

/** The timed run on the test slope (slope-space metres down the fall line). */
export const RUN = {
  /** Score HUD, combos and the results screen (switched on with the 2026-12-18 overhaul). */
  enabled: true,
  startZ: 6, // timer starts when you cross this
  finishZ: 590, // finish line
};
