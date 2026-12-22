import bpy, os
from math import sin, cos, copysign, tau, exp, sqrt
from mathutils.bvhtree import BVHTree

b = bpy.ops
b.wm.read_factory_settings(use_empty=True)
b.import_scene.gltf(filepath=os.path.abspath("public/assets/rider/remy_rider.glb"))
a = bpy.data.objects["Armature"]
# From the project root run blender -b -P scripts/hunter.py.
# Open scripts/hunterPreview.html via Vite to apply the Canvas materials.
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
sage = "4F6B5D"
deep = "394F46"
band = "293C35"
black = "343438"
coal = "414145"
ink = "191A1C"
ice = "E4DAC2"
knit = "222326"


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
# Atlas coordinates in Canvas pixels. The seam runs up the back of each loft.
islands = {
    "shell": (12, 12, 1220, 608, 1.685, 3.136),
    "pants": (1252, 12, 780, 608, 0.28, 1.84),
    "boot": (12, 646, 690, 354, 0.012, 0.548),
    "tongue": (724, 646, 176, 354, 0.14, 0.326),
    "hood": (912, 646, 338, 354, 2.6, 3.2),
    "knit": (1264, 646, 340, 354, 3.52, 3.83),
    "sleeve": (1624, 646, 410, 354, 0.22, 1.43),
}
uv_faces = {}


def map_quad(face, island, a, b, low, high, mirror):
    x, y, width, height, bottom, top = islands[island]
    if a >= tau / 2 - 1e-7:
        a, b = a - tau, b - tau
    uv_faces[face] = [
        ((x + width * (0.5 + mirror * t / tau)) / 2048, 1 - (y + height * (top - z) / (top - bottom)) / 1024)
        for t, z in ((a, low), (b, low), (b, high), (a, high))
    ]


def shade(hex_color, value):
    return bytes(min(255, round(v * value)) for v in bytes.fromhex(hex_color)).hex()


