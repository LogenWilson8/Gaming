import * as THREE from 'three';
import { WIPEOUT as W } from '../rider/wipeout';
import { BILLOW, type SnowSpray } from './snowTrail';

/** Most of each kind of snow a full brake throws in a second, by graphics quality (low, medium, high). */
export const BRAKE = {
  touch: { puff: [26, 50, 62], clump: [24, 42, 56], flake: [40, 80, 110] },
  desktop: { puff: [36, 72, 100], clump: [50, 90, 140], flake: [90, 175, 320] },
};

/** Powder on shell breakout and board slap. */
export class WipeoutSnow {
  private readonly point = new THREE.Vector3();
  private readonly direction = new THREE.Vector3();
  private readonly side = new THREE.Vector3();
  private readonly forward = new THREE.Vector3();
  private readonly drift = new THREE.Vector3();
  private readonly length = new THREE.Vector3();
  /** Parts of a grain left over from the last frame. */
  private coarse = 0;
  private fine = 0;
  private curl = 0;
  private peel = 0;
  private puffs = 0;
  private clumps = 0;
  private flakes = 0;
  /** Which edge of the furrow throws the next grain. */
  private turn = 1;

  constructor(private spray: SnowSpray, private mobile: boolean) {}

  private basis(n: THREE.Vector3) {
    this.side.set(n.y, -n.x, 0).normalize();
    this.forward.crossVectors(this.side, n);
  }

  /** A body slapping flat: low jets out to all sides, coarse first, with the powder hanging over them. */
  slam(at: THREE.Vector3, n: THREE.Vector3, strength: number, velocity: THREE.Vector3) {
    this.basis(n);
    this.drift.copy(velocity).multiplyScalar(0.55);
    const each = Math.round((this.mobile ? 2 : 3) + strength * (this.mobile ? 3 : 8));
    for (let i = 0; i < 8; i++) {
      const a = i * Math.PI / 4;
      this.direction.copy(this.side).multiplyScalar(Math.cos(a)).addScaledVector(this.forward, Math.sin(a));
      this.point.copy(at).addScaledVector(this.direction, 0.38);
      this.direction.addScaledVector(n, 0.12);
      this.spray.emit(each, this.point, this.direction, 1.6 + strength * 2.6, i & 1 ? 0.5 : 0.1, this.drift);
    }
  }

  /**
   * The loaded edge of a carving or skidding board: a coarse sheet off the edge and fine powder trailing behind it.
   * `amount` 1 throws 480 grains a second, `powder` is the share of them that is fine.
   */
  edge(amount: number, powder: number, dt: number, at: THREE.Vector3, out: THREE.Vector3, board: THREE.Vector3, speed: number, velocity: THREE.Vector3, carving = false) {
    // The coarse sheet carries some powder of its own, so less is left for the fine layer.
    const own = 0.22, layer = (powder - own) / (1 - own);
    this.coarse += amount * 480 * (1 - layer) * dt;
    // Turn part of the same particle budget into a rolling crest. Fast
    // grains lead it, then the low, sunlit billows rise behind the edge.
    const loft = carving ? Math.min(this.mobile ? 44 : 60, 140 * layer) : 0;
    this.fine += amount * (480 * layer - loft) * dt;
    this.curl += amount * loft * dt;
    const rolls = Math.floor(this.curl);
    this.curl -= rolls;
    if (rolls) {
      this.drift.copy(velocity).multiplyScalar(0.56);
      this.point.copy(at).addScaledVector(board, -0.38);
      this.length.copy(board).multiplyScalar(0.56);
      this.spray.billow(BILLOW.puff, rolls, this.point, out, 1.45 + speed * 0.12, 1.4 + powder, 0.64 + powder * 0.54, this.drift, this.length);
    }
    const coarse = Math.floor(this.coarse), fine = Math.floor(this.fine);
    this.coarse -= coarse;
    this.fine -= fine;
    if (coarse > 0) this.spray.emit(coarse, at, out, 2 + speed * 0.25, own, undefined, board);
    if (fine > 0) {
      // Fine snow is dragged along for a moment, so it hangs low behind the edge.
      this.drift.copy(velocity).multiplyScalar(0.15);
      this.spray.emit(fine, at, out, 0.8 + speed * 0.07, 1, this.drift, board);
    }
  }

