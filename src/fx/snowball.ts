import * as THREE from 'three';
import { WIPEOUT as W } from '../rider/wipeout';
import { CRUMBS } from './snowTrail';

const smooth = THREE.MathUtils.smoothstep;
const up = new THREE.Vector3(0, 1, 0);
/** A single rolling skin. Its contact patch feeds the whole radius, so
 * fresh snow never turns into knobs or a second crust on top of the ball. */
export class Snowball extends THREE.Group {
  private readonly core = new THREE.Mesh(new THREE.SphereGeometry(1, 80, 56),
    new THREE.MeshStandardMaterial({ color: 0xf2f7ff, emissive: 0x252e3b, roughness: 1, envMapIntensity: 0.32 }));
  private readonly pressure = new THREE.Group();
  private readonly point = new THREE.Vector3();
  private readonly inverse = new THREE.Quaternion();
  private readonly turn = new THREE.Quaternion();
  private rolled = 0;
  private last = 0;
  gathered = 0;
  width = 0;

  /** `snow`: the run's own snow normal map, for the same crumbs on the ball. */
  constructor(snow?: THREE.Texture) {
    super();
    if (snow) this.core.material.onBeforeCompile = (shader) => {
      shader.uniforms.crumbs = { value: snow };
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vShell;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvShell = position;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\nvarying vec3 vShell;\n${CRUMBS}`)
        // From the side the surface faces, so nothing stretches.
        .replace('#include <color_fragment>', `#include <color_fragment>
        vec3 face = pow(abs(normalize(vShell)), vec3(4.0));
        vec2 crumb = (crumbAt(vShell.yz * 0.23) * face.x + crumbAt(vShell.zx * 0.23 + 0.31) * face.y + crumbAt(vShell.xy * 0.23 + 0.67) * face.z) / (face.x + face.y + face.z);
        diffuseColor.rgb *= 1.0 + crumb.x * 0.82;`)
        .replace('#include <normal_fragment_maps>', 'normal = normalize(normal - vec3(crumb, 0.0) * 0.67);');
    };
    // A little compaction on the first axis makes the roll readable in
    // silhouette. The grain is the terrain's own, with no added layers.
    // Broad, shallow packing ridges in the one continuous surface.
    // Sample by direction to keep the seam and the poles closed.
    const geo = this.core.geometry, pos = geo.getAttribute('position');
    // Overlapping drifts in direction space. Sample once at construction,
    // with a private sequence so powder never changes the game's random stream.
    let seed = 71;
    const rand = () => ((seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296);
    const banks = Array.from({ length: 220 }, (_, i) => {
      const y = rand() * 2 - 1, a = rand() * Math.PI * 2, r = Math.sqrt(1 - y * y);
      const broad = i < 37, width = broad ? 0.045 + rand() * 0.084 : 0.009 + rand() * 0.024;
      return { x: Math.cos(a) * r, y, z: Math.sin(a) * r, width, rise: (0.5 + rand() * 0.5) * (broad ? 0.10 : 0.047) };
    });
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      let drift = 0;
      for (const b of banks) {
        const d = (1 - x * b.x - y * b.y - z * b.z) / b.width;
        if (d < 1) drift += b.rise * (1 - d) ** 2;
      }
      const r = 0.967 + 0.142 * Math.tanh(drift * 7.4)
        + 0.009 * Math.sin(19 * y + 7 * z) * Math.cos(15 * x - 8 * y);
      pos.setXYZ(i, r * x, r * y, r * z);
    }
    geo.computeVertexNormals();
    this.core.scale.set(0.994, 0.974, 1.014);
    this.pressure.add(this.core);
    this.add(this.pressure);
    this.visible = false;
    this.core.castShadow = this.core.receiveShadow = true;
  }

  update(t: number, angle: number, at: THREE.Vector3, n: THREE.Vector3, axis: THREE.Vector3, _velocity: THREE.Vector3, onSnow = true, softness = 1, size = 1) {
    if (!t || t < this.last) {
      this.gathered = this.width = this.last = this.rolled = 0;
      this.core.quaternion.identity();
    }
    const elapsed = Math.max(0, Math.min(t, W.burst) - Math.max(W.gather, this.last));
    const delta = angle - this.rolled;
    this.last = t;
    this.rolled = angle;
    if (onSnow && elapsed > 0) {
      // A metre of travel supplies a finite amount. Limit the packing rate
      // then keep the packed volume rolling until the pressure releases.
      const distance = Math.abs(delta) * W.radius;
      // Compact snow leaves a smaller shell. Loose drifts gather around
      // the rider sooner for the same supported distance.
      const pickup = elapsed * (0.72 + 0.28 * softness) * Math.min(1, 1.25 * distance / (distance + 5 * elapsed));
      this.gathered = Math.min(1, this.gathered + pickup / (W.full - W.gather));
    }
    this.visible = onSnow && this.gathered > 0 && t < W.crest;
    if (!this.visible) { this.width = 0; return; }
    this.position.copy(at);
    this.quaternion.setFromUnitVectors(up, n);
    this.inverse.copy(this.quaternion).invert();
    this.core.quaternion.premultiply(this.turn.setFromAxisAngle(this.point.copy(axis).applyQuaternion(this.inverse), delta));
    const u = this.gathered, release = smooth(t, W.burst, W.crest);
    const radius = W.radius * size * u * (1.11 - 0.11 * u);
    // Pick up a low wave from the trench. Compact it round as it rolls
    // over the shoulders, then let the bottom fall away into the powder.
    const height = radius * (0.54 + 0.46 * smooth(u, 0.04, 0.74)) * (1 - release);
    this.width = radius * (1 - release * release);
    this.pressure.position.y = height * 0.96;
    this.pressure.scale.set(this.width, height, this.width);
  }

}
