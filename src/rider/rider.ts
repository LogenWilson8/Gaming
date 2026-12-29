import * as THREE from 'three';
import { WIPEOUT as W } from './wipeout';
import { RIDE_OFF, vary, type RideOff } from './flair';
import { SLIDE as S } from './handspring';
import { LOOSE as L } from './looseFall';
import { SNAP, SPLAT as X, splatAngle, splatHeight, splatLand, splatPress, splatSquash, splatTuck, splatTwist, type SolidKind } from './splat';
import { HYPE } from './hype';
import type { RiderSkin } from './riderSkin';
import type RAPIER_NS from '@dimforge/rapier3d-compat';
import { RiderModel, GRAB_TARGETS, GRAB_TWEAK, defaultPose, type GrabName, type PoseParams } from './riderModel';
import type { RideInput } from '../input/input';
import type { Halfpipe } from './pipe';

type Rapier = typeof RAPIER_NS;

import { FEEL, JUMP_CONFIG, SCORING, CLOSE_TRICK } from '../config/tuning';
import type { CloseCallProp } from '../game/closeCall';
import type { SmallTrees } from '../world/smallTrees';
export { FEEL };

/** Move `cur` toward `target` by at most `step`. */
function approach(cur: number, target: number, step: number) {
  return cur < target ? Math.min(target, cur + step) : Math.max(target, cur - step);
}

export type RiderState = 'ride' | 'air' | 'grind' | 'bail' | 'pipe';
export type Landing = 'clean' | 'sketchy' | 'bail';

/** A grindable line (rail top or box top) in world space. */
export interface Rail {
  a: THREE.Vector3;
  b: THREE.Vector3;
  halfWidth: number;
  kind: 'rail' | 'box';
}

export interface TrickResult {
  cause?: string;
  name: string;
  landing: Landing;
  airTime: number;
  spinDeg: number;
  flips: number;
  grabs: { name: GrabName; time: number }[];
  grinds: { name: string; time: number }[];
  /** Clean and nearly dead straight and level: earns the Perfect bonus. */
  perfect: boolean;
  /** Speed into the slope at touchdown (m/s). */
  impact: number;
  /** Done on the snow without leaving it: a butter or a press. */
  ground?: boolean;
  /** Low-energy, unscored snow contact with no attempted trick. */
  linkDrop?: boolean;
}

const UP = new THREE.Vector3(0, 1, 0);
const STILL = { x: 0, y: 0, z: 0 };
const TAU = Math.PI * 2;
/** Which grab the stick is holding (see airPhysics). */
const PICKED = { indy: 'Indy', double: 'Indy', nose: 'Nose grab', tail: 'Tail grab', melon: 'Melon', stale: 'Stalefish' } as const;
const grabFor = (steer: number, tuck: number, brake: number): GrabName =>
  Math.abs(steer) > 0.5 ? (steer > 0 ? 'Melon' : 'Stalefish') : tuck > 0.5 ? 'Nose grab' : brake > 0.5 ? 'Tail grab' : 'Indy';
/** The stick or keys as the air reads them: side (right +) and up (front flip +), without the steering's smoothing. */
const airX = (i: RideInput) => i.airX ?? i.steer;
const airY = (i: RideInput) => i.airY ?? i.tuck - i.brake;
/** Under these the stick counts as let go: sideways, and up or down. */
const SPIN_DEAD = 0.2, FLIP_REST = 0.05;
/** A latched direction frees the stick once it is let go, reversed or clearly pushed further. */
const stillHeld = (latch: number, now: number, rest: number) =>
  latch && latch * now > 0 && Math.abs(now) > rest && Math.abs(now) <= Math.abs(latch) + 0.5 ? latch : 0;
const wrapPi = (a: number) => a - TAU * Math.round(a / TAU);
/** Board base above a rail or box top while grinding (m). */
const GRIND_CLEAR = 0.03;
/** The drawn body trails the physics turn by this long (s), see visQ. */
const BODY_LAG = 1 / 30;
const PIPE_TURN = 0.45; // seconds to roll onto the new line after a wall catch
const GRIND_LEVEL_RATE = 10; // 1/s, pitch easing on contact
/** How far (m) the board's centre can be short of a rail's start with its nose already on it. */
const GRIND_OVERHANG = 0.4;
/** The physics step (s): how far ahead a falling board is checked for touching a top. */
const FEEL_DT = 1 / 60;
// Scratch vectors for the rail code (it runs every physics step).
const _rel = new THREE.Vector3();
const _feet = new THREE.Vector3();
const _probe = new THREE.Vector3();
/** The sign-of-the-cross gesture stays off until its hand pose is seen in a still or on a phone. */
const CROSS_GESTURE = false;
const _flatV = new THREE.Vector3();
const _pred = new THREE.Vector3();
const _railDir = new THREE.Vector3();
const _gp = new THREE.Vector3();
const _loc = { t: 0, off: 0, d: 0 };
const _locPrev = { t: 0, off: 0, d: 0 };
/** Per-rail directions, worked out once. `side` is level and square to the rail. */
const railFrames = new WeakMap<Rail, { dir: THREE.Vector3; len: number; side: THREE.Vector3; flatDir: THREE.Vector3 }>();
function railFrame(rail: Rail) {
  let f = railFrames.get(rail);
  if (!f) {
    const ab = rail.b.clone().sub(rail.a);
    const len = ab.length();
    const dir = ab.divideScalar(len);
    const flatDir = dir.clone().setY(0).normalize();
    const side = new THREE.Vector3(-flatDir.z, 0, flatDir.x);
    f = { dir, len, side, flatDir };
    railFrames.set(rail, f);
  }
  return f;
}

/**
 * The player's snowboarder. A capsule rigid body (rotation locked) carries the
 * physics; this class steers its velocity every physics step for arcade
 * snowboard handling, and runs the trick system: ollies, spins, flips,
 * grabs, rail grinds and landing checks.
 */
export class Rider {
  readonly model = new RiderModel();
  /** Stance: 1 = regular (left foot forward), -1 = goofy (right foot forward). */
  private _stance = 1;
  get stance() {
    return this._stance;
  }
  set stance(v: number) {
    this._stance = v < 0 ? -1 : 1;
    // The body is the same either way round: goofy is the rider turned to
    // face the other side of the board (on a twin board), right foot leading.
    this.model.root.rotation.y = this._stance < 0 ? Math.PI : 0;
  }
  /** Standing at the top before dropping in (main menu): held in place, idle animation plays. */
  waiting = false;
  /** The run's clock has not started yet (set by the game loop): Hunter may get hyped until a control is touched. */
  preRun = false;
  private hypeDue = true;
  private hypeWait: number = HYPE.idleFirst;
  private waitAt = new THREE.Vector3();
  private idleT = 0;
  private idleLook = 0;
  private lastPoseEdge = 0;
  private poseBack = false;
  private springV = { lean: 0, twist: 0, bend: 0 };
  private edgeSwap = 0;
  private switchTakeoff = false;
  /** Where the head wants to face (radians, rig convention: -1.05 = over the nose). */
  private gaze = -1.05;
  /** Realistic skinned rider, once loaded (the stand-in model is used until then). */
  skin: RiderSkin | null = null;
  readonly object = new THREE.Group();
  private visual = new THREE.Group();
  private body: RAPIER_NS.RigidBody | null = null;
  private collider: RAPIER_NS.Collider | null = null;
  private ray: RAPIER_NS.Ray;
  private sweepRay: RAPIER_NS.Ray;
  private probeRay: RAPIER_NS.Ray;

  state: RiderState = 'ride';
  /** Board heading (yaw, radians). 0 = facing world +z. */
  yaw = 0;
  /** Flip rotation (radians) about the board's cross axis; 0 = upright. */
  pitch = 0;
  readonly position = new THREE.Vector3();
  readonly velocity = new THREE.Vector3();
  /** Riding surface normal: the board's plane fitted to the snow under nose, tail and edges. */
  readonly groundNormal = new THREE.Vector3(0, 1, 0);
  /** Normal of the snow right under the rider (what the velocity must stay on). */
  readonly contactNormal = new THREE.Vector3(0, 1, 0);
  /** How far the legs are reaching down to keep the board on the snow (m), 0 when in contact. */
  private absorbGap = 0;
  /**
   * Leg suspension between the board and the body, along the snow's normal.
   * legX > 0: legs reaching down past the riding stance (board further from
   * the body); < 0: folded. legV is its rate. Board physics stays
   * authoritative: this only decides when the body pulls the board off the
   * snow, and drives the visible knee bend.
   */
  legX = 0;
  private legV = 0;
  private impactDamping = 0;
  private legPrevV = new THREE.Vector3();
  private legPrevOk = false;
  /** Distance from the rider's centre to the snow along its normal (m). */
  private surfaceDist = 0.85;
  private visLift = 0;
  /** Smoothed push of a concave transition into the snow (m/s²). */
  private pushIn = 0;
  grounded = false;
  /** Close enough for a rail or box to catch the board. A hint only: it never means landed. */
  private near = false;
  /**
   * The latest touchdown on snow, metal or rock, taken just before land()
   * grades it. One reused record: copy it to keep it. `count` only ever goes
   * up; `age` is fixed steps since the touchdown, -1 when there has been none
   * since the rider was put on the hill. Pipe re-entries and grinds aren't here.
   */
  readonly touchdown = {
    count: 0, age: -1, metal: false, rock: false,
    /** Capsule clearance above the surface (m) and speed into it (m/s, as graded). */
    clearance: 0, impact: 0,
    point: new THREE.Vector3(), normal: new THREE.Vector3(0, 1, 0), velocity: new THREE.Vector3(),
  };
  /** The snow contact is on a rail or box top, not the snow (set by probeGround). */
  private onMetal = false;
  /** The metal under the rider is a box top (not a rail). Only meaningful while onMetal. */
  private metalBox = false;
  // Completed airborne steps. Multiplying once keeps exactly 60 ticks at 1 s.
  private airTicks = 0;
  get airTime() { return this.airTicks * FEEL_DT; }
  lastAir = 0;
  edge = 0;
  slip = 0;
  compress = 0;
  /** Ollie charge 0..1 while the jump button is held. */
  charge = 0;
  readonly contact = new THREE.Vector3();
  readonly across = new THREE.Vector3(1, 0, 0);
  rails: Rail[] = [];
  pipes: Halfpipe[] = [];
  /** Kicker lips (world), so a pop off a jump is sized to its landing. */
  kickers: { start?: THREE.Vector3; lip: THREE.Vector3; halfWidth: number }[] = [];
  private pipe: { hp: Halfpipe; s: number; vs: number; z: number; vz: number } | null = null;
  private pipeAir: Halfpipe | null = null;
  /** The pipe air you're in went out over the coping (not an ollie inside the pipe). */
  private pipeLipAir = false;
  private pipeLipYaw = 0;
  /** Signed for the opposite wall. Only a clean return can carry this across the floor. */
  private pipeReturnDrag = 0;
  private pipeUp = new THREE.Vector3(0, 1, 0);
  /** Riding the pipe fakie (board nose pointing back up the line). */
  private pipeSwitch = false;
  private pipeVisFwd = new THREE.Vector3(0, 0, 1);
  private pipeVisInit = true;
  private readonly pipeCatch = new THREE.Quaternion();
  private readonly pipeBank = new THREE.Vector3();
  private pipeLean = 0;
  private pipeTurn = PIPE_TURN;
  private pipeFwd = new THREE.Vector3(0, 0, 1);
  private visQ = new THREE.Quaternion();
  /** World direction down the halfpipe while you're in it (for the camera), else null. */
  pipeDir: THREE.Vector3 | null = null;

  onLand: ((impact: number, airTime: number) => void) | null = null;
  onPop: ((charge: number) => void) | null = null;
  onBail: ((impact: number) => void) | null = null;
  /** The body hits the snow while tumbling (strength 0..1). */
  onBailHit: ((strength: number, softness?: number) => void) | null = null;
  /** Lost balance and slid off a rail. */
  onRailSlip: (() => void) | null = null;
  /** 0..1 how much snow is caked on the rider after a fall (fades). */
  snowDust = 0;
  /** Touching snow (not a rail or box top): the only place glide and snow spray happen. */
  get snowContact() {
    return this.grounded && !this.onMetal && !this.onRock;
  }
  /** Standing or lying on a solid rock instead of snow. */
  private onRock = false;
  /** Colliders (by handle) that knock you down when you ride straight into them. Set by the trail. */
  solids: ReadonlyMap<number, SolidKind> = new Map();
  /** Hit a tree, wall or rock hard enough to go down (speed into it, m/s). */
  onSolidHit: ((kind: SolidKind, impact: number) => void) | null = null;
  /** Where the last solid hit touched the surface, and the surface's normal toward the rider. */
  readonly solidPoint = new THREE.Vector3();
  readonly solidNormal = new THREE.Vector3(0, 0, -1);
  /** Small trees a fast, square hit can snap. Set by the trail. */
  smallTrees: SmallTrees | null = null;
  /** Snapped one: speed into the trunk (m/s) and the velocity just before. `solidPoint` and `solidNormal` say where. */
  onTreeSnap: ((impact: number, before: THREE.Vector3) => void) | null = null;
  /** Seconds into the head shake after snapping a tree, -1 when not. */
  private shakeT = -1;
  get shaking() { return this.shakeT >= 0; }
  private readonly snapWay = new THREE.Vector3();
  private bailRoll = 0;
  private pipePopBank = 0;
  private pipePopTimer = 0;
  onTrick: ((t: TrickResult) => void) | null = null;
  /** Falls you steer (private test, looseFall.ts). Set once by the game. Off, a fall is the public game's. */
  looseFalls = false;
  private curlHeld = 0;
  private curled = 0;
  /** How big the snowball has grown. 1 in the public game. */
  get ballSize() { return 1 + Math.min(L.most, this.curled * L.grow); }
  /** Snowball hunt (private test, game/hunt.ts): in or stuck to the giant snowball, which moves and draws the rider, and how big it is (m). */
  carried = false;
  carrySize = 0;
  /** How much higher the camera stands to see over the avalanche it turns into (m). */
  carryLift = 0;
  /** 0..1: both arms out for `model.palms`, while stuck to it. */
  reaching = 0;
  /** Stuck to the snowball, or thrown off it with the speed it gave them. */
  carry(on: boolean, at?: THREE.Vector3, vel?: THREE.Vector3) {
    if (!this.body || on === this.carried) return;
    if (on) {
      if (this.wipeoutClock) this.endWipeout();
      if (this.grab) this.endGrab();
      this.endAir();
      this.grind = this.save = null;
      this.pipe = this.pipeAir = this.pipeDir = null;
      this.state = 'ride';
      this.spinVel = this.flipVel = this.pitch = this.edge = this.butter = 0;
      this.cancelJumpInput();
      this.body.setEnabled(false);
      this.carried = true;
      return;
    }
    this.carried = false;
    this.body.setEnabled(true);
    if (at) this.prevPos.copy(this.currPos.copy(at));
    if (vel) this.velocity.copy(vel);
    this.position.copy(this.currPos);
    this.body.setTranslation(this.currPos, true);
    this.body.setLinvel(this.velocity, true);
    this.lastAirVel.copy(this.velocity);
    this.contactNormal.copy(UP);
    this.yaw = Math.atan2(this.velocity.x, this.velocity.z);
    this.grounded = false;
    this.coyote = 0;
    this.popGrace = 0.25;
    this.takeoff();
  }
  /** Where the snowball has taken them this step, and what it rolls on. */
  carryTo(at: THREE.Vector3, vel: THREE.Vector3, normal: THREE.Vector3, contact: THREE.Vector3, grounded: boolean) {
    this.prevPos.copy(this.currPos);
    this.prevYaw = this.currYaw;
    this.currPos.copy(at);
    this.position.copy(at);
    this.velocity.copy(vel);
    this.groundNormal.copy(normal);
    this.contactNormal.copy(normal);
    this.contact.copy(contact);
    this.grounded = grounded;
    if (vel.x * vel.x + vel.z * vel.z > 1) this.yaw = this.currYaw = Math.atan2(vel.x, vel.z);
  }
  /** Knocked down by something the game threw. `push` is added to the speed they had. */
  knock(push: THREE.Vector3, impact: number, cause: string) {
    if (!this.body || this.carried || this.state === 'bail' || this.waiting) return false;
    this.sync();
    this.endGrab();
    this.velocity.add(push);
    this.reportTrick('bail', false, impact, false, cause);
    this.grind = null;
    this.enterBail(impact);
    this.endAir();
    return true;
  }
  /** Your head came within a whisker of the snow, a rail or a wall (distance in m, head position). */
  onNearMiss: ((dist: number, head: THREE.Vector3) => void) | null = null;
  readonly headPos = new THREE.Vector3();
  private nearCooldown = 0;
  /** Seconds left of the hand drag after a knuckle landing. */
  handDrag = 0;
  private touchAmt = 0;
  onGrind: ((name: string, event: 'entry' | 'rename') => void) | null = null;
  /** Hit the side of a rail or box (strength 0..1; bailed = knocked down). */
  onSideHit: ((strength: number, bailed: boolean) => void) | null = null;

  private approachSpeed = 0;
  private lastAirVel = new THREE.Vector3();
  private lastNormal = new THREE.Vector3(0, 1, 0);
  private lipSamples = 0;
  private popNormal = new THREE.Vector3();
  private landingTangent = new THREE.Vector3();
  private readonly planeSamples = Array.from({ length: 4 }, () => new THREE.Vector3());
  private readonly planeNormal = new THREE.Vector3();
  private readonly poseX = new THREE.Vector3(1, 0, 0);
  private readonly poseZ = new THREE.Vector3(0, 0, 1);
  private readonly poseA = new THREE.Vector3();
  private readonly poseB = new THREE.Vector3();
  private readonly poseBasis = new THREE.Matrix4();
  private readonly posePitch = new THREE.Quaternion();
  private readonly poseFall = new THREE.Quaternion();
  private readonly poseRoll = new THREE.Quaternion();
  private readonly poseUp = new THREE.Quaternion();
  private readonly poseYaw = new THREE.Quaternion();
  private readonly poseIncline = new THREE.Quaternion();
  private readonly pipeProbe = new THREE.Vector3();
  private readonly rideTangent = new THREE.Vector3();
  private readonly rideHeading = new THREE.Vector3();
  private readonly rideSide = new THREE.Vector3();
  private readonly legNormal = new THREE.Vector3();
  private stepVelocity = new THREE.Vector3();
  private propContact = false;
  private readonly readPropContact = (manifold: RAPIER_NS.TempContactManifold) => {
    if (manifold.numSolverContacts() > 0) this.propContact = true;
  };
  /** Velocity one step ago: what the rider carried into a contact. */
  private readonly lastVel = new THREE.Vector3();
  private solidKind: SolidKind | null = null;
  private solidImpact = 0;
  private solidCollider: RAPIER_NS.Collider | null = null;
  private readonly readSolid = (other: RAPIER_NS.Collider) => {
    if (this.solids.has(other.handle)) this.world.contactPair(this.collider!, other, (m) => {
      if (!m.numSolverContacts()) return;
      const n = m.normal(), into = n.x * this.lastVel.x + n.y * this.lastVel.y + n.z * this.lastVel.z;
      if (Math.abs(into) <= this.solidImpact) return;
      this.solidKind = this.solids.get(other.handle)!;
      this.solidCollider = other;
      this.solidImpact = Math.abs(into);
      this.solidNormal.set(n.x, n.y, n.z).multiplyScalar(into > 0 ? -1 : 1);
    });
  };
  closeCallProps: readonly CloseCallProp[] = [];
  private jumpHeld = false;
  private popGrace = 0;
  private coyote = 0;
  /** Jump released this long ago in the air, just before landing (s): pops on touchdown. */
  private popBuffer = 0;
  private popBufferCharge = 0;
  private airJumpHold = 0;
  /** Hill bomb in progress: jump or drift held with the stick down on snow. */
  private bombing = false;
  private airJumpHoldWas = 0;
  private spinVel = 0;
  // Angular displacement from closing or opening a grip, in radians.
  private grabSpin = 0;
  private grabFlip = 0;
  /**
   * The carve or tuck the rider left the snow with, when it was only riding:
   * it does nothing in the air until it is let go, reversed or pushed anew.
   * 0 = the stick turns the rider.
   */
  private spinLatch = 0;
  private flipLatch = 0;
  /** Furthest left or right the stick has been pushed for this spin: well under it means easing off. */
  private spinPeak = 0;
  /** Over 1 on a short pop off the snow with a flip held: tucked tighter, it goes round in the air there is. */
  private flipTuck = 1;
  private flipVel = 0;
  private spinAccum = 0;
  private flipAccum = 0;
  private grab: GrabName | null = null;
  private grabTime = 0;
  private grabAmount = 0;
  private gripPhase = 0;
  private secondPhase = 0;
  private gripClearance = 1;
  private grabs: { name: GrabName; time: number }[] = [];
  private grinds: { name: string; time: number }[] = [];
  private grind: { rail: Rail; dir: THREE.Vector3; len: number; t: number; sign: number; speed: number; name: string; time: number; base: '50-50' | 'Boardslide'; targetYaw: number; steerLatch: boolean; bal: number; balVel: number;
    /** Sideways from the centre line (m) and its rate; height above standing on the top (m), easing to 0. */
    off: number; offVel: number; lift: number;
    /** Board turn rate on the rail (rad/s, + = yaw increasing), how long a hard sideways push has been held, rotation since last settled. */
    spin: number; holdT: number; turned: number } | null = null;
  /** Board-centre position one physics step ago, to tell landing on a top from hitting a side. */
  private feetPrev = new THREE.Vector3();
  private sideHitCooldown = 0;
  private feetNow = new THREE.Vector3();
  /** Balance on a rail, -1..1 (off at ±1); null when not grinding. */
  get railBalance(): number | null {
    return null; // balance meter removed (Logen, 2026-12-18); rails are a clean slide
  }
  /** Rail just popped off: can't re-lock onto it until back on the snow. */
  private ignoreRail: Rail | null = null;
  /** Board press while grinding or buttering on the snow: +1 nose, -1 tail. */
  pressAmount = 0;
  /**
   * Butter / pivot on the snow (radians, same sense as spinAccum): the board
   * swings round under you while the line you ride stays the same. Past a
   * 180 the board really is round (you ride on switch).
   */
  butter = 0;
  private butterVel = 0;
  butterHoldT = 0;
  private butterTurned = 0;
  /** How far into an ACTION slide the board is, 0 to 1 (see FEEL.looseAngle). Stays 0 without the touch stick. */
  private loose = 0;
  private groundPress = 0;
  private groundPressT = 0;
  private pressNeutral = 0;
  /** Reused riding input while winding up (no garbage per step). */
  private readonly rideIn: RideInput = { steer: 0, tuck: 0, brake: 0, jump: false, grab: false };
  /** After sliding off a rail sideways, turn the board back to straight ("90 out"). */
  private alignYaw: number | null = null;
  // Fixed-step landing recovery. Lead is the physical end leading travel at contact.
  private save: 'nose' | 'tail' | 'back' | null = null;
  private saveLead = 1;
  private nollieTip = 0;
  private saveTurn = 0;
  private saveTime = 0;
  get tailDrag() {
    return this.state === 'ride' && this.grounded && !this.onMetal && (this.save === 'tail' || this.save === 'back')
      ? this.pose.seat : 0;
  }

  /** After touching down a little crooked, the board settles onto the line of travel. */
  private landAlign: number | null = null;
  /**
   * The board's "up" in the air. It starts as the snow it left and the rider
   * tilts it, at a limited rate, toward the slope it will land on. Yaw and
   * pitch are measured in this frame, so a flip "done" means the board
   * matches the landing, not the horizon.
   */
  private airUp = new THREE.Vector3(0, 1, 0);
  /** How the last touchdown was judged (for the labs and debugging). */
  lastTouchdown: { yawMis: number; pitchMis: number; rollMis: number; impact: number; spin: number; flip: number } | null = null;
  /** Surface normal where the current flight path meets the snow. */
  private landNormalPred = new THREE.Vector3(0, 1, 0);
  /** Time since touchdown for the landing cushion (-1 = none), and how deep it goes. */
  private landT = -1;
  private landTip = 0;
  private landDepth = 0;
  /** Visual landing style: seconds since touchdown (-1 = none), and what the touchdown was like. Set by startLandStyle. */
  private landStyleT = -1;
  private landPerfect = false;
  private landWindmill = false;
  private landCross = false;
  private landImpact = 0;
  private landFollow = 0;
  private landFlip = 0;
  /** Eased hand reach, so clearing the style at takeoff doesn't snap the arm. */
  private landTouchVis = 0;
  /** Public so the main loop can add the matching snow effects. */
  landBig = false;
  landSketchy = false;
  private predictedImpact = 0;
  private recoil = 0;
  private cushionLanding(impact: number, tip = 0) {
    this.landT = 0;
    this.landTip = THREE.MathUtils.clamp(tip, -0.32, 0.32);
    this.impactDamping = THREE.MathUtils.smoothstep(impact, 5, FEEL.heavyLanding);
    // Soft touchdowns barely flex; only real impacts fold the knees deep.
    this.landDepth = THREE.MathUtils.smoothstep(impact, 0, FEEL.heavyLanding);
  }
  /** Pick the visual landing style for this touchdown (once per landing; no physics). */
  private startLandStyle(landing: Landing, perfect: boolean, impact: number, air: number) {
    this.clearLandStyle();
    if (landing === 'bail' || this.onMetal) return; // snow landings the rider rides away from only
    this.landStyleT = 0;
    this.landPerfect = perfect && landing === 'clean';
    this.landBig = air >= 1.0;
    this.landSketchy = landing === 'sketchy';
    const trick = this.grabs.length > 0 || Math.abs(this.spinAccum) >= Math.PI / 2 || Math.abs(this.flipAccum) >= Math.PI;
    this.model.motion.line.landing(trick && landing === 'clean', this.landSketchy, impact);
    this.landWindmill = this.landSketchy && Math.random() < 0.2;
    this.landCross = CROSS_GESTURE && this.landBig && Math.random() < 0.12;
    this.landImpact = impact;
    this.seed = ++this.falls + Math.round(impact * 4);
    // A crooked board throws the weight to the side it slides toward; the brace leans the other way.
    const slip = this.slipToChest(this.lastAirVel);
    this.flairSide = slip < -0.5 ? -1 : 1;
    // The shoulders finish the turn they arrived with.
    this.landFollow = THREE.MathUtils.clamp(this.spinAccum / TAU, -1, 1);
    this.landFlip = THREE.MathUtils.clamp(Math.abs(this.flipAccum) / TAU, 0, 1);
  }
  /** Drop the landing style (visual only), so it cannot leak into air, rails, boxes or bails. */
  private clearLandStyle() {
    this.landStyleT = -1;
    this.landPerfect = false;
    this.landBig = false;
    this.landSketchy = false;
    this.landWindmill = false;
    this.landCross = false;
  }
  /** Sideways acceleration of the current turn (m/s², + = turning right). */
  carveAccel = 0;
  private incline = 0;
  /** Visual nose-into-the-turn yaw (front foot leads, tail follows). */
  private turnLead = 0;
  private inclineOffset = new THREE.Vector3();
  private grindCooldown = 0;
  private bailTime = 0;
  private bailSide = 1;
  /** World axis the body tumbles around (across the line of travel for a slam, along it for a log roll). */
  private bailAxis = new THREE.Vector3(1, 0, 0);
  private bailImpact = 0;
  private readonly slideTangent = new THREE.Vector3();
  private readonly slideVelocity = new THREE.Vector3();
  private get standTime() {
    return 1.02 + Math.min(0.48, this.bailImpact * 0.032);
  }
  private bailRate = 0;
  private powderStart = 0;
  private skipDelay = 0;
  private powderTime = 0;
  private powderDistance = 0;
  private bailSeed = 0;
  /** Sample once at first supported contact. Used for presentation only. */
  sampleSoftness?: () => number;
  /** Actual loose bed in metres. Unknown and solid surfaces cannot pack. */
  sampleDepth?: () => number;
  /** Set when depth and softness come from the same bed at physicsPosition. */
  depthToSoftness?: (depth: number) => number;
  private hardFall = false;
  private wallDeflection = false;
  private fallSpin = 0;
  private fallFlip = 0;
  spillSoftness = 0;
  private metalHit = -1;
  private wipeoutClock = 0;
  private shellAngle = 0;
  /** Eased stick while rolling (right = positive). */
  private ballSteer = 0;
  /** How far round the last roll out of the shell still has to go at breakout (rad). */
  private pipeSpill = false;
  /** Seconds since bursting out of the shell at a kicker lip, -1 when not. */
  private burstT = -1;
  get lipBurst() { return this.burstT; }
  /** In the jump that saved a crash: the landing gets the same easy ride-off. */
  private rescued = false;
  /** Crashes and landings since the run started: part of the seed for their small differences (flair.ts). */
  private falls = 0;
  private seed = 0;
  /** Side the crash or the landing threw the weight to (+1 toward the chest). */
  private flairSide = 1;
  /** Riding off after a wipeout: how, for how long (-1 = not), and how much of the pose shows. */
  private rideOff: RideOff = 'shake';
  private rideOffT = -1;
  private rideOffW = 0;
  /** 0..1 for the camera. */
  get rideAway() { return this.rideOffW; }
  private startRideOff(kind: RideOff) {
    this.rideOff = kind;
    this.rideOffT = 0;
  }
  /** Which way the rider is sliding across the board: + toward the chest (m/s). */
  private slipToChest(v: THREE.Vector3) {
    return (v.x * Math.cos(this.yaw) - v.z * Math.sin(this.yaw)) * this._stance;
  }
  private previousAngle = 0;
  private previousClock = 0;
  private renderClock = 0;
  private renderAngle = 0;
  readonly wipeoutContact = new THREE.Vector3();
  /** Resolved once on the first supported snow step, before the slope can add speed. */
  recovery: 'ball' | 'tumble' | 'belly' | 'back' | 'splat' = 'ball';
  /** Seconds since a solid hit pressed the rider against a tree or a wall (0 = none), and the step before. */
  private splatClock = 0;
  private splatPrev = 0;
  private splatRender = 0;
  private splatWait = 0;
  /** Height of the falling body above the snow, and the step before. */
  private splatH = 0;
  private splatHPrev = 0;
  /** Away from the obstacle along the ground (world, flat). */
  private readonly splatOut = new THREE.Vector3(0, 0, 1);
  private splatExit = 0;
  /** Went down on a rock. Keep solver motion until the fall reaches snow. */
  private rockFall = false;
  get fellOffRock() { return this.rockFall; }
  /** Pressed on, dazed, down or kipping up after hitting a tree or a wall. */
  get splatting() { return this.state === 'bail' && this.recovery === 'splat'; }
  get splatTime() { return this.splatRender; }
  private readonly slideDir = new THREE.Vector3();
  private readonly slideNose = new THREE.Vector3();
  get recoveryWeight() {
    return Math.min(1, 0.38 + 0.22 * this.model.spill.sink + this.speed / 64 + this.bailImpact / 48);
  }
  get dustSide() { return this.bailSide; }
  get snowballActive() { return this.wipeoutClock - this.powderStart >= W.gather && this.recovery === 'ball' && this.snowContact; }
  get slideBody() {
    if (!this.snowContact || !this.wipeoutClock || this.model.spill.skip > 0.045 || this.recovery === 'ball') return 0;
    const t = this.wipeoutClock;
    const spill = this.model.spill;
    return spill.supported ? THREE.MathUtils.smoothstep(t, 0.05, 0.3)
      * (1 - THREE.MathUtils.smoothstep(t, 0.68, 0.94)) * (1 - spill.load) : 0;
  }
  readonly palms = [new THREE.Vector3(), new THREE.Vector3()];
  readonly handLoads = [0, 0];
  palmPressure = 0;
  private planted = false;
  private deckTouch = 0;
  get slideHands() { return this.palmPressure > 0 && this.snowContact && this.wipeoutClock > 0; }

