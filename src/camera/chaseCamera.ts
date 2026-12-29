import * as THREE from 'three';
import { LipShot } from './lipShot';
import type { Rider } from '../rider/rider';
import { CAMERA, SLIDE, WIPE } from '../config/tuning';
import { LOOSE } from '../rider/looseFall';

export interface KickerInfo {
  start: THREE.Vector3;
  lip: THREE.Vector3;
  halfWidth: number;
}

/** A tree crown the lens stays out of. It has no collider, only what is drawn (world, metres). */
export interface Crown {
  foot: THREE.Vector3;
  up: THREE.Vector3;
  /** Lowest branches and tip above the foot, and the widest radius. */
  low: number;
  high: number;
  radius: number;
  /** Set for the trees that can fall over. */
  tree?: { broken: boolean };
}

const UP = new THREE.Vector3(0, 1, 0);
const { smoothstep } = THREE.MathUtils;

/** A value that glides to its target without overshoot, at any frame rate. */
class Glide {
  x = 0;
  private v = 0;
  to(target: number, rate: number, dt: number) {
    const gap = this.x - target, c = this.v + rate * gap, decay = Math.exp(-rate * dt);
    this.x = target + (gap + c * dt) * decay;
    this.v = (this.v - rate * c * dt) * decay;
    return this.x;
  }
  reset() { this.x = this.v = 0; }
}

/**
 * SEND IT camera.
 *
 * One rule above all: the rider's whole body stays in frame, near the centre
 * of the screen. The camera sits behind the rider along the line of travel,
 * a little above, aimed at the rider's centre of mass. Every shot is an
 * offset from the rider, smoothed in the rider's own frame, so nothing lags
 * at speed or swings across the world when you leave the ground.
 *
 *  - Ride:   close behind; pulls back and widens as you go faster.
 *  - Wind-up: hold jump for 1.25 s and the camera eases down to a low angle
 *             beside you, looking up past you at the jump or rail ahead.
 *             Takeoff glides it back into the normal air shot.
 *  - Air:    same framing as riding, but the direction locks at takeoff so
 *             spins and flips never turn the camera round.
 *  - Rail:   low and tight behind the board, looking down the rail. Dynamic then
 *             sweeps a little to one side, so the rail and its exit read past the rider.
 *  - Box:    Dynamic stays back and higher, over the deck and the line ahead (`SLIDE`).
 *  - Pipe:   the same chase shot, steadied so it doesn't swing with every wall.
 *  - Big air: arcs out at the apex and lifts to reveal the landing.
 *  - Wipeouts: a short shake and a small step back or aside (`WIPE` in tuning.ts),
 *             gone again by the time the rider is back on the board. Dynamic only.
 *  - Glades: the shot slides round the tree crowns beside the line. Both modes.
 */
export class ChaseCamera {
  /** Additional ground clearance for a long, steep fall line. */
  rideGrade = 0;
  kickers: KickerInfo[] = [];
  readonly lip = new LipShot();
  private readonly lipOffset = new THREE.Vector3();
  private readonly lipMix = new Glide();
  get filming() {
    return this.lookHold <= 0 && Math.abs(this.lookYaw) + Math.abs(this.lookPitch) < 0.1;
  }
  /** Player setting: scales how far back the camera sits. */
  distanceScale = 1;
  /** Player setting: 1 = Dynamic (shake, big-air framing), 0 = Steady. */
  dynamic = 1;
  private kick = 0;
  private kickT = 0;
  /** A landing or slam: kick the picture in proportion to how hard it hit (m/s into the slope). */
  impact(speedInto: number) {
    const k = Math.max(0, Math.min(1, (speedInto - 3) / 9));
    if (k > this.kick) { this.kick = k; this.kickT = 0; }
  }
  /** Tree crowns to keep the lens out of. Set by the trail. */
  crowns: readonly Crown[] = [];
  private readonly crownPush = new Glide();
  private openSnow = 1;
  private readonly wipeBack = new Glide();
  private readonly wipeUp = new Glide();
  private readonly wipeSide = new Glide();
  private readonly slideBack = new Glide();
  private readonly slideUp = new Glide();
  private readonly slideSide = new Glide();
  private readonly slideLead = new Glide();
  private readonly slideRise = new Glide();
  private readonly slideFov = new Glide();
  private slideT = 0;
  private slideWay = 0;
  private jolt = 0;
  private joltT = 0;
  private joltSide = 1;
  /** A crash, a tree or a burst of powder: a short shake that dies away by itself (strength 0..1). */
  shake(strength: number, side = 1) {
    const k = Math.min(1, strength);
    if (k < this.jolt * Math.exp(-WIPE.shakeFade * this.joltT)) return;
    this.joltSide = side;
    this.jolt = k;
    this.joltT = 0;
  }
  /** The close-call controller owns timing; keep the whole rider in frame. */
  setCloseCall(prop: THREE.Vector3 | null, weight: number) {
    if (prop) this.nearProp.copy(prop);
    this.nearWeight = prop ? weight : 0;
  }
  private nearProp = new THREE.Vector3();
  private nearWeight = 0;
  private nearOffset = new THREE.Vector3();
  private nearAim = new THREE.Vector3();
  private wNear = 0;
  private nearSide = 1;
  private lookYaw = 0;
  private lookPitch = 0;
  private lookHold = 0;
  /** Player setting: look-around speed. */
  lookSensitivity = 1;
  /** Turn the shot round the rider (radians); called while the player drags or holds the right stick. */
  look(dYaw: number, dPitch: number) {
    this.lookYaw = THREE.MathUtils.clamp(this.lookYaw + dYaw * this.lookSensitivity, -Math.PI, Math.PI);
    this.lookPitch = THREE.MathUtils.clamp(this.lookPitch + dPitch * this.lookSensitivity, -0.35, 0.9);
    this.lookHold = 0.8;
    this.lip.reset();
  }
  /** Clear distance from a point toward another before hitting scenery. */
  clearance: ((from: THREE.Vector3, to: THREE.Vector3) => number) | null = null;

