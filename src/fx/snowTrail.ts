import * as THREE from 'three';
import { SKY } from '../world/sky';

/**
 * Slope of the loose crumbs in the run's snow normal map. Only its G channel,
 * which holds no groomer ridges, read twice for two directions.
 */
export const CRUMBS = `uniform sampler2D crumbs;
vec2 crumbAt(vec2 at) { return vec2(texture2D(crumbs, at).g, texture2D(crumbs, at.yx + 0.37).g) - 0.5; }
`;

/** Points across one slice of track: feather, bank, crest and foot on the left, the middle, then the same on the right. */
const COLS = 9;
/** Floats per vertex: position 3, normal 3, colour and strength 4, then when it was laid and how far it stands up. */
const STRIDE = 12, MID = COLS >> 1;
const ROW = COLS * STRIDE;
const FACES = (COLS - 1) * 6;
/** Track starts to settle and fade after `from` seconds and is gone at `gone` (s). */
const FADE = { from: 4, gone: 14 };
/** Distance between two slices (m). */
const STEP = 0.3;
/** Farther than this between two slices is a respawn or a gap, never one track (m). */
const JOIN = 3;

/** Smooth repeatable noise, 0..1, so the banks look heaped without touching Math.random. */
function heap(x: number, seed: number) {
  const i = Math.floor(x), f = x - i, s = f * f * (3 - 2 * f);
  const a = Math.sin(i * 127.1 + seed * 311.7) * 43758.5453, b = Math.sin((i + 1) * 127.1 + seed * 311.7) * 43758.5453;
  return (a - Math.floor(a)) * (1 - s) + (b - Math.floor(b)) * s;
}

/**
 * Track pressed into the snow: a groove with soft banks of pushed-up snow on
 * both sides, laid along the path of the board, the body or the snowball. A
 * carve is narrow with a small lip, a skid wide and scuffed, a snowball leaves
 * a deep furrow. The banks are real relief, so the sun lights one side and
 * shades the other. One draw call in a ring buffer: only new slices are sent
 * to the GPU, and slices settle and fade in the vertex shader.
 */
export class SnowTrail {
  readonly mesh: THREE.Mesh;
  private readonly geo = new THREE.BufferGeometry();
  private readonly data: Float32Array;
  private readonly index: Uint16Array;
  private readonly verts: THREE.InterleavedBuffer;
  private readonly idxAttr: THREE.BufferAttribute;
  private readonly vertRanges: { start: number; count: number }[] = [];
  private readonly idxRanges: { start: number; count: number }[] = [];
  private readonly clock = { value: 0 };
  /** The ball resting on the track: centre of its contact and how wide the shade under it is (w, 0 for none). */
  readonly under = { value: new THREE.Vector4() };
  private head = 0;
  private tail = 0;
  private rows = 0;
  private laid = 0;
  private hasLast = false;
  private readonly last = new THREE.Vector3();
  private readonly up = new THREE.Vector3();
  private readonly n = new THREE.Vector3();
  private readonly probe = new THREE.Vector3();

