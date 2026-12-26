import bpy, os
from math import sin, cos, copysign, tau, exp, sqrt
from mathutils.bvhtree import BVHTree

# Print beta is built separately. The regular Hunter export stays byte-for-byte
# on its original geometry path. Never overwrite the starter with a variant.
illustrated = os.getenv("HUNTER_VARIANT") == "print"
if illustrated and not os.getenv("HUNTER_OUTPUT", "").endswith("/hunter-print.glb"):
    raise ValueError("The print variant needs a separate hunter-print.glb output")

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
sage = "7B8F77"
deep = "566855"
band = "35453D"
oat = "D6CAAE"
gaiter = "5C6059"
black = "3E3F44"
coal = "54555B"
ink = "1E1F22"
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
    "pants": (1252, 12, 780, 608, 0.27, 1.84),
    "boot": (12, 646, 690, 354, 0.012, 0.548),
    "tongue": (724, 646, 176, 354, 0.14, 0.326),
    "hood": (912, 646, 338, 354, 2.58, 3.22),
    "knit": (1264, 646, 340, 354, 3.515, 3.88),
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
        if illustrated:
            # Soft volume comes from the clothing, preserving the skeleton,
            # stance, hand contact points and all original joint weights.
            if fabric == "shell":
                waist = exp(-(((z - 2.17) / 0.13) ** 2))
                flare = max(0, (2.08 - z) / 0.4)
                x *= 1.12 - 0.09 * waist + 0.15 * flare
                y *= 1.14 - 0.09 * waist + 0.13 * flare
            elif fabric == "sleeve":
                bell = exp(-(((z - 0.82) / 0.15) ** 2))
                x *= 1.11 + 0.23 * bell
                y *= 1.11 + 0.23 * bell
            elif fabric == "pants":
                bag = exp(-(((z - 1.05) / 0.50) ** 2))
                x *= 1.06 + 0.10 * bag
                y *= 1.05 + 0.12 * bag
            elif island == "layer":
                x, y = x * 1.24, y * 1.24
            elif island == "hood":
                x, y, d = x * 1.12, y * 1.18, d + 0.044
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
                if illustrated:
                    amp *= 1.6
                    if fabric == "shell":
                        h -= 0.16 * skirt * (0.75 - 0.25 * cos(t) + 0.14 * sin(3 * t))
                        amp += 0.014 * skirt
                    if fabric == "sleeve":
                        h += 0.02 * sin(2 * t) * exp(-(((z - 0.82) / 0.2) ** 2))
                wave = sin(phase) + 0.29 * cos(t * 5 + z * 14)
                u += (u - c) * amp * wave
                v += (v - d) * amp * wave
                h += amp * 0.30 * sin(2 * t + z * 9)
                dye = shade(dye, 1 + amp * wave * 1.85)
            V.append((u, v, h) if not arm else (arm * h, v, 3 - arm * u))
            W.append(weights(key, z))
            if (fabric == "shell" or island == "layer") and z < 2.06:
                # Carry the hem over the lifted thigh while the seat stays on the pelvis.
                leg = "LeftUpLeg" if u > 0 else "RightUpLeg"
                share = min(1, (2.06 - z) / 0.33) * (0.45 + 0.34 * cos(t))
                W[-1] = {"Hips": 1 - share, leg: share}
            C.append(dye)
            k = start + j * n + i
            l = start + j * n + (i + 1) % n
            if j:
                F.append((k - n, l - n, l, k))
                if island in islands:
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
    (1.685, 0.476, 0.350, 0, 0.012),
    (1.725, 0.484, 0.362, 0, 0.012),
    (1.765, 0.482, 0.362, 0, 0.012),
    (1.80, 0.516, 0.392, 0, 0.012),
    (1.89, 0.522, 0.396, 0, 0.012),
    (2.03, 0.494, 0.366, 0, 0.010),
    (2.16, 0.468, 0.345, 0, 0.009),
    (2.24, 0.460, 0.338, 0, 0.010),
    (2.31, 0.463, 0.338, 0, 0.012),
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

# Fleece layer showing under the jacket at the sides and back. It follows the thighs with the same weights as the hem.
start = len(V)
loft(
    [
        (1.59, 0.452, 0.330, 0, 0.012, "A89D84"),
        (1.602, 0.466, 0.344, 0, 0.012, oat),
        (1.70, 0.462, 0.340, 0, 0.012, "A89D84"),
    ],
    body,
    oat,
    n=32,
    p=0.85,
    island="layer",
    caps=(0, 0),
)
# Tuck the front up inside the jacket, clear of the quads.
for i in range(start, len(V)):
    x, y, z = V[i]
    V[i] = (x, y, z + 0.09 * max(0, 0.012 - y) / 0.35)