  // Per-camera scratch. Shot inputs live only until blend() consumes them.
  private readonly lookPoint = new THREE.Vector3();
  private readonly flatVelocity = new THREE.Vector3();
  private readonly pipeTarget = new THREE.Vector3();
  private readonly rightAxis = new THREE.Vector3();
  private readonly toeAxis = new THREE.Vector3();
  private readonly shotOffset = new THREE.Vector3();
  private readonly shotAim = new THREE.Vector3();
  private readonly blendOffset = new THREE.Vector3();
  private readonly blendAim = new THREE.Vector3();
  private readonly lensPosition = new THREE.Vector3();
  private readonly workA = new THREE.Vector3();
  private readonly workB = new THREE.Vector3();
  private readonly workC = new THREE.Vector3();
  private readonly inverseView = new THREE.Quaternion();
  private dir = new THREE.Vector3(0, 0, 1);
  private offset = new THREE.Vector3();
  private aim = new THREE.Vector3();
  private started = false;
  private roll = 0;
  private wLow = 0;
  private wRail = 0;
  private wBail = 0;
  private side = 1;
  private sideW = 1;
  private frontRight = true;
  private lift = 0;
  private readonly lowerSight = new THREE.Vector3();
  private readonly sightCandidate = new THREE.Vector3();
  private camY = 0;
  private camYSet = false;
  private feature: THREE.Vector3 | null = null;
  private readonly lineBack = new Glide();
  private readonly lineLift = new Glide();
  private readonly lineSide = new Glide();
  private readonly lineFrame = new Glide();
  private bigAirW = 0;
  private speedSm = 0;
  private travel = 0;
  private offsetMid = new THREE.Vector3();
  private aimMid = new THREE.Vector3();
  private wKick = 0;
  private follow = new THREE.Vector3();
  /**
   * Height the lens looks at: the rider's height through a critically
   * damped spring. An ollie or a lip changes the rider's vertical speed in an
   * instant; looking straight at them made the lens start tilting at full
   * speed in a single frame (a visible jolt). Through the spring the tilt
   * builds up over a few frames and the rider drifts up in frame a touch,
   * which also sells the height.
   */
  private lookY = 0;
  private lookYVel = 0;
  private finalY = 0;
  private finalYSet = false;
  private compX = 0;
  private gSm = 0;
  private fovBase = 60;
  private fovSet = false;
  /** Peripheral motion from sustained travel, never from landing impulses. */
  lensFx = 0;
  private compY = 0;
  private compSet = false;

  constructor(
    private camera: THREE.PerspectiveCamera,
    /** Height of the ground below a point, or null if none. */
    private groundAt: (p: THREE.Vector3) => number | null,
  ) {}

  reset() {
    this.lip.reset();
    this.lipMix.reset();
    this.started = false;
    this.lensFx = 0;
    this.lookYaw = this.lookPitch = 0;
    this.wLow = this.wRail = this.wBail = this.wKick = this.kickP = 0;
    this.bigAirW = this.kick = this.kickT = this.lookHold = 0;
    this.nearWeight = this.wNear = this.roll = this.gSm = this.lift = 0;
    this.jolt = this.joltT = 0;
    this.lineBack.reset();
    this.lineLift.reset();
    this.lineSide.reset();
    this.lineFrame.reset();
    this.crownPush.reset();
    this.openSnow = this.crowns.length ? 0 : 1;
    this.wipeBack.reset();
    this.wipeUp.reset();
    this.wipeSide.reset();
    this.slideBack.reset();
    this.slideUp.reset();
    this.slideSide.reset();
    this.slideLead.reset();
    this.slideRise.reset();
    this.slideFov.reset();
    this.slideT = this.slideWay = 0;
    this.feature = null;
    this.camYSet = false;
    this.finalYSet = false;
    this.compSet = false;
    this.fovSet = false;
  }

