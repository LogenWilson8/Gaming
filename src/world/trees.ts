import * as THREE from 'three';
import { mulberry32 } from './noise';
import { boughSkin } from './surfaces';

type Rand = () => number;
export const SHADOW_LAYER = 1;
const TAU = 2 * Math.PI;
const phone = matchMedia('(pointer: coarse)').matches;

// Width, taper, branch habit and snow retention vary independently of instance scale.
const species = [
  { height: 12.7, spread: 2.01, taper: 0.81, fall: 0.55, load: 0.49, bend: 0.14 }, // spruce
  { height: 10.1, spread: 2.68, taper: 0.64, fall: 0.31, load: 0.61, bend: 0.22 }, // fir
  { height: 6.7, spread: 1.52, taper: 1.08, fall: 0.22, load: 0.28, bend: 0.12 }, // young
  { height: 8.9, spread: 1.84, taper: 0.74, fall: 0.68, load: 0.92, bend: 1.03 }, // rime
];

class BarkMesh {
  pos: number[] = [];
  rgb: number[] = [];
  uv: number[] = [];
  idx: number[] = [];
  color = new THREE.Color();
  add(x: number, y: number, z: number, u: number, v: number, shade: number, tint = 0xffffff) {
    const c = this.color.setHex(tint);
    this.rgb.push(shade * c.r, shade * c.g, shade * c.b);
    this.uv.push(u, v);
    return this.pos.push(x, y, z) / 3 - 1;
  }
  finish() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.rgb, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setIndex(this.idx);
    g.computeVertexNormals();
    return g;
  }
}

// One shared atlas. The last quarter is bark, with vertical fissures and a
// split seam on the back. The lower flutes flare out just under the snow.
export function bole(radius: number, height: number, base = -height / 2, mesh = new BarkMesh(), sides = phone ? 13 : 23) {
  const rand = mulberry32(70);
  const ribs = Array.from({ length: sides }, () => 0.87 + rand() * 0.13);
  let prev = 0;
  for (const t of sides <= 4 ? [0, 1] : [0, 0.13, 0.39, 0.77, 1]) {
    const first = mesh.pos.length / 3;
    for (let i = 0; i <= sides; i++) {
      const k = i % sides, a = TAU * k / sides + t * 0.18;
      const r = radius * Math.min(1, ribs[k] * (1 - 0.26 * t + 0.066 * Math.sin(k + t * 12)));
      // A slight spiral and irregular longitudinal fluting catch the side light.
      const h = mesh.add(r * Math.cos(a), base + t * height, r * Math.sin(a), 0.756 + 0.238 * i / sides, 0.01 + t * 0.98,
        (0.72 + rand() * 0.36) * (1 - 0.63 * t) * (0.8 + 0.24 * ribs[k]));
      if (i && t) mesh.idx.push(prev + i - 1, h - 1, h, prev + i - 1, h, prev + i);
    }
    prev = first;
  }
  // Close the top, visible where a snapped tree leaves its stump.
  const cap = mesh.add(0, base + height, 0, 0.865, 0.52, 1.45);
  for (let i = 0; i < sides; ++i) mesh.idx.push(cap, prev + i + 1, prev + i);
  return mesh;
}

/** Closed, swept boughs. The crest bulges under a snow load and the thin
 * lower rim curls into the branches. No alpha or leaf planes near the run. */
