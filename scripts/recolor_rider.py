import json, sys, numpy as np
from PIL import Image, ImageDraw
src = sys.argv[1]; out = sys.argv[2]
g = json.load(open(src + '/scene.gltf')); bin_ = open(src + '/scene.bin', 'rb').read()
CT = {5126: np.float32, 5123: np.uint16, 5125: np.uint32, 5121: np.uint8}
NC = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}
def acc(i):
    a = g['accessors'][i]; bv = g['bufferViews'][a['bufferView']]
    dt = CT[a['componentType']]; n = NC[a['type']]
    off = bv.get('byteOffset', 0) + a.get('byteOffset', 0)
    stride = bv.get('byteStride', 0) or np.dtype(dt).itemsize * n
    raw = np.frombuffer(bin_, dtype=np.uint8, count=stride * (a['count'] - 1) + np.dtype(dt).itemsize * n, offset=off)
    arr = np.lib.stride_tricks.as_strided(raw, shape=(a['count'], np.dtype(dt).itemsize * n), strides=(stride, 1)).copy()
    return arr.view(dt).reshape(a['count'], n)
skin = g['skins'][0]
jn = [g['nodes'][j]['name'] for j in skin['joints']]
prim = g['meshes'][0]['primitives'][0]
uv = acc(prim['attributes']['TEXCOORD_0']); J = acc(prim['attributes']['JOINTS_0']); W = acc(prim['attributes']['WEIGHTS_0']); idx = acc(prim['indices']).ravel()
dom = [jn[J[i][np.argmax(W[i])]] for i in range(len(uv))]
def part(n):
    if n.startswith(('thigh', 'shin', 'pelvis')): return 1  # pants
    if n.startswith(('foot', 'toe', 'Heel', 'Snowboard', 'Bone_36')): return 3  # boots
    if n.startswith('hand'): return 4
    return 2  # hoodie / head
img = Image.open(src + '/textures/Material.001_baseColor.jpeg').convert('RGB'); Wd, Ht = img.size
lab = Image.new('L', (Wd, Ht), 0); d = ImageDraw.Draw(lab)
from collections import Counter
for t in range(0, len(idx), 3):
    vs = idx[t:t+3]; ps = Counter(part(dom[v]) for v in vs).most_common(1)[0][0]
    d.polygon([(uv[v][0] * Wd, uv[v][1] * Ht) for v in vs], fill=ps)
L = np.array(lab); A = np.array(img).astype(np.float32) / 255
# grow labels a few pixels so seams get recoloured too
from scipy import ndimage
for _ in range(4):
    grown = ndimage.grey_dilation(L, size=3); L = np.where(L == 0, grown, L)
r, gg, b = A[..., 0], A[..., 1], A[..., 2]
mx = A.max(-1); mn = A.min(-1); sat = (mx - mn) / (mx + 1e-5)
lum = 0.3 * r + 0.59 * gg + 0.11 * b
blueF = (b > 0.45) & (b > r + 0.25) & (b > gg + 0.1)
orangeF = (r > 0.55) & (r > b + 0.3) & (gg > 0.2)
colored = blueF | orangeF  # the blue/orange fabric (not navy beanie, black trim, white laces)
# Assign whole UV islands to the part most of their triangles belong to.
isl, n = ndimage.label(L > 0)
for k in range(1, n + 1):
    m = isl == k
    vals = np.bincount(L[m], minlength=5); vals[0] = 0
    L[m] = int(np.argmax(vals))
blueish = (b > r) & colored; orangeish = (r > b) & colored
# shading detail relative to each fabric's mean brightness
def shade(mask):
    m = lum[mask].mean() if mask.any() else 0.5
    return np.clip(lum / max(m, 1e-3), 0.6, 1.4)
out_ = A.copy()
# Seams: JPEG-softened outline pixels around coloured fabric count as fabric too.
fabric = ndimage.binary_dilation(colored, iterations=3) & (lum > 0.08) & ~((sat < 0.2) & (lum > 0.6))
red = np.array([0.68, 0.06, 0.08])
for src_mask in (ndimage.binary_dilation(blueF, iterations=3), ndimage.binary_dilation(orangeF, iterations=3) & ~ndimage.binary_dilation(blueF, iterations=3)):
    hm = (L == 2) & fabric & src_mask
    if hm.any():
        s = shade(hm & colored); out_[hm] = red * s[hm][:, None]
hood = (L == 2) & fabric
# logos: bright, unsaturated pixels inside hoodie fabric islands -> red
near = ndimage.binary_dilation(hood, iterations=24)
logo = (L == 2) & near & (lum > 0.45) & (sat < 0.35)
logo = ndimage.binary_dilation(logo, iterations=2) & (L == 2)
out_[logo] = red * 1.0
pants = (L == 1) & fabric
s = shade(pants & colored); out_[pants] = np.array([0.075, 0.078, 0.085]) * s[pants][:, None]
# the golden-green goggle lens -> tinted blue-violet
lens = (L == 2) & (gg > r) & (gg > b + 0.03) & (sat > 0.25)
out_[lens] = np.array([0.18, 0.32, 0.75]) * np.clip(lum[lens] / max(lum[lens].mean(), 1e-3), 0.5, 1.6)[:, None]
Image.fromarray((np.clip(out_, 0, 1) * 255).astype(np.uint8)).save(out + '/Material.001_baseColor.jpeg', quality=92)
Image.fromarray((L * 60).astype(np.uint8)).save('/tmp/labels.png')
print('done', Counter(L.ravel().tolist()))
