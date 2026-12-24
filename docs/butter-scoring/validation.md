# Butter and repeat scoring, with old scores kept apart: evidence

- Base and rollback: live 76041018e4b3f58cb455fba29f97b6eca692e179.
- Butters and presses count as one trick: half value, one shared repeat count that fades to nothing, one multiplier step per combo. Any other repeated part can fade to 5% instead of 15%.
- Bests, friend scores and links from the old scoring are kept, labelled and never compared. New ones have their own place.
- Physics, controls, coin rules, coins and gear are unchanged.

## Old scores and new ones

One player's browser storage was carried through live, this build, a rollback to live, and this build again, with whole runs in each: 17 of 17 at 568×320 on Mountain Run and at 844×390 on Alpine Park.

| What | Result |
| --- | --- |
| Old best and old friend list | the same bytes after new runs, links and reloads |
| Old link | opens on its own trail. Riding: "Friend's 900 · old scoring". Results: "Friend's 900 · old scoring, not compared", whatever the score |
| First new run | sets a new best even when the old best is higher. Friends lists the old best and old friend scores under "Old scoring: kept, but not compared with new scores" |
| New link | carries `beat2` instead of `beat`, and compares as before |
| Second run, reload | the best only moves up, links are listed once, each run pays once |
| Rollback to live | finds its own best and list as it left them, pays coins, wears the gear. It ignores a new link instead of judging it by the old rules |
| Update again | both bests in their places |
| The same old link opened here, after the rollback and here again (5 of 5 with the real builds) | Friends shows it once. Both saved lists keep the same bytes |
| Coins and gear | old rows untouched, new runs pay by the same rule, bought outfit and board still worn |

## Zero-point butters

- A butter that is worth nothing still keeps a combo alive.
- It never raises the multiplier. A worn-out butter before every trick left the score the same in 2,000 random runs.
- 500 butters in a ×5 combo add at most 600 points before the multiplier, in total. In the first version of this patch a held combo still earned 10 points for each big butter, forever. Butters now fade to nothing instead of stopping at 5%.

## The same rides, live against new

17 scripted riders on the real physics, trails and scoring, 228 rides. Every ride had the same time and crashes on both builds. Scores are the middle of seven rides (two for the last row).

| Rider | Mountain Run | Alpine Park |
| --- | --- | --- |
| Butters left and right, 180 and 360 | 4,550 → 1,060 | 4,795 → 1,020 |
| Stops once, then butters | 7,635 → 660 | 7,530 → 1,210 |
| Butters, braking when fast | 3,650 → 190 | 3,280 → 1,155 |
| Same butter over and over | 1,740 → 140 | 1,780 → 320 |
| Mixed tricks with flips | 5,855 → 5,825 | 7,280 → 7,115 |
| Mixed spins and grabs | 4,650 → 4,570 | 7,420 → 6,950 |
| Two tricks in turn | 3,155 → 3,025 | 3,425 → 3,095 |
| Same spin every jump | 2,800 → 2,785 | 2,825 → 2,720 |
| Same grab every jump | 2,950 → 2,560 | 2,760 → 2,520 |
| Same flip every jump | 1,935 → 1,815 | 1,420 → 1,190 |
| Same spin, small hops | 3,470 → 3,105 | 3,500 → 2,935 |
| Spin left and right, small hops | 3,390 → 2,965 | 3,090 → 2,715 |
| Grab taps, jumps with no tricks, steering only, no input | unchanged | unchanged |
| Brakes between butters for five minutes | 7,860 → 220 | 7,860 → 220 |

## Checks

| What | Result |
| --- | --- |
| `coins:lab` | 304 of 304: 16 on scoring and 27 on old and new scores are new |
| `controls:lab` | 89 of 89, with a new one: DRIFT and steer reports a trick on the snow, an air flip does not. Passed on the second version of this patch |
| `rail`, `physics`, `alpine`, `terrain`, `snowball`, `impact` labs | 422, 60, 99, 69, 503 and 168, all passed on the first version of this patch. Nothing they use changed since |
| After the duplicate row fix | the `old-scores.jpg` screens were taken again: pixel for pixel the same. The scripted rides were not repeated, as scoring and physics did not change |
| Release build in Chromium against live | 6 of 6 at 844×390 (touch, Mountain Run) and 1024×640 (keys, Alpine Park): a butter ride and a mixed ride to the finish on each, same tricks and time as live |

## Limits

- Scripted riders, not people. Not tested on a real phone or in Safari.
- One ride of the 228 scored more than on live (10 → 20): a butter no longer wears out the same spin in the air.
- Someone who jumps with one trick all run loses up to 16%.
- An old link opened in this build is not in live's list after a rollback, until it is opened again.
- An open tab of the old version keeps the old rules until it is reloaded.
- The best score is one number for both trails, as before.

Pictures: `combo.jpg`, the third butter of the same ride, live on top. `old-scores.jpg`, the same player and old link on live (left) and new (right).