export function spruce(seed = 45, far = false, shadow = false, kind = 0, trunk = true) {
  const rand = mulberry32(seed), form = species[kind], mesh = new BarkMesh();
  const height = form.height * (0.94 + rand() * 0.12), lean = form.bend * (0.6 + rand() * 0.7);
  const load = form.load + rand() * 0.2 - 0.1, detailed = !phone && !far;
  const stemX = (y: number) => lean * (y / height) ** 3;
  if (trunk) bole(kind === 2 ? 0.14 : 0.236, height * 0.47, -0.55, mesh, far ? 4 : 9);
  // A narrow irregular heart, mostly hidden except between successive whorls.
  const sides = far ? 4 : 7;
  const apex = mesh.add(lean, height, 0, 0.875, 0.94, 0.53, 0x63a690);
  for (let i = 0; i <= sides; i++) {
    const a = TAU * i / sides, r = form.spread * (far ? 0.22 : 0.14);
    const v = mesh.add(Math.cos(a) * r, height * 0.185, Math.sin(a) * r, 0.78 + i / sides * 0.2, 0.11, 0.58, 0x63a690);
    if (i) mesh.idx.push(v - 1, apex, v);
  }

  const levels = shadow ? 6 : far ? 9 : kind === 2 ? 8 : 10;
  let turn = rand() * TAU;
  for (let j = 0; j < levels; j++) {
    const f = j / (levels - 1), n = far ? 4 : Math.round((detailed ? 6.5 : 5.9) - 3.2 * f + rand() * 0.7);
    const y = height * (0.208 + 0.762 * (1 - (1 - f) ** (far ? 1.43 : 1.2))) + (rand() - 0.5) * 0.32;
    turn += 2.4 + rand() * 0.7;
    for (let i = 0; i < n; i++) {
      const a = turn + TAU * (i + 0.38 * rand()) / n, dx = Math.cos(a), dz = Math.sin(a);
      const radius = form.spread * ((far ? 0.22 : 0.166) + 0.85 * (1 - f) ** form.taper);
      const reach = radius * (0.77 + rand() * 0.30) * (1 + 0.1 * Math.sin(a + seed));
      const start = y + (rand() - 0.5) * (0.77 - 0.54 * f);
      const snow = load + (rand() - 0.5) * 0.67 + 0.16 * Math.cos(a);
      const skin = snow > 0.68 ? 0 : snow > 0.3 ? 1 : 2;
      const width = (reach * 0.348 + 0.127) * (0.86 + rand() * 0.28) * (far ? 1.19 : 1);
      const thick = width * (0.32 + 0.49 * Math.max(0, snow)) + 0.06;
      const drop = reach * (form.fall + 0.24 * (rand() - 0.5)) + 0.12 * snow;
      const sweep = (rand() - 0.5) * width * 0.68, twist = (rand() - 0.5) * 0.5;
      const point = (s: number, w: number, h: number, shade: number, tile = skin) => {
        const lateral = w * width + sweep * s * s;
        // Loaded boughs sag at mid-span. The exposed sprays turn up
        // toward the light at their tips, leaving a skirt under each cap.
        const sag = Math.sin(Math.PI * s) * (0.06 - 0.23 * snow);
        const rise = (h + w * twist) * thick + sag + s ** 4 * (0.23 - 0.11 * snow);
        return mesh.add(stemX(start) + s * reach * dx - lateral * dz, start + rise - drop * s ** 1.36,
          s * reach * dz + lateral * dx, (tile + 0.5 + 0.47 * THREE.MathUtils.clamp(w, -1, 1)) / 4, 0.034 + 0.921 * s, shade,
          h < -0.48 ? 0x527d79 : h < 0 ? 0xcccac7 : 0xfffdf9);
      };
      const root = point(0, 0, 0, 0.25);
      const tip = point(1, 0, -0.37, 0.86);
      if (far) {
        const l = point(0.63, -1, -0.49, 0.75), r = point(0.62, 1, -0.53, 0.81);
        const top = point(0.42, 0, 1.3, 1);
        mesh.idx.push(root, top, l, root, r, top, top, tip, l, top, r, tip);
        if (!shadow && j < 3) mesh.idx.push(root, l, tip, root, tip, r);
        continue;
      }
      const around = detailed ? 7 : 5, rings = detailed ? 4 : 2;
      let prev = root;
      for (let k = 0; k < rings; k++) {
        const s = detailed ? [0.24, 0.51, 0.72, 0.89][k] : k ? 0.78 : 0.36;
        const first = mesh.pos.length / 3;
        for (let b = 0; b < around; b++) {
          const angle = b * TAU / around;
          const side = Math.sin(angle), up = Math.cos(angle);
          const extent = (0.86 + 0.2 * Math.sin(Math.PI * s)) * (1 - 0.42 * s * s);
          const w = side * extent * (0.78 + rand() * 0.42);
          const h = up * (up < 0 ? 0.48 : 1) * extent - 0.27 * Math.abs(side) - 0.1 * rand();
          const v = point(s + (rand() - 0.5) * 0.105, w, h, (0.76 + 0.27 * Math.max(0, up)) * (0.7 + 0.47 * s), skin);
          const next = (b + 1) % around;
          if (!k) mesh.idx.push(root, first + next, v);
          else mesh.idx.push(prev + b, prev + next, v, v, prev + next, first + next);
          if (k === rings - 1) mesh.idx.push(v, first + next, tip);
        }
        prev = first;
      }
      // Pendant branchlets break up the outer contour, especially against sky.
      for (const side of [-1, 1]) for (const s of detailed ? [0.36, 0.58, 0.79] : [0.63]) {
        const h = -0.57 - rand() * 0.77;
        const a = point(s - 0.21, 0.32 * side, 0, 0.38, 2);
        const b = point(s, (0.85 + rand() * 0.30) * side, -0.19, 0.94, 2);
        const c = point(s + 0.09 + rand() * 0.07, side * (1.32 - s * 0.32), h - 0.08, 0.92, 2);
        const d = point(s + 0.078, 0.53 * side, -0.39, 0.78, 2);
        if (side > 0) mesh.idx.push(a, b, c, a, c, d);
        else mesh.idx.push(a, c, b, a, d, c);
        // A second, shorter spray shares the outer edge. Keep it out of
        // the distant and shadow meshes, which have no pendant branches.
        const fork = point(s - 0.035, side * (1.29 - s * 0.29), h * 0.84, 0.79, 2);
        if (side > 0) mesh.idx.push(a, fork, b);
        else mesh.idx.push(a, b, fork);
      }
    }
  }
  return mesh.finish();
}

