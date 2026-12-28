import * as THREE from 'three';
import { mulberry32 } from './noise';

/**
 * Generated surface detail, shared by both trails: the mountain's rock and
 * snow relief, tree boughs, and the timber, steel and box skins of the park.
 * Close detail is generated once at load. The far cirque uses a KTX2 atlas. No
 * extra passes, and nothing here runs per frame.
 */

/** Tiling value noise: a `period` x `period` lattice that wraps, sampled with u, v in 0..1. */
export function tileNoise(period: number, seed: number) {
  const rand = mulberry32(seed * 7919 + period);
  const g = Float32Array.from({ length: period * period }, () => rand());
  return (u: number, v: number) => {
    const x = (u - Math.floor(u)) * period, y = (v - Math.floor(v)) * period;
    const i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j;
    const i1 = (i + 1) % period, j1 = ((j + 1) % period) * period, j0 = (j % period) * period, i0 = i % period;
    const s = fx * fx * (3 - 2 * fx), t = fy * fy * (3 - 2 * fy);
    const a = g[j0 + i0], b = g[j0 + i1], c = g[j1 + i0], d = g[j1 + i1];
    return a + (b - a) * s + (c - a) * t + (a - b - c + d) * s * t;
  };
}

/** Tiling fractal noise, about 0..1. */
export function tileFbm(period: number, octaves: number, seed: number, ridged = false) {
  const n = Array.from({ length: octaves }, (_, i) => tileNoise(period << i, seed + i));
  const norm = 2 - 2 ** (1 - octaves);
  return (u: number, v: number) => {
    let sum = 0, amp = 1;
    for (const f of n) {
      const k = f(u, v);
      sum += (ridged ? 1 - Math.abs(k * 2 - 1) : k) * amp;
      amp *= 0.5;
    }
    return sum / norm;
  };
}

/** The same noise for every texel of a `size` square, a row at a time. Much quicker than asking texel by texel. */
function tileField(size: number, period: number, octaves: number, seed: number, ridged = false) {
  const out = new Float64Array(size * size), norm = 2 - 2 ** (1 - octaves);
  const c0 = new Uint16Array(size), c1 = new Uint16Array(size), sx = new Float64Array(size);
  for (let o = 0; o < octaves; o++) {
    const p = period << o, amp = 0.5 ** o / norm, rand = mulberry32((seed + o) * 7919 + p);
    const g = Float32Array.from({ length: p * p }, () => rand());
    for (let x = 0; x < size; x++) { const k = x / size * p, i = Math.floor(k), f = k - i; c0[x] = i; c1[x] = (i + 1) % p; sx[x] = f * f * (3 - 2 * f); }
    for (let y = 0; y < size; y++) {
      const k = y / size * p, j = Math.floor(k), f = k - j, t = f * f * (3 - 2 * f), j0 = j * p, j1 = ((j + 1) % p) * p, row = y * size;
      for (let x = 0; x < size; x++) {
        const a = g[j0 + c0[x]], b = g[j0 + c1[x]], c = g[j1 + c0[x]], d = g[j1 + c1[x]], s = sx[x];
        const n = a + (b - a) * s + (c - a) * t + (a - b - c + d) * s * t;
        out[row + x] += (ridged ? 1 - Math.abs(n * 2 - 1) : n) * amp;
      }
    }
  }
  return out;
}

function dataTexture(data: Uint8Array, size: number, srgb: boolean, anisotropy = 4) {
  const t = new THREE.DataTexture(data, size, size);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = anisotropy;
  t.needsUpdate = true;
  return t;
}

