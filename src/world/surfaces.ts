import * as THREE from 'three';
import { mulberry32 } from './noise';
import { SKY } from './sky';

/**
 * Generated surface detail, shared by both trails: the mountain's rock and
 * snow relief, tree boughs, and the timber, steel and box skins of the park.
 * Everything is drawn once at load into small tiling textures. No files, no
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
  const size = 512, h = new Float32Array(size * size), data = new Uint8Array(size * size * 4);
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

/**
 * Rock faces, couloirs and wind-packed relief for the mountain, decided per
 * pixel so cliffs have crisp edges on a coarse mesh. Two reads of one texture.
 * `rockSun` packs the cliff threshold and baked direct sun visibility.
 */
export function addMountainRelief(mat: THREE.MeshStandardMaterial) {
  const relief = { value: mountainRelief() };
  mat.onBeforeCompile = (shader) => {
    shader.defines = { ...shader.defines, PRINT_ALP: 1 };
    shader.uniforms.snowSun = { value: SKY.sunDir };
    shader.uniforms.relief = relief;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 rockSun; varying vec2 vRockSun; varying vec3 vAlp;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvRockSun = rockSun; vAlp = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D relief; uniform vec3 snowSun; varying vec2 vRockSun; varying vec3 vAlp;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec4 big = texture2D(relief, vAlp.xz * 0.0021 + vAlp.y * vec2(0.0006, -0.0014));
        // Bent by the first read, so the small tile never lines up into rows.
        vec4 fine = texture2D(relief, vAlp.zx * 0.0105 + vAlp.y * vec2(0.014, 0.004) + big.ra * 0.58);
        float cliff = smoothstep(-0.08, 0.08, vRockSun.x + (big.r - 0.55) * 1.45 + (fine.r - 0.5) * 0.85);
        // Bedding planes: soft bands that follow the height, bent by the relief.
        float band = 0.5 + 0.5 * sin(vAlp.y * 0.085 + big.a * 14.0);
        vec3 stone = mix(vec3(0.025, 0.05, 0.085), vec3(0.17, 0.23, 0.28), band * 0.45 + fine.a * 0.55) * (0.35 + fine.r * 1.3);
        diffuseColor.rgb = mix(diffuseColor.rgb * (0.78 + 0.4 * big.r), stone, cliff);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        vec2 lean = (big.gb - 0.5) * 1.1 + (fine.bg - 0.5) * mix(0.45, 1.3, cliff);
        normal = normalize(normal - (viewMatrix * vec4(lean.x, 0.0, lean.y, 0.0)).xyz);`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        // Keep the lit and shaded facets distinct through the valley haze.
        float facet = smoothstep(0.14, 0.33, dot(normal, (viewMatrix * vec4(snowSun, 0.0)).xyz));
        reflectedLight.directDiffuse *= vRockSun.y * mix(0.38, 1.12, facet);
        reflectedLight.indirectDiffuse *= mix(vec3(0.49, 0.75, 0.88), vec3(1.0), facet * vRockSun.y);
        reflectedLight.directSpecular *= vRockSun.y;`);
  };
  mat.customProgramCacheKey = () => 'mountain-relief';
}

/**
 * The groomed run: 6 m of snow, one groomer pass wide. Corduroy ridges run down
 * the fall line and break up where the snow has been ridden to packed powder
 * and loose crumbs. Heights are in metres, so the slopes come out true.
 */
export const SNOW_TILE = 6;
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
  const h = new Float32Array(size * size), map = new Uint8Array(size * size * 4), normal = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = y * size + x, u = x / size;
    const packed = smooth(at(pack, x, y), 0.34, 0.58);
    const ridge = Math.abs(Math.cos((u + (at(wander, x, y) - 0.5) * 0.02) * ridges * Math.PI));
    const lump = clod[i], loose = smooth(crumb[i], 0.62, 0.95) * (0.25 + 0.75 * packed) + smooth(lump, 0.7, 1) * packed;
    const grain = rand();
    // The spill line a groomer leaves between two passes.
    const edge = (Math.min(u, 1 - u) * SNOW_TILE) / 0.07, seam = edge < 3 ? Math.exp(-edge * edge) * (0.4 + lump) : 0;
    const lumps = at(swell, x, y);
    h[i] = ridge * 0.012 * (1 - packed * 0.9) + loose * 0.011 + lumps * 0.074 + grain * 0.0012 + seam * 0.015;
    // Grooves hold blue skylight; packed powder and crumbs catch the sun.
    const lit = 0.83 + ridge * 0.17 * (1 - packed * 0.9) + packed * 0.081 + loose * 0.04 + (lumps - 0.5) * 0.21 + (grain - 0.5) * 0.082;
    map[i * 4] = Math.min(255, 255 * (lit * 1.34 - 0.324));
    map[i * 4 + 1] = Math.min(255, 255 * (lit * 1.17 - 0.153));
    map[i * 4 + 2] = Math.min(255, 255 * (lit * 0.9 + 0.105));
    map[i * 4 + 3] = 255;
    // Pack a softer wind field alongside the normal. Powder already samples
    // this texture on a second scale, so the field needs no extra lookup.
    normal[i * 4 + 3] = 255 * at(pack, x, y);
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
  return { map: dataTexture(map, size, true, 8), normal: dataTexture(normal, size, false, 8) };
}