const wind = { value: 0 };
export function crownMaterial() {
  const mat = new THREE.MeshStandardMaterial({ map: boughSkin(), vertexColors: true, roughness: 1, alphaTest: 0.48 });
  mat.onBeforeCompile = shader => {
    shader.uniforms.windTime = wind;
    shader.vertexShader = 'uniform float windTime;\n' + shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      #ifdef USE_INSTANCING
        float flex = step(uv.x, 0.75) * uv.y * uv.y;
        float phase = dot(instanceMatrix[3].xz, vec2(0.17, 0.32)) + position.y * 0.27;
        // Vary individual branch fans by tree while keeping the contact envelope.
        float angle = step(uv.x, 0.75) * 0.13 * sin(position.y * 2.64 + phase);
        angle += flex * 0.021 * sin(phase + windTime * 1.72);
        transformed.xz = mat2(cos(angle), sin(angle), -sin(angle), cos(angle)) * transformed.xz;
      #endif`);
  };
  return mat;
}

/** Ground-following crescent of packed snow, cupped toward each trunk.
 * Samples are visual only. The ring sinks under the existing ground at its edge. */
export class TreeWells {
  private mesh = new BarkMesh();
  private opacity: number[] = [];
  add(x: number, y: number, z: number, scale: number, slopeX = 0, slopeZ = 0) {
    const m = this.mesh, seed = x + z * 2, n = phone ? 12 : 19;
    let prev = 0;
    for (const [r, h, color] of [[0.12, 0.035, 0x646362], [0.36, 0.092, 0xa3a29f], [0.61, 0.133, 0xd1d1cf], [1.16, -0.055, 0xe2e1df]]) {
      const first = m.pos.length / 3;
      for (let i = 0; i < n; i++) {
        const a = TAU * i / n, k = scale * (1 + 0.14 * Math.cos(3 * a + seed) + 0.19 * Math.sin(a + seed));
        const dx = Math.cos(a) * k * r, dz = Math.sin(a) * k * r;
        const v = m.add(x + dx, y + h * k + slopeX * dx + slopeZ * dz, z + dz, 0, 0, 1, color);
        this.opacity.push(r < 0.37 ? 1 : r < 0.7 ? 0.81 : 0);
        const j = (i + 1) % n;
        if (r > 0.12) m.idx.push(prev + i, prev + j, v, v, prev + j, first + j);
      }
      prev = first;
    }
  }
  build() {
    const geo = this.mesh.finish(), rgba = new Float32Array(this.opacity.length * 4);
    for (let i = 0; i < this.opacity.length; ++i) {
      for (let j = 0; j < 3; ++j) rgba[4 * i + j] = this.mesh.rgb[i * 3 + j];
      rgba[4 * i + 3] = this.opacity[i];
    }
    geo.setAttribute('color', new THREE.BufferAttribute(rgba, 4));
    const obj = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({
      vertexColors: true, roughness: 1, transparent: true, depthWrite: false,
    }));
    obj.receiveShadow = true;
    return obj;
  }
}