  // Sample after the root, elbows and shell offset have all been solved.
  // A reaching hand over a hollow cannot kick up snow.
  private samplePalms() {
    const spill = this.model.spill, n = this.groundNormal;
    if (!this.snowContact || !spill.supported || spill.load < 0.1) return;
    this.model.root.updateWorldMatrix(true, false);
    for (let i = 0; i < 2; i++) {
      const palm = this.model.handWorld(i, this.palms[i]);
      const height = palm.dot(n) - this.wipeoutContact.dot(n);
      const load = THREE.MathUtils.smoothstep(spill.brace[i], 0.58, 0.96)
        * (1 - THREE.MathUtils.smoothstep(Math.abs(height - W.wrist), 0.016, 0.044));
      this.handLoads[i] = load;
      this.palmPressure = Math.max(this.palmPressure, load);
      palm.addScaledVector(n, -height);
    }
    if (!this.planted && this.palmPressure > 0.48) {
      this.planted = true;
      this.onHandPlant?.();
    }
  }
  get snowballAngle() { return this.renderAngle; }
  private wipeoutInterrupted = false;
  private readonly ledgeOffset = new THREE.Vector3();
  private bailSwitch = false;
  private readonly glide = new THREE.Vector3();
  private readonly nextSlide = new THREE.Vector3();
  get wipeoutTime() { return Math.max(0, this.renderClock - this.powderStart); }
  /** Shell breaks open (slap false) or the board slaps down; lip = burst off a kicker. */
  onBreach: ((slap: boolean, lip?: boolean) => void) | null = null;
  /** The low glove catches the snow during recovery. */
  onHandPlant: (() => void) | null = null;
  private wobble = 0;
  private popTimer = 0;
  /** For the body motion: the last pop seen, and whether a crash has put the board back down. */
  private popSeen = 0;
  private boardDown = false;
  // Render interpolation between fixed physics steps.
  private prevPos = new THREE.Vector3();
  private currPos = new THREE.Vector3();
  private prevYaw = 0;
  private currYaw = 0;
  private pose: PoseParams = defaultPose();
  /** Rotation still to come from the trick assist (radians), and time left in the air. */
  private spinRemaining = 0;
  private flipRemaining = 0;
  airTimeLeft = 0;
  /** How long jump has been held while on snow or a rail (for the wind-up camera). */
  jumpHold = 0;
  /** A butter or nose pivot that carries into the air is finished by the landing assist (signed radians). */
  private autoSpin = 0;

  // Smoothed values for presentation.
  private skid = 0;
  private tumble = 0;
  private visNormal = new THREE.Vector3(0, 1, 0);
  private input: RideInput = { steer: 0, tuck: 0, brake: 0, jump: false, grab: false };

  private readonly radius = 0.35;
  private readonly halfHeight = 0.5;
  private get foot() {
    return this.halfHeight + this.radius;
  }