if illustrated:
    # A bound sash with an offset knot and tapered ends, weighted to the
    # coat. Vertex dyes use the unprinted atlas margin like the cargo flaps.
    loft([(2.078, 0.546, 0.412, 0, 0.009, "502C26"),
          (2.098, 0.553, 0.418, 0, 0.009, "AD4730"),
          (2.144, 0.535, 0.405, 0, 0.009, "CC6040"),
          (2.161, 0.53, 0.40, 0, 0.009, "853724"),
          (2.19, 0.522, 0.392, 0, 0.009, "BC5332"),
          (2.222, 0.512, 0.384, 0, 0.009, "D1764E"),
          (2.235, 0.504, 0.378, 0, 0.009, "512B20")],
         body, "B84D32", 40, p=0.85, fold=0.008)
    for side in (-1, 1):
        end = 1.77 if side == 1 else 1.85
        loft([(end, 0.069, 0.027, side * 0.195, 0.55, "653127"),
              (end + 0.025, 0.076, 0.03, side * 0.18, 0.548, "BE5A35"),
              (2.035, 0.068, 0.036, side * 0.098, 0.49, "C85838"),
              (2.15, 0.055, 0.047, 0.0, 0.452, "7C3224")],
             body, "AC452C", 12, p=0.7, fold=0.009)
    loft([(2.052, 0.05, 0.025, 0, 0.49), (2.11, 0.124, 0.084, 0, 0.47),
          (2.166, 0.108, 0.082, -0.016, 0.46, "DB7951"),
          (2.224, 0.068, 0.043, -0.018, 0.435)],
         body, "AD432A", 14, fold=0.02)