// Small PC-only releases of snow. No scene lights, timers or physics bodies.
type Foot = { foot: THREE.Vector3; radius: number; low: number; tree?: { broken: boolean } };
export function fallingSnow(parent: THREE.Object3D, feet: Foot[]) {
  const capacity = 48, xyz = new Float32Array(capacity * 3), time = new Float32Array(capacity);
  const g = new THREE.BufferGeometry(), buf = new THREE.BufferAttribute(xyz, 3).setUsage(THREE.DynamicDrawUsage);
  for (let i = 0; i < capacity; i++) xyz[i * 3 + 1] = -10000;
  g.setAttribute('position', buf);
  const drops = new THREE.Points(g, new THREE.PointsMaterial({ size: 0.065, color: 0xe5eefc }));
  drops.frustumCulled = drops.visible = false;
  parent.add(drops);
  const cooldown = new Float32Array(feet.length), rand = mulberry32(723);
  let next = 0, clock = 0;
  return (dt: number, rider: THREE.Vector3) => {
    clock += dt;
    for (let i = 0; i < feet.length; i++) {
      const t = feet[i], p = t.foot, dx = rider.x - p.x, dz = rider.z - p.z;
      if (cooldown[i] > clock || t.tree?.broken || dx * dx + dz * dz > (t.radius + 0.8) ** 2 || Math.abs(rider.y - p.y) > 4) continue;
      cooldown[i] = clock + 6;
      for (let j = 0; j < 12; j++) {
        const k = next++ % capacity;
        time[k] = 0.54 + rand() * 0.26;
        buf.setXYZ(k, p.x + dx * 0.53 + rand() * 0.5 - 0.25, p.y + t.low + 0.68 + rand() * 0.38, p.z + dz * 0.53 + rand() * 0.5 - 0.25);
      }
    }
    let active = false;
    for (let k = 0; k < capacity; k++) {
      if (time[k] <= 0) continue;
      active = true;
      time[k] -= dt;
      xyz[k * 3] += dt * 0.24;
      xyz[k * 3 + 1] -= dt * (0.88 - time[k]) * 6.8;
      if (time[k] <= 0) xyz[k * 3 + 1] = -10000;
    }
    drops.visible = active;
    if (active) buf.needsUpdate = true;
  };
}

