import * as THREE from 'three';
import type { Powder } from '../world/powder';
import { deckAxis, deckCentre, deckShade, deckUniforms, GROUND_ORDER, snowLighting } from '../world/powder';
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
/** Floats per vertex: position 3, normal 3, colour and strength 4, then time, height, lateral position and scuff strength. */
const STRIDE = 14, MID = COLS >> 1;
const ROW = COLS * STRIDE;
const FACES = (COLS - 1) * 6;
/** Distance between two slices (m). */
const STEP = 0.3;
/** Farther than this between two slices is a respawn or a gap, never one track (m). */
const JOIN = 3;
/** Slices kept ahead of the board in loose snow: its nose, the wave it pushes and the untouched snow in front. */
const BOW = 4;

/** Width of the mark across the snow, in metres. A flat base leaves
 * the deck's full outline, even on a steep pitch. Only edge roll narrows
 * the contact patch. A sideways skid fans it out again. */
export function boardTrackWidth(edge: number, smear: number) {
  const roll = Math.abs(edge);
  const groove = THREE.MathUtils.lerp(.325, .076 - .021 * roll, THREE.MathUtils.smoothstep(roll, .07, .58));
  return THREE.MathUtils.lerp(groove, .78, smear);
}

/** What is pressing into loose snow, seen along its path. Half sizes in metres. */
export interface Press {
  /** Way it moves over the snow (world, unit). */
  travel: THREE.Vector3;
  /** Half its length along the path and half its width across it. */
  long: number;
  wide: number;
  /** Height of the wave of snow it pushes ahead (m). */
  wave: number;
  /** A ball: the front of the hole is a half circle, not the end of a board. */
  round: boolean;
  /** The board can leave a knife cut on a groomed lane. */
  board?: boolean;
}

/** Where a slice of track is drawn: banks heap up as the snow is pushed aside, a trench floor fills in a little, and all of it goes back to flat snow as the track fades. */
const SETTLE = `float trackAge = trackTime - laid.x;
  float trackGone = smoothstep(trackLife * 0.52, trackLife, trackAge);
  transformed.y -= laid.y * max(laid.y < 0.0 ? 0.3 * smoothstep(0.3, 1.6, trackAge) : 1.0 - smoothstep(0.0, 0.12, trackAge), trackGone);`;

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
 *
 * Where loose snow lies on the ground (Powder) the track is a trench: its floor
 * is the riding surface, its walls reach up to the drawn snow. Two small unseen
 * draws make the hole. `cut` marks the trench's mouth where the ground shows,
 * `floor` puts the trench's own depth there, so the board and boots inside it
 * are seen and the snow in front of them still hides them.
 */
export class SnowTrail {
  readonly mesh: THREE.Mesh;
  /** The track and the two draws that open the ground over it. */
  readonly group = new THREE.Group();
  private readonly geo = new THREE.BufferGeometry();
  private readonly data: Float32Array;
  private readonly index: Uint16Array;
  private readonly verts: THREE.InterleavedBuffer;
  private readonly idxAttr: THREE.BufferAttribute;
  private readonly cutGeo = new THREE.BufferGeometry();
  private readonly mouth: Uint16Array;
  private readonly mouthAttr: THREE.BufferAttribute;
  private readonly mouthRanges: { start: number; count: number }[] = [];
  private readonly cut: THREE.Mesh;
  private readonly floor: THREE.Mesh;
  /** Slices ahead of the newest one that are part of the track now. */
  private bow = 0;
  private readonly vertRanges: { start: number; count: number }[] = [];
  private readonly idxRanges: { start: number; count: number }[] = [];
  private scuff = 0;
  private readonly clock = { value: 0 };
  /** The ball resting on the track: centre of its contact and how wide the shade under it is (w, 0 for none). */
  readonly under = { value: new THREE.Vector4() };
  private head = 0;
  private tail = 0;
  private rows = 0;
  private laid = 0;
  private hasLast = false;
  /** Some of the track is a trench until this time (s). */
  private openTill = 0;
  /** Half width of the trench now (m) and when it was last changed (s). It never jumps from slice to slice. */
  private half = 0;
  private at = 0;
  /** Where the newest slice of a trench is, and when the last trench ended, to pick it up again after a small bounce. */
  private readonly now = new THREE.Vector3();
  private leftAt = -1;
  private readonly last = new THREE.Vector3();
  private readonly up = new THREE.Vector3();
  private readonly n = new THREE.Vector3();
  private readonly probe = new THREE.Vector3();
  private readonly over = new THREE.Vector3();
  private readonly beam = new THREE.Vector3();