/** Relief in R, its slope in G and B, a second noise for rock tone in A. */
function mountainRelief() {
  const size = 256, h = new Float32Array(size * size), data = new Uint8Array(size * size * 4);
  const ridge = tileField(size, 4, 6, 3, true), broad = tileField(size, 3, 4, 11), tone = tileField(size, 6, 3, 29);
  for (let i = 0; i < h.length; i++) h[i] = ridge[i] * 0.65 + broad[i] * 0.35;
  let lo = 1, hi = 0;
  for (const k of h) { lo = Math.min(lo, k); hi = Math.max(hi, k); }
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = y * size + x, a = ((x + 1) % size), b = (x + size - 1) % size;
    const dx = h[y * size + a] - h[y * size + b];
    const dy = h[((y + 1) % size) * size + x] - h[((y + size - 1) % size) * size + x];
    data[i * 4] = ((h[i] - lo) / (hi - lo)) * 255;
    data[i * 4 + 1] = THREE.MathUtils.clamp(127.5 + dx * 1500, 0, 255);
    data[i * 4 + 2] = THREE.MathUtils.clamp(127.5 + dy * 1500, 0, 255);
    data[i * 4 + 3] = tone[i] * 255;
  }
  return dataTexture(data, size, false);
}

/** One field per device. A failed or slow fetch leaves the analytic material
 * in place. Vite fingerprints the transcoder already supplied by Three. */
async function loadCirque(renderer: THREE.WebGLRenderer, phone: boolean) {
  const { KTX2Loader } = await import('three/examples/jsm/loaders/KTX2Loader.js');
  const js = new URL('../../node_modules/three/examples/jsm/libs/basis/basis_transcoder.js', import.meta.url);
  const wasm = new URL('../../node_modules/three/examples/jsm/libs/basis/basis_transcoder.wasm', import.meta.url);
  const manager = new THREE.LoadingManager();
  manager.setURLModifier(url => url.endsWith('basis_transcoder.js') ? js.href
    : url.endsWith('basis_transcoder.wasm') ? wasm.href : url);
  const loader = new KTX2Loader(manager).setWorkerLimit(1).detectSupport(renderer);
  const size = phone ? 2048 : 4096;
  try {
    const map = await loader.loadAsync(`${import.meta.env.BASE_URL}assets/cirque/relief-${size}.ktx2`);
    map.anisotropy = 4;
    return map;
  } finally {
    loader.dispose();
  }
}

/** Nonrepeating polar atlas on the front range with one close detail tile.
 * Only the material sees the high-resolution normals, never the collider. */
