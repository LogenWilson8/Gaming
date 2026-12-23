# V1 braking powder cloud: evidence

- Base: live 072f57965cbebd0077d224e89a2ba74f9f15ab09 (`index-CYfdxjxq.js`), also the rollback. This change: `index-BTblCDhe.js`, sha256 `331ec71970700990c96ab43630d1dc0cfacd4d3766a4ed388242b8a9049794e4`.
- Scope: `src/fx/snowTrail.ts`, `src/fx/wipeoutSnow.ts`, one hook in `src/main.ts`, new checks in `scripts/snowball-lab.ts`, and docs. No rider, physics, camera, control, terrain or trench file changed.
- Pictures: live on the left, this change on the right. Same spot, speed, keys, random seed and frame, Medium, software GPU. Rows: groomed full brake, deep powder full brake (0.6 s and 1 s in), deep powder skid turn. Phone is 844×390 touch emulation, desktop 1280×720. `close.jpg` is phone size, enlarged. In all 48 matched views the rider's position, speed, slip and snow depth are the same as live.

## Checks

| Check | Result |
| --- | --- |
| Build, TypeScript | Passed |
| Nine lab runs | 1,557 passed, 0 failed (13 new in `snowball:lab` section 8) |
| Rides against live | 164 rides, 34,040 frames, both trails, phone and desktop, both cameras: position, heading, speed, state and camera all equal |
| Snow contact | 40,560 frames with the brake held, pumped or mixed with jumps on snow, kickers, rails, boxes, the pipe and the quarterpipe. 0 clouds started in the air, on metal or in a fall, 0 in a hill bomb, 0 after letting go |
| Browser play | Real touch and key events on Alpine Park (snowball, handsprings, trees, box bail, big air, landings, restart): 62 of 62 each |

A rock ride was not scripted. Rocks use the same `snowContact` gate, which `impact:lab` covers.

## Budget at Medium

- Draw calls and triangles: no new draw. 42 of 48 views are equal. Six differ by one draw of two triangles, up or down. That fits the rider's breath, a small sprite that starts at a random time: in the one checked, every mesh drawn was the same.
- Grains in the air, most at once: phone 360 of 360 before and after, desktop 896 before and 867 now, of 1,600. The pools are the same size. No puff is cut off while it shows.
- Powder pixels per frame, in screens, mean / 95th percentile (counts overlap, before the depth test):

| Ride | Phone live | Phone now | Desktop live | Desktop now |
| --- | --- | --- | --- | --- |
| Groomed, full brake | 2.49 / 11.80 | 2.19 / 9.81 | 2.75 / 11.44 | 2.69 / 10.05 |
| Deep, full brake | 5.73 / 22.57 | 5.68 / 19.76 | 6.17 / 20.73 | 6.16 / 17.55 |
| Deep, skid turn | 0.49 / 1.88 | 0.78 / 3.02 | 10.14 / 23.52 | 9.45 / 21.39 |
| Deep, full brake from 24 m/s | 0.98 / 1.99 | 1.11 / 1.87 | 1.22 / 2.46 | 1.57 / 2.60 |

The phone skid turn and the fast desktop brake shade about a third of a screen more on average, the rest are level or lower. A puff pixel also costs one texture read, which mist did not have.

- One 128×128 texture (64 KB) is drawn in code at load. The script is 2 KB larger zipped. Nothing is allocated per frame.

## Frame time on a real graphics card

AMD Radeon RX 6700 XT, live site with this change's code swapped in, 17 m/s full brake in deep powder, run live, new, new, live. Real time rides, not matched frame by frame. This is not a phone.

| View | Build | p50 | p95 | p99 | Longest (ms) |
| --- | --- | --- | --- | --- | --- |
| Phone size, Medium | Live | 7.6, 7.1 | 18.0, 18.0 | 26.1, 25.6 | 27.8, 36.3 |
| Phone size, Medium | Now | 7.8, 8.1 | 18.0, 17.8 | 25.3, 18.9 | 27.0, 27.2 |
| 1280×720, High | Live | 23.2, 28.0 | 42.7, 49.4 | 46.9, 61.5 | 69.0, 75.1 |
| 1280×720, High | Now | 26.3, 24.7 | 46.7, 50.2 | 52.8, 56.6 | 57.8, 66.7 |

GPU time for the scene at phone size, p50: live 6.59 and 6.67 ms, now 6.49 and 5.67 ms. At phone size the median frame is about 0.6 ms longer (7.35 to 7.95), and the slow frames (p95, p99) are no longer than live. On High the two builds are within the spread of two runs of the same one. Desktop High is slow on this card on live too.

## Limits

- No iPhone, no Safari, no thermal test. The cloud hides the boots and part of the legs in deep powder by design and can reach the waist. The upper body and the run ahead stay in view in the pictures here.
- Looks only: braking distance and speed are the same as live.