  /**
   * @param snow    the run's own snow normal map, so the track has the same grain
   * @param max     slices kept
   * @param surface how far the snow at a point is above (+) or below (-) it along the normal, NaN where there is no snow
   */
  constructor(snow: THREE.Texture, private readonly max = 1800, private readonly surface?: (at: THREE.Vector3, normal: THREE.Vector3) => number) {
    this.data = new Float32Array(max * ROW);
    this.index = new Uint16Array(max * FACES);
    this.verts = new THREE.InterleavedBuffer(this.data, STRIDE).setUsage(THREE.DynamicDrawUsage);
    this.geo.setAttribute('position', new THREE.InterleavedBufferAttribute(this.verts, 3, 0));
    this.geo.setAttribute('normal', new THREE.InterleavedBufferAttribute(this.verts, 3, 3));
    this.geo.setAttribute('color', new THREE.InterleavedBufferAttribute(this.verts, 4, 6));
    this.geo.setAttribute('laid', new THREE.InterleavedBufferAttribute(this.verts, 2, 10));
    this.idxAttr = new THREE.BufferAttribute(this.index, 1).setUsage(THREE.DynamicDrawUsage);
    this.geo.setIndex(this.idxAttr);
    this.geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5);
    // The banks write depth so the near one hides the groove behind it. No slope factor in the
    // offset: along the crest it pulls the depth far forward and the ambient occlusion sparks dots.
    const mat = new THREE.MeshLambertMaterial({
      vertexColors: true, transparent: true, alphaTest: 0.02,
      polygonOffset: true, polygonOffsetFactor: 0, polygonOffsetUnits: -4,
    });
    mat.onBeforeCompile = shader => {
      shader.uniforms.trackTime = this.clock;
      shader.uniforms.crumbs = { value: snow };
      shader.uniforms.under = this.under;
      shader.vertexShader = 'attribute vec2 laid; uniform float trackTime; varying vec3 vSnowAt;\n' + shader.vertexShader.replace(
        '#include <color_vertex>',
        `#include <color_vertex>
        float trackAge = trackTime - laid.x;
        float trackGone = smoothstep(${FADE.from.toFixed(1)}, ${FADE.gone.toFixed(1)}, trackAge);
        vColor.a *= 1.0 - trackGone;`,
      ).replace(
        '#include <begin_vertex>',
        // Banks heap up as the snow is pushed aside, then slump back as the track fades.
        '#include <begin_vertex>\n transformed.y -= laid.y * max(1.0 - smoothstep(0.0, 0.12, trackAge), trackGone);\n vSnowAt = position;',
      );
      // Antialiasing reads past the edge of thin strips: without the clamp that sparks dots.
      shader.fragmentShader = 'varying vec3 vSnowAt; uniform vec4 under;\n' + CRUMBS + shader.fragmentShader
        .replace('#include <color_fragment>', `diffuseColor *= clamp(vColor, 0.0, 1.0);
        vec2 crumb = crumbAt(vSnowAt.xz * 0.2);
        diffuseColor.rgb *= 1.0 + crumb.x * 0.55;
        // The sun's shadow map leaks light right where the ball sits: close that gap.
        diffuseColor.rgb *= mix(vec3(0.34, 0.46, 0.66), vec3(1.0), smoothstep(0.5 * under.w, under.w + 0.001, distance(vSnowAt, under.xyz)));`)
        .replace('#include <normal_fragment_maps>', 'normal = normalize(normal - (viewMatrix * vec4(crumb.x, 0.0, crumb.y, 0.0)).xyz * 1.6);');
    };
    this.mesh = new THREE.Mesh(this.geo, mat);
    this.mesh.name = 'Snow track';
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
    this.mesh.renderOrder = 1.5; // over the lines other riders left
    this.mesh.visible = false;
  }

  /** Slices still showing. */
  get length() { return this.rows; }

  update(dt: number) {
    this.clock.value += dt;
    while (this.rows && this.clock.value - this.data[this.tail * ROW + 10] > FADE.gone) {
      this.tail = (this.tail + 1) % this.max;
      this.rows--;
    }
    this.mesh.visible = this.rows > 1;
    // The newest slice is not counted in rows until it is left behind; its faces start at the one before it.
    if (this.tail + this.rows <= this.max) this.geo.setDrawRange(this.tail * FACES, this.rows * FACES);
    else this.geo.setDrawRange(0, this.max * FACES);
  }

  /** Stop the current line (rider left the snow or respawned). Its end tapers out. */
  break() {
    if (!this.hasLast) return;
    this.hasLast = false;
    this.flatten(this.head);
    // Keep that flat end and start the next line in a slot of its own.
    this.head = (this.head + 1) % this.max;
    this.join(this.head, this.head, false);
    if (this.rows < this.max - 1) this.rows++;
    else this.tail = (this.head + 1) % this.max;
  }

  /**
   * Add track under the board, body or ball.
   * @param at     point on the snow under the middle
   * @param side   unit vector across the track (in the snow plane)
   * @param normal the snow's normal
   * @param width  groove width in metres
   * @param depth  0..1, how strongly it shows (deeper carve / harder skid)
   * @param bank   height of the pushed-up snow in metres
   * @param throwTo -1..1, which side takes more of that snow
   */
  add(at: THREE.Vector3, side: THREE.Vector3, normal: THREE.Vector3, width: number, depth: number, bank: number, throwTo = 0) {
    if (this.hasLast && at.distanceToSquared(this.last) > JOIN * JOIN) this.break();
    // The newest slice rides along under the board or the ball and is left behind every `STEP` metres.
    const joined = this.hasLast, i = this.head;
    this.up.copy(normal);
    const hw = width / 2, spread = 0.07 + bank * 2.1;
    // A clean carve presses a narrow polished groove, a skid scrapes a wide pale scuff.
    const narrow = 1 - Math.min(1, Math.max(0, (width - 0.16) / 0.5));
    const strength = Math.min(1, (0.42 + narrow * 0.4) * (0.65 + depth * 0.35) + bank * 3.5);
    // Pressed snow is blue in the shade of the bank on the sun's side and polished pale where the sun reaches in.
    const deep = Math.min(1, narrow * 0.7 + bank * 6), lit = side.dot(SKY.sunDir);
    this.vertex(i, MID, at, side, 0, 0, 0, 0.66 - deep * 0.26, 0.78 - deep * 0.23, 0.93 - deep * 0.15, strength);
    for (let s = -1; s <= 1; s += 2) {
      const lumps = 0.6 + 0.5 * heap(this.laid * 0.55, s) + 0.34 * heap(this.laid * 1.7, s + 5);
      let high = bank * lumps * (1 + 0.55 * throwTo * s), wide = spread * (0.75 + 0.4 * lumps), solid = 1, rise = 0;
      if (this.surface && hw + spread > 0.4) {
        this.probe.copy(at).addScaledVector(side, s * (hw + wide * 0.8));
        rise = this.surface(this.probe, normal);
        // Over an edge, or against a box, a rock or a wall: no bank there.
        if (!(Math.abs(rise) < 0.22)) rise = high = solid = 0;
      }
      if (!solid) wide = 0.04;
      const m = MID + s, tilt = Math.min(1.2, high * 9), shade = deep * (0.75 + 0.6 * s * lit);
      this.vertex(i, m, at, side, s * hw * 0.8, 0, -s * tilt * 0.7, 0.62 - shade * 0.3, 0.74 - shade * 0.27, 0.91 - shade * 0.19, strength);
      const body = solid * Math.min(1, 0.3 + bank * 9);
      this.vertex(i, m + s, at, side, s * (hw + wide * 0.32), high + rise * 0.4, 0, 1, 1, 1, body);
      this.vertex(i, m + s * 2, at, side, s * (hw + wide * 0.66), high * 0.55 + rise * 0.8, s * tilt * 0.5, 0.9, 0.94, 1, body * 0.92);
      this.vertex(i, m + s * 3, at, side, s * (hw + wide * 1.1), rise, s * tilt * 0.2, 0.95, 0.97, 1, 0);
    }
    this.send(this.verts, this.vertRanges, i * ROW, ROW);

    if (joined) {
      if (at.distanceToSquared(this.last) < STEP * STEP) return;
    } else this.flatten(i);
    this.commit(at);
  }

  /** Leave the newest slice where it is and start the next one from it. */
  private commit(at: THREE.Vector3) {
    const i = this.head, next = (i + 1) % this.max;
    // The slot that becomes the newest held the oldest: cut it loose so the ring never joins up.
    this.join(next, next, false);
    this.join(i, next, true);
    for (let k = 0; k < ROW; k++) this.data[next * ROW + k] = this.data[i * ROW + k];
    this.send(this.verts, this.vertRanges, next * ROW, ROW);
    this.head = next;
    if (this.rows < this.max - 1) this.rows++;
    else this.tail = (next + 1) % this.max;
    this.laid++;
    this.last.copy(at);
    this.hasLast = true;
  }

  private vertex(row: number, col: number, at: THREE.Vector3, side: THREE.Vector3, across: number, high: number, tilt: number, r: number, g: number, b: number, a: number) {
    const d = this.data, k = row * ROW + col * STRIDE, up = this.up, lift = high + 0.022;
    d[k] = at.x + side.x * across + up.x * lift;
    d[k + 1] = at.y + side.y * across + up.y * lift;
    d[k + 2] = at.z + side.z * across + up.z * lift;
    this.n.copy(up).addScaledVector(side, tilt).normalize();
    d[k + 3] = this.n.x;
    d[k + 4] = this.n.y;
    d[k + 5] = this.n.z;
    d[k + 6] = r;
    d[k + 7] = g;
    d[k + 8] = b;
    d[k + 9] = a;
    d[k + 10] = this.clock.value;
    d[k + 11] = Math.max(0, high);
  }

  /** Fade one slice out completely: where a line starts and ends. */
  private flatten(row: number) {
    for (let c = 0; c < COLS; c++) {
      const k = row * ROW + c * STRIDE;
      this.data[k + 9] = 0;
      this.data[k + 1] -= this.data[k + 11];
      this.data[k + 11] = 0;
    }
    this.send(this.verts, this.vertRanges, row * ROW, ROW);
  }

  /** Upload just this part of a buffer. The range objects are reused, three empties the list after each upload. */
  private send(buffer: THREE.InterleavedBuffer | THREE.BufferAttribute, pool: { start: number; count: number }[], start: number, count: number) {
    const r = (pool[buffer.updateRanges.length] ??= { start, count });
    r.start = start;
    r.count = count;
    buffer.updateRanges.push(r);
    buffer.needsUpdate = true;
  }

  private join(from: number, to: number, on: boolean) {
    const a = from * COLS, b = to * COLS;
    let k = from * FACES;
    for (let c = 0; c < COLS - 1; c++) {
      this.index[k++] = on ? a + c : 0;
      this.index[k++] = on ? b + c : 0;
      this.index[k++] = on ? a + c + 1 : 0;
      this.index[k++] = on ? a + c + 1 : 0;
      this.index[k++] = on ? b + c : 0;
      this.index[k++] = on ? b + c + 1 : 0;
    }
    this.send(this.idxAttr, this.idxRanges, from * FACES, FACES);
  }

  clear() {
    this.head = this.tail = this.rows = 0;
    this.hasLast = false;
    this.under.value.w = 0;
    this.mesh.visible = false;
  }
}