  update(dt: number, rider: Rider, simScale = 1) {
    const k = (rate: number) => 1 - Math.exp(-rate * dt);
    const state = rider.state;
    // Follow point: the rider's centre of mass, run through a light
    // predict-and-correct filter (moves with the rider's velocity, then eases
    // onto the true position). It doesn't lag at a steady speed, but it
    // irons out the tiny judders from bumps, ramps and landings.
    let resetAim = !this.started;
    if (!this.started) this.follow.copy(rider.renderPosition);
    else {
      this.follow.addScaledVector(rider.velocity, dt * simScale);
      this.follow.lerp(rider.renderPosition, k(10));
      if (this.follow.distanceToSquared(rider.renderPosition) > 9) {
        this.follow.copy(rider.renderPosition);
        resetAim = true;
      }
    }
    const centre = this.follow;
    {
      const wn = rider.state === 'air' ? 9 : 18;
      // Sustained descent can put the spring over 3 m behind. Only snap
      // when the predicted position itself was discontinuous.
      if (resetAim) {
        this.lookY = centre.y;
        this.lookYVel = rider.velocity.y * simScale;
      } else {
        // Exact critically damped step stays stable when a phone drops frames.
        const gap = this.lookY - centre.y;
        const c = this.lookYVel + wn * gap;
        const decay = Math.exp(-wn * dt);
        this.lookY = centre.y + (gap + c * dt) * decay;
        this.lookYVel = (this.lookYVel - wn * c * dt) * decay;
      }
    }
    // Bound the lag by framing space, especially at the closest distance setting.
    const margin = this.distanceScale * CAMERA.distSlow * 0.23;
    const look = this.lookPoint.copy(centre).setY(centre.y + THREE.MathUtils.clamp(this.lookY - centre.y, -margin, margin));
    const speed = rider.speed;
    // 0 at a cruise, 1 when really flying (~25 → ~95 km/h).
    // Zoom follows a slowly smoothed speed, so the camera eases in and out
    // over a couple of seconds instead of pumping with every bump and turn.
    // Follow distance responds sooner than the lens. Hold its target during
    // flight and manual orbit to avoid pumping over a crest.
    const filming = this.filming;
    if (!this.started) this.travel = this.speedSm = speed;
    else if (filming && state !== 'air') {
      this.travel += (speed - this.travel) * k(2.6);
      this.speedSm += (speed - this.speedSm) * k(CAMERA.zoomSmooth);
    }
    const s01 = THREE.MathUtils.clamp((this.speedSm - 7) / 19, 0, 1);
    const pace = smoothstep(this.travel, 4, 27);
    const ease = this.dynamic ? s01 * s01 * (3 - 2 * s01) : .4;

    // ---- direction: the line of travel, locked in the air
    const flat = this.flatVelocity.copy(rider.velocity).setY(0);
    let target = flat.lengthSq() > 4 ? flat.normalize() : this.workA.copy(rider.heading).setY(0).normalize();
    // In the halfpipe there's no separate "pipe camera": the same chase shot
    // follows you, it just doesn't swing hard with every wall (side-to-side
    // motion counts for a third), so the view stays steady down the pipe.
    if (rider.pipeDir && flat.lengthSq() > 0.25) {
      const pd = rider.pipeDir;
      const a = flat.dot(pd);
      target = this.pipeTarget.copy(pd).multiplyScalar(Math.max(a, 0.6)).addScaledVector(this.workA.copy(flat).addScaledVector(pd, -a), 0.3).normalize();
    }
    const rd = rider.grindDir;
    if (rd) target = rd.setY(0).normalize();
    // Turn with the rider a beat late, like a filmer following them, rather
    // than locking to every edge change (that's what makes cameras sickly).
    const rate = state === 'air' ? (rider.pipeDir ? 0.6 : 0) : state === 'grind' ? 3 : state === 'bail' ? (rider.looseFalls ? LOOSE.camera : 0.8) : CAMERA.turnFollow;
    if (target.lengthSq() > 0.5) this.dir.lerp(target, this.started ? k(rate) : 1).normalize();
    const right = this.rightAxis.set(-this.dir.z, 0, this.dir.x);

    // ---- wind-up shot: held jump for 1.25 s on snow or a rail
    const nearFeature = this.feature ? this.feature.distanceTo(rider.position) < 3 : false;
    const windUp = filming && this.dynamic > 0 && rider.jumpHold > 1.25 && (state === 'ride' || state === 'grind') && !nearFeature;
    // Front-side switch: the camera always favours the side the rider's
    // chest faces (toe edge). Riding regular that's one side, riding switch
    // it flips. It only changes on snow and with a clear margin, so spins
    // and wobbles don't make it flicker.
    const toe = this.toeAxis.set(Math.cos(rider.yaw), 0, -Math.sin(rider.yaw)).multiplyScalar(rider.stance);
    const facing = toe.dot(right);
    if (state !== 'air' && Math.abs(facing) > 0.35) this.frontRight = facing > 0;
    this.side = this.frontRight ? 1 : -1;
    if (!this.started) this.sideW = this.side;
    this.sideW += (this.side - this.sideW) * k(1.5); // glide across when it flips
    if (state !== 'air') this.feature = windUp ? this.findFeature(rider) : this.wLow > 0.02 ? this.feature : null;
    // Ease in slowly (about a second), glide out a little quicker after takeoff.
    this.wLow += ((windUp ? 0.22 : 0) - this.wLow) * k(windUp ? 1.8 : 2.2);
    this.wRail += ((state === 'grind' ? 1 : 0) - this.wRail) * k(state === 'grind' ? 4 : 2.5);
    this.wBail += ((state === 'bail' ? 1 : 0) - this.wBail) * k(state === 'bail' ? 3 : 1.5);

    // ---- base shot: behind and above, whole body in frame
    // Long airs pull the camera back a little so big tricks fit in frame (Dynamic only).
    // Time the shot against both ends of the flight. Keep this envelope out
    // of the slow chase springs so the arc finishes before the next feature.
    const flight = rider.airTime + rider.airTimeLeft;
    const arc = state === 'air' && filming && !rider.pipeDir
      ? this.dynamic * THREE.MathUtils.smoothstep(flight, CAMERA.airStart, CAMERA.airFull)
        * THREE.MathUtils.smoothstep(rider.airTime, 0.08, 0.68)
        * THREE.MathUtils.smoothstep(rider.airTimeLeft, 0.18, 0.87)
      : 0;
    this.bigAirW += (arc - this.bigAirW) * k(10);
    const dist = THREE.MathUtils.lerp(CAMERA.distSlow, CAMERA.distFast, ease) * this.distanceScale;
    const height = THREE.MathUtils.lerp(CAMERA.heightSlow, CAMERA.heightFast, ease) * this.distanceScale;
    const sideK = this.sideW * CAMERA.sideShare;
    // Only the base shot moves. Specialist shots still blend to their
    // own positions, with the existing clearance checks applied last.
    // Keep the established tree clearance distance in the glades.
    const pull = this.dynamic * (.18 + (.94 + .29 * this.openSnow) * pace) * Math.min(this.distanceScale, 1);
    const off = this.shotOffset.copy(this.dir).multiplyScalar(-dist - pull)
      .addScaledVector(right, sideK * dist * 0.22).setY(height + .29 * pull);
    if (this.rideGrade && state === 'ride') off.y += (dist + pull) * this.rideGrade;
    // Aim at the centre of mass, nudged a touch ahead at speed so the
    // rider sits just below the middle and you can see what's coming.
    const aim = this.shotAim.copy(this.dir).multiplyScalar(THREE.MathUtils.lerp(0.3, 1.2, ease)).setY(0.05);
    let fov = THREE.MathUtils.lerp(CAMERA.fovSlow, CAMERA.fovFast, ease)
      + this.dynamic * 2.2 * smoothstep(this.speedSm, 13, 28);

    const blend = (w: number, o: THREE.Vector3, a: THREE.Vector3, f: number) => {
      if (w <= 0.001) return;
      const s = w * w * (3 - 2 * w); // smoothstep so shots ease in and out
      off.lerp(o, s);
      aim.lerp(a, s);
      fov = THREE.MathUtils.lerp(fov, f, s);
    };

    // Rail: low and tight behind the board, looking down the rail.
    blend(
      this.wRail,
      this.blendOffset.copy(this.dir).multiplyScalar(-2.7).addScaledVector(right, sideK * 0.9).setY(0.05),
      this.blendAim.copy(this.dir).multiplyScalar(1.0).setY(-0.1),
      56,
    );
    // Hero air shot (Dynamic): on a big air the camera swings out to the
    // chest side and drops a little, so the rider is framed against the sky
    // like a filmer's angle, then glides back behind for the landing.
    blend(
      this.wBail,
      this.blendOffset.copy(this.dir).multiplyScalar(-4.6).addScaledVector(right, sideK * 1.8).setY(1.25),
      this.blendAim.copy(this.dir).multiplyScalar(0.8).setY(-0.35),
      64,
    );
    // Big air: open the lens a touch at the top of the jump for a sense of height.
    // G-force on the lens: a hard carve loads you up and the picture widens
    // a touch; a heavy landing punches in.
    const g01 = state === 'ride' ? Math.min(1, Math.abs(rider.carveAccel) / (2 * 9.81)) : 0;
    this.gSm += (g01 - this.gSm) * k(4);
    // Single compression and release instead of an instantaneous zoom and shake.
    this.kickT += dt;
    const phase = this.kickT / 0.09;
    const settle = this.kick * phase * Math.exp(1 - phase) * this.dynamic;
    if (phase > 8) this.kick = this.kickT = 0;
    const fovFx = this.gSm * CAMERA.gForceFov * this.dynamic - settle * CAMERA.landingPunch
      + this.bigAirW * CAMERA.bigAirFov;
    this.lensFx = filming && this.dynamic && !windUp && !this.nearWeight && !this.lip.weight && !rider.grindRail
      && (state === 'ride' || state === 'pipe' || state === 'air')
      ? smoothstep(Math.min(this.travel, speed), 10, 27) * (1 - this.bigAirW) * (1 - this.wKick)
      : 0;
    // Kicker approach: as you ride in toward a jump the camera drops low
    // behind you, looking up at the lip, then rises and tilts steeper as you
    // climb the ramp, so you feel the takeoff. Glides back after you land.
    const app = filming && state === 'ride' ? this.kickerApproach(rider) : null;
    this.wKick += ((app !== null ? 1 : 0) - this.wKick) * k(app !== null ? 2 : 4);
    if (app !== null) this.kickP += (app - this.kickP) * k(6);
    if (this.wKick > 0.001 && this.dynamic > 0) {
      // Rises early (from ~15 m out) because the shot glides with a bit of lag.
      const p = THREE.MathUtils.smoothstep(this.kickP, 0.25, 0.65);
      // Closer and low (the rider fills the lower two rows of the frame),
      // rising and tilting steeper up the ramp.
      const kOff = this.blendOffset.copy(this.dir).multiplyScalar(-THREE.MathUtils.lerp(3.65, 4, p)).addScaledVector(right, sideK * 0.9).setY(THREE.MathUtils.lerp(0.52, 1.05, p * p));
      const kAim = this.blendAim.copy(this.dir).multiplyScalar(THREE.MathUtils.lerp(4, 1.2, p)).setY(THREE.MathUtils.lerp(0.9, -0.1, p));
      // Carry speed through the ramp instead of zooming in at high speed.
      kOff.addScaledVector(this.dir, -0.8 * pace * Math.min(1, this.distanceScale));
      blend(this.wKick, kOff, kAim, fov - 1.2 * (1 - p));
    }
    if (this.wLow > 0.001) {
      // Behind you, pulled back and down near the snow, zoomed in a little
      // (long lens, no fisheye) and tilted up past the board at the jump or
      // rail ahead and the sky above it.
      const back = Math.max(4.2, dist * 1.25);
      const lowOff = this.blendOffset.copy(this.dir).multiplyScalar(-back).addScaledVector(right, sideK * 0.7).setY(-0.55);
      let lowAim = this.blendAim.copy(this.dir).multiplyScalar(3.2).setY(0.75);
      if (this.feature) {
        // Lean the aim toward the jump/rail, keeping the rider in frame.
        const toF = this.workA.copy(this.feature).sub(centre);
        lowAim = lowAim.lerp(toF.multiplyScalar(Math.min(1, 7 / Math.max(1, toF.length()))).setY(Math.max(0.75, toF.y + 0.9)), 0.4);
      }
      blend(this.wLow, lowOff, lowAim, 50);
    }

    // Low rear-side angle opposite the marker, with space for both subjects.
    const wantNear = filming && this.dynamic > 0 && state !== 'bail' ? this.nearWeight : 0;
    if (this.wNear < 0.01 && wantNear > 0) {
      this.nearSide = this.nearAim.subVectors(this.nearProp, centre).dot(right) > 0 ? -1 : 1;
    }
    this.wNear += (wantNear - this.wNear) * k(wantNear > 0 ? 14 : 8);
    if (this.wNear > 0.001) {
      this.nearOffset.copy(this.dir).multiplyScalar(-Math.max(3.6, dist * 0.78)).addScaledVector(right, this.nearSide * 2.0).setY(0.72);
      this.nearAim.subVectors(this.nearProp, centre).multiplyScalar(0.22).clampLength(0, 0.9);
      blend(this.wNear, this.nearOffset, this.nearAim, 57);
    }

    // Two-stage smoothing (like a camera on a fluid head): the shot glides
    // toward where it wants to be and also eases its own speed up and down,
    // so there are no sudden jerks when the target shot changes.
    if (!this.started) {
      this.offset.copy(off);
      this.offsetMid.copy(off);
      this.aim.copy(aim);
      this.aimMid.copy(aim);
      this.started = true;
    } else {
      const r = CAMERA.moveSmooth * (1 + this.wNear * 6);
      this.offsetMid.lerp(off, k(r * 2));
      this.offset.lerp(this.offsetMid, k(r * 2));
      this.aimMid.lerp(aim, k(r * 3));
      this.aim.lerp(this.aimMid, k(r * 3));
    }

    let pos = this.lensPosition.copy(centre).add(this.offset);
    // A filmer's hands: a slow, tiny drift (a few cm) so the shot feels alive
    // rather than bolted to the rider. Dynamic only.
    if (this.dynamic > 0) {
      const t = performance.now() * 0.001;
      pos.x += (Math.sin(t * 0.7) + Math.sin(t * 1.3 + 2) * 0.5) * 0.035;
      pos.y += (Math.sin(t * 0.9 + 1) + Math.sin(t * 1.7) * 0.4) * 0.03;
      pos.z += Math.sin(t * 0.6 + 4) * 0.03;
    }
    // Vertical lag in the air (the rider rises out of frame centre a touch and
    // the camera catches up), which sells the height of a jump; a small dip
    // on landing sells the impact. The aim stays on the rider either way.
    const wantY = pos.y - (state === 'ride' ? rider.compress * 0.22 : 0);
    if (!this.camYSet) {
      this.camY = wantY;
      this.camYSet = true;
    }
    this.camY += (wantY - this.camY) * k(state === 'air' ? CAMERA.airFollowY : 5 + this.wKick * 6);
    pos.y = this.camY;
    const sweep = this.bigAirW * this.distanceScale * (1 - this.wNear);
    pos.addScaledVector(this.dir, -sweep * CAMERA.bigAirPullBack);
    // Return behind the board before the descent lift fades.
    const sideArc = THREE.MathUtils.smoothstep(rider.airTimeLeft, 0.45, 1.1);
    pos.addScaledVector(right, this.sideW * this.bigAirW * (1 - this.wNear) * sideArc * dist * CAMERA.airArc);
    pos.y += sweep * CAMERA.airLift * THREE.MathUtils.smoothstep(rider.airTime, 0.25, 1);
    // Keep one travel axis. Follow the wall by vertical motion, never board
    // rotation. Above the coping the rider can slow to a standstill at apex.
    const active = this.dynamic > 0 && filming && !this.nearWeight && !this.lip.weight
      && state !== 'grind' && this.wRail < 0.05;
    const inPipe = active && !!rider.pipeDir;
    const airborne = active && state === 'air';
    const wall = inPipe ? (airborne ? 1 : smoothstep(Math.abs(rider.velocity.y), 3, 10)) : 0;
    const rise = airborne ? smoothstep(rider.velocity.y, 0, 7) : 0;
    const drop = airborne ? smoothstep(-rider.velocity.y, 0, 7)
      : inPipe ? wall * smoothstep(-rider.velocity.y, 2, 9) : 0;
    const fall = active && state === 'bail' ? 1 : 0;
    // Slow release carries the landing view through compression and into
    // the rollout. Ease off early for manual orbit and special shots.
    const lineRate = !active ? 18 : airborne || inPipe || fall ? 9 : 4.5;
    const room = wall * 0.95 + (1 - wall) * (0.36 * rise + 0.72 * drop) + 0.68 * fall;
    const lift = 0.78 * drop - 0.32 * rise + 0.22 * wall + 0.42 * fall;
    const side = fall * 0.78 + wall * 0.34 + (1 - wall) * (0.24 * rise + 0.12 * drop);
    const scale = Math.min(1, this.distanceScale);
    pos.addScaledVector(this.dir, -scale * this.lineBack.to(room, lineRate, dt));
    pos.y += scale * this.lineLift.to(lift, lineRate, dt);
    pos.addScaledVector(right, scale * this.lineSide.to(side * this.sideW, lineRate, dt));
    this.lineFrame.to(0.1 * drop - 0.06 * rise + 0.13 * fall, lineRate, dt);
    this.frameWipeout(pos, rider, filming, dt);
    this.frameSlide(pos, centre, rider, filming, dt);
    // A low rear quarter view reveals the lip under the helmet. Apply it
    // before manual orbit, the terrain floor and both visibility rays.
    if (this.dynamic <= 0) this.lipMix.reset();
    const lip = filming && this.dynamic > 0 && !this.nearWeight ? this.lip.weight : 0;
    const mix = this.lipMix.to(lip, lip ? 32 : 20, dt);
    if (mix > 0.001) {
      const scale = Math.max(0.9, this.distanceScale);
      const punch = this.lip.punch;
      this.lipOffset.copy(this.dir).multiplyScalar((-1.85 + 0.28 * punch) * scale)
        .addScaledVector(right, this.lip.sign * (3.45 - 0.45 * punch) * scale)
        .setY(-0.24 + 0.28 * punch).add(centre);
      pos.lerp(this.lipOffset, mix);
    }
    // Player look-around (drag / right stick): orbit the shot round the rider.
    // Let go and it drifts back behind you after a moment.
    if (this.lookHold > 0) this.lookHold -= dt;
    else {
      this.lookYaw *= Math.exp(-2.2 * dt);
      this.lookPitch *= Math.exp(-2.2 * dt);
    }
    if (Math.abs(this.lookYaw) > 1e-3 || Math.abs(this.lookPitch) > 1e-3) {
      const off = this.workA.subVectors(pos, centre);
      off.applyAxisAngle(UP, this.lookYaw);
      const right = this.workB.crossVectors(UP, off).normalize();
      const pitched = this.workC.copy(off).applyAxisAngle(right, -this.lookPitch);
      if (pitched.y > -0.2 * off.length()) off.copy(pitched);
      pos.copy(centre).add(off);
    }
    this.avoidCrowns(pos, centre, speed, dt);
    // Keep the lens out of the snow, but glide over bumps instead of copying
    // every lump of the ground (that's what made low shots judder).
    const g = this.groundAt(pos);
    const wantFinal = g !== null ? Math.max(pos.y, g + 0.45) : pos.y;
    if (!this.finalYSet) { this.finalY = wantFinal; this.finalYSet = true; }
    // Follow the rider's height closely but smoothly: rate rises if we fall far behind.
    const gap = Math.abs(wantFinal - this.finalY);
    this.finalY += (wantFinal - this.finalY) * k(6 + gap * 6);
    pos.y = g !== null ? Math.max(this.finalY, g + 0.45) : this.finalY;
    // Check the actual lens after vertical smoothing. A clear torso ray alone
    // can still leave the bindings behind a box. Rise immediately, ease down.
    if (this.clearance) {
      const body = rider.renderPosition;
      const low = this.lowerSight.copy(body);
      low.y -= 0.55;
      const c = this.sightCandidate.copy(pos);
      let lift = 0;
      for (;;) {
        const free = this.clearance(body, c);
        const feet = this.clearance(low, c);
        if ((free === 0 || free >= body.distanceTo(c) - 0.05) && (feet === 0 || feet >= low.distanceTo(c) - 0.05)) break;
        if (lift >= 3.2) {
          // A tall wall may require pulling in. Ignore rays starting inside snow.
          const limit = Math.min(free > 0.05 ? free : Infinity, feet > 0.05 ? feet : Infinity);
          if (Number.isFinite(limit)) {
            const fraction = THREE.MathUtils.clamp((limit - 0.3) / Math.max(body.distanceTo(c), low.distanceTo(c)), 0.2, 1);
            pos.lerpVectors(body, c, fraction);
          }
          lift = 0;
          break;
        }
        lift = Math.min(3.2, lift * 1.5 + 0.35);
        c.y = pos.y + lift;
      }
      this.lift = Math.max(lift, this.lift * Math.exp(-3 * dt));
      pos.y += this.lift;
    }
    const lensGround = this.wNear > 0.001 ? this.groundAt(pos) : null;
    if (lensGround !== null) pos.y = Math.max(pos.y, lensGround + 0.45);
    this.camera.position.copy(pos);
    this.camera.up.copy(UP);
    this.camera.lookAt(this.workA.copy(look).add(this.aim));

    // ---- composition (rule of thirds, from Logen's grid)
    // Riding: the rider sits on the left or right third line, at mid height.
    // Going up a jump: on the right third line and low, big in frame.
    // In the air: eases toward the middle so tricks read clearly.
    const kickW = this.dynamic > 0 ? this.wKick : 0;
    const railW = this.wRail;
    // Centred now: the thirds offset is scaled by CAMERA.sideShare too.
    let sx = -this.sideW * 0.33 * CAMERA.sideShare;
    let sy = -0.19;
    sx = THREE.MathUtils.lerp(sx, 0.33 * CAMERA.sideShare, kickW);
    sy = THREE.MathUtils.lerp(sy, -0.19, kickW);
    if (state === 'air') { sx *= 0.4; sy = -0.075; }
    sx = THREE.MathUtils.lerp(sx, 0, Math.max(railW, this.wBail, this.wLow, this.wNear));
    sy += this.lineFrame.x;
    if (!this.compSet) { this.compX = sx; this.compY = sy; this.compSet = true; }
    this.compX += (sx - this.compX) * k(1.6);
    this.compY += (sy - this.compY) * k(1.6);
    // Turn the lens so the rider lands on that spot of the screen.
    const rel = this.nearAim.copy(look).addScaledVector(this.aim, this.wNear * 0.65).sub(this.camera.position).applyQuaternion(this.inverseView.copy(this.camera.quaternion).invert());
    if (rel.z < -0.5) {
      const tanH = Math.tan(THREE.MathUtils.degToRad(this.camera.fov) / 2);
      const curH = Math.atan2(rel.x, -rel.z), wantH = Math.atan((this.compX + this.slideLead.x) * tanH * this.camera.aspect);
      const curV = Math.atan2(rel.y, Math.hypot(rel.x, rel.z)), wantV = Math.atan((this.compY + this.slideRise.x) * tanH);
      this.camera.rotateOnWorldAxis(UP, wantH - curH);
      this.camera.rotateX(curV - wantV);
    }

    // A touch of bank into carves, a touch of shake when flying.
    this.roll += ((state === 'ride' ? -rider.edge * 0.04 : 0) + this.wNear * 0.045 * this.nearSide - this.roll) * k(2 + this.wNear * 6);
    this.camera.rotateZ(this.roll);
    const shake = Math.max(0, s01 - 0.8) * 0.01 * (state === 'ride' ? 1 : 0.3) * CAMERA.speedShake * this.dynamic;
    if (shake > 0) {
      const t = performance.now() * 0.001;
      this.camera.rotateX(Math.sin(t * 37) * shake);
      this.camera.rotateY(Math.sin(t * 29 + 1) * shake);
    }
    this.camera.rotateX(-settle * 0.018 * CAMERA.landingShake);
    if (this.jolt > 0) {
      const t = this.joltT += dt, a = this.jolt * this.dynamic * WIPE.shake * Math.exp(-WIPE.shakeFade * t);
      this.camera.rotateX(a * Math.sin(t * 53));
      this.camera.rotateZ(this.joltSide * a * 0.55 * Math.sin(t * 41));
      if (t > 0.6) this.jolt = 0;
    }
    // Base zoom glides slowly; the g-force widen and landing punch ride on top, quick.
    if (!this.fovSet) { this.fovBase = fov; this.fovSet = true; }
    this.fovBase += (fov - this.fovBase) * k(CAMERA.zoomSmooth * 1.5);
    const f = this.fovBase + fovFx + this.slideFov.x;
    if (Math.abs(this.camera.fov - f) > 0.01) {
      this.camera.fov = f;
      this.camera.updateProjectionMatrix();
    }
  }

