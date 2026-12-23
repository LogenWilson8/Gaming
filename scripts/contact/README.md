# Board contact tests (S1)

Test tooling only; none of it ships in the game. The recorder wraps the real `Rider` from outside and only reads it. Results: `docs/touchdown-record/`.

## Compare a change with live
1. Make two scratch folders with `git archive <commit> | tar -x -C <folder>` and run `npm ci --ignore-scripts` in each. Never use a checkout.
2. `scripts/contact/run.sh <live folder> <output A>`, then `scripts/contact/run.sh <new folder> <output B> <live folder>/scripts`. The last part makes both use the same lab files.
3. `python3 -I scripts/contact/compare.py <output A> <output B>` checks every step, matrix case, event and grade.
4. `python3 -I scripts/contact/summary.py <output>` prints the contact measurements.
5. Build both, then `node scripts/contact/browser.cjs <live dist> <new dist> phone|desktop run|alpine <out.json>`. Add `nudge` for the self-test, and set `PICS=<folder>` for pictures. It needs Playwright.
6. `cpu.ts` times the rider's step. Bundle it with rolldown inside each folder and run it with `node --expose-gc`.

`docs/touchdown-record/baseline.json` holds live's digests, so a lost trace can be checked or made again. `cases.ts` is the only source of the matrix: `run.sh` writes `cases.json` from it.

## What each tick digest covers
Position, velocity, yaw, pitch, spin and flip speed and totals, leg travel, charge, surface distance, butter, state, grounded, metal, rock, grab and save, plus every trick report. Clock and random numbers are fixed the same way in both runs.
It does not cover drawing, camera, sound or powder. `browser.cjs` does.

## `touchdown` event (one per `land()` call), taken before `land()` runs
| Field | Meaning |
|---|---|
| `tick`, `input`, `state` | Rider tick, that tick's input, state and surface flags before landing |
| `p`, `v`, `n` | Body centre, velocity, and the normal the game used |
| `boardQ` | Simulated board attitude: `airUp`, then yaw, then pitch. Not the smoothed drawn pose |
| `corners` | Nose left/right, tail left/right (x ±0.14 m, z ±0.62 m, 0.85 m below centre). Each has its own ray down to the real collider: clearance along that facet's normal, the normal, surface, collider and facet number |
| `board`, `baseAll` | Lowest corner clearance; the same including seven points between the corners |
| `capsuleProbe` | Clearance by the game's own formula, the one compared with 18 cm |
| `capsuleReal` | How far the real capsule shape can move along `-n` before touching |
| `facetDeg` | Largest angle between a corner's facet and the normal the game used |
| `boardMs`, `baseMs`, `planeMs`, `capsuleMs` | Time to first contact if the rider simply flew on: by real corners, by all base points, by one plane under the rider, by capsule |
| `after`, `grade`, `perfect`, `trick` | Result, impact, angle errors, speed along the snow in and out |
| `drawn` | Lowest drawn corner for the next 12 rendered frames, before the cosmetic sink in main.ts |
| `settle` | Capsule clearance over the next 12 ticks, and ms until it is under 5 mm. Null if the rider left the snow, the case ended, or 2 s passed |

Negative clearance means below the surface. Flying on assumes present rotation speed, gravity only, no drag and no landing assist.

`feature` records: every airborne rail or box check within 0.5 m sideways and 35 cm above. `by` is `reach` (would reach the top this tick), `near-only` (accepted only through the 18 cm flag) or `neither`.
`near-ignored` records: the 18 cm probe fired in the air but no landing or grind followed.

`game.ok` on a touchdown: the game's own `Rider.touchdown` matches the speed, normal, point, clearance, impact and surface seen from outside.

## Known limits
- The 16 original cases and their traces were not found. Group 12 is a new set of 16 close-ground tricks, not a recreation.
- The board base is a flat rectangle. The raised nose and tail tips are not modelled.
- Corner rays point straight down. Beside a wall or box edge a corner can read a different surface, which causes the extreme values. Medians and the 95th percentile are the useful figures.
- Limit cases (`limit-*`) and most air cases start from a set state, not from play. Labs also include staged falls.
- `tilt-*-45` cases reach the snow nearer 33°, because the game levels the board on the way down.
- Pipe re-entry does not use `land()`. It gets its own `pipe-reentry` event, and no entry in `Rider.touchdown`.
- Pipe case names describe the push toward the wall, not the result: the halfpipe `over` cases turn round below the coping.
- Bail recovery, trees and rocks are covered by the existing labs' digests, not by matrix cases.
