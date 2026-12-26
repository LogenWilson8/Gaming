import type { MeshStandardMaterial } from 'three';

// A private garment print, painted into the same UV islands as Hunter's
// normal and roughness maps. No new textures or per-frame canvas work.
type Brush = CanvasRenderingContext2D;
const ink = '#28262a', wheat = '#edcf90', navy = '#2c475e', rust = '#b84b30';

function stroke(c: Brush, color: string, width: number, ...points: number[]) {
  c.strokeStyle = color;
  c.lineWidth = width;
  c.beginPath();
  c.moveTo(points[0], points[1]);
  for (let j = 2; j < points.length; j += 2) c.lineTo(points[j], points[j + 1]);
  c.stroke();
}

function flakes(c: Brush, x: number, y: number, w: number, h: number, pitch: number, color: string) {
  c.save();
  c.beginPath(); c.rect(x, y, w, h); c.clip();
  for (let j = 0; j * pitch < h + pitch; j++) {
    for (let i = 0; i * pitch < w + pitch; i++) {
      c.save();
      c.translate(x + (i + (j % 2 ? 0.65 : 0.15)) * pitch, y + (j + 0.32) * pitch);
      const r = pitch * (0.22 + 0.075 * Math.sin(i * 1.7 + j * 0.78));
      c.rotate(0.33 * (j - i));
      for (let k = 0; k < 6; k++) {
        c.rotate(Math.PI / 3);
        stroke(c, color, r * 0.13, 0, 0, r, 0);
        stroke(c, color, r * 0.095, 0.83 * r, 0.22 * r, 0.59 * r, 0, 0.83 * r, -0.22 * r);
      }
      c.restore();
    }
  }
  c.restore();
}

function waves(c: Brush, x: number, y: number, w: number, h: number, pitch: number, base: string, line: string) {
  c.save();
  c.beginPath(); c.rect(x, y, w, h); c.clip();
  for (let j = 0; j * pitch < 3 * h + 2 * pitch; j++) {
    for (let i = -1; i * pitch < w + pitch; i++) {
      const cx = x + (i + (j % 2) * 0.5) * pitch, cy = y + (j / 3 + 0.58) * pitch;
      for (let a = 0; a < 4; a++) {
        c.beginPath();
        c.arc(cx, cy, pitch * (0.52 - a * 0.13), Math.PI, 2 * Math.PI);
        c.fillStyle = base; c.fill();
        c.strokeStyle = a ? line : ink; c.lineWidth = pitch * (a ? 0.024 : 0.034); c.stroke();
      }
    }
  }
  c.restore();
}

export function alpineCloth(c: Brush) {
  c.save();
  c.lineJoin = c.lineCap = 'round';
  const block = (color: string, x: number, y: number, w: number, h: number) => {
    c.fillStyle = color; c.fillRect(x, y, w, h);
  };
  // Warm ochre shell, crossed placket, scalloped indigo border under the sash.
  block('#d8993e', 4, 4, 1236, 620);
  flakes(c, 4, 4, 1236, 620, 118, '#ffe3a3c7');
  waves(c, 4, 292, 1236, 332, 129, '#26465a', '#e1c490');
  for (const s of [-1, 1]) {
    const a = 622 + 182 * s, b = 622 - 150 * s;
    stroke(c, ink, 37, a, 9, b, 575);
    stroke(c, '#a3612e', 29, a, 9, b, 575);
    stroke(c, wheat, 4, a + s * 7, 9, b + s * 7, 575);
    stroke(c, '#643a2277', 8, a + s * 140, 180, a + s * 112, 303, a + s * 133, 416);
  }
  block(ink, 4, 606, 1236, 17);
  block('#c08237', 4, 610, 1236, 8);
  // Elbow overhang, lined sleeves, woven cuff.
  block('#d69a44', 1618, 638, 427, 377);
  // Arm lofts grow outwards, so the cuff is at the top of this island.
  flakes(c, 1618, 808, 427, 188, 86, '#ffe6adce');
  block(ink, 1618, 802, 427, 8);
  block('#b67431', 1618, 810, 427, 5);
  block(navy, 1618, 640, 427, 162);
  flakes(c, 1618, 678, 427, 124, 60, '#dfddcee8');
  block(ink, 1618, 640, 427, 46);
  block('#f0d6a0', 1618, 651, 427, 31);
  block('#a25333', 1618, 640, 427, 11);
  // The hood gathers on either side of the nape.
  block(rust, 906, 638, 350, 372);
  for (let i = 0; i < 5; i++) {
    for (const d of [0, 5]) {
      const y = 655 + i * 63 + d;
      c.beginPath(); c.moveTo(912, y);
      c.bezierCurveTo(999, y + 92 - 9 * i, 1140, y + 67, 1253, y + i * 4);
      c.strokeStyle = d ? '#792e21ba' : '#ed9263a1'; c.lineWidth = d ? 5 : 6; c.stroke();
    }
  }
  // Printed knees and charcoal stacks. Keep the existing lace drawing.
  block('#363a42', 1245, 6, 796, 613);
  waves(c, 1245, 82, 796, 325, 113, '#393e47', '#666763');
  for (const x of [1382, 1845]) {
    stroke(c, '#1c242f', 6, x, 12, x + 18, 275, x - 6, 495, x + 12, 615);
    stroke(c, '#818176', 2, x + 8, 12, x + 26, 275, x + 2, 495, x + 20, 615);
  }
  for (const y of [461, 501, 549]) stroke(c, '#1f23299c', 10, 1247, y - 31, 1534, y, 1844, y - 32, 2038, y - 6);
  block('#ecc996', 6, 640, 703, 363);
  for (const y of [726, 762, 818, 852, 926]) stroke(c, '#715439', 6, 6, y - 41, 260, y, 448, y, 705, y - 41);
  block('#45352b', 6, 955, 703, 48);
  block('#e4bb85', 6, 963, 703, 16);
  block('#788055', 1260, 640, 347, 371);
  stroke(c, '#343833', 5, 1433, 641, 1433, 994);
  block('#2a3033', 1260, 878, 347, 61);
  // Two sizes of fleck keep the pigment quiet at chase-camera scale.
  let seed = 713;
  const rand = () => ((seed = Math.imul(seed, 48271) & 0x7fffffff) / 0x7fffffff);
  for (let i = 0; i < 16000; i++) {
    const y = rand() * 1024;
    if (y > 618 && y < 640) continue;
    block(i & 1 ? '#3c29182e' : '#ffe8ba47', rand() * 2048, y, 1 + rand() * 4, 1 + rand() * 2);
  }
  c.restore();
}

