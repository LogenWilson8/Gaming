# Gear looks: evidence

- Base and rollback: live b43506786835b05c4c6f5214dfbba911f9f55fd8 (`index-CKfmdEZ2.js`). This change: `index-MU5QkC19.js`, sha256 `ea343d5867567060a406366f80c100af340c10fa97965f1a76b825e65352fd77`. Every browser result uses these two normal builds.
- Only looks changed. No physics, pose, camera, control, scoring, coin, sound, menu, saved data or 3D model file changed, and there is no new package, asset or request. Nothing in the game can put the new gear on yet.

## Starters are untouched

| What | Result |
| --- | --- |
| Clothes color, roughness and weave, both board textures, all painted model points and rider materials, against live | byte for byte the same (74 values) |
| The same after wearing every other outfit and board | byte for byte the same |
| 12 matched pictures against live: phone, desktop and close-up, front and back, regular and switch, both trails | every pixel the same |
| 6,400 frames (8 rides, both trails, touch and keys) against live | 0 differences in play, camera, scene, powder, sound, text, shared random numbers and 196 drawn pictures |

## New gear changes looks only

| What | Result |
| --- | --- |
| 3,200 frames in Night Lap + Contour (Mountain Run) and Rust Belt + Last Light (Alpine Park) against live | 0 differences in play, camera, scene, sound, text and random numbers. The pictures differ, and the recolored model is seen once, in the first frame of each run |
| Two whole runs in new gear, touch and keys | same time, top speed, score, final position and coins as live |
| Draws, triangles, textures, shapes and shader programs on one frame, 5 looks | the same for every look (105 draws, 32 textures, 40 programs) |
| 60 gear changes, each drawn | no graphics texture, buffer or program made or lost; scratch canvases all freed; memory 77.2 to 77.4 MB |
| Each fallback rider, and no rider model at all | outfits ignored, boards work, no errors |
| Helmet or beanie, before and after changing outfit | stays as chosen, and both wear the outfit |
| `npm run gear:lab` | 17 of 17. It also caught 8 of 8 deliberately broken copies |

## Cost

| Median time, 8 runs | This computer | Slowed 4 times |
| --- | --- | --- |
| Clothes at load, live | 136 ms | 486 ms |
| Clothes at load, this change | 102 ms | 500 ms |
| Change outfit | 42 to 52 ms | 195 to 210 ms |
| Change to a map board | 28 ms | 131 ms |
| Change to the starter board | 1 ms | 5 ms |

- The load difference between the two builds is noise: the same drawing runs in both. Nothing is drawn per frame.
- Texture memory is unchanged, because gear is repainted into the textures already there. The first outfit change keeps one 0.1 MB copy of the starter's painted colors. A change uses about 8 MB for a moment.
- The script grows by 4.8 kB, 2.1 kB compressed.
- Frame times on the same ride, taking turns: game code 1.10 ms median and 2.0 ms at 99% on live and on this change, 2.1 ms in new gear. With drawing on the software renderer the medians are 312, 315 and 315 ms. That renderer is far too slow to stand for a phone; the same draws, programs and texture sizes are the better evidence.

## Pictures

- `before.jpg`: live. `close-ups.jpg`: every look, front and back, regular and switch. Only the gear changes within a column.
- `phone.jpg` (844×390, Alpine Park, helmet) and `desktop.jpg` (1280×720, Mountain Run, beanie): the real riding camera. "Front" looks back at the rider with the camera drag.
- `boards.jpg`: topsheet and base of each board, as seen from above.

## Limits

- Browser emulation only. Not tested on a real iPhone, in Safari or on a real graphics chip.
- "Slowed 4 times" is a browser setting, not a phone.
- The starter board's small wordmark reads backwards on live. It was left alone because the starter must not change. The two new boards read the right way round.
