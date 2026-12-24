# XP and rider levels: evidence

- Base and rollback: live 255bc057414980c235257a25c5021d32f82e713a.
- Finished runs earn XP. The results sheet shows it, the main menu shows the level. How it works: "XP and levels" in `docs/GAME_DETAILS.md`. The save itself is the one from #126, checked in `docs/xp-foundation/`.
- Riding, camera, controls, score, coins, gear and prices are unchanged.

## The tap hole

The coins' `ActiveRide` adds 0.4 s for each press, so a dozen quick taps and then nothing would have earned XP. XP now has its own counter, `RideTime`: real held seconds in ten equal parts of the trail, no bonus for a press. At least four parts need 0.11 s each. `ActiveRide` is not changed.

## Unseen rides, rules frozen first

Scripted riders in the real game, both trails, a third on the coarser phone snow.

| Set | Rides | Result |
| --- | --- | --- |
| Tuning | 2,196 | first rule: 0.15 s in five parts |
| First unseen | 2,628 | one of the limits missed: a beginner who only does small jumps was paid in 11 of 18 Mountain Run runs, 90% wanted |
| Second unseen, new seeds and new riders | 2,448, 2,164 finished | rule changed to 0.11 s in four parts and frozen again, limits not moved: all met |

The second set:

| Limit set before the rides | Mountain Run | Alpine Park |
| --- | --- | --- |
| Nothing, tap bursts, one hold up to 10 s, GRAB alone: 0 XP | 0 paid of 480, both trails together | |
| At least 95% of finished beginner runs paid | 548 of 552 | 424 of 424 |
| At least 90% for each beginner | small jumps only: 91% (31 of 34) | 100% |
| Skilled median at least 85 | 90 | 90 |
| Skilled riding points at least 16 of 20 | 20 | 20 |
| Each repeated grab reaches the skilled median in at most 10% of runs | none of 288 | 1 of 267, 6% for that rider |
| Skilled beats a repeated grab in at least 85% of pairs | 99.6% | 99.8% |

Median XP of finished runs, with the 10th and 90th percentile:

| Rider | Mountain Run | Alpine Park |
| --- | --- | --- |
| Nothing, bursts, one hold, GRAB, a quick tap every 2 s, 24 riders | 0 | 0 (three of them never reached the finish) |
| Beginner, a light nudge now and then | 27 (26 to 29) | 31 (28 to 32) |
| Beginner, small jumps only | 27 (24 to 41) | 28 (25 to 32) |
| Beginner, taps the keys to steer | 30 (29 to 31) | 31 (30 to 33) |
| Beginner, steers and brakes only | 35 (32 to 48) | 36 (33 to 39) |
| Beginner, holds tuck and steers a bit | 39 (39 to 39) | 40 (39 to 40) |
| Learner, one 180 or a grab, sloppy | 54 (53 to 69) | 55 (54 to 55) |
| The same grab every time, 16 riders | 53 to 69 | 54 to 70 |
| Clean varied line | 90 (88 to 103) | 105 (90 to 105) |
| Clean varied hops | 90 (90 to 105) | 90 (90 to 90) |

Pace with the 30 levels from #126, left as they were: the lightest beginner reaches level 2 in 4 runs and level 5 in 20. The clean varied line reaches level 10 in 19 runs and level 30 in 136.

Not limits, only reported: JUMP held all the way earns 40 or 55, any other control held all the way 40. Three quick taps every 6 s all the way down earn 25 to 27. One 0.08 s tap every 3 s earned 24 in 1 of 17 runs, otherwise 0. A tap every 2 s is close to the edge too: 0 in these rides, 24 in `xp:lab`, where each tap is one physics step longer.

## The game in a browser

Release builds in Chromium, the physics on a stepped clock. Landings of a chosen family were handed to the game's own trick handler in the first two rows.

| What | Result |
| --- | --- |
| Run endings, on Mountain Run at 844×390 and 1280×800 and Alpine Park at 568×320: restart in a run or over the line, main menu, idle run, ridden run, the same finish twice, a rail slip, crashes, four families, five totals around levels 2 and 30, reduced motion | 19 of 19, three times |
| Failed saves, on both trails: blocked, full, newer, damaged, not confirmed. Coins still paid, no amount or level-up shown, one try, save untouched. Ride again and Main menu before the answer | 23 of 23, twice |
| Eight reloads during the save, a trail change, two tabs finishing together, on both trails | 4 of 4, twice |
| Four random rides on each trail, live against this: positions, turns, speed, scores, tricks, results, coins, stored scores and gear | the same |
| The same stick (phone sizes) or key (desktop) ride, live against this, five times: four whole-page pictures while riding, score, time, coins | byte for byte the same |
| One player through #117, #125, #126, this, #126, #119 and this again, on both trails | 9 of 9 each: older rows, scores and friends untouched, XP only added by this build |

## Speed

| What | Live | This |
| --- | --- | --- |
| Physics step, median and 95th percentile | 183 and 350 µs | 183 and 367 µs |
| Frame script, median and 95th percentile | 0.90 and 1.30 ms | 0.90 and 1.30 ms |

The riding counter takes 3 ns a step and allocates nothing. The step that opens the results took about 1 ms. The XP answer came after 9 to 17 ms with an empty save, 17 to 27 ms with 500 runs and about 130 ms with 5,000, and the page never stopped for more than 11 ms meanwhile. These are numbers from this computer without a GPU, not from a phone.

## Labs

`xp:lab` 190 of 190 (also with `TOUCH=1`), `coins:lab` 356 of 356, `gear:lab` 17 of 17. `rail`, `controls`, `physics`, `terrain`, `snowball`, `impact` and `alpine` passed, the last two also with `TOUCH=1`. Types and build passed.

## Limits

- Not tested on a real iPhone or in Safari. Touch was Chromium's emulation.
- Scripted riders, not people. Check the numbers on some of Logen's real runs. After release a changed number needs a new save version.
- One control held all the way down earns the full riding points, and spread light taps earn a little. Both are less than half of a varied run.
- XP lives only in this browser's storage, which the browser or the player can clear or edit.

## Pictures

- `before-after.jpg`: live left, this right, the same ride. Mountain Run at 844×390, Alpine Park at 568×320 with a friend's score, desktop, main menu (its level comes from a made-up save). Ride again was cut off at 568×320 on live and now fits.
- `states.jpg`: 844×390 left, 568×320 right. Level-up with every part, no XP, a save from a newer game, the Stats panel. The landings and totals are made up to fill the layout.
