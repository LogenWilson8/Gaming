import bpy, os
from math import sin, cos, copysign, tau, exp, sqrt
from mathutils.bvhtree import BVHTree

b = bpy.ops
b.wm.read_factory_settings(use_empty=True)
b.import_scene.gltf(filepath=os.path.abspath("public/assets/rider/remy_rider.glb"))
a = bpy.data.objects["Armature"]
# Run from project root with blender -b -P scripts/summit.py
# Only the existing bind skeleton is retained. All suit geometry is built here.
for o in list(bpy.context.scene.objects):
    if o != a:
        bpy.data.objects.remove(o, do_unlink=True)
# Mittens are bound to the wrist. Omit unused facial and finger chains.
bpy.context.view_layer.objects.active = a
b.object.mode_set(mode="EDIT")
for bone in list(a.data.edit_bones):
    if any(k in bone.name for k in ("HandThumb", "HandIndex", "HandMiddle", "HandRing", "HandPinky", "Eye")):
        a.data.edit_bones.remove(bone)
b.object.mode_set(mode="OBJECT")
for m in list(bpy.data.materials):
    bpy.data.materials.remove(m)
teal = "098c98"
deep = "055765"
band = "182738"
black = "1d2c42"
coal = "263850"
ink = "0e1726"
ice = "e1f5f7"
blue = "152943"


def weights(key, t):
    if isinstance(key, str):
        return {key: 1}
    for (l, u), (r, v) in zip(key, key[1:]):
        if t <= r:
            f = max(0, (t - l) / (r - l))
            return {u: 1} if u == v else {u: 1 - f, v: f}
    return {key[-1][1]: 1}


V = []
F = []
W = []
C = []
facets_by_face = {}


def shade(hex_color, value):
    return bytes(min(255, round(v * value)) for v in bytes.fromhex(hex_color)).hex()


def loft(rows, key, color, n=20, arm=0, p=1, fold=0, fabric=None):
    # Height, radii, centre, optional colour
    start = len(V)
    for j, row in enumerate(rows):
        z, x, y, c, d, *custom = row
        for i in range(n):
            t = tau * i / n
            s = lambda f: copysign(abs(f) ** p, f)
            r = 1 + fold * (sin(5 * t + j * 0.68) + 0.45 * cos(8 * t - j))
            u = c + x * s(sin(t)) * r
            v = d - y * s(cos(t)) * r
            h = z + fold * 0.45 * sin(t * 3 + j * 0.8)
            dye = custom[0] if custom else color
            if fabric:
                # Creases run obliquely across a bent joint. Darken the valley,
                # leaving the fold crest lit by the scene's directional light.
                if fabric == "shell":
                    amp = 0.034 * exp(-(((z - 2.11) / 0.26) ** 2))
                    phase = z * 32 + 2.6 * sin(t * 2) + 0.6 * sin(t * 3)
                    skirt = max(0, min(1, (2.15 - z) / 0.35))
                    h += 0.04 * cos(t) * skirt
                    # More room over both quads than at the centre of the zip.
                    v -= 0.064 * skirt * max(0, cos(t)) * sin(2 * t) ** 2
                    u *= 1 + 0.043 * skirt
                elif fabric == "sleeve":
                    amp = 0.067 * (exp(-(((z - 1.01) / 0.16) ** 2)) + 0.86 * exp(-(((z - 1.31) / 0.11) ** 2)))
                    phase = z * 52 + 2.4 * sin(t * 2 + arm * 0.8) + 0.65 * cos(t * 3)
                else:
                    amp = 0.055 * (exp(-(((z - 0.45) / 0.22) ** 2)) + exp(-(((z - 1.08) / 0.18) ** 2)))
                    phase = z * 43 + 2.7 * sin(t * 2 + c * 4) + sin(t * 3)
                wave = sin(phase) + 0.29 * cos(t * 5 + z * 14)
                u += (u - c) * amp * wave
                v += (v - d) * amp * wave
                h += amp * 0.49 * sin(2 * t + z * 9)
                dye = shade(dye, 1 + amp * wave * 1.85)
            V.append((u, v, h) if not arm else (arm * h, v, 3 - arm * u))
            W.append(weights(key, z))
            if fabric == "shell" and z < 2.06:
                # Carry the hem over the lifted thigh while the seat stays on the pelvis.
                leg = "LeftUpLeg" if u > 0 else "RightUpLeg"
                share = min(1, (2.06 - z) / 0.33) * (0.39 + 0.34 * cos(t))
                W[-1] = {"Hips": 1 - share, leg: share}
            C.append(dye)
            k = start + j * n + i
            l = start + j * n + (i + 1) % n
            if j:
                F.append((k - n, l - n, l, k))
    F.extend([tuple(reversed(range(start, start + n))), tuple(range(len(V) - n, len(V)))])


