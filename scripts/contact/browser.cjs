// Browser parity: two production builds, same real keys or touch, same stepped clock.
// node browser.cjs <liveDist> <newDist> <phone|desktop> <run|alpine> <outFile> [nudge]
// Every frame it digests, per build: game state, every camera and scene matrix, changed geometry
// (powder, tracks, rider mesh), material values, every Web Audio call, and the text on the page.
// With SILENT=1 the new build gets no Web Audio at all: equal digests then prove its sound changes nothing else.
// Every 30th frame it also draws and digests the finished pixels.
const { chromium } = require('playwright'), http = require('http'), fs = require('fs'), path = require('path');
const [, , A, B, kind, trail, outFile, nudge] = process.argv, phone = kind === 'phone';
const T = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.json': 'application/json', '.svg': 'image/svg+xml' };
const serve = (dir) => new Promise((ok) => { const s = http.createServer((q, r) => { let u = decodeURIComponent(q.url.split('?')[0]).replace(/^\/Gaming/, ''); if (u === '/' || !u) u = '/index.html'; const f = path.join(dir, u); if (!f.startsWith(path.resolve(dir)) || !fs.existsSync(f)) { r.statusCode = 404; return r.end(); } r.setHeader('content-type', T[path.extname(f)] || 'application/octet-stream'); fs.createReadStream(f).pipe(r); }).listen(0, () => ok(s)); });

