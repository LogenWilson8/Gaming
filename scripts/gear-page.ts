// The browser half of gear:lab: real canvases and Hunter's real model, no drawing to a screen.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { BOARDS, OUTFITS, type BoardId, type OutfitId } from '../src/rider/gear';
import { RiderModel, defaultPose, GRAB_TARGETS, type GrabName } from '../src/rider/riderModel';
import { loadRiderSkin } from '../src/rider/riderSkin';

const results: [boolean, string][] = [];
const check = (ok: boolean, what: string) => results.push([ok, what]);
const hash = (d: ArrayLike<number>) => { let a = 0; for (let i = 0; i < d.length; i++) a = (Math.imul(a, 31) + d[i]) | 0; return a; };
const pixels = (t: THREE.Texture) => { const c = t.image as HTMLCanvasElement; return c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data; };
/** The starter's green, down to its darkest shade. Below that it is the near-black of zips and tabs, shared by every outfit. */
const sage = (r: number, g: number, b: number) => g > r * 1.06 && g > b * 1.06 && g > 44;

async function run() {
  const url = location.search === '?print' ? '/hunter-print.glb' : '/hunter-sage.glb';
  const model = new RiderModel(), skin = (await loadRiderSkin(model, { url, kind: 'clothed', legLength: 0.86, footDrop: 0.043, headFollow: 0.55 }))!;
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

  // Sweep the real bound gloves through the rear swing on both sides, then
  // through load, a spinning jump and a rail correction at three render rates.
  const arms = ['Left', 'Right'].map((s, i) => {
    const get = (joint: string) => {
      let found!: THREE.Bone;
      skin.holder.traverse(o => { if ((o as THREE.Bone).isBone && o.name.endsWith(s + joint)) found = o as THREE.Bone; });
      return found;
    };
    const hand = get('Hand'), fore = get('ForeArm'), upper = get('Arm');
    const axis = new THREE.Vector3(0, 0, i ? 1 : -1).applyQuaternion(hand.getWorldQuaternion(new THREE.Quaternion()).invert());
    return { hand, fore, upper, axis };
  });
  const point = (bone: THREE.Object3D) => bone.getWorldPosition(new THREE.Vector3());
  const deg = THREE.MathUtils.radToDeg;
  for (const rate of [30, 60, 120]) for (const lead of [-1, 1]) {
    let wrist = 0, elbow = 0, open = 180, extension = 0;
    const D = model.motion.drive, pose = defaultPose();
    Object.assign(D, { speed: 1, lead, live: 1 });
    for (let n = 0; n < rate * 3; n++) {
      const t = n / rate, edge = Math.sin(t * 5) * lead;
      D.snow = +(t < 1.5); D.grind = +(t >= 2.5); D.air = 1 - D.snow - D.grind;
      D.turn = pose.edge = pose.lean = edge * D.snow;
      pose.load = THREE.MathUtils.smoothstep(t, 1, 1.5) * D.snow;
      pose.twist = edge * (0.25 + 0.48 * pose.load);
      pose.armSwing = D.air * edge;
      pose.crouch = 0.26 + 0.65 * pose.load + 0.4 * D.air;
      model.apply(pose, 1 / rate);
      model.root.updateMatrixWorld(true);
      skin.update();
      for (const { hand, fore, upper, axis } of arms) {
        const a = point(upper), b = point(fore), c = point(hand);
        const finger = axis.clone().applyQuaternion(hand.getWorldQuaternion(new THREE.Quaternion()));
        const u = b.clone().sub(a), f = c.clone().sub(b);
        wrist = Math.max(wrist, deg(f.angleTo(finger)));
        elbow = Math.max(elbow, deg(u.angleTo(f)));
        open = Math.min(open, deg(u.angleTo(f)));
        extension = Math.max(extension, a.distanceTo(c) / (u.length() + f.length()));
      }
    }
    check(wrist <= 15.5 && elbow < 149 && open > 8 && extension <= 0.997,
      `${rate} Hz, lead ${lead}: glove ≤ ${wrist.toFixed(1)}°, elbows ${open.toFixed(1)}–${elbow.toFixed(1)}°, reach ${(100 * extension).toFixed(2)}%`);
  }

  // Targets in board space must also hold on the skinned rider. The two
  // skeletons have different arm lengths and shoulder offsets.
  for (const name of Object.keys(GRAB_TARGETS) as GrabName[]) {
    let gap = 0, bend = 0, step = 0, drift = 0, ankle = 0;
    const pose = defaultPose(), goal = GRAB_TARGETS[name], arm = arms[goal.hand];
    Object.assign(model.motion.drive, { lead: 1, air: 1, grind: 0, snow: 0, trick: 1 });
    let previous = new THREE.Vector3();
    for (let f = 0; f <= 58; f++) {
      const w = THREE.MathUtils.smoothstep(f, 0, 9) * (1 - THREE.MathUtils.smoothstep(f, 50, 58));
      Object.assign(pose, { grab: name, grabAmount: w, crouch: 0.3 + 0.68 * w, tuck: 0.25 + 0.62 * w, twist: 0.4, armSwing: -0.4 });
      model.apply(pose, 1 / 60);
      model.root.updateMatrixWorld(true);
      skin.update();
      const wrist = point(arm.hand), edge = goal.point.clone().applyMatrix4(model.board.matrix);
      if (f) step = Math.max(step, previous.distanceTo(wrist));
      previous.copy(wrist);
      if (w < 1) continue;
      gap = Math.max(gap, edge.distanceTo(wrist));
      drift = Math.max(drift, model.rig.hand[goal.hand].distanceTo(edge));
      const glove = arm.axis.clone().applyQuaternion(arm.hand.getWorldQuaternion(new THREE.Quaternion()));
      bend = Math.max(bend, deg(glove.angleTo(wrist.sub(point(arm.fore)))));
      for (let i = 0; i < 2; i++) ankle = Math.max(ankle, model.rig.foot[i].distanceTo(model.rig.hip[i]));
    }
    check(gap < 0.001 && drift < 0.001 && bend < 37.3 && ankle < model.legLength && step < 0.25,
      `${name}: grip miss ${(gap * 1000).toFixed(1)} mm, rig ${(drift * 1000).toFixed(1)} mm, wrist ${bend.toFixed(1)}°, step ${step.toFixed(3)} m, leg ${ankle.toFixed(2)} m`);
  }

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