def box(x, y, z, w, d, h, k, col):
    loft([(z - h / 2, w / 2, d / 2, x, y), (z + h / 2, w / 2, d / 2, x, y)], k, col, 8, p=0.18)


def fabric_occlusion(mesh):
    """Bake nearby folds and seam shadows in rest space. No runtime AO pass."""
    surface = BVHTree.FromPolygons(V, F)
    # Deterministic cosine-weighted hemisphere, restricted to local creases.
    samples = []
    for i in range(48):
        r = sqrt((i + 0.5) / 48)
        phi = i * 2.3999632297
        samples.append((r * cos(phi), r * sin(phi), sqrt(1 - r * r)))
    tones = []
    for vertex in mesh.vertices:
        n = vertex.normal
        origin = vertex.co + n * 0.004
        tangent = n.orthogonal().normalized()
        bitangent = n.cross(tangent)
        blocked = 0
        for x, y, z in samples:
            distance = surface.ray_cast(origin, tangent * x + bitangent * y + n * z, 0.21)[3]
            if distance is not None:
                blocked += 1 - distance / 0.21
        tones.append(1 - 0.53 * blocked / len(samples))
    return tones


def finish(name, metal=0):
    m = bpy.data.meshes.new(name)
    m.from_pydata(V, [], F)
    m.update()
    for f in m.polygons:
        f.use_smooth = len(f.vertices) <= 4
    ob = bpy.data.objects.new(name, m)
    bpy.context.collection.objects.link(ob)
    attr = m.color_attributes.new(name="Color", type="BYTE_COLOR", domain="CORNER")
    tones = fabric_occlusion(m) if name == "Outerwear" else None
    for face in m.polygons:
        dye = facets_by_face.get(tuple(face.vertices))
        for i in face.loop_indices:
            c = dye or C[m.loops[i].vertex_index]
            if tones:
                c = shade(c, tones[m.loops[i].vertex_index])
            attr.data[i].color_srgb = tuple(channel / 255 for channel in bytes.fromhex(c)) + (1,)
    facets_by_face.clear()
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    bs = mat.node_tree.nodes.get("Principled BSDF")
    bs.inputs["Metallic"].default_value = metal
    bs.inputs["Roughness"].default_value = 0.21 if metal else 0.81
    node = mat.node_tree.nodes.new("ShaderNodeVertexColor")
    node.layer_name = "Color"
    mat.node_tree.links.new(node.outputs[0], bs.inputs[0])
    m.materials.append(mat)
    for i, ws in enumerate(W):
        for k, w in ws.items():
            if w > 0:
                nm = "mixamorig:" + k
                (ob.vertex_groups.get(nm) or ob.vertex_groups.new(name=nm)).add([i], w, "REPLACE")
    ob.parent = a
    ob.matrix_parent_inverse = a.matrix_world.inverted()
    ob.modifiers.new("Ride", "ARMATURE").object = a
    V.clear()
    W.clear()
    C.clear()
    F.clear()


body = [(2.08, "Hips"), (2.32, "Spine"), (2.56, "Spine1"), (2.86, "Spine2")]
# Snow skirt, long shell with a dark mid panel and a folded shoulder yoke.
shell = [
    (1.695, 0.433, 0.316, 0, 0.016, ink),
    (1.73, 0.46, 0.344, 0, 0.016, band),
    (1.746, 0.464, 0.346, 0, 0.015, deep),
    (1.79, 0.466, 0.347, 0, 0.014, teal),
    (1.91, 0.46, 0.336, 0, 0.01, teal),
    (2.03, 0.457, 0.341, 0, 0.009, teal),
    (2.14, 0.449, 0.328, 0, 0.008, "087d8b"),
    (2.18, 0.455, 0.337, 0, 0.009, teal),
    (2.28, 0.45, 0.329, 0, 0.013, teal),
    (2.348, 0.448, 0.329, 0, 0.017, teal),
    (2.353, 0.448, 0.329, 0, 0.017, band),
    (2.49, 0.453, 0.336, 0, 0.023, band),
    (2.60, 0.462, 0.337, 0, 0.03, band),
    (2.605, 0.462, 0.337, 0, 0.03, teal),
    (2.705, 0.47, 0.34, 0, 0.035, teal),
    (2.815, 0.478, 0.344, 0, 0.039, teal),
    (2.925, 0.479, 0.332, 0, 0.042, teal),
    (3.012, 0.444, 0.305, 0, 0.045, teal),
    (3.084, 0.36, 0.268, 0, 0.041, teal),
    (3.136, 0.211, 0.216, 0, 0.043, deep),
]