/**
 * Snow kicked up by the board's edge. Two kinds of particle, like real spray:
 * crisp grains and clumps that fly fast and fall in an arc, and a fine
 * powder mist that hangs, spreads and fades. Each grain gets its own
 * brightness so the spray sparkles instead of reading as one white blob.
 * Phones pay for this shader per pixel: keep it to one soft falloff. Nothing
 * is drawn or sent to the GPU while no snow is in the air.
 */
export class SnowSpray {
  readonly points: THREE.Points;
  private readonly n: number;
  private p: Float32Array;
  private v: Float32Array;
  private life: Float32Array;
  private maxLife: Float32Array;
  private alpha: Float32Array;
  private size: Float32Array;
  private crisp: Float32Array;
  private tone: Float32Array;
  private next = 0;
  /** Set by emit: shapes and brightness only change when a grain is thrown. */
  private thrown = false;
  /** Grains still in the air after the last update. */
  alive = 0;

  constructor(n = 900) {
    this.n = n;
    this.p = new Float32Array(n * 3);
    this.v = new Float32Array(n * 3);
    this.life = new Float32Array(n);
    this.maxLife = new Float32Array(n).fill(1);
    this.alpha = new Float32Array(n);
    this.size = new Float32Array(n);
    this.crisp = new Float32Array(n);
    this.tone = new Float32Array(n);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.p, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('alpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('size', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('crisp', new THREE.BufferAttribute(this.crisp, 1).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('tone', new THREE.BufferAttribute(this.tone, 1).setUsage(THREE.DynamicDrawUsage));
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { scale: { value: 400 } },
      vertexShader: /* glsl */ `
        attribute float alpha; attribute float size; attribute float crisp; attribute float tone;
        varying float vA; varying float vC; varying float vT; uniform float scale;
        void main() {
          vA = alpha; vC = crisp; vT = tone;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = size * scale / -mv.z;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        varying float vA; varying float vC; varying float vT;
        void main() {
          vec2 d = gl_PointCoord - 0.5;
          float r = length(d);
          if (r > 0.5) discard;
          // Grains: a solid core with a thin soft rim, lit from above (top brighter).
          // Mist: a wide soft falloff.
          float soft = mix(1.0 - smoothstep(0.02, 0.5, r), 1.0 - smoothstep(0.12, 0.5, r), vC);
          float lit = mix(1.0, 1.08 - (d.y + 0.5) * 0.25, vC);
          vec3 col = vec3(0.93, 0.955, 1.0) * vT * lit;
          gl_FragColor = vec4(col * 1.25, vA * soft);
          // Same look whether post effects are on (they tone-map at the end) or off (drawn straight to screen).
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 2; // snow in the air is drawn over the tracks on the ground
  }

  /** Nothing in the air (restart). */
  clear() {
    this.life.fill(0);
    this.thrown = true;
  }

  setScale(viewportHeight: number, fovDeg: number) {
    (this.points.material as THREE.ShaderMaterial).uniforms.scale.value =
      viewportHeight / (2 * Math.tan(THREE.MathUtils.degToRad(fovDeg) / 2));
  }

  /**
   * Emit `count` particles from `at`, thrown along `dir` with some spread.
   * `mist` = share that are fine powder (the rest are grains and clumps).
   * `along` = half the length of the contact it leaves from (a board edge, a
   * body); without it the snow leaves from a small patch.
   */
  emit(count: number, at: THREE.Vector3, dir: THREE.Vector3, speed: number, mist = 0.3, carry?: THREE.Vector3, along?: THREE.Vector3) {
    if (count > 0) this.thrown = true;
    for (let k = 0; k < count; k++) {
      const i = this.next;
      this.next = (this.next + 1) % this.n;
      const j = (Math.random() - 0.5) * 2;
      const base = i * 3;
      const wide = along ? 0.12 : 0.6;
      this.p[base] = at.x + (along ? along.x * j + (Math.random() - 0.5) * wide : j * 0.3);
      this.p[base + 1] = at.y + (along ? along.y * j : 0) + Math.random() * 0.1;
      this.p[base + 2] = at.z + (along ? along.z * j : 0) + (Math.random() - 0.5) * wide;
      const isMist = Math.random() < mist;
      const s = speed * (isMist ? 0.34 + Math.random() * 0.385 : 0.5 + Math.random() * 0.8);
      const up = isMist ? 0.6 + Math.random() * 1.0 : 1.2 + Math.random() * 2.6 + speed * 0.14;
      const spread = isMist ? 1.0 : 1.6;
      this.v[base] = dir.x * s + (Math.random() - 0.5) * spread;
      this.v[base + 1] = up + dir.y * s * 0.5;
      this.v[base + 2] = dir.z * s + (Math.random() - 0.5) * spread;
      if (carry) {
        this.v[base] += carry.x;
        this.v[base + 1] += carry.y;
        this.v[base + 2] += carry.z;
      }
      this.maxLife[i] = this.life[i] = isMist ? 0.9 + Math.random() * 0.9 : 0.45 + Math.random() * 0.55;
      // Grains: 2-7 cm, the odd bigger clump. Mist: wide and faint.
      this.size[i] = isMist ? 0.34 + Math.random() * 0.38 : Math.random() < 0.12 ? 0.08 + Math.random() * 0.06 : 0.025 + Math.random() * 0.045;
      this.crisp[i] = isMist ? 0 : 1;
      this.tone[i] = 0.82 + Math.random() * 0.22;
    }
  }

  update(dt: number) {
    if (!this.alive && !this.thrown) return;
    const drag = Math.exp(-2.2 * dt), mistDrag = Math.exp(-3.5 * dt);
    let alive = 0;
    for (let i = 0; i < this.n; i++) {
      if (this.life[i] <= 0) {
        this.alpha[i] = 0;
        continue;
      }
      this.life[i] -= dt;
      alive++;
      const mist = this.crisp[i] < 0.5;
      // Grains fly ballistic (little drag, full gravity); mist slows fast and barely falls.
      const dg = mist ? mistDrag : drag;
      this.v[i * 3] *= dg;
      this.v[i * 3 + 2] *= dg;
      this.v[i * 3 + 1] = this.v[i * 3 + 1] * dg - (mist ? 1.2 : 9) * dt;
      this.p[i * 3] += this.v[i * 3] * dt;
      this.p[i * 3 + 1] += this.v[i * 3 + 1] * dt;
      this.p[i * 3 + 2] += this.v[i * 3 + 2] * dt;
      const t = this.life[i] / this.maxLife[i];
      if (mist) {
        this.alpha[i] = Math.min(1, t * 1.4) * Math.min(1, (1 - t) * 6) * 0.22;
        this.size[i] += dt * 0.6; // powder spreads as it hangs; faster spreading costs a phone many more pixels
      } else this.alpha[i] = Math.min(1, t * 2.5) * 0.95;
    }
    this.alive = alive;
    this.points.visible = alive > 0;
    const g = this.points.geometry;
    g.getAttribute('position').needsUpdate = true;
    g.getAttribute('alpha').needsUpdate = true;
    g.getAttribute('size').needsUpdate = true;
    if (!this.thrown) return;
    this.thrown = false;
    g.getAttribute('crisp').needsUpdate = true;
    g.getAttribute('tone').needsUpdate = true;
  }
}

/**
 * Lumps of snow thrown up and left lying around by wipeouts: a rim around
 * the impact crater, banks either side of the furrow your body ploughs, and
 * a pile where you stop. Instanced, recycled oldest-first.
 */
export class SnowClumps {
  readonly mesh: THREE.InstancedMesh;
  private next = 0;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly s = new THREE.Vector3();
  private readonly p = new THREE.Vector3();
  private readonly e = new THREE.Euler();
  /** When each clump starts to melt back into the snow (s), or Infinity to stay. */
  private readonly until: Float32Array;
  private clock = 0;
  private melting = false;

  constructor(private max = 420) {
    this.until = new Float32Array(max).fill(Infinity);
    // Broken lumps, not balls: push the sphere in and out a little. The seam and poles move alike, so it stays closed.
    const geo = new THREE.SphereGeometry(1, 9, 6), v = geo.getAttribute('position');
    for (let i = 0; i < v.count; i++) {
      const x = v.getX(i), y = v.getY(i), z = v.getZ(i), r = 1 + 0.22 * Math.sin(4 * x + 3 * z) * Math.cos(5 * y + 2 * x);
      v.setXYZ(i, x * r, y * r, z * r);
    }
    const mat = new THREE.MeshStandardMaterial({ color: 0xe6edf6, roughness: 0.95, metalness: 0, flatShading: false });
    this.mesh = new THREE.InstancedMesh(geo, mat, max);
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    this.m.makeScale(0, 0, 0);
    for (let i = 0; i < max; i++) this.mesh.setMatrixAt(i, this.m);
    // Only the clumps actually thrown get drawn (none until the first crash).
    this.mesh.count = 0;
    this.mesh.visible = false;
  }

  /** Clumps along a track go when the track does. */
  update(dt: number) {
    if (!this.melting) return;
    this.clock += dt;
    this.melting = false;
    const m = this.mesh.instanceMatrix.array, shrink = Math.exp(-3 * dt);
    let changed = false;
    for (let i = 0; i < this.max; i++) {
      if (this.until[i] === Infinity) continue;
      this.melting = true;
      const over = this.clock - this.until[i];
      if (over < 0) continue;
      changed = true;
      const k = over > 2 ? 0 : shrink;
      for (let c = i * 16; c < i * 16 + 11; c++) m[c] *= k;
      if (!k) this.until[i] = Infinity;
    }
    if (changed) this.mesh.instanceMatrix.needsUpdate = true;
  }

  private put(at: THREE.Vector3, size: number, stays = true) {
    this.until[this.next] = stays ? Infinity : this.clock + FADE.gone - 4;
    if (!stays) this.melting = true;
    this.q.setFromEuler(this.e.set(Math.random() * 0.6, Math.random() * Math.PI * 2, Math.random() * 0.6));
    this.s.set(size * (0.8 + Math.random() * 0.6), size * (0.45 + Math.random() * 0.35), size * (0.8 + Math.random() * 0.6));
    this.m.compose(at, this.q, this.s);
    this.mesh.setMatrixAt(this.next, this.m);
    this.next = (this.next + 1) % this.max;
    this.mesh.count = Math.min(this.max, Math.max(this.mesh.count, this.next === 0 ? this.max : this.next));
    this.mesh.visible = true;
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  /** A ring of lumps around a crater where the body slammed in. */
  crater(at: THREE.Vector3, radius: number, count: number) {
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + Math.random() * 0.4;
      const r = radius * (0.75 + Math.random() * 0.5);
      this.p.set(at.x + Math.cos(a) * r, at.y + 0.02, at.z + Math.sin(a) * r);
      this.put(this.p, 0.1 + Math.random() * 0.16);
    }
  }

  /** Banks of snow pushed aside either side of a furrow. */
  bank(at: THREE.Vector3, across: THREE.Vector3, halfWidth: number) {
    for (const sgn of [-1, 1]) {
      const w = halfWidth * (0.85 + Math.random() * 0.6);
      this.p.copy(at).addScaledVector(across, sgn * w);
      this.p.x += (Math.random() - 0.5) * 0.3;
      this.p.z += (Math.random() - 0.5) * 0.3;
      this.p.y += 0.02;
      this.put(this.p, 0.035 + Math.random() * Math.random() * 0.1, false);
    }
  }

  /** A heap pushed up in front of the body where it comes to rest. */
  pile(at: THREE.Vector3, dir: THREE.Vector3, count: number) {
    for (let i = 0; i < count; i++) {
      this.p.copy(at).addScaledVector(dir, 0.45 + Math.random() * 0.4);
      this.p.x += (Math.random() - 0.5) * 0.8;
      this.p.z += (Math.random() - 0.5) * 0.8;
      this.p.y += 0.03 + Math.random() * 0.08;
      this.put(this.p, 0.1 + Math.random() * 0.14);
    }
  }

  clear() {
    this.m.makeScale(0, 0, 0);
    for (let i = 0; i < this.max; i++) this.mesh.setMatrixAt(i, this.m);
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.count = 0;
    this.mesh.visible = false;
    this.next = 0;
    this.until.fill(Infinity);
    this.melting = false;
  }
}

/** Canvas texture of a body pressed into snow: a soft blue-grey hollow with a bright rim. */
function bodyImprintTexture(): THREE.Texture {
  const W = 256, H = 512;
  const cv = document.createElement('canvas');
  cv.width = W;
  cv.height = H;
  const g = cv.getContext('2d')!;
  const shape = (inset: number) => {
    g.beginPath();
    // Head
    g.ellipse(W / 2, 62, 34 - inset, 40 - inset, 0, 0, Math.PI * 2);
    // Torso
    g.roundRect(W / 2 - 52 + inset, 100 + inset, 104 - inset * 2, 170 - inset * 2, 40);
    // Arms flung out
    for (const s of [-1, 1]) {
      g.save();
      g.translate(W / 2 + s * 46, 120);
      g.rotate(s * -0.55);
      g.roundRect(-16 + inset, -4 + inset, 32 - inset * 2, 150 - inset * 2, 16);
      g.restore();
    }
    // Legs, a bit apart, ending at the board
    for (const s of [-1, 1]) {
      g.save();
      g.translate(W / 2 + s * 26, 250);
      g.rotate(s * -0.12);
      g.roundRect(-24 + inset, 0 + inset, 48 - inset * 2, 200 - inset * 2, 22);
      g.restore();
    }
  };
  // Raised rim of pushed-up snow
  g.filter = 'blur(10px)';
  g.fillStyle = 'rgba(255,255,255,0.75)';
  shape(-10);
  g.fill();
  // The hollow, shadowed blue, deepest in the middle
  g.filter = 'blur(6px)';
  g.fillStyle = 'rgba(120,145,185,0.9)';
  shape(0);
  g.fill();
  g.filter = 'blur(10px)';
  g.fillStyle = 'rgba(85,108,150,0.85)';
  shape(14);
  g.fill();
  // Board slot across the feet
  g.filter = 'blur(5px)';
  g.fillStyle = 'rgba(80,100,140,0.85)';
  g.fillRect(W / 2 - 100, 452, 200, 34);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Body-shaped holes left in the snow where a falling rider slams in and
 * where they come to rest (instead of a flat track).
 */
export class BodyImprints {
  readonly group = new THREE.Group();
  private pool: THREE.Mesh[] = [];
  private next = 0;
  constructor(max = 24) {
    const geo = new THREE.PlaneGeometry(0.95, 1.9);
    geo.rotateX(-Math.PI / 2); // lie flat, long axis along local z
    const mat = new THREE.MeshStandardMaterial({
      map: bodyImprintTexture(),
      transparent: true,
      depthWrite: false,
      roughness: 0.9,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    for (let i = 0; i < max; i++) {
      const m = new THREE.Mesh(geo, mat);
      m.visible = false;
      m.receiveShadow = true;
      this.pool.push(m);
      this.group.add(m);
    }
  }
  /** Press a body into the snow at `at`, lying along `dir`, on a slope with normal `n`. */
  stamp(at: THREE.Vector3, dir: THREE.Vector3, n: THREE.Vector3, scale = 1, spin = 0) {
    const m = this.pool[this.next];
    this.next = (this.next + 1) % this.pool.length;
    const z = dir.clone().addScaledVector(n, -dir.dot(n));
    if (z.lengthSq() < 1e-6) z.set(0, 0, 1).addScaledVector(n, -n.z);
    z.normalize().applyAxisAngle(n, spin);
    const x = new THREE.Vector3().crossVectors(n, z).normalize();
    m.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, n, z));
    m.position.copy(at).addScaledVector(n, 0.02);
    m.scale.setScalar(scale);
    m.visible = true;
  }
  clear() {
    for (const m of this.pool) m.visible = false;
  }
}
