#!/usr/bin/env python3
"""Download the CC0 Poly Haven textures + HDRI SEND IT uses, compress them for
phones, and write public/assets/polyhaven/manifest.json.

Usage: python3 scripts/fetch_polyhaven.py [--sky ID] [--snow ID] [--rock ID]
Needs network access to api.polyhaven.com and dl.polyhaven.org, plus Pillow and numpy.
All Poly Haven assets are CC0 (public domain), so no attribution is required,
but we credit them in CREDITS.md anyway.
"""
import argparse, io, json, math, os, sys, urllib.request
import numpy as np
from PIL import Image

OUT = os.path.join(os.path.dirname(__file__), '..', 'public', 'assets', 'polyhaven')
UA = {'User-Agent': 'send-it-asset-fetch/1.0'}


def get(url):
    req = urllib.request.Request(url, headers=UA)
    with urllib.request.urlopen(req, timeout=120) as r:
        return r.read()


def api(path):
    return json.loads(get('https://api.polyhaven.com/' + path))


def save_jpg(img, name, size, quality=82):
    img = img.convert('RGB')
    if img.size[0] != size[0]:
        img = img.resize(size, Image.LANCZOS)
    path = os.path.join(OUT, name)
    img.save(path, 'JPEG', quality=quality, optimize=True, progressive=True)
    print(f'  {name}: {os.path.getsize(path) // 1024} KB')
    return name


def pick(files, key, res):
    m = files[key]
    for r in (res, '2k', '1k', '4k'):
        if r in m:
            return m[r]['jpg']['url'] if 'jpg' in m[r] else m[r]['png']['url']
    raise KeyError(key)


def texture(tex_id, prefix, hi=2048, lo=1024, target_lum=None):
    print('texture', tex_id)
    info = api('info/' + tex_id)
    files = api('files/' + tex_id)
    dims = info.get('dimensions', [2000, 2000])  # millimetres
    meters = dims[0] / 1000
    keys = {k.lower(): k for k in files}
    diff = Image.open(io.BytesIO(get(pick(files, keys.get('diffuse', 'Diffuse'), '2k'))))
    nor = Image.open(io.BytesIO(get(pick(files, keys.get('nor_gl', 'nor_gl'), '2k'))))
    rough = Image.open(io.BytesIO(get(pick(files, keys.get('rough', 'Rough'), '1k'))))
    out = {'id': tex_id, 'name': info.get('name', tex_id), 'meters': meters}
    if target_lum:
        # Even out exposure between scans so snow reads bright white, not grey.
        arr = np.asarray(diff.convert('RGB'), np.float32)
        lum = (arr @ np.array([0.2126, 0.7152, 0.0722], np.float32)).mean() / 255
        diff = Image.fromarray(np.clip(arr * (target_lum / max(lum, 1e-3)), 0, 255).astype(np.uint8))
    out['diff'] = save_jpg(diff, f'{prefix}_diff_2k.jpg', (hi, hi), 80)
    out['diffLo'] = save_jpg(diff, f'{prefix}_diff_1k.jpg', (lo, lo), 80)
    out['nor'] = save_jpg(nor, f'{prefix}_nor_2k.jpg', (hi, hi), 88)
    out['norLo'] = save_jpg(nor, f'{prefix}_nor_1k.jpg', (lo, lo), 88)
    out['rough'] = save_jpg(rough.convert('L'), f'{prefix}_rough_1k.jpg', (lo, lo), 80)
    # Average albedo so the game can match vertex-coloured distant geometry.
    a = np.asarray(diff.convert('RGB').resize((64, 64)), dtype=np.float32) / 255
    out['avg'] = [round(float(v), 4) for v in a.reshape(-1, 3).mean(0)]
    return out