  /**
   * Special wipeouts, Dynamic only: a small step back, up or aside on top of
   * the chase shot. Every part eases in and out, and fades before control
   * returns, so it never swings the view or hides what comes next.
   */
  private frameWipeout(pos: THREE.Vector3, rider: Rider, filming: boolean, dt: number) {
    let back = 0, up = 0, side = 0;
    if (filming && this.dynamic > 0) {
      const ball = rider.snowballActive ? rider.wipeoutTime : 0, burst = rider.lipBurst;
      const splat = rider.splatTime, away = rider.rideAway;
      if (rider.carried) {
        // On or in the giant snowball: far enough back to see round it, and over the top.
        back = 1.2 + 2.4 * rider.carrySize;
        up = 0.2 + 1.35 * rider.carrySize + rider.carryLift;
      } else if (ball) {
        // Room for the whole ball while it rolls, closing in again as it breaks open.
        const w = smoothstep(ball, 0.15, 0.7) * (1 - smoothstep(ball, 1.7, 2.3));
        back = WIPE.ball.back * w * rider.ballSize;
        up = WIPE.ball.up * w * rider.ballSize;
      } else if (splat) {
        // Off the rider's back, so the body and the trunk read side by side.
        const w = smoothstep(splat, 0, 0.12) * (1 - smoothstep(splat, 0.95, 1.4));
        back = WIPE.splat.back * w;
        side = WIPE.splat.side * w;
      } else if (rider.state === 'bail' && rider.wipeoutTime) {
        // Down by the snow for the slide, out a touch as the rider springs over the hands.
        const t = rider.wipeoutTime, low = rider.slideBody;
        const spill = rider.model.spill;
        const over = Math.max(spill.load, spill.snap, smoothstep(t, 0.7, 1.07) * (1 - smoothstep(t, 1.4, 1.75)));
        up = -WIPE.slide.low * low;
        back = WIPE.slide.back * over;
      } else if (burst >= 0) {
        // Arms wide out of the powder: lower and to one side, against the sky.
        const w = smoothstep(burst, 0, 0.18) * (1 - smoothstep(burst, 0.45, 0.8)) * smoothstep(rider.airTimeLeft, 0.25, 0.7);
        back = WIPE.rescue.back * w;
        up = -WIPE.rescue.low * w;
        side = WIPE.rescue.side * w;
      } else if (away > 0 && rider.state === 'ride') {
        back = -WIPE.away.near * away;
        up = -WIPE.away.low * away;
      }
    }
    if (filming && this.dynamic > 0 && rider.slideHands) {
      up -= 0.12 * rider.palmPressure;
      back += 0.18 * rider.palmPressure;
    }
    const scale = this.distanceScale;
    pos.addScaledVector(this.dir, -this.wipeBack.to(back, WIPE.rate, dt) * scale);
    pos.y += this.wipeUp.to(up, WIPE.rate, dt) * scale;
    pos.addScaledVector(this.rightAxis, this.wipeSide.to(side * this.side, WIPE.rate, dt) * scale);
  }

