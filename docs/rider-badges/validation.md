# Rider badges: evidence

- Base and rollback: live 0591d0d5f2496799c1c26b37ccbd09efded80518.
- Six permanent badges, worked out from the XP runs that are already saved. How they work: "Badges" in `docs/GAME_DETAILS.md`.
- No new store, version or write. Riding, camera, controls, score, XP, coins, gear and prices are unchanged.

| Badge | Rule |
| --- | --- |
| First Tracks | Finish a run that earns XP |
| Both Trails | Finish a run that earns XP on each trail |
| Full Bag | Land a flip, a rail or box, a grab and a spin clean, over any runs |
| Mixed Line | In one run, land three of those four kinds clean and earn Variety |
| All-Mountain | Earn Variety on each trail |
| Local | 1,800 saved XP in total, plus Full Bag and All-Mountain |

The 1,800 is fixed. `xp:lab` changes the level curve and the badges stay as they were.

## Rules and save: `xp:lab`, 234 of 234, also with `TOUCH=1`

- Each of the six rules just missed and just met, with 1,799 and 1,800 XP in Node and in the real save.
- 20,000 random saves: another run never takes a badge away, and the order of the runs doesn't matter.
- The first save of a run brings its badges. The same run again, the same run with other facts and a plain read bring none.
- Runs saved before there were badges count, and are never announced.
- Four tabs together, 20 rounds: each badge is reported exactly once.
- Blocked, full, newer, damaged, late and unconfirmed saves never bring a badge.

## The game in a browser

Release builds in Chromium, the physics on a stepped clock. Landings of a chosen family were handed to the game's own trick handler in the first three rows.

| What | Result |
| --- | --- |
| Badges, Mountain Run at 844×390 and Alpine Park at 568×320: level-up with two badges, the same run again, reload, older runs, 1,799 and 1,800 XP, Ride again and Main menu before the answer, two tabs, keyboard, reduced motion | 21 of 21, twice |
| Run endings, Mountain Run at 844×390 and 1280×800 and Alpine Park at 568×320 | 19 of 19, three times |
| Failed saves, on both trails: coins still paid, no amount, level-up or badge | 23 of 23, twice |
| Eight reloads during the save, a trail change, two tabs, on both trails | 4 of 4, twice |
| One player through #119, #125, #126, #127, this, #127, #119 and this again, on both trails | 14 of 14 each: every XP row, coin row, score and friend byte for byte the same, no old badge called new |
| Four random rides on each trail, live against this: positions, turns, speed, scores, coins, stored scores and gear | the same |
| The same input ride, live against this, four times: four whole-page pictures while riding, score, time, coins | byte for byte the same |

## Size of the results sheet

The badge text takes the place of the XP to the next level, so the sheet doesn't grow. Height in pixels, the same on live and here, nothing to scroll:

| Sheet | 568×320 | 844×390 |
| --- | --- | --- |
| One new badge | 267 | 294 |
| Level-up and two badges | 283 | 295 |
| Level 10 and Local, every XP part | 294 | 314 |

## Speed

- The badges are counted once or twice per finished run or opened panel, never while riding.
- Saving a run, median of 30: 13.9 ms on live and 14.4 ms here with 500 saved runs, 120 and 125 ms with 5,000.
- One count takes 0.2 ms with 500 runs and 0.9 ms with 5,000. These are numbers from this computer, not from a phone.

## Pace, scripted riders only

Limits were frozen before 960 new rides on both trails (795 paid) and not moved. Runs until half of the simulated histories have the badge:

| Rider | First Tracks | Both Trails | Full Bag | Mixed Line | All-Mountain | Local |
| --- | --- | --- | --- | --- | --- | --- |
| Beginners | 1 to 2 | 2 to 6 | none | none | none | none |
| The same grab every time | 1 | 2 to 3 | none | none | none | none |
| Clean varied line | 1 | 3 | 9 | 2 | 3 | 20 |
| Clean varied hops | 1 | 3 | 17 | 2 | 3 | 22 |

One limit was missed and is accepted: every beginner should have First Tracks within 3 runs in at least 90% of histories. The beginner who brakes and stops often reached 84%, because it gets stuck before the finish: 13 of 24 traced runs, up to 400 s each. It only steers and brakes, and never tucks or jumps. The riding code is the same as live, so this is not from the badges, and nothing was changed for it.

## Labs

`xp:lab` 234 of 234, `coins:lab` 356 of 356, `gear:lab` 17 of 17. `rail`, `controls`, `physics`, `terrain`, `snowball`, `impact` and `alpine` passed, the last two also with `TOUCH=1`. Types and build passed.

## Limits

- Not tested on a real iPhone or in Safari. Touch was Chromium's emulation.
- Scripted riders, not people. Rules may get easier after release, never harder.
- At 568×320 the longest rule, Mixed Line, needs a short scroll in the Stats panel.
- Badges live in the XP save, only in this browser, which the browser or the player can clear or edit.

## Pictures

- `before-after.jpg`: live left, this right, the same run. Results at 568×320 with a level-up and two badges, then with Local; one badge at 844×390; Stats at 568×320 and 1280×800.
- `states.jpg`: a tapped rule, keyboard focus, Local still to earn, all six earned, one badge at 568×320, level-up and two badges at 844×390. The saves and landings are made up to fill the layout.
