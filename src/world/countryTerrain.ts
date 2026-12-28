import { MathUtils } from 'three';
import sculpt from './countrySculpt.json';
import { drifted } from './powder';

export const FINISH = 5040, HALF = 96, END = FINISH + 160, SCULPT = 1210;
export const pitch = MathUtils.degToRad(22);
const { smoothstep: s, lerp } = MathUtils;

// Downhill metres and the two swept valleys. Short straight beats give a
// rail or a gap a clear approach. The open cols invite a change of line.
const turns = [
  [4, 0, 0], [82, -21, 22], [129, -21, 22], [254, -56, 19], [316, -56, 19],
  [455, -17, 57], [511, -17, 57], [627, -45, 21], [707, -45, 21],
  [816, -63, 54], [900, -31, 54], [964, -31, 54], [1053, -52, 26],
  [1160, -54, 59], [1300, -54, 59], [1410, -19, 25], [1510, -19, 25],
  [1630, -57, 54], [1710, -57, 54], [1832, -29, 17], [1904, -29, 17],
  [2022, -61, 44], [2100, -61, 44], [2200, -21, 64], [2270, -21, 64],
  [2390, -43, 24], [2465, -43, 24], [2560, -64, 55], [2630, -64, 55],
  [2740, -24, 19], [2808, -24, 19], [2910, -57, 47], [2978, -57, 47],
  [3085, -21, 62], [3150, -21, 62], [3280, -54, 22], [3360, -54, 22],
  [3470, -20, 51], [3560, -20, 51], [3670, -60, 19], [3745, -60, 19],
  [3890, -18, 62], [3965, -18, 62], [4070, -53, 28], [4160, -53, 28],
  [4270, -17, 57], [4355, -17, 57], [4470, -57, 20], [4550, -57, 20],
  [4670, -21, 56], [4735, -21, 56], [4850, -52, 19], [4900, -52, 19],
  [5010, 0, 0],
];
export const lines = [1, 2].map(side => turns.map(t => [t[0], t[side]]));

export function lineAt(line: number[][], z: number) {
  for (let i = 1; i < line.length; ++i) {
    const [end, to] = line[i], [start, from] = line[i - 1];
    if (z <= end) return lerp(from, to, s(z, start, end));
  }
  return 0;
}

// Across, lip, transition length, lift, half width.
export const cuts = [
  [-21, 99, 15, 3.1, 5], [-56, 273, 19, 4.5, 6], [57, 478, 17, 3.8, 5],
  [21, 669, 14, 2.7, 4], [-31, 920, 21, 5, 6], [-17, 1055, 15, 3.5, 5],
  [25, 1460, 20, 4.8, 6], [54, 1650, 16, 3.5, 5], [-29, 1870, 13, 2.6, 4],
  [-21, 2210, 19, 4.3, 5], [24, 2410, 22, 5.1, 7], [-64, 2590, 16, 3.2, 5],
  [47, 2930, 15, 3.2, 5], [62, 3090, 17, 3.9, 5], [-54, 3300, 19, 4.2, 6],
  [-20, 3500, 20, 4.8, 6], [19, 3690, 16, 3.4, 5], [62, 3920, 16, 4, 6],
  [-53, 4100, 20, 4.2, 6], [-17, 4290, 16, 3.5, 6], [20, 4490, 21, 4.7, 7],
  [56, 4695, 18, 4, 6], [-52, 4870, 18, 4, 6], [19, 4955, 18, 3.5, 7],
];

export const pillows = [
  [22, 142, 17, 2.9, 11], [30, 356, 14, 2.6, 9], [-17, 460, 16, 3.3, 11],
  [-57, 765, 13, 2.3, 8], [54, 825, 19, 4, 13], [32, 1030, 14, 2.8, 10],
  [-31, 1370, 16, 3.6, 12], [-57, 1655, 14, 3, 9], [35, 1780, 20, 4, 14],
  [44, 2025, 16, 3.3, 10], [-26, 2300, 16, 3.6, 12], [-51, 2500, 21, 4.4, 13],
  [55, 2600, 13, 2.8, 9], [-24, 2790, 18, 3.6, 10], [-53, 3000, 14, 3.1, 10],
  [27, 3250, 19, 3.7, 11], [43, 3435, 16, 3.1, 9], [-47, 3630, 14, 2.9, 10],
  [-18, 3900, 17, 3, 11], [28, 4120, 18, 3.6, 12], [-57, 4510, 17, 3, 11],
  [-21, 4690, 18, 3.6, 12], [19, 4850, 16, 3.3, 10],
];