def loft(rows, key, color, n=20, arm=0, p=1, fold=0, fabric=None, angles=None, island=None, mirror=1, caps=(1, 1)):
    island = island or fabric
    # Height, radii, centre, optional colour
    if angles is not None:
        n = len(angles)
    start = len(V)
    for j, row in enumerate(rows):
        z, x, y, c, d, *custom = row
        for i in range(n):
            t = angles[i] if angles is not None else tau * i / n
            s = lambda f: copysign(abs(f) ** p, f)
            r = 1 + fold * (sin(5 * t + j * 0.68) + 0.45 * cos(8 * t - j))
            u = c + x * s(sin(t)) * r
            v = d - y * s(cos(t)) * r
            h = z + fold * 0.45 * sin(t * 3 + j * 0.8)
            dye = custom[0] if custom and fabric != "sleeve" else color
            if fabric:
                # Creases run obliquely across a bent joint. Darken the valley,
                # leaving the fold crest lit by the scene's directional light.
                if fabric == "shell":
                    amp = 0.014 * exp(-(((z - 2.11) / 0.26) ** 2))
                    phase = z * 32 + 2.6 * sin(t * 2) + 0.6 * sin(t * 3)
                    skirt = max(0, min(1, (2.15 - z) / 0.35))
                    h += 0.015 * cos(t) * skirt
                    # More room over both quads than at the centre of the zip.
                    v -= 0.078 * skirt * max(0, cos(t)) * sin(2 * t) ** 2
                    u *= 1 + 0.043 * skirt
                elif fabric == "sleeve":
                    amp = 0.026 * (exp(-(((z - 1.01) / 0.16) ** 2)) + 0.86 * exp(-(((z - 1.31) / 0.11) ** 2)))
                    phase = z * 52 + 2.4 * sin(t * 2 + arm * 0.8) + 0.65 * cos(t * 3)
                else:
                    amp = 0.018 * (exp(-(((z - 0.45) / 0.22) ** 2)) + exp(-(((z - 1.08) / 0.18) ** 2)))
                    phase = z * 43 + 2.7 * sin(t * 2 + c * 4) + sin(t * 3)
                wave = sin(phase) + 0.29 * cos(t * 5 + z * 14)
                u += (u - c) * amp * wave
                v += (v - d) * amp * wave
                h += amp * 0.30 * sin(2 * t + z * 9)
                dye = shade(dye, 1 + amp * wave * 1.85)
            V.append((u, v, h) if not arm else (arm * h, v, 3 - arm * u))
            W.append(weights(key, z))
            if fabric == "shell" and z < 2.06:
                # Carry the hem over the lifted thigh while the seat stays on the pelvis.
                leg = "LeftUpLeg" if u > 0 else "RightUpLeg"
                share = min(1, (2.06 - z) / 0.33) * (0.45 + 0.34 * cos(t))
                W[-1] = {"Hips": 1 - share, leg: share}
            C.append(dye)
            k = start + j * n + i
            l = start + j * n + (i + 1) % n
            if j:
                F.append((k - n, l - n, l, k))
                if island:
                    end = angles[i + 1] if angles and i + 1 < n else tau * (i + 1) / n
                    map_quad(F[-1], island, t, end, rows[j - 1][0], z, mirror)
    # Leave out an end that always sits inside another piece.
    ends = [tuple(reversed(range(start, start + n))), tuple(range(len(V) - n, len(V)))]
    ends = [end for end, keep in zip(ends, caps) if keep]
    F.extend(ends)
    if color == "ffffff":
        # Look up into shadowed lining, not a white cap.
        for cap in ends:
            uv_faces[cap] = [(600 / 2048, 1 - 617 / 1024)] * n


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
        tones.append(1 - 0.44 * blocked / len(samples))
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
    uv = m.uv_layers.new(name="Atlas") if uv_faces else None
    for face in m.polygons:
        if uv:
            coords = uv_faces.get(tuple(face.vertices))
            for j, loop in enumerate(face.loop_indices):
                uv.data[loop].uv = coords[j] if coords else (0.003, 0.38)
        for i in face.loop_indices:
            c = C[m.loops[i].vertex_index]
            if tones:
                c = shade(c, tones[m.loops[i].vertex_index])
            attr.data[i].color_srgb = tuple(channel / 255 for channel in bytes.fromhex(c)) + (1,)
    uv_faces.clear()
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    bs = mat.node_tree.nodes.get("Principled BSDF")
    bs.inputs["Metallic"].default_value = metal
    bs.inputs["Roughness"].default_value = 0.08 if metal else 0.81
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


shell = [
    (1.685, 0.488, 0.360, 0, 0.010),
    (1.725, 0.500, 0.375, 0, 0.010),
    (1.765, 0.496, 0.374, 0, 0.010),
    (1.80, 0.512, 0.386, 0, 0.010),
    (1.89, 0.503, 0.377, 0, 0.010),
    (2.03, 0.476, 0.355, 0, 0.009),
    (2.16, 0.462, 0.343, 0, 0.009),
    (2.24, 0.460, 0.340, 0, 0.010),
    (2.31, 0.463, 0.340, 0, 0.012),
    (2.48, 0.476, 0.343, 0, 0.017),
    (2.56, 0.485, 0.346, 0, 0.022),
    (2.61, 0.492, 0.346, 0, 0.024),
    (2.665, 0.500, 0.347, 0, 0.026),
    (2.692, 0.504, 0.348, 0, 0.027),
    (2.82, 0.518, 0.345, 0, 0.033),
    (2.92, 0.516, 0.331, 0, 0.036),
    (3.012, 0.470, 0.304, 0, 0.04),
    (3.085, 0.369, 0.275, 0, 0.04),
    (3.136, 0.211, 0.216, 0, 0.043),
]
# White vertices retain the baked cavity shading under the sage albedo.
loft(shell, body, "ffffff", n=48, p=0.85, fabric="shell")