  /**
   * Rails and boxes, Dynamic only, once the board is really on the metal. A
   * rail: the lens drifts out to one side as the rider nears the end, still
   * behind them, with the rider off centre so the exit has room. A box: a
   * wider, higher shot of the deck and the line ahead. Added on top of the
   * chase shot, so with no grind there is nothing to add.
   */
  private frameSlide(pos: THREE.Vector3, centre: THREE.Vector3, rider: Rider, filming: boolean, dt: number) {
    const rail = filming && this.dynamic > 0 ? rider.grindRail : null;
    this.slideT = THREE.MathUtils.clamp(this.slideT + (rail ? dt : -dt), 0, SLIDE.ease);
    let back = 0, up = 0, side = 0, lead = 0, rise = 0, fov = 0;
    if (rail) {
      const shot = SLIDE[rail.kind];
      const line = this.workB.subVectors(rail.b, rail.a).setY(0).normalize();
      const forward = line.dot(this.dir) > 0, end = forward ? rail.b : rail.a;
      if (!forward) line.negate();
      // How far to the right of the rail line the lens already is, coming in at an angle.
      const now = (pos.z - centre.z) * line.x - (pos.x - centre.x) * line.z;
      if (!this.slideWay) this.slideWay = this.pickSlideSide(now, centre, shot.side);
      const near = 1 - smoothstep(this.workA.subVectors(end, centre).dot(line), 0, SLIDE.sweepFrom);
      const w = smoothstep(this.slideT, 0, SLIDE.ease) * (1 - this.wNear);
      back = shot.back * w;
      up = shot.up * w;
      side = this.slideWay * Math.max(0, shot.side * THREE.MathUtils.lerp(SLIDE.sweepStart, 1, near) * w - Math.max(0, now * this.slideWay));
      lead = -this.slideWay * shot.lead * w;
      rise = shot.rise * w;
      fov = shot.fov * w;
    }
    const rate = rail ? SLIDE.rateIn : SLIDE.rateOut;
    pos.addScaledVector(this.dir, -this.slideBack.to(back, rate, dt));
    pos.y += this.slideUp.to(up, rate, dt);
    pos.addScaledVector(this.rightAxis, this.slideSide.to(side, rate, dt));
    this.slideLead.to(lead, rate, dt);
    this.slideRise.to(rise, rate, dt);
    this.slideFov.to(fov, rate, dt);
    // Keep the side through a gap between two boxes; choose again once the shot is home.
    if (!rail && Math.abs(this.slideSide.x) < 0.05) this.slideWay = 0;
  }

