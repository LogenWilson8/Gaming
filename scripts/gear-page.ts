// The browser half of gear:lab: real canvases and Hunter's real model, no drawing to a screen.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { BOARDS, OUTFITS, type BoardId, type OutfitId } from '../src/rider/gear';
import { RiderModel } from '../src/rider/riderModel';
import { loadRiderSkin } from '../src/rider/riderSkin';

const results: [boolean, string][] = [];
const check = (ok: boolean, what: string) => results.push([ok, what]);
const hash = (d: ArrayLike<number>) => { let a = 0; for (let i = 0; i < d.length; i++) a = (Math.imul(a, 31) + d[i]) | 0; return a; };
const pixels = (t: THREE.Texture) => { const c = t.image as HTMLCanvasElement; return c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data; };
/** The starter's green, down to its darkest shade. Below that it is the near-black of zips and tabs, shared by every outfit. */
const sage = (r: number, g: number, b: number) => g > r * 1.06 && g > b * 1.06 && g > 44;

async function run() {
  const model = new RiderModel(), skin = (await loadRiderSkin(model, { url: '/hunter-sage.glb', kind: 'clothed', legLength: 0.86, footDrop: 0.043, headFollow: 0.55 }))!;
  const maps = new Set<THREE.Texture>(), dyed = new Map<string, THREE.BufferAttribute>();
  model.root.traverse((o) => {
    const m = o as THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
    if (!m.isMesh) return;
    for (const t of [m.material.map, m.material.roughnessMap, m.material.normalMap]) if (t) maps.add(t);
    if (m.material.vertexColors) dyed.set(m.material.name || 'Helmet', m.geometry.getAttribute('color') as THREE.BufferAttribute);
  });
  check(maps.size === 5 && [...dyed.keys()].sort().join() === 'Amber,Beanie,Helmet,Mask,Outerwear', `5 textures; painted parts: ${[...dyed.keys()].join(', ')}`);
  const state = () => [...[...maps].map((t) => hash(pixels(t))), ...[...dyed.values()].map((c) => hash(new Uint32Array((c.array as Float32Array).buffer, c.array.byteOffset, c.array.length)))];
  const wear = (o: OutfitId, b: BoardId) => { skin.setOutfit(o); model.setBoard(b); };
  const first = state(), start = new Map([...dyed].map(([k, c]) => [k, c.array.slice()]));
  const [atlas] = [...maps].filter((t) => (t.image as HTMLCanvasElement).width === 2048), seen = new Set([first.join()]);
  const color = new THREE.Color();

  for (const o of Object.keys(OUTFITS) as OutfitId[]) for (const b of Object.keys(BOARDS) as BoardId[]) {
    wear(o, b);
    seen.add(state().join());
    if (o === 'sage-day' || b !== 'contour') continue;
    const px = pixels(atlas);
    let left = 0;
    for (let i = 0; i < px.length; i += 4) if (sage(px[i], px[i + 1], px[i + 2])) left++;
    check(left === 0, `${o}: no starter green left in the cloth (${left} pixels)`);
    for (const [name, c] of dyed) {
      if (name === 'Amber') continue;
      const was = start.get(name)!, count = { green: 0, cream: 0, wrong: 0 };
      // Each point must become its own part's new color, with the shadow it had.
      const want = (['main', 'yoke'] as const).map((k) => { const to = new THREE.Color(OUTFITS[o][k]).toArray(), from = new THREE.Color(OUTFITS['sage-day'][k]).toArray(); return to.map((v, n) => v / from[n]); });
      for (let i = 0; i < c.count; i++) {
        color.setRGB(was[i * 3], was[i * 3 + 1], was[i * 3 + 2]).convertLinearToSRGB();
        const { r, g, b } = color, green = g > r * 1.1 && g > b * 1.1, cream = r > b * 1.12;
        if (green) count.green++; else if (cream) count.cream++; else if (b < g * 0.99) continue; // the gaiter's grey-green has its own color
        const gain = green ? want[0] : cream ? want[1] : [1, 1, 1];
        if (gain.some((k, n) => Math.abs(c.array[i * 3 + n] - Math.min(1, was[i * 3 + n] * k)) > 1e-4)) count.wrong++;
      }
      check(!count.wrong, `${o}: ${name} recolors ${count.green} green and ${count.cream} cream points, and leaves black and grey alone (${count.wrong} wrong)`);
    }
  }
  check(seen.size === 9, `3 outfits by 3 boards: ${seen.size} different looks`);
  wear('sage-day', 'ridge-day');
  check(state().join() === first.join(), 'back to the starters: every pixel and painted point as first loaded');

  // Trying things on, over and over: the same textures, and no new full-size canvas.
  const made: number[] = [], create = document.createElement;
  document.createElement = function (this: Document, ...a: [string]) { const e = create.apply(this, a); if (a[0] === 'canvas') queueMicrotask(() => made.push((e as unknown as HTMLCanvasElement).width)); return e; } as typeof create;
  const before = [...maps], draws = atlas.version;
  for (let i = 0; i < 30; i++) { wear((['night-lap', 'rust-belt', 'sage-day'] as const)[i % 3], (['contour', 'last-light', 'ridge-day'] as const)[i % 3]); await 0; }
  const after = new Set<THREE.Texture>();
  model.root.traverse((o) => { const m = (o as THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>).material; for (const t of [m?.map, m?.roughnessMap, m?.normalMap]) if (t) after.add(t); });
  check(after.size === 5 && before.every((t) => after.has(t)) && Math.max(...made) <= 1024, `30 changes: same 5 textures, largest scratch canvas ${Math.max(...made)} px wide`);
  check(state().join() === first.join(), 'and the starters still come back exactly');
  const was = atlas.version;
  wear('sage-day', 'ridge-day');
  check(atlas.version === was && was - draws === 30, 'choosing what is already on redraws nothing');

  // A fallback rider keeps their own clothes, and still gets the board.
  const spare = new RiderModel(), other = (await loadRiderSkin(spare, { url: '/hunter-sage.glb?older', kind: 'clothed', legLength: 0.86 }))!;
  let body = 0;
  const tally = () => { let n = 0; other.holder.traverse((o) => { const c = (o as THREE.Mesh).geometry?.getAttribute('color'); if (c) n = (n + hash(new Uint32Array((c.array as Float32Array).buffer))) | 0; }); return n; };
  body = tally();
  other.setOutfit('rust-belt');
  spare.setBoard('contour');
  check(tally() === body, 'a fallback rider ignores outfits without an error');
}
run().catch((e) => check(false, `stopped by ${e?.stack ?? e}`)).finally(() => fetch('/done', { method: 'POST', body: JSON.stringify(results) }));