def read_hdr(data):
    """Minimal Radiance .hdr (RLE) reader -> float32 HxWx3."""
    f = io.BytesIO(data)
    line = f.readline()
    while True:
        line = f.readline().strip()
        if not line:
            break
    dims = f.readline().split()
    h, w = int(dims[1]), int(dims[3])
    img = np.zeros((h, w, 4), np.uint8)
    for y in range(h):
        hdr = f.read(4)
        if hdr[0] != 2 or hdr[1] != 2:
            raise ValueError('only new-style RLE supported')
        for c in range(4):
            x = 0
            while x < w:
                n = f.read(1)[0]
                if n > 128:
                    n -= 128
                    img[y, x:x + n, c] = f.read(1)[0]
                else:
                    img[y, x:x + n, c] = np.frombuffer(f.read(n), np.uint8)
                x += n
    e = img[..., 3].astype(np.float32)
    scale = np.where(img[..., 3] > 0, np.ldexp(1.0, (e - 136).astype(np.int32)), 0)
    return img[..., :3].astype(np.float32) * scale[..., None]


def sky(hdri_id, bg_width):
    print('hdri', hdri_id)
    info = api('info/' + hdri_id)
    files = api('files/' + hdri_id)
    env = get(files['hdri']['1k']['hdr']['url'])
    open(os.path.join(OUT, f'{hdri_id}_1k.hdr'), 'wb').write(env)
    print(f'  {hdri_id}_1k.hdr: {len(env) // 1024} KB')
    # Background: Poly Haven's own tonemapped full-res JPG, scaled down.
    tm = Image.open(io.BytesIO(get(files['tonemapped']['url'])))
    bg = save_jpg(tm, f'{hdri_id}_bg.jpg', (bg_width, bg_width // 2), 84)
    bglo = save_jpg(tm, f'{hdri_id}_bg_lo.jpg', (bg_width // 2, bg_width // 4), 82)
    # Sun direction: centroid of the brightest pixels in the 1k HDR.
    px = read_hdr(env)
    lum = px @ np.array([0.2126, 0.7152, 0.0722], np.float32)
    h, w = lum.shape
    thr = np.percentile(lum, 99.97)
    ys, xs = np.nonzero(lum >= thr)
    wts = lum[ys, xs]
    # Average as unit vectors so wrap-around at the seam is safe.
    u = (xs + 0.5) / w
    v = (ys + 0.5) / h
    phi = u * 2 * math.pi  # equirect longitude
    theta = v * math.pi    # from +Y down
    # three.js equirect convention: u=0.5 looks down -Z.
    vec = np.stack([np.sin(theta) * np.cos(phi - math.pi), np.cos(theta), np.sin(theta) * np.sin(phi - math.pi)], 1)
    sun = (vec * wts[:, None]).sum(0)
    sun /= np.linalg.norm(sun)
    # Horizon colour (tonemapped, sRGB) for fog: band just above the horizon.
    t = np.asarray(tm.convert('RGB').resize((512, 256)), np.float32) / 255
    horizon = t[120:127].reshape(-1, 3).mean(0)
    zenith = t[0:30].reshape(-1, 3).mean(0)
    return {
        'id': hdri_id, 'name': info.get('name', hdri_id),
        'env': f'{hdri_id}_1k.hdr', 'bg': bg, 'bgLo': bglo,
        'sunDir': [round(float(c), 4) for c in sun],
        'horizon': [round(float(c), 4) for c in horizon],
        'zenith': [round(float(c), 4) for c in zenith],
    }


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--sky', default='snowy_park_01')
    ap.add_argument('--snow', default='snow_02')
    ap.add_argument('--rock', default='rock_face_03')
    ap.add_argument('--bg-width', type=int, default=4096)
    a = ap.parse_args()
    os.makedirs(OUT, exist_ok=True)
    man = {'source': 'https://polyhaven.com (CC0)'}
    man['sky'] = sky(a.sky, a.bg_width)
    man['snow'] = texture(a.snow, 'snow', target_lum=0.86)
    man['rock'] = texture(a.rock, 'rock', hi=1024, lo=512)
    with open(os.path.join(OUT, 'manifest.json'), 'w') as f:
        json.dump(man, f, indent=2)
    print(json.dumps(man, indent=2))


if __name__ == '__main__':
    main()