  constructor(scene: THREE.Scene, private world: RAPIER_NS.World, private R: Rapier) {
    this.model.root.position.y = -this.foot;
    this.visual.add(this.model.root);
    this.object.add(this.visual);
    this.object.visible = false;
    scene.add(this.object);
    this.helmet = new R.Ball(CLOSE_TRICK.headRadius);
    this.ray = new R.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });
    this.sweepRay = new R.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });
    this.probeRay = new R.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });
  }

  get active() {
    return this.body !== null;
  }
  get speed() {
    return this.velocity.length();
  }
  get heading() {
    return new THREE.Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw));
  }
  get rigidBody() {
    return this.body;
  }
  /** Direction of travel along the rail while grinding (world), else null. */
  get grindDir() {
    return this.grind ? this.grind.dir.clone().multiplyScalar(this.grind.sign) : null;
  }
  /** The rail or box under the board while grinding, else null. */
  get grindRail() {
    return this.grind ? this.grind.rail : null;
  }
  get airHalfTurns() { return Math.trunc(this.spinAccum / Math.PI) * this.stance; }
  get airFlips() { return Math.trunc(this.flipAccum / TAU); }
  get grabName() {
    return this.grab;
  }

  spawn(at: THREE.Vector3, yaw = 0) {
    this.despawn();
    this.near = false;
    this.feetNow.copy(at).addScaledVector(UP, -this.foot);
    this.feetPrev.copy(this.feetNow);
    const R = this.R;
    this.body = this.world.createRigidBody(
      R.RigidBodyDesc.dynamic().setTranslation(at.x, at.y, at.z).lockRotations().setCcdEnabled(true),
    );
    this.collider = this.world.createCollider(
      R.ColliderDesc.capsule(this.halfHeight, this.radius)
        .setFriction(0)
        .setFrictionCombineRule(R.CoefficientCombineRule.Min)
        .setRestitution(0)
        .setRestitutionCombineRule(R.CoefficientCombineRule.Min),
      this.body,
    );
    this.yaw = yaw;
    this.pitch = 0;
    this.state = 'ride';
    this.popGrace = this.coyote = this.popBuffer = this.airJumpHold = this.airJumpHoldWas = this.lipSamples = 0;
    this.cancelJumpInput();
    this.popTimer = 0;
    this.lastNormal.copy(UP);
    this.object.visible = true;
    this.renderClock = this.wipeoutClock = this.powderStart = this.snowDust = 0;
    this.carried = false;
    this.reaching = 0;
    this.recovery = 'ball';
    this.splatClock = this.splatPrev = this.splatRender = 0;
    this.rockFall = this.onRock = false;
    this.lastVel.set(0, 0, 0);
    this.shakeT = this.rideOffT = -1;
    this.rescued = false;
    this.rideOffW = this.falls = 0;
    this.visual.scale.setScalar(1);
    this.burstT = -1;
    this.visual.visible = true;
    this.poseBack = false;
    this.save = null;
    this.nollieTip = 0;
    this.pose.seat = this.pose.recline = this.pose.tip = 0;
    this.airTicks = this.lastAir = this.knuckleCool = 0;
    this.headTracked = this.headTouched = false;
    this.clearLandStyle();
    this.landTouchVis = 0;
    this.legX = this.legV = this.impactDamping = 0;
    this.bailRoll = this.handDrag = this.touchAmt = 0;
    this.legPrevOk = false;
    this.springV.lean = this.springV.twist = this.springV.bend = 0;
    this.skid = this.edge = this.compress = this.tumble = 0;
    this.pose = defaultPose();
    this.model.resetMotion();
    this.popSeen = 0;
    this.boardDown = false;
    this.secondPhase = this.gripPhase = this.grabAmount = 0;
    this.gripClearance = 1;
    this.grabSpin = this.grabFlip = 0;
    this.bombing = false;
    this.spinVel = this.flipVel = 0;
    this.grab = null;
    this.grind = null;
    this.alignYaw = null;
    this.landAlign = null;
    this.airUp.copy(UP);
    this.landNormalPred.copy(UP);
    this.landT = -1;
    this.recoil = this.predictedImpact = this.airTimeLeft = 0;
    this.ignoreRail = null;
    this.pressAmount = 0;
    this.butter = this.butterVel = this.butterHoldT = this.butterTurned = this.loose = 0;
    this.groundPress = this.groundPressT = this.pressNeutral = 0;
    this.pipe = null;
    this.pipeAir = null;
    this.pipeDir = null;
    this.pipeTurn = PIPE_TURN;
    this.visQ.setFromAxisAngle(UP, yaw);
    this.waitAt.copy(at);
    this.idleT = 0;
    this.model.hype.reset();
    this.hypeDue = true;
    this.hypeWait = HYPE.idleFirst;
    this.resetTrick();
    this.sync();
    this.prevPos.copy(at);
    this.currPos.copy(at);
    this.prevYaw = this.currYaw = yaw;
  }

  /** A cancelled touch or restart must not act like a loaded release. */
  cancelJumpInput() {
    this.jumpHeld = this.bombing = false;
    this.charge = this.jumpHold = this.popBuffer = this.popBufferCharge = 0;
    this.airJumpHold = this.airJumpHoldWas = 0;
  }

  despawn() {
    if (this.body) this.world.removeRigidBody(this.body);
    this.body = null;
    this.collider = null;
    this.object.visible = false;
    this.clearTouchdown();
  }

  // ===================================================================== physics

  /** Called before every fixed physics step. */
  prePhysics(input: RideInput, dt: number) {
    if (!this.body) return;
    this.input = input;
    if (this.carried) return;
    if (this.touchdown.age >= 0) this.touchdown.age++;
    if (this.state !== 'ride' || this.onMetal) {
      this.save = null;
      if (this.state !== 'air') this.nollieTip = 0;
    }
    // Let go before reaching for a different edge, even when changing hands.
    // A time-based curve stays bounded through slow frames.
    if (this.pose.grab !== this.grab) {
      this.gripPhase = Math.max(0, this.gripPhase - dt / FEEL.grabRelease);
      if (!this.gripPhase) this.pose.grab = this.grab;
    }
    // The second hand can join a planted Indy without breaking its timer.
    // Hold the current shape as the whole grip releases, including on an edge change.
    if (!this.gripPhase) {
      this.secondPhase = this.grab === 'Indy' && input.pick === 'double' ? 1 : 0;
      this.gripClearance = 1;
    }
    if (this.grab && this.pose.grab === this.grab) {
      this.gripPhase = Math.min(1, this.gripPhase + dt / FEEL.grabReach);
      if (this.grab === 'Indy' && input.grab && (input.pick === 'double' || input.pick === 'indy' || !input.pick))
        this.secondPhase = input.pick === 'double' ? Math.min(1, this.secondPhase + dt / FEEL.grabReach)
          : Math.max(0, this.secondPhase - dt / FEEL.grabRelease);
    }
    this.grabAmount = THREE.MathUtils.smoothstep(this.gripPhase, 0, 1);

    this.sync();
    this.prevPos.copy(this.currPos);
    this.prevYaw = this.currYaw;
    this.grindCooldown = Math.max(0, this.grindCooldown - dt);
    this.sideHitCooldown = Math.max(0, this.sideHitCooldown - dt);
    this.popGrace = Math.max(0, this.popGrace - dt);
    // Where the board was before this step (feetNow still holds last step's).
    this.feetPrev.copy(this.feetNow);
    this.feetNow.copy(this.position).addScaledVector(UP, -this.foot);
    // A butter only lives on the snow; anything else (pipe, bail) takes the board as drawn.
    if (this.state !== 'ride' && this.butter !== 0) this.foldButter();
    if (this.state !== 'ride') this.loose = 0; // a slide never carries through the air into a landing

    if (this.waiting) {
      // Parked at the top: board across the hill, holding still.
      this.body.setTranslation({ x: this.waitAt.x, y: this.waitAt.y, z: this.waitAt.z }, true);
      this.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
      this.grounded = true;
      return;
    }
    this.hitSolid();
    this.lastVel.copy(this.velocity);
    this.jumpHold = input.jump && this.state !== 'air' && this.state !== 'bail' ? this.jumpHold + dt : 0;
    // Off the open snow (rails, pipe walls, wipeouts) the legs just recover.
    if (this.state === 'bail' || this.state === 'grind' || this.state === 'pipe') {
      this.legStep(new THREE.Vector3(), UP, dt);
      this.legPrevOk = false; // no stale board speed carried back onto the snow
    }
    if (this.state === 'bail') return this.bailStep(dt);
    if (this.state === 'grind') return this.grindStep(input, dt);
    if (this.state === 'pipe') return this.pipeStep(input, dt);
    if (this.state === 'air' && this.pipeAir && this.pipeAirStep(input)) return;

    this.probeGround();
    if (this.popGrace > 0 || this.pipeAir) this.grounded = false;
    // You can't land on snow you're moving away from: just after leaving a
    // lip the table can still be a hand's width below the board.
    if (this.grounded && this.state === 'air' && this.airTime < 0.15 && this.velocity.dot(this.contactNormal) > 0.5) this.grounded = false;
    // Lips and knuckles: when the snow drops away faster than you're moving
    // (velocity points out of the new surface), you launch instead of being
    // glued down onto the far side. This is what makes kickers pop.
    if (this.grounded && this.state === 'ride') {
      const out = this.velocity.dot(this.contactNormal);
      // Only on a convex edge: the new surface faces away from your path
      // more than the one you were just on.
      // Below the speed the legs can push the board down at, they follow
      // the drop instead (and run out of reach on a big one, see legStep).
      const change = out - this.velocity.dot(this.lastNormal);
      this.lipSamples = out > FEEL.legExtendSpeed && change > 0.9 ? this.lipSamples + 1 : 0;
      if (this.lipSamples >= 2 || (out > FEEL.legExtendSpeed && change > 2.3)) {
        this.grounded = false;
        this.absorbGap = 0;
      }
    }
    if (this.grounded) this.lastNormal.lerp(this.contactNormal, 1 - Math.exp(-dt / JUMP_CONFIG.normalWindow)).normalize();
    else this.lipSamples = 0;
    if (this.state === 'ride' && this.grounded && this.tryEnterPipe()) return;
    const v = this.stepVelocity.copy(this.velocity);

    // Ollie: hold to load, release to pop. A short grace period after leaving
    // a lip still counts, so you can pop off the end of a kicker.
    if (input.jump && (this.grounded || this.coyote > 0)) this.charge = Math.min(1, this.charge + dt / FEEL.chargeTime);
    const release = !input.jump && this.jumpHeld;
    const popNow = release && this.popGrace <= 0
      && ((this.grounded && this.state === 'ride') || (!this.grounded && this.coyote > 0));
    if (popNow) this.pop(v);
    if (!input.jump && !this.grounded && this.coyote <= 0) this.charge = 0;
    // Jump let go a moment before touching down: pop as soon as you land
    // instead of losing it. Holding it through the air loads it like on snow.
    this.airJumpHold = input.jump && this.state === 'air' && !this.grounded ? this.airJumpHold + dt : 0;
    this.popBuffer = Math.max(0, this.popBuffer - dt);
    // A hold in the air is a grab, not a jump, so letting go of it never pops on landing.
    if (release && !popNow && this.state === 'air' && this.popGrace <= 0 && !input.grab) {
      this.popBuffer = JUMP_CONFIG.buffer;
      this.popBufferCharge = Math.min(1, this.airJumpHoldWas / FEEL.chargeTime);
    }
    this.airJumpHoldWas = this.airJumpHold;
    this.jumpHeld = input.jump;
    // Hill bomb: hold JUMP (or F, or gamepad B) and push down on the snow (analog
    // or digital). It crouches deep while held, and letting go pops to max.
    // Not the touch ACTION stick: letting that go never pops.
    // The shortcut uses the same pop as releasing a bomb, including any
    // butter rotation already in progress. A single step can only pop once.
    const driftPop = input.driftPop && !input.jump && this.grounded && this.state === 'ride';
    const bombHeld = !driftPop && this.grounded && this.state === 'ride' && (input.brake > 0.6 || !!input.down) && (input.jump || (input.drift && input.butter === undefined));
    if (bombHeld) {
      this.bombing = true;
      this.charge = 1;
    }
    if (driftPop || (this.bombing && !bombHeld)) {
      this.bombing = false;
      // The JUMP button already popped on its own release (popTimer is set then).
      if (this.popTimer <= 0 && this.grounded && this.state === 'ride') {
        this.charge = 1;
        this.pop(v);
      }
    }

    // The snow's push on the board over the last step (the contact solver
    // and the ride code together), beyond carrying the rider's weight, went
    // into the legs, not the body: shoved up, they fold; pulled down (a
    // crest), they reach.
    const legN = this.legNormal.copy(this.contactNormal);
    if (this.grounded && this.state === 'ride' && this.legPrevOk) {
      // Net change in the board's normal speed: gravity's pull into the snow
      // and the snow holding up the rider's weight cancel out of it.
      this.legV -= this.velocity.dot(legN) - this.legPrevV.dot(legN);
    }

    // Coming down on a rail or box top is a grind, not a landing on snow.
    this.near = this.grounded;
    if (this.state === 'air' && this.grindCooldown <= 0 && this.tryGrind(v)) return;
    // Still clear above a rail or box, the ground probe can catch the
    // feature's edge on a slope: that isn't a landing yet.
    if (this.grounded && this.state === 'air' && this.clearAboveFeature()) this.grounded = false;
    if (this.grounded && this.state === 'air') {
      this.recordTouchdown(v);
      if (!this.land(v)) return; // bailed
      if (this.popBuffer > 0) {
        this.state = 'ride';
        this.popBuffer = 0;
        this.charge = Math.max(this.charge, this.popBufferCharge);
        this.pop(v);
      }
    }

    if (this.grounded) {
      this.state = 'ride';
      // A quick stand-up can still overlap the rail that caused the fall.
      if (this.ignoreRail) {
        const rail = this.ignoreRail;
        const here = this.railLocal(rail, _feet.copy(this.position).addScaledVector(UP, -this.foot), _loc);
        const len = railFrame(rail).len;
        if (here.t * len < -GRIND_OVERHANG || here.t * len > len + GRIND_OVERHANG
          || Math.abs(here.off) > rail.halfWidth + 0.3) this.ignoreRail = null;
      }
      this.alignYaw = null;
      this.coyote = JUMP_CONFIG.coyote;
      if (this.state === 'ride') this.groundTricks(input, dt);
      // While JUMP is held the stick aims the trick instead of braking
      // or tucking. It still steers (you line up the jump with it), less
      // once the board is buttering round.
      let ride = input;
      if (input.jump || (this.butter !== 0 && this.save !== 'nose')) {
        const r = this.rideIn;
        r.steer = input.steer * (this.butterHoldT > FEEL.butterDelay || Math.abs(this.butter) > 0.2 ? 0.12 : FEEL.windUpSteer);
        r.tuck = 0;
        r.brake = 0;
        r.jump = input.jump;
        r.grab = input.grab;
        ride = r;
      }
      this.ridePhysics(v, ride, dt);
    } else {
      if (this.state === 'ride') this.takeoff();
      this.coyote = Math.max(0, this.coyote - dt);
      this.airPhysics(input, dt);
    }

    // Air drag (less when tucked).
    // A hill bomb crouches low like a tuck and doesn't add brake drag, so it builds speed.
    const drag = this.grounded
      ? THREE.MathUtils.lerp(FEEL.dragNormal, FEEL.dragTuck, this.bombing ? 1 : input.tuck) + (this.bombing ? 0 : input.brake * FEEL.dragBrake)
      : FEEL.dragNormal * (this.flipVel || this.spinVel ? 1 : 0.85);
    const sp = v.length();
    if (sp > 0.01) v.multiplyScalar(Math.max(0, 1 - drag * sp * dt));

    this.snapTree(v, dt);
    this.legStep(v, legN, dt);
    this.legPrevOk = this.grounded && this.state === 'ride' && this.popGrace <= 0;
    this.legPrevV.copy(v);

    if (this.grindCooldown <= 0) this.railMagnet(v, dt);
    this.near = this.grounded;
    if (this.grindCooldown <= 0 && this.tryGrind(v)) return;
    if (this.sideHit(v, dt)) return;
    if (this.state === 'air') this.lastAirVel.copy(v).addScaledVector(UP, -9.81 * dt);
    this.body.setLinvel({ x: v.x, y: v.y, z: v.z }, true);
  }

  /**
   * The legs: a well damped spring back to the riding stance, within their
   * reach. Folding all the way is a bump stop (the board physics already
   * took that hit). Reaching all the way while the body is still moving
   * away from the board means the body lifts the board off the snow, with
   * the body's share of that speed.
   */
  private legStep(v: THREE.Vector3, n: THREE.Vector3, dt: number) {
    const F = FEEL;
    // Resist bottoming out on hard hits without changing extension or pop.
    // Blend out as the knees unweight, so the damper cannot add launch speed.
    if (this.legV >= 0) this.impactDamping = 0;
    const deep = this.impactDamping * THREE.MathUtils.smoothstep(-this.legX, 0.16, F.legCompress);
    const w = F.legFreq;
    this.legV += (-w * w * this.legX - 2 * (F.legDamping + 0.35 * deep) * w * this.legV) * dt;
    this.legX += this.legV * dt;
    if (this.legX < -F.legCompress) {
      this.legX = -F.legCompress;
      if (this.legV < 0) this.legV = 0;
    }
    if (this.legX > F.legExtend) {
      this.legX = F.legExtend;
      if (this.legV > 0) {
        if (this.state === 'ride' && this.grounded) {
          v.addScaledVector(n, this.legV * F.bodyMassShare);
          // A real lift-off only when the body is really going: a few cm/s
          // just leaves the board light for a moment, it doesn't hop.
          if (this.legV * F.bodyMassShare > 0.6) this.popGrace = Math.max(this.popGrace, 2 / 60);
        }
        this.legV = 0;
      }
    }
  }

  private endAir() {
    if (this.airTicks) this.lastAir = this.airTime;
    this.airTicks = 0;
  }

  /** Called after every fixed physics step. */
  postPhysics() {
    if (!this.body || this.carried) return;
    const t = this.body.translation();
    this.currPos.set(t.x, t.y, t.z);
    this.currYaw = this.yaw - this.butter;
    // Count the launch step. Landings read the completed flight in prePhysics.
    if (this.state === 'air') this.airTicks++;
    else this.endAir();
    if (this.state === 'bail' || !this.collider || this.velocity.lengthSq() < 9) return;
    // Only query narrow-phase contacts near the new marker cores.
    for (const prop of this.closeCallProps) {
      if (Math.abs(this.currPos.x - prop.center.x) > 1.2 || Math.abs(this.currPos.z - prop.center.z) > 1.2
        || Math.abs(this.currPos.y - prop.center.y) > prop.halfHeight + 1.2) continue;
      this.propContact = false;
      this.world.contactPair(this.collider, prop.collider, this.readPropContact);
      if (!this.propContact) continue;
      const impact = this.velocity.length();
      this.sync();
      this.reportTrick('bail', false, impact, false, 'Obstacle hit');
      this.enterBail(impact);
      this.endAir();
      break;
    }
  }

  private ridePhysics(v: THREE.Vector3, input: RideInput, dt: number) {
    const F = FEEL;
    const G = 9.81;
    // Two normals: the board's plane (fitted to nose, tail and both edges, so
    // it changes smoothly across terrain facets) sets the riding frame; the
    // snow right under the rider is what the velocity must stay on.
    const n = this.groundNormal;
    const cn = this.contactNormal;

    // ---- follow the surface without losing speed
    // Where the slope changes, the velocity from the last step points a little
    // into (or out of) the new surface. The snow pushes back at right angles,
    // which turns the velocity without slowing it, so redirect that part along
    // the surface instead of deleting it. This step's own gravity into the
    // snow is not redirected (that would invent speed).
    const normal = v.dot(cn);
    const tang = this.rideTangent.copy(v).addScaledVector(cn, -normal);
    const tsp = tang.length();
    const redirect = normal > 0 ? normal : Math.max(0, -normal - G * cn.y * dt * 1.05);
    if (tsp > 0.5 && redirect > 0 && redirect < 0.5 * tsp) tang.multiplyScalar(Math.sqrt(tsp * tsp + redirect * redirect) / tsp);
    // Legs reaching down to keep the board on a roller: ease onto the snow.
    const stick = this.absorbGap > 0 ? -Math.min(3, this.absorbGap / dt) * 0.5 : 0;
    // How hard a concave transition (a bank, the foot of a wall, a
    // compression) is pushing the board into the snow, as an acceleration.
    const pushIn = normal < 0 && redirect > 0 && redirect < 0.5 * tsp ? redirect / dt : 0;
    this.pushIn += (Math.min(3 * G, pushIn) - this.pushIn) * (1 - Math.exp(-12 * dt));
    const keepNormal = redirect > 0 && redirect < 0.5 * tsp ? stick : Math.min(normal, 0.5) + stick;

    const speed = tang.length();
    // The board's frame on the snow underfoot (velocity is exact in this plane).
    const f = this.rideHeading.set(Math.sin(this.yaw), 0, Math.cos(this.yaw));
    f.addScaledVector(cn, -f.dot(cn)).normalize();
    const side = this.rideSide.crossVectors(cn, f).normalize();
    // Express the surface velocity in the board's frame (along the board / across it).
    let along = tang.dot(f);
    let lat = tang.dot(side);

    // ---- which edge: heelside or toeside
    // Steering right on a regular stance riding forward is a heelside turn;
    // goofy or riding switch flips it. Each edge has its own engagement speed and grip.
    const dir = along >= -0.5 ? 1 : -1;
    const wantHeel = input.steer * this._stance * dir > 0;
    const heel = this.edge * this._stance * dir > 0;
    const edgeRate = Math.abs(input.steer) > 0.05 ? (wantHeel ? F.heelEdgeRate : F.toeEdgeRate) : Math.max(F.heelEdgeRate, F.toeEdgeRate);
    const edgeGripShare = heel ? F.heelGrip : F.toeGrip;

    // Edge: the board rolls onto its edge over a moment rather than instantly.
    // Progressive: a light touch tips it a little (a wide arc), holding it
    // drives it fully over (the tightest arc the speed allows).
    // Drift: the edge lets go, so the turn is looser and the grip lower (see FEEL.driftEdge).
    const drift = input.drift ? 1 : 0;
    const edgeTarget = input.steer * Math.min(1, 0.35 + speed / 10) * (1 - drift * (1 - F.driftEdge));
    // Letting the edge go (easing off, or crossing to the other edge) is
    // quicker than rolling onto it: knees and ankles flatten the board fast,
    // so a centred stick stops the turn instead of carving on for a while.
    const releasing = Math.abs(edgeTarget) < Math.abs(this.edge) || edgeTarget * this.edge < 0;
    const rate = releasing ? Math.max(edgeRate, F.edgeReleaseRate) : edgeRate;
    this.edge += (edgeTarget - this.edge) * (1 - Math.exp(-rate * dt));
    const E = Math.abs(this.edge);

    // Steering follows the edge. At a crawl you just pivot the board; at speed
    // the edge carves an arc whose tightest radius is set by how hard the edge
    // can grip (carveG), so the faster you go, the wider your turns. Add brake
    // to throw the tail out: a tighter skidded turn that scrubs speed.
    const crawl = Math.min(1, speed / 5);
    const steer = THREE.MathUtils.lerp(input.steer, this.edge, crawl);
    const carveG = F.carveG * edgeGripShare;
    const carveR = Math.max(F.carveRadiusMin, (speed * speed) / (carveG * G));
    const radius = carveR * THREE.MathUtils.lerp(1, F.skidRadius, input.brake);
    const turn = THREE.MathUtils.lerp(F.turnRateSlow, speed / radius, crawl);
    const slide = input.drift && input.butter !== undefined;
    this.loose = slide ? Math.min(1, this.loose + F.looseIn * dt) : Math.max(0, this.loose - F.looseOut * dt);
    const loose = this.loose * THREE.MathUtils.smoothstep(speed, 2, 6);
    if (loose > 0) {
      // The board swings out to an angle from its path and the path comes round under the grip below.
      const path = Math.atan2(tang.x, tang.z) + (dir > 0 ? 0 : Math.PI);
      const off = wrapPi(this.yaw - path) + input.steer * F.looseAngle * this.loose;
      this.yaw -= THREE.MathUtils.lerp(steer * turn, THREE.MathUtils.clamp(off * F.looseSwing, -F.landAlignRate, F.landAlignRate), loose) * dt;
    } else this.yaw -= steer * turn * dt;
    if (this.landAlign !== null) {
      // Settling the board after a slightly crooked landing (forward or switch).
      // The rider twists it straight at a body's pace; meanwhile the board
      // skids (the grip below scrubs the sideways speed), which is what a
      // crooked landing costs.
      const d = wrapPi(this.landAlign - this.yaw);
      this.yaw += THREE.MathUtils.clamp(d * 8, -F.landAlignRate, F.landAlignRate) * dt;
      if (Math.abs(d) < 0.02 || Math.abs(input.steer) > 0.3) this.landAlign = null;
    }
    // The board turned: re-express the velocity against its new heading.
    f.set(Math.sin(this.yaw), 0, Math.cos(this.yaw));
    f.addScaledVector(cn, -f.dot(cn)).normalize();
    side.crossVectors(cn, f).normalize();
    along = tang.dot(f);
    lat = tang.dot(side);

    // ---- edge grip (a force limit, like friction)
    // Too steep to hold an edge: past ~32° the board starts to wash out and
    // by ~42° you just slide back down, however hard you carve.
    // What matters is how hard the board is pressed into the snow compared
    // with gravity pulling it down the slope, so carving into a bank or up a
    // transition (which presses you in) holds an edge on steeper snow than a
    // slow traverse across it.
    const support = n.y + this.pushIn / G;
    const steep = 1 - THREE.MathUtils.smoothstep(support, 0.74, 0.85);
    const engaged = THREE.MathUtils.smoothstep(E, 0.05, 0.6);
    const edgeG = THREE.MathUtils.lerp(THREE.MathUtils.lerp(F.gripFlatG, F.gripEdgeG * edgeGripShare, engaged), F.gripBrakeG, input.brake) * (1 - 0.85 * steep) * (1 - drift * (1 - F.driftGrip));
    // Sliding, the pull goes by how far the board is across its path, so a centred stick runs straight.
    const gripG = loose > 0 ? THREE.MathUtils.lerp(edgeG, F.looseGripG * (1 - 0.85 * steep), loose) : edgeG;
    const aGrip = gripG * G * Math.max(0.3, n.y);
    this.slip = Math.abs(lat);
    this.contact.copy(this.position).addScaledVector(cn, -this.surfaceDist);
    this.across.copy(side);
    const newLat = moveToward(lat, 0, aGrip * dt);
    // A clean carve (velocity close to where the board points) keeps its
    // speed; a sideways skid throws most of the slide away into the snow.
    const slipAngle = Math.atan2(Math.abs(lat), Math.abs(along) + 0.5);
    // A drift is a planned slide, so it doesn't scrub speed like a skid does.
    const skidding = Math.max(input.brake, THREE.MathUtils.smoothstep(slipAngle, 0.12, 0.5) * (1 - Math.max(drift, loose)));
    const keep = F.carveKeep * (1 - skidding * F.skidScrub) * (1 - steep);
    const sgn = along >= 0 ? 1 : -1;
    along = sgn * Math.sqrt(along * along + (lat * lat - newLat * newLat) * keep);
    lat = newLat;
    // Sideways force of the turn (what the rider leans against).
    this.carveAccel = THREE.MathUtils.clamp(steer * turn * speed, -carveG * G, carveG * G);

    // ---- push (skating) at a crawl on gentle ground only; at speed a tuck just cuts drag
    if (input.tuck > 0 && !input.jump && Math.abs(along) < F.pushMaxSpeed && Math.sqrt(1 - n.y * n.y) < F.pushMaxSlope) {
      along += (along >= 0 ? 1 : -1) * input.tuck * F.pushAccel * (1 - Math.abs(along) / F.pushMaxSpeed) * dt;
    }

    // ---- friction: Coulomb, from how hard the board presses into the snow
    // (gravity's share into the slope plus the load of the turn), plus extra
    // when an edge is cutting in. Braking is a skid: friction rises toward a
    // full sideways scrape, with a little extra at a crawl to finish the stop.
    // Friction slows the board along its direction of travel, and it scales
    // with the snow's normal force only (gravity's part into the slope, plus a
    // transition's push). The carve's sideways force is carried by the edge
    // gripping (tangential, no slip), so it must not add to the friction load:
    // doing that taxed every turn as if the base were sliding (Phase 2 finding).
    const load = G * Math.max(0, cn.y) + this.pushIn;
    const mu = F.snowMu + F.edgeMu * E * (1 - input.brake) + F.brakeMu * input.brake + F.driftMu * drift * THREE.MathUtils.smoothstep(slipAngle, 0.05, 0.4);
    const decel = mu * load + input.brake * F.brakeLowSpeed * (1 - Math.min(1, Math.abs(along) / 6));
    const vs = Math.hypot(along, lat);
    if (vs > 1e-4) {
      const k = Math.max(0, vs - decel * dt) / vs;
      along *= k;
      lat *= k;
    }

    v.copy(f).multiplyScalar(along).addScaledVector(side, lat).addScaledVector(cn, keepNormal);
  }

  /**
   * Tricks on the snow, holding jump:
   *  - stick held sideways: the board butters / pivots round on the snow.
   *    Let the stick go and it settles on the nearest 180 (a ground 180 or
   *    360, riding away switch or forward); let jump go and it pops,
   *    carrying the rotation into the air.
   *  - stick pushed up / down: nose / tail press.
   */
  private groundTricks(input: RideInput, dt: number) {
    const F = FEEL;
    const k = 1 - Math.exp(-10 * dt);
    if (this.save) {
      this.saveTime += dt;
      if (this.save === 'nose') {
        // Pivot independently of the travel vector. Fold without reportGround.
        const prev = this.butter;
        this.butter = this.saveTurn * Math.PI * THREE.MathUtils.smoothstep(this.saveTime, 0, 0.78);
        this.butterVel = (this.butter - prev) / dt;
        if (this.saveTime >= 0.78) {
          this.foldButter();
          this.landAlign = null;
          this.save = null;
        }
        return;
      }
      if (this.saveTime >= (this.save === 'back' ? 1.1 : 0.72)) this.save = null;
    }
    // Drift on the snow with a steer is a butter (F or gamepad B, not JUMP). The touch ACTION stick asks for one itself.
    const side = input.butter ?? (input.drift && Math.abs(input.steer) > 0.5 ? Math.sign(input.steer) : 0);
    this.butterHoldT = side ? this.butterHoldT + dt : 0;
    if (side && this.butterHoldT > F.butterDelay) {
      this.butterVel = approach(this.butterVel, side * F.butterRate, F.butterAccel * dt);
    } else {
      // Settle on the nearest clean way round (keeping momentum: a pivot
      // that's well past halfway finishes the 180).
      const ahead = this.butter + this.butterVel * 0.12;
      const target = Math.round(ahead / Math.PI) * Math.PI;
      const want = THREE.MathUtils.clamp((target - this.butter) * 9, -F.butterRate, F.butterRate);
      this.butterVel = approach(this.butterVel, want, F.butterAccel * 1.5 * dt);
      if (Math.abs(target - this.butter) < 0.02 && Math.abs(this.butterVel) < 0.6) {
        this.butter = target;
        this.butterVel = 0;
      }
    }
    this.butter += this.butterVel * dt;
    // Past a 180 the board really has come round: the physics rides it
    // switch from here (same line, other end first).
    if (Math.abs(this.butter) >= Math.PI - 1e-3) {
      const s = Math.sign(this.butter);
      this.yaw = wrapPi(this.yaw - s * Math.PI);
      this.butter -= s * Math.PI;
      this.butterTurned += s * Math.PI;
      this.landAlign = null;
    }
    if (this.butter === 0 && this.butterVel === 0 && this.butterTurned !== 0) {
      const deg = Math.round(Math.abs(this.butterTurned) / Math.PI) * 180;
      const fs = this.butterTurned * this.stance > 0;
      this.butterTurned = 0;
      this.reportGround(`${fs ? 'Frontside' : 'Backside'} butter ${deg}`, deg);
    }
    // Nose / tail press while loading the pop.
    const fl = input.jump ? input.tuck - input.brake : 0;
    const press = Math.abs(fl) > 0.35 ? Math.sign(fl) : 0;
    // Loading for a flip looks like a press. Only name it after a deliberate
    // return to neutral on the snow, still holding jump. A pop cancels it.
    if (!press && input.jump && this.groundPressT >= F.pressNamed) {
      this.pressNeutral += dt;
      if (this.pressNeutral >= 0.13) {
        this.reportGround(this.groundPress > 0 ? 'Nose press' : 'Tail press', 0);
        this.groundPress = this.groundPressT = this.pressNeutral = 0;
      }
    } else {
      if (this.pressNeutral || press !== this.groundPress) this.groundPressT = 0;
      this.pressNeutral = 0;
      this.groundPress = press;
      if (press) this.groundPressT += dt;
    }
    this.pressAmount += (press - this.pressAmount) * k;
  }

  /** Make the drawn butter angle the board's real heading. */
  private foldButter() {
    if (this.butter === 0) return;
    this.yaw = wrapPi(this.yaw - this.butter);
    this.butter = this.butterVel = this.butterTurned = 0;
  }

  /** A trick done on the snow (butters, presses): scored like a clean landing. */
  private reportGround(name: string, spinDeg: number) {
    this.onTrick?.({ name, landing: 'clean', airTime: 0, spinDeg, flips: 0, grabs: [], grinds: [], perfect: false, impact: 0, ground: true });
  }

  private pop(v: THREE.Vector3) {
    // A real ollie pushes mostly off the snow but partly straight up, so
    // pops on steep ground don't fling you down the hill.
    if (this.popGrace > 0) return;
    // Off a kicker the ramp does most of the work; the pop just adds a little snap.
    let onKicker = false;
    for (const k of this.kickers) {
      const dx = this.position.x - k.lip.x, dz = this.position.z - k.lip.z;
      if (Math.hypot(dx, dz) < Math.max(5, k.halfWidth + 2) && Math.abs(this.position.y - k.lip.y) < 2.5) {
        onKicker = true;
        break;
      }
    }
    const n = this.popNormal.copy(onKicker ? this.lastNormal : this.grounded ? this.groundNormal : UP);
    // On a kicker, the mostly-up pop keeps the takeoff moving forward.
    if (onKicker && n.x * v.x + n.z * v.z < 0) { n.x = -n.x; n.z = -n.z; }
    const upShare = onKicker ? JUMP_CONFIG.worldUpShare : 0.4;
    n.multiplyScalar(1 - upShare).addScaledVector(UP, upShare).normalize();
    v.addScaledVector(n, (FEEL.popBase + this.charge * FEEL.popCharged) * (onKicker ? FEEL.kickerPop : 1));
    this.legV = Math.max(this.legV, 2.5); // the pop is the legs driving straight
    this.onPop?.(this.charge);
    this.popTimer = 0.16;
    this.charge = 0;
    this.popGrace = JUMP_CONFIG.lockout;
    this.popBuffer = 0;
    this.coyote = 0;
    // An actual pop off the loaded nose can launch a 180.
    const nollie = this.grounded && this.save === 'nose' && this.saveTime < 0.24
      && Math.abs(this.input.steer) > 0.35;
    this.grounded = false;
    if (this.state !== 'air') this.takeoff();
    this.latchHeld(v);
    if (nollie) {
      // Seed angular velocity only. Air assist and scoring still use actual rotation.
      this.autoSpin = Math.sign(this.input.steer) * Math.PI;
      this.spinVel = Math.sign(this.input.steer) * 3.7;
      this.nollieTip = this.saveLead * 0.26;
    }
  }

  private takeoff() {
    // Carry the drawn heading, never count assisted ground rotation as air spin.
    if (this.save === 'nose') this.foldButter();
    this.save = null;
    this.nollieTip = 0;
    this.approachSpeed = Math.hypot(this.velocity.x, this.velocity.z);
    this.state = 'air';
    this.endAir(); // A buffered pop can land and launch in the same step.
    // The board leaves still lying on the snow it was riding.
    this.airUp.copy(this.contactNormal.y > 0.3 ? this.contactNormal : UP);
    // Leaving the snow riding backwards (tail first) makes it a switch trick.
    this.switchTakeoff = this.velocity.lengthSq() > 4 && this.velocity.dot(this.heading) < 0;
    this.autoSpin = 0;
    this.groundPress = this.groundPressT = this.pressNeutral = 0;
    this.pressAmount = 0; // don't reapply the loading pose when the board touches down
    this.spinVel = 0;
    this.flipVel = 0;
    this.spinAccum = 0;
    this.flipAccum = 0;
    this.grabSpin = this.grabFlip = 0;
    this.pitch = 0;
    // A butter carries into the air: the board is already part way round.
    if (this.butter !== 0) {
      this.yaw = wrapPi(this.yaw - this.butter);
      this.spinAccum = this.butter;
      this.spinVel = this.butterVel;
      this.butter = 0;
      this.butterTurned = 0;
      if (Math.abs(this.butterVel) > 1) this.autoSpin = Math.sign(this.butterVel) * (Math.ceil(Math.abs(this.spinAccum) / Math.PI - 0.05) * Math.PI || Math.PI);
    }
    this.grab = null;
    this.grabTime = 0;
    this.grabs = [];
    this.latchHeld(null);
    // Grinds that led into this air are kept so the trick name strings them together.
  }

  /**
   * A direction held as the rider leaves the snow: a trick, or just riding?
   * A jump is deliberate, so a direction held through a pop turns the rider at
   * once, however long it was held (Logen, 2026-12-25). Two pops can't be
   * flipped, so there up or down stays riding: a hop too short for a flip, and
   * one onto a rail or box. Rolling off a lip without a pop is always riding.
   */
  private latchHeld(popped: THREE.Vector3 | null) {
    const x = airX(this.input), y = airY(this.input);
    this.flipTuck = 1;
    this.spinPeak = 0;
    this.spinLatch = !popped && Math.abs(x) > SPIN_DEAD ? x : 0;
    this.flipLatch = Math.abs(y) > FLIP_REST && !(popped && this.flipRoom(popped)) ? y : 0;
  }

  /** Asked once, at a pop: does this flight have the air for a flip, and no rail or box where it comes down? */
  private flipRoom(v: THREE.Vector3) {
    const p = this.position, air = this.timeToLand(v, 0.1), reach = Math.hypot(v.x, v.z) * air + 3;
    if (air < FEEL.flipAir) return false;
    for (const rail of this.rails) {
      const len = railFrame(rail).len;
      if (Math.hypot(rail.a.x - p.x, rail.a.z - p.z) > reach + len) continue;
      let was = -Infinity;
      for (let t = 0; t <= air + 0.25; t += 0.04) {
        _pred.copy(p).addScaledVector(v, t);
        _pred.y -= this.foot + 4.905 * t * t;
        const at = this.railLocal(rail, _pred, _loc);
        if (at.d < was && Math.abs(at.d) <= 0.5 && Math.abs(at.t - 0.5) * len <= len / 2 + 1.5 && Math.abs(at.off) <= rail.halfWidth + 0.8) return false;
        was = at.d;
      }
    }
    this.flipTuck = THREE.MathUtils.lerp(FEEL.flipTight, 1, THREE.MathUtils.smoothstep(air, FEEL.flipAir, FEEL.flipTightAir));
    return true;
  }

  /** Seconds until this flight touches the top of a rail or box, looking `max` s ahead. Infinity = none. */
  private railTime(max: number) {
    const p = this.position, v = this.velocity, reach = Math.hypot(v.x, v.z) * max + 3;
    let first = Infinity;
    for (const rail of this.rails) {
      if (rail === this.ignoreRail) continue;
      const len = railFrame(rail).len;
      if (Math.hypot(rail.a.x - p.x, rail.a.z - p.z) > reach + len) continue;
      let was = 0;
      for (let t = 0; t <= max && t < first; t += 0.04) {
        _pred.copy(p).addScaledVector(v, t);
        _pred.y -= this.foot + 4.905 * t * t;
        const at = this.railLocal(rail, _pred, _loc);
        if (was > 0 && at.d <= 0.05) {
          if (at.d > -0.6 && at.t * len >= -GRIND_OVERHANG && at.t <= 1 && Math.abs(at.off) <= rail.halfWidth + 0.3) first = t - 0.04 * (0.05 - at.d) / (was - at.d);
          break;
        }
        was = at.d;
      }
    }
    return first;
  }

  private airPhysics(input: RideInput, dt: number) {
    const F = FEEL;
    // Spin with left/right, flip with up/down. Rotation winds up and settles quickly.
    // Read straight from the stick or keys, so the first turn comes on the step the push arrives.
    const side = airX(input), flipIn = airY(input);
    this.spinLatch = stillHeld(this.spinLatch, side, SPIN_DEAD);
    this.flipLatch = stillHeld(this.flipLatch, flipIn, FLIP_REST);
    const eta = this.timeToLand();
    const tLand = Math.max(0.12, eta - 0.08);
    // Landing assist: in the last moment before touchdown the rider stops
    // taking new rotation and sets the board down on the nearest clean
    // orientation, so landings come from skill on the timing, not luck.
    const assisting = tLand < F.assistWindow;
    // A spin that comes down on a rail or box needs longer to settle: metal
    // catches a board that still turns and swings it on, across the rail.
    const tRail = this.spinVel || this.spinAccum || side ? this.railTime(tLand + 0.2) : Infinity;
    // Start extending the legs before either glove has to clear the deck.
    // Use the unclamped flight forecast. This affects only the drawn grip.
    if ((this.gripPhase || this.secondPhase || this.gripClearance < 1) && this.popGrace <= 0) {
      const rail = this.spinVel || this.spinAccum || side ? tRail : this.railTime(0.32);
      const room = THREE.MathUtils.smoothstep(Math.min(eta, rail), 0.055, 0.31);
      this.gripClearance = Math.min(this.gripClearance, room);
    }
    const toRail = tRail < F.spinSettle;
    const tSpin = toRail ? Math.max(0.02, tRail) : tLand;
    // How fast you can spin depends on the momentum you took off with.
    const spinTop = F.spinMax * THREE.MathUtils.lerp(F.spinSlowShare, 1, THREE.MathUtils.smoothstep(this.speed, 5, F.spinFullSpeed));
    // The stick is yours the whole way up and down: hold it to keep
    // spinning or flipping (720s, doubles, more if the air is there), ease
    // off to slow down, push the other way to stop or reverse. Only the last
    // moment before touchdown belongs to the landing assist.
    // At a pop the snow just left still reads as a landing: the stick doesn't wait for that.
    const free = !assisting || this.popGrace > 0;
    // Ease off or let go near the end of the air and the rider spots the landing:
    // arms out, the spin stops on the clean half turn within reach.
    this.spinPeak = side * this.spinPeak < 0 ? side : Math.abs(side) > Math.abs(this.spinPeak) ? side : this.spinPeak;
    const settle = (toRail || (tLand < F.spinSettle && Math.abs(side) <= Math.max(F.settleEase, Math.abs(this.spinPeak) - 0.15))) && this.popGrace <= 0 && !this.autoSpin && !this.pipeAir;
    const spinIn = free && !settle && (!toRail || this.popGrace > 0) && Math.abs(side) > SPIN_DEAD && !this.spinLatch ? side : 0;
    const flipCmd = free && Math.abs(flipIn) > 0.3 && !this.flipLatch ? flipIn : 0;
    // Trick assist: once you've let go, a spin or flip that is well under way
    // commits and finishes exactly on the next clean orientation by the time
    // you land; a small one unwinds. No more half-rotated "dying duck".
    this.airTimeLeft = tLand;
    this.spinRemaining = 0;
    this.flipRemaining = 0;
    if (spinIn) {
      // The body winds into a spin and builds speed; it doesn't snap to full rate.
      // Kept over, it goes on building, slowly, up to the assist's own limit:
      // the longer you hold, the more of a big jump's air a 900 or 1080 gets.
      // Coming down it eases back to full speed, so there is still time to settle.
      const full = Math.abs(spinIn) * spinTop, now = this.spinVel * Math.sign(spinIn);
      const top = Math.max(full, Math.min(full * F.assistBoost, F.assistAccel * tSpin));
      this.spinVel = approach(this.spinVel, Math.sign(spinIn) * top, (now >= full && now < top ? F.spinBuild : F.spinAccel) * dt);
    } else {
      const acc = Math.abs(this.spinAccum);
      const auto = this.autoSpin && (acc < 0.05 || Math.sign(this.autoSpin) === Math.sign(this.spinAccum));
      const dirS = auto ? Math.sign(this.autoSpin) : Math.sign(this.spinAccum) || 1;
      // Like flips: where the spin would coast to under its own momentum, then
      // the next clean 180 at or past that point. A spin you've thrown keeps
      // going round to land switch (or forward); it never unwinds back to
      // where you started. Only a tiny nudge with no momentum settles back.
      const As = settle ? F.settleAccel : F.assistAccel;
      const vS = Math.max(0, this.spinVel * dirS);
      const coastS = acc + (vS * vS) / (2 * As);
      let target = Math.ceil(coastS / Math.PI - 0.12) * Math.PI;
      if (target > acc && (target - acc) / Math.max(spinTop * 0.9, vS) > tSpin + 0.05) {
        // Not enough air to coast round to that one: settle on the next
        // clean 180 instead if there's air for it (a spin carried off a rail
        // or thrown late), else undo a spin that has barely started.
        const next = Math.ceil(acc / Math.PI - 0.02) * Math.PI;
        if (next > acc && (next - acc) / Math.max(spinTop * 0.9, vS) <= tSpin + 0.05) target = next;
        else if (acc < 0.5) target = Math.floor(acc / Math.PI) * Math.PI;
      }
      if (settle && acc > 0.3) {
        // Where the board can be at touchdown, from braking hardest to turning on hardest.
        const stop = Math.min(vS / As, tSpin), back = tSpin - stop;
        const lo = acc + vS * stop - (As * stop * stop) / 2 - Math.min(3 * back, (As * back * back) / 4);
        const hi = acc + Math.min(spinTop * F.assistBoost * tSpin, vS * tSpin + (As * tSpin * tSpin) / 4);
        // The first clean half turn ahead if it is in there, or so close that it lands straight, else the nearest one.
        const ahead = Math.ceil(acc / Math.PI - 0.02) * Math.PI, past = ahead - Math.PI;
        target = ahead > hi + F.cleanYaw && Math.max(lo - past, 0) < ahead - hi ? past
          : ahead < lo && ahead + Math.PI - hi < lo - ahead ? ahead + Math.PI : ahead;
      }
      // A carried butter finishes if there's air for it.
      if (auto) target = Math.max(target, Math.max(Math.abs(this.autoSpin) - Math.PI, Math.min(Math.abs(this.autoSpin), Math.floor((acc + spinTop * 1.1 * tSpin) / Math.PI) * Math.PI)));
      const remaining = target - acc;
      const active = acc > 0.05 || auto;
      // The assist can only spin you as fast as a rider can actually rotate.
      // Settling, it gets there early and slows to a stop, inside what the assist can brake.
      // Metal takes a board turning slower than 2 rad/s as settled (tryGrind).
      // On snow only being straight counts, so with no time to stop it still turns all the way.
      const early = (toRail || settle) && remaining > 0 ? Math.min(1.3 * remaining / tSpin, Math.sqrt(1.4 * As * remaining), toRail && remaining < 0.3 ? 1 + 0.5 * As * tSpin : Infinity) : 0;
      const pace = early && (toRail || early > remaining / tSpin) ? early : remaining / tSpin;
      const desired = active ? dirS * THREE.MathUtils.clamp(pace, -3, spinTop * F.assistBoost) : 0;
      this.spinRemaining = active && Math.abs(remaining / tSpin) <= spinTop * F.assistBoost ? dirS * remaining : 0;
      // Let go and the rotation carries on under its own momentum; the
      // assist only nudges it (limited torque) to finish on a clean angle.
      this.spinVel = approach(this.spinVel, desired, As * dt);
      // Fine alignment with the direction of travel when the rotation is done.
      if ((Math.abs(remaining) < 0.35 || assisting) && !this.pipeAir) {
        const flat = this.velocity.clone().setY(0);
        if (flat.lengthSq() > 4) {
          let d = wrapPi(Math.atan2(flat.x, flat.z) - (this.yaw + this.grabSpin));
          if (Math.abs(d) > Math.PI / 2) d = wrapPi(d - Math.PI); // switch is fine
          // Counter-rotating the upper body trims the board, but only so fast:
          // a rotation that ends crooked late still lands crooked.
          if (Math.abs(d) < 0.55) this.yaw += THREE.MathUtils.clamp(d * 3, -F.airYawTrim, F.airYawTrim) * dt;
        }
      }
    }
    const tight = this.flipTuck > 1 && Math.abs(this.flipAccum) < TAU, flipMax = F.flipMax * (tight ? this.flipTuck : 1);
    if (flipCmd) {
      // A short pop has no air for a slow flip: a stick part way over, or over to one side, gives the full speed.
      this.flipVel = approach(this.flipVel, (tight ? Math.sign(flipCmd) : flipCmd) * flipMax, (tight ? 1.2 : 1) * F.flipAccel * dt);
    } else {
      const acc = Math.abs(this.flipAccum);
      const dirF = Math.sign(this.flipAccum) || 1;
      // Where the flip would coast to if the assist just braked it, then the
      // next full turn at or past that point. A flip that's properly going
      // always carries on round; it never stops and rolls back (the "half
      // flip"). Only a flip that has barely started, with no air left to
      // finish it, is undone.
      const A = F.assistAccel * (tight ? 1.6 : 1.15);
      const vIn = Math.max(0, this.flipVel * dirF);
      const coast = acc + (vIn * vIn) / (2 * A);
      let target = Math.ceil(coast / TAU - 0.03) * TAU;
      const need = target - acc;
      const reachable = need <= 0 || need / Math.max(flipMax * 0.8, vIn) < tLand + 0.05;
      if (!reachable) {
        // No air to carry on round into another flip: stop on the next
        // full turn if there's air for that, else undo a flip that has
        // barely started.
        const next = Math.ceil(acc / TAU - 0.03) * TAU;
        if (next >= acc - 0.2 && (next - acc) / Math.max(flipMax * 0.8, vIn) < tLand + 0.05) target = next;
        else if (acc < 0.6) target = Math.floor(acc / TAU) * TAU;
      }
      const remaining = target - acc;
      const activeF = acc > 0.05;
      const desired = activeF ? dirF * THREE.MathUtils.clamp(remaining / tLand, -4, flipMax * F.assistBoost) : 0;
      this.flipRemaining = activeF && Math.abs(remaining / tLand) <= flipMax * F.assistBoost ? dirF * remaining : 0;
      // Open up in the last 120 ms of landing assist. Allow 0.32 rad of
      // follow-through inside the 0.44 rad catch window, never add spin.
      // At 60 Hz the extra brake can remove at most 0.8 rad/s per step.
      const left = Math.round(acc / TAU) * TAU - acc;
      // Keep braking through a small overshoot. Beyond level, remaining
      // speed adds to the tilt instead of helping the board flatten.
      const limit = left < 0 ? 3.5 : 4;
      const hit = vIn > limit && acc > Math.PI && left >= -0.2 && left < 1.4
        && this.grindCooldown <= 0 ? this.railTouchTime() : 0;
      if (hit > 0 && left <= vIn * hit + 0.32) {
        const aim = THREE.MathUtils.clamp((left - 0.32) / hit, limit, vIn);
        this.flipVel = approach(this.flipVel, dirF * aim, 48 * dt);
      } else this.flipVel = approach(this.flipVel, desired, A * dt);
      // Settle the nose level for touchdown once the flip is done.
      if (assisting && Math.abs(remaining) < 0.35) this.pitch -= THREE.MathUtils.clamp(wrapPi(this.pitch) * 4, -F.airPitchTrim, F.airPitchTrim) * dt;
    }
    if (this.alignYaw !== null) {
      if (spinIn) this.alignYaw = null;
      else {
        const d = wrapPi(this.alignYaw - this.yaw);
        this.yaw += THREE.MathUtils.clamp(d * 9, -7, 7) * dt;
        if (Math.abs(d) < 0.02) this.alignYaw = null;
      }
    }
    // Keep the stick's angular momentum and landing targets independent
    // of the grip. A hand near the bindings shortens the lever, a reach
    // to a tip lengthens it. Inertia varies with squared reach. Model only
    // the wind-up: at a steady rate the rider holds the same commanded pace.
    let response = 0;
    if ((this.spinVel || this.flipVel) && this.pose.grab && this.grabAmount && !this.pipeAir && !this.rescued && tLand > F.spinSettle) {
      const reach = GRAB_TARGETS[this.pose.grab].point.z;
      // A pure flip normally skips the spin controller's rail prediction.
      const clear = this.spinVel || this.spinAccum || side ? tRail : this.railTime(F.spinSettle + F.assistWindow);
      const room = THREE.MathUtils.smoothstep(Math.min(tLand, clear), F.spinSettle, F.spinSettle + F.assistWindow);
      response = (0.018 - 0.07 * reach * reach) * this.grabAmount * room;
    }
    // Apply just the change in angle. Opening the hand returns the lead
    // or lag before landing assist. No velocity is stored by a grab.
    const spin = this.spinVel * response, flip = this.flipVel * response;
    this.yaw -= this.spinVel * dt + (spin - this.grabSpin);
    this.spinAccum += this.spinVel * dt;
    // Flip commands follow travel. Board-local pitch reverses on switch takeoff.
    this.pitch += (this.switchTakeoff ? -1 : 1) * (this.flipVel * dt + (flip - this.grabFlip));
    this.grabSpin = spin;
    this.grabFlip = flip;
    this.flipAccum += this.flipVel * dt;

    // Spot the landing: bend and extend to tilt the board toward the slope
    // it will come down on. Out of a pipe you come back to the wall, which
    // the pipe code lines up, so the board just stays upright there.
    this.tiltToward(this.airUp, this.pipeAir ? UP : this.landNormalPred, F.airAttitudeRate * dt);

    // Grabs: the direction you hold when you press grab picks the grab.
    // The stick picks the grab while you hold it: hold for Indy, push one way
    // for Melon or Stalefish, up for Nose, down for Tail (phone: the zone is held).
    const requested = input.grab ? (input.pick ? PICKED[input.pick] : grabFor(input.steer, input.tuck, input.brake)) : null;
    if (requested !== this.grab) {
      if (this.grab) this.endGrab();
      this.grab = requested;
      this.grabTime = 0;
    }
    if (this.grab && this.pose.grab === this.grab) this.grabTime += dt;
    this.edge *= Math.exp(-4 * dt);
    this.slip = 0;
  }

  /**
   * Where and how the rider will land if nothing changes: follows the
   * ballistic path to the snow, then grades the board's expected orientation
   * there (including rotation the trick assist will still add).
   */
  predictLanding(): { point: THREE.Vector3; normal: THREE.Vector3; quality: Landing } | null {
    if (!this.body || this.state !== 'air') return null;
    const p0 = this.position, v0 = this.velocity;
    const p = new THREE.Vector3();
    const prev = p0.clone();
    for (let t = 0.05; t < 4; t += 0.05) {
      p.set(p0.x + v0.x * t, p0.y + v0.y * t - 4.905 * t * t, p0.z + v0.z * t);
      const drop = prev.y - p.y;
      this.ray.origin = { x: p.x, y: p.y + Math.max(drop, 0) + 0.2, z: p.z };
      const hit = this.world.castRayAndGetNormal(this.ray, drop + 0.2 + this.foot + 0.2, true, undefined, undefined, this.collider ?? undefined);
      if (hit && hit.timeOfImpact < Math.max(drop, 0) + 0.2 + this.foot) {
        const point = new THREE.Vector3(p.x, p.y + Math.max(drop, 0) + 0.2 - hit.timeOfImpact, p.z);
        const vel = new THREE.Vector3(v0.x, v0.y - 9.81 * t, v0.z).setY(0);
        const finalYaw = this.yaw + this.grabSpin - this.spinRemaining;
        const finalPitch = this.pitch + (this.switchTakeoff ? -1 : 1) * (this.flipRemaining - this.grabFlip);
        const nHit = new THREE.Vector3(hit.normal.x, hit.normal.y, hit.normal.z);
        const vel3 = new THREE.Vector3(v0.x, v0.y - 9.81 * t, v0.z);
        const g = this.gradeTouchdown(finalYaw, finalPitch, nHit, vel3);
        const yawMis = g.yawMis, pitchMis = Math.max(g.pitchMis, g.rollMis);
        void vel;
        const F = FEEL;
        const quality: Landing =
          yawMis > F.bailYaw || pitchMis > F.bailPitch ? 'bail' : yawMis > F.cleanYaw || pitchMis > F.cleanPitch ? 'sketchy' : 'clean';
        return { point, normal: new THREE.Vector3(hit.normal.x, hit.normal.y, hit.normal.z), quality };
      }
      prev.copy(p);
    }
    return null;
  }

  /** Rough time until touchdown from height above the snow and vertical speed. */
  private timeToLand(v = this.velocity, lift = 0): number {
    // Follow the actual flight path (gravity arc) to the snow, rather than
    // measuring straight down: off a kicker the ground right below you is
    // the table, but you'll land far down the landing. Underestimating this
    // made the landing assist kick in mid-air and fight your flips.
    this.predictedImpact = 0;
    if (!this.body) return 1;
    const p0 = this.body.translation();
    const step = 0.08;
    // `lift` starts it clear of the snow the board is still lying on at a pop.
    const a = new THREE.Vector3(p0.x, p0.y - this.foot + lift, p0.z);
    const b = new THREE.Vector3();
    const d = new THREE.Vector3();
    for (let t = step; t <= 4; t += step) {
      b.set(p0.x + v.x * t, p0.y - this.foot + v.y * t - 4.905 * t * t, p0.z + v.z * t);
      d.subVectors(b, a);
      const len = d.length();
      if (len > 1e-4) {
        this.sweepRay.origin = { x: a.x, y: a.y, z: a.z };
        this.sweepRay.dir = { x: d.x / len, y: d.y / len, z: d.z / len };
        const hit = this.world.castRayAndGetNormal(this.sweepRay, len, true, undefined, undefined, this.collider ?? undefined);
        if (hit) {
          const eta = Math.max(0.01, t - step + (hit.timeOfImpact / len) * step);
          if (hit.normal.y > 0.3) {
            this.landNormalPred.set(hit.normal.x, hit.normal.y, hit.normal.z);
            // Same normal speed used to grade landings. A steep matched landing is safe.
            this.predictedImpact = 9.81 * eta * hit.normal.y - v.dot(this.landNormalPred);
          }
          return eta;
        }
      }
      a.copy(b);
    }
    return 4;
  }

  private endGrab() {
    if (this.grab && this.grabTime > 0.15) {
      const last = this.grabs[this.grabs.length - 1];
      if (last && last.name === this.grab) last.time += this.grabTime;
      else this.grabs.push({ name: this.grab, time: this.grabTime });
    }
    this.grab = null;
    this.grabTime = 0;
  }

  /** What land() is about to be given. Still triggered by the ground probe, at the start of the step. */
  private recordTouchdown(v: THREE.Vector3) {
    const T = this.touchdown, n = this.contactNormal;
    T.count++;
    T.age = 0;
    T.metal = this.onMetal;
    T.rock = this.onRock;
    T.clearance = this.surfaceDist - (this.halfHeight * n.y + this.radius);
    T.impact = Math.max(0, -this.lastAirVel.dot(n));
    T.point.copy(this.position).addScaledVector(n, -this.surfaceDist);
    T.normal.copy(n);
    T.velocity.copy(v);
  }

  /** Forget the last touchdown, so a new ride can't read it. The count carries on. */
  private clearTouchdown() {
    const T = this.touchdown;
    T.age = -1;
    T.metal = T.rock = false;
    T.clearance = T.impact = 0;
    T.point.set(0, 0, 0);
    T.normal.copy(UP);
    T.velocity.set(0, 0, 0);
  }

  /** Touchdown. Returns false if the rider bailed. */
  private land(v: THREE.Vector3): boolean {
    const F = FEEL;
    const holding = this.grab !== null;
    // A late command costs style. Only a hand still down on the board
    // compromises a heavy landing after the approach has opened the grip.
    const pinned = holding && this.grabAmount * this.gripClearance > 0.5;
    this.endGrab();
    const flat = v.clone().setY(0);
    // Judge the touchdown against the snow actually landed on: the board's
    // heading against the travel along that slope, and its nose and edges
    // against the slope itself (not the horizon).
    const grade = this.gradeTouchdown(this.yaw, this.pitch, this.groundNormal, v);
    const yawMis = grade.yawMis;
    const pitchMis = Math.max(grade.pitchMis, grade.rollMis);
    this.lastTouchdown = { ...grade, impact: Math.max(0, -this.lastAirVel.dot(this.contactNormal)), spin: this.spinAccum, flip: this.flipAccum };
    // Impact is the speed into the slope, so landing on a downhill is soft
    // and flat-landing a big jump hurts.
    const impact = Math.max(0, -this.lastAirVel.dot(this.contactNormal));
    const landing: Landing =
      yawMis > F.bailYaw || pitchMis > F.bailPitch || impact > F.hardLanding || (pinned && impact > F.heavyLanding)
        ? 'bail'
        : yawMis > F.cleanYaw || pitchMis > F.cleanPitch || holding || impact > F.heavyLanding
          ? 'sketchy'
          : 'clean';
    this.compress = Math.min(1, 0.35 + impact / 7);
    this.legV -= impact; // the legs fold to soak up the speed into the slope
    this.cushionLanding(impact, grade.tip);
    if (this.onKnuckle(flat)) this.handDrag = 0.75;
    const perfect = landing === 'clean' && yawMis < F.perfectYaw && pitchMis < F.perfectPitch && impact < F.heavyLanding * 0.8;
    // Set this landing's style flags before onLand, so main.ts reads this touchdown, not the previous one.
    this.startLandStyle(landing, perfect, impact, this.airTime);
    // Only pitch-led, moving sketchy snow contacts. Never promote a failed grade.
    if (this.landSketchy && grade.pitchMis > F.cleanPitch && grade.rollMis < F.cleanPitch
      && yawMis < F.cleanYaw && flat.lengthSq() > 16 && this.sideHitCooldown <= 0) {
      this.saveLead = grade.lead;
      this.saveTime = 0;
      this.save = grade.tip * grade.lead > 0 ? 'nose'
        : grade.pitchMis > F.bailPitch - 0.06 && impact > 5 ? 'back' : 'tail';
      this.saveTurn = Math.abs(this.input.steer) > 0.35 ? Math.sign(this.input.steer)
        : Math.abs(this.spinVel) > 0.5 ? Math.sign(this.spinVel) : grade.lead * this.stance;
    }
    if (this.rescued && landing === 'clean' && !this.onMetal) this.startRideOff('steeze');
    const linkDrop = landing === 'sketchy' && !holding && !this.onMetal && !this.onRock && !this.rescued
      && this.airTime < SCORING.airFrom && impact < 4.5 && yawMis < 0.75 && pitchMis < 0.65
      && Math.abs(this.spinAccum) < 0.2 && Math.abs(this.flipAccum) < 0.2;
    this.rescued = false;
    this.onLand?.(impact, this.airTime);
    this.reportTrick(landing, perfect, impact, linkDrop, landing === 'clean' ? '' :
      impact > F.hardLanding ? 'Hard impact' : pinned && impact > F.heavyLanding ? 'Grab held too long' :
      yawMis > (landing === 'bail' ? F.bailYaw : F.cleanYaw) ? 'Board sideways' :
      pitchMis > (landing === 'bail' ? F.bailPitch : F.cleanPitch) ? grade.rollMis > grade.pitchMis ? 'Edge catch'
        : Math.abs(this.flipAccum) > Math.PI && Math.abs(this.flipAccum) % TAU > Math.PI ? 'Underrotated' : 'Off axis'
      : holding ? 'Late release' : 'Heavy landing');

    if (landing === 'bail') {
      // The impact sets the first tumble axis.
      const edgeCatch = Math.max(yawMis, grade.rollMis) > Math.max(F.bailPitch, grade.pitchMis);
      this.enterBail(impact, edgeCatch ? 'roll' : 'over', impact >= FEEL.hardLanding ? 'tumble' : this.slideFor(grade, this.lastTouchdown.flip));
      return false;
    }
    // The board settles onto the line of travel (forward or switch) over a
    // moment, skidding off the misalignment, instead of snapping straight.
    if (flat.lengthSq() > 1) {
      const velYaw = Math.atan2(flat.x, flat.z);
      let d = wrapPi(velYaw - this.yaw);
      if (Math.abs(d) > Math.PI / 2) d = wrapPi(d - Math.PI);
      this.landAlign = this.yaw + d;
    }
    // The legs absorb the normal impact without bouncing. The board
    // slapping the snow takes friction from the speed along it in proportion
    // to that impact, so a soft landing on a downslope keeps nearly all its
    // speed and slamming flat ground costs plenty. A crooked board then
    // loses more by skidding until it comes straight (in ridePhysics).
    const n = this.contactNormal;
    const into = v.dot(n);
    if (into < 0) v.addScaledVector(n, -into);
    const incoming = this.landingTangent.copy(this.lastAirVel).projectOnPlane(n);
    // Restore only incoming tangent that the contact solver removed; no extra
    // energy or velocity perpendicular to the snow, and no boost from rest.
    if (this.sideHitCooldown <= 0 && n.y < 0.95 && n.y > 0.5 && this.approachSpeed > 2
      && incoming.y < 0 && incoming.lengthSq() > v.lengthSq() && incoming.dot(v) > 0) v.copy(incoming);
    const tangSp = v.length();
    // Recover only on sketchy landings, along the existing snow tangent.
    // A vertical drop from rest must never generate downhill speed.
    const floor = landing === 'sketchy' ? F.sketchySpeedKeep * Math.min(this.approachSpeed, this.lastAirVel.length()) : 0;
    if (tangSp > 1e-3) v.multiplyScalar(Math.max(floor, tangSp - F.landMu * impact) / tangSp);
    if (landing === 'sketchy') this.wobble = 1;
    this.pitch = 0;
    this.airUp.copy(UP);
    this.spinVel = this.flipVel = 0;
    return true;
  }

  /** Rotate unit vector `v` toward unit vector `to` by at most `maxAngle` radians. */
  private tiltToward(v: THREE.Vector3, to: THREE.Vector3, maxAngle: number) {
    const ang = v.angleTo(to);
    if (ang < 1e-5) return;
    if (ang <= maxAngle) {
      v.copy(to);
      return;
    }
    const axis = new THREE.Vector3().crossVectors(v, to);
    if (axis.lengthSq() < 1e-10) return;
    v.applyAxisAngle(axis.normalize(), maxAngle).normalize();
  }

  /**
   * How far the board is from a clean touchdown on snow with normal `n`,
   * travelling at `vel`: heading off the travel direction along the slope
   * (forward or switch both count as straight), nose up/down against the
   * slope, and edge tilt against it. Board attitude = air frame, yaw, pitch.
   */
  private gradeTouchdown(yaw: number, pitch: number, n: THREE.Vector3, vel: THREE.Vector3) {
    const q = new THREE.Quaternion()
      .setFromUnitVectors(UP, this.state === 'air' ? this.airUp : UP)
      .multiply(new THREE.Quaternion().setFromAxisAngle(UP, yaw))
      .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), pitch));
    const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(q);
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(q);
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(q);
    const un = up.dot(n);
    const tip = Math.atan2(-fwd.dot(n), un);
    const pitchMis = Math.abs(tip);
    const rollMis = Math.abs(Math.atan2(right.dot(n), Math.abs(un)));
    let yawMis = 0;
    const t = vel.clone().addScaledVector(n, -vel.dot(n));
    const fp = fwd.clone().addScaledVector(n, -fwd.dot(n));
    if (t.lengthSq() > 1 && fp.lengthSq() > 1e-4) {
      const d = t.angleTo(fp);
      yawMis = Math.min(d, Math.PI - d);
    }
    return { yawMis, pitchMis, rollMis, tip, lead: t.dot(fp) < 0 ? -1 : 1 };
  }

  private reportTrick(landing: Landing, perfect = false, impact = 0, linkDrop = false, cause = '') {
    const spinDeg = Math.round(Math.abs(this.spinAccum) / Math.PI) * 180;
    const flips = Math.round(Math.abs(this.flipAccum) / TAU);
    const parts: string[] = [];
    if (flips > 0) parts.push(`${flips === 2 ? 'Double ' : flips === 3 ? 'Triple ' : flips > 3 ? `${flips}x ` : ''}${this.flipAccum > 0 ? 'Front flip' : 'Back flip'}`);
    if (spinDeg >= 180) parts.push(`${this.spinAccum * this.stance > 0 ? 'Frontside' : 'Backside'} ${spinDeg}`);
    const grabNames = [...new Set(this.grabs.map((g) => g.name))];
    if (grabNames.length) parts.push(grabNames.join(' / '));
    let air = parts.join(' ');
    if (air && this.switchTakeoff) air = 'Switch ' + air;
    if (!air && this.airTime > 1.0) air = 'Big air';
    const chain = [...this.grinds.map((g) => g.name), air].filter(Boolean);
    const result: TrickResult = {
      cause, name: chain.join(' to '),
      landing,
      airTime: this.airTime,
      spinDeg,
      flips,
      grabs: this.grabs,
      grinds: this.grinds,
      perfect,
      impact,
    };
    if (linkDrop && !result.name) result.linkDrop = true;
    if (result.name || landing !== 'clean') this.onTrick?.(result);
    this.resetTrick();
  }

  private resetTrick() {
    this.spinAccum = this.flipAccum = 0;
    this.grabSpin = this.grabFlip = 0;
    this.grabs = [];
    this.grinds = [];
  }

  // ---------------------------------------------------------------- grinds

  /** Final 120 ms to a descending top contact in the rail's sloped frame. */
  private railTouchTime(): number {
    const v = this.velocity;
    const feet = _feet.copy(this.position).addScaledVector(UP, -this.foot);
    for (const rail of this.rails) {
      if (rail.kind !== 'rail' || rail === this.ignoreRail) continue;
      const { dir, len, flatDir } = railFrame(rail);
      const along = v.dot(dir);
      const rise = v.y - along * dir.y;
      if (rise >= 0 || Math.abs(along) < 2 || Math.abs(v.dot(flatDir)) < 0.72 * Math.hypot(v.x, v.z)) continue;
      const gap = this.railLocal(rail, feet, _loc).d - 0.05;
      if (gap <= 0) continue;
      const gravity = 9.81 * (1 - dir.y * dir.y);
      const t = 2 * gap / (Math.sqrt(rise * rise + 2 * gravity * gap) - rise);
      if (t > 0.12) continue;
      _pred.copy(feet).addScaledVector(v, t);
      _pred.y -= 4.905 * t * t;
      const at = this.railLocal(rail, _pred, _loc);
      if (at.t * len >= -GRIND_OVERHANG && at.t <= 1 && Math.abs(at.off) <= rail.halfWidth + 0.3) return t;
    }
    return 0;
  }

  /**
   * Where a point sits relative to a rail or box: `t` along it (0 = start,
   * 1 = end), `off` sideways from its centre line (m), `d` height above its
   * top (m). Results go in `out` (no allocation).
   */
  private railLocal(rail: Rail, p: THREE.Vector3, out: { t: number; off: number; d: number }) {
    const f = railFrame(rail);
    _rel.copy(p).sub(rail.a);
    const s = _rel.dot(f.dir);
    out.t = s / f.len;
    _rel.addScaledVector(f.dir, -s); // now perpendicular to the rail
    out.off = _rel.dot(f.side);
    out.d = _rel.y;
    return out;
  }

  /** Is a world point on a rail or box top (within its width, at its height)? */
  private onRailTop(point: THREE.Vector3, record = true) {
    for (const rail of this.rails) {
      const at = this.railLocal(rail, point, _loc);
      if (at.t < -0.02 || at.t > 1.02) continue;
      if (Math.abs(at.off) > rail.halfWidth + 0.12 || Math.abs(at.d) > 0.12) continue;
      if (record) this.metalBox = rail.kind === 'box';
      return true;
    }
    return false;
  }

  /**
   * Rail aim assist (rails only, never boxes). On the snow, holding a line
   * toward a rail's start nudges you onto it; in the air, a jump whose board
   * will come down just beside a rail's top is steered the last few tens of
   * centimetres. It never pulls you more than 0.6 m, and never toward a
   * feature you would reach below its top (that is a side hit, not a grind).
   */
  private railMagnet(v: THREE.Vector3, dt: number) {
    if (!this.body || this.state === 'grind' || this.state === 'bail') return;
    const feet = _feet.copy(this.position).addScaledVector(UP, -this.foot);
    const flatV = _flatV.copy(v).setY(0);
    const sp = flatV.length();
    if (sp < 3) return;
    for (const rail of this.rails) {
      if (rail === this.ignoreRail || rail.kind !== 'rail') continue;
      const f = railFrame(rail);
      const align = flatV.dot(f.flatDir) / sp;
      if (Math.abs(align) < 0.72) continue; // must be heading roughly along it (within ~45°)
      if (this.state === 'air') {
        // Where will the feet be when they come down to rail height?
        const here = this.railLocal(rail, feet, _loc);
        if (here.d < 0) continue; // already below the top: can only hit its side
        const t0 = THREE.MathUtils.clamp(here.t, 0, 1);
        const railY = rail.a.y + (rail.b.y - rail.a.y) * t0 + 0.05;
        const dy = feet.y - railY;
        const disc = v.y * v.y + 2 * 9.81 * dy;
        if (disc < 0) continue;
        const tHit = (v.y + Math.sqrt(disc)) / 9.81;
        if (tHit < 0.05 || tHit > 1.6) continue;
        _pred.copy(feet).addScaledVector(v, tHit);
        const at = this.railLocal(rail, _pred, _loc);
        if (at.t < 0 || at.t > 0.9) continue;
        if (Math.abs(at.off) > 0.6) continue;
        // Cancel the small sideways miss over the remaining time.
        const want = -at.off / Math.max(0.15, tHit);
        const cur = v.dot(f.side);
        v.addScaledVector(f.side, (want - cur) * (1 - Math.exp(-6 * dt)));
        return;
      } else if (this.grounded) {
        // Only while you're holding a line: a rider carving away from the
        // rail is riding the snow, and the assist must not fight the edge.
        if (Math.abs(this.input.steer) > 0.4) return;
        const at = this.railLocal(rail, feet, _loc);
        const ahead = -at.t * f.len;
        if (ahead < 0.3 || ahead > 14) continue; // lining up before the rail's start
        if (Math.abs(at.off) > 1.2) continue;
        const want = -at.off * 1.6;
        const cur = v.dot(f.side);
        v.addScaledVector(f.side, (want - cur) * (1 - Math.exp(-3.5 * dt)));
        return;
      }
    }
  }

  /** Grade only the flip. Yaw and spin still belong to the grind. */
  private railCatch(d: number, rise: number, along: number): 'clean' | 'recoverable' | 'sketchy' | 'bail' {
    const pitch = wrapPi(this.pitch);
    if (Math.abs(pitch) > 0.6) return 'bail';
    // Keep every previously valid entry and its existing pitch easing.
    if (Math.abs(this.flipVel) <= 3) return Math.abs(pitch) <= 0.26 ? 'clean' : 'sketchy';

    // Only forgive residual speed near a real full turn. Never round up a
    // partial second flip or change the actual rotation credited to the rider.
    const finishWindow = 0.44; // about 25 degrees
    if (Math.abs(this.flipAccum) < Math.PI || Math.abs(wrapPi(this.flipAccum)) > finishWindow) return 'bail';
    const rate = this.switchTakeoff ? -this.flipVel : this.flipVel;
    const dt = rise < 0 ? THREE.MathUtils.clamp(-d / rise, 0, FEEL_DT) : 0;
    const atContact = pitch + rate * dt;
    // Bound the drift if the residual rate decayed like grind pitch.
    // Toward level it cancels pitch, away from level it adds overshoot.
    const drift = rate / GRIND_LEVEL_RATE;
    if (Math.abs(atContact) > finishWindow) return 'bail';
    if (Math.abs(drift) <= finishWindow && Math.abs(atContact + drift) <= 0.6) return 'recoverable';

    // A descending top catch arrests pitch at entry. Bound the follow-through
    // from this tick even if braking took a full 1.6 m board length instead:
    // mean angular speed under constant braking is half the incoming rate.
    // tryGrind already checks top overlap and at least 2 m/s along the feature.
    const sweep = 0.5 * rate * (1.6 / Math.abs(along));
    return rise < 0 && Math.abs(sweep) <= finishWindow && Math.abs(pitch + sweep) <= 0.6
      ? 'recoverable' : 'bail';
  }

  /**
   * Start a grind only on real contact with the TOP of a rail or box: the
   * board is over the top surface, at its height, and was at or above it a
   * step ago (so it came down onto it or slid on from its start). A rider
   * beside a box, below its top, is touching its side: no grind (see
   * sideHit). The grind starts exactly where you touched down; nothing is
   * moved to the centre line.
   */
  private tryGrind(v: THREE.Vector3): boolean {
    if (!this.body || v.y > 2) return false;
    const feet = _feet.copy(this.position).addScaledVector(UP, -this.foot);
    for (const rail of this.rails) {
      if (rail === this.ignoreRail) continue;
      const f = railFrame(rail);
      const { dir, len, side } = f;
      const here = this.railLocal(rail, feet, _loc);
      const t = here.t, off = here.off, d = here.d;
      // The board is 1.6 m long: its nose can be on the top while its centre
      // is still up to 0.4 m short of the start.
      if (t * len < -GRIND_OVERHANG || t * len > len + GRIND_OVERHANG) continue;
      // How far past the top's edge the board's centre may be and still have
      // the board on it: a board is wider than a rail tube, and its edge can
      // catch a box's top corner.
      const reach = rail.kind === 'box' ? 0.1 : this.state === 'air' ? 0.3 : 0.22;
      if (Math.abs(off) > rail.halfWidth + reach) continue;
      // Touching the top: resting on it, or reaching it during this step.
      const along = v.dot(dir);
      const rise = v.y - along * dir.y; // speed up away from the top
      if (rise > 1.2) continue;
      // (Riding, the board floats a hand's width over what it rides on.)
      const touching = d + Math.min(0, rise) * FEEL_DT <= 0.05 || (this.near && d <= 0.2);
      if (d < -0.15 || !touching) continue;
      // ...and coming onto it from above or from its start, not up its side.
      const prevD = this.railLocal(rail, this.feetPrev, _locPrev).d;
      if (prevD < -0.08) continue;
      if (Math.abs(along) < 2) continue;

      const sign = along >= 0 ? 1 : -1;
      // Not right at the end you'd be leaving from.
      if (sign > 0 ? t > 0.97 : t < 0.03) continue;
      const railDir = _railDir.copy(dir).multiplyScalar(sign);
      const railYaw = Math.atan2(railDir.x, railDir.z);
      // Buttering onto a box or rail: the board's real angle is where it
      // is drawn (a pivot onto it sideways is a boardslide).
      this.foldButter();
      // Turn the board onto the nearest way it can sit on the rail: along it
      // (50-50, forward or switch) or across it (boardslide). It settles over
      // a moment rather than snapping. Coming in mid-spin, the spin carries
      // on (minus what the rail's bite takes) round to the next one of those.
      const Q = Math.PI / 2;
      const yawRate = -this.spinVel; // the air code turns yaw by -spinVel
      const spinning = this.state === 'air' && Math.abs(yawRate) > 2;
      const look = spinning ? this.yaw + yawRate * 0.12 : this.yaw;
      let targetYaw = railYaw + Math.round(wrapPi(look - railYaw) / Q) * Q;
      targetYaw = this.yaw + wrapPi(targetYaw - this.yaw);
      if (spinning && (targetYaw - this.yaw) * yawRate < 0) targetYaw += Math.sign(yawRate) * Q;
      const sideways = Math.abs(Math.round(wrapPi(targetYaw - railYaw) / Q)) % 2 === 1;
      // Coming down on a rail upside down or mid-flip: you don't magically
      // lock into a grind, you smack it and go down.
      if (this.state === 'air' && this.railCatch(d, rise, along) === 'bail') {
        this.ignoreRail = rail;
        this.endGrab();
        this.reportTrick('bail', false, 0, false, 'Missed catch');
        this.enterBail(7, 'over');
        this.hardFall = true;
        return true;
      }
      const name: '50-50' | 'Boardslide' = sideways ? 'Boardslide' : '50-50';
      // The rail stops the part of your velocity it pushes against (the drop
      // onto it, and on a rail tube your sideways drift); you keep the part
      // along it, less the friction of that contact. A box top is wide and
      // slick, so you keep sliding sideways across it too.
      const lat = v.dot(side);
      const into = Math.abs(v.clone().addScaledVector(dir, -along).addScaledVector(side, -lat).length());
      const stopped = rail.kind === 'box' ? into : Math.hypot(into, lat);
      const entrySpeed = Math.max(0.6, Math.abs(along) - FEEL.railEntryMu * stopped);
      if (this.state === 'air') this.endGrab();
      this.cushionLanding(into);
      this.state = 'grind';
      this.grind = {
        rail, dir: dir.clone(), len, t, sign, speed: entrySpeed, name, time: 0, base: name,
        targetYaw, steerLatch: Math.abs(this.input.steer) > 0.5, bal: 0, balVel: 0,
        off, offVel: rail.kind === 'box' ? lat * 0.7 : 0, lift: d - GRIND_CLEAR,
        spin: spinning ? yawRate * FEEL.railSpinKeep : 0, holdT: 0, turned: 0,
      };
      this.compress = Math.max(this.compress, 0.45);
      this.legV -= Math.max(0, -v.y); // the drop onto the rail folds the legs
      this.pitch = wrapPi(this.pitch); // levels out on the rail over a moment (grindStep)
      this.spinVel = this.flipVel = 0;
      this.body.setGravityScale(0, true);
      this.onGrind?.(name, 'entry');
      this.grindStep(this.input, 0);
      return true;
    }
    return false;
  }

  /** The board is over a rail or box and still well above its top (m). */
  private clearAboveFeature() {
    const feet = _feet.copy(this.position).addScaledVector(UP, -this.foot);
    for (const rail of this.rails) {
      const f = railFrame(rail);
      const at = this.railLocal(rail, feet, _loc);
      if (at.t * f.len < -GRIND_OVERHANG - 0.3 || at.t * f.len > f.len + GRIND_OVERHANG) continue;
      if (Math.abs(at.off) > rail.halfWidth + 0.4) continue;
      if (at.d > 0.2) return true;
    }
    return false;
  }

  /**
   * Hitting the side of a rail or box below its top. The solid collider
   * stops you; this decides what that does to you: a glancing or slow hit
   * bumps you off it (deflect and scrape a little speed), a hard square hit
   * knocks you down. Returns true if you bailed.
   */
  private sideHit(v: THREE.Vector3, dt: number): boolean {
    if (!this.body || this.sideHitCooldown > 0) return false;
    const feet = _feet.copy(this.position).addScaledVector(UP, -this.foot);
    for (const rail of this.rails) {
      const f = railFrame(rail);
      const at = this.railLocal(rail, feet, _loc);
      if (at.t < 0 || at.t > 1) continue;
      if (at.d > -0.08) continue; // level with or above the top: not its side
      // Only the part of the feature that stands up off the snow has a side to hit.
      if (at.d < -2.5) continue;
      const s = Math.sign(at.off) || 1;
      const gap = Math.abs(at.off) - rail.halfWidth - this.radius;
      const vIn = -s * v.dot(f.side); // speed toward its side
      if (vIn < 0.5 || gap > vIn * dt + 0.04 || gap < -0.3) continue;
      this.sideHitCooldown = 0.3;
      const flat = Math.hypot(v.x, v.z);
      const square = flat > 0.1 ? vIn / flat : 1; // 1 = straight into it
      const strength = Math.min(1, vIn / FEEL.sideHitBail);
      if (vIn > FEEL.sideHitBail || (square > 0.8 && vIn > FEEL.sideHitBail * 0.7)) {
        // Too hard to ride out: you bounce off it and go down beside it.
        v.addScaledVector(f.side, s * vIn * (1 + FEEL.sideHitBounce));
        this.velocity.copy(v);
        this.body.setLinvel({ x: v.x, y: v.y, z: v.z }, true);
        this.ignoreRail = rail;
        this.endGrab();
        if (this.state === 'air') this.reportTrick('bail', false, 0, false, 'Side hit');
        this.onSideHit?.(strength, true);
        this.enterBail(vIn, 'roll');
        this.hardFall = true;
        this.bailSide = s;
        return true;
      }
      // Bump off it: lose the speed into it (a little bounce back out), and
      // scrape some speed along it.
      v.addScaledVector(f.side, s * vIn * (1 + FEEL.sideHitBounce));
      const along = v.dot(f.dir);
      v.addScaledVector(f.dir, -Math.sign(along) * Math.min(Math.abs(along), vIn * FEEL.sideHitScrape));
      this.wobble = Math.max(this.wobble, 0.4 + strength * 0.6);
      // Shoulder trails the board as the side of the feature pushes it away.
      this.recoil = s * strength * this.stance * (f.side.x * Math.cos(this.yaw) - f.side.z * Math.sin(this.yaw));
      this.onSideHit?.(strength, false);
      return false;
    }
    return false;
  }

  private grindStep(input: RideInput, dt: number) {
    const g = this.grind!;
    const body = this.body!;
    const railDir = g.dir.clone().multiplyScalar(g.sign);
    const k = (r: number) => 1 - Math.exp(-r * dt);

    // ---- grind tricks: turning the board on the rail
    // The board turns about the vertical on top of the rail; the rider turns
    // with it (that is what a rail spin is). A hard flick sideways turns it a
    // quarter (50-50 <-> boardslide); keep holding and it keeps going round
    // a quarter at a time (180 to switch, 270, 360) until you let go, then
    // settles on the next way the board can sit. A spin you came in with
    // carries on the same way. Small stick moves are left for balance.
    const Q = Math.PI / 2;
    const travelYaw = Math.atan2(railDir.x, railDir.z);
    if (Math.abs(input.steer) < 0.3) { g.steerLatch = false; g.holdT = 0; }
    const hard = Math.abs(input.steer) > 0.88;
    const turnDir = input.steer > 0 ? -1 : 1; // same way as a spin in the air
    if (hard && !g.steerLatch) {
      g.steerLatch = true;
      g.holdT = 0;
      g.targetYaw += turnDir * Q;
      if (Math.abs(g.targetYaw - this.yaw) > Q * 1.5) g.targetYaw -= turnDir * Q; // one quarter ahead at most
    } else if (hard && g.steerLatch && dt > 0) {
      g.holdT += dt;
      // Held: the next quarter is queued as soon as this one is mostly done.
      if (g.holdT > FEEL.railSpinHold && (g.targetYaw - this.yaw) * turnDir < Q * 0.35) g.targetYaw += turnDir * Q;
    }
    // A sprung turn (no snap): the board swings to the target and stops on it.
    const w = FEEL.railTurnRate;
    const before = this.yaw;
    g.spin += (w * w * (g.targetYaw - this.yaw) - 2 * w * g.spin) * dt;
    g.spin = THREE.MathUtils.clamp(g.spin, -FEEL.railSpinMax, FEEL.railSpinMax);
    this.yaw += g.spin * dt;
    g.turned += this.yaw - before;
    const settled = Math.abs(g.targetYaw - this.yaw) < 0.08 && Math.abs(g.spin) < 1;
    const quarters = Math.round(wrapPi(g.targetYaw - travelYaw) / Q);
    const sideways = Math.abs(quarters) % 2 === 1;
    const switchStance = !sideways && Math.abs(quarters) === 2;
    g.base = sideways ? 'Boardslide' : '50-50';
    // Any tilt you came in with levels out.
    this.pitch += (0 - this.pitch) * k(GRIND_LEVEL_RATE);
    // ---- no balance mechanic (removed on request): the pose just sways a little.
    g.bal = 0;
    g.balVel = 0;
    // Up/down: press the nose or tail (only on a 50-50).
    const press = g.base === '50-50' ? (input.tuck > 0.5 ? 1 : input.brake > 0.5 ? -1 : 0) : 0;
    this.pressAmount += (press - this.pressAmount) * k(10);
    let name = press > 0 ? 'Nose press' : press < 0 ? 'Tail press' : g.base;
    if (switchStance && press === 0) name = 'Switch 50-50';
    // A spin on the rail finished: its size goes in the name, which stays
    // while you ride it out.
    if (g.name.endsWith(` to ${name}`)) name = g.name;
    if (settled) {
      if (Math.abs(g.turned) > Math.PI * 0.75) name = `${Math.round(Math.abs(g.turned) / Q) * 90} to ${name}`;
      g.turned = 0;
    }
    if (name !== g.name) {
      if (g.time > 0.15) this.grinds.push({ name: g.name, time: g.time });
      g.name = name;
      g.time = 0;
      this.onGrind?.(name, 'rename');
    }

    // ---- motion along the rail: gravity, a little friction (more when sliding sideways)
    const friction = FEEL.grindFriction * (g.base === 'Boardslide' ? 1.4 : 1);
    g.speed += (-9.81 * railDir.y - friction) * dt;
    g.t += (g.speed * dt * g.sign) / g.len;
    g.time += dt;
    // ---- across it: you stay where you landed. On a rail tube the board
    // settles onto the top over a moment (a few cm at most, since you had to
    // land on it); on a box you keep your line and any sideways drift, slowed
    // by the slick top, and can slide right off its edge.
    const f = railFrame(g.rail);
    const prevOff = g.off;
    if (g.rail.kind === 'rail') {
      g.off += (0 - g.off) * k(14);
      g.offVel = 0;
    } else {
      g.offVel = moveToward(g.offVel, 0, FEEL.boxSideDecel * dt);
      g.off += g.offVel * dt;
    }
    g.lift += (0 - g.lift) * k(18);
    const p = _gp.copy(g.rail.a).addScaledVector(g.dir, g.t * g.len).addScaledVector(f.side, g.off);
    p.y += this.foot + GRIND_CLEAR + g.lift;
    body.setTranslation({ x: p.x, y: p.y, z: p.z }, true);
    const v = railDir.clone().multiplyScalar(g.speed);
    if (dt > 0) v.addScaledVector(f.side, (g.off - prevOff) / dt);
    const slidOff = g.rail.kind === 'box' && Math.abs(g.off) > g.rail.halfWidth + 0.12;
    this.groundNormal.copy(UP);
    this.grounded = false;
    this.edge *= Math.exp(-6 * dt);

    if (input.jump) this.charge = Math.min(1, this.charge + dt / FEEL.chargeTime);
    const popOff = !input.jump && this.jumpHeld;
    this.jumpHeld = input.jump;
    const slipped = false; // no balance mechanic: you stay on until you pop off or reach the end
    const pastEnd = g.sign > 0 ? g.t > 1 : g.t < 0;
    const offStart = g.t * g.len < -GRIND_OVERHANG - 0.05 || g.t * g.len > g.len + GRIND_OVERHANG + 0.05;
    if (popOff || slipped || slidOff || pastEnd || offStart || g.speed < 0.6) {
      if (g.time > 0.1 || this.grinds.length === 0) this.grinds.push({ name: g.name, time: g.time });
      this.grind = null;
      this.pressAmount = 0;
      this.ignoreRail = g.rail;
      body.setGravityScale(1, true);
      this.grindCooldown = 0.25;
      this.state = 'air';
      this.switchTakeoff = false;
      this.spinVel = this.flipVel = 0;
      this.spinAccum = this.flipAccum = 0;
      this.grabs = [];
      // Leaving mid-turn: the spin carries on into the air. The rotation is
      // counted from where the board would sit straight (forward or switch),
      // so the air's landing assist finishes it on a clean landing.
      const carry = Math.abs(g.spin) > FEEL.railSpinCarry;
      if (carry) {
        this.spinVel = THREE.MathUtils.clamp(-g.spin, -FEEL.spinMax, FEEL.spinMax);
        const travel = Math.atan2(railDir.x, railDir.z);
        const phi = wrapPi(this.yaw - travel);
        const m = (a: number) => ((a % Math.PI) + Math.PI) % Math.PI;
        this.spinAccum = this.spinVel > 0 ? m(-phi) : -m(phi);
      }
      // Inputs held while leaving the rail don't trigger spins/flips until re-pressed.
      this.spinLatch = Math.abs(airX(input)) > SPIN_DEAD && !popOff ? airX(input) : 0;
      this.flipLatch = Math.abs(airY(input)) > FLIP_REST ? airY(input) : 0;
      // Coming off a boardslide: swing the board back in line with the rail.
      if (g.base === 'Boardslide' && !carry) {
        const railYaw = Math.atan2(railDir.x, railDir.z);
        const d = wrapPi(railYaw - this.yaw);
        this.alignYaw = Math.abs(d) < Math.PI / 2 ? railYaw : railYaw + Math.PI;
      }
      if (slipped && !popOff) {
        // Lost it: the board slides out and you drop off the side of the rail.
        const side = new THREE.Vector3().crossVectors(UP, railDir).normalize();
        v.addScaledVector(side, Math.sign(g.bal) * 2.2);
        v.y += 0.6;
        this.wobble = 1;
        this.pitch = 0;
        this.onRailSlip?.();
      }
      if (popOff) {
        v.y += FEEL.popBase * 0.85 + this.charge * FEEL.popCharged * 0.6;
        // Steer while popping to hop off to that side.
        const side = new THREE.Vector3().crossVectors(UP, railDir).normalize();
        v.addScaledVector(side, -input.steer * 3.5);
        this.popGrace = 0.15;
        this.popTimer = 0.16;
      }
      this.charge = 0;
    }
    body.setLinvel({ x: v.x, y: v.y, z: v.z }, true);
  }

  // -------------------------------------------------------------- halfpipe

  private setGhost(on: boolean) {
    this.collider?.setSensor(on);
    this.body?.setGravityScale(on && this.state === 'pipe' ? 0 : 1, true);
  }

  private tryEnterPipe(): boolean {
    for (const hp of this.pipes) {
      const local = hp.toLocal(this.position, this.pipeProbe);
      if (!hp.inZ(local.z, 1) || !hp.inX(local)) continue;
      const s = hp.contact(local, this.foot);
      if (s === null) continue;
      const vl = hp.dirToLocal(this.velocity);
      const pr = hp.profile(s, local.z);
      this.groundPress = this.groundPressT = this.pressNeutral = 0;
      this.pipeReturnDrag = 0;
      this.pipeTurn = PIPE_TURN;
      this.pipe = { hp, s, vs: vl.x * pr.tu + vl.y * pr.ty, z: local.z, vz: vl.z };
      this.state = 'pipe';
      this.pipeVisInit = true;
      this.pipeAir = null;
      this.setGhost(true);
      this.pipeDir = hp.dirToWorld(new THREE.Vector3(0, 0, 1)).setY(0).normalize();
      return true;
    }
    return false;
  }

  private pipeStep(input: RideInput, dt: number) {
    const P = this.pipe!;
    const hp = P.hp;
    const F = FEEL;
    const g = hp.dirToLocal(new THREE.Vector3(0, -9.81, 0));
    const pr = hp.profile(P.s, P.z);

    // Gravity along the wall and down the pipe.
    P.vs += (g.x * pr.tu + g.y * pr.ty) * dt;
    P.vz += g.z * dt;
    // Riders check their speed down the pipe so they get more walls in.
    if (hp.speedCheck && Math.abs(P.vz) > 9) P.vz -= Math.sign(P.vz) * Math.min(Math.abs(P.vz) - 9, 3 * dt);

    // Steering rotates your line across the pipe (e.g. carve up the wall).
    // Same edge as on the snow: it rolls on over a moment (no instant turn)
    // and the line can only bend as hard as the edge grips (carveG), so the
    // faster you go the wider the arc. At a crawl you can still pivot.
    let sp = Math.hypot(P.vs, P.vz);
    const wantEdge = input.steer * Math.min(1, 0.35 + sp / 10);
    this.edge += (wantEdge - this.edge) * (1 - Math.exp(-Math.max(F.heelEdgeRate, F.toeEdgeRate) * dt));
    const gripRate = (F.carveG * 9.81) / Math.max(sp, 0.5);
    const crawl = Math.min(1, sp / 5);
    const turn = THREE.MathUtils.lerp(input.steer * F.turnRateSlow, this.edge * Math.min(gripRate, THREE.MathUtils.lerp(2.6, 1.5, Math.min(1, sp / 20))), crawl) * dt;
    const c = Math.cos(turn), sn = Math.sin(turn);
    [P.vs, P.vz] = [P.vs * c - P.vz * sn, P.vz * c + P.vs * sn];

    // Pump (tuck) on the transitions, brake, friction, drag.
    sp = Math.hypot(P.vs, P.vz);
    if (sp > 0.01) {
      // Pumping only works in the curved transitions, and only when you
      // time it: press tuck as you ride up or drop down the wall. No free speed on the flat.
      const curve = pr.angle > 0.08 && pr.angle < 1.3 ? 1 : 0;
      let nsp = sp + input.tuck * F.pipePump * curve * dt;
      // Coulomb friction, like on the run: a share of how hard the board is
      // pressed into the snow, which is gravity's part into the wall plus
      // the transition's own push (v²/R) while you're on the curve.
      const onCurve = pr.angle > 0 ? (P.vs * P.vs) / hp.radius : 0;
      const load = Math.max(0, -(g.x * pr.nu + g.y * pr.ny)) + onCurve;
      // Same friction law as the snow outside: base snow friction, a little
      // more while the edge is dug in, skid braking on top.
      const mu = F.snowMu + F.edgeMu * Math.abs(this.edge) * (1 - input.brake) + F.brakeMu * input.brake;
      nsp -= (mu * load + input.brake * F.brakeLowSpeed * (1 - Math.min(1, sp / 6))) * dt;
      // A tuck on the return has the same frontal area as on open snow.
      // Leave the climb, the lip and the pump impulse alone.
      const tucked = pr.angle > 0 && P.vs * P.s < 0 && !input.brake ? input.tuck : 0;
      const drag = THREE.MathUtils.lerp(F.dragNormal, F.dragTuck, tucked);
      nsp *= Math.max(0, 1 - drag * sp * dt);
      const k = Math.max(0, nsp) / sp;
      P.vs *= k;
      P.vz *= k;
    }

    // A tall air now catches higher on the curve. Keep that speed through
    // the descent and floor, but absorb the surplus as the opposite wall
    // loads the board. Never take speed out of the downhill axis.
    if (this.pipeReturnDrag) {
      if (this.pipeReturnDrag * P.vs <= 0) this.pipeReturnDrag = 0;
      else if (this.pipeReturnDrag * P.s > 0 && pr.angle > 0 && hp.maxAngle(P.z) > 1.35) {
        // Available climb in wall heights. Pumping through the transition
        // can add about half a radius. Leave low, near-stall lines alone.
        const rise = (P.vs * P.vs / (2 * 9.81) + pr.y) / hp.radius + input.tuck * 0.5;
        const excess = THREE.MathUtils.smoothstep(rise, 1.25, 1.75);
        const across = Math.abs(P.vs) * dt * pr.tu / hp.radius;
        P.vs *= 1 - Math.min(1, 1.25 * Math.abs(this.pipeReturnDrag) * excess * across);
      }
    }

    P.s += P.vs * dt;
    P.z += P.vz * dt;

    // Jump (ollie) anywhere in the pipe, or fly out over the coping.
    if (input.jump) this.charge = Math.min(1, this.charge + dt / F.chargeTime);
    const pop = !input.jump && this.jumpHeld;
    this.jumpHeld = input.jump;
    // Popping on the wall doesn't throw you off it: the pop is saved for a
    // moment and spent straight up when you reach the coping (an ollie off
    // the lip). On the flat or low in the transition it's a normal ollie.
    if (pop) {
      const popNow = FEEL.popBase + this.charge * FEEL.popCharged;
      if (pr.angle > 0.35) {
        this.pipePopBank = Math.max(this.pipePopBank, popNow);
        this.pipePopTimer = 0.45;
        this.charge = 0;
      } else return this.leavePipe(1, false);
    }
    this.pipePopTimer = Math.max(0, this.pipePopTimer - dt);
    if (this.pipePopTimer <= 0) this.pipePopBank = 0;
    if (Math.abs(P.s) >= hp.lipS(P.z, P.s)) {
      if (hp.maxAngle(P.z) > 1.35 && P.vs * Math.sign(P.s) > 0) {
        // Vertical wall: straight up off the coping, and back into the pipe.
        const extra = input.jump ? FEEL.popBase + this.charge * FEEL.popCharged : this.pipePopBank;
        return this.leavePipe(0, true, false, extra);
      }
      // A taper can shrink under a board already rolling on snow. Don't
      // impose a takeoff and 150 ms of air lockout on a supported exit.
      if (pr.angle < 0.08 && hp.maxAngle(P.z) < 0.08 && !input.jump && !this.pipePopBank && this.taperSupported()) {
        return this.handOffRide(true);
      }
      // A lower wall (where it tapers): you carry on along the wall's own
      // slope over the lip, and normal physics takes it from there.
      return this.leavePipe(0, false, true);
    }
    // Quarterpipe: rolled back out across the floor, away from the wall: hand back to normal riding.
    if (hp.fromWall(P.s) > Math.min(2 * hp.flat, hp.captureOpen) + 1) return this.handOffRide();
    if (!hp.inZ(P.z, 0.2)) return pr.angle < 0.12 ? this.handOffRide() : this.leavePipe(0, false, true);

    const p2 = hp.profile(P.s, P.z);
    const centre = new THREE.Vector3(p2.u + p2.nu * this.foot, p2.y + p2.ny * this.foot, P.z);
    const wp = hp.toWorld(centre);
    const wv = hp.dirToWorld(new THREE.Vector3(p2.tu * P.vs, p2.ty * P.vs, P.vz));
    this.body!.setTranslation({ x: wp.x, y: wp.y, z: wp.z }, true);
    this.body!.setLinvel({ x: wv.x, y: wv.y, z: wv.z }, true);
    this.pipeUp.copy(hp.dirToWorld(new THREE.Vector3(p2.nu, p2.ny, 0))).normalize();
    if (wv.lengthSq() > 0.25) this.pipeFwd.copy(wv).normalize();
    // The board points along your line, forward or fakie, whichever it's
    // already closest to: dropping back in from a straight air you ride out
    // fakie instead of the whole body snapping round in one frame.
    // The board turns onto the new line over a moment (about a tenth of a
    // second), never in a single frame.
    if (this.pipeVisInit) {
      this.pipeVisInit = false;
      const h = this.heading;
      const v = h.addScaledVector(this.pipeUp, -h.dot(this.pipeUp));
      if (v.lengthSq() > 0.12) this.pipeVisFwd.copy(v.normalize());
      else {
        const pf = this.pipeFwd.clone().setY(0);
        const sg = pf.lengthSq() > 0.01 ? Math.sign(pf.dot(this.heading)) || -1 : -1;
        this.pipeVisFwd.copy(this.pipeFwd).multiplyScalar(sg);
      }
    }
    this.pipeSwitch = this.pipeVisFwd.dot(this.pipeFwd) < 0;
    const want = this.pipeFwd.clone().multiplyScalar(this.pipeSwitch ? -1 : 1);
    this.pipeVisFwd.lerp(want, 1 - Math.exp(-14 * dt)).addScaledVector(this.pipeUp, -this.pipeVisFwd.dot(this.pipeUp)).normalize();
    const flat = this.pipeVisFwd.clone().setY(0);
    if (flat.lengthSq() > 0.04) this.yaw = Math.atan2(flat.x, flat.z);
    this.groundNormal.copy(this.pipeUp);
    this.grounded = true;
    this.slip = 0;
    this.contact.copy(wp).addScaledVector(this.pipeUp, -this.foot);
    this.across.crossVectors(this.pipeUp, this.pipeFwd).normalize();
  }

  private taperSupported() {
    const ray = this.probeRay, o = ray.origin, p = this.position;
    o.x = p.x; o.y = p.y; o.z = p.z;
    const hit = this.world.castRayAndGetNormal(ray, this.foot + 0.18, true, undefined, undefined, this.collider ?? undefined);
    if (!hit || hit.normal.y < 0.9 || this.solids.has(hit.collider.handle)) return false;
    const n = hit.normal, d = hit.timeOfImpact;
    const gap = (d - this.halfHeight) * n.y - this.radius;
    if (Math.abs(gap) > 0.05 || this.onRailTop(this.pipeProbe.set(p.x, p.y - d, p.z))) return false;
    const v = this.velocity;
    return Math.abs(v.x * n.x + v.y * n.y + v.z * n.z) < 0.5;
  }

  /** Roll out of a pipe onto the snow (off the end, or back out of a quarterpipe): normal riding again, no hop. */
  private handOffRide(onTaper = false) {
    const P = this.pipe!;
    const hp = P.hp;
    const pr = hp.profile(P.s, P.z);
    // The clamped lip can already be behind us. Keep the supported point.
    const wp = onTaper ? this.position : hp.toWorld(new THREE.Vector3(pr.u + pr.nu * this.foot, pr.y + pr.ny * this.foot, P.z));
    const wv = hp.dirToWorld(new THREE.Vector3(pr.tu * P.vs, pr.ty * P.vs, P.vz));
    this.pipe = null;
    this.pipeAir = null;
    this.pipeDir = null;
    this.state = 'ride';
    this.setGhost(false);
    this.body!.setTranslation({ x: wp.x, y: wp.y, z: wp.z }, true);
    this.body!.setLinvel({ x: wv.x, y: wv.y, z: wv.z }, true);
    this.velocity.copy(wv);
    this.position.copy(wp);
    // The snow you rolled out onto: the first ground probe casts along it.
    this.contactNormal.copy(hp.dirToWorld(new THREE.Vector3(pr.nu, pr.ny, 0))).normalize();
    this.groundNormal.copy(this.contactNormal);
  }

  /** Leave pipe riding: fly out of the pipe (staying "in" it for the re-entry), ollie, or roll out of the end. */
  private leavePipe(pop: number, overLip: boolean, offEnd = false, lipPop = 0) {
    const P = this.pipe!;
    const hp = P.hp;
    const sign = Math.sign(P.s) || 1;
    // A shrinking end can pass under the board in one step. Leave on
    // the running tangent, without pulling the rider back to the new edge.
    const pr = hp.profile(P.s, offEnd ? undefined : P.z);
    const popV = pop * (FEEL.popBase + this.charge * FEEL.popCharged) * 0.8;
    // An ollie in the pipe goes mostly up, not out along the wall's normal.
    const pu = new THREE.Vector2(pr.nu * 0.4, pr.ny * 0.4 + 0.6).normalize();
    const vl = new THREE.Vector3(pr.tu * P.vs + pu.x * popV, pr.ty * P.vs + pu.y * popV, P.vz);
    const centre = new THREE.Vector3(pr.u + pr.nu * this.foot, pr.y + pr.ny * this.foot, P.z);
    if (overLip) {
      // Straight up off a vertical wall, drifting back over the pipe; an
      // ollie at the coping adds height, never sideways push.
      // Restore the original vertical launch. Keep the inward drift
      // bounded so the return still meets the curve near the coping.
      vl.y = (Math.abs(P.vs) + lipPop * 0.7) * FEEL.pipeLipShare;
      const flight = 2 * vl.y / 9.81;
      const inset = Math.min(0.36, hp.radius * 0.09);
      vl.x = -sign * Math.min(0.45, Math.abs(P.vs) * FEEL.pipeLipShare * 0.3, inset / Math.max(0.1, flight));
      // Compared with the old 0.45 m/s drift, a shorter inset means a
      // steeper catch. Estimate the extra tangential share from the lost
      // horizontal distance divided by the catch radius, capped at a third.
      const catchRadius = Math.max(1, hp.radius - this.foot - 0.05 - inset);
      this.pipeReturnDrag = hp.hasWall(-sign) ? -sign * Math.min(1 / 3, Math.max(0, 0.45 * flight - inset) / catchRadius) : 0;
      this.pipePopBank = 0;
      this.pipePopTimer = 0;
      centre.x = sign * (hp.flat + hp.radius - this.foot - 0.05);
      centre.y = hp.radius;
    }
    const wp = offEnd ? this.position : hp.toWorld(centre);
    const wv = hp.dirToWorld(vl);
    this.pipe = null;
    this.charge = 0;
    this.state = 'air';
    this.body!.setTranslation({ x: wp.x, y: wp.y, z: wp.z }, true);
    this.body!.setLinvel({ x: wv.x, y: wv.y, z: wv.z }, true);
    this.velocity.copy(wv);
    this.takeoff();
    if (pop) this.latchHeld(wv);
    if (overLip && lipPop > 0) {
      // A deliberate wall pop has its own flight back to the lip.
      this.spinLatch = 0;
      if (2 * vl.y / 9.81 >= FEEL.flipAir) this.flipLatch = 0;
    }
    this.popGrace = 0.15;
    this.popTimer = pop ? 0.16 : 0;
    if (offEnd) {
      this.pipeAir = null;
      this.pipeDir = null;
      this.setGhost(false);
    } else {
      this.pipeAir = hp;
      this.pipeLean = 0;
      this.pipeLipAir = overLip;
      this.setGhost(true);
    }
    // Keep the board pointing the way you rode up the wall (no snap sideways
    // at the lip); a straight air comes back down fakie, like a real pipe.
    if (overLip) {
      // Heading = across toward the wall you rode up, plus your drift down the pipe.
      const up = hp.dirToWorld(new THREE.Vector3(sign * Math.max(1, Math.abs(P.vs)), 0, P.vz)).setY(0);
      this.pipeLipYaw = Math.atan2(up.x, up.z) + (this.pipeSwitch ? Math.PI : 0);
      this.alignYaw = this.pipeLipYaw;
    }
  }

  /** In the air above a pipe: catch the re-entry onto the wall. Returns true if handled. */
  private pipeAirStep(input: RideInput): boolean {
    const hp = this.pipeAir!;
    const local = hp.toLocal(this.position, this.pipeProbe);
    const vl = hp.dirToLocal(this.velocity);
    const outZ = !hp.inZ(local.z, 0);
    // The wall ends at its local lip, well short of the full radius in a taper.
    // Beyond that lip contact() can never catch us. Return the deck to Rapier
    // while the capsule is still above it, including on a rising ollie.
    const wallSide = Math.abs(local.x) > hp.flat && hp.hasWall(local.x);
    const overDeck = wallSide && !hp.inX(local, 0);
    const outX = !hp.hasWall(local.x) && hp.fromWall(local.x) > Math.min(2 * hp.flat, hp.captureOpen) + 1;
    if (outZ || outX || overDeck) {
      // Back to normal physics (landing on the deck or leaving the pipe).
      this.pipeAir = null;
      if (outZ) this.pipeDir = null;
      this.setGhost(false);
      return false;
    }
    // Start banking into a vertical return before contact. Estimate the
    // remaining drop from the same inner circle as hp.contact. This only
    // tilts the drawing, never the approach, trick angles or catch test.
    let lean = 0;
    if (this.pipeLipAir && wallSide && vl.y < 0) {
      const radius = hp.radius - this.foot - 0.05;
      const sin = THREE.MathUtils.clamp((Math.abs(local.x) - hp.flat) / radius, 0, 1);
      const cos = Math.sqrt(1 - sin * sin);
      const gap = Math.max(0, local.y - hp.radius + radius * cos);
      const time = 2 * gap / (Math.sqrt(vl.y * vl.y + 2 * 9.81 * gap) - vl.y);
      lean = (1 - THREE.MathUtils.smoothstep(time, 0, 0.28))
        * THREE.MathUtils.smoothstep(hp.maxAngle(local.z), 1.35, 1.55)
        * (1 - THREE.MathUtils.smoothstep(Math.abs(wrapPi(this.pitch)), FEEL.cleanPitch, FEEL.bailPitch));
      hp.dirToWorld(this.pipeBank.set(-Math.sign(local.x) * sin, cos, 0), this.pipeBank);
    }
    // Short airs and late flip finishes may have only a few ticks to bank.
    this.pipeLean += THREE.MathUtils.clamp(lean - this.pipeLean, -6 * FEEL_DT, 6 * FEEL_DT);
    if (!wallSide && vl.y >= 0) return false;
    const s = hp.contact(local, this.foot);
    if (s === null) return false;

    // Re-entry. Grade the landing on rotation (direction doesn't matter in a pipe).
    const pr = hp.profile(s, local.z);
    // A low jump can meet the wall before its apex. Test approach along
    // the surface normal so an upward launch away from the snow stays free.
    const vn = vl.x * pr.nu + vl.y * pr.ny;
    if (vl.y >= 0 && vn >= 0) return false;
    const holding = this.grab !== null;
    this.endGrab();
    const pitchMis = Math.abs(wrapPi(this.pitch));
    const landing: Landing = pitchMis > FEEL.bailPitch ? 'bail' : pitchMis > FEEL.cleanPitch || holding ? 'sketchy' : 'clean';
    this.compress = Math.min(1, Math.abs(vn) / 9);
    this.legV -= Math.abs(vn);
    this.cushionLanding(Math.abs(vn) * 0.6, wrapPi(this.pitch));
    this.onLand?.(Math.abs(vn), this.airTime);
    this.reportTrick(landing, landing === 'clean' && pitchMis < FEEL.perfectPitch, Math.abs(vn), false, 'Pipe return');
    if (landing === 'bail') {
      this.pipeAir = null;
      this.pipeDir = null;
      this.state = 'air';
      this.setGhost(false);
      this.enterBail(Math.abs(vn), 'over');
      // Keep the failed grade and real collision. A near miss can slide
      // back down the wall without packing into a ball on the flat.
      this.pipeSpill = pitchMis < FEEL.bailPitch + 0.45;
      return true;
    }
    // Same as a landing on the snow: the legs soak up the speed into the
    // wall, and the board slapping it costs friction in proportion to that
    // impact (no flat penalty for a sketchy one; the wobble shows it).
    let vs = vl.x * pr.tu + vl.y * pr.ty, vz = vl.z;
    const along = Math.hypot(vs, vz);
    if (along > 1e-3) {
      const k = Math.max(0, along - FEEL.landMu * Math.abs(vn)) / along;
      vs *= k;
      vz *= k;
    }
    // A clean drop back in over the coping: the curve turns part of the speed
    // into the wall down along it. Always less than the wall just took, and
    // brake still bleeds it away. A tuck can keep the same share if the
    // board lines up with the return, nose or tail first.
    if (landing === 'clean' && this.pipeLipAir && vn < 0 && pr.angle > 0 && vs * s < 0 && Math.abs(vs) > 0.5) {
      // A straight air comes back fakie. Judge the takeoff line in either
      // stance, independent of downhill drift accumulated during the air.
      const error = Math.acos(Math.min(1, Math.abs(Math.cos(this.yaw - this.pipeLipYaw))));
      const across = THREE.MathUtils.smoothstep(error, FEEL.cleanYaw, FEEL.bailYaw);
      const share = FEEL.pipeReentryKeep * (1 - across * Math.min(1, input.tuck)) * (1 - Math.min(1, input.brake));
      const v = Math.abs(vs);
      vs = Math.sign(vs) * Math.min(v + FEEL.pipeReentryMax, Math.sqrt(v * v + share * vn * vn));
    } else this.pipeReturnDrag = 0;
    // Keep the actual airborne pose, including the last frame of a spin.
    // The normal and heading in pipeStep still belong to takeoff this tick.
    this.pipeTurn = pr.angle > 0 ? 0 : PIPE_TURN;
    this.pipeCatch.copy(this.visual.quaternion);
    this.pipe = { hp, s, vs, z: local.z, vz };
    this.pipeAir = null;
    this.state = 'pipe';
    this.pipeVisInit = true;
    this.setGhost(true);
    this.pitch = 0;
    this.spinVel = this.flipVel = 0;
    if (landing === 'sketchy') this.wobble = 1;
    return true;
  }

  // ------------------------------------------------------------------ bails

  /**
   * Rapier handles the impact. Only snow contact starts the grounded fall.
   * kind 'over' = head over heels (under-/over-rotated), 'roll' = caught an
   * edge or landed sideways and log-rolls down the hill.
   */
  private enterBail(impact = 6, kind: 'over' | 'roll' = 'roll', recovery: Rider['recovery'] = 'ball', rock = this.onRock) {
    this.recovery = recovery;
    this.rockFall = rock;
    this.wallDeflection = false;
    this.hardFall = this.onMetal || rock || recovery === 'splat';
    this.fallSpin = THREE.MathUtils.clamp(this.spinVel / 10, -1, 1);
    this.fallFlip = THREE.MathUtils.clamp(this.flipVel / 8, -1, 1);
    this.pipe = null;
    this.pipeAir = null;
    this.pipeDir = null;
    this.collider?.setSensor(false);
    this.body?.setGravityScale(1, true);
    this.bailSwitch = this.state === 'air' ? this.switchTakeoff : this.poseBack;
    this.wipeoutClock = this.shellAngle = this.ballSteer = 0;
    this.curlHeld = this.curled = 0;
    this.pipeSpill = false;
    this.burstT = -1;
    this.state = 'bail';
    this.cancelJumpInput();
    this.coyote = this.popBuffer = 0;
    this.landT = -1;
    this.bailTime = 0;
    this.wipeoutInterrupted = false;
    this.seed = ++this.falls + Math.round(impact * 4) + (recovery === 'back' ? 50 : 0);
    this.rideOffT = -1;
    this.rescued = false;
    // Falls to the side the board was sliding toward; dead straight, the crash decides.
    const slip = this.slipToChest(this.velocity);
    this.flairSide = Math.abs(slip) > 0.5 ? Math.sign(slip) : vary(this.seed, 0) < 0 ? -1 : 1;
    this.bailSide = this.flairSide;
    this.bailRoll = 0;
    this.bailRate = Math.min(8.5, 0.31 * impact + 3.6 * Math.abs(this.fallFlip) + 1.9 * Math.abs(this.fallSpin));
    this.powderStart = 0;
    this.skipDelay = this.powderTime = this.powderDistance = 0;
    this.bailSeed = vary(this.seed, 1);
    this.metalHit = -1;
    this.spillSoftness = 0;
    this.spinVel = this.flipVel = 0;
    this.grab = null;
    this.bailImpact = impact;

    const v = this.velocity.clone();
    const flat = v.clone().setY(0);
    const dir = flat.lengthSq() > 0.25 ? flat.normalize() : this.heading.clone().setY(0).normalize();
    const across = new THREE.Vector3().crossVectors(UP, dir).normalize();
    // Let actual sideways travel set the shoulder that catches. A small,
    // replayable difference remains for nearly identical impacts.
    const broadside = Math.min(1, Math.abs(slip) / Math.max(1, Math.hypot(v.x, v.z)));
    const mix = (kind === 'over' ? 0.17 : 0.61) + 0.21 * broadside + 0.095 * vary(this.seed, 2);
    this.bailAxis.copy(across).multiplyScalar(Math.cos(mix * Math.PI / 2)).addScaledVector(dir, Math.sin(mix * Math.PI / 2) * this.bailSide).normalize();
    if (kind === 'over' && (Math.abs(this.fallFlip) > 0.24 ? this.fallFlip < 0 : wrapPi(this.pitch) < 0)) this.bailAxis.negate();

    // Dissipate energy at contact. Keep solver separation and free fall,
    // never add a launch for a particular style of recovery.
    const keep = this.rockFall ? 1 : THREE.MathUtils.clamp(0.96 - impact * 0.009, 0.72, 0.96);
    const n = this.grounded ? this.groundNormal : UP;
    const vn = v.dot(n);
    const tang = v.clone().addScaledVector(n, -vn).multiplyScalar(keep);
    tang.addScaledVector(n, this.grounded ? Math.max(0, vn) : vn);
    this.body?.setLinvel({ x: tang.x, y: tang.y, z: tang.z }, true);
    this.onBail?.(impact);
  }

  /**
   * Fast, on open snow and not a failed flip: slide it out instead of rolling
   * up. Travelling toward the chest (a caught toe edge) goes down on the
   * belly, toward the back (a heel edge) on the back. A straight board goes
   * the way it was tipped.
   */
  private slideFor(grade: { pitchMis: number; tip: number; lead: number }, flip: number): Rider['recovery'] {
    const v = this.velocity, n = this.contactNormal;
    const into = v.dot(n);
    if (this.onMetal || this.onRock || n.y < W.minNormal || v.lengthSq() - into * into < S.minSpeed ** 2
      || Math.abs(flip) > S.flipTilt || grade.pitchMis > FEEL.bailPitch || this.kickerAhead()) return 'ball';
    const chest = (v.x * Math.cos(this.yaw) - v.z * Math.sin(this.yaw)) * this._stance / Math.max(1, Math.hypot(v.x, v.z));
    if (Math.abs(chest) > 0.12) return chest > 0 ? 'belly' : 'back';
    return grade.tip * grade.lead > 0 ? 'belly' : 'back';
  }

  /** A kicker close enough ahead that a snowball could still burst off its lip. */
  private kickerAhead() {
    const p = this.position, v = this.velocity, speed = Math.hypot(v.x, v.z);
    for (const k of this.kickers) {
      const dx = k.lip.x - p.x, dz = k.lip.z - p.z;
      const along = (dx * v.x + dz * v.z) / speed;
      if (along > 0 && along < speed * S.lipAhead && Math.abs(dx * v.z - dz * v.x) / speed < k.halfWidth + 1) return true;
    }
    return false;
  }

  // Guide the capsule along the measured tangent
  // so neither the collider nor the chase target ever follows it underground.
  private wipeoutStep(dt: number) {
    const body = this.body!;
    const n = this.contactNormal;
    const t = this.wipeoutClock;
    this.previousClock = t;
    this.previousAngle = this.shellAngle;
    const v = this.glide;
    // Position is fixed through this step. Keep independent lab samplers independent.
    const bed = this.depthToSoftness ? this.sampleDepth?.() : undefined;
    const softness = bed === undefined ? undefined : this.depthToSoftness!(bed);
    if (!t) {
      body.setBodyType(this.R.RigidBodyType.KinematicPositionBased, true);
      v.copy(this.velocity);
      this.previousAngle = this.shellAngle = 0;
      const along = Math.sqrt(Math.max(0, v.lengthSq() - v.dot(n) ** 2));
      this.spillSoftness = softness ?? this.sampleSoftness?.() ?? 0;
      // A crossed board can trip a fast rider all the way over.
      // Choose the free fall from momentum, on a hard strike or a digging edge.
      const trip = Math.abs(this.slipToChest(v)) >= 17 && (this.spillSoftness > 0.45 || this.bailImpact > 10);
      if (this.recovery === 'ball' || trip) this.recovery = 'tumble';
      this.snowDust = Math.max(this.snowDust, 0.44 + 0.56 * this.spillSoftness);
      // A side strike is not a second vertical impact when we reach snow.
      const strike = this.hardFall ? (this.bailTime > dt ? Math.max(0, -this.slideVelocity.dot(n)) : 0) : this.bailImpact;
      this.planted = false;
      this.deckTouch = 0;
      this.model.spill.start(this.visQ, this.bailAxis, n, this.bailSide, strike, along,
        this.surfaceDist + this.visual.position.dot(n),
        this.recovery === 'back' ? -1 : this.recovery === 'belly' ? 1 : 0, this.spillSoftness, this.bailSeed,
        this.fallSpin, this.fallFlip);
    }
    const held = this.looseFalls && this.holdCurl(t, dt);
    const slide = this.recovery === 'belly' || this.recovery === 'back';
    const ball = this.recovery === 'ball', finish = ball ? W.finish + this.powderStart : S.finish;
    // Don't start the save halfway through a second skip. Let a real
    // overturn find support before closing its pickup window. Gravity,
    // capsule motion and the contact counters keep running in real time.
    const carry = this.recovery === 'tumble' && !this.hardFall && !this.pipeSpill
      && t >= S.land - W.righting - 0.07 && this.skipDelay < 0.42
      && this.model.spill.rolling && v.lengthSq() >= W.packSpeed ** 2
      && v.y < -W.downhill * v.length() && (bed ?? this.sampleDepth?.() ?? 0) >= W.packDepth;
    if (carry) this.skipDelay += dt;
    this.wipeoutClock = carry || held ? t : Math.min(finish, t + dt * (this.input.jump || this.curled ? W.quickRate : 1));
    const now = this.wipeoutClock;
    const share = slide ? 1 : W.gravityShare;
    v.y -= 9.81 * dt * share;
    // As on the board: a change of slope turns the ball, it does not slow it.
    // Gravity's own push into the snow is not turned into speed.
    const normal = v.dot(n);
    v.addScaledVector(n, -normal);
    const tangent = v.length();
    const turned = normal > 0 ? normal : Math.max(0, -normal - 9.81 * share * n.y * dt * 1.05);
    if (tangent > 0.5 && turned < 0.5 * tangent) v.multiplyScalar(Math.hypot(tangent, turned) / tangent);
    if (slide) {
      // A body dragging on the snow: friction from its weight, plus the air.
      const sp = v.length();
      if (sp > 1e-4) v.multiplyScalar(Math.max(0, sp - (S.mu * 9.81 * n.y + FEEL.dragNormal * sp * sp) * dt) / sp);
    } else v.multiplyScalar(Math.exp(-W.rollDrag * dt));
    const speed = v.length();
    const moving = speed > 0.5;
    // The stick leans the ball into a turn. Turning about the snow's normal
    // keeps the speed, and limited grip makes fast turns wide.
    const loose = this.looseFalls;
    this.ballSteer += (this.input.steer * (loose ? THREE.MathUtils.smoothstep(t, L.steerFrom, L.steerFull) : THREE.MathUtils.smoothstep(t, W.gather, W.cover)) - this.ballSteer)
      * (1 - Math.exp(-(loose ? L.steerEase : W.steerEase) * dt));
    if (moving) v.applyAxisAngle(n, -this.ballSteer * Math.min(loose ? L.steerRate : W.steerRate, (loose ? L.steerG : slide ? S.steerG : W.steerG) * 9.81 * n.y / speed) * dt);
    if (moving) this.across.crossVectors(n, v).normalize();
    else this.across.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    this.contact.copy(this.position).addScaledVector(n, -this.surfaceDist);
    const down = ball ? W.slap + this.powderStart : S.land;
    const burst = W.burst + this.powderStart;
    if (ball && t < burst) this.shellAngle += speed / (W.radius * this.ballSize) * dt;
    this.pitch = this.tumble = this.bailRoll = 0;
    if (moving) this.yaw = Math.atan2(v.x, v.z) + (this.bailSwitch ? Math.PI : 0);
    this.model.spill.step(dt, down - now, speed, n, this.across, this.yaw, this._stance, ball, this.input.jump, this.ballSteer,
      softness ?? this.sampleSoftness?.() ?? this.spillSoftness);
    const spill = this.model.spill;
    if (!ball && !slide && !this.hardFall && !this.pipeSpill && now < S.land - W.righting) {
      // Require real elapsed time and distance in one uninterrupted
      // downhill patch. Neither the JUMP clock nor airborne travel counts.
      if (speed >= W.packSpeed && v.y < -W.downhill * speed && this.snowContact && spill.touching
          && (bed ?? this.sampleDepth?.() ?? 0) >= W.packDepth) {
        this.powderTime += dt;
        this.powderDistance += speed * dt;
        if (spill.rolling && this.powderTime >= W.gather && this.powderDistance >= W.packDistance) {
          this.recovery = 'ball';
          this.powderStart = now - W.gather;
          this.shellAngle = this.previousAngle = 0;
          this.spillSoftness = softness ?? this.sampleSoftness?.() ?? 0;
          this.snowDust = Math.max(this.snowDust, 0.44 + 0.56 * this.spillSoftness);
        }
      } else this.powderTime = this.powderDistance = 0;
    }
    if (spill.strike && !this.snowballActive && !this.planted) this.onBailHit?.(spill.strike, softness);
    if (ball && t < burst && now >= burst) this.onBreach?.(false);
    if (now >= finish) {
      this.endWipeout();
      this.state = 'ride';
      this.startRideOff(slide ? 'steeze' : ball ? 'brush' : this.bailImpact > 9 ? 'groggy'
        : this.bailSeed > 0.35 ? 'steeze' : this.bailSeed < -0.35 ? 'brush' : 'shake');
      return;
    }
    this.moveWipeout(n, v, dt);
  }

  private moveWipeout(n: THREE.Vector3, v: THREE.Vector3, dt: number) {
    // The ground probe can accept snow up to 16 cm below the capsule.
    // Ease down into that gap. A one-step snap looks like a vertical
    // velocity spike even though the tangent has already lost energy.
    const gap = this.surfaceDist - (this.halfHeight * n.y + this.radius);
    const correction = Math.max(-gap, -1.2 * dt);
    this.nextSlide.copy(this.position).addScaledVector(n, correction).addScaledVector(v, dt);
    this.body!.setNextKinematicTranslation(this.nextSlide);
  }

  /**
   * ACTION held in a steered fall: curl up, and keep the closed ball rolling. Let go,
   * press JUMP or run out of speed and it opens. True while the ball's clock waits.
   */
  private holdCurl(t: number, dt: number) {
    const on = !!this.input.curl && !this.input.jump && !this.hardFall && !this.pipeSpill;
    this.curlHeld = on ? this.curlHeld + dt : 0;
    const ball = this.recovery === 'ball', at = t - this.powderStart;
    if (!ball) {
      if (this.curlHeld < L.settle || t > L.last || this.glide.lengthSq() < L.slow ** 2) return false;
      this.recovery = 'ball';
      this.powderStart = t - W.gather;
      this.shellAngle = this.previousAngle = 0;
      this.model.spill.curl();
      this.snowDust = Math.max(this.snowDust, 0.44 + 0.56 * this.spillSoftness);
      return false;
    }
    if (at < L.closed || at >= L.open) return false;
    if (on && this.glide.lengthSq() >= L.slow ** 2) {
      this.curled += dt;
      return true;
    }
    // Nothing moves inside the closed ball, so opening skips the wait.
    if (this.curled) this.powderStart = t - L.open;
    return false;
  }

  private endWipeout() {
    this.body!.setBodyType(this.R.RigidBodyType.Dynamic, true);
    this.body!.setLinvel(this.glide, true);
    this.wipeoutClock = this.bailRoll = 0;
    this.visual.visible = true;
  }

  /** Rolling over the lip of a registered kicker, up its ramp and fast enough to launch. */
  private atKickerLip(v = this.glide, reach: number = W.lipReach, wide = 0.4, slow: number = W.lipSpeed) {
    const p = this.position;
    for (const k of this.kickers) {
      const dx = p.x - k.lip.x, dz = p.z - k.lip.z;
      let ax = k.start ? k.lip.x - k.start.x : v.x, az = k.start ? k.lip.z - k.start.z : v.z;
      const len = Math.hypot(ax, az) || 1;
      ax /= len;
      az /= len;
      if (Math.abs(dx * ax + dz * az) < reach && Math.abs(dx * az - dz * ax) < k.halfWidth + wide
        && Math.abs(p.y - k.lip.y) < 2.5 && v.x * ax + v.z * az > slow) return true;
    }
    return false;
  }

  /** Something steep right in front: the kinematic ball would pass through it. */
  private wallAhead(dt: number) {
    const v = this.glide, speed = v.length();
    if (speed < 0.5) return false;
    const p = this.position, d = this.sweepRay.dir;
    d.x = v.x / speed;
    d.y = v.y / speed;
    d.z = v.z / speed;
    // At the hips and at the shins, so low boxes and rocks count too.
    for (let i = 0; i < 2; i++) {
      const o = this.sweepRay.origin, drop = i * 0.5;
      o.x = p.x;
      o.y = p.y - drop;
      o.z = p.z;
      const hit = this.world.castRayAndGetNormal(this.sweepRay, this.radius + speed * dt + 0.05, true, undefined, undefined, this.collider ?? undefined);
      if (hit && hit.normal.y < W.minNormal && hit.normal.x * d.x + hit.normal.y * d.y + hit.normal.z * d.z < -0.3) return true;
    }
    return false;
  }

  /** Off the snow with the board underfoot: an ordinary jump from here on, with no pop and no trick loaded. */
  private launchFromWipeout() {
    const t = this.wipeoutClock, v = this.glide;
    const ball = this.recovery === 'ball';
    // The powder leaves from the last snow touched, never from the air.
    if (this.looseFalls || (ball && t < W.burst + this.powderStart) || (this.recovery === 'tumble' && t < S.land)) {
      this.onBreach?.(false, true);
      this.burstT = 0;
      this.rescued = true;
    }
    const hidden = ball && t - this.powderStart >= W.cover && t - this.powderStart < W.burst;
    this.endWipeout();
    this.velocity.copy(v);
    this.lastAirVel.copy(v);
    this.yaw = Math.atan2(v.x, v.z) + (this.bailSwitch ? Math.PI : 0);
    this.pitch = this.tumble = this.edge = 0;
    this.contactNormal.copy(this.lastNormal);
    if (hidden) {
      // The arms are already opening as the powder clears.
      this.pose.spread = 0.7;
      this.pose.tuck = 0;
      this.pose.twist = this.bailSwitch ? W.lipTwist : -W.lipTwist;
    }
    this.grounded = false;
    this.charge = this.coyote = this.popBuffer = 0;
    this.takeoff();
  }

  /**
   * Did the last physics step end on a tree, wall or rock? Only a sudden loss
   * of speed asks the solver, so ordinary riding costs nothing. The rail and
   * box limits decide what is hard enough; softer and glancing hits keep the
   * plain bump they always had.
   */
  private hitSolid() {
    if (!this.solids.size || !this.collider || this.recovery === 'splat') return;
    const v = this.lastVel, speed = v.length();
    if (speed < FEEL.sideHitBail * 0.7 || v.distanceToSquared(this.velocity) < (FEEL.sideHitBail * 0.5) ** 2) return;
    this.solidKind = null;
    this.solidImpact = 0;
    this.world.contactPairsWith(this.collider, this.readSolid);
    const kind = this.solidKind as SolidKind | null, impact = this.solidImpact, n = this.solidNormal;
    if (!kind) return;
    // The top of something is a landing, not a wall. A rock's face can lean back
    // as far as that and still stop you: forward speed lost tells them apart.
    if (n.y > X.faceNormal && (kind !== 'rock' || Math.hypot(v.x, v.z) - Math.hypot(this.velocity.x, this.velocity.z) < X.rockStop)) return;
    const square = impact / speed;
    if (square < X.minSquare || !(impact > FEEL.sideHitBail || (square > 0.8 && impact > FEEL.sideHitBail * 0.7))) return;
    const p = this.position;
    const at = this.solidCollider!.projectPoint(p, false);
    if (at) this.solidPoint.set(at.point.x, at.point.y, at.point.z);
    else this.solidPoint.copy(p).addScaledVector(n, -this.radius);
    if (this.state === 'bail') {
      // Already down: a rock is one more knock, a tree or wall stops the fall.
      if (kind === 'rock') return;
    } else {
      this.endGrab();
      this.grind = null;
      this.reportTrick('bail', false, impact, false, kind + ' hit');
    }
    if (this.wipeoutClock) this.endWipeout();
    if (kind === 'rock') this.enterBail(impact, 'over', 'ball', true);
    else if (kind === 'wall' && speed > 16 && square < 0.9 && Math.abs(n.y) < 0.2) {
      // A glancing wall hit leaves a fraction of the incoming tangent.
      // Resolve only the horizontal face normal. No extra upward impulse.
      const out = this.slideTangent.copy(n).setY(0).normalize();
      const inward = Math.max(0, -v.dot(out));
      const deflected = this.slideVelocity.copy(v).addScaledVector(out, inward)
        .multiplyScalar(0.69 - 0.18 * square).addScaledVector(out, (0.25 - 0.13 * square) * inward);
      this.velocity.copy(deflected);
      const notify = this.onBail;
      this.onBail = null;
      this.enterBail(impact, 'over', 'tumble');
      this.onBail = notify;
      this.hardFall = this.wallDeflection = true;
      // Swing the shoulder away from the face.
      if (this.bailAxis.x * out.z < this.bailAxis.z * out.x) this.bailAxis.negate();
      this.body!.setLinvel(this.velocity, true);
    } else this.enterSplat(impact);
    this.onSolidHit?.(kind, impact);
  }

  /**
   * About to hit a small tree this very step, fast and square? Then the trunk
   * gives instead of the rider: it breaks now and takes its share of the speed
   * into it. Everything else is left for the solver and `hitSolid`.
   */
  private snapTree(v: THREE.Vector3, dt: number) {
    const speed = v.length();
    if (!this.smallTrees || speed < SNAP.speed) return;
    const p = this.position, trees = this.smallTrees.items;
    for (let i = 0; i < trees.length; i++) {
      const tree = trees[i];
      if (tree.broken || Math.abs(p.x - tree.center.x) > 2 || Math.abs(p.z - tree.center.z) > 2) continue;
      const hit = this.collider!.castCollider(v, tree.collider, STILL, 0, dt * 1.1, true);
      if (!hit) continue;
      // The capsule never turns, so its local normal is the world one.
      const n = this.snapWay.set(-hit.normal1.x, -hit.normal1.y, -hit.normal1.z), into = -v.dot(n);
      if (into < SNAP.speed || into < SNAP.square * speed) continue;
      this.solidNormal.copy(n);
      this.solidPoint.copy(p).addScaledVector(v, hit.time_of_impact).addScaledVector(n, -this.radius);
      this.smallTrees.break(tree, v, n);
      this.onTreeSnap?.(into, v);
      // Slow down along the snow, not into it or off it.
      if (this.grounded) n.addScaledVector(this.contactNormal, -n.dot(this.contactNormal));
      n.normalize();
      v.addScaledVector(n, -v.dot(n) * (1 - SNAP.keep));
      if (this.state === 'air') this.endGrab();
      this.shakeT = 0;
      this.wobble = Math.max(this.wobble, 0.5);
      return;
    }
  }

  /** Flat against a tree or a wall: all the speed is gone. */
  private enterSplat(impact: number) {
    const notify = this.onBail;
    this.onBail = null; // the body is on the obstacle, not in the snow
    this.enterBail(impact, 'over', 'splat');
    this.onBail = notify;
    this.velocity.set(0, 0, 0);
    this.body!.setLinvel(this.velocity, true);
    this.splatClock = this.splatPrev = this.splatRender = 1e-4;
    this.splatWait = 0;
    this.splatH = this.splatHPrev = X.stand;
    this.splatOut.copy(this.solidNormal).setY(0);
    if (this.splatOut.lengthSq() < 1e-4) this.splatOut.copy(this.lastVel).setY(0).negate();
    this.splatOut.normalize();
    // Off centre, the body rolls round the free side first.
    const off = (this.solidPoint.x - this.position.x) * this.splatOut.z - (this.solidPoint.z - this.position.z) * this.splatOut.x;
    if (Math.abs(off) > 0.04) this.flairSide = Math.sign(off);
  }

  private splatStep(dt: number) {
    const n = this.contactNormal, v = this.slideVelocity;
    const t = this.splatPrev = this.splatClock;
    this.splatHPrev = this.splatH;
    let now = t + dt * (this.input.jump ? X.quickRate : 1);
    // On its back the body falls the last bit onto the snow instead of hanging at standing height.
    const target = splatHeight(now);
    this.splatH = !this.grounded ? X.stand : now < X.kip ? Math.max(target, this.splatH - Math.max(4.5, 2 + this.bailImpact * 0.3) * dt) : target;
    const down = this.grounded && this.contactNormal.y > W.minNormal && this.splatH < X.lie + 0.02;
    if (now >= X.flat && t <= X.flat && !down) {
      now = X.flat;
      if ((this.splatWait += dt) > X.maxWait) {
        this.recovery = 'ball';
        this.splatClock = this.splatRender = 0;
        this.wipeoutInterrupted = true;
        return;
      }
    }
    this.splatClock = now;
    if (t <= X.flat && now > X.flat) this.onBailHit?.(0.5);
    if (t < X.kip && now >= X.kip) this.pickExit();
    if (now < X.topple) {
      // Stuck on, then a little slip down if there is no snow under the board.
      v.set(0, (this.grounded || now < X.stick ? 0 : -X.slip * (now - X.stick)) + 9.81 * dt, 0);
    } else {
      const fall = this.velocity.y, back = now <= X.flat ? X.fallBack : Math.max(0, this.velocity.dot(this.splatOut)) * Math.exp(-X.drag * dt);
      v.copy(this.splatOut).multiplyScalar(back);
      // The spring to the feet rolls the board off at walking pace, so nobody stands in front of a trunk.
      if (now >= X.kip) {
        const way = this.splatExit - (this.bailSwitch ? Math.PI : 0), roll = X.roll * splatTwist(now);
        v.x += Math.sin(way) * roll;
        v.z += Math.cos(way) * roll;
      }
      if (this.grounded) {
        v.addScaledVector(n, -v.dot(n) - 0.05);
        v.y += 9.81 * dt;
      } else v.y = fall;
    }
    this.contact.copy(this.position).addScaledVector(n, -this.surfaceDist);
    if (now >= X.kip) this.yaw = this.splatExit;
    if (now >= X.finish) {
      this.splatClock = 0;
      this.tumble = this.bailRoll = this.pitch = this.edge = 0;
      this.state = 'ride';
      this.startRideOff('groggy');
      if (this.snowContact) this.onBreach?.(true);
    }
    this.body!.setLinvel(v, true);
  }

  /** The clear way out closest to straight down the hill (or to where the stick points). */
  private pickExit() {
    const n = this.contactNormal, d = this.sweepRay.dir, o = this.sweepRay.origin, p = this.position;
    const flat = n.y > 0.9999;
    const base = flat ? Math.atan2(-this.splatOut.x, -this.splatOut.z) : Math.atan2(n.x, n.z);
    const lead = this.input.steer < -0.2 ? 1 : this.input.steer > 0.2 ? -1 : this.stance;
    let heading = Math.atan2(this.splatOut.x, this.splatOut.z);
    for (let i = 0; i < 13; i++) {
      const a = base + (i % 2 ? 1 : -1) * lead * Math.ceil(i / 2) * Math.PI / 12;
      let clear = true;
      // Both shoulders and the middle have to get past, level and along the snow. Snow itself never blocks.
      for (let k = 0; k < 6 && clear; k++) {
        const side = (k % 3 - 1) * (this.radius + 0.12);
        d.x = Math.sin(a);
        d.z = Math.cos(a);
        d.y = k < 3 ? 0 : -(n.x * d.x + n.z * d.z) / n.y;
        const len = Math.hypot(d.x, d.y, d.z);
        d.x /= len; d.y /= len; d.z /= len;
        o.x = p.x + Math.cos(a) * side;
        o.y = p.y;
        o.z = p.z - Math.sin(a) * side;
        const hit = this.world.castRayAndGetNormal(this.sweepRay, X.clear, true, undefined, undefined, this.collider ?? undefined);
        clear = !hit || hit.normal.y > X.faceNormal;
      }
      if (clear) { heading = a; break; }
    }
    this.splatExit = heading + (this.bailSwitch ? Math.PI : 0);
  }

  private bailStep(dt: number) {
    this.bailTime += dt;
    this.probeGround();
    if (this.recovery === 'splat') return this.splatStep(dt);
    if (this.onMetal && this.metalHit < 0) {
      this.hardFall = true;
      this.metalHit = this.bailTime;
    }
    if (this.rockFall && !this.wipeoutInterrupted && !this.wipeoutClock) {
      // Thrown up off the rock: no snow under the body yet, so nothing may hold it down.
      if (this.velocity.dot(this.contactNormal) > 0.5) this.grounded = this.onMetal = this.onRock = false;
      // Wait for a supported landing before starting the recovery.
      if (!this.grounded) this.bailTime = Math.min(this.bailTime, this.standTime * 0.55);
    }
    let canGlide = this.snowContact && this.contactNormal.y > W.minNormal
      && Math.abs(this.surfaceDist - this.radius - this.halfHeight * this.contactNormal.y) < W.maxGap;
    if (this.wipeoutClock) {
      // The snow drops away faster than a ball can follow it: a lip or a ledge.
      // The probe can also catch the steep back of a lip, which faces away from the travel; a wall faces it.
      const off = !this.onMetal && (!this.grounded || this.glide.dot(this.contactNormal) > (canGlide ? W.launchSpeed : 0));
      const ball = this.recovery === 'ball';
      if (off) {
        if (this.looseFalls && this.wipeoutClock >= L.lipFrom && (this.atKickerLip(this.glide, W.lipReach, L.wide, L.lipSpeed)
          || ((!this.grounded || this.glide.dot(this.contactNormal) > L.away) && this.glide.lengthSq() > L.dropSpeed ** 2))) return this.launchFromWipeout();
        const lip = (ball || this.recovery === 'tumble') && this.wipeoutClock - this.powderStart >= W.lipFrom && this.atKickerLip();
        if (lip || this.wipeoutClock >= (ball ? W.slap + this.powderStart : S.land)) return this.launchFromWipeout();
      }
      if (off || (canGlide && this.wallAhead(dt))) canGlide = false;
    }
    if (canGlide) this.lastNormal.copy(this.contactNormal);
    if (!this.wipeoutInterrupted && canGlide && (this.wipeoutClock || (this.bailTime < this.standTime && this.velocity.dot(this.contactNormal) < 0.5))) {
      return this.wipeoutStep(dt);
    }
    if (this.wipeoutClock) {
      // A lip or a wall cut the glide short. Release immediately, never snap across a gap.
      this.wipeoutInterrupted = true;
      this.ledgeOffset.copy(this.visual.position);
      this.endWipeout();
      return;
    }
    const v = this.slideVelocity.copy(this.velocity);
    const n = this.groundNormal;
    if (this.grounded) {
      // Skim on packed snow, keeping the actual slide direction through recovery.
      const normal = v.dot(n);
      const tang = this.slideTangent.copy(v).addScaledVector(n, -normal);
      const sp = tang.length();
      const nsp = Math.max(0, sp - (1.1 + 0.005 * sp * sp) * dt);
      tang.multiplyScalar(sp > 0 ? nsp / sp : 0);
      v.copy(tang).addScaledVector(n, Math.min(normal, 0));
    }
    // Carry angular momentum through unsupported travel. No extra turns
    // or speed penalties on a timer. Rapier owns obstacle separation.
    const sp = v.length();
    this.bailRate *= Math.exp(-(this.grounded ? 5 : 0.68) * dt);
    this.bailRoll += this.bailRate * dt;
    this.body!.setLinvel(v, true);
    this.contact.copy(this.position).addScaledVector(n, -this.foot);
    if (sp > 0.5) this.across.crossVectors(n, v).normalize();
    // Falling out of a slide the board is still crossed: bring it round on the way, not all at once on landing.
    const facing = Math.atan2(v.x, v.z) + (this.recovery !== 'ball' && this.bailSwitch ? Math.PI : 0);
    if (this.recovery !== 'ball' && sp > 1) this.yaw += wrapPi(facing - this.yaw) * (1 - Math.exp(-5 * dt));

    // Re-engage on snow, never mid-flight. Jump can shorten the slide.
    if (this.grounded && n.y > 0.55 && this.bailTime >= this.standTime * (this.input.jump ? 0.76 : 1)) {
      this.bailRoll = wrapPi(this.bailRoll);
      const moving = v.x * v.x + v.z * v.z > 1;
      if (moving) this.yaw = facing;
      else if (n.y < 0.9999) this.yaw = Math.atan2(n.x, n.z);
      this.pitch = 0;
      this.state = 'ride';
      this.startRideOff('brush');
      this.onBailHit?.(0.25); // shake the snow off
    }
  }

  // ============================================================ presentation

  get physicsPosition() { return this.currPos; }
  /**
   * For the close trick bonus (closeTrick.ts). Read only, and from this physics
   * step alone, never the drawn pose: which way the rider stands (`up`) and
   * faces across (`side`). The drawn body trails a turn by about 1/30 s, so this does too.
   * False when it is no ordinary flight: a pipe air, or thrown up by a wipeout.
   */
  readFlight(up: THREE.Vector3, side: THREE.Vector3): boolean {
    if (this.state !== 'air' || this.pipeAir || this.rescued) return false;
    const pitch = this.pitch - (this.switchTakeoff ? -1 : 1) * this.flipVel * BODY_LAG, yaw = this.currYaw + this.spinVel * BODY_LAG;
    up.set(Math.sin(yaw) * Math.sin(pitch), Math.cos(pitch), Math.cos(yaw) * Math.sin(pitch));
    side.set(Math.cos(yaw), 0, -Math.sin(yaw));
    const tilt = this.flightTilt.setFromUnitVectors(UP, this.airUp);
    up.applyQuaternion(tilt);
    side.applyQuaternion(tilt);
    return true;
  }
  private readonly flightTilt = new THREE.Quaternion();
  get flipRate() { return Math.abs(this.flipVel); }
  get doingAirTrick() { return this.grabbing || this.flipRate > 1 || Math.abs(this.spinVel) > 1; }
  get grabbing() { return this.grab !== null; }
  /** The collision shape, for measuring against. */
  get capsule() { return this.collider; }
  get physicsAirVelocity() { return this.lastAirVel; }

  /** Position drawn this frame (interpolated between physics steps for smooth motion). */
  get renderPosition() {
    return this.object.position;
  }

  /** Called once per rendered frame. alpha = how far we are between physics steps. */
  update(dt: number, alpha = 1) {
    if (!this.body) return;
    this.sync();
    this.object.position.lerpVectors(this.prevPos, this.currPos, alpha);
    const yaw = this.prevYaw + wrapPi(this.currYaw - this.prevYaw) * alpha;

    // Sample the shell and the rider on the same interpolated simulation clock.
    if (dt > 0 || !this.wipeoutClock) {
      this.renderClock = this.wipeoutClock ? THREE.MathUtils.lerp(this.previousClock, this.wipeoutClock, alpha) : 0;
      this.renderAngle = THREE.MathUtils.lerp(this.previousAngle, this.shellAngle, alpha);
    }
    const splat = this.splatClock ? (this.splatRender = THREE.MathUtils.lerp(this.splatPrev, this.splatClock, alpha)) : (this.splatRender = 0);
    if (this.burstT >= 0 && (this.burstT += dt) > W.lipFade) this.burstT = -1;
    if (!this.renderClock && this.state !== 'bail') this.recovery = 'ball';
    this.palmPressure = this.handLoads[0] = this.handLoads[1] = 0;
    const dive = this.renderClock;
    const down = this.recovery === 'ball' ? W.slap + this.powderStart : S.land;
    const spill = this.model.spill;
    if (dive) this.wipeoutContact.copy(this.object.position).addScaledVector(this.groundNormal, -this.surfaceDist);
    spill.sample(dive, down - dive, alpha, this.model.root, this.groundNormal, this.recovery === 'ball', this.powderStart);
    const inAir = this.state === 'air';

    const k = (rate: number) => 1 - Math.exp(-rate * dt);
    const onSnow = this.state === 'ride' || this.state === 'pipe';
    const grinding = this.state === 'grind';
    const airFrame = this.state === 'air' && !this.pipeAir;
    this.visNormal.lerp(onSnow || dive ? this.groundNormal : airFrame ? this.airUp : UP, k(dive ? 28 : onSnow ? 12 : airFrame ? 10 : 3)).normalize();
    this.compress *= Math.exp(-3.8 * dt);
    this.wobble *= Math.exp(-2.5 * dt);
    this.popTimer = Math.max(0, this.popTimer - dt);
    this.skid += (Math.min(1, this.input.brake * 1.3) * (onSnow ? 1 : 0) - this.skid) * k(7);
    // Start getting the board underneath the rider before control returns.
    const rising = this.state === 'bail' && this.grounded
      ? THREE.MathUtils.smoothstep(this.bailTime / this.standTime, 0.62, 1) : 0;
    this.tumble += ((this.state === 'bail' && !dive && !splat ? 1 - rising * 0.8 : 0) - this.tumble) * k(this.state === 'bail' ? 8 : 9);

    // ------------------------------------------------- target pose
    const P = this.pose;
    // Keep the visual release independent of scoring and angular response.
    P.second = THREE.MathUtils.smoothstep(this.secondPhase, 0, 1);
    // Spend less of a short reach hovering at the two endpoints. Preserve
    // the first response and the exact step of full contact and release.
    const reach = this.grabAmount + (this.gripPhase - this.grabAmount) * 0.54;
    const grip = inAir ? reach * this.gripClearance : 0;
    const speed01 = Math.min(1, this.speed / 25);
    const spin01 = THREE.MathUtils.clamp(this.spinVel / FEEL.spinMax, -1, 1);
    const flip01 = THREE.MathUtils.clamp(this.flipVel / FEEL.flipMax, -1, 1);
    let crouch = 0.22, edge = 0, lean = 0, twist = 0, tuck = 0, armSwing = 0, chatter = 0, bend = 0, flail = 0, brace = 0;
    let spread = 0;
    let tweakPitch = 0, tweakRoll = 0, hipPush = 0, turnLoad = 0;
    if (!dive) {
      // A ledge can end a slide with the arms out: let go of the snow quickly, not in one frame.
      const keep = P.plant + Math.abs(P.kick) + Math.abs(P.chin) > 0.01 ? 1 - k(18) : 0;
      P.plant *= keep;
      if (this.carried) P.plant = this.reaching;
      P.kick *= keep;
      P.chin *= keep;
    }
    if (this.waiting) {
      // Waiting at the top: shifting weight, looking down the run, shaking
      // out the arms, a couple of little bounces on the board every few seconds.
      const t = (this.idleT += dt);
      const cyc = t % 7;
      const bounce = cyc > 4.2 && cyc < 5.2 ? Math.max(0, Math.sin((cyc - 4.2) * Math.PI * 2)) : 0;
      crouch = 0.24 + Math.sin(t * 1.7) * 0.03 + bounce * 0.3;
      lean = Math.sin(t * 0.45) * 0.12;
      twist = Math.sin(t * 0.5 + 1) * 0.28;
      armSwing = cyc > 1.5 && cyc < 2.6 ? Math.sin((cyc - 1.5) * Math.PI * 4) * 0.35 : Math.sin(t * 0.8) * 0.06;
      bend = 0.05 + Math.max(0, Math.sin(t * 0.33)) * 0.08;
      // Nose lifts a touch on the bounce, like tapping the board on the snow.
      tweakPitch = -bounce * 0.12;
      this.idleLook = Math.sin(t * 0.38) * 0.7 + Math.sin(t * 1.1) * 0.1;
    } else if (onSnow) {
      // Legs flex deeper the harder the turn loads them (g-force), not just because the stick is over.
      const g01 = Math.min(1, Math.abs(this.carveAccel) / (FEEL.carveG * 9.81));
      // Heelside (edge > 0): sit down low over the heels, arms reaching
      // forward. Toeside: knees driven into the snow, chest over the toes.
      // Which edge is "heel" depends on stance: goofy riders turn right on their toes.
      // Riding switch (tail first) the inside of a turn is the other edge:
      // a right turn going backwards is on your toes, not your heels. Without
      // this the body leaned out of every turn after a switch landing.
      const along = this.velocity.x * Math.sin(this.yaw) + this.velocity.z * Math.cos(this.yaw);
      if (Math.abs(along) > 0.5) this.poseBack = along < 0;
      const dir = this.poseBack ? -1 : 1;
      const e = this.edge * this.stance * dir;
      // How much the turn loads you: the g-force, but even a gentle carve shows.
      const load = Math.max(g01, Math.abs(e) * 0.6);
      const heel = e > 0 ? load : 0, toe = e < 0 ? load : 0;
      turnLoad = heel - toe;
      // Edge-to-edge flow: through the switch from one edge to the other
      // the legs extend (you rise up and cross over the board), then sink
      // and bend into the new turn. The faster you swap edges, the bigger it is.
      const de = Math.abs(e - this.lastPoseEdge) / Math.max(dt, 1e-4);
      this.lastPoseEdge = e;
      this.edgeSwap += (Math.min(1, de / 4) - this.edgeSwap) * k(6);
      const cross = this.edgeSwap * (1 - Math.min(1, Math.abs(e) * 1.6));
      // Heelside: sit down low over the heels. Toeside: belly button up,
      // hips driven forward over the toes, chest tall, knees into the hill.
      // The board does most of the work now; the body just stacks over it.
      // Tall, relaxed base stance: knees just soft. The legs only fold deep
      // when bombing fast, tucking, braking hard, loading a jump or in a hard heelside carve.
      crouch = Math.max(0.06 + speed01 * speed01 * 0.25, this.input.tuck * 0.8, this.input.brake * 0.5, heel * 0.45 + toe * 0.08, this.charge * 0.62) - cross * 0.08;
      hipPush = toe * 0.55;
      // How far the board tips onto its edge follows the turn itself: the
      // angle that balances the carve's sideways force (gentle turn, gentle
      // edge; full carve, full edge), with a little extra from the stick so
      // a slow turn still shows the edge set. The whole-body tilt is part of
      // that angle, so the board's own roll is only the rest of it, and the
      // total is capped at FEEL.boardEdgeMax (it used to stack to ~75°).
      {
        const lean = Math.atan2(Math.abs(this.carveAccel), 9.81);
        const total = Math.min(FEEL.boardEdgeMax, Math.max(lean, Math.abs(e) * 0.3)) * FEEL.carveTiltShare;
        edge = (Math.sign(e) * Math.max(0, total - Math.abs(this.incline))) / 0.95;
      }
      // Weight follows measured turn load. A drifting board can turn
      // across the hill without throwing the torso sideways.
      const pressure = THREE.MathUtils.smoothstep(Math.abs(this.carveAccel), 0, 9.81);
      lean = e * (e > 0 ? 0.46 : 0.23) * (1 + 0.32 * pressure);
      crouch = Math.max(crouch, 0.13 + 0.35 * pressure);
      bend = heel * 0.12 - toe * 0.08;
      // Relaxed, not stiff: a slow weight shift and breathing when cruising.
      const t = performance.now() * 0.001;
      const calm = 1 - Math.min(1, Math.abs(e) * 2);
      lean += Math.sin(t * 0.8) * 0.06 * calm;
      crouch += Math.sin(t * 1.4 + 0.5) * 0.025 * calm;
      // Counter-rotate against the turn; wind up the shoulders while loading a spin.
      // Arms follow through: they trail the body's weight shift, like jello settling.
      armSwing = THREE.MathUtils.clamp(-this.springV.lean * 0.1 + Math.sin(t * 0.9) * 0.05 * calm, -0.4, 0.4);
      // The shoulders lead the board round, in switch too.
      twist = -e * this.stance * dir * 0.25 - this.input.steer * this.charge * 0.7 + Math.sin(t * 0.6) * 0.05 * calm;
      chatter = speed01 * 0.2 + Math.min(1, this.slip / 4) * 0.35;
      bend = Math.max(bend, this.input.tuck * 0.25);
      // Pump through the transition, extend up the wall, open the arms at the lip.
      const wall = 1 - THREE.MathUtils.smoothstep(this.groundNormal.y, 0.25, 0.9);
      const climb = THREE.MathUtils.smoothstep(this.velocity.y, -3, 5);
      crouch = Math.max(crouch, wall * (0.65 - 0.4 * climb));
      spread = wall * (0.45 + 0.45 * climb);
      if (this.state === 'pipe' && this.wobble > 0.02) {
        // A sketchy catch slides low on the wall, without changing its
        // grade, trajectory or when the rider can steer.
        const skid = this.wobble;
        crouch = Math.max(crouch, 1.04 * skid);
        bend += skid * 0.32;
        twist += skid * dir * 0.46;
        lean -= dir * skid * 0.32;
        armSwing += dir * skid * 0.64;
        spread = Math.max(spread, 0.82 * skid);
      }
      // Hill bomb: deep, folded crouch with the chest over the board while the bomb is held.
      if (this.bombing) {
        crouch = Math.max(crouch, 0.9);
        bend = Math.max(bend, 0.35);
      }
      // Butter / nose and tail press: board tips onto one end, weight over it.
      if (Math.abs(this.pressAmount) > 0.01) {
        tweakPitch = -this.pressAmount * 0.3;
        bend += this.pressAmount * 0.22;
      }
      // Buttering round: shoulders lead the board.
      twist += THREE.MathUtils.clamp(this.butterVel * 0.08, -0.5, 0.5);
    } else if (inAir) {
      // Air phases like a real rider: knees snap up after the pop to clear
      // the lip, tuck through the trick, then legs reach for the landing
      // while the head spots it.
      const open = (1 - THREE.MathUtils.smoothstep(this.airTimeLeft, 0.14, FEEL.openTime)) * (1 - grip);
      const lift = THREE.MathUtils.smoothstep(this.airTime, 0, 0.23);
      const apex = 1 - THREE.MathUtils.smoothstep(this.airTime, 0.23, 0.58);
      const rotation = Math.abs(flip01) * 0.45 + Math.abs(spin01) * 0.15;
      const brace = THREE.MathUtils.smoothstep(this.predictedImpact, 3, FEEL.heavyLanding) * open;
      crouch = 0.12 + 0.18 * lift * (1 - open) + 0.12 * brace;
      tuck = lift * (0.32 + 0.18 * apex + rotation) * (1 - open);
      bend = open * 0.18 + flip01 * 0.35 * (1 - open);
      twist = THREE.MathUtils.clamp(this.spinVel * 0.09, -0.75, 0.75) * (1 - open);
      armSwing = spin01 * (1 - open);
      spread = Math.max(open * 0.58 + 0.24 * brace, (1 - lift) * 0.6);
      // Out of the powder with both arms thrown wide, until the player takes over.
      // The chest turns down the hill, so the chase camera sees the full reach.
      if (this.burstT >= 0) {
        const wide = (1 - THREE.MathUtils.smoothstep(this.burstT, W.lipArms, W.lipFade)) * (1 - grip) * (1 - Math.abs(spin01)) * (1 - Math.abs(flip01));
        spread = Math.max(spread, wide);
        twist += ((this.switchTakeoff ? W.lipTwist : -W.lipTwist) - twist) * wide;
        tuck *= 1 - wide;
        // Arms bank with the way the rider was thrown, never level twice.
        lean += (0.2 + 0.08 * vary(this.seed, 3)) * this.flairSide * wide;
      }
      // Lose composure on an overshoot, then brace. Never pull a grip off the board.
      if (!this.pipeAir && !this.grab) {
        flail = THREE.MathUtils.smoothstep(this.predictedImpact, FEEL.hardLanding, FEEL.hardLanding + 3)
          * THREE.MathUtils.smoothstep(this.airTime, 0.45, 0.95) * (1 - open) * (1 - grip);
        tuck *= 1 - flail;
      }
      if (this.pose.grab) {
        // Grab, then poke it: the tweak builds over the first half second
        // of the hold, and the knees haul the board up to the hand.
        const tw = GRAB_TWEAK[this.pose.grab];
        const poke = 0.55 + 0.6 * THREE.MathUtils.smoothstep(this.grabTime, 0.08, 0.55);
        tweakPitch = tw.pitch * poke;
        tweakRoll = tw.roll * poke;
        tuck += (0.87 - tuck) * grip;
        crouch += (0.98 - crouch) * grip;
        bend += 0.08 * grip;
      }
    } else if (grinding) {
      crouch = 0.42 + this.charge * 0.5 + Math.abs(this.pressAmount) * 0.07;
      const sideways = this.grind?.base === 'Boardslide';
      twist = sideways ? 0.75 : 0;
      // Nose/tail press: board tips, body shifts over the pressed end.
      tweakPitch = -this.pressAmount * 0.28;
      bend = this.pressAmount * 0.25;
      // Counter the board's motion. The old balance meter is always neutral.
      const g = this.grind!;
      const turn = g.spin / FEEL.railSpinMax;
      const drift = THREE.MathUtils.clamp((g.off + g.offVel * 0.12) / Math.max(0.1, g.rail.halfWidth), -1, 1);
      lean = -drift * 0.24 * g.sign * this.stance;
      armSwing = -turn * 0.8;
      twist -= turn * 0.32;
      spread = (1 - Math.abs(turn) * 0.5) * (1 - this.charge);
      chatter = 0.35 + Math.abs(drift) * 0.25;
      if (g.rail.kind === 'rail' && this.landT >= 0) {
        const catchWeight = this.landDepth * (1 - THREE.MathUtils.smoothstep(this.landT, 0.12, 0.42));
        crouch = Math.max(crouch, 0.42 + 0.48 * catchWeight);
        bend += 0.18 * catchWeight;
        lean += 0.18 * armSwing * catchWeight;
      }
    } else if (dive) {
      const { compression, sway, load, push, snap, reach } = spill;
      const step = THREE.MathUtils.smoothstep;
      const fold = step(dive, 0.11, 0.56) * (1 - push);
      // The legs reach first, then the hips take the landing. Shoulders
      // and the trailing cuff continue across the board as the knees open.
      const landing = dive - (this.deckTouch || down);
      const settle = step(landing, 0.06, 0.42);
      const weight = this.recoveryWeight;
      const absorb = step(landing, -0.035, 0.085) * (1 - step(landing, 0.1, 0.43)) * weight;
      const gather = step(landing, -0.35, -0.08) * (1 - step(landing, -0.08, 0.06));
      const side = spill.transfer;
      const loose = 1 - settle;
      crouch = (0.46 + 0.28 * fold + 0.35 * compression + 0.19 * push) * loose + 0.22 * settle + 0.36 * absorb - 0.15 * gather;
      tuck = (0.14 + 0.22 * compression + 0.36 * fold) * (1 - step(push, 0, 0.84));
      bend = (0.18 - 0.14 * sway + 0.12 * fold) * loose;
      twist = 0.46 * sway + 0.34 * this.bailSide * load;
      lean = -0.22 * sway + 0.23 * this.bailSide * load;
      spread = 0.78 * push * loose;
      armSwing = -0.46 * this.bailSide * push * loose;
      // The nose and tail yield in opposite directions on impact.
      const deckHit = spill.contactPart === 0 ? -1 : spill.contactPart === 1 ? 1 : 0;
      tweakPitch = -0.31 * sway + 0.12 * deckHit * spill.shock * (1 - push);
      tweakRoll = 0.24 * compression * this.bailSide;
      P.chin = 0.16 * sway - 0.22 * compression;
      // Extend from the loaded hip, then take the board back under it.
      crouch -= 0.37 * snap;
      tuck += 0.29 * reach - 0.24 * snap;
      lean += 0.16 * this.bailSide * reach;
      spread += 0.44 * snap;
      armSwing += this.bailSide * (0.62 * reach - 0.47 * snap);
      P.chin += 0.3 * reach - 0.14 * snap;
      P.kick = -0.12 * sway + 0.32 * snap;
      hipPush = 0.21 * snap + 0.12 * gather;
      bend += 0.12 * load - 0.09 * snap + 0.15 * absorb;
      twist += side * (0.22 * load - 0.32 * snap + 0.18 * absorb);
      lean += side * (0.1 * load - 0.14 * snap + 0.13 * absorb);
      armSwing += side * (0.26 * snap - 0.28 * absorb);
      spread -= 0.27 * absorb;
      P.chin -= 0.13 * absorb;
      tweakPitch += this._stance * (0.08 * gather - 0.035 * absorb);
      if (this.recovery === 'ball') {
        const cheer = spill.cheer;
        const cork = spill.escape === 'flip' ? spill.released : 0;
        crouch = THREE.MathUtils.lerp(crouch, 1.12, cheer);
        tuck = THREE.MathUtils.lerp(tuck, 1, Math.max(cheer, cork));
        bend -= 0.48 * cheer;
        spread += 1.2 * cheer;
        twist += Math.sign(spill.halfTurns) * 0.58 * spill.released;
        P.kick = THREE.MathUtils.lerp(P.kick, -0.34, cheer);
      }
    } else if (splat) {
      // Spread flat, then groggy, limp on the back, knees over the chest and whipped out.
      const daze = THREE.MathUtils.smoothstep(splat, X.stick * 0.8, X.stick) * (1 - THREE.MathUtils.smoothstep(splat, X.topple, X.flat));
      const lying = THREE.MathUtils.smoothstep(splat, X.topple, X.flat);
      const land = splatLand(splat);
      crouch = 0.1 * daze + 0.62 * land;
      spread = 0.35 * daze + 0.9 * lying * (1 - 0.6 * splatTuck(splat));
      tuck = splatTuck(splat);
      bend = 0.16 * daze - 0.15 * lying * (1 - land) + 0.45 * tuck + 0.2 * land;
      // Harder hits sway more, starting toward the free side. Lying down one arm lands further out.
      const sway = this.flairSide * (0.8 + 0.4 * THREE.MathUtils.smoothstep(this.bailImpact, 6, 18));
      twist = Math.sin(splat * 21) * 0.24 * sway * daze + 0.1 * vary(this.seed, 6) * lying * (1 - land);
      lean = Math.sin(splat * 21 + 1) * 0.3 * sway * daze;
      armSwing = 0.22 * vary(this.seed, 7) * lying * (1 - land);
    } else if (this.state === 'bail') {
      // Off snow: fold into the actual rotation. The board and arms
      // trail the impact instead of playing unrelated looping gestures.
      const t = this.bailRoll + this.bailSeed * 0.32;
      const hit = THREE.MathUtils.smoothstep(this.bailImpact, 2, 11);
      const catchEdge = this.bailSide * Math.sin(t);
      const fold = (1 - Math.cos(t)) * 0.5;
      const rolling = this.speed > 3.5 && this.bailTime < this.standTime * 0.6;
      flail = rolling ? 0.18 * hit : 0;
      crouch = rolling ? 0.36 + 0.4 * fold : 0.75;
      tuck = rolling ? 0.16 + 0.38 * fold : 0.2 * (1 - rising);
      bend = rolling ? 0.15 + 0.24 * fold : 0.4;
      twist = rolling ? 0.42 * catchEdge : 0.3 * this.bailSide;
      lean = -0.18 * catchEdge;
      spread = (0.38 + 0.48 * hit) * (1 - 0.63 * fold) * (1 - rising);
      armSwing = -0.43 * catchEdge * (1 - rising);
      if (this.onMetal) {
        if (this.metalBox) {
          // Box top: the back hand braces on the box while the hips slide, then you spill off its edge.
          brace = 0.85 * (1 - THREE.MathUtils.smoothstep(this.bailTime, 0.5, 0.9));
        } else {
          // Rail top: reach for balance and let the board slide off to one side.
          spread = Math.max(spread, 0.92 * (1 - THREE.MathUtils.smoothstep(this.bailTime, 0.4, 1.0)));
          twist = this.bailSide * 0.45;
        }
      }
      // The board gets kicked around on the end of your legs; laid down for a slide it stays flat to the snow.
      const kicked = rolling && !this.onMetal && this.recovery === 'ball';
      tweakPitch = kicked ? Math.sin(t) * (0.12 + 0.19 * hit) : 0;
      tweakRoll = kicked ? -catchEdge * 0.24 : 0;
    } else {
      crouch = 0.7;
    }
    if (inAir && this.popTimer > 0) {
      crouch = THREE.MathUtils.lerp(crouch, -0.25, THREE.MathUtils.smoothstep(this.popTimer, 0, 0.12));
    }
    this.recoil *= Math.exp(-6 * dt);
    lean -= this.recoil * 0.55;
    spread = Math.max(spread, Math.abs(this.recoil));
    // Landing cushion: knees soak up the touchdown (quick dip, smooth rise back up),
    // deeper for harder landings.
    // The knees show the leg suspension: folded by a roller's face or a
    // touchdown (as deep as the hit drove them), reaching down over a crest,
    // and easing back to the stance as the legs recover. No canned dip.
    const fold = onSnow || grinding ? Math.max(0, -this.legX) / FEEL.legCompress : 0;
    const reachLeg = onSnow ? Math.max(0, this.legX) / FEEL.legExtend : 0;
    let cushion = fold * 0.9;
    if (this.landT >= 0) {
      this.landT += dt;
      const end = FEEL.recoverTime * (0.65 + 0.35 * this.landDepth);
      if (this.landT >= end || !(onSnow || grinding)) this.landT = -1;
      else {
        const dip = THREE.MathUtils.smoothstep(this.landT, 0, FEEL.absorbTime)
          * (1 - THREE.MathUtils.smoothstep(this.landT, FEEL.absorbTime, end));
        cushion = Math.max(cushion, dip * Math.sqrt(this.landDepth));
        bend += cushion * 0.25;
        spread = Math.max(spread, cushion * 0.8);
      }
    }
    if (onSnow) crouch = Math.max(0, crouch - reachLeg * 0.1);
    crouch = Math.max(crouch, cushion, this.compress * (this.landT >= 0 ? 0.3 : 0.9));
    // Landing style (visual only). Perfect: low crouch, hips back, relaxed lean, hand near the snow.
    // Big air: deep knees and a wide stance over the usual landing compression. Windmill and the cross are rare extras.
    // It fades within about a second; the cross runs to 3 s and only after a saved big-air landing.
    let landTouch = 0, cross = 0;
    if (this.state !== 'ride' || this.onMetal) this.clearLandStyle();
    else if (this.landStyleT >= 0) {
      this.landStyleT += dt;
      const s = this.landStyleT;
      const fade = 1 - THREE.MathUtils.smoothstep(s, 0.5, 1.1);
      if (this.landPerfect) {
        crouch = Math.max(crouch, 0.42 * fade);
        lean += (0.12 + 0.03 * vary(this.seed, 8)) * fade;
        twist += 0.24 * this.landFollow * fade;
        landTouch = 0.28 * fade;
      }
      if (this.landBig) {
        const k = THREE.MathUtils.clamp(this.landImpact / 10, 0.3, 1) * fade;
        crouch = Math.max(crouch, 0.7 * k);
        // Out of a flip the chest comes up first; out of a spin the shoulders run on.
        bend += (0.12 - 0.14 * this.landFlip) * k;
        twist += this.landPerfect ? 0 : 0.2 * this.landFollow * k;
        spread = Math.max(spread, 0.35 * fade);
      }
      if (this.landSketchy) {
        const brace = 1 - THREE.MathUtils.smoothstep(s, 0.32, 0.88);
        crouch = Math.max(crouch, 0.82 * brace);
        spread = Math.max(spread, 0.95 * brace);
        lean += (this.flairSide > 0 ? 0.28 : -0.2) * brace;
        armSwing += 0.18 * vary(this.seed, 9) * brace;
        bend += 0.15 * brace;
      }
      if (this.landWindmill) flail = Math.max(flail, 0.85 * (1 - THREE.MathUtils.smoothstep(s, 0.2, 1.4)));
      if (this.landCross && this.grounded) cross = THREE.MathUtils.smoothstep(s, 1.0, 1.5) * (1 - THREE.MathUtils.smoothstep(s, 2.2, 2.8));
      if (s > 3.0) this.clearLandStyle();
    }
    // Back on the board after a wipeout: a loose second that belongs to how it went.
    // Any real input takes over at once.
    let headShake = 0;
    {
      const step = THREE.MathUtils.smoothstep;
      let w = 0;
      if (this.rideOffT >= 0) {
        const t = this.rideOffT += dt;
        if (t > RIDE_OFF.out || this.state !== 'ride' || !this.snowContact) this.rideOffT = -1;
        else w = step(t, 0, RIDE_OFF.in) * (1 - step(t, RIDE_OFF.hold, RIDE_OFF.out))
          * (1 - Math.min(1, Math.max(this.charge * 3, this.input.tuck, this.input.brake, Math.abs(this.input.steer))));
      }
      this.rideOffW += (w - this.rideOffW) * k(w < this.rideOffW ? 14 : 9);
      if (this.rideOffW < 0.002) this.rideOffW = 0;
      else {
        const v = this.rideOffW, t = Math.max(0, this.rideOffT), side = this.flairSide;
        if (this.rideOff === 'steeze') {
          // Low and easy, front arm floating.
          crouch = Math.max(crouch, 0.42 * v);
          spread = Math.max(spread, 0.42 * v);
          lean += 0.1 * side * v;
          twist += 0.2 * side * v;
          armSwing += 0.26 * side * v;
        } else if (this.rideOff === 'shake') {
          // Shoulders and head throw the snow off.
          crouch = Math.max(crouch, 0.3 * v);
          spread = Math.max(spread, 0.24 * v);
          twist += 0.3 * side * Math.sin(t * 13) * v;
          headShake = 0.7 * side * Math.sin(t * 13 + 0.7) * v;
        } else if (this.rideOff === 'groggy') {
          bend += 0.14 * v;
          lean += 0.18 * side * Math.sin(t * 8) * v;
          headShake = 0.5 * side * Math.sin(t * 8 + 0.9) * v;
        } else {
          bend += 0.12 * v;
          twist += 0.2 * side * v;
          spread = Math.max(spread, 0.25 * v);
        }
      }
    }
    // Knuckle landing: drop low and drag the back hand.
    this.handDrag = onSnow ? Math.max(0, this.handDrag - dt) : 0;
    this.touchAmt += ((this.handDrag > 0.12 ? 1 : 0) - this.touchAmt) * k(this.handDrag > 0.12 ? 14 : 6);
    if (this.touchAmt > 0.01) {
      crouch = Math.max(crouch, 1.18 * this.touchAmt);
      bend += 0.15 * this.touchAmt;
    }

    // Snapped a small tree: folds over the hit, then shakes the head clear while riding on.
    let shake = headShake;
    if (this.shakeT >= 0) {
      const t = this.shakeT += dt, step = THREE.MathUtils.smoothstep;
      if (t > SNAP.shake || this.state === 'bail') this.shakeT = -1;
      else {
        const jolt = 1 - step(t, 0.06, 0.42);
        crouch += 0.3 * jolt;
        bend += 0.4 * jolt;
        spread = Math.max(spread, 0.7 * jolt);
        // Big on the rig: Hunter's neck passes on only part of it.
        shake = 1.35 * Math.sin((t - 0.2) * 20) * step(t, 0.2, 0.3) * (1 - step(t, SNAP.shake - 0.3, SNAP.shake));
      }
    }

    const sm = (cur: number, tgt: number, rate: number) => cur + (tgt - cur) * k(rate);
    // Legs react quickly (fast edge-to-edge cuts), the upper body follows a
    // beat later, so the motion flows down through the body instead of
    // everything moving as one stiff block.
    P.bomb = sm(P.bomb, this.bombing && this.state === 'ride' ? (this.poseBack ? -1 : 1) : 0, FEEL.bombPoseRate);
    if (Math.abs(P.bomb) < 1e-4) P.bomb = 0;
    // Soak up pressure promptly. Stand up more slowly on release, except
    // when actually pushing off, bracing for contact or in a crash pose.
    const riding = !this.waiting && (onSnow || inAir || grinding);
    const room = inAir ? Math.min(this.gripClearance, THREE.MathUtils.smoothstep(this.airTimeLeft, 0.12, 0.42)) : 0;
    const easeOff = riding && this.popTimer <= 0 && (!inAir || room > 0.5);
    const legs = easeOff && crouch < P.crouch ? (this.landT >= 0 ? 4.4 : 5.1) : this.landT >= 0 ? 18 : onSnow ? 10 : 8;
    P.crouch = sm(P.crouch, crouch, dive ? (crouch > P.crouch ? 16 : 9) : splat ? W.exitSpring : this.popTimer > 0 ? 26 : legs);
    P.edge = sm(P.edge, edge, onSnow ? 7 : 12); // rolls onto the edge smoothly, not in a flick
    P.hipPush = sm(P.hipPush, hipPush, easeOff && hipPush < P.hipPush ? 5.5 : 9);
    // Carry shoulder velocity over the lip, onto a rail and back to snow.
    // A fresh push or reversal leads. Only an unwind takes the longer path.
    const spring = (key: 'lean' | 'twist' | 'bend', tgt: number, hz: number, zeta: number, rate: number) => {
      if (!riding) { P[key] = sm(P[key], tgt, rate); this.springV[key] = 0; return; }
      const unwind = easeOff && tgt * P[key] >= 0 && Math.abs(tgt) < Math.abs(P[key]);
      const pace = inAir ? (unwind ? 1.1 : 1.8) : grinding ? (unwind ? 0.91 : 1.35) : unwind ? 0.78 : 1;
      const w = 2 * Math.PI * hz * pace, n = Math.max(1, Math.ceil(dt * 120 - 1e-6)), h = dt / n;
      if (unwind || inAir || grinding) zeta = 0.86;
      for (let i = 0; i < n; i++) {
        this.springV[key] += (w * w * (tgt - P[key]) - 2 * zeta * w * this.springV[key]) * h;
        P[key] += this.springV[key] * h;
      }
    };
    spring('lean', lean, 1.75, 0.68, 9);
    spring('twist', twist, 1.5, 0.62, 7);
    P.tuck = sm(P.tuck, tuck, splat ? 26 : dive ? 16 : 9);
    // Grip phase already eases. Remove the extra leg lag as contact closes,
    // otherwise the wrist gets there a beat before the board on a re-grab.
    if (inAir && grip && this.popTimer <= 0) {
      P.tuck += (tuck - P.tuck) * grip;
      P.crouch += (crouch - P.crouch) * grip;
    }
    P.spread = sm(P.spread, spread, this.burstT >= 0 || splat ? 20 : easeOff && spread < P.spread ? 5.8 : 9);
    const unwind = easeOff && armSwing * P.armSwing >= 0 && Math.abs(armSwing) < Math.abs(P.armSwing);
    P.armSwing = sm(P.armSwing, armSwing, unwind ? 5.5 : riding ? 10 : 8);
    P.chatter = sm(P.chatter, chatter, 6);
    spring('bend', bend, 2, 0.7, 8);
    P.flail = sm(P.flail, flail, 10);
    P.load = sm(P.load, onSnow || grinding ? this.charge : 0, this.charge > P.load ? 8 : 10);
    P.tweakPitch = sm(P.tweakPitch, grinding || onSnow || this.state === 'bail' || this.waiting ? tweakPitch : tweakPitch * grip, 10);
    P.tweakRoll = sm(P.tweakRoll, this.state === 'bail' ? tweakRoll : tweakRoll * grip, 10);
    // The tuck spring would otherwise leave the deck hanging above the
    // snow after both mitts have opened. Follow the catch through the feet.
    if (inAir && this.gripClearance < 1) {
      P.tuck = Math.min(P.tuck, 0.87 * this.gripClearance);
      P.tweakRoll = tweakRoll * grip;
    }
    P.grabAmount = grip;
    // Spot the landing: the head turns toward the direction of travel.
    // Eyes on where you're going: the head turns toward the line of travel,
    // over the lead shoulder riding forward, over the other one riding
    // switch, and spots the landing in the air. Never back at the camera.
    const vx = this.velocity.x * this.stance, vz = this.velocity.z * this.stance;
    if (vx * vx + vz * vz > 4 && !grinding) {
      const sy = Math.sin(yaw), cy = Math.cos(yaw);
      this.gaze = THREE.MathUtils.clamp(0.67 * Math.atan2(-vx * sy - vz * cy, vx * cy - vz * sy), -1.15, 1.15);
    } else if (grinding) this.gaze = -1.05;
    const gazeLook = this.gaze + 1.05; // the head's own default already faces the nose
    const lookTarget = this.waiting
      ? this.idleLook
      : dive && dive < down - 0.34 ? 1.05 // eyes along the chest, not over the shoulder
      : splat && splat < X.kip ? 1.05 + (splat > X.stick ? Math.sin(splat * 17) * 0.5 : 0)
      : gazeLook - P.twist * (inAir && this.airTimeLeft < 0.42 ? 0.9 : 0.3) * 0.5 + (this.grab ? 0.35 * grip : 0);
    this.landTouchVis = sm(this.landTouchVis, landTouch, 20);
    P.skim = this.touchAmt;
    P.touch = Math.max(this.touchAmt, brace, this.landTouchVis);
    // A clean landing trails the hand behind the travel: tail side riding forward, nose side in switch. Everything else uses the back hand.
    if (this.touchAmt > 0.01 || brace) P.touchArm = 0;
    else if (landTouch && this.landStyleT <= dt) P.touchArm = this.model.motion.drive.lead < 0 ? 1 : 0;
    P.cross = cross;
    P.look = sm(P.look, lookTarget, splat ? 22 : this.state === 'bail' ? 3 : 7);
    P.focus = sm(P.focus, this.waiting ? 0 : 1, 3);
    // Weight the contacting end, then drop the leading foot faster than the hips rise.
    const save = onSnow && this.grounded && !this.onMetal ? this.save : null;
    const back = save === 'back', nose = save === 'nose';
    const t = this.saveTime;
    const seat = save && !nose ? THREE.MathUtils.smoothstep(t, 0, back ? 0.24 : 0.16)
      * (1 - THREE.MathUtils.smoothstep(t, back ? 0.55 : 0.29, back ? 1.02 : 0.68)) : 0;
    const slapAt = back ? 0.83 : 0.45;
    const pressure = nose ? 0.34 * (1 - THREE.MathUtils.smoothstep(t, 0.42, 0.76))
      : save ? -0.39 * (1 - THREE.MathUtils.smoothstep(t, slapAt, slapAt + 0.11)) : 0;
    const popTip = inAir ? this.nollieTip * THREE.MathUtils.smoothstep(this.popTimer, 0, 0.13) : 0;
    // Transfer the signed approach angle to the board's end pivot while
    // the hips absorb the hit. A nose or tail save takes over that pivot.
    const settle = onSnow && this.landT >= 0 && !save
      ? this.landTip * (1 - THREE.MathUtils.smoothstep(this.landT, 0, 0.16)) : 0;
    // The goofy model faces the other way in board space. Keep pressure
    // over the same physical end as the incoming rotation in either stance.
    P.tip = sm(P.tip, (pressure * this.saveLead + popTip + settle) * this.stance, 26);
    P.seat = dive ? spill.seat : sm(P.seat, seat, 19);
    P.recline = dive ? spill.recline : sm(P.recline, back ? seat : 0, 15);
    if (splat) this.poseSplat(splat, alpha);
    P.look += shake;
    const touch = dive && this.deckTouch ? this.deckTouch : down;
    this.driveBody(dt, yaw, turnLoad, touch, dive, splat);
    this.hypeUp(dt);
    // Rotate over the loaded palm without feeding that offset back into the spring.
    const freeTwist = P.twist;
    P.twist += 0.25 * this.bailSide * spill.load;
    this.model.apply(P, dt, room, this.grab !== null && P.grab !== this.grab);
    P.twist = freeTwist;
    P.look -= shake;
    this.skin?.update();

    // ------------------------------------------------- whole-body orientation
    const inclineTarget = this.state === 'ride' && this.grounded ? THREE.MathUtils.clamp(Math.atan2(this.carveAccel, 9.81) * FEEL.bodyTilt * (this.poseBack ? -1 : 1), -FEEL.bodyTiltMax, FEEL.bodyTiltMax) : 0;
    this.incline += (inclineTarget - this.incline) * k(5);
    const wob = Math.sin(performance.now() * 0.025) * this.wobble * 0.18;
    const pitchQ = this.posePitch.setFromAxisAngle(this.poseX, this.pitch);
    const fallQ = this.poseFall.setFromAxisAngle(this.poseZ, this.bailSide * this.tumble * 1.35);
    const rollQ = this.poseRoll.setFromAxisAngle(this.bailAxis, this.state === 'bail' ? this.bailRoll : this.bailRoll * this.tumble);
    let target: THREE.Quaternion;
    if (dive) target = spill.frame;
    else if (splat) target = this.visQ;
    else if (this.state === 'pipe') {
      // On the pipe walls: stand perpendicular to the wall, board along the line of travel.
      const up = this.pipeUp;
      const fwd = this.poseA.copy(this.pipeVisFwd);
      fwd.addScaledVector(up, -fwd.dot(up)).normalize();
      const right = this.poseB.crossVectors(up, fwd).normalize();
      target = this.poseRoll.setFromRotationMatrix(this.poseBasis.makeBasis(right, up, fwd));
      target.multiply(this.poseYaw.setFromAxisAngle(UP, wob));
    } else {
      const up = this.poseUp.setFromUnitVectors(UP, this.visNormal);
      // Front foot leads, back foot follows: through a turn the nose points
      // a little further into the arc (where the board will be a beat later)
      // and the board pivots about the front binding, so the tail sweeps
      // round behind it like a fish tail instead of the whole board
      // swinging about its middle.
      const leadTarget = this.state === 'ride' && this.grounded && this.speed > 2 ? THREE.MathUtils.clamp((-this.carveAccel / Math.max(this.speed, 2)) * 0.14, -0.16, 0.16) : 0;
      this.turnLead += (leadTarget - this.turnLead) * k(6);
      const yawQ = this.poseYaw.setFromAxisAngle(UP, yaw + this.skid * 1.1 + wob + this.turnLead);
      // Carving: the rider and board tilt into the turn like a bike, by the
      // angle that balances the turn's sideways force (about 56° at 1.5 g),
      // pivoting on the board's edge rather than the hips.
      const inclineQ = this.poseIncline.setFromAxisAngle(this.poseZ, this.incline);
      target = rollQ.multiply(up).multiply(yawQ).multiply(inclineQ).multiply(pitchQ).multiply(fallQ);
      const foot = this.poseA.set(0, -this.foot, 0);
      this.inclineOffset.copy(foot).sub(this.poseB.copy(foot).applyQuaternion(inclineQ)).applyQuaternion(this.posePitch.copy(up).multiply(yawQ));
      // Keep the front binding on the line: shift by how far the lead
      // rotation moved it (front = the end facing the way you're riding).
      const front = this.poseA.set(0, 0, 0.27 * (this.poseBack ? -1 : 1));
      const moved = this.poseB.copy(front).applyAxisAngle(UP, this.turnLead).sub(front);
      this.inclineOffset.addScaledVector(moved.applyQuaternion(up.multiply(this.poseYaw.setFromAxisAngle(UP, yaw))), -1);
    }
    // Ease between orientations (e.g. wall to air) instead of snapping.
    // Bring the drawn angle closer to the scored angle over the last part of a turn.
    const turning = this.spinVel !== 0 || this.flipVel !== 0;
    const closing = inAir && !this.pipeAir && turning && this.airTimeLeft < 0.3
      ? 1 - THREE.MathUtils.smoothstep(this.airTimeLeft, 0.12, 0.3) : 0;
    const blend = inAir && !turning ? k(10) : k(30 + 30 * closing);
    if (this.wipeoutInterrupted && this.state === 'bail') this.visQ.rotateTowards(target, dt * 12);
    else this.visQ.slerp(target, dive ? 1 : blend);
    this.visual.quaternion.copy(this.visQ);
    // A small shifty opens the toe edge toward the trailing shoulder.
    // Keep it out of the turn integrator and unwind before the catch.
    if (inAir && P.second && grip) {
      const lead = this.switchTakeoff ? -this._stance : this._stance;
      const shifty = 0.62 * lead * P.second * grip * (1 - 0.6 * Math.abs(spin01));
      this.visual.quaternion.multiply(this.poseYaw.setFromAxisAngle(UP, shifty));
    }
    if (inAir && this.pipeAir && this.pipeLean > 0) {
      const bank = this.poseUp.setFromUnitVectors(UP, this.pipeBank);
      this.visual.quaternion.premultiply(this.poseYaw.identity().slerp(bank, this.pipeLean));
    } else if (this.state === 'pipe' && this.pipeTurn < PIPE_TURN) {
      // Carry the incoming board around the curve. Ease the turn separately
      // so the base follows the wall even during a long change of heading.
      const q = this.visual.quaternion.copy(this.pipeCatch);
      if (!this.pipeVisInit) {
        this.pipeTurn = Math.min(PIPE_TURN, this.pipeTurn + dt);
        const up = this.poseA.copy(UP).applyQuaternion(q);
        const bank = this.poseUp.setFromUnitVectors(up, this.pipeUp);
        q.premultiply(this.poseYaw.identity().rotateTowards(bank, 12 * this.pipeTurn));
        q.slerp(this.visQ, THREE.MathUtils.smoothstep(this.pipeTurn, 0, PIPE_TURN));
      }
    }
    this.visual.position.copy(this.state === 'pipe' || dive || splat ? this.poseA.set(0, 0, 0) : this.inclineOffset);
    // On tilted snow the upright capsule's centre sits closer to the surface
    // than on the flat; move the board down onto the snow by the difference
    // so it neither floats nor sinks in.
    const lift = (this.state === 'ride' || dive) && this.grounded ? this.surfaceDist - this.foot : 0;
    // Let the board reach the support before the legs bottom out.
    const seating = this.snowContact && this.state === 'ride' && this.landT >= 0 && this.landT < 0.1;
    if (!splat) this.visLift += (lift - this.visLift) * k(seating ? 34 : 15);
    this.visual.position.addScaledVector(this.visNormal, -this.visLift);
    // While transferring a flip from the body's axis to the boot pivot the
    // lower end can briefly pass through the snow. Only lift by the measured
    // overlap at the running surface, leaving the collision and camera alone.
    const approaching = inAir && !this.pipeAir && this.flipVel !== 0 && this.airTimeLeft <= 0.12
      && this.surfaceDist > this.foot && this.surfaceDist < this.foot + 0.6
      && Math.abs(wrapPi(this.pitch)) < FEEL.bailPitch && this.velocity.dot(this.contactNormal) < 0;
    const finishingFlip = seating && Math.abs(this.lastTouchdown?.flip ?? 0) > 0.2;
    if (approaching || finishingFlip || (seating && this.save)) this.supportBoardEnd();
    if (dive) {
      const bed = this.model.spillHeight(dt);
      const n = this.groundNormal;
      this.visual.position.copy(n).multiplyScalar(bed - this.surfaceDist);
      if (this.snowballActive && this.wipeoutTime < W.crest) {
        // Roll about the middle of the folded rider, keeping the attached
        // board inside the growing mass. Settle before loading a wrist.
        const cover = THREE.MathUtils.smoothstep(this.wipeoutTime, 0.37, W.full)
          * (1 - THREE.MathUtils.smoothstep(this.wipeoutTime, W.burst, W.crest));
        const u = THREE.MathUtils.clamp((this.wipeoutTime - W.gather) / (W.full - W.gather), 0, 1);
        const centre = W.radius * this.ballSize * u * (1.11 - 0.11 * u) * 0.96;
        const shift = this.poseA.copy(UP).applyQuaternion(this.visual.quaternion).multiplyScalar(this.foot - 0.53);
        shift.addScaledVector(n, Math.max(-shift.dot(n), Math.min(centre - bed, 1.46 - bed - shift.dot(n))));
        this.visual.position.addScaledVector(shift, cover);
      }
      if (this.snowballActive && !spill.plants && this.wipeoutTime > W.burst) {
        // The collapsing shell supports the folded rig. Let it drop to the
        // deck along the normal. Never move or launch the travelling body.
        const elapsed = this.wipeoutTime - W.burst;
        const release = THREE.MathUtils.smoothstep(this.wipeoutTime, W.burst, W.crest);
        const fall = W.radius * this.ballSize - 4.905 * n.y * elapsed * elapsed;
        const centre = this.poseA.copy(UP).applyQuaternion(this.visual.quaternion).multiplyScalar(0.53 - this.foot);
        const height = this.surfaceDist + this.visual.position.dot(n) + centre.dot(n);
        this.visual.position.addScaledVector(n, Math.max(0, fall - height) * release);
      }
    } else {
      // Keep the shoulders above a newly detected contact until the
      // full support solve takes over on the next fixed step.
      if (!this.grounded || this.wipeoutInterrupted) this.visual.position.y -= this.tumble * 0.45;
      if (this.state === 'bail' && this.metalHit >= 0) {
        const kick = Math.min(2.8, this.bailImpact * (this.metalBox ? 0.25 : 0.32));
        const elapsed = this.bailTime - this.metalHit;
        this.visual.position.addScaledVector(this.groundNormal, Math.max(0, elapsed * (kick - 4.905 * elapsed)));
      }
      if (this.wipeoutInterrupted && this.state === 'bail' && !this.splatting) {
        this.ledgeOffset.lerp(this.visual.position, k(15));
        this.visual.position.copy(this.ledgeOffset);
      }
    }
    if (splat) {
      const flat = splatSquash(splat);
      this.visual.scale.set(1 - (1 - X.thin) * flat, 1 + X.wide * flat * 0.5, 1 + X.wide * flat);
      this.visual.position.addScaledVector(this.solidNormal, -splatPress(splat) * (this.radius - X.chest * this.visual.scale.x));
    } else if (this.visual.scale.x !== 1) this.visual.scale.setScalar(1);
    if (this.state === 'bail' && this.wallDeflection && this.bailTime < 0.72) this.supportWall();
    if (dive && dt > 0) {
      this.samplePalms();
      // The deck can reach the downhill surface before the turn finishes.
      // Use the same solved contact for the landing springs, snow and camera.
      if (!this.deckTouch && this.snowContact && dive > down - 0.32 && spill.localUp.y > 0.86
          && spill.deckGap(this.surfaceDist + this.visual.position.dot(this.groundNormal)) < 0.025) {
        this.deckTouch = dive;
        this.onBreach?.(true);
      }
    }
    if (dt > 0) {
      // Sample after the full visual orientation and support have settled.
      this.checkNearMiss(dt);
      this.checkHelmet();
      this.checkKnuckle(dt);
    }
    this.snowDust *= Math.exp(-(this.state === 'bail' ? 0.18 : 0.93) * dt);
  }

  /** Keep the helmet, deck and wrists on the free side while the capsule
   * separates. The plane is fixed at the actual solver contact. */
  private supportWall() {
    const n = this.solidNormal, at = this.solidPoint, p = this.poseA;
    if (p.subVectors(this.object.position, at).dot(n) > 1.45) return;
    this.model.root.updateWorldMatrix(true, true);
    let gap = this.model.headWorld(p).sub(at).dot(n) - 0.18;
    for (let i = 0; i < 2; i++) {
      gap = Math.min(gap, this.model.handWorld(i, p).sub(at).dot(n) - 0.1);
      const end = i ? 0.81 : -0.81;
      for (let j = 0; j < 2; j++) {
        p.set(j ? 0.14 : -0.14, 0.045, end).applyMatrix4(this.model.board.matrixWorld);
        gap = Math.min(gap, p.sub(at).dot(n) - 0.045);
      }
    }
    if (gap < 0) this.visual.position.addScaledVector(n, -gap);
  }

  private supportBoardEnd() {
    const n = this.contactNormal, { root, board } = this.model;
    const q = this.poseRoll.copy(this.visual.quaternion).multiply(root.quaternion);
    const centre = this.poseA.copy(board.position).applyQuaternion(q).add(this.visual.position)
      .add(this.poseB.copy(root.position).applyQuaternion(this.visual.quaternion));
    const along = this.poseB.set(0, 0, 1).applyQuaternion(board.quaternion).applyQuaternion(q);
    const depth = 0.68 * Math.abs(along.dot(n)) - centre.dot(n) - this.surfaceDist
      - this.poseB.subVectors(this.object.position, this.prevPos).dot(n);
    if (depth > 0) this.visual.position.addScaledVector(n, Math.min(depth, 0.16));
  }

  /**
   * Claps, helmet taps and hands at the sky (hype.ts). One move as the run rolls toward the start
   * line, now and then in the shop, never once a control is touched. Drawing only: it reads the ride and the input.
   */
  private hypeUp(dt: number) {
    const H = this.model.hype, inp = this.input;
    if (this.waiting) {
      this.hypeDue = true;
      if (H.playing || (this.hypeWait -= dt) > 0) return H.update(dt);
      this.hypeWait = HYPE.idleGap;
    } else {
      // The stick eases back to 0, so a trace of it is not a touch.
      const touched = inp.jump || inp.grab || inp.drift || inp.driftPop
        || Math.max(Math.abs(inp.steer), inp.tuck, inp.brake, Math.abs(inp.airX ?? 0), Math.abs(inp.airY ?? 0)) > 0.02;
      if (touched) this.hypeDue = false;
      const free = this.preRun && !touched && this.state === 'ride';
      if (!free) H.release();
      if (!free || !this.hypeDue || dt <= 0) return H.update(dt);
      this.hypeDue = false;
    }
    H.face = this.stance < 0 ? -1 : 1;
    H.play();
  }

  /** Tell the body layer (bodyMotion.ts) what the ride is doing. Drawing only: nothing comes back. */
  private driveBody(dt: number, yaw: number, turn: number, onBoard: number, dive: number, splat: number) {
    const motion = this.model.motion, D = motion.drive, step = THREE.MathUtils.smoothstep;
    // A crash keeps its own poses. The body gets its weight back as the board lands under it.
    const back = dive ? step(dive, onBoard - 0.14, onBoard + 0.16) : splat ? splatLand(splat) : this.state === 'bail' ? 0 : 1;
    D.live = back * (1 - this.pose.seat);
    // The end that leads travel, in the rider's own frame. A spin keeps the end it left the snow with.
    const flat = Math.hypot(this.velocity.x, this.velocity.z);
    if (flat > 0.8 && !(this.state === 'air' && this.airTimeLeft > 0.4)) {
      D.lead = THREE.MathUtils.clamp(1.6 * this._stance * (this.velocity.x * Math.sin(yaw) + this.velocity.z * Math.cos(yaw)) / flat, -1, 1);
    }
    D.snow = this.state === 'ride' || this.state === 'pipe' ? 1 : 0;
    D.air = this.state === 'air' ? 1 : 0;
    D.grind = this.state === 'grind' ? 1 : 0;
    D.turn = turn;
    D.speed = Math.min(1, this.speed / 25);
    D.tilt = this.incline * this._stance;
    D.trick = Math.min(1, this.grind ? Math.abs(this.grind.spin) / FEEL.railSpinMax : Math.max(Math.abs(this.spinVel) / FEEL.spinMax, Math.abs(this.flipVel) / FEEL.flipMax));
    D.spin = D.air * THREE.MathUtils.clamp(this.spinVel / FEEL.spinMax, -1, 1);
    D.flip = D.air * THREE.MathUtils.clamp(this.flipVel / FEEL.flipMax, -1, 1);
    D.metal = D.air && this.velocity.y < 0 && this.airTimeLeft < 0.95
      ? 1 - step(this.railTime(0.32), 0.05, 0.32) : 0;
    D.brake = D.snow * this.input.brake;
    D.fall = D.air * THREE.MathUtils.clamp(-this.velocity.y / 9, -1, 1);
    D.approach = D.air * (1 - step(this.airTimeLeft, 0.13, 0.45)) * step(this.predictedImpact, 1, FEEL.heavyLanding);
    D.inverted = D.air ? step(-Math.cos(this.pitch), -0.2, 0.9) : 0;
    if (!dt) return;
    if (this.popTimer > this.popSeen) motion.pop(0.45 + 0.55 * Math.min(1, this.pose.load * 1.3));
    this.popSeen = this.popTimer;
    const down = dive >= onBoard || (splat > 0 && back > 0.5);
    if (down && !this.boardDown) motion.land(dive ? this.recoveryWeight : 0.75, 0);
    this.boardDown = down;
    if (this.landT >= 0 && this.landT <= dt) motion.land(Math.sqrt(this.landDepth), this.landStyleT >= 0 ? this.landFollow : 0);
    // Pre-run hype is laid over this pose. Its presence must never change
    // the motion underneath, even when a control dismisses it at the start.
    const cruising = this.state === 'ride' && this.snowContact && !this.waiting
      && !this.save && !this.input.drift && this.rideOffT < 0 && this.rideOffW < 0.02;
    motion.line.update(dt, D, this.pose, cruising, this.input.steer,
      this.landStyleT < 0 ? 9 : this.landStyleT, this.sampleSoftness);
  }

  /**
   * The body against the obstacle, falling flat and kipping up. The chest
   * faces the surface and the head leads away from it on the way down.
   */
  private poseSplat(t: number, alpha: number) {
    const step = THREE.MathUtils.smoothstep, out = this.splatOut;
    // Upright along the surface first, then square to the snow the back lands on.
    const lying = step(t, X.stick, X.flat);
    const snow = this.grounded ? this.groundNormal : UP;
    const n = this.poseA.copy(snow).addScaledVector(this.solidNormal, -snow.dot(this.solidNormal)).normalize().lerp(snow, lying).normalize();
    const away = this.poseB.copy(out).addScaledVector(n, -out.dot(n)).normalize();
    // Chest (+x for a regular rider) into the surface.
    this.slideNose.copy(away).multiplyScalar(-this._stance);
    this.slideDir.crossVectors(this.slideNose, n);
    const target = this.poseUp.setFromRotationMatrix(this.poseBasis.makeBasis(this.slideNose, n, this.slideDir));
    const twist = splatTwist(t);
    if (twist > 0) {
      const facing = Math.atan2(this.slideDir.x, this.slideDir.z);
      target.multiply(this.poseYaw.setFromAxisAngle(UP, wrapPi(this.splatExit - facing) * twist));
    }
    target.premultiply(this.poseRoll.setFromAxisAngle(this.slideNose.crossVectors(n, away).normalize(), splatAngle(t)));
    this.visQ.slerp(target, t < 0.05 ? 0.5 : 1);
    this.visNormal.copy(n);
    this.visLift = this.grounded ? this.surfaceDist - THREE.MathUtils.lerp(this.splatHPrev, this.splatH, alpha) : 0;

    // Palms slap on: up and wide on a wall, round the sides of a trunk.
    const P = this.pose;
    P.plant = step(t, 0, 0.05) * (1 - step(t, X.stick, X.stick + 0.12));
    if (!P.plant) return;
    const trunk = this.solidKind === 'tree';
    for (let i = 0; i < 2; i++) this.model.palms[i].set(trunk ? 0.32 : 0.17, trunk ? 1.32 : 1.68, (i ? 1 : -1) * (trunk ? 0.3 : 0.6));
    this.model.palmDir.copy(UP);
  }

  onHelmetTouch: (() => void) | null = null;
  private readonly helmet: RAPIER_NS.Ball;
  private readonly oldHead = new THREE.Vector3();
  private readonly headTravel = new THREE.Vector3();
  private readonly sphereRotation = new THREE.Quaternion();
  private headTracked = false;
  private headTouched = false;

  /** No new collision body. Sweep the fitted head through the existing
   * colliders, including the first frames of a bail after the solver hit. */
  private checkHelmet() {
    if (!this.onHelmetTouch || !this.body) return;
    const impact = this.headTracked && this.state === 'bail' && this.bailTime < 0.16;
    if (!impact && (this.state !== 'air' || this.pipeAir || this.airTime < 0.08)) {
      this.headTracked = this.headTouched = false;
      return;
    }
    if (this.headTouched) return;
    this.model.headWorld(this.headPos, true);
    if (!this.headTracked) this.oldHead.copy(this.headPos);
    this.headTracked = true;
    const delta = this.headTravel.subVectors(this.headPos, this.oldHead);
    const hit = this.world.castShape(this.oldHead, this.sphereRotation, delta, this.helmet, 0, 1, true,
      undefined, undefined, undefined, this.body);
    this.oldHead.copy(this.headPos);
    if (hit) {
      this.headTouched = true;
      this.onHelmetTouch();
    }
  }

  /** A hand skimmed the snow while the rider was inverted in the air (see checkKnuckle). */
  onKnuckleTouch: ((p: THREE.Vector3, vel: THREE.Vector3) => void) | null = null;
  private knuckleCool = 0;
  private knuckleTmp = new THREE.Vector3();

  /**
   * Knuckle huck: while flipped or inverted in the air, a hand that comes
   * within a few cm of the snow touches it. Only the touch is reported (the
   * caller makes the spray); nothing here changes the flight.
   */
  private checkKnuckle(dt: number) {
    this.knuckleCool = Math.max(0, this.knuckleCool - dt);
    if (!this.body || this.knuckleCool > 0 || this.state !== 'air' || this.pipeAir || this.airTime < 0.25) return;
    // Inverted: the flip has turned the rider past sideways (cos < 0).
    if (Math.cos(this.flipAccum) > -0.2) return;
    for (let i = 0; i < 2; i++) {
      if (!this.gloveSnow(i, this.knuckleTmp)) continue;
      this.onKnuckleTouch?.(this.knuckleTmp, this.velocity);
      this.knuckleCool = 0.12;
      return;
    }
  }

  /** Use the actual nearest surface, including slope and edge distance.
   * On success the returned point is the powder source. */
  dragSnow(point: THREE.Vector3) {
    return (this.handDrag > 0.12 || this.pose.touch > 0.75) && this.gloveSnow(this.pose.touchArm, point);
  }

  private gloveSnow(i: number, point: THREE.Vector3) {
    if (!this.body) return false;
    this.model.root.updateWorldMatrix(true, false);
    this.model.handWorld(i, point);
    const hit = this.world.projectPoint(point, false, undefined, undefined, undefined, this.body);
    if (!hit || this.solids.has(hit.collider.handle)) return false;
    const p = this.poseA.copy(hit.point as THREE.Vector3);
    if (point.distanceToSquared(p) > 0.125 ** 2 || p.y > point.y + 0.01 || this.onRailTop(p, false)) return false;
    point.copy(p);
    return true;
  }

  private checkNearMiss(dt: number) {
    if (!this.onNearMiss) return;
    this.nearCooldown = Math.max(0, this.nearCooldown - dt);
    this.object.updateMatrixWorld(true);
    this.model.headWorld(this.headPos);
    if (!this.body || this.nearCooldown > 0 || this.waiting) return;
    if (!(this.state === 'air' && this.airTime > 0.2) && this.state !== 'grind') return;
    const hit = this.world.projectPoint(this.headPos, true, undefined, undefined, this.collider ?? undefined);
    if (!hit) return;
    const p = hit.point;
    const dHead = Math.hypot(p.x - this.headPos.x, p.y - this.headPos.y, p.z - this.headPos.z);
    if (dHead > 0.65) return;
    // Compare with the board: if your feet are closer, it's just a landing.
    const feet = this.contact.clone();
    if (this.state === 'air') feet.copy(this.object.position).addScaledVector(UP.clone().applyQuaternion(this.visual.quaternion), -this.foot);
    const hf = this.world.projectPoint(feet, true, undefined, undefined, this.collider ?? undefined);
    const dFeet = hf ? Math.hypot(hf.point.x - feet.x, hf.point.y - feet.y, hf.point.z - feet.z) : 99;
    if (dHead > dFeet - 0.35) return;
    this.nearCooldown = 2.5;
    this.onNearMiss?.(dHead, this.headPos.clone());
  }

  /** Landing on a knuckle: the snow just ahead drops away (convex edge). */
  private onKnuckle(flatVel: THREE.Vector3): boolean {
    if (!this.body || flatVel.lengthSq() < 4) return false;
    const n = this.groundNormal.clone();
    const ahead = this.position.clone().addScaledVector(flatVel.clone().normalize(), 1.6);
    this.ray.origin = { x: ahead.x, y: ahead.y + 2, z: ahead.z };
    const hit = this.world.castRay(this.ray, 8, true, undefined, undefined, this.collider ?? undefined);
    this.ray.origin = { x: this.position.x, y: this.position.y, z: this.position.z };
    if (!hit) return false;
    const groundY = ahead.y + 2 - hit.timeOfImpact;
    // Where the snow would be if it carried on at the slope you landed on.
    const here = this.position.clone().addScaledVector(n, -this.foot);
    const d = ahead.clone().sub(here);
    const planeY = here.y - (n.x * d.x + n.z * d.z) / Math.max(0.3, n.y);
    return planeY - groundY > 0.18;
  }

  private probeGround() {
    if (!this.body) return;
    const p = this.body.translation();
    // Measure the gap to the snow at right angles to the slope you're on
    // (cast along the last surface normal), not straight down: on a 45° bank
    // a straight-down ray reads the snow ~20 cm further away than it is, so
    // the rider counted as airborne while resting on it. Fall back to
    // straight down when that misses (lips, leaving a wall).
    const prevN = this.grounded && this.state === 'ride' ? this.contactNormal : UP;
    this.ray.origin = { x: p.x, y: p.y, z: p.z };
    this.ray.dir = { x: -prevN.x, y: -prevN.y, z: -prevN.z };
    let hit = this.world.castRayAndGetNormal(this.ray, this.foot + 0.8, true, undefined, undefined, this.collider ?? undefined);
    if (!hit && prevN !== UP) {
      this.ray.dir = { x: 0, y: -1, z: 0 };
      hit = this.world.castRayAndGetNormal(this.ray, this.foot + 0.8, true, undefined, undefined, this.collider ?? undefined);
    }
    const dir = this.ray.dir;
    this.ray.dir = { x: 0, y: -1, z: 0 };
    const ok = !!hit && hit.normal.y > 0.2;
    // Distance from the rider's centre to the snow along the snow's normal.
    const cosA = ok ? -(dir.x * hit!.normal.x + dir.y * hit!.normal.y + dir.z * hit!.normal.z) : 1;
    const perp = ok ? hit!.timeOfImpact * cosA : Infinity;
    // The upright capsule rests closer to a tilted surface than to a flat one.
    const rest = ok ? this.halfHeight * hit!.normal.y + this.radius : this.foot;
    const gap = perp - rest;
    this.surfaceDist = ok ? perp : this.foot;
    this.grounded = ok && gap < 0.18;
    this.onMetal = this.grounded && !!hit && this.onRailTop(_probe.set(p.x + dir.x * hit.timeOfImpact, p.y + dir.y * hit.timeOfImpact, p.z + dir.z * hit.timeOfImpact));
    this.onRock = this.grounded && !!hit && this.solids.get(hit.collider.handle) === 'rock';
    this.absorbGap = 0;
    // Rolling over a crest: the snow drops away a little. Real riders extend
    // their legs and keep the board on the snow; only when the drop is bigger
    // than the legs can reach, or you're moving away from the snow fast
    // (a lip, a kicker), do you actually leave it.
    // The legs can keep the board down as far as they still reach; when
    // that runs out the body takes the board with it (see legStep).
    const reach = Math.max(0, FEEL.legExtend - this.legX);
    if (!this.grounded && ok && this.state === 'ride' && this.popGrace <= 0 && gap < 0.18 + reach) {
      this.grounded = true;
      this.absorbGap = gap - 0.02;
    }
    if (ok) this.contactNormal.set(hit!.normal.x, hit!.normal.y, hit!.normal.z);
    else this.contactNormal.set(0, 1, 0);
    // At a lip the down ray can hit the steep back face. Its extended
    // plane can be close while the capsule is clear and moving away.
    if (this.state === 'air' && this.snowContact && hit!.timeOfImpact > this.foot + 0.18
      && this.velocity.dot(this.contactNormal) > 0.5
      && (this.atKickerLip(this.velocity) || this.pastLipFace(perp))) this.grounded = false;
    this.groundNormal.copy(this.contactNormal);
    if (!ok) return;
    // Board plane: sample the snow under the nose, tail and both edges and fit
    // a plane through them. A 1.6 m board spans several terrain facets, so this
    // follows the real shape of the slope smoothly instead of snapping from
    // facet to facet, and tips the board onto rollers and transitions the way
    // its length actually sits on them.
    const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
    // Samples at ±0.7 m along and ±0.2 m across: a bit beyond the 156 cm
    // board's contact points (±0.6 m) and edges (±0.13 m) on purpose. The
    // terrain is a mesh of ~2 m triangles; the real footprint makes the
    // board flick from facet to facet more (worse normal steps on banks in
    // the terrain lab), so this wider stance stands in for the snow's give.
    const L = 0.7, W = 0.2;
    const pts = this.planeSamples;
    const origin = this.probeRay.origin;
    for (let i = 0; i < 4; i++) {
      const a = i === 0 ? L : i === 1 ? -L : 0;
      const c = i === 2 ? W : i === 3 ? -W : 0;
      origin.x = p.x + fx * a + fz * c;
      origin.y = p.y + 0.6;
      origin.z = p.z + fz * a - fx * c;
      const h = this.world.castRay(this.probeRay, this.foot + 2.2, true, undefined, undefined, this.collider ?? undefined);
      if (h) pts[i].set(origin.x, origin.y - h.timeOfImpact, origin.z);
      else pts[i].copy(p).addScaledVector(this.contactNormal, -perp);
    }
    // Missing samples use the centre. Reuse the nose/edge slots for the tangents.
    const bn = this.planeNormal.crossVectors(pts[0].sub(pts[1]), pts[3].sub(pts[2]));
    if (bn.lengthSq() < 1e-8) return;
    bn.normalize();
    if (bn.y < 0) bn.negate();
    // Trust the fitted plane while it agrees with the snow underfoot; at a
    // sharp edge (a kicker lip, a box) hand over to the contact normal
    // gradually rather than flipping between the two in one step.
    const agree = THREE.MathUtils.smoothstep(bn.dot(this.contactNormal), 0.86, 0.94);
    if (bn.y > 0.35 && agree > 0) this.groundNormal.copy(this.contactNormal).lerp(bn, agree).normalize();
  }

  /** Further past a lip: no snow where the plane of its back face comes closest, so the face ends before it gets there. */
  private pastLipFace(perp: number) {
    if (!this.atKickerLip(this.velocity, W.lipBack)) return false;
    const n = this.contactNormal, dir = this.ray.dir;
    dir.x = -n.x; dir.y = -n.y; dir.z = -n.z;
    const hit = this.world.castRay(this.ray, perp + 0.05, true, undefined, undefined, this.collider ?? undefined);
    dir.x = 0; dir.y = -1; dir.z = 0;
    return !hit;
  }

  private sync() {
    if (!this.body || this.carried) return;
    const t = this.body.translation();
    const v = this.body.linvel();
    this.position.set(t.x, t.y, t.z);
    this.velocity.set(v.x, v.y, v.z);
  }
}

function moveToward(v: number, target: number, step: number) {
  if (v > target) return Math.max(target, v - step);
  return Math.min(target, v + step);
}