# Broad, low hood. Let the middle hang lower than the side gathers.
start = len(V)
loft(
    [
        (2.62, 0.148, 0.051, 0, 0.366),
        (2.652, 0.244, 0.077, 0, 0.364),
        (2.714, 0.344, 0.102, 0, 0.339),
        (2.805, 0.389, 0.122, 0, 0.313),
        (2.94, 0.402, 0.144, 0, 0.274),
        (3.062, 0.377, 0.167, 0, 0.23),
        (3.152, 0.337, 0.173, 0, 0.187),
        (3.186, 0.315, 0.164, 0, 0.16),
        (3.194, 0.297, 0.149, 0, 0.15, "B8B8B8"),
        (3.163, 0.27, 0.14, 0, 0.15, "808080"),
    ],
    "Spine2",
    "ffffff",
    36,
    island="hood",
)
for i in range(start, len(V)):
    x, y, z = V[i]
    fall = min(1, max(0, (3.15 - z) / 0.42))
    gather = exp(-(((abs(x) - 0.225) / 0.053) ** 2))
    V[i] = (x, y + (0.016 * cos(19 * x) - 0.03 * gather) * fall, z + 1.04 * x * x * fall + 0.033 * gather)
# The collar rolls out from the yoke and scoops down beneath the chin.
start = len(V)
loft(
    [
        (2.948, 0.32, 0.275, 0, 0.024),
        (3.002, 0.347, 0.32, 0, 0.018),
        (3.066, 0.331, 0.333, 0, 0.01),
        (3.132, 0.305, 0.314, 0, 0.008),
        (3.203, 0.299, 0.318, 0, 0.01),
        (3.227, 0.287, 0.312, 0, 0.011),
        (3.23, 0.258, 0.29, 0, 0.01, deep),
        (3.208, 0.237, 0.265, 0, 0.01, band),
        (3.117, 0.204, 0.227, 0, 0.01, band),
    ],
    "Spine2",
    sage,
    36,
    fold=0.003,
)
for i in range(start, len(V)):
    x, y, z = V[i]
    V[i] = (x, y, z - 0.044 * max(0, -y / 0.32) ** 3 - 0.025 * max(0, y / 0.32))
    if y < 0 and abs(x) < 0.01:
        C[i] = band
for side in (-1, 1):
    box(side * 0.172, -0.254, 3.127, 0.035, 0.023, 0.035, "Spine2", band)
    loft(
        [
            (2.987, 0.007, 0.007, side * 0.194, -0.266),
            (3.055, 0.007, 0.007, side * 0.187, -0.283),
            (3.133, 0.007, 0.007, side * 0.172, -0.258),
        ],
        "Spine2",
        deep,
        8,
    )
    box(side * 0.194, -0.267, 2.989, 0.018, 0.019, 0.034, "Spine2", band)

