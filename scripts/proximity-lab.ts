// Run with the same rolldown flags as alpine:lab.
import assert from 'node:assert/strict';
import { Proximity } from '../src/game/proximity';
import { Scoring } from '../src/game/scoring';
import type { TrickResult } from '../src/rider/rider';

function line(gap: number, frames: number, active = true, exits = true) {
  const p = new Proximity();
  p.sample(2, 'snow', 0, false);
  for (let i = 0; i < frames; i++) p.sample(gap, 'snow', 0, active);
  if (exits) p.sample(2, 'snow', 0, false);
  return p;
}
const short = line(0.2, 6), long = line(0.2, 12), wide = line(0.45, 12);
assert.equal(long.bestTicks, 12);
assert.equal(long.ticks, 0);
assert.ok(long.bonus > short.bonus && short.bonus > 0);
assert.ok(Math.abs(long.best / wide.best - 2) < 1e-6);
assert.ok(line(0.05, 1000).bonus <= 1);
for (const p of [line(0.01, 20), line(0.3, 2), line(0.92, 15), line(0.4, 9, false), line(0.4, 9, true, false)]) assert.equal(p.best, 0);
const split = new Proximity();
for (const id of [1, 2]) for (const gap of [3, 0.2, 0.2, 0.2]) split.sample(gap, 'tree', id, true);
assert.equal(split.best, 0);
split.sample(3, 'tree', 2, true);
assert.equal(split.bestTicks, 3);
split.reset();
assert.equal(split.best, 0);
const t: TrickResult = { name: 'Front flip', landing: 'clean', flips: 1, spinDeg: 0, grabs: [], grinds: [], perfect: false, impact: 0, airTime: 1.2 };
const v4 = new Scoring(), beta = new Scoring();
let prev = Infinity;
for (let i = 0; i < 40; i++) {
  const pass = { name: 'Tight', mult: 1.5, kind: 'snow' as const };
  const paid = beta.addTrick(t, pass, long), base = v4.addTrick(t, pass);
  assert.equal(paid.points, base.points);
  const n = paid.skill?.points ?? 0;
  assert.ok(n <= prev);
  if (!i) assert.ok(n > 0 && paid.skill!.mult < 2);
  prev = n;
  beta.bank(); v4.bank();
  assert.deepEqual(beta.stats, v4.stats);
}
assert.equal(prev, 0);
beta.reset();
for (const edit of [{ landing: 'bail' }, { landing: 'sketchy' }, { flips: 0 }, { ground: true }, { grinds: [{ name: 'box', time: 2 }] }]) {
  beta.addTrick({ ...t, ...edit } as TrickResult, null, long);
  assert.equal(beta.skillTotal, 0);
}
console.log('PASS stopwatch, clearance, duration, guards, fade and 40 v4 banks', short.bonus, long.bonus, wide.bonus);
