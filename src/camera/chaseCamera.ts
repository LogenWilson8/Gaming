import * as THREE from 'three';
import type { Rider } from '../rider/rider';

export interface KickerInfo {
  start: THREE.Vector3;
  lip: THREE.Vector3;
  halfWidth: number;
}

/**
 * The game camera. A chase camera by default, with cinematic shots that
 * blend in and out by situation:
 *  - follow:   behind the rider, closer when slow, pulled back when fast
 *  - approach: rolling up to a jump, a low side angle beside the kicker
 *              looking up at the rider, flowing into the air shot on takeoff
 *  - air:      behind and above, facing the way you jumped (never spins round)
 *  - rail:     low and tight behind the board, looking down the rail
 *  - pipe:     up and behind, looking down the halfpipe
 */
export class ChaseCamera {
  private dir = new THREE.Vector3(0, 0, 1);
  private look = new THREE.Vector3();
  private pos = new THREE.Vector3();
  private started = false;
  private roll = 0;
  // Shot weights (smoothed).
  private w = { approach: 0, air: 0, rail: 0, pipe: 0 };
  private approachSide = 1;
  private approachKicker: KickerInfo | null = null;
  kickers: KickerInfo[] = [];

  constructor(
    private camera: THREE.PerspectiveCamera,
    /** Height of the ground below a point, or null if none. */
    private groundAt: (p: THREE.Vector3) => number | null,
  ) {}

  reset() {
    this.started = false;
    this.w = { approach: 0, air: 0, rail: 0, pipe: 0 };
  }

