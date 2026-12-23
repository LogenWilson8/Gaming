import type { Board } from './gear';

// Hills of an invented mountain: centre, reach and height, in board widths from the nose.
const HILLS = [[0.2, 0.35, 0.42, 1], [0.95, 1.05, 0.5, 0.8], [0.1, 1.75, 0.45, 0.95], [0.75, 2.45, 0.4, 0.7], [0.15, 3.1, 0.5, 1], [0.9, 3.75, 0.45, 0.95], [0.25, 4.6, 0.5, 0.9]];
const CELL = 4, STEP = 0.075, SNOW = 0.75;

/** A trail map across the deck: contour lines, snowfields and one scene in the middle. 256 x 1280, nose at the top. */
export function drawMapBoard(g: CanvasRenderingContext2D, { ground, line, snow, scene }: NonNullable<Board['map']>) {
  const w = g.canvas.width, h = g.canvas.height, cols = w / CELL + 1, rows = h / CELL + 1;
  const z = new Float32Array(cols * rows);
  for (let j = 0, k = 0; j < rows; j++) for (let i = 0; i < cols; i++, k++) {
    const x = (i * CELL) / w, y = (j * CELL) / w;
    z[k] = 0.05 * Math.sin(x * 7 + y * 3) + 0.04 * Math.sin(y * 9 - x * 4);
    for (const [cx, cy, r, top] of HILLS) z[k] += top * Math.exp(-((x - cx) ** 2 + (y - cy) ** 2) / (r * r));
  }
  g.save();
  // The deck shows its texture mirrored. Flip, so the lettering reads right.
  g.translate(w, 0);
  g.scale(-1, 1);
  g.lineCap = g.lineJoin = 'round';
  g.fillStyle = ground;
  g.fillRect(0, 0, w, h);
  g.fillStyle = snow;
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) if (z[j * cols + i] > SNOW) g.fillRect((i - 0.5) * CELL, (j - 0.5) * CELL, CELL, CELL);
  // Marching squares: where a level crosses the sides of a cell, join the crossings.
  g.strokeStyle = line;
  for (let n = 1; n * STEP < 1.3; n++) {
    const level = n * STEP, at: number[] = [];
    g.beginPath();
    for (let j = 0; j < rows - 1; j++) for (let i = 0; i < cols - 1; i++) {
      const k = j * cols + i, a = z[k] - level, b = z[k + 1] - level, c = z[k + cols + 1] - level, d = z[k + cols] - level;
      at.length = 0;
      if (a * b < 0) at.push(i + a / (a - b), j);
      if (b * c < 0) at.push(i + 1, j + b / (b - c));
      if (c * d < 0) at.push(i + d / (d - c), j + 1);
      if (d * a < 0) at.push(i, j + a / (a - d));
      for (let p = 0; p + 3 < at.length; p += 4) { g.moveTo(at[p] * CELL, at[p + 1] * CELL); g.lineTo(at[p + 2] * CELL, at[p + 3] * CELL); }
    }
    const bold = n % 5 === 0;
    g.globalAlpha = bold ? 0.95 : 0.6;
    g.lineWidth = bold ? 4.5 : 2.2;
    g.stroke();
  }
  g.globalAlpha = 1;
  if (scene === 'route') {
    // One run down the map, drop-in ring to finish cross.
    g.beginPath();
    g.arc(150, 130, 13, 0, Math.PI * 2);
    g.moveTo(146, 146);
    g.bezierCurveTo(40, 330, 250, 420, 130, 620);
    g.bezierCurveTo(30, 790, 236, 830, 170, 900);
    for (const s of [-1, 1]) { g.moveTo(170 - 13, 918 - 13 * s); g.lineTo(170 + 13, 918 + 13 * s); }
    for (const [color, width] of [[ground, 17], ['#ffbe14', 9]] as const) {
      g.strokeStyle = color;
      g.lineWidth = width;
      g.stroke();
    }
  } else {
    // The last sun behind a bone white ridge.
    ['#d9566a', '#f08a4b', '#ffbe14'].forEach((color, i) => { g.fillStyle = color; g.fillRect(0, 520 + i * 34, w, 34); });
    const ridge = [[0, 640], [34, 588], [58, 612], [104, 548], [140, 596], [168, 574], [214, 632], [256, 592]];
    g.beginPath();
    for (const [x, y] of ridge) g.lineTo(x, y);
    g.lineTo(w, 742);
    g.lineTo(0, 742);
    g.fillStyle = '#ece8dd';
    g.fill();
    // Shaded faces, falling away to the right of each peak.
    g.fillStyle = '#8fb2c5';
    for (const [x, y, l] of [[34, 588, 90], [104, 548, 150], [168, 574, 110], [256, 592, 90]]) {
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + l * 0.42, y + l * 0.62);
      g.lineTo(x + l * 0.2, y + l);
      g.lineTo(x + l * 0.1, y + l * 0.55);
      g.fill();
    }
    g.strokeStyle = ground;
    g.lineWidth = 6;
    g.beginPath();
    for (const [x, y] of ridge) g.lineTo(x, y);
    g.moveTo(0, 742);
    g.lineTo(w, 742);
    g.stroke();
  }
  // The same wordmark, in the same place as on the starter.
  g.translate(128, 1000);
  g.rotate(-Math.PI / 2);
  g.font = 'italic 900 46px system-ui, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineWidth = 14;
  g.strokeStyle = ground;
  g.strokeText('SEND IT', 0, 0);
  g.fillStyle = scene === 'route' ? line : '#ece8dd';
  g.fillText('SEND IT', 0, 0);
  g.restore();
}