  /** The side of the rail the lens is already on, else the side the rider's chest faces, unless something stands there. */
  private pickSlideSide(now: number, centre: THREE.Vector3, reach: number) {
    const way = Math.abs(now) > 0.25 ? Math.sign(now) : this.side;
    return this.sideOpen(centre, way * reach) || !this.sideOpen(centre, -way * reach) ? way : -way;
  }
  private sideOpen(centre: THREE.Vector3, side: number) {
    if (!this.clearance) return true;
    const lens = this.workA.copy(centre).addScaledVector(this.dir, -3).addScaledVector(this.rightAxis, side);
    lens.y += 0.3;
    return this.clearance(centre, lens) >= centre.distanceTo(lens) - 0.05;
  }

  /**
   * Slide the shot sideways past the tree crowns beside the rider's line. They
   * have no collider, so the sight check cannot see them. The move starts
   * before the rider reaches the tree and is a smooth function of the distance.
   */
  private avoidCrowns(pos: THREE.Vector3, body: THREE.Vector3, speed: number, dt: number) {
    if (!this.crowns.length) { this.openSnow = 1; return; }
    let nearestSq = 22 * 22;
    let fx = body.x - pos.x, fz = body.z - pos.z;
    const gap = Math.hypot(fx, fz) || 1;
    fx /= gap;
    fz /= gap;
    const lead = 0.1 + speed * WIPE.crownLead, now = this.crownPush.x;
    // The longer Cinematic lens crosses the line of a leaning crown later.
    const clearance = WIPE.crownGap + .12 * this.dynamic;
    // The strongest push each way, from trees beside the shot now and from trees the rider has yet to reach.
    let left = 0, right = 0, soonLeft = 0, soonRight = 0;
    for (let i = 0; i < this.crowns.length; i++) {
      const c = this.crowns[i], rx = c.foot.x - body.x, rz = c.foot.z - body.z;
      if (Math.abs(rx) > 22 || Math.abs(rz) > 22 || c.tree?.broken) continue;
      nearestSq = Math.min(nearestSq, rx * rx + rz * rz);
      // Along the shot (0 at the rider, -gap at the lens) and to its right.
      const ahead = rx * fx + rz * fz, across = rz * fx - rx * fz, r = c.radius;
      if (ahead > lead || ahead < -gap - r - 2.5 || Math.abs(across) > r + 1) continue;
      // How wide the tree is where the lens, or the sight line past it, goes by.
      const u = Math.min(0.5, Math.max(0, 1 + ahead / gap));
      // Trees ahead stand on snow the rider has yet to reach: there the lens rides as high over it as it does here.
      const here = (pos.x - c.foot.x) * c.up.x + (pos.y - c.foot.y) * c.up.y + (pos.z - c.foot.z) * c.up.z;
      const there = (pos.x - body.x) * c.up.x + (pos.y - body.y) * c.up.y + (pos.z - body.z) * c.up.z + 0.85;
      const height = THREE.MathUtils.lerp(here, there, smoothstep(ahead, -gap, 0));
      const h = height * (1 - u) + Math.min(height, c.low) * u;
      const wide = r * Math.max(0, 1 - 0.8 * Math.max(0, h - c.low) / (c.high - c.low)) * smoothstep(h, c.low - 0.5, c.low - 0.1);
      if (!wide) continue;
      // Round whichever side is the shorter way from where the shot already is.
      const toRight = (wide + clearance + across) / (1 - u), toLeft = (wide + clearance - across) / (1 - u);
      const way = toRight + Math.abs(toRight - now) < toLeft + Math.abs(toLeft + now) ? 1 : -1;
      const need = Math.min(WIPE.crownMax, way > 0 ? toRight : toLeft);
      if (need <= 0) continue;
      const push = need * (1 - smoothstep(ahead, 0, lead)) * smoothstep(ahead, -gap - r - 2.5, -gap - r * 0.7);
      if (ahead > 0) {
        if (way > 0) soonRight = Math.max(soonRight, push);
        else soonLeft = Math.max(soonLeft, push);
      } else if (way > 0) right = Math.max(right, push);
      else left = Math.max(left, push);
    }
    // Reuse this pass for next frame’s pull. Fade well before the lens reaches a crown.
    this.openSnow = smoothstep(nearestSq, 14 * 14, 22 * 22);
    // Clear the branches at the lens first, then line up for the next tree.
    const near = right - left, soon = soonRight - soonLeft;
    const want = near * soon >= 0 ? (Math.abs(near) > Math.abs(soon) ? near : soon) : near + soon * Math.max(0, 1 - Math.abs(near) / 0.6);
    const push = this.crownPush.to(want, want * now >= 0 && Math.abs(want) < Math.abs(now) ? WIPE.crownBack : WIPE.crownRate, dt);
    pos.x -= fz * push;
    pos.z += fx * push;
  }