// A matched pair of trunks fans out over each shelf. Last value is the
// lateral displacement between the cut ends, in slope coordinates.
export const forks = [[-61, 2055], [64, 2230], [-60, 2940], [57, 4290]];
export const logs = [
  [19, 285, 15, 0], [-45, 652, 20, 0], [54, 926, 17, 0], [-19, 1480, 19, 0],
  [17, 1865, 16, 0], [-43, 2410, 18, 0], [19, 2755, 16, 0],
  [-21, 3120, 21, 0], [51, 3525, 18, 0], [-60, 3695, 18, 0],
  ...forks.flatMap(([x,z]) => [[x, z, 20, -2], [x + 4, z, 20, 2]]),
];
export const caves = [[-63, 791, 48], [55, 1170, 88], [63, 2185, 31],
  [-59, 3650, 35], [28, 4080, 70], [-57, 4470, 66]];
// The far side starts below the lip. Low speed riders can ride down into
// the cut and leave via its sloping tail, or bypass it on either shoulder.
export const gaps = [[-56, 273], [57, 478], [25, 1460], [-21, 2210],
  [24, 2410], [19, 3690], [62, 3920], [-53, 4100], [20, 4490], [-52, 4870]];
export const radius = .32;

const features = [...cuts, ...pillows, ...logs];
// Include the entire fade on both sides of each feature. A cut starts
// up to 22 + 10 + 61 m uphill, and its landing blends out at 79 + 61 m.
const rows = Array.from({ length: END + 21 }, (_, j) => {
  const z = j - 20;
  return {
    near: features.filter(f => z >= f[1] - 93 && z <= f[1] + 140),
    // An unmarked, winding cut through the middle links the two outer runs.
    spine: 9 * Math.sin(z / 44) + 3 * Math.sin(z / 19),
    left: lineAt(lines[0], z), right: lineAt(lines[1], z),
    gap: gaps.find(f => z >= f[1] && z <= f[1] + 57),
    fork: forks.find(f => z >= f[1] - 45 && z <= f[1] + 105),
    cave: caves.find(f => z >= f[1] - 15 && z <= f[1] + f[2] + 15),
  };
});

export function openLine(x: number, z: number) {
  const a = Math.abs(x), row = rows[Math.round(z) + 20];
  if (z < 70 || z > FINISH - 140 || a < 13 || (a > 74 && a < 83)) return true;
  if (Math.min(Math.abs(x - row.left), Math.abs(x - row.right)) < 17) return true;
  if (row.cave && Math.abs(x - row.cave[0]) < 18) return true;
  if (Math.abs(z - SCULPT) < 156 && a < 43) return true;
  if (a < 57 && [560, 1380, 1970, 2700, 3210, 3830, 4220, 4620].some(c => Math.abs(c - z) < 55)) return true;
  return row.near.some(([cx, lip, len, , w]) =>
    z >= lip - len - 24 && z < lip + (w ? 78 : len + 44) && Math.abs(x - cx) < (w ?? 6) + 5);
}

export function depth(x: number, z: number) {
  const row = rows[z + 20];
  const dLane = Math.min(Math.abs(x - row.left), Math.abs(x - row.right));
  let loose = (.55 + .42 * Math.sin(x / 17 + z / 89)) * s(dLane, 3, 12)
    * (1 - .77 * (1 - s(Math.abs(x - row.spine), 2, 6)) * (1 - s(Math.abs(x), 9, 12))), clear = 1;
  for (const [cx, lip, len, , hw] of row.near) {
    const d = Math.abs(x - cx), t = z - lip;
    if (!hw) clear *= s(Math.max(d - 1, -t - 8, t - len), 0, 4);
    else if (hw < 8) loose *= s(Math.max(d - hw, -len - t, t - 5), 0, 5);
  }
  return drifted(x, z, loose, clear);
}

