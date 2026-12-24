# Sketchy landings: evidence

- Base and rollback: live 3f2211d907c869b10a5b503767ebffa3ab5df1d7.
- A sketchy landing no longer raises the combo multiplier. It still keeps half its points, still fades when repeated, and still banks the combo, at the multiplier the combo already had. The rules: "Scoring" in `docs/GAME_DETAILS.md`.
- The game change is one condition in `src/game/scoring.ts`. Scores, friends and links are version 4 (`beat4`). Versions 1 to 3 are kept and labelled.
- Physics, controls, camera, close tricks, repeats, butters, crashes, trails, coin rules, coins and gear are unchanged. There is no steeze bonus.

## The approved examples

A combo of different clean tricks, then one more trick:

| Clean tricks first | No extra trick | Extra trick sketchy, live | Extra trick sketchy, new | Extra trick clean | Extra trick crashed |
| --- | --- | --- | --- | --- | --- |
| 2 | 1,290 | 1,860 | 1,395 | 2,040 | 0 |
| 4 | 4,850 | 6,030 | 5,025 | 6,300 | 0 |
| 6 | 10,395 | 12,160 | 10,640 | 12,520 | 0 |

In 3,000 random combos closed by a sketchy trick, none gained a step and none scored less than the same combo without that trick. With the old condition put back, 1,371 of them gain a step, and six of the new checks fail.

## The same rides, live against new

948 scripted rides, 474 on each trail, 84 of them on the phone's coarser snow. 2,801,220 physics steps.

| What | Result |
| --- | --- |
| Rider, bit for bit on every step | the same in 948 of 948 |
| Landings, trick points, crashes, time and top speed | the same in 948 of 948 |
| Rides that score more | 0 |
| Rides that score less | 296. In all 6.3% fewer points, at most 2,170 in one ride |
| Rides without a sketchy landing | 263, all with the same score and coins |
| Coins | the same rule in every ride. 232 pay differently because the score is lower |

864 more rides on phone snow: landings, trick points and times the same in all, 0 score more, 257 score less, at most 2,390. Their bit for bit check does not count, because the two builds did not share a clock there.

## The same ride in the real pages

Release builds in Chromium with touch, live and new fed the same input. Each picture pair is the same frame.

| | Mountain Run | Alpine Park |
| --- | --- | --- |
| Rider and camera identical | all 2,953 frames | all 2,304 frames |
| Landings, the same in both | 20 | 17 |
| Combo closed by a sketchy landing, live | +2,200, 4 tricks ×2.5 | +5,460, 5 tricks ×3.0 |
| The same combo, new | +1,760, 4 tricks ×2.0 | +4,550, 5 tricks ×2.5 |
| Whole run, live and new | 4,635 and 3,530 | 10,480 and 9,570 |

Both trails gave the same numbers at 844×390 and at 568×320. Nothing on the results or in Friends runs off the side, and there were no page errors.

## Old scores

| What | Result |
| --- | --- |
| One player's storage through live, new, rollback to live, new again | 17 of 17 at 568×320 (Mountain Run) and 17 of 17 at 844×390 (Alpine Park) |
| Version 1, 2 and 3 bests, friend lists and late lists | the same bytes after new runs and reloads. Opening an old link adds it to its late list, as intended |
| Links with `beat`, `beat2` and `beat3` | open on their trail, "version 3 scoring, not compared" |
| New links | carry `beat4`. Live ignores one instead of comparing it |
| The same old links opened here, after the rollback and here again | 7 of 7: each listed once, both saved lists unchanged |
| Coins and gear | old rows untouched, one payout per run by the same rule, bought outfit and board still worn |

## Checks

| What | Result |
| --- | --- |
| `coins:lab` | 356 of 356, 19 more than live |
| `gear`, `rail`, `controls`, `physics`, `terrain`, `snowball` | 17, 422, 89, 60, 69 and 503, all passed |
| `impact`, computer and phone snow | 168 of 168 each |
| `alpine`, computer and phone snow | 126 of 126 each |
| Types and build | passed |
| Updates tab, both sizes | "Close tricks pay more" (PR 124) is listed. This change is not, because it is not live yet |

## Limits

- Not tested on a real iPhone or in Safari. No frame rate was measured; the change is one comparison per landing.
- Scripted riders, not people. How much real players lose is not known.
- Best scores start again at version 4. The old ones stay visible under their version.
- The rides in the pictures were fed in by script, so the coin row says "None" in both. Coins were checked with real key presses in the storage test.

Pictures, live left and new right: `combos.jpg` (844×390), `small-phone.jpg` (568×320), `friends-updates.jpg`.