  /**
   * @param snow    the run's own snow normal map, so the track has the same grain
   * @param max     slices kept
   * @param surface how far the snow at a point is above (+) or below (-) it along the normal, NaN where there is no snow
   * @param bed     the loose snow lying on the ground
   */
  constructor(snow: THREE.Texture, private readonly max = 1800, private readonly surface?: (at: THREE.Vector3, normal: THREE.Vector3) => number, private readonly bed?: Powder, private readonly lifetime = 30) {
    this.data = new Float32Array(max * ROW);
    this.index = new Uint16Array(max * FACES);
    this.verts = new THREE.InterleavedBuffer(this.data, STRIDE).setUsage(THREE.DynamicDrawUsage);
    this.geo.setAttribute('position', new THREE.InterleavedBufferAttribute(this.verts, 3, 0));
    this.geo.setAttribute('normal', new THREE.InterleavedBufferAttribute(this.verts, 3, 3));
    this.geo.setAttribute('color', new THREE.InterleavedBufferAttribute(this.verts, 4, 6));
    this.geo.setAttribute('laid', new THREE.InterleavedBufferAttribute(this.verts, 2, 10));
    this.geo.setAttribute('mark', new THREE.InterleavedBufferAttribute(this.verts, 2, 12));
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
      shader.uniforms.trackLife = { value: this.lifetime };
      shader.uniforms.crumbs = { value: snow };
      shader.uniforms.deckCentre = deckCentre;
      shader.uniforms.deckAxis = deckAxis;
      shader.uniforms.under = this.under;
      shader.vertexShader = 'attribute vec2 laid; uniform float trackTime, trackLife; attribute vec2 mark; varying vec2 vMark; varying vec4 vSnowAt;\n' + shader.vertexShader.replace(
        '#include <color_vertex>',
        `#include <color_vertex>
        vColor.a *= 1.0 - smoothstep(trackLife * 0.52, trackLife, trackTime - laid.x);`,
      ).replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>\n ${SETTLE}\n vMark = mark; vSnowAt = vec4(position, clamp(-laid.y * 12.0, 0.0, 1.0));`,
      );
      // Antialiasing reads past the edge of thin strips: without the clamp that sparks dots.
      shader.fragmentShader = deckUniforms + 'varying vec2 vMark; varying vec4 vSnowAt; uniform vec4 under;\n' + CRUMBS + shader.fragmentShader
        .replace('#include <color_fragment>', `diffuseColor *= clamp(vColor, 0.0, 1.0);
        diffuseColor.rgb = .84 * mix(vec3(diffuseColor.g), diffuseColor.rgb, .23);
        // Fresh cut walls are smoother than snow that has been ridden over.
        vec2 crumb = (1.0 - 0.6 * vSnowAt.w) * crumbAt((vSnowAt.xz + vSnowAt.y * vec2(0.8, 0.6)) * 0.2);
        float rub = clamp(vMark.y, 0., 1.);
        float stripe = vMark.x * 105.0;
        float lines = (1.0 - smoothstep(.8, 3.0, fwidth(stripe))) * sin(stripe + crumb.x * .8 + .67 * sin(vMark.x * 62.0));
        diffuseColor.rgb *= 1.0 + crumb.x * .28 + rub * (.13 * lines - .14);
        // The sun's shadow map leaks light right where the ball sits: close that gap.
        diffuseColor.rgb *= mix(vec3(0.43, 0.46, 0.51), vec3(1.0), smoothstep(0.5 * under.w, under.w + 0.001, distance(vSnowAt.xyz, under.xyz)));`)
        .replace('#include <normal_fragment_maps>', 'normal = normalize(normal - (viewMatrix * vec4(crumb.x, 0.0, crumb.y, 0.0)).xyz * 0.64);')
        .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
          ${snowLighting}
          vec3 snowPoint = vSnowAt.xyz;
          ${deckShade}
          reflectedLight.indirectDiffuse += vec3(.019,.024,.031) * vSnowAt.w;`);
    };
    this.mesh = new THREE.Mesh(this.geo, mat);
    this.mesh.name = 'Snow track';
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
    this.mesh.renderOrder = 1.5; // over the lines other riders left
    this.mesh.visible = false;

    this.mouth = new Uint16Array(max * 6);
    this.mouthAttr = new THREE.BufferAttribute(this.mouth, 1).setUsage(THREE.DynamicDrawUsage);
    this.cutGeo.setAttribute('position', this.geo.getAttribute('position'));
    this.cutGeo.setAttribute('laid', this.geo.getAttribute('laid'));
    this.cutGeo.setIndex(this.mouthAttr);
    this.cutGeo.boundingSphere = this.geo.boundingSphere;
    // Right after the ground and before anything that stands on it: only the ground can hide the mouth.
    this.cut = this.unseen(this.cutGeo, GROUND_ORDER + 1, {
      depthWrite: false, side: THREE.DoubleSide, stencilZPass: THREE.ReplaceStencilOp,
      polygonOffset: true, polygonOffsetFactor: 0, polygonOffsetUnits: -8,
    });
    this.floor = this.unseen(this.geo, GROUND_ORDER + 2, { depthFunc: THREE.AlwaysDepth, stencilFunc: THREE.EqualStencilFunc });
    this.group.add(this.cut, this.floor, this.mesh);
  }

  /** A draw that writes only depth or stencil. */
  private unseen(geo: THREE.BufferGeometry, order: number, how: THREE.MeshBasicMaterialParameters) {
    const mat = new THREE.MeshBasicMaterial({ colorWrite: false, fog: false, stencilWrite: true, stencilRef: 1, ...how });
    mat.onBeforeCompile = shader => {
      shader.uniforms.trackTime = this.clock;
      shader.uniforms.trackLife = { value: this.lifetime };
      shader.vertexShader = 'attribute vec2 laid; uniform float trackTime, trackLife;\n' + shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>\n ${SETTLE}`);
    };
    mat.customProgramCacheKey = () => 'track-unseen';
    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    mesh.renderOrder = order;
    mesh.visible = false;
    return mesh;
  }

  /** Slices still showing. */
  get length() { return this.rows; }

  update(dt: number) {
    this.clock.value += dt;
    while (this.rows && this.clock.value - this.data[this.tail * ROW + 10] > this.lifetime) {
      this.tail = (this.tail + 1) % this.max;
      this.rows--;
    }
    this.mesh.visible = this.rows + this.bow > 1;
    this.cut.visible = this.floor.visible = this.mesh.visible && this.clock.value < this.openTill;
    // The newest slice is not counted in rows until it is left behind; its faces start at the one before it.
    const rows = this.rows + this.bow, whole = this.tail + rows > this.max;
    this.geo.setDrawRange(whole ? 0 : this.tail * FACES, (whole ? this.max : rows) * FACES);
    this.cutGeo.setDrawRange(whole ? 0 : this.tail * 6, (whole ? this.max : rows) * 6);
  }

  /** Stop the current line (rider left the snow or respawned). Its end tapers out. */
  break() {
    if (!this.hasLast) return;
    this.hasLast = false;
    // A trench already ends in the snow ahead of the board: leave that end as it is.
    if (!this.bow) this.flatten(this.head);
    this.leftAt = this.bow ? this.clock.value : -1;
    // Keep that end and start the next line in a slot of its own.
    this.advance(this.bow + 1);
    this.bow = 0;
    this.join(this.head, this.head, false);
  }

  /** Move the newest slice on by `n` slots, over the oldest ones if the ring is full. */
  private advance(n: number) {
    const from = this.rows;
    this.head = (this.head + n) % this.max;
    this.rows = Math.min(this.max - 1 - BOW, from + n);
    this.tail = (this.head - this.rows + this.max) % this.max;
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
   * @param press  what is in the snow, for a trench where the snow is loose
   */
  add(at: THREE.Vector3, side: THREE.Vector3, normal: THREE.Vector3, width: number, depth: number, bank: number, throwTo = 0, press?: Press) {
    if (this.hasLast && at.distanceToSquared(this.last) > JOIN * JOIN) this.break();
    if (press && this.bed && this.bed.at(at) > 0) return this.trench(at, side, normal, width / 2, bank, throwTo, press);
    // Out of the loose snow: the trench ends here and an ordinary track goes on.
    if (this.bow) this.break();
    this.leftAt = -1; // slices are laid after it now, so it can't be picked up again
    // The newest slice rides along under the board or the ball and is left behind every `STEP` metres.
    const joined = this.hasLast, i = this.head;
    this.up.copy(normal);
    const hw = width / 2, spread = .022 + bank * 1.8;
    this.scuff = THREE.MathUtils.smoothstep(width, .1, .55);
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
    this.advance(1);
    this.laid++;
    this.last.copy(at);
    this.hasLast = true;
  }

  /** One frame of a trench: the slice under the middle, and the ones ahead of it that carry the nose and the wave. */
  private trench(at: THREE.Vector3, side: THREE.Vector3, normal: THREE.Vector3, hw: number, bank: number, throwTo: number, press: Press) {
    const t = press.travel, across = this.beam.crossVectors(normal, t).normalize();
    if (across.dot(side) < 0) throwTo = -throwTo;
    this.up.copy(normal);
    // On groomed snow the loaded edge cuts a line, not a board-sized hole.
    // A broad or round press (body or ball) always keeps its full footprint.
    const deep = THREE.MathUtils.smoothstep(this.bed!.depth, .074, .14);
    hw = THREE.MathUtils.lerp(hw, Math.max(hw, press.wide + .05), press.board ? deep : 1);
    if (!this.hasLast && this.leftAt >= 0 && this.clock.value - this.leftAt < 0.25 && at.distanceToSquared(this.now) < 2.6) {
      // Only a bounce: go on from the same trench instead of leaving a dam across it.
      this.advance(-BOW - 1);
      this.hasLast = true;
      this.bow = BOW;
    }
    this.leftAt = -1;
    this.half = hw = this.hasLast ? this.half + (hw - this.half) * Math.min(1, (this.clock.value - this.at) * 14) : hw;
    this.at = this.clock.value;
    if (!this.hasLast) {
      // Dropped into the snow: the hole starts behind the tail, not under the feet.
      this.slice(this.head, at, t, -press.long - 0.35, across, hw, bank, throwTo, 0, 0);
      this.push(at);
      this.slice(this.head, at, t, -press.long * 0.9, across, hw, bank, throwTo, 1, 0);
      this.push(at);
    } else if (!this.bow) for (let k = 0; k < BOW; k++) this.link(k);
    // Leave the last one behind before writing, so every slice that is drawn has been written this frame.
    else if (this.now.distanceToSquared(this.last) >= STEP * STEP) this.push(this.now);
    this.bow = BOW;
    this.openTill = this.clock.value + this.lifetime;
    const i = this.head, nose = press.long;
    this.slice(i, at, t, 0, across, hw, bank, throwTo, 1, 0);
    this.slice(i + 1, at, t, nose * 0.55, across, hw * (press.round ? 0.86 : 0.98), bank * 1.1, throwTo, 1, 0);
    this.slice(i + 2, at, t, nose * 0.98, across, hw * (press.round ? 0.42 : 0.86), bank, throwTo, 0.72, press.wave * 0.5);
    this.slice(i + 3, at, t, nose + 0.1 + press.wave, across, hw * (press.round ? 0.34 : 0.66), bank * 0.6, throwTo, 0, press.wave);
    this.slice(i + 4, at, t, nose + 0.34 + press.wave * 3, across, hw * 0.5, 0, throwTo, 0, 0, 0);
    this.now.copy(at);
  }

  /** Leave the newest slice behind in a trench. */
  private push(at: THREE.Vector3) {
    this.advance(1);
    if (!this.hasLast) for (let k = -1; k < BOW - 1; k++) this.link(k);
    this.link(BOW - 1);
    this.laid++;
    this.last.copy(at);
    this.hasLast = true;
  }

  /** Join the slice `k` ahead of the newest to the next one, and cut the one after it loose. */
  private link(k: number) {
    const a = (this.head + k + this.max) % this.max, b = (a + 1) % this.max;
    this.join(a, b, true, true);
    this.join(b, b, false);
  }

  /**
   * One slice of a trench, `ahead` metres along the path from `at`.
   * `open` 1 is cut down to the riding surface, 0 is closed. `wave` is snow heaped over the middle (m).
   */
  private slice(row: number, at: THREE.Vector3, travel: THREE.Vector3, ahead: number, across: THREE.Vector3, hw: number, bank: number, throwTo: number, open: number, wave: number, show = open || wave ? 1 : 0) {
    const bed = this.bed!, lit = across.dot(SKY.sunDir);
    row %= this.max;
    this.over.copy(at).addScaledVector(travel, ahead);
    const here = bed.sample(this.over, 0.6, true), deep = here ? bed.depth : 0, rise = here ? bed.rise : 0;
    const loose = THREE.MathUtils.smoothstep(deep, .074, .16);
    const scuff = THREE.MathUtils.smoothstep(hw, .048, .32) * (1 - loose);
    const knife = 1 - loose - scuff;
    this.scuff = scuff;
    // The pressed floor stays on the riding surface. Carves have a dark,
    // hard inside edge. Loose walls slope down to a broad sunken floor.
    const low = (deep + wave) * (1 - open);
    const shade = open * (.29 * loose + .39 * scuff + .75 * knife);
    this.put(row, MID, 0, rise + low, low - deep, 0, 1 - shade, 1 - .79 * shade, 1 - .44 * shade, show);
    for (let s = -1; s <= 1; s += 2) {
      // Key the relief to metres, not slice count. Adjacent slices share a
      // smooth bank even across the wrap and at irregular frame intervals.
      const arc = this.over.z + .32 * this.over.x;
      const lumps = .72 + .39 * heap(arc * .78, s) + .14 * heap(arc * 1.9, s + 5);
      const outside = 1 + (.47 + .38 * knife) * throwTo * s;
      const high = (bank + deep * .10 * loose) * lumps * outside + wave * .45;
      const wide = .023 + .108 * scuff + (.12 + .65 * deep) * loose + bank * .72;
      const m = MID + s, sun = s * lit;
      const foot = hw * (.84 - .17 * loose);
      const shoulder = (low - deep) * (.99 - .14 * loose);
      const wall = open * (.48 + .26 * sun + .12 * knife - .12 * scuff);
      this.put(row, m, s * foot, rise + deep + shoulder, shoulder, -s * (.22 + .18 * loose) * open,
        1 - wall, 1 - wall * .75, 1 - wall * .31, show);
      this.edge(row, m + s, s * (hw + wide * (.27 + .32 * loose)), high, -s * (.17 + .12 * loose), .955, show);
      this.edge(row, m + s * 2, s * (hw + wide * 1.04), high * .75, s * .21, .99, show * .93);
      this.edge(row, m + s * 3, s * (hw + wide * 1.95), 0, s * .07, .95, 0);
    }
    this.send(this.verts, this.vertRanges, row * ROW, ROW);
  }

  /** A point of a slice that stands on the untouched snow beside the trench. */
  private edge(row: number, col: number, x: number, high: number, tilt: number, tone: number, a: number) {
    const bed = this.bed!, on = bed.sample(this.probe.copy(this.over).addScaledVector(this.beam, x), 0.6, true);
    // Nothing is heaped up where the loose snow ends.
    if (on) high *= Math.min(1, bed.depth * 12);
    this.put(row, col, x, on ? bed.rise + bed.depth + high : 0, on ? high : 0, tilt, tone, tone + (1 - tone) * 0.4, 1, on ? a : 0);
  }

  /** Write one point: `x` across the trench, `y` up from the riding surface at the slice, `off` how far that is from the untouched snow. */
  private put(row: number, col: number, x: number, y: number, off: number, tilt: number, r: number, g: number, b: number, a: number) {
    const d = this.data, k = row * ROW + col * STRIDE, up = this.bed!.up, side = this.beam;
    d[k] = this.over.x + side.x * x + up.x * y;
    d[k + 1] = this.over.y + side.y * x + up.y * y;
    d[k + 2] = this.over.z + side.z * x + up.z * y;
    this.n.copy(this.up).addScaledVector(side, tilt).normalize();
    d[k + 3] = this.n.x;
    d[k + 4] = this.n.y;
    d[k + 5] = this.n.z;
    d[k + 6] = r;
    d[k + 7] = g;
    d[k + 8] = b;
    d[k + 9] = a;
    // Already heaped up: the snow is moving under the board now.
    d[k + 10] = this.clock.value - 0.12;
    d[k + 11] = off;
    d[k + 12] = x;
    d[k + 13] = this.scuff;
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
    d[k + 12] = across;
    d[k + 13] = this.scuff;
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

  private join(from: number, to: number, on: boolean, open = false) {
    const a = from * COLS, b = to * COLS;
    // The trench's mouth, from the crest of one bank to the other.
    let m = from * 6;
    const l = MID - 2, r = MID + 2;
    this.mouth[m++] = open ? a + l : 0;
    this.mouth[m++] = open ? b + l : 0;
    this.mouth[m++] = open ? a + r : 0;
    this.mouth[m++] = open ? a + r : 0;
    this.mouth[m++] = open ? b + l : 0;
    this.mouth[m++] = open ? b + r : 0;
    this.send(this.mouthAttr, this.mouthRanges, from * 6, 6);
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
    this.head = this.tail = this.rows = this.bow = 0;
    this.hasLast = false;
    this.under.value.w = 0;
    this.openTill = 0;
    this.leftAt = -1;
    this.mesh.visible = this.cut.visible = this.floor.visible = false;
  }
}

/** Kinds of thrown snow with their own motion. The first two come from `emit`, the rest from `billow`. */
const MIST = 0, GRAIN = 1, PUFF = 2, CLUMP = 3, FLAKE = 4, SHEET = 5, VEIL = 6;
export type Billow = typeof PUFF | typeof CLUMP | typeof FLAKE | typeof SHEET | typeof VEIL;
export const BILLOW = { puff: PUFF, clump: CLUMP, flake: FLAKE, sheet: SHEET, veil: VEIL } as const;

/**
 * Four fluffy heaps of powder in one small texture, drawn once at load. Red and
 * green hold which way the heap faces, so the sun can light each one, blue the
 * creases between its lobes and alpha its soft outline.
 */
function puffTexture() {
  const N = 64, W = N * 2, px = new Uint8Array(W * W * 4);
  const rnd = (k: number) => { const v = Math.sin(k * 127.1 + 11.7) * 43758.5453; return v - Math.floor(v); };
  for (let c = 0; c < 4; c++) {
    // A big soft middle with smaller lobes bulging out of it, fuller on top.
    const lobes = [[0, 0.04, 0.27]];
    for (let i = 0; i < 11; i++) {
      const a = (i / 11) * Math.PI * 2 + rnd(c * 40 + i) * 0.5, r = 0.15 + rnd(c * 40 + i + 13) * 0.1;
      lobes.push([Math.cos(a) * r, Math.sin(a) * r * 0.86, 0.1 + rnd(c * 40 + i + 26) * 0.075]);
    }
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const x = (i + 0.5) / N - 0.5, y = (j + 0.5) / N - 0.5;
      let sum = 0, nx = 0, ny = 0, thick = 0, top = 0;
      for (const [lx, ly, lr] of lobes) {
        const dx = x - lx, dy = y - ly, h = 1 - (dx * dx + dy * dy) / (lr * lr * 1.55);
        if (h <= 0) continue;
        const w = h ** 4;
        sum += w; nx += (w * dx) / lr; ny += (w * dy) / lr;
        thick += h * h * lr * 6; top = Math.max(top, h);
      }
      const k = ((c >> 1) * N + j) * W * 4 + ((c & 1) * N + i) * 4;
      const rim = Math.max(0, 1 - Math.hypot(x, y) * 2);
      px[k] = 128 + 127 * THREE.MathUtils.clamp(sum ? (nx / sum) * 0.95 + x * 0.9 : 0, -1, 1);
      px[k + 1] = 128 + 127 * THREE.MathUtils.clamp(sum ? (ny / sum) * 0.95 + y * 0.9 : 0, -1, 1);
      px[k + 2] = 255 * top;
      px[k + 3] = 255 * (1 - Math.exp(-thick * 1.5)) * THREE.MathUtils.smoothstep(rim, 0, 0.3);
    }
  }
  const tex = new THREE.DataTexture(px, W, W);
  tex.minFilter = tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Snow kicked up by the board's edge. Two kinds of particle, like real spray:
 * crisp grains and clumps that fly fast and fall in an arc, and a fine
 * powder mist that hangs, spreads and fades. Each grain gets its own
 * brightness so the spray sparkles instead of reading as one white blob.
 * Phones pay for this shader per pixel: keep it to one soft falloff. Nothing
 * is drawn or sent to the GPU while no snow is in the air.
 *
 * Braking adds three more from the same pool and the same draw (`billow`):
 * puffs that swell into a soft cloud lit by the sun, lumps and light flakes.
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
  private readonly kind: Uint8Array;
  private readonly jet: Float32Array;
  /** Size a puff swells to (m). */
  private readonly full: Float32Array;
  private next = 0;
  /** Set by emit: shapes and brightness only change when a grain is thrown. */
  private thrown = false;
  /** Grains still in the air after the last update. */
  alive = 0;

  /** Request one real, fully transparent fragment draw on the active target.
   * Drivers may defer compiling the pixel shader if every vertex clips. */
  readonly priming = { value: false };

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
    this.kind = new Uint8Array(n);
    this.jet = new Float32Array(n * 3);
    this.full = new Float32Array(n);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.p, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('alpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('size', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('crisp', new THREE.BufferAttribute(this.crisp, 1).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('jet', new THREE.BufferAttribute(this.jet, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('tone', new THREE.BufferAttribute(this.tone, 1).setUsage(THREE.DynamicDrawUsage));
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { priming: this.priming, scale: { value: 400 }, puff: { value: puffTexture() }, sun: { value: SKY.sunDir } },
      vertexShader: /* glsl */ `
        uniform bool priming;
        attribute vec3 jet; varying vec2 vFlow;
        attribute float alpha; attribute float size; attribute float crisp; attribute float tone;
        varying float vA; varying float vC; varying float vT; uniform float scale;
        uniform vec3 sun; varying vec3 vSun; varying vec4 vPick;
        void main() {
          vA = alpha; vC = crisp; vT = tone;
          if (priming && gl_VertexID == 0) {
            vA = 0.; vC = 2.; vT = 1.;
            vFlow = vec2(1., 0.); vSun = vec3(0., 0., 1.); vPick = vec4(1., 0., 0., 0.);
            gl_Position = vec4(0., 0., -.99, 1.);
            gl_PointSize = 4.;
            return;
          }
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          if (vA < .004 || mv.z >= -.35) {
            gl_Position = vec4(2.,2.,2.,1.); gl_PointSize = 1.; return;
          }
          gl_PointSize = size * scale / -mv.z;
          if (crisp > 1.5) {
            // Each puff has its own shape and turn. The light turns with it.
            float r = fract(tone * 91.7), a = (r - 0.5) * 1.5;
            vPick = vec4(cos(a), sin(a), step(0.5, fract(r * 7.0)) * 0.5, step(0.5, fract(r * 13.0)) * 0.5);
            vec3 s = (viewMatrix * vec4(sun, 0.0)).xyz;
            vSun = vec3(vPick.x * s.x - vPick.y * s.y, -vPick.y * s.x - vPick.x * s.y, s.z);
            // Powder that drifts up to the lens thins out: it never covers the run, and costs nothing there.
            if (crisp > 3.5) {
              vec3 axis = mat3(viewMatrix) * jet;
              vFlow = normalize(vec2(axis.x, -axis.y) + vec2(.001));
            }
            if (crisp < 2.5 || crisp > 3.5) vA *= smoothstep(1.2, 3.25, -mv.z);
            if (vA < 0.004) gl_PointSize = 0.0;
          }
          gl_Position = projectionMatrix * mv;
          // A puff is a ball, not a card: its depth is nearer than its middle, so the ground doesn't slice it.
          if (crisp > 1.5) {
            vec4 front = projectionMatrix * vec4(mv.xy, mv.z + min(size * 0.45, -mv.z * 0.4), 1.0);
            gl_Position.z = front.z / front.w * gl_Position.w;
          }
        }`,
      fragmentShader: /* glsl */ `
        varying float vA; varying float vC; varying float vT;
        varying vec2 vFlow; uniform sampler2D puff; varying vec3 vSun; varying vec4 vPick;
        void main() {
          vec2 d = gl_PointCoord - 0.5;
          float r = length(d);
          if (r > 0.5) discard;
          if (vC > 1.5) {
            // A heap of powder: warm where it faces the sun, blue in its creases and underneath.
            vec4 h = texture2D(puff, (vec2(vPick.x * d.x + vPick.y * d.y, vPick.x * d.y - vPick.y * d.x) + 0.5) * 0.484 + 0.008 + vPick.zw);
            vec2 n = h.xy * 2.0 - 1.0;
            float lump = step(2.5, vC) * (1.0 - step(3.5, vC));
            float light = dot(vec3(n, sqrt(max(0.0, 1.0 - dot(n, n)))), vSun) * 0.5 + 0.5;
            light = clamp(light * 1.25 - 0.12 - d.y * 0.7 - (1.0 - h.z) * 0.4, 0.0, 1.0);
            float a = mix(h.a * clamp((0.47 - d.y) * 3.0, 0.0, 1.0), clamp((h.a - 0.3) * 3.4, 0.0, 1.0), lump);
            if (vC > 3.5) {
              // Flatten the leading sheet along its flight. Fine particles
              // diffuse into ragged translucent veils behind it.
              float sheet = 1.0 - step(4.5, vC);
              float crossJet = dot(d, vec2(-vFlow.y, vFlow.x));
              float radial = max(0.0, 1.0 - 4.0 * dot(d,d) - (2.5 + 15. * sheet) * crossJet * crossJet);
              a = radial * (.42 + .58 * h.a) * (.71 + .29 * h.z);
              light = clamp(.39 + .31 * light - .91 * d.y + .15 * (h.z - .5), .0, 1.);
              light *= light;
            }
            gl_FragColor = vec4(mix(vec3(.29,.34,.41), vec3(2.36,2.24,1.97), light) * mix(1.0, vT, 0.4), vA * a);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
            return;
          }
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

  /** The oldest grain's place. A puff still in the air keeps its own: a phone's small pool would cut the cloud off in plain sight. */
  private slot() {
    let i = this.next;
    for (let k = 0; k < this.n && this.kind[i] === PUFF && this.life[i] > 0; k++) i = (i + 1) % this.n;
    this.next = (i + 1) % this.n;
    return i;
  }

  /**
   * Emit `count` particles from `at`, thrown along `dir` with some spread.
   * `mist` = share that are fine powder (the rest are grains and clumps).
   * `along` = half the length of the contact it leaves from (a board edge, a
   * body); without it the snow leaves from a small patch.
   */
  emit(count: number, at: THREE.Vector3, dir: THREE.Vector3, speed: number, mist = 0.3, carry?: THREE.Vector3, along?: THREE.Vector3, bed = -1) {
    if (count > 0) this.thrown = true;
    for (let k = 0; k < count; k++) {
      const i = this.slot();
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
      this.kind[i] = this.crisp[i] = isMist ? MIST : GRAIN;
      this.tone[i] = 0.82 + Math.random() * 0.22;
      if (bed >= 0 && along) {
        // Repartition the same edge grains. The middle of the sheet stays
        // dense, its crest tears into grains and the finest dust lags behind.
        const deep = THREE.MathUtils.smoothstep(bed, .065, .25);
        const u = (this.tone[i] - .82) / .22;
        const fast = Math.min(1, speed / (carry ? 2.1 : 6.6));
        const chunk = !isMist && u < .29;
        const dust = isMist && u < .065 + .082 * deep;
        const sheet = isMist && !dust && u < .51;
        const misty = dust || sheet;
        const kick = (.73 + .27 * fast) * (.87 + .28 * deep);
        const outward = (misty ? 3.2 + 4.6 * u : 2.9 + .69 * s) * kick;
        const loft = (misty ? 1.29 + u * 2.85 : .59 * up + .45) * (.88 + deep * .59) * kick;
        const drift = carry ? 2.35 : 0;
        this.jet[base] = dir.x - along.x * .75;
        this.jet[base + 1] = dir.y + loft * .24;
        this.jet[base + 2] = dir.z - along.z * .75;
        this.v[base] = dir.x * outward + (carry ? carry.x * drift : 0) + .35 * j;
        this.v[base + 1] = dir.y * outward + (carry ? carry.y * drift : 0) + loft;
        this.v[base + 2] = dir.z * outward + (carry ? carry.z * drift : 0) + .46 * j;
        this.kind[i] = dust ? VEIL : sheet ? SHEET : chunk ? CLUMP : GRAIN;
        this.crisp[i] = dust ? 5 : sheet ? 4 : chunk ? CLUMP : GRAIN;
        this.maxLife[i] = this.life[i] = dust ? .77 + .67 * deep + u : sheet ? .29 + .17 * deep + .1 * j : .42 + .18 * u + .24 * deep;
        this.full[i] = (dust ? .77 + .63 * deep : .41 + .30 * deep) * (.94 + .22 * j);
        this.size[i] = misty ? this.full[i] * .43 : chunk ? .053 + u * .13 : .025 + .028 * u;
      }
    }
  }

  /**
   * Snow heaved up by a braking board: `kind` puffs, lumps or flakes from along
   * the edge `along`, thrown the way `dir` points and fanned out past its ends.
   * `size` is how big a puff swells or a lump is (m), `rise` how fast it goes up (m/s).
   */
  billow(kind: Billow, count: number, at: THREE.Vector3, dir: THREE.Vector3, speed: number, rise: number, size: number, carry: THREE.Vector3, along: THREE.Vector3) {
    if (count > 0) this.thrown = true;
    for (let k = 0; k < count; k++) {
      const i = this.slot(), b = i * 3;
      const j = Math.random() * 2 - 1, fan = j * (kind === PUFF ? 3.8 : 3), r = Math.random();
      const s = speed * (0.35 + Math.random()), take = kind === PUFF ? 0.62 + r * 0.38 : 0.7 + r * 0.35, loose = kind === FLAKE ? 2 : 0.8;
      this.p[b] = at.x + along.x * j + (Math.random() - 0.5) * 0.16;
      this.p[b + 1] = at.y + along.y * j + (kind === PUFF ? size * 0.2 : 0.03);
      this.p[b + 2] = at.z + along.z * j + (Math.random() - 0.5) * 0.16;
      this.v[b] = carry.x * take + dir.x * s + along.x * fan + (Math.random() - 0.5) * loose;
      this.v[b + 1] = carry.y * take + dir.y * s + along.y * fan + rise * (0.45 + Math.random() * 0.9);
      this.v[b + 2] = carry.z * take + dir.z * s + along.z * fan + (Math.random() - 0.5) * loose;
      this.maxLife[i] = this.life[i] = (kind === PUFF ? 0.8 : kind === CLUMP ? 0.5 : 0.7) + Math.random() * 0.6;
      this.full[i] = size * (0.7 + Math.random() * 0.6);
      this.size[i] = kind === PUFF ? this.full[i] * 0.3 : this.full[i];
      this.kind[i] = kind;
      this.crisp[i] = kind === FLAKE ? 1 : kind;
      if (kind === SHEET || kind === VEIL) {
        this.crisp[i] = kind === VEIL ? 5 : 4;
        this.size[i] *= 0.56;
        this.jet[b] = dir.x;
        this.jet[b + 1] = dir.y + rise * 0.35;
        this.jet[b + 2] = dir.z;
        if (kind === SHEET) this.maxLife[i] = this.life[i] *= 0.46;
      }
      this.tone[i] = kind === FLAKE ? 1 + Math.random() * 0.12 : 0.85 + Math.random() * 0.2;
    }
  }

  update(dt: number) {
    if (!this.alive && !this.thrown) return;
    const drag = Math.exp(-2.2 * dt), mistDrag = Math.exp(-3.5 * dt);
    const puffDrag = Math.exp(-1.5 * dt), clumpDrag = Math.exp(-0.7 * dt), swell = 1 - Math.exp(-4.5 * dt);
    let alive = 0;
    for (let i = 0; i < this.n; i++) {
      if (this.life[i] <= 0) {
        this.alpha[i] = 0;
        continue;
      }
      this.life[i] -= dt;
      alive++;
      const kind = this.kind[i], mist = kind === MIST || kind === VEIL;
      // Grains fly ballistic (little drag, full gravity); mist slows fast and barely falls.
      const dg = mist ? mistDrag : kind === PUFF ? puffDrag : kind === CLUMP || kind === SHEET ? clumpDrag : drag;
      this.v[i * 3] *= dg;
      this.v[i * 3 + 2] *= dg;
      this.v[i * 3 + 1] = this.v[i * 3 + 1] * dg - (mist ? 1.2 : kind === PUFF ? 1.3 : kind === FLAKE ? 2.6 : 9) * dt;
      if (kind === VEIL) this.v[i * 3] -= (1 - mistDrag) * .86;
      this.p[i * 3] += this.v[i * 3] * dt;
      this.p[i * 3 + 1] += this.v[i * 3 + 1] * dt;
      this.p[i * 3 + 2] += this.v[i * 3 + 2] * dt;
      const t = this.life[i] / this.maxLife[i];
      if (kind === SHEET || kind === VEIL) {
        this.alpha[i] = Math.min(1, t * 1.9) * Math.min(1, (1 - t) * 8) * (mist ? .26 : .72);
        this.size[i] += (this.full[i] - this.size[i]) * swell * (mist ? .64 : 1.7);
      } else if (mist) {
        this.alpha[i] = Math.min(1, t * 1.4) * Math.min(1, (1 - t) * 6) * 0.22;
        this.size[i] += dt * 0.6; // powder spreads as it hangs; faster spreading costs a phone many more pixels
      } else if (kind === PUFF) {
        this.alpha[i] = Math.min(1, t * 1.6) * Math.min(1, (1 - t) * 9) * 0.88;
        this.size[i] += (this.full[i] - this.size[i]) * swell;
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
    g.getAttribute('jet').needsUpdate = true;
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

  constructor(private max = 420, private readonly lifetime = 30) {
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
    this.until[this.next] = stays ? Infinity : this.clock + this.lifetime - 4;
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
