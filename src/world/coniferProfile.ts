import * as THREE from 'three';
import { mulberry32 } from './noise';

let cached: THREE.MeshLambertMaterial | undefined;

/** A cutout for a snow-loaded fir at distance. Paint once, from the back
 * branches toward the viewer, so the gaps reveal shaded needles inside. */
export function coniferProfile() {
  if (cached) return cached;
  const canvas = document.createElement('canvas');
  canvas.width = 512; canvas.height = 768;
  const g = canvas.getContext('2d')!, rand = mulberry32(3681);
  g.fillStyle = '#463c36';
  g.fillRect(240, 126, 32, 642);
  const needles = ['#10262b', '#153737', '#1c4544', '#2d5351'];
  const mantle = ['#7591af', '#92aec8', '#c4d7e8', '#eaf5ff'];
  g.lineCap = 'round';
  for (let j = 0; j < 21; j++) {
    const t = j / 20, spread = 207 * (1 - t * 0.96) ** 0.75;
    const hub = 567 - t * 548, turn = rand() * 6.28;
    for (let i = 0; i < 9; i++) {
      const a = turn + i * 2.4, span = Math.cos(a) * spread * (0.75 + rand() * 0.33);
      const down = 18 + spread * (0.29 + rand() * 0.25);
      const light = Math.floor(rand() * 3) + (i > 5 ? 1 : 0);
      const size = 5 + 19 * (1 - t);
      for (let k = 0; k <= 24; k++) {
        const f = k / 24, x = 256 + span * f, y = hub + down * f ** 1.5;
        const r = size * (1.05 - 0.62 * f) * (0.7 + rand() * 0.6);
        g.strokeStyle = needles[light]; g.lineWidth = r * 0.66;
        g.beginPath(); g.moveTo(x, y);
        g.lineTo(x + (rand() - 0.5) * r * 1.4, y + r * (1 + rand() * 1.5)); g.stroke();
        if (k < 23) {
          g.fillStyle = mantle[light];
          g.beginPath(); g.ellipse(x, y, r, r * 0.78, 0, 0, Math.PI * 2); g.fill();
          g.fillStyle = mantle[Math.min(3, light + 1)];
          g.beginPath(); g.ellipse(x, y - r * 0.39, r * 0.9, r * 0.55, 0, 0, Math.PI * 2); g.fill();
        }
      }
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  // Cutouts write depth like solid geometry. No sorting or camera-facing turn.
  cached = new THREE.MeshLambertMaterial({ map: texture, alphaTest: 0.33 });
  cached.defines = { PRINT_FIR: 1 };
  return cached;
}

/** Three crossing profiles, with upward-biased normals on both sides to
 * keep snow bright from below. Detail remains readable at phone resolution. */
export function distantFir(width: number, height: number) {
  const p: number[] = [], uv: number[] = [], n: number[] = [], index: number[] = [];
  for (let i = 0; i < 6; i++) {
    const a = Math.PI * i / 3, x = Math.cos(a), z = Math.sin(a);
    for (const y of [-0.5, height]) for (const side of [-1, 1]) {
      p.push(x * side * width, y, z * side * width);
      n.push(-z * 0.24, 0.97, x * 0.24);
      uv.push(side === 1 ? 1 : 0, y > 0 ? 1 : 0);
    }
    const k = i * 4;
    index.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(index);
  return geo;
}