export function addMountainRelief(mat: THREE.MeshStandardMaterial, phone: boolean) {
  const relief = { value: mountainRelief() };
  const rockMap: { value: THREE.Texture } = { value: relief.value };
  const ready = { value: 0 };
  mat.onBeforeRender = (renderer) => {
    // Desktop extras can start after RIDE becomes available. Unhook at once.
    if (!phone && !document.getElementById('loading')?.classList.contains('hidden')) return;
    mat.onBeforeRender = THREE.Material.prototype.onBeforeRender;
    loadCirque(renderer, phone).then(map => {
      rockMap.value = map;
      ready.value = 1;
    }).catch(err => console.warn('Using local relief until the next ride', err));
  };
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.relief = relief;
    shader.uniforms.rockMap = rockMap;
    shader.uniforms.baked = ready;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        attribute vec2 rockSun;
        varying vec4 vCliff;
        varying vec3 vAlp;`)
      .replace('#include <project_vertex>', `#include <project_vertex>
        vec2 delta = position.xz - vec2(0., 300.);
        vec2 uvCliff = vec2(0.5 + atan(delta.x, delta.y) / radians(106.), (length(delta) - 2060.) / 3072.);
        vCliff = vec4(rockSun, uvCliff);
        vAlp = position;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform sampler2D relief, rockMap;
        uniform float baked;
        varying vec4 vCliff;
        varying vec3 vAlp;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        // The polar map never wraps. Fade on to the unmodified flanking
        // slopes at its borders, including the meridian behind the rider.
        vec2 atlasEdge = min(vCliff.zw, 1.0 - vCliff.zw);
        float field = baked * step(300., vAlp.z) * smoothstep(0., 0.065, min(atlasEdge.x, atlasEdge.y));
        vec3 atlas = texture2D(rockMap, vCliff.zw).rgb;
        vec2 p = vAlp.xz + vAlp.y * vec2(0.32, -0.87);
        vec4 fine = texture2D(relief, p * 0.0093 + vec2(0.07, 0.05) * sin(vAlp.zx * 0.034));
        vec4 fissure = texture2D(relief, p.yx * vec2(0.003, 0.009) + vec2(0.13, -0.17) * fine.ra);
        float detail = fine.r * 0.55 + fissure.r * 0.45 - 0.5;
        float bed = vAlp.y + 0.157 * vAlp.x + 31. * detail + 5. * fissure.a;
        float layers = sin(bed * 0.051) + 0.44 * sin(bed * 0.113 + 0.3);
        float bare = smoothstep(-0.015, 0.145, vCliff.x - 0.19 * layers + 0.87 * detail);
        // Retain exposed buttresses. Catch more snow on the upward-facing
        // ledges and in sheltered bands of the original baked cirque.
        vec2 slope = atlas.rg * 2. - 1.;
        float ledge = 1. - smoothstep(.46, .96, dot(slope, slope));
        float exposed = 1. - smoothstep(.315, .71, atlas.b + .092 * ledge + .10 * layers + .14 * detail);
        float cliff = mix(bare, exposed, field);
        float wet = mix(0.26, 1. - smoothstep(0.01, 0.27, atlas.b), field);
        float occlusion = mix(1., 0.53 + 0.47 * smoothstep(0.61, 0.97, atlas.b), field);
        vec3 stone = mix(vec3(0.032, 0.049, 0.085), vec3(0.15, 0.135, 0.12),
          clamp(0.42 + layers * 0.19 + detail * 0.45 + 0.26 * vCliff.y, 0., 1.));
        stone *= (1. - wet * 0.55) * (0.72 + 0.56 * fine.a);
        diffuseColor.rgb = mix(diffuseColor.rgb * occlusion * (0.96 + 0.14 * detail), stone, cliff);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        vec2 n = slope;
        vec3 face = normalize(vec3(n.x, sqrt(max(0.004, 1. - dot(n,n))), n.y));
        vec3 viewFace = mat3(viewMatrix) * face;
        vec2 lean = (fine.gb - 0.5) * (0.41 + 0.68 * cliff) * (1. - 0.79 * field);
        normal = normalize(mix(normal, viewFace, 0.91 * field) - mat3(viewMatrix) * vec3(lean.x, 0., lean.y));`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        reflectedLight.directDiffuse *= vCliff.y;
        reflectedLight.directSpecular *= vCliff.y;
        // Snow in the recessed channels sees considerably more sky than
        // the dark wet buttresses framing it, even on the unlit side.
        // Avoid filling the shaded side of a crest as strongly as its crown.
        float skyLight = 1.44 + 1.08 * max(0., face.y) + .22 * face.x;
        // Ridges already know how much of the low sun is obscured.
        // Reduce reflected sky gently inside their lee, keeping rock detail.
        float shelter = 1. - smoothstep(.03, .98, vCliff.y);
        float skyView = 1. - shelter * mix(.31, .09, cliff);
        reflectedLight.indirectDiffuse *= skyView * mix(1., mix(skyLight, 0.52, cliff), field);`);
  };
  mat.customProgramCacheKey = () => 'mountain-relief';
}

/** A seamless bake used at three unrelated scales. RG is the slope of rounded
 * wind ribs, B the broken crust and A the pits and polished flats. */
function snowRelief() {
  const n = 512, px = new Uint8Array(n * n * 4);
  const dunes = tileField(n, 7, 3, 251), chips = tileField(n, 49, 3, 159, true);
  const grains = tileField(n, 126, 2, 135), rand = mulberry32(97);
  const byte = (x: number) => THREE.MathUtils.clamp(x * 255, 0, 255);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const k = i + j * n;
    px[k * 4] = byte(0.5 + 7 * (dunes[j * n + (i + n - 1) % n] - dunes[j * n + (i + 1) % n]));
    px[k * 4 + 1] = byte(0.5 + 7 * (dunes[(k + n * n - n) % (n * n)] - dunes[(k + n) % (n * n)]));
    px[k * 4 + 2] = byte(0.68 * chips[k] + 0.22 * grains[k] + 0.1 * rand());
    px[k * 4 + 3] = byte(dunes[k]);
  }
  return dataTexture(px, n, false, 4);
}

export const SNOW_TILE = 6;

/** Keep the existing normal field bit-for-bit for the rolling shell, tracks
 * and side walls. The trail surface has its own packed relief instead. */
