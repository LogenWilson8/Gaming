# A1 lively rider animation: evidence

- Base: live 90803600dd261913798091e70910294f4c75089c (`index-B3tAa3nl.js`), also the rollback. This change: `index-DK1mP0Pz.js`, sha256 `dedc348136f6d7e2a3221281e941a45f0597c85e5182eb2479e083bd701f4b9a`. Every browser check below ran on that file.
- Scope: new `src/rider/bodyMotion.ts`, pose code in `riderModel.ts`, `riderSkin.ts` and `rider.ts`, 11 checks in `scripts/physics-lab.ts`, and docs. No physics, input, camera, score, snow, sound or HUD code changed. No asset changed. The cross gesture stays off.
- Pictures: live row over new row, same ride, keys, random seed and frame, Medium, software GPU. Phone is 844×390 touch emulation, desktop 1280×720. "Behind" is the game's own camera, "front" is a study camera. `landing-*` is a clean drop landing, `turns-*` linked turns, `same-moves` shows that a grab, a flip, a tail save, a slide with handspring, a rail and the snowball keep their look.

## What the audit found on live, and what changed

| Live | Now |
| --- | --- |
| Landing and cruise targets sat beyond the arm's reach, so elbows locked straight and snapped there | A free arm aims for a bent elbow and eases into its reach |
| Both legs always bent the same | Weight goes to the back foot, then to the front one. Knees part by up to 23° on a heavy landing |
| Hips, chest, arms and head arrived together | Hips sink and rebound first, chest and head follow, arms and wrists last |
| Switch reused the regular pose, and the shoulders turned against the carve | Arms, weight, shoulders and landing hand swap ends with travel |
| One leg length for both legs put the right boot up to 1.8 mm off its binding | Each leg is measured. Boots within 0.01 mm |

## Joints, live / new

111 rides, 20,850 frames on Hunter's real skeleton: 37 animation families, each regular, switch and goofy, at 60 frames a second. "Straight-locked" is an elbow at 175°, the solver's limit.

| Family (regular, switch, goofy) | Frames | Straight-locked elbow, live / new | Fastest elbow a frame | Widest elbow | Knees apart, most | Fastest knee a frame |
| --- | --- | --- | --- | --- | --- | --- |
| Cruise, brake, tuck, slow | 1,950 | 50% / 0% | 30° / 3° | 175° / 129° | 0.7° / 14.3° | 5° / 3° |
| Linked turns | 2,190 | 14% / 0% | 78° / 9° | 175° / 137° | 1.6° / 12.8° | 11° / 5° |
| Jumps without a trick | 1,800 | 38% / 0% | 37° / 11° | 175° / 140° | 0.6° / 16.5° | 8° / 6° |
| Perfect landing | 390 | 42% / 0% | 30° / 6° | 175° / 138° | 0.5° / 16.8° | 4° / 5° |
| Heavy landing | 450 | 34% / 0% | 31° / 8° | 175° / 141° | 0.5° / 23.0° | 5° / 6° |
| Sketchy landing | 420 | 6% / 0% | 19° / 10° | 175° / 136° | 0.6° / 12.7° | 10° / 5° |
| Nose, tail and back saves | 1,410 | 5% / 0% | 30° / 15° | 175° / 145° | 33.5° / 34.2° | 30° / 24° |
| Rails and boxes | 1,530 | 20% / 0% | 33° / 9° | 175° / 141° | 0.6° / 21.9° | 7° / 6° |
| Spins and flips | 3,000 | 29% / 0% | 32° / 11° | 175° / 141° | 0.6° / 23.3° | 9° / 7° |
| Grabs | 5,250 | 39% / 0% | 79° / 40° | 175° / 170° | 28.7° / 28.8° | 13° / 14° |
| Snowball crash | 750 | 1% / 0% | 24° / 14° | 175° / 140° | 7.5° / 26.9° | 12° / 10° |
| Slide and handspring | 1,200 | 21% / 21% | 63° / 56° | 175° / 175° | 1.3° / 10.8° | 6° / 5° |
| Tree splat | 510 | 8% / 0% | 77° / 37° | 175° / 138° | 1.7° / 21.1° | 8° / 8° |

| Clean landing from 2.2 m | Live | New |
| --- | --- | --- |
| Rear elbow, regular | snaps 26° in one frame to 175°, locked for 54 of the 79 frames after touchdown | 121° to 138°, 4° a frame at most, never locked |
| Hips sink after touchdown | 9 cm | 16 to 18 cm |
| Knees apart, most | 0.5° | 14° to 17° |

- How far the parts travel relative to the hips, cm a second, live / new: cruise hands 5 / 10 and head 4 / 8, linked turns hands 56 / 65 and head 15 / 28, landings hands 37 / 51 and head 11 / 31.
- Soles stay within 0.04° of the board, as on live. The tree splat is left out of the boot number: that crash pose pulls the boots off the board on live too, by about 25 mm in both builds.

## Checks

| Check | Result |
| --- | --- |
| Build, TypeScript | Passed |
| Nine lab runs | 1,668 passed, 0 failed (11 new in `physics:lab`). With the layer switched off the new landing check fails, as it should |
| Animation rides against live | 111 rides, 20,850 frames: position, speed, rotation, state, legs, score, landing grade, save and crash type equal on every frame |
| Rail and box rides against live | 126 rides, 22,040 frames: gameplay and camera equal on every frame |
| Wider rides (snowballs, trees, jumps, pipe, glades) | 82 rides, 17,020 frames, phone Cinematic and desktop Steady: gameplay and camera equal on every frame |
| Grab contact on the shipped model, 30 and 60 frames a second | 12 of 12. Wrist 0.0 mm on held grabs, 0.4 mm on a nose grab. Changing from Indy to Melon peaks at 12.6 mm, live 10.9 mm, limit 20 mm. Ankles 0.00 mm, live up to 1.1 mm |
| Entry point with real touch and real keys, both trails | 32 of 32: menu, Drop in on the real clock, turns, JUMP, GRAB, landing, menu pause, Restart run, no page errors |

## Budget at Medium, phone size

| | Draws, mean / most | Triangles, mean | Rider script a frame |
| --- | --- | --- | --- |
| Alpine Park, live | 104 / 110 | 737,768 | 0.078 ms |
| Alpine Park, new | 104 / 110 | 737,768 | 0.087 ms |
| Mountain Run, live | 179 / 184 | 766,082 | 0.073 ms |
| Mountain Run, new | 179 / 184 | 766,082 | 0.092 ms |

Draw counts match on 699 of 700 frames. No material, texture, mesh or pass is added. The layer allocates nothing per frame. The script is 3.3 KB larger zipped.

## Limits

- No iPhone, no Safari, no graphics card. Frame time was not measured, so the draw, triangle and script numbers above are the only cost evidence.
- The handspring still pushes with straight arms (175°) while the hands are planted. That is its own pose and was left alone.
- Grabbing is still the fastest arm move: up to 40° a frame when a grab changes hands, 79° on live. Slowing it more would change when the hand meets the board.
- The hand that drags after a knuckle landing still stays about 70 cm above the snow, as on live. Reaching the snow needs a lower body pose, which is a separate change.
- Cruising straight, seen from right behind, is the subtlest change. Landings, turns and hang time show the most.
