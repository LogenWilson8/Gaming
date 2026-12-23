# C1 rail and box shots: evidence

- Base: live 6a54f66dd7a3d53cc8f4dea3f2f7cf7bef7fcbaf (`index-BTblCDhe.js`), also the rollback. This change: `index-B3tAa3nl.js`, sha256 `52b4e9810e330865c864e9d657a7258a52360eb4dacd56d212c4eedc1cac66a7`. Every browser check below ran on that file.
- Scope: `src/camera/chaseCamera.ts` (`frameSlide`), its numbers in `src/config/tuning.ts` (`SLIDE`), one read-only getter in `src/rider/rider.ts` (`grindRail`), 100 checks in `scripts/rail-lab.ts` (section 25), and docs. No catch, movement, scoring, input, snow or HUD code changed.
- Pictures: live on the left, this change on the right. Same ride, keys, random seed and frame, Medium, software GPU. Rows: five frames before the exit and ten frames after it, for a straight, a flip, an angled and a spin catch. Phone is 844×390 touch emulation, desktop 1280×720.

## The shots (Cinematic only)

- Rail: from the catch the lens glides out beside the rail, up to 1.6 m asked for, about 1.2 m reached on a normal rail. It stays behind the rider. The rider moves about 5% of the screen off centre and a little higher, so the board, the rail and its exit show.
- Box: about 1.1 m further back, 0.75 m higher and 2° wider, over the deck and the line ahead.
- Every part is a critically damped glide, in and out. It takes the side the lens is already on, else the chest side, unless something stands there. No catch, no change.

## Checks

| Check | Result |
| --- | --- |
| Build, TypeScript | Passed |
| Nine lab runs | 1,657 passed, 0 failed (100 new in `rail:lab` section 25). `camera-lab`: 0 blocked frames |
| Rail and box rides against live | 126 rides, 22,040 frames, in each of phone and desktop, Cinematic and Steady. 104 rides catch; the other 22 are planned misses. Position, speed, rotation, state, score and place on the rail are equal on every frame |
| Steady camera on those rides | Position, rotation and lens equal live on every frame |
| Cinematic camera on those rides | Equal to live on every frame before a catch and on every miss |
| Wider rides (snowballs, trees, jumps, pipe, glades) | 164 rides, 34,040 frames, both cameras: gameplay and camera equal live on every frame |
| Real touch and real keys | 96 of 96: JUMP onto a rail and a box, exit off the end, pops to each side, a camera drag on the rail, a pop during the drag, menu and Restart run |

The 126 rides use key presses only, on 11 of the 15 rails and boxes over both trails: straight, from the left, from the right, spinning, front flip and back flip catches, pops to each side, near misses on both sides, a camera drag and a restart. Three of them have no flip ride: a shorter search for a flip that catches found none there. The other three rails and boxes on Mountain Run and the second half of Alpine Park's joined box were not ridden on their own.

## Framing, on 82 of the rides with a catch (phone size; drags and restarts left out)

| | Rail, live | Rail, now | Box, live | Box, now |
| --- | --- | --- | --- | --- |
| Most the lens is off the rail line | 11° | 22° | 11° | 11° |
| Frames with the rider or the exit hidden, or the exit out of the picture | 0 | 0 | 0 | 0 |
| Lowest point of the boots (-1 is the bottom edge) | -1.13 | -0.90 | -1.10 | -0.88 |
| Rider from the centre (1 is the edge) | 0.01 | 0.11 | 0.01 | 0.03 |
| Fastest turn of the view per frame | 1.84° | 1.73° | 1.85° | 1.52° |
| Most zoom per frame | 0.51° | 0.51° | 0.24° | 0.26° |

- The nearest and farthest camera distance settings (33 rides each) also keep the rider and the exit in clear view, with the lens at most 24° off the line. The lens was never inside a glade tree.
- After the exit the shot is about 75 cm from live at 0.5 s, 26 cm at 1 s and 8 cm at 1.5 s.
- `camera-traces.csv` in the review packet has the lens frame by frame for eight of the rides.

## Budget at Medium, phone size

| Grind frames | Draws, mean / most | Triangles, mean | Camera script per frame |
| --- | --- | --- | --- |
| Alpine Park, live | 102 / 122 | 727,324 | 5.0 µs |
| Alpine Park, now | 102 / 122 | 727,326 | 5.5 µs |
| Mountain Run, live | 155 / 182 | 736,579 | 5.5 µs |
| Mountain Run, now | 155 / 182 | 736,589 | 5.5 µs |

Just after an exit the view covers slightly different scenery, up to 5 draws more or 1 fewer in the pictures. No material, texture or pass is added, nothing is allocated per frame, and the script is 0.6 KB larger zipped.

## Limits

- Frame time was not measured on a graphics card or a phone. This machine has no GPU, and its frame rate says nothing about a phone. The draw, triangle and script numbers above are the only cost evidence.
- No iPhone, no Safari. How the sweep feels in the hand needs a real ride.
- A rail or box lasts about one second at normal speed, so the full rail sweep is reached only near the exit. A quick pop shows only part of it.