const swell = (z: number) => 3.6 * Math.sin(z / 34) + 6 * Math.sin(z / 77) + .62 * Math.sin(z / 14);
export function height(x: number, z: number) {
  const a = Math.abs(x), u = z - SCULPT, row = rows[z + 20];
  const datum = -14 * s(u, 22, 100);
  const bank = (16 + 6 * Math.cos(z / 63)) * s(a, 78, HALF + 1);
  const fade = s(z, 6, 58);
  const dLane = Math.min(Math.abs(x - row.left), Math.abs(x - row.right));
  const ridge = (4.5 + 2.4 * Math.cos(z / 52)) * s(dLane, 6, 33);
  const rolls = 1.8 * Math.sin(x / 11 + z / 38) + .78 * Math.cos(x / 6 - z / 20);
  let y = (swell(z) + fade * (ridge + rolls) * s(a, 5, 28))
    * (1 - s(u, -55, 65) * (1 - s(u, 100, 175))) * (1 - s(z, FINISH - 95, FINISH + 25));
  const wind = 1 - s(Math.abs(x - row.spine), 2, 9);
  y -= 1.25 * wind * s(a, 3, 8) * (1 - s(a, 9, 12)) * fade * s(Math.abs(u), 100, 210) * (1 - s(z, FINISH - 150, FINISH));
  for (const [cx, lip, len, lift, hw] of row.near) {
    const d = Math.abs(x - cx), t = z - lip;
    if (!hw) {
      const cover = 1 - s(Math.max(d - 5, -t - 28, t - len - 16), 0, 36);
      const entry = 2 * radius * s(t, -11, 0) * (1 - s(t, 0, 4)) * (1 - s(d, 1, 3));
      y = lerp(y, swell(lip) + entry, cover);
    } else if (hw < 8) {
      const cut = (1 - s(d, hw, hw + 12)) * (1 - s(Math.max(-t - len - 10, t - 79), 0, 61));
      const jump = t < 0 ? lift * Math.max(0, 1 + t / len) ** 2 : lift * (1 - s(t, 0, 7));
      const catchSlope = 3.6 * s(t, 5, 26) - 6 * s(t, 26, 74);
      y = lerp(y, (lip > FINISH - 100 ? 0 : swell(lip)) + jump + catchSlope, cut);
    } else {
      const skew = t + (x - cx) * Math.sign(cx) * .46;
      y += lift * s(skew, -len, 1) ** 2 * (1 - s(skew, 0, 8)) * (1 - s(d, 1, hw));
    }
  }
  if (row.gap) {
    const [cx, lip] = row.gap, t = z - lip;
    y -= (1 - s(Math.abs(x - cx), 7, 14)) * (10 * s(t, 2, 7) - 8 * s(t, 13, 20) - 2 * s(t, 22, 57));
  }
  if (row.fork) {
    const [cx, lip] = row.fork, t = z - lip, d = Math.abs(x - cx - 2);
    const entry = 2 * radius * s(t, -11, 0) * (1 - s(t, 0, 4)) * (1 - s(Math.abs(d - 2), 1, 2));
    const ledge = 4 * s(t, 6, 16) * (1 - s(t, 35, 93));
    y = lerp(y, swell(lip) + entry - ledge, (1 - s(d, 7, 19)) * s(t, -45, -25) * (1 - s(t, 58, 105)));
  }
  // Keep the authored grid rigid. Set its centre three metres off the
  // fall line so a straight tuck clears the isolated tooth at 1,182 m.
  const localX = x + 3, edge = Math.abs(localX);
  if (edge <= 42 && u >= -74 && u <= 88) {
    const weight = s(u, -74, -58) * (1 - s(u, 73, 88)) * (1 - s(edge, 32, 42));
    return lerp(y + datum, sculpt[u + 74][localX + 42] / 100, weight);
  }
  return datum + bank + y;
}