/** The same snow for a mesh whose UVs are in metres. Shares the upload, so it costs no memory. */
export function inMetres(t: THREE.Texture) {
  const k = t.clone();
  k.repeat.setScalar(1 / SNOW_TILE);
  return k;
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
 * The wall of a groove that faces away from the low sun is blue, the other
 * catches it, so they read as cut snow from the chase camera. Looks only.
 */
export function buildRiddenLines(surface: (x: number, z: number) => number, halfWidth: number, length: number, count: number) {
  const rand = mulberry32(77), pos: number[] = [], nor: number[] = [], col: number[] = [], idx: number[] = [];
  const groove: number[] = [];
  // Offset across the groove (half widths), then colour and strength.
  const section = [[-1, 0.12, 0.28, 0.53, 0], [-0.38, 0.12, 0.21, 0.31, 0.76], [0.15, 1, 1, 1, 0.93], [1.25, 1, 1, 1, 0]];
  for (let n = 0; n < count; n++) {
    const from = n < 6 ? -2 : 4 + rand() * (length - 60), to = Math.min(length - 6, from + 70 + rand() * 190);
    const swing = 0.6 + rand() * rand() * 5, wave = (Math.PI * 2) / (13 + swing * 4 + rand() * 8), phase = rand() * 6;
    const x0 = n < 6 ? (n - 2.5) * 3.4 : (rand() * 2 - 1) * (halfWidth - swing - 6) * (0.35 + 0.65 * rand()), drift = (rand() - 0.5) * 0.06, half = 0.15 + rand() * 0.14, deep = 0.7 + rand() * 0.3;
    const first = pos.length / 3, steps = Math.ceil(to - from);
    for (let i = 0; i <= steps; i++) {
      const z = from + i, a = z * wave + phase, x = x0 + Math.sin(a) * swing + (z - from) * drift;
      // Cut deepest through the belly of each turn, nearly flat across the change of edge.
      const cut = deep * (0.38 + 0.62 * Math.abs(Math.sin(a))) * Math.min(1, i / 6, (steps - i) / 6);
      // A compacted line with a broken, slightly raised lip of sunlit snow.
      const chipped = 0.8 + 0.2 * Math.sin(z * 4.62 + phase) + 0.12 * Math.sin(z * 1.43);
      for (const [o, r, g, b, k] of section) {
        const px = THREE.MathUtils.clamp(x + o * half * (0.6 + cut * chipped), -halfWidth + 1, halfWidth - 1);
        pos.push(px, surface(px, z) + 0.026 + (o > 0 && k ? 0.032 * cut * chipped : 0), z);
        nor.push(0, 1, 0);
        col.push(r, g, b, k * cut * chipped);
        groove.push(o);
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
  geo.setAttribute('groove', new THREE.Float32BufferAttribute(groove, 1));
  geo.setIndex(idx);
  const mat = new THREE.MeshLambertMaterial({
    vertexColors: true, transparent: true, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });
  // Seen edge-on, antialiasing reads past the ends of a thin strip: without the clamp that sparks bright and black dots.
  mat.onBeforeCompile = (shader) => {
    // Paired edge scratches in the existing strip. Fade below pixel size
    // so a distant pencil line cannot sparkle as the camera moves.
    shader.vertexShader = 'attribute float groove; varying float acrossCut;\n' + shader.vertexShader
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n acrossCut = groove;');
    shader.fragmentShader = 'varying float acrossCut;\n' + shader.fragmentShader
      .replace('#include <color_fragment>', `
        diffuseColor *= clamp(vColor, 0.0, 1.0);
        float footprint = max(fwidth(acrossCut), .025);
        float nib = min(abs(acrossCut + .38), abs(acrossCut - .43)*1.6);
        float score = (1. - smoothstep(.017,.065+footprint,nib)) * min(1., .12/footprint);
        diffuseColor.rgb = mix(diffuseColor.rgb,vec3(.036,.073,.098),score);
        diffuseColor.a = min(1.,diffuseColor.a * (1.14+score*.76));`);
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
    data[i + 3] = 255;
  }
  const t = dataTexture(data, 1, true);
  t.image = { data, width: w, height: h };
  return t;
}

/** Weathered timber grain along v, light enough to tint: posts, fences, boards. */
export function timberSkin() {
  const grain = tileNoise(32, 5), wide = tileFbm(4, 3, 9), knot = tileNoise(8, 12);
  return skin(128, 256, (u, v, c) => {
    const g = grain(u, v * 0.09) * 0.55 + wide(u * 2, v * 0.4) * 0.45;
    const crack = THREE.MathUtils.smoothstep(grain(u + 0.37, v * 0.05), 0.82, 0.95);
    const k = 0.62 + g * 0.62 - crack * 0.42 - THREE.MathUtils.smoothstep(knot(u, v), 0.86, 1) * 0.35;
    c[0] = k * 1.02; c[1] = k; c[2] = k * 0.97;
  });
}

/** Painted rail worn to bare steel along the top. */
export function railSkin(paint: THREE.ColorRepresentation) {
  const p = new THREE.Color(paint).convertLinearToSRGB(), n = tileFbm(8, 3, 21), line = tileNoise(32, 8);
  return skin(64, 128, (u, v, c) => {
    // The tube lies on its side: u = 0.5 is up.
    const top = 1 - Math.abs(u - 0.5) * 2, worn = THREE.MathUtils.smoothstep(top + (n(u, v) - 0.5) * 0.5, 0.6, 0.78);
    const steel = 0.78 + line(u, v * 0.1) * 0.22;
    c[0] = THREE.MathUtils.lerp(p.r, steel * 0.96, worn);
    c[1] = THREE.MathUtils.lerp(p.g, steel, worn);
    c[2] = THREE.MathUtils.lerp(p.b, steel * 1.04, worn);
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
  return skin(64, 256, (u, v, c) => {
    const panel = (v * 6) % 1, k = 0.82 + wear(u, v) * 0.4 - (panel < 0.035 || Math.abs(u - 0.5) < 0.02 ? 0.45 : 0);
    const col = (v > 0.36 && v < 0.42) || (v > 0.84 && v < 0.93) ? b : p, snow = THREE.MathUtils.smoothstep(0.09 + wear(u, 0.5) * 0.07 - v, 0, 0.02);
    c[0] = THREE.MathUtils.lerp(col.r * k, 0.93, snow);
    c[1] = THREE.MathUtils.lerp(col.g * k, 0.95, snow);
    c[2] = THREE.MathUtils.lerp(col.b * k, 1, snow);
  });
}

/** Slick box top: dark plastic scratched along its length between two steel edges. */
export function boxTopSkin(paint: THREE.ColorRepresentation) {
  const p = new THREE.Color(paint).convertLinearToSRGB(), line = tileNoise(64, 31), patch = tileFbm(4, 3, 33);
  return skin(128, 128, (u, v, c) => {
    const edge = Math.min(u, 1 - u), k = 0.85 + patch(u, v) * 0.4 + THREE.MathUtils.smoothstep(line(u, v * 0.06), 0.7, 0.95) * 0.5;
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
  g.fillStyle = '#e9f1fa';
  if (shown === 1) for (let x = 0; x < 1024; x += 7) { const h = 5 + rand() * 7; g.fillRect(x, 64 - h, 8, h); }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

let boughs: THREE.Texture | undefined;
/**
 * Two spruce boughs from above, stem at the bottom: needles raked back from the
 * spine with snow lying along it, heavy on the left one, half shed on the right.
 * The whole forest shares it.
 */
export function boughSkin() {
  if (boughs) return boughs;
  const clump = tileFbm(7, 3, 61), fleck = tileNoise(64, 67), smooth = THREE.MathUtils.smoothstep;
  return (boughs = skin(256, 256, (u, v, c) => {
    if (u < 0.01 && v < 0.02) { c[0] = c[1] = c[2] = 1; return; }
    const heavy = u < 0.5, w = Math.abs((((u * 2) % 1) - 0.5) / 0.47);
    // Twigs leave the spine at a slant; the snow bridges them near the spine only.
    const twig = 0.5 + 0.5 * Math.cos((v - w * 0.32) * 11 * Math.PI * 2);
    const lie = (heavy ? 1.07 : 0.68) - w * 0.85 - smooth(v, 0.8, 1) * 0.3 + (clump(u, v) - 0.5) * 1.1 + twig * 0.34;
    const snow = smooth(lie, 0.6, 0.74), needle = 0.45 + twig * 0.55 + (fleck(u, v) - 0.5) * 0.5;
    c[0] = THREE.MathUtils.lerp(0.08 + needle * 0.09, 0.95, snow);
    c[1] = THREE.MathUtils.lerp(0.16 + needle * 0.14, 0.965, snow);
    c[2] = THREE.MathUtils.lerp(0.18 + needle * 0.12, 1, snow);
  }));
}