// View-space ink follows the skinned normals. No shell mesh to clip the
// goggles or cost another draw per part. Leave the reflective lens alone.
export function inkCloth(m: MeshStandardMaterial) {
  if (m.name === 'Amber') return;
  m.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
      float facing = abs(dot(normalize(vViewPosition), normal));
      float contour = 1.0 - smoothstep(0.08, 0.32, facing);
      vec3 paper = diffuseColor.rgb * vec3(0.24, 0.205, 0.16);
      outgoingLight = mix(outgoingLight + paper, vec3(0.012, 0.014, 0.019), 0.84 * contour);
      #include <opaque_fragment>
    `);
  };
}

// Long grain, growth rings around two knots, scuffed ends and edge wear.
export function timber(target: Brush, base: boolean) {
  const {width, height} = target.canvas;
  // A small software scratch surface keeps the translucent grain identical
  // before and after a map try-on. Reuse the original GPU texture.
  const layer = document.createElement('canvas');
  layer.width = width;
  layer.height = height;
  const c = layer.getContext('2d', { willReadFrequently: true })!;
  c.save();
  c.scale(width / 256, height / 1280);
  let seed = 883;
  const rand = () => ((seed = Math.imul(seed, 48271) & 0x7fffffff) / 0x7fffffff);
  c.fillStyle = base ? '#855939' : '#c08b53'; c.fillRect(0, 0, 256, 1280);
  for (let i = 0; i < 224; i++) {
    const x = rand() * 260, phase = rand() * 3;
    c.beginPath();
    const knot = (cx: number, cy: number, y: number) => 24 * Math.tanh((x - cx) / 6) * Math.exp(-(((x - cx) / 35) ** 2 + ((y - cy) / 92) ** 2));
    for (let y = 0; y <= 1280; y += 5) {
      c.lineTo(x + 4 * Math.sin(y / 105 + phase) + knot(170, 153, y) + knot(86, 1035, y), y);
    }
    c.strokeStyle = i & 1 ? '#4b2c1b37' : '#fce5ac55'; c.lineWidth = 0.5 + 3 * rand(); c.stroke();
  }
  for (let i = 0; i < 1800; i++) {
    const x = 256 * rand(), end = rand() < 0.5 ? 1 : -1;
    const y = (end > 0 ? 0 : 1280) + end * 340 * rand() ** 2;
    stroke(c, i % 5 ? '#ffeac74a' : '#55382669', rand() * 4, x, y, x + 4 * rand(), y + end * (4 + rand() * 54));
  }
  for (const x of [3, 253]) stroke(c, ink, 7, x, 0, x, 1280);
  c.restore();
  target.drawImage(layer, 0, 0);
}
