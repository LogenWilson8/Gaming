# SEND IT · Alpine Print

A private comparison with the forest build. The course, camera, Hunter model, clothing, input, HUD, scoring, physics and tree contact are identical across the two versions. Both have the earlier 8% increase in mountain snow coverage.

## Riding views

The left column shows the forest build. The right shows Alpine Print. Open either image for the original capture size.

| View | Forest | Alpine Print |
|---|---|---|
| Mountain Run at 47 km/h | ![Carving through powder](before-turn.webp) | ![Curls behind the loaded edge](after-turn.webp) |
| Mountain Run start | ![Start in the forest build](before-run.webp) | ![Ink outlines and the warm horizon](after-run.webp) |
| Rail approach | ![Rail in the forest build](before-rail.webp) | ![Rail against the snow](after-rail.webp) |
| Alpine Park at 48 km/h | ![Original takeoff](before-jump.webp) | ![Blue jump lip and tracks](after-jump.webp) |
| Desktop High | ![Original mountain view](before-desktop.webp) | ![Alpine Print at desktop width](after-desktop.webp) |

Four touch Medium views at 844 × 390 and desktop High at 1280 × 720. The carve follows the real chase camera with matched steering, speed, edge and rider position. Its camera settles slightly differently between captures. The other four use fixed camera positions and matched rider states. These are game frames from Chromium.

## Rendering

Each material maps the existing sun and shadow lighting into a small set of inks. The mountains recede under a blue haze. The sky warms at the horizon. The game renders into a colour buffer and a depth-stencil texture so the board can still open a trench. One full-screen triangle draws depth contours, restrained hatching and paper grain. It replaces the previous post effects on High. The HUD stays in the DOM.

The existing particle draw uses a single 256 × 256 texture painted at startup. Two curls and two snow clods turn with the spray. Grooves on the snow use the existing strip geometry with fine edge marks that fade below pixel size. The forest keeps its instancing, distance profiles and tree colliders.

## Cost

The comparison alternated the two production bundles in Chromium on the same machine, using the fixed Mountain Run start on touch Medium at full render scale. The numbers are medians from 20 samples per build after warmup, with synchronous pixel readback. Draw and triangle counts show the observed range. The simulation used eight timed runs of 300 steps per side. Both sides finished at the same position.

| Test | Forest | Print |
|---|---:|---:|
| GPU query | 1,532.6 ms | 677.3 ms |
| Frame interval | 1,594.2 ms | 686.8 ms |
| Render and readback | 1,589.2 ms | 685.1 ms |
| Draw calls | 227–228 | 228–229 |
| Triangles | 476,510–476,512 | 476,511–476,513 |
| Simulation step | 0.388 ms | 0.396 ms |

SwiftShader ran the graphics commands on the CPU while other checks were running. GPU timer queries were valid with no disjoint or GL errors. Absolute frame times reflect this host. The single additional triangle is the finishing pass. The new target trades hardware multisampling for fine ink edges, which may shimmer on thin branches at low resolution.

## Verification and rollback

The production build and the physics, terrain, rail, snowball, impact and Alpine labs passed. Impact and Alpine ran with touch both off and on. Each map matched all 6,050 touch and 9,900 desktop forest trunks, with 32 direct stops and 32 clean passes combined. The browser test selected Alpine Park through the menu, tapped RIDE in portrait, rotated to 844 × 390 and verified movement with no GL error.

Real device testing remains open. On an iPhone, try Auto and Medium on the same turn, then check a long run for sustained 60 FPS, touch latency, forest shimmer, track edges, branch transitions and visibility past the powder.

The forest snapshot is tree `943e0afbbfd42cf34e1d62d6476b2c55efc57cb5` on top of `e140e005caec1107b4eae7acc4b799095b9e5957`. The original forest playtest is separate. The live rollback point is `edbe909084d44713b18e0430b97e1956c6631bda`. This branch is an isolated comparison. Keep #137 on hold.
