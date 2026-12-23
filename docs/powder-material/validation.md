# Powder as material: checks

Before is live 6255fd3 (`index-Ce2CdCUU.js`). After is this change on top of it (`index-BNPXNvXG.js`, sha256 `d8c7fec0cf46728c58165184697454b7e31f4a2e907c6cb25c1069047c7dea28`). Chromium emulation with software rendering (no GPU), Medium graphics, same rider position and random seed.

- Pictures: `phone-*` (844×390) and `desktop-*` (1280×720), live on the left and this change on the right, on both trails: snowball filling up, snowball later, snowball steered, carve, skid. `tracks-after.jpg` looks back at the snowball furrow, a carve and a skid from outside the game camera. Snow lumps left of the rider in some live pictures are from earlier takes: live does not clear them on restart, this change does.
- Raw logs: `labs.txt` and `browser.txt`.
- Movement: 164 rides, 34,040 frames, both trails, phone and desktop, Cinematic and Steady. Position, heading, speed, state and camera are identical to live in every frame.
- Labs: 1,492 checks passed, 14 of them new (`snowball:lab` section 9). Browser play with real key and touch events on Alpine Park: 62 of 62 each.
- Long scripted rides from the gate on both trails (2,400 frames each, up to 433 m on Alpine Park and 245 m on Mountain Run): no slice laid and no ball shown off the snow, no track after a restart, no page errors. The Mountain Run pipe is covered by the replays, not by these rides.

## Cost at Medium

- Draw calls: -3 to +1 over 72 matched views. Triangles: -18,900 to +4,600.
- Geometry sent to the GPU per frame on phone: 53 to 15 KB (Alpine Park) and 51 to 24 KB (Mountain Run). On desktop about half of live. Only new slices are sent.
- Track storage on touch: 0.6 MB, fixed. No new texture, pass, light or particle pool.
- Particles on phone (measured one build earlier, only the track's depth offset changed since): same pool, same shader and the same number of grains in all 36 scenarios. The rolling ball covers 16 to 22% fewer particle pixels in the plain ball ride. Part of the drop in other scenarios is restart clearing old snow.
- New pixel work: the track does two texture reads and covers 0.7% (carve), 1.7% (skid) and 6.7% (snowball) of a phone picture. The ball does six reads while it is rolling.
- Script time is level with live within the noise of this machine. The ball rebuilds its 1,352 points each frame while it rolls.
- Allocation: none added while carving. A wide track (skid, body, ball) casts two rays a frame, and Rapier returns a small object for each hit.

## Limits

- No iPhone, no Safari and no GPU timing. This does not show a frame rate. Watch the moment the ball fills the screen.
- Straight behind the rider a carve shows only the last few metres, so its groove is a smaller change than the snowball and the skid.
- The snow surface itself is not dug out: the groove is shaded and the banks are real relief.
- On desktop High, ambient occlusion darkens one side of small loose lumps.