export function makeSnowTextures() {
  const size = 1024, quarter = size / 4, cell = SNOW_TILE / size, ridges = 46;
  const rand = mulberry32(3), smooth = THREE.MathUtils.smoothstep;
  const crumb = tileField(size, 170, 1, 53), clod = tileField(size, 64, 1, 57);
  // The soft shapes are slow noise: sample them on a quarter grid and blend.
  const wander = tileField(quarter, 3, 3, 5), pack = tileField(quarter, 4, 4, 17), swell = tileField(quarter, 9, 4, 41);
  const at = (g: Float64Array, x: number, y: number) => {
    const X = x >> 2, Y = y >> 2, fx = (x & 3) / 4, fy = (y & 3) / 4, X1 = (X + 1) % quarter, Y1 = ((Y + 1) % quarter) * quarter;
    const a = g[Y * quarter + X], b = g[Y * quarter + X1], c = g[Y1 + X], d = g[Y1 + X1];
    return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
  };
  const h = new Float32Array(size * size), normal = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = y * size + x, u = x / size;
    const packed = smooth(at(pack, x, y), 0.34, 0.58);
    const ridge = Math.abs(Math.cos((u + (at(wander, x, y) - 0.5) * 0.02) * ridges * Math.PI));
    const lump = clod[i], loose = smooth(crumb[i], 0.62, 0.95) * (0.25 + 0.75 * packed) + smooth(lump, 0.7, 1) * packed;
    const grain = rand();
    // The spill line a groomer leaves between two passes.
    const edge = (Math.min(u, 1 - u) * SNOW_TILE) / 0.07, seam = edge < 3 ? Math.exp(-edge * edge) * (0.4 + lump) : 0;
    const lumps = at(swell, x, y);
    h[i] = ridge * 0.011 * (1 - packed * 0.8) + loose * 0.009 + lumps * 0.045 + grain * 0.0016 + seam * 0.02;
    normal[i * 4 + 3] = 255;
  }
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = y * size + x, row = y * size;
    const dx = (h[row + ((x + size - 1) % size)] - h[row + ((x + 1) % size)]) / (2 * cell);
    const dy = (h[((y + size - 1) % size) * size + x] - h[((y + 1) % size) * size + x]) / (2 * cell);
    const k = 127.5 / Math.sqrt(dx * dx + dy * dy + 1);
    normal[i * 4] = 127.5 + dx * k;
    normal[i * 4 + 1] = 127.5 + dy * k;
    normal[i * 4 + 2] = 127.5 + k;
  }
  return { map: snowRelief(), normal: dataTexture(normal, size, false, 8) };
}

/** Height of a flat-grid terrain mesh at (x, z), read from its real triangles. */
export function gridHeight(geo: THREE.PlaneGeometry) {
  const { width, height, widthSegments, heightSegments } = geo.parameters;
  const pos = geo.getAttribute('position'), z0 = pos.getZ(0);
  return (x: number, z: number) => {
    const u = THREE.MathUtils.clamp((x + width / 2) / width * widthSegments, 0, widthSegments);
    const v = THREE.MathUtils.clamp((z - z0) / height * heightSegments, 0, heightSegments);
    const ix = Math.min(widthSegments - 1, Math.floor(u)), iz = Math.min(heightSegments - 1, Math.floor(v));
    const a = iz * (widthSegments + 1) + ix, b = a + widthSegments + 1, fx = u - ix, fz = v - iz;
    const ya = pos.getY(a), yb = pos.getY(b), yc = pos.getY(b + 1), yd = pos.getY(a + 1);
    return fx + fz <= 1 ? ya + fx * (yd - ya) + fz * (yb - ya)
      : yc + (1 - fx) * (yb - yc) + (1 - fz) * (yd - yc);
  };
}

/**
 * Lines other riders left: carved grooves winding down the run, one draw call.
 * The wall of a groove that faces away from the low sun is dimmer, the other
 * catches it, so they read as cut snow from the chase camera. Looks only.
 */