for s, S in [(1, "Left"), (-1, "Right")]:
    arm = [(0.28, "Spine2"), (0.48, S + "Arm"), (0.82, S + "Arm"), (1.05, S + "ForeArm")]
    # Rounded deltoid transitions from torso to a dropped upper sleeve.
    # Build the spherical shoulder and arm as one surface, with shared normals.
    sleeve = [
        (0.46 - 0.235 * cos(t), 0.184 * sin(t), 0.224 * sin(t), 0.008 * s, 0.055, sage)
        for t in (i * tau / 32 for i in range(1, 9))
    ]
    sleeve += [
        (z, r, r * 1.05, s * drop, y, dye)
        for z, r, drop, y, dye in [
            (0.52, 0.19, 0.008, 0.059, sage),
            (0.56, 0.193, 0.006, 0.063, sage),
            (0.68, 0.191, -0.004, 0.072, sage),
            (0.82, 0.182, -0.009, 0.087, sage),
            (0.925, 0.179, -0.015, 0.096, sage),
            (0.99, 0.191, -0.009, 0.099, sage),
            (1.055, 0.174, 0.0, 0.088, sage),
            (1.13, 0.183, 0.009, 0.07, sage),
            (1.23, 0.169, 0.018, 0.056, sage),
            (1.29, 0.177, 0.034, 0.047, sage),
            (1.335, 0.154, 0.028, 0.044, deep),
            (1.35, 0.161, 0.025, 0.043, sage),
            (1.41, 0.151, 0.022, 0.04, deep),
            (1.43, 0.130, 0.02, 0.04, band),
        ]
    ]
    loft(sleeve, arm, "ffffff", n=24, arm=s, fabric="sleeve", mirror=s, caps=(0, 1))

    # Gauntlet cuff, strap and a flatter palm. The palm side and the reach match the old
    # mitten, so grabs and hand plants meet the board and the snow at the same place.
    hand = S + "Hand"
    loft(
        [
            (z, r, d, s * u, y, c)
            for z, r, d, u, y, c in [
                (1.34, 0.103, 0.092, 0.02, 0.046, ink),
                (1.43, 0.131, 0.119, 0.02, 0.042, black),
                (1.514, 0.134, 0.116, 0.02, 0.032, black),
                (1.527, 0.137, 0.118, 0.02, 0.031, ice),
                (1.575, 0.128, 0.114, 0.024, 0.027, ice),
                (1.588, 0.115, 0.109, 0.031, 0.024, ink),
                (1.63, 0.106, 0.121, 0.037, 0.012, black),
                (1.69, 0.093, 0.127, 0.044, 0.002, black),
                (1.712, 0.07, 0.112, 0.046, -0.002, ink),
            ]
        ],
        hand,
        ink,
        14,
        s,
        p=0.82,
        caps=(0, 1),
    )
    # Four fingers, slightly curled toward the palm.
    for f, (y, tip) in enumerate([(-0.092, 1.768), (-0.03, 1.785), (0.032, 1.778), (0.091, 1.75)]):
        loft(
            [
                (1.672, 0.045, 0.034, s * 0.036, y, black),
                (1.715, 0.05, 0.036, s * 0.041, y, coal),
                (tip - 0.022, 0.044, 0.033, s * 0.062, y * 0.97, black),
                (tip, 0.022, 0.018, s * 0.077, y * 0.96, ink),
            ],
            hand,
            black,
            7,
            s,
            caps=(0, 1),
        )
    # Moulded guard over the knuckles
    loft(
        [
            (1.622, 0.012, 0.07, s * -0.066, 0.01, ink),
            (1.64, 0.022, 0.094, s * -0.062, 0.006, coal),
            (1.685, 0.022, 0.1, s * -0.044, 0.002, coal),
            (1.703, 0.01, 0.085, s * -0.03, 0, ink),
        ],
        hand,
        coal,
        8,
        s,
        p=0.6,
    )
    loft(
        [
            (1.515, 0.045, 0.045, 0.073 * s, -0.035),
            (1.56, 0.052, 0.054, 0.09 * s, -0.07, coal),
            (1.63, 0.045, 0.045, 0.108 * s, -0.1),
            (1.668, 0.018, 0.018, 0.112 * s, -0.107),
        ],
        hand,
        black,
        9,
        s,
    )

    # Reduce the radius under the shell, not at the knee. Stacks sit over the boot.
    x = s * 0.188
    leg = [(0.87, S + "Leg"), (1.30, S + "UpLeg"), (1.62, S + "UpLeg"), (1.88, "Hips")]
    profile = [
        (0.29, 0.168, 0.182, 0.032),
        (0.316, 0.19, 0.204, 0.031),
        (0.354, 0.193, 0.209, 0.029),
        (0.40, 0.19, 0.207, 0.029),
        (0.457, 0.184, 0.201, 0.028),
        (0.50, 0.188, 0.206, 0.026),
        (0.56, 0.199, 0.219, 0.024),
        (0.61, 0.197, 0.216, 0.021),
        (0.699, 0.183, 0.199, 0.017),
        (0.77, 0.184, 0.203, 0.012),
        (0.84, 0.19, 0.21, 0.008),
        (0.94, 0.199, 0.219, -0.015),
        (1.02, 0.186, 0.207, -0.026),
        (1.125, 0.202, 0.231, -0.032),
        (1.22, 0.19, 0.214, -0.013),
        (1.36, 0.204, 0.227, 0),
        (1.51, 0.213, 0.242, 0),
        (1.62, 0.211, 0.24, 0),
        (1.715, 0.196, 0.218, 0),
        (1.79, 0.176, 0.188, 0),
        (1.84, 0.143, 0.15, 0),
    ]
    start = len(V)
    loft([(z, 1.35 * r, 1.23 * d, x, y) for z, r, d, y in profile], leg, "ffffff", 26, fabric="pants", mirror=s, caps=(1, 0))
    # Make space at the inseam without changing the stance or moving the bindings.
    for i in range(start, len(V)):
        u, v, h = V[i]
        # Tilt the two broad stacks, fading out before the knee and cuff.
        if h < 0.94:
            h += (s * u - 0.188) * 0.12 * sin((h - 0.28) * 10) * min(1, (0.94 - h) * 6)
        if s * u < 0.10:
            u = s * (0.10 + (s * u - 0.10) * (0.48 + 0.42 * max(0, min(1, (h - 1.35) / 0.24))))
        V[i] = (u, v, h)
    # Bellows cargo pocket under a separate flap
    loft(
        [
            (1.235, 0.02, 0.118, s * 0.45, 0.005, ink),
            (1.262, 0.04, 0.138, s * 0.452, 0.005),
            (1.45, 0.043, 0.14, s * 0.456, 0.005),
            (1.47, 0.03, 0.138, s * 0.456, 0.005, ink),
        ],
        S + "UpLeg",
        coal,
        12,
        p=0.5,
    )
    loft(
        [
            (1.432, 0.036, 0.145, s * 0.468, 0.005, ink),
            (1.442, 0.044, 0.153, s * 0.468, 0.005, "4A4A4F"),
            (1.53, 0.038, 0.151, s * 0.462, 0.005, "4A4A4F"),
            (1.552, 0.02, 0.143, s * 0.455, 0.005, black),
        ],
        S + "UpLeg",
        coal,
        12,
        p=0.5,
    )

    foot = S + "Foot"
    loft(
        [
            (z, r, d, x, y, c)
            for z, r, d, y, c in [
                (0.012, 0.144, 0.329, -0.085, ink),
                (0.034, 0.156, 0.344, -0.085, ink),
                (0.061, 0.156, 0.344, -0.085, "A59E8C"),
                (0.081, 0.153, 0.338, -0.085, ice),
                (0.09, 0.15, 0.333, -0.085, ink),
                (0.136, 0.148, 0.32, -0.083, ice),
                (0.161, 0.144, 0.305, -0.078, ice),
                (0.19, 0.143, 0.266, -0.05, ice),
                (0.224, 0.14, 0.206, 0.003, ice),
                (0.30, 0.137, 0.173, 0.035, ice),
                (0.548, 0.131, 0.157, 0.038, black),
            ]
        ],
        foot,
        ice,
        24,
        p=0.70,
        island="boot",
        mirror=s,
    )
    # Lace detail is painted in the atlas.
    tongue = [
        (0.14, 0.083, 0.094, x, -0.297),
        (0.165, 0.086, 0.091, x, -0.261),
        (0.179, 0.086, 0.09, x, -0.251),
        (0.20, 0.085, 0.085, x, -0.222),
        (0.214, 0.084, 0.081, x, -0.208),
        (0.235, 0.081, 0.078, x, -0.182),
        (0.249, 0.078, 0.076, x, -0.167),
        (0.285, 0.072, 0.061, x, -0.128),
        (0.326, 0.065, 0.058, x, -0.113),
    ]
    loft(tongue, foot, ice, 20, p=0.69, island="tongue")
