import * as THREE from 'three';

/** Seen from its good side and turned to the other: outfits at chest height, boards from above. */
const VIEW = {
  outfit: { near: 3.2, up: 0.45, aim: -0.04 },
  board: { near: 2.75, up: 1.75, aim: -0.35 },
};
const FRONT = 0.62;

/** The shop's camera: rounds Hunter on the snow in the part of the screen the sheet leaves free. */
export class ShopView {
  slot: keyof typeof VIEW = 'outfit';
  /** Pixels on the right that the sheet covers. */
  private covered = 0;
  /** Pixels at the bottom that it covers instead, on a phone held upright. */
  private low = 0;
  /** Pixels on the left that a notch takes. */
  private notch = 0;
  private yaw = FRONT;
  private goal = FRONT;
  private near = VIEW.outfit.near;
  private up = VIEW.outfit.up;
  private aim = VIEW.outfit.aim;
  private readonly from = new THREE.Vector3();
  private readonly to = new THREE.Vector3();

  constructor(private readonly camera: THREE.PerspectiveCamera, private readonly sheet: HTMLElement, private readonly still: () => boolean) {
    addEventListener('resize', () => this.measure());
  }

  private measure() {
    const across = this.sheet.offsetWidth >= innerWidth;
    this.covered = across ? 0 : this.sheet.offsetWidth;
    this.low = across ? this.sheet.offsetHeight : 0;
    this.notch = parseFloat(getComputedStyle(this.sheet).getPropertyValue('scroll-margin-left')) || 0;
  }

  open() {
    this.measure();
    this.goal = FRONT;
    this.yaw = FRONT - 0.7;
    this.jump();
  }

  turn() { this.goal += Math.PI; }

  drag(px: number) {
    this.goal -= px * 0.011;
    this.yaw -= px * 0.011;
  }

  /** `up` is the snow's normal, so the camera stays over it on the uphill side too. */
  update(dt: number, rider: THREE.Vector3, up: THREE.Vector3) {
    const k = this.still() ? 1 : 1 - Math.exp(-dt * 6), v = VIEW[this.slot];
    this.yaw += (this.goal - this.yaw) * k;
    this.near += (v.near - this.near) * k;
    this.up += (v.up - this.up) * k;
    this.aim += (v.aim - this.aim) * k;
    const w = innerWidth, h = innerHeight, free = w - this.covered - this.notch;
    // The whole board has to fit across the free part too.
    const near = this.near * Math.max(1, (h * 1.02) / free, this.low && (h * 1.02) / (h - this.low));
    this.from.set(Math.sin(this.yaw), 0, Math.cos(this.yaw)).addScaledVector(up, -up.x * Math.sin(this.yaw) - up.z * Math.cos(this.yaw)).normalize().multiplyScalar(near).addScaledVector(up, this.up);
    this.camera.position.copy(rider).add(this.from);
    this.camera.lookAt(this.to.copy(rider).addScaledVector(up, this.aim));
    if (this.camera.fov !== 42) this.camera.fov = 42;
    this.camera.setViewOffset(w, h, (this.covered - this.notch) / 2, this.low / 2, w, h);
  }

  close() { this.camera.clearViewOffset(); }

  private jump() {
    const v = VIEW[this.slot];
    this.near = v.near; this.up = v.up; this.aim = v.aim;
  }
}
