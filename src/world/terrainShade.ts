import * as THREE from 'three';
import { fbm } from './noise';

/**
 * Bakes the light snow actually gets into a terrain mesh's vertex colours,
 * so the mountain isn't one flat white:
 *
 *  - hollows and the bottoms of dips get less sky and read cool blue,
 *  - crests and wind lips catch more light and read warm white,
 *  - broad patches drift a few percent lighter/darker (wind-packed vs fresh),
 *  - steep faces are scoured a little greyer.
 *
 * Works on any indexed mesh (curvature from its own triangles). Multiplies
 * into an existing colour attribute if there is one.
 */
export function bakeSnowShade(
  geo: THREE.BufferGeometry,
  opts: { cavity?: number; patches?: number; steep?: number; toWorld?: THREE.Matrix4 } = {},
) {
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  const n = pos.count;
  if (!geo.getAttribute('normal')) geo.computeVertexNormals();
  const nrm = geo.getAttribute('normal') as THREE.BufferAttribute;
  const idx = geo.getIndex();
  // Sum of neighbour offsets per vertex.
  const sum = new Float32Array(n * 3);
  const cnt = new Float32Array(n);
  const len = new Float32Array(n);
  const addEdge = (a: number, b: number) => {
    const dx = pos.getX(b) - pos.getX(a), dy = pos.getY(b) - pos.getY(a), dz = pos.getZ(b) - pos.getZ(a);
    sum[a * 3] += dx; sum[a * 3 + 1] += dy; sum[a * 3 + 2] += dz;
    cnt[a]++;
    len[a] += Math.hypot(dx, dy, dz);
  };
  if (idx) {
    for (let i = 0; i < idx.count; i += 3) {
      const a = idx.getX(i), b = idx.getX(i + 1), c = idx.getX(i + 2);
      addEdge(a, b); addEdge(b, a); addEdge(b, c); addEdge(c, b); addEdge(c, a); addEdge(a, c);
    }
  }
  let col = geo.getAttribute('color') as THREE.BufferAttribute | undefined;
  if (!col) {
    col = new THREE.BufferAttribute(new Float32Array(n * 3).fill(1), 3);
    geo.setAttribute('color', col);
  }
  const cavK = opts.cavity ?? 1;
  const patchK = opts.patches ?? 1;
  const steepK = opts.steep ?? 1;
  const cold = new THREE.Color(0x6e7aa8);
  const slate = new THREE.Color(0x55628f);
  const warm = new THREE.Color(1.0, 0.994, 0.98);
  const c = new THREE.Color();
  const w = new THREE.Vector3();
  const wn = new THREE.Vector3();
  const nm = opts.toWorld ? new THREE.Matrix3().getNormalMatrix(opts.toWorld) : null;
  for (let i = 0; i < n; i++) {
    const k = cnt[i] || 1;
    const avgLen = len[i] / k || 1;
    // Mean offset to the neighbours along the normal, relative to edge length:
    // > 0 means the neighbours sit above this vertex (a hollow).
    const cav = ((sum[i * 3] * nrm.getX(i) + sum[i * 3 + 1] * nrm.getY(i) + sum[i * 3 + 2] * nrm.getZ(i)) / k) / avgLen;
    const t = THREE.MathUtils.clamp(cav * 6 * cavK, -1, 1);
    c.setRGB(1, 1, 1);
    if (t > 0) c.lerp(cold, t * 0.42);
    else c.lerp(warm, -t);
    w.fromBufferAttribute(pos, i);
    wn.fromBufferAttribute(nrm, i);
    if (opts.toWorld) { w.applyMatrix4(opts.toWorld); wn.applyMatrix3(nm!).normalize(); }
    // Broad drift: ~60 m and ~15 m patches.
    const p = fbm(w.x * 0.016 + 7, w.z * 0.016 - 3, 3, 91) * 0.7 + fbm(w.x * 0.07, w.z * 0.07, 2, 13) * 0.3;
    const drift = 1 + (p - 0.5) * 0.09 * patchK;
    // Steep, wind-scoured faces are a little greyer and bluer.
    const steep = THREE.MathUtils.smoothstep(1 - wn.y, 0.18, 0.5) * 0.17 * steepK;
    c.lerp(slate, steep * 0.55);
    col.setXYZ(
      i,
      col.getX(i) * c.r * drift * (1 - steep),
      col.getY(i) * c.g * drift * (1 - steep * 0.8),
      col.getZ(i) * c.b * drift * (1 - steep * 0.4),
    );
  }
  col.needsUpdate = true;
}

/** Plain white vertex colours, for meshes that share a vertex-coloured material. */
export function whiteColors(geo: THREE.BufferGeometry) {
  const n = geo.getAttribute('position').count;
  geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3).fill(1), 3));
  return geo;
}
