/** Cost of the rider's own step in ms, no drawing. node cpu.js prints the median and 99th percentile, and heap growth per step. */
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
const ctx = new Proxy({}, { get: () => () => ({ addColorStop() {} }), set: () => true });
(globalThis as any).document = { createElement: () => ({ width: 0, height: 0, getContext: () => ctx }) };
const { Rider } = await import('../../src/rider/rider');
await RAPIER.init();
const DT = 1 / 60, world = new RAPIER.World({ x: 0, y: -9.81, z: 0 }), q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), 0.25);
world.timestep = DT;
world.createCollider(RAPIER.ColliderDesc.cuboid(400, 0.5, 40000).setTranslation(0, -0.5, 0).setRotation(q));
const r: any = new Rider(new THREE.Scene(), world, RAPIER), inp: any = { steer: 0, tuck: 0, brake: 0, jump: false, grab: false };
r.spawn(new THREE.Vector3(0, 1, 0), 0);
const N = 60000, ms = new Float64Array(N); let landings = 0; r.onLand = () => { landings++; };
const loop = (n: number, keep: boolean) => { for (let i = 0; i < n; i++) { inp.jump = i % 90 < 30; inp.brake = r.speed > 16 ? 0.6 : 0; const a = performance.now(); r.prePhysics(inp, DT); const b = performance.now(); if (keep) ms[i] = b - a; world.step(); r.postPhysics(); } };
loop(20000, false);
const g = (globalThis as any).gc; g?.(); const h0 = process.memoryUsage().heapUsed; landings = 0;
loop(N, true);
g?.(); const kept = process.memoryUsage().heapUsed - h0; ms.sort();
console.log(JSON.stringify({ median: ms[N >> 1], p99: ms[Math.floor(N * 0.99)], mean: ms.reduce((a, b) => a + b) / N, landings, keptBytes: kept }));
