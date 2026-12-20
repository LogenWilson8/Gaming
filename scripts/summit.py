import bpy, os
from math import sin, cos, copysign, tau, exp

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
red = "e32d30"
ruby = "a3192c"
black = "181c26"
coal = "282e39"
ink = "0c111c"
ice = "f2f5fc"
blue = "162c50"


def weights(key, t):
    if isinstance(key, str):
        return {key: 1}
    for (l, u), (r, v) in zip(key, key[1:]):
        if t <= r:
            f = max(0, (t - l) / (r - l))
            return {u: 1 - f, v: f}
    return {key[-1][1]: 1}


V = []
F = []
W = []
C = []


def loft(rows, key, color, n=20, arm=0, p=1, fold=0):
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
            V.append((u, v, h) if not arm else (arm * h, v, 3 - arm * u))
            W.append(weights(key, z))
            C.append(custom[0] if custom else color)
            k = start + j * n + i
            l = start + j * n + (i + 1) % n
            if j:
                F.append((k - n, l - n, l, k))
    F.extend([tuple(reversed(range(start, start + n))), tuple(range(len(V) - n, len(V)))])


def box(x, y, z, w, d, h, k, col):
    loft([(z - h / 2, w / 2, d / 2, x, y), (z + h / 2, w / 2, d / 2, x, y)], k, col, 8, p=0.18)


def finish(name, metal=0):
    m = bpy.data.meshes.new(name)
    m.from_pydata(V, [], F)
    m.update()
    for f in m.polygons:
        f.use_smooth = len(f.vertices) == 4
    ob = bpy.data.objects.new(name, m)
    bpy.context.collection.objects.link(ob)
    attr = m.color_attributes.new(name="Color", type="BYTE_COLOR", domain="POINT")
    for i, c in enumerate(C):
        attr.data[i].color_srgb = tuple(bytes.fromhex(c)[j] / 255 for j in range(3)) + (1,)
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
loft(
    [
        (1.81, 0.39, 0.29, 0, 0, ruby),
        (1.86, 0.424, 0.314, 0, 0, ruby),
        (1.89, 0.43, 0.32, 0, 0),
        (2.04, 0.436, 0.33, 0, 0.01),
        (2.13, 0.41, 0.314, 0, 0.01),
        (2.2, 0.425, 0.32, 0, 0),
        (2.42, 0.407, 0.309, 0, 0.005),
        (2.61, 0.435, 0.32, 0, 0.02),
        (2.85, 0.46, 0.322, 0, 0.04),
        (2.94, 0.46, 0.31, 0, 0.045),
        (3.055, 0.4, 0.26, 0, 0.05),
        (3.138, 0.205, 0.202, 0, 0.05),
    ],
    body,
    red,
    32,
    fold=0.016,
)
# storm flap, seam tape, zipped chest and hip pockets
for x in [0, 0.19, -0.19]:
    rows = [
        (1.86, -0.318),
        (2.04, -0.326),
        (2.20, -0.32),
        (2.42, -0.31),
        (2.61, -0.3),
        (2.85, -0.282),
        (2.94, -0.267),
        (3.12, -0.16),
    ]
    if x:
        rows = rows[1:4] if x < 0 else rows[4:7]
    loft([(z, 0.011, 0.012, x, y + (0.029 if x else 0)) for z, y in rows], body, ink, 8)
