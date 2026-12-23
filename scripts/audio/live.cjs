// The shipped build in real time, with the browser's real audio clock and gesture rule. Pictures are skipped, so it runs at full speed.
// node live.cjs <dist> <phone|desktop> <run|alpine>
const { chromium } = require('playwright'), http = require('http'), fs = require('fs'), path = require('path');
const [, , dist, kind, trail] = process.argv, root = path.resolve(dist), phone = kind === 'phone';
const T = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.svg': 'image/svg+xml' };
const server = http.createServer((q, r) => { let u = decodeURIComponent(q.url.split('?')[0]).replace(/^\/Gaming/, ''); if (u === '/' || !u) u = '/index.html'; const f = path.join(root, u); if (!f.startsWith(root) || !fs.existsSync(f)) { r.statusCode = 404; return r.end(); } r.setHeader('content-type', T[path.extname(f)] || 'application/octet-stream'); fs.createReadStream(f).pipe(r); });
function shim(trail) {
  if (!localStorage.getItem('sendit.trail')) { localStorage.setItem('sendit.trail', trail); localStorage.setItem('sendit.settings.v1', JSON.stringify({ quality: 'low', camStyle: 'steady', sound: true })); }
  for (const n of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced']) WebGL2RenderingContext.prototype[n] = () => {};
  const M = (window.M = { ctx: null, made: 0, nodes: 0, plugged: new Set(), on: new Set(), most: 0, tap: null, hidden: false });
  Object.defineProperty(document, 'hidden', { get: () => M.hidden });
  const connect = AudioNode.prototype.connect;
  AudioNode.prototype.connect = function (to, ...a) { if (to === this.context.destination) { M.ctx = this.context; M.tap = this.context.createAnalyser(); M.tap.fftSize = 8192; connect.call(this, M.tap); } if (this.loop) M.plugged.add(this); return connect.call(this, to, ...a); };
  const cut = AudioNode.prototype.disconnect; AudioNode.prototype.disconnect = function (...a) { M.plugged.delete(this); return cut.apply(this, a); };
  for (const n of ['createGain', 'createBiquadFilter', 'createOscillator', 'createBufferSource']) { const f = BaseAudioContext.prototype[n]; BaseAudioContext.prototype[n] = function () { M.nodes++; return f.call(this); }; }
  M.tone = (hz) => { const d = new Float32Array(8192), sr = M.ctx.sampleRate; M.tap.getFloatTimeDomainData(d); let a = 0, b = 0; d.forEach((x, i) => { const w = 1 - Math.cos((2 * Math.PI * i) / 8191); a += w * x * Math.cos((2 * Math.PI * hz * i) / sr); b += w * x * Math.sin((2 * Math.PI * hz * i) / sr); }); return +(20 * Math.log10(Math.hypot(a, b) / 4096 + 1e-6)).toFixed(1); };
  for (const C of [AudioBufferSourceNode, OscillatorNode]) { const f = C.prototype.start; C.prototype.start = function (...a) { M.made++; M.on.add(this); M.most = Math.max(M.most, M.on.size); this.addEventListener('ended', () => M.on.delete(this)); return f.apply(this, a); }; }
  M.db = () => { const d = new Float32Array(8192); M.tap.getFloatTimeDomainData(d); return +(20 * Math.log10(Math.sqrt(d.reduce((s, x) => s + x * x, 0) / 8192) + 1e-6)).toFixed(1); };
  // Fast and level, for as long as the check needs.
  M.go = () => { const S = sendIt, R = S.rider; S.restart(); const at = S.slope.slopeToWorld(-2, 0, 20); at.y = S.chase.groundAt(at.clone().setY(at.y + 5)) + 0.95; const d = S.slope.slopeToWorld(0, 0, 1).sub(S.slope.slopeToWorld(0, 0, 0)).normalize().multiplyScalar(16); R.spawn(at, 0); R.rigidBody.setLinvel({ x: d.x, y: d.y, z: d.z }, true); R.velocity.copy(d); };
}
(async () => {
  await new Promise((ok) => server.listen(0, ok));
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=user-gesture-required'] }), errs = [], out = [];
  const c = await b.newContext(phone ? { viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true } : { viewport: { width: 1280, height: 720 } });
  await c.addInitScript(shim, trail); const p = await c.newPage(); p.setDefaultTimeout(30000); p.on('pageerror', (e) => errs.push(e.message));
  const outside = []; p.on('request', (r) => { if (!/^(http:\/\/localhost|data:|blob:)/.test(r.url())) outside.push(r.url()); });
  const check = (name, ok, seen) => { out.push(ok); console.log(ok ? 'PASS' : 'FAIL', name, seen === undefined ? '' : JSON.stringify(seen)); };
  const wait = (ms) => p.waitForTimeout(ms), db = () => p.evaluate(() => M.db()), press = (sel) => (phone ? p.locator(sel).tap() : p.locator(sel).click());
  const menu = () => (phone ? press('#menuBtn') : p.keyboard.press('Escape'));
  await p.goto(`http://localhost:${server.address().port}/Gaming/`); await p.waitForFunction(() => window.sendIt?.rider?.skin && document.getElementById('loading').classList.contains('hidden'));
  check('no sound before the first tap or key', await p.evaluate(() => !M.ctx && !M.made));
  if (phone) await press('#dropIn'); else await p.keyboard.press('Space'); await wait(500); check('the first tap or key starts it', await p.evaluate(() => M.ctx?.state === 'running'), await p.evaluate(() => M.ctx?.state));
  const loops = await p.evaluate(() => M.on.size);
  await p.evaluate(() => M.go()); await wait(900); const ride = await db(); check('riding is heard', ride > -45, ride);
  await menu(); await wait(450); const quiet = await db(); await wait(300); const plug = () => p.evaluate(() => M.plugged.size); check('the pause menu silences the ride and unplugs the loops', quiet < -80 && !(await plug()), [quiet, await plug()]);
  await menu(); await wait(400); const back = await db(); check('closing it brings the ride back', back > -45 && (await plug()) > 0, [back, await plug()]);
  // Mute from the settings box, as the player does.
  const tick = (id) => p.evaluate((id) => { const e = document.getElementById(id); e.checked = !e.checked; e.dispatchEvent(new Event('change')); }, id);
  await p.evaluate(() => M.go()); await wait(500); await tick('setSound'); await wait(600); const mute = await db(), before = await p.evaluate(() => M.made); await p.evaluate(() => { for (let i = 0; i < 5; i++) sendIt.rider.onLand(9, 1); }); const after = await p.evaluate(() => M.made); check('mute silences all of it, unplugs the loops, and hits start nothing', mute < -80 && before === after && !(await plug()), mute);
  await tick('setSound'); await wait(400); const un = await db(); check('unmute brings it back', un > -45, un);
  const vol = (v) => p.evaluate((v) => { const e = document.getElementById('setVolume') ?? document.getElementById('setVol'); e.value = v; e.dispatchEvent(new Event('input')); }, v);
  await p.evaluate(() => M.go()); await vol('0'); await wait(600); const zero = await db(), zeroPlug = await plug(); await vol('0.8'); await wait(400); const up = await db(); check('volume 0 is silent and unplugged, 0.8 is not', zero < -80 && !zeroPlug && up > -45, [zero, up]);
  // Another tab: the browser stops drawing, so the game cannot update the sound itself.
  await p.evaluate(() => { M.go(); }); await wait(500);
  const hid = await p.evaluate(async () => { const raf = window.requestAnimationFrame, held = []; window.requestAnimationFrame = (f) => (held.push(f), 0); M.hidden = true; document.dispatchEvent(new Event('visibilitychange')); await new Promise((r) => setTimeout(r, 500)); const q = [M.db(), M.plugged.size]; M.hidden = false; window.requestAnimationFrame = raf; document.dispatchEvent(new Event('visibilitychange')); for (const f of held) raf(f); return q; });
  await wait(500); const shown = await db(); check('a hidden tab goes quiet, unplugs the loops, and comes back', hid[0] < -80 && !hid[1] && shown > -45, [hid, shown]);
  // Restart with sounds in the air, many times: nothing may be left running.
  const left = await p.evaluate(async () => { for (let i = 0; i < 40; i++) { sendIt.rider.onLand(9, 1); sendIt.rider.onBail(9); sendIt.restart(); await new Promise((r) => setTimeout(r, 25)); } await new Promise((r) => setTimeout(r, 400)); return M.on.size; });
  check('40 crashes and restarts leave only the loops', left === loops, { loops, left, made: await p.evaluate(() => M.made), most: await p.evaluate(() => M.most) });
  const burst = await p.evaluate(async () => {
    M.most = M.on.size; const n0 = M.nodes, hit = () => { sendIt.rider.onBail(9); sendIt.rider.onLand(9, 1); sendIt.restart(); };
    for (let i = 0; i < 100; i++) hit(); // in one go: nothing can end in between
    const oneGo = M.nodes - n0; for (let i = 0; i < 400; i++) { hit(); if (i % 4 === 3) await new Promise((r) => setTimeout(r, 1)); }
    const most = M.most, all = M.nodes - n0; await new Promise((r) => setTimeout(r, 500)); return { oneGo, all, most, left: M.on.size };
  });
  check('500 rapid crash resets: at most 24 real sources with the loops, nothing built once full, none left', burst.most <= 24 && burst.oneGo <= 120 && burst.left === loops, burst);
  // A call or the system takes the sound away, then the next touch gives it back.
  await p.evaluate(() => { M.go(); return M.ctx.suspend(); }); const s0 = await p.evaluate(() => [M.made, M.nodes]); await p.evaluate(() => { for (let i = 0; i < 50; i++) sendIt.rider.onLand(9, 1); }); await wait(300); const s1 = await p.evaluate(() => [M.made, M.nodes]);
  if (phone) await p.touchscreen.tap(600, 120); else await p.keyboard.press('Shift'); await wait(500); const woke = await p.evaluate(() => [M.ctx.state, M.made]), wokeDb = await db();
  check('suspended: hits pile nothing up. The next tap or key resumes the ride', s0.join() === s1.join() && woke[0] === 'running' && woke[1] - s1[0] <= 6 && wokeDb > -45, { made: woke[1] - s1[0], wokeDb });
  // Music: a local 1 kHz tone made here, chosen and played as a player would.
  const wav = Buffer.alloc(44 + 88200 * 10); wav.write('RIFF'); wav.writeUInt32LE(36 + 882000, 4); wav.write('WAVEfmt ', 8); wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22); wav.writeUInt32LE(44100, 24); wav.writeUInt32LE(88200, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36); wav.writeUInt32LE(882000, 40);
  for (let i = 0; i < 441000; i++) wav.writeInt16LE(Math.round(9000 * Math.sin((2 * Math.PI * 1000 * i) / 44100)), 44 + i * 2);
  const tone = () => p.evaluate(() => M.tone(1000));
  await menu(); await wait(200); await p.locator('#songs').setInputFiles({ name: 'tone.wav', mimeType: 'audio/wav', buffer: wav }); await p.evaluate(() => document.querySelector('#playSong').click()); await wait(900);
  const m1 = await tone(), mp = await plug(); await tick('setSound'); await wait(600); const m2 = await tone(); await tick('setSound'); await vol('0.4'); await wait(600); const m3 = await tone(); await vol('0.8'); await wait(400);
  const m4 = await tone(); await menu(); await p.evaluate(() => M.go()); await wait(300); const m5 = await tone(); await p.evaluate(() => sendIt.restart()); await wait(300); const m6 = await tone();
  check('music plays on in the pause menu with the ride unplugged', m1 > -45 && mp === 0, m1); check('music follows mute and volume (half is 6 dB less, before the compressor)', m2 < -80 && m3 < m1 - 3 && m3 > m1 - 8 && Math.abs(m4 - m1) < 1, [m2, m3, m4]); check('music plays on through riding and a restart', m5 > -50 && m6 > -50, [m5, m6]);
  await p.evaluate(() => document.querySelector('#playSong').click()); await wait(200);
  // Main menu and back in.
  await p.evaluate(() => { M.go(); sendIt.rider.onBail(9); }); await wait(100); await menu(); await wait(150); await press('#toMain'); await wait(3200); const mm = [await db(), await plug(), await p.evaluate(() => M.on.size)];
  check('the main menu is silent, unplugged, with no one-shot left', mm[0] < -80 && mm[1] === 0 && mm[2] === loops, mm);
  await press('#dropIn'); await wait(300); await p.evaluate(() => M.go()); await wait(500); const again = await db(); check('dropping in again is heard', again > -45, again);
  // Real input all the way: stick or keys, jump, land.
  await p.evaluate(() => M.go()); const n = await p.evaluate(() => M.made);
  if (phone) { const q = await p.locator('#jumpBtn').boundingBox(), io = await c.newCDPSession(p), at = [{ id: 2, x: q.x + q.width / 2, y: q.y + q.height / 2 }]; await io.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at }); await wait(450); await io.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); } else { await p.keyboard.down('Space'); await wait(450); await p.keyboard.up('Space'); }
  await wait(1800); const made = await p.evaluate(() => M.made) - n; check('a real jump plays its pop and landing', made >= 4, made);
  check('no page errors, nothing fetched from outside', !errs.length && !outside.length, [...errs, ...outside]);
  await b.close(); server.close(); console.log(`${kind} ${trail}: ${out.filter(Boolean).length} of ${out.length} passed`); process.exit(out.every(Boolean) ? 0 : 1);
})().catch((e) => { console.log(e); process.exit(2); });