export function buildConifers(
  count: number,
  place: (rand: Rand) => { p: THREE.Vector3; scale: number } | null,
  seed: number,
  nearX: number,
  well: (wells: TreeWells, p: THREE.Vector3, scale: number) => void,
  solid?: (p: THREE.Vector3, radius: number, height: number) => void,
) {
  const treeMat = crownMaterial(), wells = new TreeWells();
  const group = new THREE.Group() as THREE.Group & {
    ultra?: boolean;
    updateLod: (eye: THREE.Vector3, dt: number, rider?: THREE.Vector3, view?: THREE.Frustum | null) => void;
  };
  const rand = mulberry32(seed);
  // Retain the live RNG stream, including the two allocation caps. Vegetation
  // detail and species choice must never move an existing roadside tree.
  const V = phone ? 1 : 2, slots = [6, 4].flatMap(weight =>
    Array.from({ length: V }, () => ({ cap: Math.ceil(count * weight / 10 / V) + 2, n: 0 })));
  const spots: { m: THREE.Matrix4; c: THREE.Color; foot: THREE.Vector3; radius: number; low: number; kind: number; close: boolean }[] = [];
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  const design = mulberry32(1806);
  let guard = 0;
  while (spots.length < count && guard++ < count * 12) {
    const spot = place(rand);
    if (!spot) continue;
    const si = (rand() > 0.6 ? V : 0) + Math.min(V - 1, rand() < 0.5 ? 0 : 1);
    const slot = slots[si];
    if (slot.n >= slot.cap) continue;
    slot.n++;
    const k = spot.scale * (0.55 + rand() * 0.75);
    q.setFromAxisAngle(up, rand() * Math.PI * 2);
    s.set(k * (0.85 + rand() * 0.3), k * (0.85 + rand() * 0.35), k * (0.85 + rand() * 0.3));
    m.compose(spot.p, q, s);
    const l = 0.85 + rand() * 0.25;
    const c = new THREE.Color(l, l * (0.99 + rand() * 0.02), l * (0.98 + rand() * 0.02));
    const variety = design(), kind = variety < 0.12 ? 3 : variety < 0.29 ? 2 : si < V ? 0 : 1;
    solid?.(spot.p, (kind === 2 ? .14 : .236) * s.x, species[kind].height * .42 * s.y);
    spots.push({ m: m.clone(), c, foot: spot.p, radius: species[kind].spread * k, low: 1.25 * k, kind, close: false });
    if (Math.abs(spot.p.x) < nearX) well(wells, spot.p, k);
  }
  group.add(wells.build());
  const fall = phone ? null : fallingSnow(group, spots);
  // Compact the visible ranges only after crossing a distance boundary.
  // A near patch can no longer promote an entire 160 m stretch to full detail.
  const batches = species.map((_, kind) => {
    const list = spots.filter(t => t.kind === kind);
    const batch = (far: boolean, shadow = false) => {
      const mesh = new THREE.InstancedMesh(spruce(1000 + kind * 17, far, shadow, kind), treeMat, list.length);
      mesh.receiveShadow = !shadow;
      mesh.castShadow = shadow;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      if (shadow) mesh.layers.set(SHADOW_LAYER);
      if (!shadow) mesh.setColorAt(0, list[0].c);
      mesh.frustumCulled = false;
      mesh.count = 0;
      group.add(mesh);
      return mesh;
    };
    const full = batch(false), mid = batch(true), cast = batch(true, true);
    // Wind rotates branches about the trunk. Centre the enclosing sphere
    // on that axis and include both LODs, even with non-uniform scaling.
    const bounds = new THREE.Sphere();
    if (phone) for (const mesh of [full, mid]) {
      mesh.geometry.computeBoundingSphere();
      bounds.union(mesh.geometry.boundingSphere!);
    }
    bounds.radius += Math.hypot(bounds.center.x, bounds.center.z) + 0.01;
    bounds.center.x = bounds.center.z = 0;
    const spheres = phone ? list.map(t => bounds.clone().applyMatrix4(t.m)) : null;
    const visible = new Uint8Array(list.length);
    return { list, full, mid, cast, spheres, visible, outputs: [full, mid, cast] };
  });
  const previous = new THREE.Vector3(1e5, 0, 0);
  let wasUltra = false;
  group.updateLod = (eye, dt, rider, view) => {
    wind.value += dt;
    if (fall && rider) fall(dt, rider);
    const ultra = group.ultra === true;
    const move = eye.distanceToSquared(previous) >= 1 || wasUltra !== ultra;
    if (!move && !view) return;
    wasUltra = ultra;
    if (move) previous.copy(eye);
    for (let n = 0; n < batches.length; n++) {
      const { list, full, mid, cast, outputs, spheres, visible } = batches[n];
      // A look around can reveal trees without moving a metre. Test every
      // frame, but only rewrite a batch when its membership actually changes.
      let dirty = !spheres || !view || (!!solid && move);
      if (spheres && view) for (let i = 0; i < list.length; i++) {
        const on = view.intersectsSphere(spheres[i]) ? 1 : 0;
        if (visible[i] !== on) { visible[i] = on; dirty = true; }
      }
      if (move) {
        cast.count = 0;
        for (let i = 0; i < list.length; i++) {
          const t = list[i], d = t.foot.distanceToSquared(eye);
          const near = (phone ? 37 : ultra ? 80 : 56) + (t.close ? 5 : 0);
          const close = d < near * near;
          if (t.close !== close) { t.close = close; dirty = true; }
          // Off-camera trees still shade the run.
          if (d < (phone ? 68 * 68 : 152 * 152)) cast.setMatrixAt(cast.count++, t.m);
        }
      }
      if (dirty) {
        full.count = mid.count = 0;
        for (let i = 0; i < list.length; i++) {
          if (spheres && view && !visible[i]) continue;
          if (solid && list[i].foot.distanceToSquared(eye) > 420 * 420) continue;
          const t = list[i], mesh = t.close ? full : mid;
          mesh.setMatrixAt(mesh.count, t.m);
          mesh.setColorAt(mesh.count++, t.c);
        }
      }
      for (let i = 0; i < outputs.length; i++) {
        if (outputs[i] === cast ? !move : !dirty) continue;
        const mesh = outputs[i];
        mesh.visible = mesh.count > 0;
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      }
    }
  };
  return group;
}
