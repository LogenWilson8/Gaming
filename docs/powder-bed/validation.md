# Loose snow bed: checks

Before is live 56c43ef (`index-BNPXNvXG.js`). After is this change on top of it (`index-Ds2A0NwE.js`, sha256 `b8a997a85942e5165bd7ff1a9ad92bf961075544fcf2131430fca55d3ead604e`). Chromium emulation with software rendering (no GPU), Medium graphics, same rider position and random seed.

- Pictures: `phone-*` (844×390) and `desktop-*` (1280×720), live on the left and this change on the right, on both trails. `outside-after.jpg` looks at the board, the trench and the snowball from outside the game camera. They were taken one build earlier. The only later change is the stencil line below, and 12 desktop views retaken before and after it (Medium and High) show the same snow.
- Raw logs: `labs.txt` and `browser.txt`.
- Movement: 164 rides, 34,040 frames, both trails, phone and desktop, Cinematic and Steady. Position, heading, speed, state and camera are identical to live in every frame.
- Labs: 1,516 checks passed, 24 of them new (`snowball:lab` section 10). Browser play with real key and touch events on Alpine Park: 62 of 62 each.
- Long scripted rides (2,400 frames; phone on both trails, desktop on Alpine Park): no slice laid and no ball shown off the snow, no page errors. After a restart only the hole around the standing board is drawn (6 slices).

## Cost at Medium

- Draw calls: +2, or +3 in one view (Mountain Run edge, phone). Triangles: up to about +3,500. No new pass, light or particle pool.
- The ground is one layer, raised once at load, so nothing is drawn twice. Its shader does one more texture read.
- Geometry sent to the GPU per frame on phone: 14.7 to 15.4 KB (Alpine Park), 23.9 to 24.4 KB (Mountain Run).
- Share of a phone picture covered by the track: snowball 6.7 to 7.3%, carve 0.6 to 1.6%, skid 1.7 to 2.6%.
- Script time per frame on phone, run alone in turn: p50 1.3 and 1.3 ms on live, 1.7 and 1.4 ms here; p95 2.1 and 2.0 ms on live, 2.5 and 2.1 ms here.
- Found and fixed: desktop copied the stencil out of the antialiased picture every frame, which stalled the software GPU for about 2 s, 34 times in 2,400 frames. Nothing reads that copy, so it is switched off (`resolveStencilBuffer: false`). Now 0 stalls, p99 level with live. Phone Medium does not use that buffer.

## Flicker

Pixels that jump while the lens moves 4 mm a step over 8 steps (carve / skid / ball), one build earlier:

| View | Live | This change |
| --- | --- | --- |
| Phone, Alpine Park | 120 / 174 / 26 | 202 / 87 / 66 |
| Phone, Mountain Run | 266 / 223 / 64 | 247 / 152 / 48 |
| Desktop High, Mountain Run | 505 / 507 / 112 | 409 / 208 / 536 |

The snowball on desktop High is the one view that is clearly higher.

## Limits

- No iPhone, no Safari and no GPU timing. This does not show a frame rate.
- Looks only. The snow does not slow the rider or hold them up. The board rides at the same height as before.