export function buildRiddenLines(surface: (x: number, z: number) => number, halfWidth: number, length: number, count: number) {
  const rand = mulberry32(77), pos: number[] = [], nor: number[] = [], col: number[] = [], idx: number[] = [];
  // Offset across the groove (half widths), then colour and strength.
  const section = [[-1, 0.35, 0.36, 0.37, 0], [-0.25, 0.35, 0.36, 0.37, 0.7], [0.35, 0.89, 0.89, 0.89, 0.52], [1.1, 1, 1, 1, 0]];
  for (let n = 0; n < count; n++) {
    const from = 4 + rand() * (length - 60), to = Math.min(length - 6, from + 70 + rand() * 190);
    const swing = 0.6 + rand() * rand() * 5, wave = (Math.PI * 2) / (13 + swing * 4 + rand() * 8), phase = rand() * 6;
    const x0 = (rand() * 2 - 1) * (halfWidth - swing - 6) * (0.35 + 0.65 * rand()), drift = (rand() - 0.5) * 0.06, half = 0.066 + rand() * 0.069, deep = 0.33 + rand() * 0.23;
    const first = pos.length / 3, steps = Math.ceil(to - from);
    for (let i = 0; i <= steps; i++) {
      const z = from + i, a = z * wave + phase, x = x0 + Math.sin(a) * swing + (z - from) * drift;
      // Cut deepest through the belly of each turn, nearly flat across the change of edge.
      const cut = deep * (0.35 + 0.65 * Math.abs(Math.sin(a))) * Math.min(1, i / 6, (steps - i) / 6);
      for (const [o, r, g, b, k] of section) {
        const px = THREE.MathUtils.clamp(x + o * half * (0.8 + cut), -halfWidth + 1, halfWidth - 1);
        // A painted line with an upright normal stays sunlit across a
        // shaded wall. Follow the local slope and feather out on steep banks.
        const nx = surface(px - .5, z) - surface(px + .5, z);
        const nz = surface(px, z - .5) - surface(px, z + .5);
        const steep = THREE.MathUtils.smoothstep(nx * nx + nz * nz, .043, .24);
        pos.push(px, surface(px, z) + .024, z);
        nor.push(nx, 1, nz);
        col.push(r, g, b, k * cut * (1 - steep));
      }
      if (i) for (let s = 0; s < 3; s++) {
        const c = first + i * 4 + s, p = c - 4;
        idx.push(p, c, p + 1, p + 1, c, c + 1);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 4));
  geo.setIndex(idx);
  const mat = new THREE.MeshLambertMaterial({
    vertexColors: true, transparent: true, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });
  // Seen edge-on, antialiasing reads past the ends of a thin strip: without the clamp that sparks bright and black dots.
  mat.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', `diffuseColor *= clamp(vColor, 0.0, 1.0);
      // Let old, narrow cuts disappear before they turn into a dotted line.
      diffuseColor.a *= 1.0 - smoothstep(16.0, 46.0, vViewPosition.z);`);
  };
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'Ridden lines';
  mesh.receiveShadow = true;
  return mesh;
}

/** Small skin texture from a colour function (sRGB 0..1). */
function skin(w: number, h: number, paint: (u: number, v: number, out: number[]) => void) {
  const data = new Uint8Array(w * h * 4), c = [0, 0, 0];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    paint((x + 0.5) / w, (y + 0.5) / h, c);
    const i = (y * w + x) * 4;
    for (let k = 0; k < 3; k++) data[i + k] = THREE.MathUtils.clamp(c[k] * 255, 0, 255);
    data[i + 3] = (c[3] ?? 1) * 255;
  }
  const t = dataTexture(data, 1, true);
  t.image = { data, width: w, height: h };
  return t;
}

/** Weathered timber grain along v, light enough to tint: posts, fences, boards. */
let timber: THREE.Texture | undefined;
export function timberSkin() {
  if (timber) return timber;
  const grain = tileNoise(32, 5), wide = tileFbm(4, 3, 9), knot = tileNoise(8, 12);
  return timber = skin(128, 256, (u, v, c) => {
    const g = grain(u, v * 0.09) * 0.55 + wide(u * 2, v * 0.4) * 0.45;
    const crack = THREE.MathUtils.smoothstep(grain(u + 0.37, v * 0.05), 0.82, 0.95);
    const k = 0.62 + g * 0.62 - crack * 0.42 - THREE.MathUtils.smoothstep(knot(u, v), 0.86, 1) * 0.35;
    c[0] = k * 1.02; c[1] = k; c[2] = k * 0.97;
  });
}

/** Painted rail worn to bare steel along the top. */
export function railSkin(paint: THREE.ColorRepresentation) {
  const p = new THREE.Color(paint).convertLinearToSRGB(), n = tileFbm(8, 3, 21), line = tileNoise(32, 8);
  return skin(128, 512, (u, v, c) => {
    // The tube lies on its side: u = 0.5 is up.
    const top = 1 - Math.abs(u - 0.5) * 2, worn = THREE.MathUtils.smoothstep(top + (n(u, v) - 0.5) * 0.5, 0.6, 0.78);
    const weld = Math.abs(v - 0.5), edge = Math.min(v, 1 - v);
    const rub = line(u * 3 + v * 0.025, v * 0.4);
    const nick = THREE.MathUtils.smoothstep(line(u * 1.3, v * 6), .75, .9);
    const steel = 0.63 + rub * 0.36 + (n(u, v * 4) - 0.5) * 0.14 - .24 * nick;
    const scuff = Math.max(worn, nick * THREE.MathUtils.smoothstep(top, .28, .73));
    if (weld < 0.003 || edge < 0.009) {
      const band = weld < 0.001 || edge > 0.007 ? 0.27 : 0.68;
      c[0] = band; c[1] = band * 1.07; c[2] = band * 1.1;
      return;
    }
    if ((edge < 0.028 && top < 0.67) || (Math.abs(edge - 0.042) < 0.005 && top < 0.7)) {
      c[0] = 0.98; c[1] = 0.61; c[2] = 0.17;
      return;
    }
    c[0] = THREE.MathUtils.lerp(p.r, steel * 0.96, scuff);
    c[1] = THREE.MathUtils.lerp(p.g, steel, scuff);
    c[2] = THREE.MathUtils.lerp(p.b, steel * 1.04, scuff);
  });
}

/** Weathered granite: pale faces, dark cracks and lichen flecks, light enough to tint. */
export function stoneSkin() {
  const crack = tileFbm(5, 5, 81, true), face = tileFbm(4, 4, 83), fleck = tileNoise(48, 85);
  return skin(128, 128, (u, v, c) => {
    const k = 0.5 + face(u, v) * 0.75 - THREE.MathUtils.smoothstep(crack(u, v), 0.68, 0.85) * 0.4 + (fleck(u, v) - 0.5) * 0.16;
    c[0] = k * 1.02; c[1] = k; c[2] = k * 0.99;
  });
}

/** Foam pad laced round a pole: stitched panels, pale bands you can see at speed, snow stuck to the foot. */
export function padSkin(paint: THREE.ColorRepresentation, band: THREE.ColorRepresentation) {
  const p = new THREE.Color(paint).convertLinearToSRGB(), b = new THREE.Color(band).convertLinearToSRGB();
  const wear = tileFbm(6, 3, 71);
  const grit = tileNoise(57, 71);
  return skin(128, 512, (u, v, c) => {
    const panel = (v * 6) % 1, seam = Math.abs(u - 0.5);
    let k = 0.8 + wear(u, v * 2) * 0.4 + grit(u, v * 7) * 0.12;
    if (panel < 0.021 || seam < 0.012) k *= 0.38;
    if ((seam > 0.018 && seam < 0.027 && v * 72 % 1 > 0.31) || (panel > 0.03 && panel < 0.042)) k += 0.51;
    const scuff = grit(u + 2.6 * v, v * 5);
    if (v < 0.34 && scuff > 0.81) k += 0.66;
    if (v > 0.94 && v < 0.96) {
      c[0] = 1; c[1] = 0.62; c[2] = 0.12;
      return;
    }
    const col = (v > 0.36 && v < 0.42) || (v > 0.84 && v < 0.93) ? b : p, snow = THREE.MathUtils.smoothstep(0.09 + wear(u, 0.5) * 0.07 - v, 0, 0.02);
    c[0] = THREE.MathUtils.lerp(col.r * k, 0.93, snow);
    c[1] = THREE.MathUtils.lerp(col.g * k, 0.95, snow);
    c[2] = THREE.MathUtils.lerp(col.b * k, 1, snow);
  });
}

/** Slick box top: dark plastic scratched along its length between two steel edges. */
export function boxTopSkin(paint: THREE.ColorRepresentation) {
  const p = new THREE.Color(paint).convertLinearToSRGB(), line = tileNoise(64, 31), patch = tileFbm(4, 3, 33);
  return skin(256, 256, (u, v, c) => {
    const edge = Math.min(u, 1 - u), gap = Math.abs((v * 5 + 0.5) % 1 - 0.5);
    const scrape = line(2 * u + v * 0.09, v * 0.9);
    const k = 0.8 + patch(u, v * 3) * 0.47 + THREE.MathUtils.smoothstep(scrape, 0.7, 0.95) * 0.58;
    if (edge < 0.035 && Math.hypot(edge - 0.017, gap * 0.78) < 0.009) {
      c[0] = c[1] = c[2] = 0.19;
      return;
    }
    if (edge > 0.05 && gap < 0.011) {
      c[0] = 0.14; c[1] = 0.19; c[2] = 0.23;
      return;
    }
    if (edge < 0.035) { c[0] = 0.8; c[1] = 0.85; c[2] = 0.9; }
    else if (edge < 0.055) c[0] = c[1] = c[2] = 0.05;
    else { c[0] = p.r * k; c[1] = p.g * k; c[2] = p.b * k; }
  });
}

/** Painted box side: two-tone panel with seams, lettering and packed snow along the foot. `shown` is the share of it above the snow. */
export function boxSideTexture(dark: string, light: string, shown = 1) {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 64;
  const g = c.getContext('2d')!;
  g.fillStyle = dark;
  g.fillRect(0, 0, 1024, 64);
  g.fillStyle = light;
  g.fillRect(0, 0, 1024, 9);
  g.fillStyle = 'rgba(0,20,40,.45)';
  for (let x = 0; x < 1024; x += 128) g.fillRect(x, 9, 3, 55);
  g.fillStyle = '#eef7fb';
  g.font = `italic 800 ${shown < 1 ? 24 : 38}px 'Barlow Condensed', Arial Black, Arial, sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  for (const x of [192, 576, 960]) g.fillText('SEND IT', x, 4 + 29 * shown);
  const rand = mulberry32(12);
  for (let x = 0; x < 1024; x += 128) {
    for (const y of [5, 64 * shown - 9]) {
      g.fillStyle = '#133047';
      g.fillRect(x + 8, y - 2, 5, 5);
      g.fillStyle = '#cae0ea';
      g.fillRect(x + 9, y - 2, 3, 3);
    }
  }
  for (let i = 0; i < 156; i++) {
    g.fillStyle = i % 2 ? '#daf3ff55' : '#0b253433';
    g.fillRect(rand() * 1024, 5 + rand() * 41, 3 + rand() * 19, 1);
  }
  g.fillStyle = '#e9f1fa';
  for (let x = 0; x < 1024; x += 3) {
    const h = 5 + Math.sin(x * 0.065) * 2 + rand() * 3;
    g.fillRect(x, 64 * shown - h, 4, 64);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** Recessed end panels, corner guards and flush bolts on the box noses. */
export function boxEndSkin(paint: THREE.ColorRepresentation) {
  const p = new THREE.Color(paint).convertLinearToSRGB(), grain = tileNoise(53, 19);
  return skin(256, 64, (u, v, c) => {
    const x = Math.min(u, 1 - u), y = Math.min(v, 1 - v);
    const k = 0.86 + 0.29 * grain(u, v) - (y < 0.12 || x < 0.034 ? 0.35 : 0);
    if (Math.hypot(x - 0.026, (y - 0.14) * 0.2) < 0.013 || y < 0.048) {
      c[0] = 0.71; c[1] = 0.8; c[2] = 0.83;
    } else if (x < 0.16 && (x * 18 + v) % 1 < 0.48 && y > 0.2) {
      c[0] = 0.9; c[1] = 0.97; c[2] = 1;
    } else { c[0] = p.r * k; c[1] = p.g * k; c[2] = p.b * k; }
  });
}

let boughs: THREE.Texture | undefined;
/** Three snow loads and one strip of fissured bark. Baked once, including
 * needle spray, pocket shadows and the cold rolled edge of each snow pillow. */
export function boughSkin() {
  if (boughs) return boughs;
  const broad = tileFbm(5, 4, 81), grain = tileNoise(78, 9), line = tileNoise(24, 3);
  const smooth = THREE.MathUtils.smoothstep, mix = THREE.MathUtils.lerp;
  return (boughs = skin(512, 256, (u, v, c) => {
    const tile = Math.floor(4 * u), x = 4 * u - tile;
    c[3] = 1;
    if (tile === 3) {
      const warp = x + 0.061 * broad(x, v * 0.33) + 0.015 * line(x, v * 0.19);
      const plate = line(warp, v * 0.31), strands = grain(warp, v * 0.12);
      const fissure = 1 - smooth(plate * 0.74 + strands * 0.26, 0.19, 0.37);
      const rim = smooth(line(warp + 0.012, v * 0.31) - plate, 0.02, 0.25);
      const crack = 1 - smooth(grain(warp * 0.68, 0.085 * v), 0.095, 0.23);
      // Broken scales overlap along the trunk, with a lit lower
      // edge and short transverse cracks between the vertical ridges.
      const band = line(warp * .29, v * .72 + plate * .025);
      const split = 1 - smooth(band, .075, .18);
      const lip = smooth(line(warp * .29, v * .72 + plate * .025 + .01) - band, .04, .2);
      const k = 0.43 + 0.55 * plate + 0.29 * strands + 0.48 * rim - fissure * 0.58
        + 0.21 * band + 0.18 * lip - 0.36 * split
        - crack * 0.36 + (grain(x, v) - 0.5) * 0.34;
      const lichen = smooth(broad(x, v * 1.6) + .16 * strands, .63, .85);
      c[0] = (0.49 - .048 * lichen) * k; c[1] = (.387 + .044 * lichen) * k; c[2] = (.308 + .068 * lichen) * k;
      return;
    }
    const w = Math.abs(x - 0.5) * 2, lumps = broad(x + tile * 0.24, v * 1.32);
    const t = v - 0.35 * w - 0.06 * lumps, needle = grain(x * 0.46, t);
    const twig = line(x * 0.35, t * 0.53) * 0.64 + needle * 0.36;
    const edge = (tile === 0 ? 0.69 : tile === 1 ? 0.39 : 0.085)
      + 0.83 * (lumps - 0.5) + 0.44 * (twig - 0.5) - w - 0.53 * smooth(v, 0.71, 0.97);
    const snow = smooth(edge, -0.05, 0.07), lit = smooth(edge, 0.008, 0.21);
    // Serrate just the outer rim of a solid branch, with paired sprays
    // of needles following the ribs. The opaque centre survives minification.
    const barb = grain(x + Math.sin(37 * t) * 0.01, 1.7 * t + Math.abs(t * 14 % 1 - 0.5) * 0.05);
    const rib = 1 - smooth(Math.abs((t * 13 + 8) % 1 - .5), .025, .24);
    const k = (0.31 + 0.87 * twig + 0.58 * barb + .21 * rib) * (1 - .32 * smooth(edge, -.14, .02));
    const scallop = 0.68 + 0.51 * twig + 0.2 * barb + .09 * rib - 0.15 * smooth(v, 0.64, 0.98);
    c[3] = Math.max(snow, smooth(scallop - Math.max(w, v * v), -0.08, 0.06));
    const relief = (lumps - 0.5) * 0.24 + (barb - 0.5) * 0.07;
    c[0] = mix(0.217 * k, 0.685 + 0.29 * lit + relief, snow);
    c[1] = mix(0.321 * k, 0.688 + 0.274 * lit + relief, snow);
    c[2] = mix(0.251 * k, 0.685 + 0.26 * lit + relief, snow);
  }));
}
