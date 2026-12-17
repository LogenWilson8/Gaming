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
  private approachHold = 0;
  private offset = new THREE.Vector3();
  private lookOff = new THREE.Vector3();
  kickers: KickerInfo[] = [];

  constructor(
    private camera: THREE.PerspectiveCamera,
    /** Height of the ground below a point, or null if none. */
    private groundAt: (p: THREE.Vector3) => number | null,
  ) {}

  reset() {
    this.started = false;
    this.w = { approach: 0, air: 0, rail: 0, pipe: 0 };
    this.approachKicker = null;
  }

  update(dt: number, rider: Rider) {
    const k = (rate: number) => 1 - Math.exp(-rate * dt);
    const speed = rider.speed;
    // Stay tight on the rider at normal speeds; only pull out once you're
    // really flying (from ~25 km/h up to ~100 km/h).
    const s01 = THREE.MathUtils.clamp((speed - 7) / 21, 0, 1);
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
    const dirRate = state === 'air' && !rider.pipeDir ? 0 : state === 'grind' ? 4 : state === 'ride' ? 2.2 : 1.2;
    this.dir.lerp(target, k(dirRate)).normalize();
    const right = new THREE.Vector3(-this.dir.z, 0, this.dir.x);

    // ---- shot weights (with hysteresis so shots don't flicker on and off)
    const kick = state === 'ride' ? this.findApproach(rider) : null;
    if (kick && !this.approachKicker) {
      // Pick the side the camera is already leaning to, so it slides rather than crosses.
      this.approachSide = Math.sign(this.offset.dot(right)) || 1;
    }
    if (kick) this.approachHold = 0.35;
    else this.approachHold = Math.max(0, this.approachHold - dt);
    this.approachKicker = kick ?? (this.approachHold > 0 ? this.approachKicker : null);
    if (state === 'air') this.approachKicker = null;
    const want = {
      approach: this.approachKicker ? 1 : 0,
      air: state === 'air' && !rider.pipeDir && rider.airTime > 0.1 ? 1 : 0,
      rail: state === 'grind' ? 1 : 0,
      pipe: rider.pipeDir ? 1 : 0,
    };
    this.w.approach += (want.approach - this.w.approach) * k(want.approach ? 2 : 3);
    this.w.air += (want.air - this.w.air) * k(want.air ? 2.2 : 1.6);
    this.w.rail += (want.rail - this.w.rail) * k(want.rail ? 4 : 2.5);
    this.w.pipe += (want.pipe - this.w.pipe) * k(2.5);

    // All shots are offsets from the rider, so blending between them is a
    // smooth glide instead of a swing across the world.
    // ---- follow: close and low, pulling back as speed builds
    const dist = THREE.MathUtils.lerp(1.9, 6.2, ease);
    const height = THREE.MathUtils.lerp(0.95, 1.9, ease);
    const off = new THREE.Vector3().addScaledVector(this.dir, -dist).setY(height);
    const look = this.dir.clone().multiplyScalar(THREE.MathUtils.lerp(1.6, 4.5, ease)).setY(0.75);
    let fov = THREE.MathUtils.lerp(58, 80, Math.pow(s01, 1.5));

    const blend = (w: number, o: THREE.Vector3, l: THREE.Vector3, f: number) => {
      if (w <= 0.001) return;
      off.lerp(o, w);
      look.lerp(l, w);
      fov = THREE.MathUtils.lerp(fov, f, w);
    };
    // Approach: low beside and a little behind, looking up at the rider.
    blend(
      this.w.approach,
      new THREE.Vector3().addScaledVector(this.dir, -2.6).addScaledVector(right, this.approachSide * 2.6).setY(0.3),
      this.dir.clone().multiplyScalar(3.2).setY(1.3),
      66,
    );
    // Air: behind and a bit above, looking forward and down at the landing.
    blend(
      this.w.air,
      new THREE.Vector3().addScaledVector(this.dir, -4).addScaledVector(right, 0.6).setY(1.8),
      this.dir.clone().multiplyScalar(3.5).setY(-0.4),
      66,
    );
    // Rail: low and tight, board in the foreground, looking down the rail.
    blend(
      this.w.rail,
      new THREE.Vector3().addScaledVector(this.dir, -2.3).addScaledVector(right, 0.8).setY(-0.3),
      this.dir.clone().multiplyScalar(3).setY(0.1),
      52,
    );
    // Pipe: up and back, looking down the pipe at the rider.
    if (rider.pipeDir)
      blend(
        this.w.pipe,
        new THREE.Vector3().addScaledVector(rider.pipeDir, -7).setY(3.2),
        rider.pipeDir.clone().multiplyScalar(2).setY(0.6),
        64,
      );

    if (!this.started) {
      this.offset.copy(off);
      this.lookOff.copy(look);
      this.started = true;
    } else {
      // Smooth the offset, not the world position: no lag at speed, and
      // vertical moves (pops, lips, landings) don't jerk the frame.
      this.offset.lerp(off, k(5));
      this.lookOff.lerp(look, k(7));
    }
    this.pos.copy(pos).add(this.offset);
    const g = this.groundAt(this.pos);
    if (g !== null) this.pos.y = Math.max(this.pos.y, g + 0.3);
    this.look.copy(pos).add(this.lookOff);

    this.camera.position.copy(this.pos);
    this.camera.lookAt(this.look);
    // Slight bank with the carve.
    this.roll += ((state === 'ride' ? -rider.edge * 0.06 : 0) - this.roll) * k(4);
    this.camera.rotateZ(this.roll);
    const shake = Math.max(0, s01 - 0.75) * 0.012 * (state === 'ride' ? 1 : 0.3);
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
      if (ahead < 20 && ahead > -len + 0.5) return kc;
    }
    return null;
  }

  get lookTarget() {
    return this.look;
  }
}
