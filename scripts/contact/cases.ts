/** Writes cases.json: the full starting state and every input for each matrix case. The runner reads only that file. */
import fs from 'node:fs';
const h = 1 / 60, D = Math.PI / 180, cases: any[] = [];
const add = (id: string, group: string, world: any, c: any) => cases.push({ id, group, world, mode: 'air', x: 0, z: 0, clear: 1, v: [0, 0, 12], yaw: 0, pitch: 0, edge: 0, spinVel: 0, flipVel: 0, spinAccum: 0, flipAccum: 0, switch: false, inputs: [], ticks: 130, ...c });
// clearance chosen so contact falls at 1/8, 3/8, 5/8, 7/8 of a tick about five ticks after the start
const clear = (vn: number, k: number, reach = 0) => vn * h * (5 + (2 * k + 1) / 8) + reach;
for (const deg of [0, 15, 30]) for (const vn of [2, 5, 9, 15]) for (let k = 0; k < 4; k++) add(`level-${deg}-${vn}-${k}`, '1 level', { kind: 'plane', deg }, { clear: clear(vn, k), v: [0, -vn, 12] });
for (const deg of [0, 30]) for (const [name, pitch, edge] of [['nose20', 20, 0], ['tail20', -20, 0], ['nose45', 45, 0], ['tail45', -45, 0], ['edge20', 0, 20]] as const) for (let k = 0; k < 4; k++)
  add(`tilt-${deg}-${name}-${k}`, '2 tilted', { kind: 'plane', deg }, { clear: clear(5, k, 0.62 * Math.abs(Math.sin(pitch * D))), v: [0, -5, 12], pitch: pitch * D, edge: edge * D });
for (const sw of [false, true]) for (const p of [0.4, 0.6, 0.8, 1.0]) for (const s of [1, -1])
  add(`flip-${sw ? 'switch' : 'regular'}-${s > 0 ? 'over' : 'under'}-${p}`, '3 close flip', { kind: 'plane', deg: 15 }, { clear: clear(5, 1, 0.4), v: [0, -5, 12], yaw: sw ? Math.PI : 0, switch: sw, pitch: (sw ? -1 : 1) * s * p, flipVel: 5, flipAccum: 2 * Math.PI + s * p });
// Placed inside the probe's reach so the grade is taken at exactly this pitch: just either side of the clean (0.5) and bail (0.88) limits.
for (const sw of [false, true]) for (const p of [0.49, 0.51, 0.87, 0.89]) for (const s of [1, -1])
  add(`limit-${sw ? 'switch' : 'regular'}-${s > 0 ? 'nose' : 'tail'}-${p}`, '3 close flip', { kind: 'plane', deg: 0 }, { clear: 0.15, v: [0, -5, 12], yaw: sw ? Math.PI : 0, switch: sw, pitch: s * p, flipAccum: 2 * Math.PI });
for (const sw of [false, true]) add(`flip-upside-down-${sw ? 'switch' : 'regular'}`, '3 close flip', { kind: 'plane', deg: 15 }, { clear: 0.7, v: [0, -5, 12], yaw: sw ? Math.PI : 0, switch: sw, pitch: Math.PI, flipVel: 2, flipAccum: Math.PI });
for (const turn of [180, 540]) for (const held of [true, false]) for (const buf of [true, false])
  add(`spin-${turn}-${held ? 'grab' : 'nograb'}-${buf ? 'buffered' : 'plain'}`, '4 spin and grab', { kind: 'plane', deg: 15 }, { clear: clear(5, 2, 0.5), v: [0, -5, 12], yaw: 0.3, spinVel: 5, spinAccum: turn * D - 0.3,
    inputs: [{ from: 0, to: held ? 60 : 3, grab: true }, ...(buf ? [{ from: 0, to: 5, jump: true }] : [])] });
for (const shape of ['seam', 'knuckle', 'bank']) for (const yaw of [0, 40, 90]) for (let k = 0; k < 4; k++) add(`mesh-${shape}-${yaw}-${k}`, '5 terrain mesh', { kind: 'mesh', shape }, { x: 0.3, z: -1.2 + k * 0.45, clear: clear(5, k), v: [0, -5, 12], yaw: yaw * D });
for (const trail of ['alpine', 'run']) for (const x of [-14, 1, 15]) for (let z = 30; z <= 580; z += 55) for (const yaw of [0, 40]) add(`${trail}-${x}-${z}-${yaw}`, '5 terrain mesh', { kind: trail }, { x, z, clear: 0.6, v: [0, -5, 14], yaw: yaw * D, ticks: 130 });
for (let i = 0; i < 9; i++) for (const [name, speed, jump] of [['pop', 1, true], ['roll', 1, false], ['short', 0.7, false]] as const) add(`ramp-alpine-${i}-${name}`, '6 ramp', { kind: 'alpine' }, { mode: 'ramp', kicker: i, speed, jump, ticks: 420 });
for (const z of [85, 157, 234, 470]) for (const jump of [true, false]) add(`ramp-run-${z}-${jump ? 'pop' : 'roll'}`, '6 ramp', { kind: 'run' }, { mode: 'lane', x: 0, z: z - 20, lip: z, v: [0, 0, 14], jump, ticks: 300 });
for (const kind of ['rail', 'box']) for (const vn of [2, 4, 6]) for (let k = 0; k < 4; k++) add(`${kind}-drop-${vn}-${k}`, '7 rail and box', { kind: 'jib', jib: kind }, { z: 14, clear: 0.7 + clear(vn, k), v: [0, -vn, 10], ticks: 150 });
for (const [n, x, vx] of [['end', 0, 0], ['side', 1.2, 2.5], ['beside', 2.6, 0], ['edge', 2.1, 0]] as const) for (const vn of [2, 5]) add(`box-exit-${n}-${vn}`, '7 rail and box', { kind: 'jib', jib: 'box' }, { x, z: 16, clear: n === 'beside' ? clear(vn, 1) : 0.7 + clear(vn, 1), v: [vx, -vn, 9], ticks: 180 });
// Over the coping and back with no input, tucked, and too slow to reach it. z sits inside each pipe.
for (const [trail, x, z, side] of [['run', 0, 315, 1], ['run', 0, 315, -1], ['run', 24, 445, 1], ['alpine', 22, 360, 1], ['alpine', 24, 145, 1]] as const) for (const [n, across, tuck] of [['over', 11, 0], ['tuck', 11, 1], ['low', 5, 0]] as const)
  add(`pipe-${trail}-${z}-${side > 0 ? 'right' : 'left'}-${n}`, '8 pipe', { kind: trail }, { x, z, clear: 0.5, v: [side * across, -1, 7], yaw: side * 1, inputs: tuck ? [{ from: 0, to: 400, tuck }] : [], ticks: 400 });
// Stand-ins for the 16 lost cases: a real ollie close to the snow, tricks from inputs only.
for (const deg of [8, 20]) for (const sp of [8, 14]) for (const [n, f] of [['none', null], ['spin', { x: 1, y: 0 }], ['front', { x: 0, y: -1 }], ['back', { x: 0, y: 1 }]] as const)
  add(`close-${deg}-${sp}-${n}`, '12 close-ground tricks', { kind: 'plane', deg }, { mode: 'ground', v: [0, 0, sp], inputs: [{ from: 5, to: 40, jump: true }, ...(f ? [{ from: 43, to: 44, flick: f }] : [])], ticks: 200 });
fs.writeFileSync(process.argv[2], JSON.stringify(cases));
console.log(cases.length, 'cases');