  private kickP = 0;
  /** On the run-in to a kicker (within ~32 m of the lip, lined up): how far along, 0 far .. 1 at the lip. */
  private kickerApproach(rider: Rider): number | null {
    const pos = rider.position;
    for (const kc of this.kickers) {
      const along = this.workA.subVectors(kc.lip, kc.start).setY(0);
      const len = along.length();
      if (len < 0.1) continue;
      along.divideScalar(len);
      const rel = this.workB.subVectors(kc.lip, pos).setY(0);
      const d = rel.dot(along); // distance to the lip along the jump
      const side = Math.abs(rel.x * along.z - rel.z * along.x);
      if (d < -0.5 || d > 32 || side > kc.halfWidth + 1.5) continue;
      if (rider.velocity.dot(along) < 3) continue; // heading into it
      return THREE.MathUtils.clamp(1 - d / 32, 0, 1);
    }
    return null;
  }

  /** The next jump lip or rail ahead of the rider (within ~35 m), if any. */
  private findFeature(rider: Rider): THREE.Vector3 | null {
    const p = rider.position;
    let best: THREE.Vector3 | null = null;
    let bestD = 35;
    const consider = (q: THREE.Vector3) => {
      const d = this.workA.subVectors(q, p).setY(0);
      const len = d.length();
      if (len < 1 || len > bestD) return;
      if (d.divideScalar(len).dot(this.dir) < 0.85) return;
      best = q;
      bestD = len;
    };
    for (const kc of this.kickers) consider(kc.lip);
    for (const r of rider.rails) {
      consider(r.a);
      consider(r.b);
    }
    return best;
  }
}
