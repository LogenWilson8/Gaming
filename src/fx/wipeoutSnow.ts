import * as THREE from 'three';
import { WIPEOUT as W } from '../rider/wipeout';
import type { SnowSpray } from './snowTrail';

const smooth = THREE.MathUtils.smoothstep;
const up = new THREE.Vector3(0, 1, 0);

// Feathered blue depression, bright irregular rim and a soft outer edge.
function crater() {
  const geo = new THREE.RingGeometry(0, 1, 48, 12).rotateX(-Math.PI / 2);
  const p = geo.getAttribute('position');
  const rgba = new THREE.BufferAttribute(new Float32Array(p.count * 4), 4);
  const shade = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i), r = Math.hypot(x, z);
    const a = Math.atan2(z, x);
    const edge = 1 + 0.035 * Math.sin(5 * a) + 0.022 * Math.cos(8 * a);
    const lip = Math.exp(-75 * (r - 0.74) ** 2);
    p.setXYZ(i, edge * x, 0.018 + lip * (0.046 + 0.014 * Math.sin(3 * a)), edge * z);
    const fade = smooth(r, 0.18, 0.78);
    shade.setRGB(0.17 + 0.81 * fade, 0.39 + 0.61 * fade, 0.66 + 0.34 * fade);
    rgba.setXYZW(i, shade.r, shade.g, shade.b, (0.46 + lip * 0.29) * (1 - smooth(r, 0.71, 1)));
  }
  geo.setAttribute('color', rgba);
  return geo;
}

export class WipeoutSnow {
  readonly mesh = new THREE.Mesh(crater(), new THREE.MeshBasicMaterial({
    vertexColors: true, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1,
  }));
  private readonly point = new THREE.Vector3();
  private readonly direction = new THREE.Vector3();
  private readonly side = new THREE.Vector3();
  private readonly forward = new THREE.Vector3();
  private readonly drift = new THREE.Vector3();
  private carry = 0;

  constructor(private spray: SnowSpray, private mobile: boolean) {
    this.mesh.visible = false;
  }

  private basis(n: THREE.Vector3) {
    this.side.set(n.y, -n.x, 0).normalize();
    this.forward.crossVectors(this.side, n);
  }

  burst(at: THREE.Vector3, n: THREE.Vector3, slap: boolean, velocity: THREE.Vector3) {
    this.drift.copy(velocity).multiplyScalar(W.powderCarry);
    this.basis(n);
    for (let i = 0; i < 12; i++) {
      const a = i * Math.PI / 6;
      this.direction.copy(this.side).multiplyScalar(Math.cos(a)).addScaledVector(this.forward, Math.sin(a));
      this.point.copy(at).addScaledVector(this.direction, slap ? 0.24 : 0.52);
      this.direction.addScaledVector(n, slap ? 0.05 : 0.45);
      this.spray.emit(this.mobile ? 3 : 6, this.point, this.direction, slap ? W.slapSpeed : W.burstSpeed, slap ? 0.38 : 0.18, this.drift);
    }
  }

  update(t: number, dt: number, at: THREE.Vector3, n: THREE.Vector3, velocity: THREE.Vector3) {
    const m = this.mesh;
    m.visible = t > 0 && t < W.slap;
    if (!m.visible) { this.carry = 0; return; }
    const pull = smooth(t, W.plunge, W.submerged);
    const swell = smooth(t, W.swell, W.breach) - smooth(t, W.breach, W.crest);
    const release = smooth(t, W.breach, W.slap);
    const radius = 1.08 - 0.46 * pull + 0.2 * swell + 0.62 * release;
    m.position.copy(at);
    m.quaternion.setFromUnitVectors(up, n);
    m.rotateY(t * W.swirlRate * 0.1);
    m.scale.set(radius, 1 + swell * W.swellHeight / 0.09, radius);
    m.material.opacity = smooth(t, 0, W.plunge) * (1 - release);
    if (t >= W.burst) return;
    this.drift.copy(velocity).multiplyScalar(W.powderCarry);
    this.basis(n);
    this.carry += dt * W.puffRate * (1 + 1.6 * (1 - pull) + 1.2 * swell);
    const angle = t * W.swirlRate;
    while (this.carry >= 1) {
      this.carry--;
      const a = angle + Math.floor(this.carry) * Math.PI;
      const x = Math.cos(a), z = Math.sin(a);
      this.point.copy(at).addScaledVector(this.side, x * radius * 0.62).addScaledVector(this.forward, z * radius * 0.62);
      this.direction.copy(this.side).multiplyScalar(-z - x * 0.6).addScaledVector(this.forward, x - z * 0.6).addScaledVector(n, 0.5);
      this.spray.emit(this.mobile ? 1 : 2, this.point, this.direction, 2.1 - 1.5 * pull + swell, 0.55, this.drift);
    }
  }
}
