// Records what the game really plays: a built game, real keys or touch, and a stepped clock that
// moves the game and an offline audio renderer together. Same inputs give the same samples.
// node capture.cjs <dist> <phone|desktop> <run|alpine> <out folder>   (see README.md for the build)
const { chromium } = require('playwright'), http = require('http'), fs = require('fs'), path = require('path');
const [, , dist, kind, trail, outDir] = process.argv, phone = kind === 'phone', RATE = 44100;
const T = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.json': 'application/json', '.svg': 'image/svg+xml' };
const serve = (dir) => new Promise((ok) => { const s = http.createServer((q, r) => { let u = decodeURIComponent(q.url.split('?')[0]).replace(/^\/Gaming/, ''); if (u === '/' || !u) u = '/index.html'; const f = path.join(dir, u); if (!f.startsWith(path.resolve(dir)) || !fs.existsSync(f)) { r.statusCode = 404; return r.end(); } r.setHeader('content-type', T[path.extname(f)] || 'application/octet-stream'); fs.createReadStream(f).pipe(r); }).listen(0, () => ok(s)); });

function shim({ trail, RATE }) {
  localStorage.setItem('sendit.trail', trail); localStorage.setItem('sendit.settings.v1', JSON.stringify({ quality: 'low', camStyle: 'steady', sound: true }));
  let now = 1000, q = [], id = 0;
  const seeded = (seed) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  performance.now = () => now; Math.random = seeded(1);
  Date.now = () => 99; // the seed of the sound's own random numbers
  window.__sr = seeded(99); // the same for a build from before it had any, see README.md
  window.requestAnimationFrame = (f) => { q.push([++id, f]); return id; };
  window.cancelAnimationFrame = (i) => { q = q.filter((x) => x[0] !== i); };
  for (const n of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced']) WebGL2RenderingContext.prototype[n] = () => {};
  let off = null, done = null, at = 0;
  Object.defineProperty(OfflineAudioContext.prototype, 'state', { get: () => 'running' });
  window.AudioContext = function () { off = new OfflineAudioContext(1, RATE * 60, RATE); return off; };
  const sync = async () => { if (!off) return; at += 1 / 60; const p = off.suspend(at); if (!done) done = off.startRendering(); else OfflineAudioContext.prototype.resume.call(off); await p; };
  const frame = () => { now += 1000 / 60; const c = q; q = []; for (const [, f] of c) f(now); };
  window.P = {
    waiting: () => q.length, frame, time: () => at,
    async step(n) {
      const o = [];
      for (let i = 0; i < n; i++) {
        frame(); await sync();
        const r = sendIt.rider, p = r.physicsPosition, s = sendIt.slope.powder;
        o.push({ st: r.state, v: +r.speed.toFixed(2), e: +r.edge.toFixed(3), slip: +r.slip.toFixed(2), g: r.grounded, bed: +(s.sample(p, 2) ? s.depth : 0).toFixed(3), k: r.grindRail?.kind ?? null, p: [p.x, p.y, p.z] });
      }
      return o;
    },
    place(c) {
      const S = sendIt, R = S.rider; S.restart();
      const at = S.slope.slopeToWorld(c.x, 0, c.z); at.y = S.chase.groundAt(at.clone().setY(at.y + 5)) + 0.93 + (c.h || 0);
      const y = c.yaw || 0, d = S.slope.slopeToWorld(Math.sin(y), 0, Math.cos(y)).sub(S.slope.slopeToWorld(0, 0, 0)).normalize().multiplyScalar(c.v);
      R.spawn(at, y); R.rigidBody.setLinvel({ x: d.x, y: d.y, z: d.z }, true); R.velocity.copy(d); R.prevPos.copy(at); R.currPos.copy(at);
    },
    // A stretch of trail whose snow is loose, or groomed, all the way along.
    find(loose) {
      const S = sendIt; let best = null, score = -1;
      for (let z = 8; z < 440; z += 4) for (let x = -34; x <= 34; x += 2) {
        let worst = loose ? 9 : 0;
        for (let d = 0; d <= 40; d += 4) for (const w of [-1.5, 0, 1.5]) { const p = S.slope.slopeToWorld(x + w, 0, z + d); p.y = S.chase.groundAt(p.clone().setY(p.y + 5)); const b = S.slope.powder.sample(p, 0.5) ? S.slope.powder.depth : 0; worst = loose ? Math.min(worst, b) : worst + +(b > 0.02 && b < 0.075); }
        if (worst > score) { score = worst; best = { x, z }; }
      }
      return { ...best, score };
    },
    async wav() {
      OfflineAudioContext.prototype.resume.call(off); const d = (await done).getChannelData(0).subarray(0, Math.floor(at * RATE)), b = new Uint8Array(d.buffer.slice(0, d.byteLength));
      let s = ''; for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode.apply(null, b.subarray(i, i + 32768)); return btoa(s);
    },
  };
}
const place = trail === 'alpine'
  ? { rail: { x: -19, z: 65, v: 12 }, box: { x: 12, z: 295, v: 12 }, ramp: { x: 12, z: 176, v: 18 }, pipe: { x: 23, z: 354, v: 15, yaw: 1.35 } }
  : { rail: { x: -22, z: 94, v: 12 }, box: { x: 22, z: 94, v: 12 }, ramp: { x: 0, z: 137, v: 16 }, pipe: { x: 28, z: 452, v: 13, yaw: 1.35 } };
const J = 'jump', carve = [[5, 'stick', [1, 0]], [50, 'stick', [0, 0]]], line = [[45, 'stick', [0, -1]], [85, 'stick', [0, 0]]];
const rides = {
  groomedCarve: { at: (f) => ({ ...f.groomed, v: 13 }), n: 60, do: carve },
  powderCarve: { at: (f) => ({ ...f.powder, v: 13 }), n: 60, do: carve },
  groomedLine: { at: (f) => ({ ...f.groomed, v: 13 }), n: 95, do: line },
  powderLine: { at: (f) => ({ ...f.powder, v: 13 }), n: 95, do: line },
  groomedDrop: { at: (f) => ({ ...f.groomed, v: 12, h: 3 }), n: 130, do: [] },
  powderDrop: { at: (f) => ({ ...f.powder, v: 12, h: 3 }), n: 130, do: [] },
  jump: { at: () => place.ramp, n: 230, do: [[14, J, true], [trail === 'alpine' ? 48 : 60, J, false]] },
  rail: { at: () => place.rail, n: 170, do: [[2, J, true], [16, J, false]] },
  box: { at: () => place.box, n: 170, do: [[2, J, true], [trail === 'alpine' ? 16 : 20, J, false]] },
  pipe: { at: () => place.pipe, n: 240, do: [] },
  crash: { at: (f) => ({ ...f.powder, v: 13, h: 2 }), n: 230, do: [[2, 'stick', [0, -1]], [60, 'stick', [0, 0]]] },
  // Riding fast, then the pause menu, then back.
  pause: { at: (f) => ({ ...f.groomed, v: 16 }), n: 150, do: [[40, 'menu'], [100, 'menu']] },
  restart: { at: (f) => ({ ...f.powder, v: 12, h: 4 }), n: 100, do: [[60, 'restart']] },
};
(async () => {
  const s = await serve(path.resolve(dist)), b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] }), errs = [];
  const ctx = await b.newContext(phone ? { viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true } : { viewport: { width: 1280, height: 720 } });
  await ctx.addInitScript(shim, { trail, RATE });
  const p = await ctx.newPage(); p.setDefaultTimeout(120000); p.on('pageerror', (e) => errs.push(e.message));
  await p.goto(`http://localhost:${s.address().port}/Gaming/`);
  // Polled from here: the page's own frame clock is stopped.
  const until = async (f) => { for (let i = 0; i < 300; i++) { if (await p.evaluate(f)) return; await p.waitForTimeout(100); } throw new Error('the game did not load'); };
  await until(() => !!window.sendIt?.rider?.skin); await p.waitForLoadState('networkidle'); await until(() => P.waiting() > 0); await p.waitForTimeout(1500);
  await p.evaluate(() => { for (let i = 0; i < 20; i++) P.frame(); });
  if (phone) await p.locator('#dropIn').tap(); else await p.locator('#dropIn').click();
  await p.waitForTimeout(800); await p.evaluate(() => P.step(30));
  const io = phone && await ctx.newCDPSession(p), pts = new Map();
  const touch = async (id, at) => { const had = pts.get(id); if (!at && !had) return; if (at) pts.set(id, at); else pts.delete(id); const list = at ? [...pts] : [[id, had]]; await io.send('Input.dispatchTouchEvent', { type: at ? (had ? 'touchMove' : 'touchStart') : 'touchEnd', touchPoints: list.map(([id, [x, y]]) => ({ id, x, y })) }); await p.waitForTimeout(80); }; // Chrome holds moves back to its own frame
  const act = async (c, v) => {
    if (c === 'menu') return phone ? p.locator('#menuBtn').tap() : p.keyboard.press('Escape');
    if (c === 'restart') return phone ? p.evaluate(() => sendIt.restart()) : p.keyboard.press('KeyR');
    if (c === 'stick') { const [x, y] = v; if (phone) { if (!x && !y) return touch(1); if (!pts.has(1)) await touch(1, [150, 250]); return touch(1, [150 + x * 65, 250 - y * 65]); } for (const [k, on] of [['KeyA', x < 0], ['KeyD', x > 0], ['KeyW', y > 0], ['KeyS', y < 0]]) on ? await p.keyboard.down(k) : await p.keyboard.up(k); return; }
    if (phone) { const q = await p.locator('#jumpBtn').boundingBox(); return touch(2, v && [q.x + q.width / 2, q.y + q.height / 2]); }
    v ? await p.keyboard.down('Space') : await p.keyboard.up('Space');
  };
  const spots = await p.evaluate(() => ({ powder: P.find(true), groomed: P.find(false) })), res = {};
  for (const k in rides) {
    const R = rides[k], out = []; await p.evaluate((c) => P.place(c), R.at(spots)); const from = await p.evaluate(() => P.time());
    const cuts = [...new Set([0, ...R.do.map((d) => d[0]), R.n])].sort((a, b) => a - b);
    for (let i = 0; i < cuts.length - 1; i++) { for (const d of R.do) if (d[0] === cuts[i]) await act(d[1], d[2]); out.push(...await p.evaluate((n) => P.step(n), cuts[i + 1] - cuts[i])); }
    res[k] = { from, frames: out };
  }
  const pcm = Buffer.from(await p.evaluate(() => P.wav()), 'base64'), h = Buffer.alloc(44);
  h.write('RIFF'); h.writeUInt32LE(36 + pcm.length, 4); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(3, 20); h.writeUInt16LE(1, 22); h.writeUInt32LE(RATE, 24); h.writeUInt32LE(RATE * 4, 28); h.writeUInt16LE(4, 32); h.writeUInt16LE(32, 34); h.write('data', 36); h.writeUInt32LE(pcm.length, 40);
  fs.mkdirSync(outDir, { recursive: true }); const f = path.join(outDir, `${kind}-${trail}`);
  fs.writeFileSync(f + '.wav', Buffer.concat([h, pcm])); fs.writeFileSync(f + '.json', JSON.stringify({ spots, errs, res }));
  console.log(f, JSON.stringify(spots), 'page errors', errs.length, errs); for (const k in res) console.log(' ', k, res[k].frames.map((x) => x.k ?? x.st).filter((s, i, l) => s !== l[i - 1]).join('>'), 'top', Math.max(...res[k].frames.map((x) => x.v)));
  await b.close(); s.close(); process.exit(errs.length ? 1 : 0);
})().catch((e) => { console.log(e); process.exit(2); });
