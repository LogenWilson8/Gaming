// The Sound class alone, rendered offline in Chromium: loudest pile-up, voice limit, idle cost.
// node stress.cjs <game folder with node_modules> [live]   ("live" only prints, for the version before)
const { chromium } = require('playwright'), { execFileSync } = require('child_process'), fs = require('fs'), path = require('path'), os = require('os');
const game = path.resolve(process.argv[2]), live = process.argv[3] === 'live', tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sound-'));
const entry = path.join(game, 'scripts/audio/sound-page.ts');
if (!fs.existsSync(entry)) { fs.mkdirSync(path.dirname(entry), { recursive: true }); fs.copyFileSync(path.join(__dirname, 'sound-page.ts'), entry); }
execFileSync(path.join(game, 'node_modules/.bin/rolldown'), [entry, '-d', tmp, '-f', 'iife'], { cwd: game, stdio: 'ignore' });
(async () => {
  const b = await chromium.launch(), p = await b.newPage(); await p.goto('about:blank'); await p.addScriptTag({ path: path.join(tmp, 'sound-page.js') });
  const r = await p.evaluate(async (live) => {
    const RATE = 44100, count = { calls: 0, sources: 0 };
    window.__sr = Math.random;
    if (!live) Math.random = () => { throw new Error('Sound used the shared random numbers'); };
    Object.defineProperty(OfflineAudioContext.prototype, 'state', { get: () => 'running' });
    for (const n of ['setTargetAtTime', 'setValueAtTime', 'exponentialRampToValueAtTime']) { const f = AudioParam.prototype[n]; AudioParam.prototype[n] = function (...a) { count.calls++; return f.apply(this, a); }; }
    for (const c of [AudioBufferSourceNode, OscillatorNode]) { const f = c.prototype.start; c.prototype.start = function (...a) { count.sources++; return f.apply(this, a); }; }
    const ride = (o) => ({ speed: 25, edge: 1, slip: 6, braking: 1, onSnow: true, loose: 0, inAir: false, grinding: false, metal: null, paused: false, ...o });
    const run = async (secs, volume, script) => {
      let off; window.AudioContext = function () { return (off = new OfflineAudioContext(1, RATE * secs, RATE)); };
      const S = new Sound(); S.volume = volume; S.start(); const at = {};
      for (let i = 0; i < secs * 60 - 2; i++) at[i] = off.suspend((i + 1) / 60).then(() => { script(S, i); OfflineAudioContext.prototype.resume.call(off); });
      const t = performance.now(), d = (await off.startRendering()).getChannelData(0); const ms = performance.now() - t;
      let peak = 0, over = 0, sum = 0; for (const x of d) { const a = Math.abs(x); peak = Math.max(peak, a); if (a >= 1) over++; sum += x * x; }
      return { peak: +peak.toFixed(3), over, rms: +Math.sqrt(sum / d.length).toFixed(4), ms: Math.round(ms), voices: S.voices?.size };
    };
    const out = {};
    const all = (S) => { S.bail(); S.land(15, 0); S.railOn('rail'); S.crack(); S.pop(1); S.cheer(3); };
    for (const loose of [0, 1]) for (const metal of [null, 'rail']) out[`everything at once, full volume, ${metal ?? (loose ? 'powder' : 'groomed')}`] = await run(6, 1, (S, i) => { S.update(ride({ loose, metal, grinding: !!metal, onSnow: !metal })); if (i === 30 || i === 120) all(S); });
    out['hardest landing, full volume'] = await run(3, 1, (S, i) => { S.update(ride({ edge: 0, slip: 0, braking: 0 })); if (i === 60) S.land(15, 0); });
    count.sources = 0; let most = 0;
    out['240 landings a second for 2 s'] = await run(3, 1, (S, i) => { S.update(ride()); if (i < 120) for (let n = 0; n < 4; n++) S.land(8, 0); most = Math.max(most, S.voices?.size ?? 0); });
    out['240 landings a second for 2 s'].most = most; out['240 landings a second for 2 s'].started = count.sources;
    const o = ride({ slip: 1, braking: 0 }); let mid = 0, end = 0;
    out['steady ride, 20 s'] = await run(20, 0.8, (S, i) => { if (i === 60) mid = count.calls; S.update(o); end = count.calls; });
    out['steady ride, 20 s'].callsAFrame = +((end - mid) / 1138).toFixed(2);
    let paused = 0;
    out['paused all along'] = await run(4, 0.8, (S, i) => { S.update(ride({ paused: true })); S.land(9, 0); S.cheer(3); paused = S.voices?.size; });
    const muted = async (set) => run(4, 0.8, (S, i) => { set(S); S.update(ride()); S.land(9, 0); S.cheer(3); });
    out['muted'] = await muted((S) => { S.enabled = false; }); out['volume 0'] = await muted((S) => { S.volume = 0; });
    return out;
  }, live);
  for (const k in r) console.log(k.padEnd(54), JSON.stringify(r[k]));
  const v = Object.entries(r), all = v.filter(([k]) => k.startsWith('everything') || k.startsWith('hardest')), t = [
    ['no clipped sample in the loudest pile-up', all.every(([, x]) => !x.over)], ['never more than 20 one-shots, and none left over', r['240 landings a second for 2 s'].most <= 20 && v.every(([, x]) => !x.voices)],
    ['a steady ride sets nothing', r['steady ride, 20 s'].callsAFrame === 0], ['no shared random number drawn', true], ['silent while paused', r['paused all along'].peak < 1e-3 && !r['paused all along'].voices]];
  if (!live) for (const [k, ok] of t) console.log(ok ? 'PASS' : 'FAIL', k);
  await b.close(); process.exit(!live && t.some((x) => !x[1]) ? 1 : 0);
})().catch((e) => { console.log(e); process.exit(2); });
