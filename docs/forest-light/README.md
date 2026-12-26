# SEND IT · Alpine forest

Compare the first playtest on PR #137 (`e140e005caec1107b4eae7acc4b799095b9e5957`) with the forest revision. Launch either game independently. No gameplay settings or saves are imported from the live site.

| View | First playtest | Forest |
|---|---|---|
| Chase camera, 47 km/h | ![Previous Chase camera, 47 km/h](before-turn.webp) | ![Forest Chase camera, 47 km/h](after-turn.webp) |
| Mountain Run | ![Previous Mountain Run](before-run.webp) | ![Forest Mountain Run](after-run.webp) |
| Rail approach | ![Previous Rail approach](before-rail.webp) | ![Forest Rail approach](after-rail.webp) |
| Alpine Park | ![Previous Alpine Park](before-jump.webp) | ![Forest Alpine Park](after-jump.webp) |
| Desktop High | ![Previous Desktop High](before-desktop.webp) | ![Forest Desktop High](after-desktop.webp) |

The first four pairs use landscape touch Medium at 844 × 390. Desktop High is 1280 × 720. The turn uses the regular chase camera and identical simulated inputs, with matched position, edge and speed. The camera settles within 5 cm. Fixed views use matching cameras, poses and seeded randomness. They precede the final contact and moving-spray adjustments, neither of which runs in those paused shots. The turn uses the final production build.

## How it works

- Both trails get fuller snow-loaded conifers, blue canopy shadows following the slope and a warmer horizon. Distant trees use crossed cutouts and switch to full branches in nearby batches. The single-channel 1024 × 2048 shadow map is built at load.
- Every side and outer trunk shares its rendered eight-sided outline with the collision mesh. Only trunks block the board. The six existing breakable glade trees retain their own rules. Carve spray uses the existing particle pool. Snow relief, track shading and heaped edges are visual.
- The landing, rail, slope and mountain collision surfaces, inputs, HUD and scoring rules are unchanged. The previous increase of about 8% in visible mountain snow coverage remains in place.

## Measured on Chromium with ANGLE SwiftShader

| Test | First playtest | Forest |
|---|---:|---:|
| GPU query | 1,880.8 ms | 2,046.7 ms |
| Frame interval | 1,891.0 ms | 2,066.7 ms |
| Render and readback | 1,889.4 ms | 2,064.4 ms |
| Draw calls | 174–175 | 227–228 |
| Triangles | 756,646–756,648 | 476,510–476,512 |
| Simulation step | 0.327 ms | 0.397 ms |

Medians at the Mountain Run start, touch Medium, fixed 844 × 390 and 1.0 render scale. Four alternating batches of five timed frames per build, dropping two warmups per batch. Each draw includes synchronous pixel readback. All GPU timer queries were non-disjoint with WebGL error zero. Simulation times come from eight warmed 300-step runs per build, rendering paused, with identical endpoints. This is CPU software rendering in a shared cloud environment. It measures relative cost in this scene only. It cannot establish phone frame rate or GPU headroom.

## Verification

- Production TypeScript and Vite build, physics, terrain, rail, snowball, impact and Alpine labs. Impact and Alpine ran on both touch and desktop terrain.
- Per map, the impact lab matched 6,050 touch trunks and 9,900 desktop trunks to the visible mesh vertices and triangle indices. Across both maps and tiers, 32 central hits at 12 or 22 m/s stopped, and 32 adjacent passes cleared. Both rock sweeps recovered within 4.70 seconds.
- Chromium menu to Alpine Park to RIDE in portrait, rotate to landscape and move downhill. Mountain Run and Alpine Park both ran through RIDE. Check the same paths, contact recovery, warmth, foliage transitions, sustained frame rate and touch response on iPhone. No real device was available here.

Keep PR #137 on hold. The live rollback is `edbe909084d44713b18e0430b97e1956c6631bda`. The previous private playtest remains independently playable.