finish("Outerwear")
# Lined head, temples and neck fill the helmet. Cheeks sit above the neck gaiter.
H = "Head"
loft(
    [
        (3.025, 0.155, 0.162, 0, 0),
        (3.216, 0.188, 0.219, 0, -0.028),
        (3.278, 0.191, 0.247, 0, -0.039),
        (3.413, 0.204, 0.249, 0, -0.031),
        (3.558, 0.236, 0.254, 0, -0.004),
        (3.627, 0.235, 0.25, 0, 0),
    ],
    H,
    ink,
    32,
    caps=(0, 1),
)
loft(
    [
        (3.255, 0.143, 0.123, 0, -0.138),
        (3.332, 0.183, 0.151, 0, -0.146),
        (3.40, 0.191, 0.155, 0, -0.152),
        (3.47, 0.183, 0.137, 0, -0.151),
    ],
    H,
    knit,
    32,
    caps=(1, 0),
)
loft(
    [
        (3.412, 0.226, 0.256, 0, -0.009),
        (3.424, 0.239, 0.267, 0, -0.009, black),
        (3.446, 0.241, 0.268, 0, -0.009, black),
        (3.449, 0.241, 0.268, 0, -0.009, ice),
        (3.489, 0.243, 0.27, 0, -0.008, ice),
        (3.492, 0.243, 0.27, 0, -0.008, black),
        (3.53, 0.24, 0.268, 0, -0.008, black),
    ],
    H,
    ink,
    32,
)


