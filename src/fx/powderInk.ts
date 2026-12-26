import * as THREE from 'three';

/** Two rolling crests and two snow clods, painted once for the existing particle pool. */
export function powderInk() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const g = canvas.getContext('2d')!;
  const ink = '#273748', paper = '#fff5df', shade = '#90adbb';

  for (let i = 0; i < 4; i++) {
    g.save();
    g.translate((i & 1) * 128 + 64, (i >> 1) * 128 + 64);
    g.scale(i & 1 ? -1 : 1, 1);
    g.translate(-64, -64);
    g.lineCap = g.lineJoin = 'round';
    g.strokeStyle = ink;
    g.lineWidth = 2.4;
    g.fillStyle = paper;
    g.beginPath();
    if (i < 2) {
      // The crest curls back on itself. Leave the toe open where the
      // neighbouring billows overlap and the wake meets the ground.
      g.moveTo(21, 95);
      g.bezierCurveTo(52, 95, 47, 72, 34, 77);
      g.bezierCurveTo(19, 81, 21, 56, 37, 61);
      g.bezierCurveTo(33, 48, 48, 46, 50, 56);
      if (i === 0) {
        g.bezierCurveTo(59, 57, 58, 31, 74, 30);
        g.bezierCurveTo(77, 14, 102, 20, 96, 34);
        g.bezierCurveTo(93, 42, 85, 34, 88, 30);
      } else {
        g.bezierCurveTo(55, 52, 48, 30, 63, 33);
        g.bezierCurveTo(56, 13, 82, 7, 84, 26);
        g.bezierCurveTo(88, 34, 80, 36, 78, 29);
      }
      g.bezierCurveTo(77, 25, 73, 46, 85, 51);
      g.bezierCurveTo(93, 40, 106, 55, 98, 60);
      g.bezierCurveTo(122, 54, 122, 79, 108, 79);
      g.bezierCurveTo(101, 79, 106, 71, 108, 74);
      g.bezierCurveTo(92, 72, 96, 91, 105, 93);
      g.fill();
      g.stroke();
      g.fillStyle = shade;
      g.beginPath();
      g.moveTo(21, 96);
      g.bezierCurveTo(73, 96, 49, 65, 72, 48);
      g.bezierCurveTo(68, 74, 101, 71, 89, 85);
      g.bezierCurveTo(76, 103, 49, 111, 21, 96);
      g.fill();
      for (let k = 0; k < 5; k++) {
        g.strokeStyle = k === 2 ? paper : ink;
        g.lineWidth = k === 2 ? 3 : 1.2;
        g.beginPath();
        g.moveTo(69 + 4 * k, 57 + k * 4);
        g.bezierCurveTo(61 + k * 7, 70, 79 + k * 5, 94, 32 + k * 6, 99 + k * 2);
        g.stroke();
      }
    } else {
      g.moveTo(24, 72);
      g.bezierCurveTo(14, 47, 28, 40, 41, 38);
      g.bezierCurveTo(43, 16, 76, 15, 83, 31);
      g.bezierCurveTo(108, 23, 119, 70, 99, 79);
      g.bezierCurveTo(103, 114, 32, 120, 24, 72);
      g.fill();
      g.stroke();
      g.beginPath();
      g.moveTo(31, 70);
      g.bezierCurveTo(66, 94, 57, 62, 92, 57);
      g.bezierCurveTo(97, 95, 58, 124, 31, 70);
      g.fillStyle = shade;
      g.fill();
    }
    g.fillStyle = paper;
    g.lineWidth = 2;
    for (const [x, y, r] of [[30, 39, 4], [50, 22, 2], [103, 41, 3], [14, 82, 2]]) {
      g.beginPath();
      g.arc(x, y, r, 0, Math.PI * 2);
      g.fill();
      g.stroke();
    }
    g.restore();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.flipY = false; // gl_PointCoord starts in the upper left
  return texture;
}