# Vary the dye across shoulder facets without a texture lookup or another material.
def facets(start, n, rows):
    palette = ["08778b", "068997", "0d939e", "19a8b6", "138c99", "107888", "37b8be", "068491"]
    for j in rows:
        for i in range(n):
            C[start + j * n + i] = palette[(3 * i + 5 * j + (i // 3) * j) % len(palette)]
    # Use hard colour boundaries on a few shoulder triangles, keeping shared normals.
    for idx in range(len(F) - 1, -1, -1):
        face = F[idx]
        if len(face) != 4 or face[0] < start or (face[0] - start) // n not in rows:
            continue
        a, b, c, d = face
        if (a - start) % n % 3 == 1:
            continue
        facets_by_face[(a, b, c)] = palette[(a + 3) % len(palette)]
        facets_by_face[(a, c, d)] = palette[(a * 5 + 1) % len(palette)]
        F[idx : idx + 1] = [(a, b, c), (a, c, d)]


loft(shell, body, teal, 32, fold=0.009, fabric="shell")
facets(0, 32, range(14, 18))
# Interpolate the zip on the actual shell, including its leg weights.
for side in [-1, 0, 1]:
    tape, seam_weights = [], []
    for row, (z, *_) in enumerate(shell):
        if side and not 1.79 <= z <= 2.28:
            continue
        if z > 3.012:
            break
        column = side * (4.1 - 2 * (z - 1.79)) if side else 0
        left = int(column // 1)
        f = column - left
        index = 32 * row + left % 32
        other = 32 * row + (left + 1) % 32
        x, y, h = [v * (1 - f) + w * f for v, w in zip(V[index], V[other])]
        tape.append((h, 0.008, 0.008, x, y - 0.004))
        seam_weights.extend([W[index]] * 8)
    # Use the same weights along each zip ring as its neighbouring fabric.
    loft(tape, body, ink, 8)
    W[-len(seam_weights) :] = seam_weights
    if side:
        loft([(z, 0.012, 0.011, x, y - 0.009) for z, _, _, x, y in tape[-2:]], body, band, 8)
# The mark sits on the chest stripe.
box(0.224, -0.276, 2.505, 0.062, 0.013, 0.058, "Spine1", ice)
box(0.224, -0.284, 2.505, 0.016, 0.006, 0.036, "Spine1", deep)
# Hood opens behind the helmet and folds down the back.
loft(
    [
        (2.64, 0.102, 0.067, 0, 0.324, deep),
        (2.75, 0.239, 0.118, 0, 0.353, deep),
        (2.88, 0.315, 0.163, 0, 0.337, teal),
        (2.97, 0.351, 0.178, 0, 0.307, "0e939d"),
        (3.01, 0.34, 0.17, 0, 0.307, deep),
        (3.075, 0.36, 0.208, 0, 0.269, teal),
        (3.179, 0.334, 0.237, 0, 0.207, "138e99"),
        (3.265, 0.296, 0.221, 0, 0.158, teal),
        (3.28, 0.277, 0.19, 0, 0.161, deep),
        (3.24, 0.239, 0.176, 0, 0.155, band),
    ],
    "Spine2",
    teal,
    30,
    fold=0.018,
)
loft(
    [
        (3.005, 0.32, 0.299, 0, 0.02, deep),
        (3.105, 0.297, 0.308, 0, 0.014, teal),
        (3.22, 0.273, 0.30, 0, 0.01, teal),
        (3.31, 0.276, 0.303, 0, 0.008, teal),
        (3.32, 0.276, 0.303, 0, 0.008, deep),
        (3.324, 0.25, 0.286, 0, 0.008, band),
    ],
    "Spine2",
    teal,
    32,
    fold=0.008,
)
loft(
    [(3.025, 0.008, 0.008, 0, -0.28), (3.11, 0.008, 0.009, 0, -0.297), (3.314, 0.008, 0.009, 0, -0.298)],
    "Spine2",
    ink,
    8,
)
for side in [-1, 1]:
    box(side * 0.204, -0.196, 3.175, 0.029, 0.024, 0.037, "Spine2", ink)
    loft(
        [
            (3.037, 0.009, 0.009, side * 0.186, -0.221),
            (3.102, 0.009, 0.009, side * 0.192, -0.217),
            (3.178, 0.009, 0.009, side * 0.204, -0.202),
        ],
        "Spine2",
        band,
        8,
    )
    box(side * 0.186, -0.221, 3.035, 0.021, 0.021, 0.039, "Spine2", ice)
for s, S in [(1, "Left"), (-1, "Right")]:
    arm = [(0.28, "Spine2"), (0.48, S + "Arm"), (0.82, S + "Arm"), (1.05, S + "ForeArm")]
    # Raglan sleeve, continuous stripe and articulated elbow.
    start = len(V)
    loft(
        [
            (z, r, r * 1.07, 0, 0.081, col)
            for z, r, col in [
                (0.235, 0.137, deep),
                (0.326, 0.175, teal),
                (0.414, 0.182, teal),
                (0.53, 0.173, teal),
                (0.617, 0.16, teal),
                (0.622, 0.16, band),
                (0.74, 0.154, band),
                (0.863, 0.15, band),
                (0.869, 0.15, teal),
                (0.925, 0.151, teal),
                (0.984, 0.156, "108c98"),
                (1.04, 0.148, "087788"),
                (1.095, 0.158, teal),
                (1.232, 0.147, teal),
                (1.274, 0.137, "087988"),
                (1.315, 0.146, teal),
                (1.374, 0.136, teal),
                (1.397, 0.131, deep),
                (1.415, 0.117, ink),
            ]
        ],
        arm,
        teal,
        22,
        s,
        fold=0.012,
        fabric="sleeve",
    )
    facets(start, 22, [1, 2, 3])
    # Insulated low-profile gloves, with individually curled padded fingers.
    # Bind to the wrist to preserve Summit's small mobile skeleton.
    hand = S + "Hand"
    loft(
        [
            (z, r, r * 0.92, 0, 0.10, c)
            for z, r, c in [
                (1.34, 0.102, band),
                (1.40, 0.119, ink),
                (1.436, 0.104, "354254"),
                (1.452, 0.098, ink),
                (1.492, 0.09, ink),
            ]
        ],
        S + "ForeArm",
        ink,
        16,
        s,
    )
    loft(
        [
            (z, r, d, 0, 0.10, c)
            for z, r, d, c in [
                (1.398, 0.074, 0.065, ink),
                (1.47, 0.082, 0.073, ink),
                (1.54, 0.09, 0.064, black),
                (1.61, 0.102, 0.067, coal),
                (1.65, 0.101, 0.06, black),
                (1.671, 0.083, 0.044, ink),
            ]
        ],
        hand,
        ink,
        16,
        s,
        p=0.7,
    )
    for finger, length in enumerate([0.135, 0.159, 0.17, 0.153]):
        center = (finger - 1.5) * 0.049 * s
        loft(
            [
                (1.603, 0.027, 0.048, center, 0.10, black),
                (1.652, 0.027, 0.046, center, 0.10, coal),
                (1.65 + length * 0.39, 0.026, 0.035, center, 0.096, ink),
                (1.65 + length * 0.71, 0.025, 0.032, center * 0.96, 0.071, black),
                (1.65 + length * 0.87, 0.022, 0.025, center * 0.93, 0.043, ink),
                (1.65 + length * 0.91, 0.014, 0.015, center * 0.9, 0.027, ink),
            ],
            hand,
            ink,
            10,
            s,
        )
    loft(
        [
            (1.49, 0.045, 0.042, 0.033 * s, 0.063),
            (1.555, 0.044, 0.047, 0.059 * s, 0.026),
            (1.62, 0.035, 0.036, 0.084 * s, -0.007),
            (1.678, 0.029, 0.028, 0.077 * s, -0.019),
            (1.704, 0.018, 0.019, 0.073 * s, -0.014),
        ],
        hand,
        ink,
        12,
        s,
    )
    x = s * 0.188
    leg = [(0.87, S + "Leg"), (1.30, S + "UpLeg"), (1.72, S + "UpLeg"), (2.06, "Hips")]
    loft(
        [
            (z, r, d, x, y, c)
            for z, r, d, y, c in [
                (0.149, 0.181, 0.208, 0.035, ink),
                (0.20, 0.206, 0.228, 0.035, black),
                (0.28, 0.21, 0.221, 0.035, black),
                (0.33, 0.197, 0.20, 0.038, "152237"),
                (0.362, 0.21, 0.217, 0.04, coal),
                (0.44, 0.216, 0.225, 0.028, black),
                (0.51, 0.197, 0.206, 0.033, "18283c"),
                (0.57, 0.211, 0.218, 0.033, black),
                (0.643, 0.191, 0.202, 0.026, black),
                (0.83, 0.185, 0.204, 0.015, black),
                (0.92, 0.19, 0.221, 0.004, black),
                (0.978, 0.199, 0.223, 0, coal),
                (1.034, 0.184, 0.213, 0, black),
                (1.131, 0.198, 0.242, -0.01, coal),
                (1.189, 0.193, 0.213, 0, black),
                (1.26, 0.202, 0.225, 0, black),
                (1.45, 0.213, 0.249, 0, black),
                (1.64, 0.224, 0.263, 0, black),
                (1.89, 0.214, 0.262, 0, black),
                (2.09, 0.185, 0.22, 0.01, ink),
            ]
        ],
        leg,
        black,
        22,
        fold=0.019,
        fabric="pants",
    )
    # Flat welded thigh pocket and reflective tab.
    loft(
        [
            (1.323, 0.013, 0.105, s * 0.392, -0.013),
            (1.361, 0.028, 0.144, s * 0.391, -0.013),
            (1.593, 0.024, 0.143, s * 0.4, -0.013),
            (1.606, 0.022, 0.141, s * 0.4, -0.013),
        ],
        S + "UpLeg",
        coal,
        12,
        p=0.44,
    )
    box(s * 0.423, -0.013, 1.565, 0.014, 0.251, 0.018, S + "UpLeg", ink)
    box(s * 0.433, -0.106, 1.55, 0.009, 0.055, 0.026, S + "UpLeg", ice)
    loft(
        [
            (0.012, 0.129, 0.326, x, -0.084, ink),
            (0.062, 0.139, 0.33, x, -0.084, "677589"),
            (0.08, 0.14, 0.326, x, -0.084, ink),
            (0.151, 0.139, 0.307, x, -0.077, black),
            (0.205, 0.138, 0.252, x, -0.035, coal),
            (0.32, 0.138, 0.19, x, 0.04, ink),
        ],
        S + "Foot",
        ink,
        22,
        p=0.68,
    )
    # Reinforced toe rand, segmented midsole and a raised lace placket.
    foot = S + "Foot"
    loft(
        [
            (0.054, 0.14, 0.332, x, -0.085, "556472"),
            (0.066, 0.142, 0.335, x, -0.085, "8b9aa5"),
            (0.078, 0.141, 0.331, x, -0.085, ink),
        ],
        foot,
        ink,
        22,
        p=0.68,
    )
    loft(
        [
            (0.139, 0.079, 0.089, x, -0.298, ink),
            (0.178, 0.084, 0.087, x, -0.255, black),
            (0.254, 0.071, 0.072, x, -0.151, ink),
        ],
        foot,
        ink,
        14,
        p=0.55,
    )
    for row in range(3):
        z = 0.16 + row * 0.031
        box(x, -0.353 + row * 0.042, z, 0.143, 0.021, 0.016, foot, "94a7b1")
# Snow peaks follow the back panel as it bends.
for off, size in [(-0.079, 0.68), (0, 1), (0.079, 0.68)]:
    for side in [-1, 1]:
        loft(
            [
                (2.424, 0.012, 0.011, off + side * 0.049 * size, 0.358 - abs(off) * 0.08),
                (2.424 + 0.096 * size, 0.012, 0.012, off, 0.367 - abs(off) * 0.08),
            ],
            body,
            ice,
            8,
        )
finish("Outerwear")
# Lined head, temples and neck fill the helmet. Cheeks sit above the neck gaiter.
H = "Head"
loft(
    [
        (3.025, 0.155, 0.162, 0, 0),
        (3.216, 0.188, 0.219, 0, -0.028),
        (3.278, 0.191, 0.247, 0, -0.039),
        (3.305, 0.189, 0.247, 0, -0.04),
        (3.413, 0.204, 0.249, 0, -0.031),
        (3.558, 0.236, 0.254, 0, -0.004),
        (3.627, 0.235, 0.25, 0, 0),
    ],
    H,
    ink,
    32,
)
loft(
    [
        (3.26, 0.106, 0.101, 0, -0.153, "925842"),
        (3.305, 0.138, 0.128, 0, -0.157, "c7825c"),
        (3.37, 0.171, 0.143, 0, -0.16, "df996d"),
        (3.46, 0.183, 0.144, 0, -0.154, "bd7253"),
        (3.49, 0.174, 0.123, 0, -0.142, "99533c"),
    ],
    H,
    black,
    32,
    p=0.78,
)
loft(
    [
        (3.36, 0.022, 0.021, 0, -0.295, "a86650"),
        (3.38, 0.039, 0.034, 0, -0.298, "d28b65"),
        (3.397, 0.032, 0.043, 0, -0.302, "e9a479"),
        (3.46, 0.021, 0.025, 0, -0.287, "d28b65"),
    ],
    H,
    ink,
    16,
)
loft(
    [
        (3.412, 0.23, 0.262, 0, -0.01, band),
        (3.425, 0.235, 0.263, 0, -0.01, ice),
        (3.523, 0.236, 0.263, 0, -0.01, ice),
        (3.532, 0.23, 0.26, 0, -0.01, band),
    ],
    H,
    ink,
    40,
)
for side in [-1, 1]:
    box(side * 0.235, -0.03, 3.473, 0.009, 0.09, 0.065, H, band)
    box(side * 0.242, -0.031, 3.473, 0.009, 0.049, 0.017, H, ice)


def visor(scale, off, colors):
    start = len(V)
    for j, tint in enumerate(colors):
        for i in range(33):
            f = j / (len(colors) - 1)
            u = i / 16 - 1
            t = u * 1.19 * scale * (1 - 0.16 * (2 * f - 1) ** 6)
            ridge = (
                0.009 * (sin(9 * t) + 0.5 * sin(23 * t) + 0.23 * cos(41 * t)) if off > 0.01 and j in (4, 5) else 0
            )
            V.append(
                (
                    (0.246 + off * 0.5) * sin(t),
                    -0.061 - (0.275 + off) * cos(t),
                    3.492
                    + ridge
                    + scale
                    * (
                        (f - 0.5) * 0.201 * (1 - 0.15 * u**6)
                        + (0.069 * exp(-t * t * 16)) * (1 - f) ** 3
                        - 0.014 * t * t
                        + 0.008 * sin(t * 4) * f * (1 - f)
                    ),
                )
            )
            W.append({H: 1})
            c = tint
            if off > 0.01:
                # Tinted edges and an oblique sky reflection.
                light = 1 - 0.46 * abs(u) ** 2 + 0.51 * exp(-110 * (u + 0.54 - 0.21 * f) ** 2) * f
                c = bytes(min(255, round(channel * light)) for channel in bytes.fromhex(c)).hex()
            C.append(c)
            k = len(V) - 1
            if i * j:
                F.append((k - 34, k - 33, k, k - 1))


visor(1.17, -0.01, [ink] * 8)
visor(1.105, 0.005, [ice] * 10)
finish("Mask")
# The smoked lens carries a cool horizon highlight without a reflection probe.
visor(
    1,
    0.019,
    [
        "324455",
        "42596d",
        "577186",
        "6c8ca0",
        "334a62",
        "657e96",
        "9bb4ca",
        "89a5c2",
        "6988a7",
        "47658a",
        "294566",
    ],
)
finish("Glacier", 0.35)
loft(
    [
        (3.544, 0.205, 0.237, 0, -0.017),
        (3.558, 0.218, 0.241, 0, -0.017),
        (3.642, 0.223, 0.236, 0, -0.01),
        (3.656, 0.207, 0.236, 0, -0.01),
        (3.714, 0.187, 0.213, 0, 0.002),
        (3.773, 0.127, 0.144, 0, 0.024),
        (3.803, 0.052, 0.061, 0, 0.045),
    ],
    H,
    blue,
    40,
    fold=0.007,
)
box(0.065, -0.246, 3.603, 0.085, 0.018, 0.062, H, ice)
box(0.065, -0.257, 3.603, 0.05, 0.008, 0.019, H, blue)
finish("Beanie")
b.export_scene.gltf(
    filepath=os.path.abspath("public/assets/rider/summit.glb"), export_animations=False, export_yup=True
)