  update(dt: number, rider: Rider) {
    const k = (rate: number) => 1 - Math.exp(-rate * dt);
    const speed = rider.speed;
    const s01 = Math.min(1, speed / 30);
    const ease = s01 * s01 * (3 - 2 * s01);
    const pos = rider.renderPosition;
    const state = rider.state;

    // ---- direction the camera looks along
    const flat = rider.velocity.clone().setY(0);
    let target = flat.lengthSq() > 9 ? flat.normalize() : rider.heading;
    if (rider.pipeDir) target = rider.pipeDir;
    const railDir = rider.grindDir;
    if (railDir) target = railDir.clone().setY(0).normalize();
    // In the air the camera holds the takeoff direction, so spins and flips
    // never swing it round to a backwards view.
    const dirRate = state === 'air' && !rider.pipeDir ? 0 : state === 'grind' ? 4 : state === 'ride' ? 2 : 1.2;
    this.dir.lerp(target, k(dirRate)).normalize();
    const right = new THREE.Vector3(-this.dir.z, 0, this.dir.x);

    // ---- shot weights
    const kick = state === 'ride' ? this.findApproach(rider) : null;
    if (kick && kick !== this.approachKicker) {
      // Pick the side the camera is already on, so it slides rather than crosses.
      const sideNow = Math.sign(this.pos.clone().sub(pos).dot(right)) || 1;
      this.approachSide = sideNow;
    }
    if (kick) this.approachKicker = kick;
    const want = {
      approach: kick ? 1 : 0,
      air: state === 'air' && !rider.pipeDir && rider.airTime > 0.12 ? 1 : 0,
      rail: state === 'grind' ? 1 : 0,
      pipe: rider.pipeDir ? 1 : 0,
    };
    this.w.approach += (want.approach - this.w.approach) * k(want.approach ? 2.2 : 2.8);
    this.w.air += (want.air - this.w.air) * k(want.air ? 2.5 : 2);
    this.w.rail += (want.rail - this.w.rail) * k(want.rail ? 4 : 2.5);
    this.w.pipe += (want.pipe - this.w.pipe) * k(2.5);

    // ---- follow shot
    const dist = THREE.MathUtils.lerp(2.7, 6.0, ease);
    const height = THREE.MathUtils.lerp(1.2, 1.95, ease);
    const goal = pos.clone().addScaledVector(this.dir, -dist);
    goal.y += height;
    const lookGoal = pos.clone().addScaledVector(this.dir, THREE.MathUtils.lerp(2.2, 5, ease)).add(new THREE.Vector3(0, 0.75, 0));
    let fov = THREE.MathUtils.lerp(56, 80, Math.pow(s01, 1.5));

    // ---- approach: low side angle beside the kicker, looking up at the rider
    if (this.w.approach > 0.001 && this.approachKicker) {
      const kc = this.approachKicker;
      const along = kc.lip.clone().sub(kc.start).setY(0).normalize();
      const kRight = new THREE.Vector3(-along.z, 0, along.x);
      const p = kc.lip.clone().addScaledVector(along, -3).addScaledVector(kRight, this.approachSide * (kc.halfWidth + 3.5));
      const gy = this.groundAt(p);
      p.y = (gy ?? kc.start.y) + 0.45;
      const l = pos.clone().add(new THREE.Vector3(0, 0.5, 0));
      goal.lerp(p, this.w.approach);
      lookGoal.lerp(l, this.w.approach);
      fov = THREE.MathUtils.lerp(fov, 62, this.w.approach);
    }

    // ---- air: behind and above, looking forward and down at the landing
    if (this.w.air > 0.001) {
      const p = pos.clone().addScaledVector(this.dir, -4.6).add(new THREE.Vector3(0, 2.4, 0)).addScaledVector(right, 0.8);
      const l = pos.clone().addScaledVector(this.dir, 4).add(new THREE.Vector3(0, -0.8, 0));
      goal.lerp(p, this.w.air);
      lookGoal.lerp(l, this.w.air);
      fov = THREE.MathUtils.lerp(fov, 66, this.w.air);
    }

    // ---- rail: low and tight, board in the foreground, looking down the rail
    if (this.w.rail > 0.001) {
      const p = pos.clone().addScaledVector(this.dir, -2.6).addScaledVector(right, 0.9).add(new THREE.Vector3(0, -0.35, 0));
      const l = pos.clone().addScaledVector(this.dir, 3).add(new THREE.Vector3(0, 0.1, 0));
      goal.lerp(p, this.w.rail);
      lookGoal.lerp(l, this.w.rail);
      fov = THREE.MathUtils.lerp(fov, 50, this.w.rail);
    }

    // ---- pipe: up and back, looking down the pipe at the rider
    if (this.w.pipe > 0.001 && rider.pipeDir) {
      const p = pos.clone().addScaledVector(rider.pipeDir, -7.5).add(new THREE.Vector3(0, 3.4, 0));
      const l = pos.clone().addScaledVector(rider.pipeDir, 2).add(new THREE.Vector3(0, 0.6, 0));
      goal.lerp(p, this.w.pipe);
      lookGoal.lerp(l, this.w.pipe);
      fov = THREE.MathUtils.lerp(fov, 64, this.w.pipe);
    }

    // Never dip into the snow.
    const g = this.groundAt(goal);
    if (g !== null) goal.y = Math.max(goal.y, g + 0.35);

    if (!this.started) {
      this.pos.copy(goal);
      this.look.copy(lookGoal);
      this.started = true;
    } else {
      const cine = Math.max(this.w.approach, this.w.air, this.w.rail);
      const kx = k(cine > 0.05 ? 3.5 : 5);
      const ky = k(state === 'ride' ? 4 : 3);
      this.pos.x += (goal.x - this.pos.x) * kx;
      this.pos.z += (goal.z - this.pos.z) * kx;
      this.pos.y += (goal.y - this.pos.y) * ky;
      if (g !== null) this.pos.y = Math.max(this.pos.y, g + 0.3);
      this.look.lerp(lookGoal, k(8));
    }

    this.camera.position.copy(this.pos);
    this.camera.lookAt(this.look);
    // Slight bank with the carve.
    this.roll += ((state === 'ride' ? -rider.edge * 0.06 : 0) - this.roll) * k(4);
    this.camera.rotateZ(this.roll);
    const shake = Math.max(0, s01 - 0.7) * 0.012 * (state === 'ride' ? 1 : 0.3);
    if (shake > 0) {
      const t = performance.now() * 0.001;
      this.camera.rotateX(Math.sin(t * 37) * shake);
      this.camera.rotateY(Math.sin(t * 29 + 1) * shake);
    }

    if (Math.abs(this.camera.fov - fov) > 0.05) {
      this.camera.fov += (fov - this.camera.fov) * k(2.5);
      this.camera.updateProjectionMatrix();
    }
  }

  /** A kicker you're lined up on and closing in on (3–30 m out), if any. */
  private findApproach(rider: Rider): KickerInfo | null {
    if (rider.speed < 6) return null;
    const vel = rider.velocity.clone().setY(0).normalize();
    for (const kc of this.kickers) {
      const along = kc.lip.clone().sub(kc.start).setY(0);
      const len = along.length();
      along.divideScalar(len);
      if (vel.dot(along) < 0.8) continue;
      const rel = rider.position.clone().sub(kc.start).setY(0);
      const ahead = -rel.dot(along); // metres before the kicker starts
      const lateral = Math.abs(rel.dot(new THREE.Vector3(-along.z, 0, along.x)));
      if (lateral > kc.halfWidth + 1) continue;
      if (ahead < 30 && ahead > -len + 0.5) return kc;
    }
    return null;
  }

  get lookTarget() {
    return this.look;
  }
}