function shim({ trail, silent }) {
  if (silent) { delete window.AudioContext; delete window.webkitAudioContext; }
  localStorage.setItem('sendit.trail', trail); localStorage.setItem('sendit.settings.v1', JSON.stringify({ quality: 'medium', camStyle: 'dynamic', sound: true }));
  let now = 1000, q = [], id = 0, seed = 1, draw = true, rolls = 0;
  performance.now = () => now;
  window.requestAnimationFrame = (f) => { q.push([++id, f]); return id; };
  window.cancelAnimationFrame = (i) => { q = q.filter((x) => x[0] !== i); };
  Math.random = () => { rolls++; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  for (const n of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced']) { const o = WebGL2RenderingContext.prototype[n]; WebGL2RenderingContext.prototype[n] = function (...a) { if (draw) return o.apply(this, a); }; }
  const f8 = new Float64Array(1), u4 = new Uint32Array(f8.buffer);
  class H { constructor() { this.a = 2166136261; this.b = 5381; } w(x) { this.a = Math.imul(this.a ^ x, 16777619); this.b = (Math.imul(this.b, 33) ^ x ^ (this.a >>> 13)) | 0; } n(x) { f8[0] = x; this.w(u4[0]); this.w(u4[1]); } s(t) { for (let i = 0; i < t.length; i++) this.w(t.charCodeAt(i)); } arr(a) { const u = new Uint8Array(a.buffer, a.byteOffset, a.byteLength), m = u.length >> 2, v = u.byteOffset % 4 ? new Uint32Array(u.slice(0, m * 4).buffer) : new Uint32Array(u.buffer, u.byteOffset, m); for (let i = 0; i < m; i++) this.w(v[i]); } get v() { return (this.a >>> 0).toString(16) + (this.b >>> 0).toString(16); } }
  let sr = 5; window.__sr = () => { sr = (Math.imul(sr, 1103515245) + 12345) & 0x7fffffff; return sr / 2147483648; }; // for sound changes, see scripts/audio/README.md
  let audio = new H(), calls = 0;
  const log = (o, n) => { const f = o[n]; if (!f) return; o[n] = function (...a) { calls++; audio.s(n); for (const x of a) if (typeof x === 'number') audio.n(x); return f.apply(this, a); }; };
  Object.defineProperty(BaseAudioContext.prototype, 'currentTime', { get: () => now / 1000 });
  for (const n of ['setValueAtTime', 'setTargetAtTime', 'linearRampToValueAtTime', 'exponentialRampToValueAtTime', 'cancelScheduledValues']) log(AudioParam.prototype, n);
  const val = Object.getOwnPropertyDescriptor(AudioParam.prototype, 'value');
  Object.defineProperty(AudioParam.prototype, 'value', { get: val.get, set(x) { calls++; audio.n(x); val.set.call(this, x); } });
  for (const n of ['start', 'stop']) { log(AudioScheduledSourceNode.prototype, n); log(AudioBufferSourceNode.prototype, n); }
  const seen = new WeakMap(), ev = [];
  let anchors = null;
  window.P = {
    waiting: () => q.length,
    step(n, last = false) { for (let i = 0; i < n; i++) { draw = last && i === n - 1; now += 1000 / 60; const c = q; q = []; for (const [, f] of c) f(now); } },
    place(c) {
      const S = sendIt, R = S.rider; S.restart(); P.step(2);
      const at = S.slope.slopeToWorld(c.x, 0, c.z); at.y = S.chase.groundAt(at.clone().setY(at.y + 5)) + 0.93 + (c.h || 0);
      const y = c.yaw || 0, d = S.slope.slopeToWorld(Math.sin(y), 0, Math.cos(y)).sub(S.slope.slopeToWorld(0, 0, 0)).normalize().multiplyScalar(c.v);
      seed = 7; R.spawn(at, y); R.rigidBody.setLinvel({ x: d.x, y: d.y, z: d.z }, true); R.velocity.copy(d); R.prevPos.copy(at); R.currPos.copy(at); S.chase.reset(); audio = new H(); calls = 0; ev.length = 0;
      if (!anchors) { anchors = true; const wrap = (k) => { const f = S.rider[k]; S.rider[k] = (...a) => { ev.push(k + ':' + JSON.stringify(a)); return f?.(...a); }; }; ['onLand', 'onTrick', 'onBail', 'onGrind', 'onPop', 'onSideHit', 'onBailHit'].forEach(wrap); }
    },
    frame(pixels) {
      P.step(1, pixels);
      const S = sendIt, r = S.rider, p = r.physicsPosition, g = new H(), cam = new H(), sc = new H(), fx = new H(), hud = new H();
      for (const x of [p.x, p.y, p.z, r.velocity.x, r.velocity.y, r.velocity.z, r.yaw, r.pitch, r.spinVel, r.flipVel, r.spinAccum, r.flipAccum, r.legX, +r.grounded, S.scoring?.total ?? 0]) g.n(x);
      g.s(r.state + r.recovery + (r.save || '') + ev.join('|'));
      S.camera.updateMatrixWorld(); for (const x of S.camera.matrixWorld.elements) cam.n(x); for (const x of S.camera.projectionMatrix.elements) cam.n(x);
      let changed = 0;
      S.scene.traverse((o) => {
        sc.w(+o.visible); for (const x of o.matrixWorld.elements) sc.n(x);
        if (o.skeleton) for (const b of o.skeleton.bones) for (const x of b.matrixWorld.elements) sc.n(x);
        const geo = o.geometry; const at = geo ? [...Object.values(geo.attributes), geo.index, o.instanceMatrix, o.instanceColor] : [];
        for (const a of at) { if (!a) continue; const d = a.data ?? a; if (seen.get(d) === d.version) continue; seen.set(d, d.version); changed++; fx.arr(d.array); }
        if (geo) { fx.n(geo.drawRange.start); fx.n(geo.drawRange.count === Infinity ? -1 : geo.drawRange.count); fx.n(o.count ?? 0); }
        for (const m of [].concat(o.material ?? [])) { fx.n(m.opacity); if (m.color) { fx.n(m.color.r); fx.n(m.color.g); fx.n(m.color.b); } for (const k in m.uniforms ?? {}) { const v = m.uniforms[k].value; if (typeof v === 'number') fx.n(v); else if (v?.toArray && !v.isTexture) { const l = v.toArray(); for (const x of l) if (typeof x === 'number') fx.n(x); } } }
      });
      hud.s(document.body.textContent);
      let px = ''; if (pixels) { const h = new H(); h.s(S.renderer.domElement.toDataURL('image/png')); px = h.v; }
      return { d: [g.v, cam.v, sc.v, fx.v, audio.v, hud.v, rolls], px, st: r.state, changed, calls, ev: ev.length };
    },
    events: () => ev.slice(),
    picture: () => sendIt.renderer.domElement.toDataURL('image/jpeg', 0.9),
  };
}
const J = 'jump', G = 'grab';
// [frame, control, on] : stick as x,y (right, up); buttons as booleans.
const place = trail === 'alpine'
  ? { rail: { x: -19, z: 65, v: 12 }, box: { x: 12, z: 295, v: 12 }, ramp: { x: 12, z: 176, v: 18 }, pipe: { x: 23, z: 354, v: 15, yaw: 1.35 }, open: { x: -14, z: 226, v: 13 } }
  : { rail: { x: -22, z: 94, v: 12 }, box: { x: 22, z: 94, v: 12 }, ramp: { x: 0, z: 137, v: 16 }, pipe: { x: 28, z: 452, v: 13, yaw: 1.35 }, open: { x: 0, z: 55, v: 13 } };
const rides = {
  turns: { at: place.open, n: 150, do: [[5, 'stick', [1, 0]], [45, 'stick', [-1, 0]], [85, 'stick', [0, 0]], [95, 'stick', [0, -1]], [125, 'stick', [0, 0]]] },
  closeSpin: { at: place.open, n: 170, do: [[5, J, true], [44, J, false], [48, 'stick', [1, 0]], [64, 'stick', [0, 0]]] },
  closeFlip: { at: { ...place.open, h: 1.6 }, n: 170, do: [[4, 'stick', [0, 1]], [16, 'stick', [0, 0]]] },
  grab: { at: place.ramp, n: 230, do: [[14, J, true], [trail === 'alpine' ? 48 : 60, J, false], [70, G, true], [95, G, false]] },
  rail: { at: place.rail, n: 200, do: [[2, J, true], [16, J, false]] },
  box: { at: place.box, n: 200, do: [[2, J, true], [16, J, false]] },
  pipe: { at: place.pipe, n: 260, do: [] },
  crash: { at: { ...place.open, h: 1.2 }, n: 220, do: [[2, 'stick', [0, -1]], [60, 'stick', [0, 0]]] },
};
async function play(dir, name) {
  const s = await serve(dir), b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'] }), errs = [];
  const ctx = await b.newContext(phone ? { viewport: { width: 844, height: 390 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true } : { viewport: { width: 1280, height: 720 } });
  await ctx.addInitScript(shim, { trail, silent: name === 'new' && !!process.env.SILENT });
  const p = await ctx.newPage(); p.setDefaultTimeout(120000);
  p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => m.type() === 'error' && errs.push(m.text())); p.on('response', (r) => r.status() >= 400 && errs.push(r.status() + ' ' + r.url()));
  await p.goto(`http://localhost:${s.address().port}/Gaming/`);
  for (let i = 0; i < 600 && !(await p.evaluate(() => !!window.sendIt?.rider?.skin)); i++) await p.waitForTimeout(100);
  // Start the clock only once every file is in and the game's own loop is waiting, or a slow start shifts every later frame.
  await p.waitForLoadState('networkidle'); for (let i = 0; i < 600 && !(await p.evaluate(() => P.waiting())); i++) await p.waitForTimeout(100);
  await p.waitForTimeout(1500); await p.evaluate(() => P.step(20));
  // The real way in: the menu's own Drop in button.
  if (phone) await p.locator('#dropIn').tap(); else await p.locator('#dropIn').click();
  await p.waitForTimeout(800); await p.evaluate(() => P.step(60));
  const io = phone && await ctx.newCDPSession(p), pts = new Map();
  const touch = async (id, at) => { const had = pts.get(id); if (!at && !had) return; if (at) pts.set(id, at); else pts.delete(id); const list = at ? [...pts] : pts.size ? [[id, had]] : []; await io.send('Input.dispatchTouchEvent', { type: at ? (had ? 'touchMove' : 'touchStart') : 'touchEnd', touchPoints: list.map(([id, [x, y]]) => ({ id, x, y })) }); await p.waitForTimeout(80); }; // Chrome holds moves back to its own frame: without this, live can differ from live
  const act = async (c, v) => {
    if (c === 'stick') { const [x, y] = v; if (phone) { if (!x && !y) return touch(1); if (!pts.has(1)) await touch(1, [150, 250]); return touch(1, [150 + x * 65, 250 - y * 65]); } for (const [k, on] of [['KeyA', x < 0], ['KeyD', x > 0], ['KeyW', y > 0], ['KeyS', y < 0]]) on ? await p.keyboard.down(k) : await p.keyboard.up(k); return; }
    if (phone) { const q = await p.locator(c === J ? '#jumpBtn' : '#grabBtn').boundingBox(); return touch(c === J ? 2 : 3, v && [q.x + q.width / 2, q.y + q.height / 2]); }
    const k = c === J ? 'Space' : 'KeyK'; v ? await p.keyboard.down(k) : await p.keyboard.up(k);
  };
  const res = {};
  for (const k in rides) {
    const R = rides[k], out = []; await p.evaluate((c) => P.place(c), R.at);
    const cuts = [...new Set([0, ...R.do.map((d) => d[0]), R.n])].sort((a, b) => a - b);
    for (let i = 0; i < cuts.length - 1; i++) {
      for (const d of R.do) if (d[0] === cuts[i]) await act(d[1], d[2]);
      if (name === 'nudge' && i === 0) await p.evaluate(() => { const b = sendIt.rider.rigidBody, v = b.linvel(); b.setLinvel({ x: v.x + 1e-6, y: v.y, z: v.z }, true); });
      out.push(...await p.evaluate(([a, z]) => { const o = []; for (let f = a; f < z; f++) o.push(P.frame(f % 30 === 29)); return o; }, [cuts[i], cuts[i + 1]]));
    }
    res[k] = { out, events: await p.evaluate(() => P.events()), record: await p.evaluate(() => { const t = sendIt.rider.touchdown; return t ? { count: t.count, age: t.age } : null; }) };
    if (process.env.PICS && (k === 'closeSpin' || k === 'box')) { const f = Math.max(1, out.findIndex((x, i) => i > 20 && x.st === (k === 'box' ? 'grind' : 'ride') && out[i - 1].st === 'air') + 4); await p.evaluate((c) => P.place(c), R.at); for (let i = 0, a = 0; i < f; i++) { for (; a < R.do.length && R.do[a][0] === i; a++) await act(R.do[a][1], R.do[a][2]); await p.evaluate((l) => P.step(1, l), i === f - 1); if (i === f - 1) { /* same task as the draw */ } } const u = await p.evaluate(() => { P.step(1, true); return P.picture(); }); fs.writeFileSync(`${process.env.PICS}/${kind}-${trail}-${k}-${name}.jpg`, Buffer.from(u.split(',')[1], 'base64')); for (const d of R.do) await act(d[1], d[1] === 'stick' ? [0, 0] : false); }
  }
  await b.close(); s.close(); return { res, errs };
}
if (process.env.PICS) fs.mkdirSync(process.env.PICS, { recursive: true });
(async () => {
  const [a, b] = await Promise.all([play(A, 'live'), play(B, nudge ? 'nudge' : 'new')]);
  const names = ['game', 'camera', 'scene', 'powder and materials', 'audio', 'page text', 'random calls'], tot = { frames: 0, pictures: 0, diff: Object.fromEntries([...names, 'pixels', 'events'].map((n) => [n, 0])) }, rows = [];
  for (const k in rides) {
    const x = a.res[k].out, y = b.res[k].out; tot.frames += x.length;
    x.forEach((f, i) => { names.forEach((n, j) => { if (f.d[j] !== y[i].d[j]) tot.diff[n]++; }); if (f.px) { tot.pictures++; if (f.px !== y[i].px) tot.diff.pixels++; } });
    if (JSON.stringify(a.res[k].events) !== JSON.stringify(b.res[k].events)) tot.diff.events++;
    const last = x.at(-1); rows.push({ ride: k, firstDiff: names.map((n, j) => [n, x.findIndex((f, i) => f.d[j] !== y[i].d[j])]).filter((q) => q[1] >= 0), states: x.map((f) => f.st).filter((s, i, l) => s !== l[i - 1]).join('>'), events: a.res[k].events.length, audioCalls: last.calls, geometryUpdates: x.reduce((n, f) => n + f.changed, 0), last: last.d, record: b.res[k].record });
  }
  const ok = Object.values(tot.diff).every((n) => !n) && !a.errs.length && !b.errs.length;
  fs.writeFileSync(outFile, JSON.stringify({ kind, trail, ...tot, errors: [a.errs, b.errs], rows }, null, 1));
  console.log(`${kind} ${trail}${nudge ? ' (self-test: one speed changed by 0.000001 m/s)' : ''}: ${tot.frames} frames, ${tot.pictures} drawn; differences ${JSON.stringify(tot.diff)}; page errors ${a.errs.length + b.errs.length}`);
  for (const r of rows) console.log(`  ${r.ride}: ${r.states}; ${r.events} events, ${r.audioCalls} audio calls, ${r.geometryUpdates} geometry updates${r.firstDiff.length ? '; first differences ' + JSON.stringify(r.firstDiff) : ''}`);
  if (a.errs.length + b.errs.length) console.log(a.errs, b.errs);
  process.exit(nudge ? (ok ? 1 : 0) : ok ? 0 : 1);
})().catch((e) => { console.log(e); process.exit(2); });