  /**
   * A braking board pushing a low, rolling cloud of powder ahead of its edge, with lumps and light flakes in it.
   * `load` is how hard it brakes, `slide` how much it also slips sideways and `bed` how deep the loose snow is (m).
   * `edge` lies along the board. Returns how strong the cloud is, 0..1.
   */
  brake(load: number, slide: number, bed: number, dt: number, quality: number, at: THREE.Vector3, n: THREE.Vector3, edge: THREE.Vector3, velocity: THREE.Vector3) {
    const speed = velocity.length(), deep = Math.min(1, bed / 0.24);
    const force = load * THREE.MathUtils.smoothstep(speed, 1, 14) * (0.8 + 0.2 * slide);
    if (force < 0.03) return 0;
    const most = this.mobile ? BRAKE.touch : BRAKE.desktop, much = 0.7 + 0.3 * deep;
    // Slower braking throws smaller puffs, not only fewer.
    this.puffs += Math.min(1, force * 1.5) * much * most.puff[quality] * dt;
    this.clumps += force * much * most.clump[quality] * dt;
    this.flakes += force * most.flake[quality] * dt;
    const puffs = Math.floor(this.puffs), clumps = Math.floor(this.clumps), flakes = Math.floor(this.flakes);
    this.puffs -= puffs;
    this.clumps -= clumps;
    this.flakes -= flakes;
    this.direction.copy(velocity).addScaledVector(n, -velocity.dot(n)).normalize();
    this.point.copy(at).addScaledVector(this.direction, 0.12).addScaledVector(n, bed * 0.7);
    this.drift.copy(velocity).multiplyScalar(0.93);
    this.spray.billow(BILLOW.puff, puffs, this.point, this.direction, 1.5, 0.45 + force * (0.65 + 0.2 * deep), (0.45 + 0.85 * force) * (0.88 + 0.32 * deep), this.drift, edge);
    this.spray.billow(BILLOW.clump, clumps, this.point, this.direction, 2.2, 1 + force * 2, 0.06 + 0.09 * force * much, this.drift, edge);
    this.spray.billow(BILLOW.flake, flakes, this.point, this.direction, 2.5, 1.2 + force * 1.6, 0.03, this.drift, edge);
    return force;
  }

  /**
   * Loose snow rolling off the nose of the board as it ploughs: low sheets off both sides, more to the
   * outside of a loaded turn. `amount` 1 is a full plough, `ahead` and `half` say where the nose is.
   */
  bow(amount: number, dt: number, at: THREE.Vector3, n: THREE.Vector3, travel: THREE.Vector3, ahead: number, half: number, lean: number, velocity: THREE.Vector3) {
    this.peel += amount * (this.mobile ? 46 : 150) * dt;
    const speed = velocity.length();
    this.side.crossVectors(n, travel).normalize();
    this.drift.copy(velocity).multiplyScalar(0.45);
    this.length.copy(travel).multiplyScalar(0.28);
    for (; this.peel >= 1; this.peel--) {
      const s = Math.random() * 2 - 1 < lean * 0.7 ? 1 : -1;
      this.point.copy(at).addScaledVector(travel, ahead * 0.6).addScaledVector(this.side, s * half);
      this.direction.copy(this.side).multiplyScalar(s).addScaledVector(travel, 0.25).addScaledVector(n, 0.2);
      this.spray.emit(1, this.point, this.direction, 0.8 + speed * 0.11, 0.45, this.drift, this.length);
    }
  }

