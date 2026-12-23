"""Compare two capture.cjs folders: python3 -I metrics.py <live folder> <new folder> [spectrogram folder]
Checks that both runs rode the same line, then prints level and tone by situation, and the pass or fail limits."""
import json, glob, os, sys
import numpy as np
A, B = sys.argv[1:3]; pics = sys.argv[3] if len(sys.argv) > 3 else None; bad = []
db = lambda x: 20 * np.log10(max(float(x), 1e-6))
def load(d, n):
    raw = open(f'{d}/{n}.wav', 'rb').read(); return int.from_bytes(raw[24:28], 'little'), np.frombuffer(raw[44:], '<f4'), json.load(open(f'{d}/{n}.json'))['res']
BANDS = [20, 120, 400, 2000, 6000, 20000]
def tone(x, sr):
    n = 2048
    if len(x) < n: return 0, 0, 0, [0] * 5
    w = np.hanning(n); p = sum(np.abs(np.fft.rfft(x[i:i + n] * w)) ** 2 for i in range(0, len(x) - n + 1, n // 2)); f = np.fft.rfftfreq(n, 1 / sr); ok = f > 20
    total = p[ok].sum() + 1e-20
    # Tonal: how far the strongest narrow line stands above the hiss around it. Metal rings, snow does not.
    k = (f > 200) & (f < 8000); smooth = np.convolve(p, np.ones(41) / 41, 'same')
    return np.sqrt(np.mean(x ** 2)), (p * f)[ok].sum() / total, 10 * np.log10((p[k] / (smooth[k] + 1e-20)).max() + 1e-9), [100 * p[(f >= a) & (f < b)].sum() / total for a, b in zip(BANDS, BANDS[1:])]
def pick(fr, want):
    """Longest unbroken run of frames in the wanted state, without its first 8 frames."""
    best = (0, 0); s = None
    for i in range(len(fr) + 1):
        on = i < len(fr) and want(fr[i])
        if on and s is None: s = i
        if not on and s is not None:
            if i - s > best[1] - best[0]: best = (s, i)
            s = None
    return best[0] + 8, best[1]
snow = lambda f: f['st'] == 'ride' and f['g']
for path in sorted(glob.glob(B + '/*.wav')):
    n = os.path.basename(path)[:-4]; (sr, a, ja), (_, b, jb) = load(A, n), load(B, n)
    same = all(ja[k]['frames'] == jb[k]['frames'] for k in ja); frames = sum(len(r['frames']) for r in jb.values())
    print(f"\n== {n}: {frames} frames, gameplay {'the same in both' if same else 'DIFFERENT'}"); bad += [] if same else [n + ' gameplay']
    print(f"{'':24}{'level dB':>16}{'centre Hz':>15}{'tonal dB':>14}   share of energy <120 | 120-400 | 400-2k | 2k-6k | >6k")
    got = {}
    def row(name, ride, i, j):
        r = ja[ride]; o = r['from']; vals = [tone(x[int((o + i / 60) * sr):int((o + j / 60) * sr)], sr) for x in (a, b)]; got[name] = vals
        print(f"{name:24}{db(vals[0][0]):8.1f}{db(vals[1][0]):8.1f}{vals[0][1]:8.0f}{vals[1][1]:7.0f}{vals[0][2]:8.1f}{vals[1][2]:6.1f}   " + ' '.join(f'{x:3.0f}' for x in vals[0][3]) + '  ->  ' + ' '.join(f'{x:3.0f}' for x in vals[1][3]))
    F = lambda k: jb[k]['frames']
    for w in ('groomed', 'powder'):
        for name, k, i, j in ((w + ' carve', w + 'Carve', 18, 50), (w + ' straight', w + 'Line', 12, 45), (w + ' skid', w + 'Line', 52, 85)):
            row(name, k, i, j); print(' ' * 24 + f"snow {100 * np.mean([f['bed'] for f in F(k)[i:j]]):.0f} cm deep, {np.mean([f['v'] for f in F(k)[i:j]]):.0f} m/s")
    for k in ('groomedDrop', 'powderDrop', 'jump'):
        fr = F(k); t = next((i for i in range(20 if k == 'jump' else 1, len(fr)) if fr[i]['g'] and fr[i - 1]['st'] == 'air' and i > 8), None)
        if t: row(k + ' landing', k, t - 1, t + 20)
    for k in ('rail', 'box'):
        i, j = pick(F(k), lambda f: f['k'] == k)
        if j - i > 5: row(k + ' grind', k, i, j)
    i, j = pick(F('pipe'), lambda f: f['st'] == 'pipe'); row('pipe', 'pipe', i, j)
    t = next((i for i, f in enumerate(F('crash')) if f['st'] == 'bail'), None)
    if t is not None: row('crash', 'crash', t, t + 40)
    row('riding, before pause', 'pause', 20, 40); row('paused', 'pause', 55, 100); row('riding again', 'pause', 112, 140)
    row('just after restart', 'restart', 64, 70)
    pk = [np.abs(x).max() for x in (a, b)]; over = [int((np.abs(x) >= 1).sum()) for x in (a, b)]; jump = np.abs(np.diff(b)).max()
    print(f"peak {pk[0]:.3f} -> {pk[1]:.3f}, clipped samples {over[0]} -> {over[1]}, largest step between samples {np.abs(np.diff(a)).max():.2f} -> {jump:.2f}")
    v = lambda k, i: got[k][1][i]
    tests = {'no clipped sample': over[1] == 0, 'peak at most 0.95': pk[1] <= .95, 'groomed carve brighter than powder (1.8x)': v('groomed carve', 1) > 1.8 * v('powder carve', 1),
        'carve louder than straight, groomed': v('groomed carve', 0) > v('groomed straight', 0), 'carve louder than straight, powder': v('powder carve', 0) > v('powder straight', 0),
        'silent while paused': db(v('paused', 0)) < -70, 'back after pause': db(v('riding again', 0)) > db(v('riding, before pause', 0)) - 6}
    if 'rail grind' in got: tests['rail rings above snow (4 dB)'] = v('rail grind', 2) > v('groomed carve', 2) + 4
    if 'rail grind' in got and 'box grind' in got: tests['box lower than rail'] = v('box grind', 1) < .8 * v('rail grind', 1)
    for k, ok in tests.items(): print(('PASS ' if ok else 'FAIL ') + k); bad += [] if ok else [f'{n}: {k}']
    if pics:
        from PIL import Image, ImageDraw
        os.makedirs(pics, exist_ok=True); names = list(jb); W, H = 260, 150; im = Image.new('RGB', (60 + W * len(names), 2 * H + 70), 'white'); d = ImageDraw.Draw(im); edges = np.geomspace(40, 16000, H + 1)
        for r, x in enumerate((a, b)):
            d.text((6, 30 + r * (H + 10) + H // 2), ('live', 'new')[r], 'black')
            for c, k in enumerate(names):
                o = jb[k]['from']; seg = x[int(o * sr):int((o + len(jb[k]['frames']) / 60) * sr)]; f = np.fft.rfftfreq(4096, 1 / sr); lo = np.searchsorted(f, edges)
                cols = []
                for s in np.linspace(0, len(seg) - 4096, W - 4).astype(int):
                    p = np.abs(np.fft.rfft(seg[s:s + 4096] * np.hanning(4096))) / 1024; cols.append([p[l:max(l + 1, h)].max() for l, h in zip(lo, lo[1:])])
                m = np.clip((20 * np.log10(np.array(cols).T[::-1] + 1e-6) + 80) / 70, 0, 1)
                im.paste(Image.fromarray(np.uint8(np.stack([255 * m ** 1.2, 255 * m ** 2, 90 + 60 * m - 60 * m ** 3], -1))), (60 + c * W, 30 + r * (H + 10)))
                if not r: d.text((64 + c * W, 10), k, 'black')
        d.text((60, 2 * H + 50), f'{n}. Height is pitch, 40 Hz to 16 kHz (log). Brightness is level, -80 to -10 dB. Same rides, same inputs.', 'black'); im.save(f'{pics}/{n}.png')
print('\nfailed:', bad or 'none'); sys.exit(bool(bad))
