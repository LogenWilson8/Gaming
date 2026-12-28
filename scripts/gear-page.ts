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

  const arms = ['Left', 'Right'].map((s, i) => {
    const get = (joint: string) => {
      let found!: THREE.Bone;
      skin.holder.traverse(o => { if ((o as THREE.Bone).isBone && o.name.endsWith(s + joint)) found = o as THREE.Bone; });
      return found;
    };
    const hand = get('Hand'), fore = get('ForeArm');
    const axis = new THREE.Vector3(0, 0, i ? 1 : -1).applyQuaternion(hand.getWorldQuaternion(new THREE.Quaternion()).invert());
    return { hand, fore, upper: get('Arm'), axis };
  });
  const point = (bone: THREE.Object3D) => bone.getWorldPosition(new THREE.Vector3());
  const deg = THREE.MathUtils.radToDeg;
  // Watch both gloves in the skinned rider's hip frame. A position check
  // alone misses the elbow flipping through a straight shoulder-to-wrist line.
  const drive = model.motion.drive;
  for (const lead of [1, -1]) for (const bomb of [false, true]) for (const edge of bomb ? [0] : [-1, 0, 1]) {
    const pose = defaultPose(), prev = arms.map(() => new THREE.Quaternion());
    Object.assign(drive, { lead, speed: bomb ? 0.12 : 0.86, snow: 1, air: 0, trick: 0 });
    model.motion.reset();
    let back = Infinity, width = 0, roll = 0, flex = 0;
    let forward = Infinity, extension = 0, closed = 180, open = 0;
    for (let f = 0; f < 130; f++) {
      const w = THREE.MathUtils.smoothstep(f, 30, 52) * (1 - THREE.MathUtils.smoothstep(f, 90, 114));
      // Hold W through steering into and back out of each edge. A straight
      // tuck alone misses the trailing wrist folding behind the jacket.
      const load = bomb ? w : 0;
      const turn = drive.turn = edge * THREE.MathUtils.smoothstep(f, 46, 60) * (1 - THREE.MathUtils.smoothstep(f, 80, 94));
      Object.assign(pose, { crouch: 0.2 + w * (bomb ? 0.7 : 0.6), bend: w * (bomb ? 0.13 : 0.25),
        lean: turn * (turn > 0 ? 0.6 : 0.3), twist: -turn * lead * 0.25,
        bomb: lead * load, load, tweakPitch: 0.3 * load });
      model.apply(pose, 1 / 60);
      model.root.updateMatrixWorld(true);
      skin.update();
      for (const [i, arm] of arms.entries()) {
        const q = arm.hand.getWorldQuaternion(new THREE.Quaternion());
        if (f > 0) roll = Math.max(roll, deg(prev[i].angleTo(q)));
        prev[i].copy(q);
        const wrist = point(arm.hand), delta = wrist.clone().sub(model.rig.pelvisPos).applyQuaternion(model.rig.pelvisQ.clone().invert());
        if (edge) {
          const chest = model.rig.spineQ.clone().invert(), elbow = point(arm.fore);
          const upper = elbow.clone().sub(point(arm.upper)).applyQuaternion(chest);
          const fore = wrist.clone().sub(elbow).applyQuaternion(chest);
          const angle = 180 - deg(upper.angleTo(fore));
          closed = Math.min(closed, angle);
          open = Math.max(open, angle);
          forward = Math.min(forward, fore.x);
          extension = Math.max(extension, deg(Math.atan2(-upper.x, -upper.y)));
        }
        back = Math.min(back, delta.x);
        width = Math.max(width, Math.abs(delta.z));
        flex = Math.max(flex, deg(arm.axis.clone().applyQuaternion(q).angleTo(wrist.sub(point(arm.fore)))));
      }
    }
    if (edge) {
      check(forward > 0.05 && extension < 45 && closed > 75 && open < 150,
        `${lead > 0 ? 'regular' : 'switch'} edge ${edge}: forearm forward ${forward.toFixed(2)} m, shoulder back ${extension.toFixed(1)} deg, elbow ${closed.toFixed(1)} to ${open.toFixed(1)} deg`);
    }
    check(back > -0.02 && width < (edge ? 0.48 : 0.4) && roll < 15 && flex < 8,
      `${lead > 0 ? 'regular' : 'switch'} ${bomb ? 'bomb' : 'tuck'} edge ${edge}: wrist x ≥ ${back.toFixed(2)} m, side ≤ ${width.toFixed(2)} m, turn ${roll.toFixed(1)}°/frame, flex ${flex.toFixed(1)}°`);
  }
  // W + held jump winds the torso much further than a tuck or bomb.
  // Track the bend around the moving shoulder-wrist line. Frame limits
  // alone let a full sleeve turn pass as a series of small rotations.
  // Measure the actual dressed rig, independently of its IK targets.
  const spine = ['Hips', 'Spine1', 'Spine2', 'Neck'].map(name => {
    let b!: THREE.Object3D;
    skin.holder.traverse(o => { if ((o as THREE.Bone).isBone && o.name.endsWith(name)) b = o; });
    return b;
  });
  const sleeveGap = (arm: typeof arms[number]) => {
    const center = spine.map(point);
    const e = point(arm.fore), h = point(arm.hand);
    let gap = Infinity;
    for (let j = 1; j < center.length; j++) {
      const segment = new THREE.Line3(center[j - 1], center[j]);
      for (let k = 0; k <= 4; k++) {
        const p = e.clone().lerp(h, k / 4);
        gap = Math.min(gap, p.distanceTo(segment.closestPointToPoint(p, true, new THREE.Vector3())));
      }
    }
    return gap;
  };
  const original = { ...drive };
  for (const lead of [1, -1]) for (const edge of [-1, 0, 1]) {
    model.motion.reset();
    const pose = defaultPose(), ramp = THREE.MathUtils.smoothstep;
    let clearance = Infinity;
    const last = arms.map(() => ({ axis: new THREE.Vector3(), bend: new THREE.Vector3(),
      hand: new THREE.Quaternion(), angle: 0, low: 0, high: 0 }));
    let wristX = Infinity, forward = Infinity, turn = 0, swivel = 0, extension = 0, open = 0;
    for (let f = 0; f < 235; f++) {
      const held = ramp(f, 22, 70) * (1 - ramp(f, 110, 125));
      const steer = edge * ramp(f, 48, 72) * (1 - ramp(f, 102, 124));
      const air = f >= 110 && f < 174 ? 1 : 0;
      const fold = ramp(f, 116, 135) * (1 - ramp(f, 150, 170));
      if (f === 110) model.motion.pop(1);
      if (f === 174) model.motion.land(0.8, 0);
      Object.assign(drive, { lead, speed: 0.7, turn: steer * 0.8, snow: 1 - air, air, flip: air, inverted: fold, trick: 0 });
      Object.assign(pose, { load: held, bend: 0.25 + 0.22 * held, crouch: 0.72 - 0.44 * ramp(f, 110, 125),
        lean: steer * (edge > 0 ? 0.43 : 0.23), twist: -0.93 * lead * steer, tuck: 0.8 * fold });
      model.apply(pose, 1 / 60);
      model.root.updateMatrixWorld(true);
      skin.update();
      for (const [i, arm] of arms.entries()) {
        clearance = Math.min(clearance, sleeveGap(arm));
        const prev = last[i], chest = model.rig.spineQ.clone().invert();
        const wrist = point(arm.hand), elbow = point(arm.fore), shoulder = point(arm.upper);
        const up = elbow.clone().sub(shoulder).applyQuaternion(chest);
        const fore = wrist.clone().sub(elbow).applyQuaternion(chest);
        const axis = up.clone().add(fore).normalize();
        const bend = up.clone().addScaledVector(axis, -up.dot(axis)).normalize();
        const hand = arm.hand.getWorldQuaternion(new THREE.Quaternion()).premultiply(chest);
        if (f) {
          prev.bend.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(prev.axis, axis));
          const sine = prev.bend.clone().cross(bend).dot(axis);
          prev.angle += deg(Math.atan2(sine, prev.bend.dot(bend)));
          prev.low = Math.min(prev.low, prev.angle);
          prev.high = Math.max(prev.high, prev.angle);
          swivel = Math.max(swivel, prev.high - prev.low);
          turn = Math.max(turn, deg(hand.angleTo(prev.hand)));
        }
        prev.axis.copy(axis);
        prev.bend.copy(bend);
        prev.hand.copy(hand);
        if (f >= 22 && f < 110) {
          wristX = Math.min(wristX, wrist.sub(model.rig.pelvisPos).applyQuaternion(model.rig.pelvisQ.clone().invert()).x);
        }
        forward = Math.min(forward, fore.x);
        extension = Math.max(extension, deg(Math.asin(-up.x / up.length())));
        open = Math.max(open, 180 - deg(up.angleTo(fore)));
      }
    }
    const stance = (lead > 0 ? 'regular' : 'switch') + ' charge edge ' + edge;
    check(clearance > 0.215, stance + ': closest sleeve center to spine ' + clearance.toFixed(3) + ' m');
    check(wristX > -0.02 && forward > 0 && extension < 45 && open < 155,
      stance + ': wrist ' + wristX.toFixed(2) + ' m, forearm ' + forward.toFixed(2) + ' m, extension ' + extension.toFixed(1) + ' deg, elbow ' + open.toFixed(1) + ' deg');
    check(swivel < 130 && turn < 22, stance + ': elbow sweep ' + swivel.toFixed(1) + ' deg, hand step ' + turn.toFixed(1) + ' deg');
  }
  // Repeat identical straight jumps with different style draws. Make
  // sure the variation comes from the rider and stays smooth into metal.
  const depth: number[] = [], height: number[] = [], style: number[] = [];
  let pump = 0, stepSize = 0, gap = Infinity;
  for (const seed of [23, 158, 801, 1196, 4018, 56781, 92811, 23]) {
    model.resetMotion();
    model.motion.reset(seed);
    const pose = defaultPose(), prev = arms.map(() => new THREE.Vector3());
    const base = [0, 0];
    for (let f = 0; f < 195; f++) {
      const air = f >= 80 && f < 125, grind = f >= 125 && f < 170;
      const load = THREE.MathUtils.smoothstep(f, 10, 60) * (1 - THREE.MathUtils.smoothstep(f, 80, 98));
      if (f === 80) model.motion.pop(1);
      if (f === 125) model.motion.land(0.55, 0);
      Object.assign(drive, { lead: 1, turn: 0, speed: 0.7, snow: air || grind ? 0 : 1, air: +air,
        grind: +grind, metal: air ? THREE.MathUtils.smoothstep(f, 112, 125) : 0, flip: 0, inverted: 0 });
      Object.assign(pose, { load, crouch: 0.22 + 0.46 * load, bend: 0.14 + 0.15 * load,
        lean: grind ? 0.15 * Math.sin((f - 125) / 8) : 0 });
      model.apply(pose, 1 / 60);
      model.root.updateMatrixWorld(true);
      skin.update();
      if (f === 79) depth.push(point(spine[0]).y);
      if (f === 108) {
        height.push(point(arms[1].hand).y - point(arms[0].hand).y);
        // The idle breathing clock keeps running between attempts. Compare
        // the actual style contribution before that independent animation.
        style.push(model.rig.hand[1].y - model.rig.shoulder[1].y);
      }
      for (const [i, arm] of arms.entries()) {
        const hand = point(arm.hand), relative = hand.y - point(arm.upper).y;
        if (f === 79) base[i] = relative;
        if (f >= 80 && f <= 95) pump = Math.max(pump, relative - base[i]);
        if (f) stepSize = Math.max(stepSize, hand.distanceTo(prev[i]));
        gap = Math.min(gap, sleeveGap(arm));
        prev[i].copy(hand);
      }
    }
  }
  const span = (v: number[]) => Math.max(...v) - Math.min(...v);
  check(Math.max(...depth) < 0.6 && span(depth) > 0.015 && span(height) > 0.08,
    'repeated jumps: hip heights ' + depth.map(n => n.toFixed(3)).join(', ') + ', hand variation ' + span(height).toFixed(3) + ' m');
  check(Math.abs(depth[0] - depth[7]) < 1e-5 && Math.abs(style[0] - style[7]) < 0.001,
    'the same seed repeats hip depth and shoulder-relative reach within 1 mm');
  check(pump < 0.22 && stepSize < 0.125 && gap > 0.215,
    'jump to rail: arm lift ' + pump.toFixed(3) + ' m, step ' + stepSize.toFixed(3) + ' m, sleeve gap ' + gap.toFixed(3) + ' m');
  Object.assign(drive, original);
  model.motion.reset();
  drive.speed = 0;
  // Targets in board space must also hold on the skinned rider. The two
  // skeletons have different arm lengths and shoulder offsets.
  for (const name of Object.keys(GRAB_TARGETS) as GrabName[]) {
    let gap = 0, bend = 0, step = 0, drift = 0, ankle = 0, unwind = 0;
    let freeGap = Infinity;
    const chest = new THREE.Quaternion();
    const pose = defaultPose(), goal = GRAB_TARGETS[name], arm = arms[goal.hand];
    Object.assign(model.motion.drive, { lead: 1, air: 1, grind: 0, snow: 0, trick: 1 });
    let previous = new THREE.Vector3();
    for (let f = 0; f <= 70; f++) {
      const w = THREE.MathUtils.smoothstep(f, 0, 9) * (1 - THREE.MathUtils.smoothstep(f, 50, 58));
      Object.assign(pose, { grab: name, grabAmount: w, crouch: 0.3 + 0.68 * w, tuck: 0.25 + 0.62 * w, twist: 0.4, armSwing: -0.4 });
      if (!w) pose.grab = null;
      model.apply(pose, 1 / 60, 1);
      model.root.updateMatrixWorld(true);
      skin.update();
      freeGap = Math.min(freeGap, sleeveGap(arms[1 - goal.hand]));
      if (f > 50) unwind = Math.max(unwind, deg(chest.angleTo(model.rig.spineQ)));
      chest.copy(model.rig.spineQ);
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
    check(freeGap > 0.215, name + ': free sleeve gap ' + freeGap.toFixed(3) + ' m');
    check(unwind > 1 && unwind < 9, `${name}: chest unwinds at most ${unwind.toFixed(1)} degrees per frame at 60 Hz`);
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
