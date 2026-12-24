# XP foundation: evidence

- Base and rollback: live 1c7f4c11114f8ae377ce7810b81ce4a59c6c384d.
- Adds `src/game/xp.ts` (XP rules, levels and their save) and `npm run xp:lab`. Nothing in the game imports it: no run earns XP and no save is made. The rules: "XP and levels" in `docs/GAME_DETAILS.md`.
- The only change a player can see is one line in the Updates tab for the sketchy landing rule (#125).

## What changed from the design

| | Design | Now |
| --- | --- | --- |
| Riding needed | the coin rule | 5 s of `ActiveRide` |
| A landing's family | the first missing one it fits | what was surely meant: metal, then grab, then flip, then spin |
| Flow | two families | two of flip, grab and a spin of 360 or more without a grab, and two thirds of tries clean |
| Range | 21 to 120 | 25 to 120 |

A first set of unseen rides still let a repeated melon tie a skilled rider on Mountain Run, because the held stick also landed spins. The last two rules fix that. Those rides then counted as tuning rides, and the rules and the limits below were frozen before a second unseen set was ridden.

## 1,392 unseen rides, rules frozen first

29 scripted riders, 24 seeds, both trails. Median XP of finished runs, with the 10th and 90th percentile. The numbers come from the real `xp.ts`.

| Rider | Mountain Run | Alpine Park | Flow (Mountain Run, Alpine Park) |
| --- | --- | --- | --- |
| No input, two taps, four taps, one 3 s hold | 0 in every run | 0 in every run | none |
| Beginner, a light nudge now and then | 28 (26 to 36) | 34 (29 to 38) | none |
| Beginner, steers and brakes only | 40 (35 to 49) | 40 (35 to 40) | none |
| Beginner, brakes a lot | 40 (40 to 40) | 40 (36 to 40) | none |
| Beginner, small jumps and first 180s | 51 (38 to 55) | 55 (40 to 55) | none |
| Learner, one 180 or a grab, sloppy | 55 (40 to 70) | 55 (40 to 55) | none |
| The same 180 every time, two riders | 55 | 55 | none |
| The same grab or grabs every time, twelve riders | 55 or 70 | 55 or 70 | 1 of 288, 0 of 265 |
| Button masher | 70 (55 to 70) | 55 (55 to 70) | none |
| Over-rotates until it crashes | 55 (40 to 55) | 55 (55 to 55) | none |
| Varied line, sloppy, two riders | 85 | 85 | 24 of 48, 19 of 48 |
| Clean varied line | 90 (90 to 105) | 90 (55 to 105) | 22 of 24, 18 of 23 |
| Clean varied hops | 90 (90 to 90) | 90 (90 to 90) | 24 of 24, 22 of 23 |

| Limit set before the rides | Result |
| --- | --- |
| Each repeated grab reaches the skilled median in at most 10% of runs on each trail | 4% at most (one run of 24), 0% for the rest |
| Skilled median at least 85 | 90 on both trails |
| At least 95% of finished beginner runs earn XP | 167 of 168. The other had 4.7 s of riding |
| Idle, taps and one hold earn 0 | 0 in all 154 finished runs |

A clean varied run beats a repeated grab in 93.1% of pairs and ties it in 5.4%.

Pace with the provisional levels, from the average run with 8 s between runs: the steering beginner reaches level 2 in 3 runs and level 5 in 16 runs (20 minutes). The clean varied line reaches level 10 in 21 runs (17 minutes) and level 30 in 149 runs (about 2 hours). Nobody earns XP yet, so all of this can still change.

## Rails and boxes

The real rider jumps onto every rail and box of both trails, 45 different ways each: 14 features, the kinked box counted as one. Every clean ride from end to end counts as a rail trick. The shortest took 0.50 s and the rule asks for 0.40 s. The kinked box at 305 m on Alpine Park got only 3 full rides, so it is the least tested.

## The save

`xp:lab`, 172 of 172, the save part in Chromium's own IndexedDB:

| What | Result |
| --- | --- |
| One run saved 34 times, 30 at once | one row, one answer |
| 8 threads at once, 96 runs of their own and 12 they share | 108 rows, none lost, none twice |
| The same run with other facts | conflict, the saved row stays |
| Tab killed before the browser kept the row, and after | 20 of 20 no row, 20 of 20 one whole row |
| 40 tabs killed at any moment | 30 whole rows, 10 times none, never part of one |
| Newer save, 19 kinds of bad row, 5 kinds of wrong store | refused and left byte for byte as they were |
| Blocked, no answer in time, errors at each step | unavailable, nothing written later, no second try |
| A write that can no longer be stopped | unconfirmed, not called failed |
| On top of 500 and 5,000 runs | 15 ms and 142 ms on this machine, once, after the run |
| Scores and friends of versions 1 to 4, coins and gear | byte for byte the same |

A disk that is really full (24 MB, filled to the last byte): the runs called saved were all there after the browser was killed and reopened, the refused one was not, and it could be saved once there was room.

## The game itself

| What | Result |
| --- | --- |
| Live plus `xp.ts` alone, built | 67 of 68 files the same as live. `index.html` differs by its build stamp |
| This change, built | the script is 168 bytes longer, the Updates line. `sendit.rider` is not in it |
| Builds of #117, #119, live, this one and live again, beside 50 XP rows, on both trails | 7 of 7 each: the run finishes and pays coins once, old coin rows, XP rows and scores stay the same |
| A new player on this build | only the coin save exists after a run |
| `coins:lab` | 356 of 356 |
| Types and build | passed |

## Limits

- Not tested on a real iPhone or in Safari.
- Scripted riders, not people. Tune the numbers on some of Logen's real runs before XP starts counting.
- A repeated grab can still land a clean flip or 360 by luck: 1 of 553 runs got flow that way.
- A half finished save can only be called unconfirmed. The game slice has to say so and must not ask again by itself.
- Anyone can edit their own browser's storage. The checks catch damage, not a careful cheat.
- `gear`, `rail`, `controls`, `physics`, `terrain`, `snowball`, `impact` and `alpine` labs were not run here. CI runs them.

Picture, live left and new right: `updates.jpg` (844×390 above, 568×320 below).