box(0.19, -0.266, 2.87, 0.025, 0.025, 0.075, "Spine2", ice)
# insulated collar and folded hood
loft(
    [
        (2.83, 0.22, 0.17, 0, 0.225),
        (3.02, 0.343, 0.257, 0, 0.155),
        (3.154, 0.305, 0.29, 0, 0.091),
        (3.22, 0.244, 0.234, 0, 0.072),
        (3.227, 0.2, 0.189, 0, 0.058, ruby),
    ],
    "Spine2",
    ruby,
    28,
    fold=0.012,
)
loft(
    [(3.04, 0.27, 0.25, 0, 0.02), (3.23, 0.235, 0.229, 0, 0.01), (3.25, 0.217, 0.21, 0, 0.01)], "Spine2", red, 24
)
for s, S in [(1, "Left"), (-1, "Right")]:
    arm = [(0.28, "Spine2"), (0.48, S + "Arm"), (0.82, S + "Arm"), (1.05, S + "ForeArm")]
    # two-tone sleeves, cinched cuffs, lift pass band
    loft(
        [
            (z, r, r * 1.04, 0, 0.10, col)
            for z, r, col in [
                (0.25, 0.136, red),
                (0.39, 0.184, red),
                (0.54, 0.172, red),
                (0.65, 0.162, red),
                (0.68, 0.163, ruby),
                (0.815, 0.157, ruby),
                (0.84, 0.151, red),
                (0.92, 0.148, red),
                (1, 0.166, red),
                (1.08, 0.15, red),
                (1.22, 0.148, red),
                (1.31, 0.132, red),
                (1.36, 0.141, red),
                (1.39, 0.126, ruby),
                (1.415, 0.115, ink),
            ]
        ],
        arm,
        red,
        18,
        s,
        fold=0.013,
    )
    loft(
        [(z, r, r, 0, 0.1) for z, r in [(1.34, 0.093), (1.42, 0.119), (1.49, 0.112)]], S + "ForeArm", black, 16, s
    )
    loft(
        [
            (z, r, r * 0.78, 0, 0.1, c)
            for z, r, c in [
                (1.39, 0.097, ink),
                (1.51, 0.10, black),
                (1.61, 0.117, coal),
                (1.68, 0.117, black),
                (1.77, 0.09, ink),
                (1.802, 0.046, ink),
            ]
        ],
        S + "Hand",
        black,
        16,
        s,
        p=0.8,
    )
    loft(
        [(1.51, 0.043, 0.048, 0, 0.046), (1.61, 0.054, 0.05, 0, -0.008), (1.68, 0.04, 0.03, 0, -0.015)],
        S + "Hand",
        black,
        12,
        s,
    )
    x = s * 0.188
    leg = [(0.87, S + "Leg"), (1.30, S + "UpLeg"), (1.72, S + "UpLeg"), (2.06, "Hips")]
    loft(
        [
            (z, r, d, x, y, c)
            for z, r, d, y, c in [
                (0.18, 0.167, 0.19, 0.056, ink),
                (0.27, 0.185, 0.19, 0.05, black),
                (0.36, 0.196, 0.204, 0.048, coal),
                (0.41, 0.20, 0.201, 0.04, black),
                (0.55, 0.174, 0.181, 0.035, black),
                (0.67, 0.184, 0.192, 0.02, black),
                (0.88, 0.17, 0.184, 0.01, black),
                (0.99, 0.188, 0.209, 0, coal),
                (1.11, 0.189, 0.226, -0.01, coal),
                (1.22, 0.177, 0.206, 0, black),
                (1.38, 0.206, 0.24, 0, black),
                (1.65, 0.217, 0.254, 0, black),
                (1.89, 0.21, 0.255, 0, black),
                (2.09, 0.185, 0.22, 0.01, black),
            ]
        ],
        leg,
        black,
        22,
        fold=0.023,
    )
    box(s * 0.38, 0, 1.535, 0.074, 0.30, 0.314, S + "UpLeg", coal)
    box(s * 0.396, 0, 1.66, 0.078, 0.309, 0.066, S + "UpLeg", ink)
    box(s * 0.437, -0.055, 1.66, 0.009, 0.116, 0.019, S + "UpLeg", ice)
    loft(
        [
            (0.012, 0.129, 0.326, x, -0.084, ink),
            (0.062, 0.139, 0.33, x, -0.084, coal),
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
# Three white peaks on the back below the hood
for off, size in [(-0.094, 0.7), (0, 1), (0.094, 0.7)]:
    for side in [-1, 1]:
        loft(
            [
                (2.57, 0.021, 0.012, off + side * 0.054 * size, 0.343 - abs(off) * 0.1),
                (2.57 + 0.115 * size, 0.019, 0.013, off, 0.356 - abs(off) * 0.1),
            ],
            body,
            ice,
            8,
        )
finish("Outerwear")
# balaclava and goggle strap
H = "Head"
loft(
    [
        (3.08, 0.14, 0.145, 0, 0),
        (3.244, 0.165, 0.198, 0, -0.037),
        (3.29, 0.168, 0.24, 0, -0.045),
        (3.398, 0.183, 0.25, 0, -0.044),
        (3.51, 0.195, 0.212, 0, -0.02),
        (3.649, 0.154, 0.17, 0, 0),
    ],
    H,
    black,
    28,
)
loft(
    [
        (3.425, 0.201, 0.232, 0, -0.018),
        (3.44, 0.209, 0.238, 0, -0.018),
        (3.531, 0.209, 0.238, 0, -0.018),
        (3.54, 0.201, 0.231, 0, -0.018),
    ],
    H,
    ink,
    32,
)
for s in [-1, 1]:
    box(s * 0.208, 0, 3.487, 0.009, 0.092, 0.033, H, ice)


def visor(scale, off, colors):
    start = len(V)
    for j, c in enumerate(colors):
        for i in range(33):
            t = (i / 16 - 1) * 1.24
            f = j / (len(colors) - 1)
            V.append(
                (
                    0.235 * scale * sin(t),
                    -0.088 - (0.231 + off) * cos(t),
                    3.476
                    + scale
                    * (
                        (f - 0.5) * 0.175 * (1 - 0.36 * (abs(t) / 1.24) ** 7)
                        + (0.052 * exp(-t * t * 19)) * (1 - f)
                    ),
                )
            )
            W.append({H: 1})
            C.append(c)
            k = len(V) - 1
            if i * j:
                F.append((k - 34, k - 33, k, k - 1))


visor(1.065, 0, [ink] * 6)
finish("Mask")
visor(1, 0.009, ["a02519", "ff6016", "ffad0b", "ffe792", "ff8c09", "e54422", "982331"])
finish("Sunrise", 0.38)
loft(
    [
        (3.544, 0.205, 0.252, 0, -0.017),
        (3.558, 0.218, 0.262, 0, -0.017),
        (3.642, 0.223, 0.255, 0, -0.01),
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
box(0.065, -0.266, 3.603, 0.085, 0.018, 0.062, H, ice)
box(0.065, -0.277, 3.603, 0.05, 0.008, 0.019, H, blue)
finish("Beanie")
b.export_scene.gltf(
    filepath=os.path.abspath("public/assets/rider/summit.glb"), export_animations=False, export_yup=True
)