  /** A body or a pair of hands ploughing: powder peels out to the sides and falls behind. */
  wake(count: number, at: THREE.Vector3, n: THREE.Vector3, across: THREE.Vector3, velocity: THREE.Vector3, hands: boolean) {
    this.forward.crossVectors(across, n);
    this.drift.copy(velocity).multiplyScalar(0.45);
    for (let i = 0; i < 2; i++) {
      const side = i ? 1 : -1;
      this.point.copy(at).addScaledVector(across, side * 0.26).addScaledVector(this.forward, hands ? 0.6 : 0.35);
      this.direction.copy(across).multiplyScalar(side).addScaledVector(this.forward, -0.35).addScaledVector(n, 0.45).normalize();
      // From along the whole side of the body, or just from the palms.
      this.length.copy(this.forward).multiplyScalar(hands ? 0.08 : 0.42);
      this.spray.emit((count + i) >> 1, this.point, this.direction, 1.4 + velocity.length() * 0.16, 0.4, this.drift, this.length);
    }
  }

  /** The rolling ball shoulders snow aside: loose grains tumble off both edges of the furrow, a little powder hangs behind. */
  roll(count: number, at: THREE.Vector3, n: THREE.Vector3, across: THREE.Vector3, velocity: THREE.Vector3, width: number) {
    this.forward.crossVectors(across, n);
    this.length.copy(this.forward).multiplyScalar(0.3);
    this.drift.copy(velocity).multiplyScalar(0.3);
    for (let i = 0; i < count; i++) {
      this.turn = -this.turn;
      this.point.copy(at).addScaledVector(across, this.turn * width * 0.5).addScaledVector(this.forward, 0.1);
      this.direction.copy(across).multiplyScalar(this.turn).addScaledVector(n, 0.25);
      this.spray.emit(1, this.point, this.direction, 1.2 + velocity.length() * 0.09, 0.4, this.drift, this.length);
    }
  }

  /** Both palms hit the snow: two short jets thrown ahead and out. */
  hands(at: THREE.Vector3, n: THREE.Vector3, across: THREE.Vector3, velocity: THREE.Vector3) {
    this.forward.crossVectors(across, n);
    this.drift.copy(velocity).multiplyScalar(0.7);
    for (let i = 0; i < 2; i++) {
      const side = i ? 1 : -1;
      this.point.copy(at).addScaledVector(across, side * 0.26).addScaledVector(this.forward, 0.75);
      this.direction.copy(this.forward).addScaledVector(across, side * 0.6).addScaledVector(n, 0.3).normalize();
      this.spray.emit(this.mobile ? 7 : 14, this.point, this.direction, 2.4, 0.3, this.drift);
    }
  }

  /** lip: off a kicker, the whole shell goes at once and the powder falls behind the rider. */
  burst(at: THREE.Vector3, n: THREE.Vector3, slap: boolean, velocity: THREE.Vector3, lip = false) {
    this.drift.copy(velocity).multiplyScalar(lip ? W.lipCarry : W.powderCarry);
    this.basis(n);
    for (let i = 0; i < 12; i++) {
      const a = i * Math.PI / 6;
      this.direction.copy(this.side).multiplyScalar(Math.cos(a)).addScaledVector(this.forward, Math.sin(a));
      this.point.copy(at).addScaledVector(this.direction, slap ? 0.24 : 0.52);
      this.direction.addScaledVector(n, slap ? 0.05 : 0.45);
      // Coarse chunks fly on, the fine half slows and hangs: two layers from one ring.
      const fine = (i & 1) === 1, mist = slap ? 0.38 : 0.18;
      this.spray.emit(this.mobile ? 3 : 6, this.point, this.direction, (slap ? W.slapSpeed : W.burstSpeed) * (fine ? 0.8 : 1.12), mist * (fine ? 1.7 : 0.3), this.drift);
      if (!lip) continue;
      // A second ring at the height the ball's middle was.
      this.point.addScaledVector(this.direction, 0.4).addScaledVector(n, W.radius * 0.9);
      this.spray.emit(this.mobile ? 3 : 6, this.point, this.direction, W.burstSpeed, 0.45, this.drift);
    }
  }
}