def visor(scale, off, colors):
    start = len(V)
    for j, tint in enumerate(colors):
        for i in range(33):
            f = j / (len(colors) - 1)
            u = i / 16 - 1
            t = u * 1.19 * scale * (1 - 0.16 * (2 * f - 1) ** 6)
            V.append(
                (
                    (0.249 + off * 0.5) * sin(t),
                    -0.044 - (0.269 + off) * cos(t),
                    3.492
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
# Amber horizon, specular reflections supplied by the sky.
visor(
    1,
    0.019,
    [
        "884214",
        "C66F1F",
        "F39E36",
        "FFBE56",
        "B25F12",
        "D98016",
        "F7A32C",
        "FBB548",
        "DE8420",
        "AA5312",
        "6F3614",
    ],
)
finish("Amber", 0.35)

# Elliptical dome, a single shared pole and a rounded folded knit band.
n = 48
dome = []
for j in range(11):
    t = tau * j / 44
    dome.append((3.59 + 0.236 * sin(t), 0.241 * cos(t), 0.267 * cos(t), 0, -0.006))
loft(dome, H, "ffffff", n, island="knit")
F.pop()
pole = len(V)
V.append((0, -0.006, 3.826))
W.append({H: 1})
C.append("ffffff")
for i in range(n):
    F.append((pole - n + i, pole - n + (i + 1) % n, pole))
    uv_faces[F[-1]] = [((1266 + 340 * (i + k) / n) / 2048, 1 - 660 / 1024) for k in (0, 1, 0.5)]
loft(
    [
        (3.521, 0.231, 0.262, 0, -0.006),
        (3.528, 0.246, 0.273, 0, -0.006),
        (3.545, 0.251, 0.278, 0, -0.006),
        (3.608, 0.25, 0.277, 0, -0.006),
        (3.624, 0.246, 0.273, 0, -0.006),
        (3.631, 0.235, 0.261, 0, -0.006),
    ],
    H,
    "ffffff",
    n,
    island="knit",
    caps=(0, 0),
)
finish("Beanie")
b.export_scene.gltf(
    filepath=os.path.abspath(os.getenv("HUNTER_OUTPUT", "public/assets/rider/hunter-sage.glb")),
    export_animations=False,
    export_yup=True,
)