# Broad, low hood. Let the middle hang lower than the side gathers.
start = len(V)
loft(
    [
        (2.60, 0.148, 0.055, 0, 0.372),
        (2.632, 0.248, 0.09, 0, 0.376),
        (2.70, 0.346, 0.122, 0, 0.356),
        (2.80, 0.391, 0.145, 0, 0.332),
        (2.94, 0.402, 0.166, 0, 0.291),
        (3.07, 0.38, 0.185, 0, 0.244),
        (3.172, 0.343, 0.188, 0, 0.2),
        (3.212, 0.322, 0.178, 0, 0.174),
        (3.216, 0.297, 0.156, 0, 0.158, "B0B0B0"),
        (3.165, 0.268, 0.14, 0, 0.15, "505050"),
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
    "AB432C" if illustrated else sage,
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
            (0.52, 0.186, 0.010, 0.059, sage),
            (0.56, 0.187, 0.008, 0.063, sage),
            (0.68, 0.183, -0.002, 0.072, sage),
            (0.82, 0.182, -0.009, 0.087, sage),
            (0.925, 0.188, -0.015, 0.100, sage),
            (0.99, 0.201, -0.011, 0.106, sage),
            (1.055, 0.183, -0.002, 0.094, sage),
            (1.13, 0.191, 0.009, 0.074, sage),
            (1.23, 0.178, 0.018, 0.058, sage),
            (1.29, 0.186, 0.032, 0.048, sage),
            (1.322, 0.176, 0.030, 0.045, sage),
            (1.338, 0.146, 0.026, 0.043, sage),
            (1.41, 0.143, 0.022, 0.04, deep),
            (1.43, 0.126, 0.02, 0.04, band),
        ]
    ]
    if illustrated:
        # Sleeve edge at the elbow, with a visible short overhang.
        sleeve.insert(12, (0.875, 0.201, 0.206, -0.009 * s, 0.097, sage))
        sleeve.insert(13, (0.882, 0.167, 0.171, -0.009 * s, 0.097, sage))
    loft(sleeve, arm, "ffffff", n=24, arm=s, fabric="sleeve", mirror=s, caps=(0, 1))

    # Gauntlet cuff, strap and a flatter palm. The palm side and the reach match the old
    # mitten, so grabs and hand plants meet the board and the snow at the same place.
    glove = len(V)
    hand = S + "Hand"
    loft(
        [
            (z, r, d, s * u, y, c)
            for z, r, d, u, y, c in [
                (1.34, 0.103, 0.092, 0.02, 0.046, ink),
                (1.432, 0.137, 0.124, 0.02, 0.042, ink),
                (1.446, 0.143, 0.129, 0.02, 0.040, oat),
                (1.52, 0.139, 0.121, 0.02, 0.032, oat),
                (1.566, 0.128, 0.114, 0.024, 0.027, oat),
                (1.582, 0.114, 0.108, 0.031, 0.024, ink),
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
            (1.606, 0.012, 0.07, s * -0.07, 0.012, deep),
            (1.624, 0.024, 0.098, s * -0.064, 0.008, sage),
            (1.685, 0.024, 0.104, s * -0.045, 0.002, sage),
            (1.706, 0.01, 0.085, s * -0.03, 0, deep),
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

    if illustrated:
        for i in range(glove, len(V)):
            C[i] = {black: "895836", coal: "A16A41", ink: "372D27", oat: "BE5632", sage: "624329"}.get(C[i], C[i])
    # Reduce the radius under the shell, not at the knee. Stacks sit over the boot.
    x = s * 0.188
    leg = [(0.87, S + "Leg"), (1.30, S + "UpLeg"), (1.62, S + "UpLeg"), (1.88, "Hips")]
    profile = [
        (0.27, 0.176, 0.194, 0.034),
        (0.298, 0.202, 0.222, 0.033),
        (0.336, 0.206, 0.228, 0.031),
        (0.385, 0.203, 0.224, 0.030),
        (0.44, 0.189, 0.212, 0.031),
        (0.49, 0.189, 0.213, 0.029),
        (0.55, 0.203, 0.225, 0.025),
        (0.60, 0.197, 0.219, 0.024),
        (0.665, 0.178, 0.209, 0.022),
        (0.75, 0.178, 0.204, 0.014),
        (0.84, 0.182, 0.199, 0.006),
        (0.925, 0.193, 0.216, -0.018),
        (1.02, 0.199, 0.231, -0.040),
        (1.125, 0.207, 0.243, -0.044),
        (1.22, 0.193, 0.217, -0.015),
        (1.36, 0.207, 0.230, 0),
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
        # Let the cloth blouse out behind, clear of the boot shaft when the ankle flexes.
        v += 0.072 * exp(-(((h - 0.54) / 0.12) ** 2)) * max(0, (v - 0.02) / 0.24)
        if s * u < 0.10:
            u = s * (0.10 + (s * u - 0.10) * (0.48 + 0.42 * max(0, min(1, (h - 1.35) / 0.24))))
        V[i] = (u, v, h)
    # Bellows cargo pocket under a separate flap
    loft(
        [
            (1.21, 0.02, 0.122, s * 0.455, 0.005, band),
            (1.238, 0.046, 0.146, s * 0.458, 0.005),
            (1.45, 0.049, 0.148, s * 0.462, 0.005),
            (1.47, 0.03, 0.142, s * 0.46, 0.005, band),
        ],
        S + "UpLeg",
        "3E4149" if illustrated else sage,
        12,
        p=0.5,
    )
    loft(
        [
            (1.422, 0.038, 0.151, s * 0.472, 0.005, ink),
            (1.434, 0.048, 0.160, s * 0.472, 0.005, black),
            (1.53, 0.042, 0.157, s * 0.465, 0.005, black),
            (1.552, 0.02, 0.147, s * 0.457, 0.005, ink),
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
        (3.025, 0.165, 0.172, 0, 0, gaiter),
        (3.175, 0.203, 0.234, 0, -0.026, gaiter),
        (3.30, 0.206, 0.257, 0, -0.036, gaiter),
        (3.313, 0.199, 0.25, 0, -0.037),
        (3.413, 0.204, 0.249, 0, -0.031),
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
        (3.424, 0.241, 0.269, 0, -0.009, ink),
        (3.440, 0.243, 0.270, 0, -0.009, ink),
        (3.443, 0.243, 0.270, 0, -0.009, sage),
        (3.496, 0.245, 0.272, 0, -0.008, sage),
        (3.499, 0.245, 0.272, 0, -0.008, ink),
        (3.53, 0.24, 0.268, 0, -0.008, ink),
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
    # A little slack: the crown stands up and leans back.
    dome.append((3.59 + 0.288 * sin(t), 0.243 * cos(t) ** 0.88, 0.269 * cos(t) ** 0.88, 0, -0.006 + 0.052 * sin(t) ** 2))
loft(dome, H, "ffffff", n, island="knit")
F.pop()
pole = len(V)
V.append((0, 0.046, 3.878))
W.append({H: 1})
C.append("ffffff")
for i in range(n):
    F.append((pole - n + i, pole - n + (i + 1) % n, pole))
    uv_faces[F[-1]] = [((1266 + 340 * (i + k) / n) / 2048, 1 - 660 / 1024) for k in (0, 1, 0.5)]
loft(
    [
        (3.517, 0.231, 0.262, 0, -0.006),
        (3.524, 0.251, 0.278, 0, -0.006),
        (3.542, 0.262, 0.288, 0, -0.006),
        (3.622, 0.263, 0.289, 0, -0.004),
        (3.653, 0.236, 0.262, 0, -0.002),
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
