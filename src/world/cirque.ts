import { fbm, valueNoise } from './noise';

/**
 * A single hand-shaped profile for the distant cirque. Bearings increase to the
 * left as seen from the board. Values are [degrees, elevation, range in m].
 * The mesh and the offline erosion pass must sample the same crest.
 */
const crest = [
  [-69, 940, 4300], [-54, 285, 4200], [-45, 246, 4070], [-37, 235, 4300],
  // Broken ridge with three teeth, two hanging cols and a long snowy apron.
  [-32, 402, 4470], [-29.7, 854, 4390], [-28.6, 852, 4400], [-27.3, 743, 4470],
  [-25.8, 1070, 4490], [-24.5, 1005, 4500], [-23.1, 661, 4550], [-21.2, 767, 4610],
  [-19.5, 555, 4660], [-17.2, 1155, 4730], [-16.6, 1114, 4720], [-14.3, 728, 4690],
  [-13, 791, 4630], [-9, 388, 4580], [-6.5, 146, 4610], [-3, 138, 4470],
  // The horn. Short east shoulder, steep central spine and a long west arête.
  [-0.5, 393, 4340], [1.2, 595, 4270], [2.3, 618, 4210], [4.1, 839, 4110],
  [5.3, 910, 4100], [7.5, 1165, 4090], [8.2, 1100, 4100], [9.7, 780, 4180],
  [11.1, 694, 4230], [12, 552, 4290], [14.4, 218, 4370],
  // Broad, gently tilted table flanked by two granite buttresses.
  [16.3, 542, 4370], [18.6, 890, 4280], [20.5, 840, 4250], [21.4, 926, 4230],
  [24.9, 985, 4160], [27.7, 1035, 4120], [29.1, 990, 4090], [31.3, 637, 4100],
  [35, 570, 4180], [39, 682, 4250], [47, 1134, 4590], [68, 900, 4150],
];

function ease(a: number, b: number, x: number) {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/** Degrees from downhill and horizontal distance from (0, 300). */
export function cirque(a: number, r: number) {
  const apron = Math.max(0, 4400 - r) / 1400;
  const drift = fbm(a * 0.13, r * 0.0014, 3, 47) - 0.5;
  const u = a + drift * (0.84 + 2.5 * apron) + apron * 1.6 * Math.sin(0.28 * a + 1.2);
  let j = 1;
  while (j < crest.length - 1 && u > crest[j][0]) j++;
  const p = crest[j - 1], q = crest[j];
  const t = (u - p[0]) / (q[0] - p[0]);
  const h = p[1] + t * (q[1] - p[1]), d = p[2] + t * (q[2] - p[2]) - r;
  // Long fluted spurs on the near face. Keep the crest itself sharp.
  const flute = Math.abs(2 * valueNoise(u * 0.44, r * 0.0011, 61) - 1);
  const rib = Math.abs(2 * valueNoise(u * 1.07, r * 0.0022, 62) - 1);
  const rock = (fbm(a * 0.94, r * 0.009, 3, 83) - 0.5) * 59;
  const slope = 0.52 + 0.13 * ease(14, 20, u) + 0.43 * flute;
  const face = h - Math.abs(d) * (d > 0 ? slope : 1.12)
    + ease(0, 340, d) * (83 - 123 * flute - 60 * rib) + 1.35 * rock;
  const hills = fbm(a * 0.091, r * 0.003, 4, 871);
  const spur = 40 + 265 * hills - 0.36 * Math.abs(r - 2600 - 280 * drift)
    - 115 * (1 - ease(0, 22, Math.abs(a + 4))) + 0.41 * rock;
  const distant = r * (0.003 + 0.068 * hills) * ease(4700, 6400, r);
  // Deeper saddles preserve a band of sky at speed. The horn and the
  // two highest teeth retain their steep final pitches.
  const cap = ease(800, 1160, h) * 0.108 + ease(14, 21, u) * 0.083;
  const apronHeight = 34 + 4.05 * Math.abs(u + 5);
  const ridge = apronHeight + 164 * (fbm(a / 8, r / 380, 4, 43) - 0.4)
    - 0.34 * Math.abs(r - 3160 - drift * 440);
  return Math.max(-105 + 67 * hills, spur * 0.46, ridge * 0.66, face * (0.655 + cap), distant - 120);
}

/**
 * Only replace the valley-facing part of the scenic mesh. The first outer
 * ring also stays fixed, so no triangle crossing SKYLINE can move.
 */
export function scenicHeight(x: number, z: number, original: number) {
  const r = Math.hypot(x, z - 300);
  if (r <= 1800) return original;
  const a = Math.atan2(x, z - 300) * (180 / Math.PI);
  if (Math.abs(a) >= 65) return original;
  const k = ease(1800, 2090, r) * (1 - ease(53, 65, Math.abs(a)));
  return original + (cirque(a, r) - original) * k;
}
