# Close tricks: evidence

- Base and rollback: live e11a4656660d9a4619a39a96d689417cbf283de2.
- A clean or perfect trick in the air is worth ×1.15, ×1.3 or ×1.5 when it passed close to the snow or something solid. It replaces the flat +200 for a marker. The rules: "Scoring" in `docs/GAME_DETAILS.md`.
- Physics, controls, camera, slow motion (`closeCall.ts` is byte for byte the same), trails, coin rules, coins and gear are unchanged.

## What the design got wrong, and what changed

| Found while testing | Now |
| --- | --- |
| On a flip with a grab, the point used for the head read up to 0.5 m closer than the drawn head | Snow pays nothing once the rider has grabbed in that flight |
| Many "snow passes" in the design's table were upright riders just before landing | Snow counts only while upside down. Snow bonuses are rarer than the design said |
| The point ignored the body's tilt, the drawn body's short delay and a sideways lean on front flips | All three are counted, and the head point sits 3 to 11 cm short |
| A graze at 17 m/s could start and end inside one physics step, and still paid | The physics solver is asked too: any touch ends the chance |
| Dot's review: a grab after the snow pass was already counted, or on the last step in the air, still paid for the snow | Snow is checked against the grab again at the landing, and no snow is measured after one. Solid things still pay |
| Dot's review: the solver was asked only when the gap after the step was under 0.35 m | It is asked for everything near, whatever the gap says |

## False closes

| Test, on the real physics and trails | Result |
| --- | --- |
| 19,610 flips and corks, without a grab and with five different ones, 14,013 landed clean | 0 paid a higher snow tier than the drawn head earned. 81 paid for snow. 474 more had the drawn head close enough and were held back to be safe, 338 of them grabbed |
| The same on the phone's coarser snow, 19,539 flips | 0. One was flagged: the check had lost its own reading after a bounce, and the drawn head was 0.62 m away for a Near |
| 20,206 flights past trees, rocks and markers | 0 of 3,293 touching steps missed, 0 paid after a touch |
| 4,295 fast flights grazing trees, rocks and markers at 17 to 35 m/s, 1,904 steps pushed off course by one | The solver reported every one, the widest gap after such a step was 0.20 m, 0 paid. One more push came from the snow, a step before a landing |
| Thrown past a marker at 90 to 260 m/s, far beyond any riding speed | 54 touching steps ended 1 to 3.7 m away. All had already ended the chance: the engine stops the rider at the touch for one step first |
| 3,370 flights over, onto and beside every rail and box | 0 paid after touching metal, 0 grinds paid |

## The same rides, live against new

- 205 scripted rides on both trails, 804,605 physics steps: position, speed, turn, slow motion and the drawn rider identical on every step.
- Before Dot's review, not run again because no page, picture or riding code changed: 32 jumps in the real pages at 844×390 and 568×320, 3,746 frames: rider, camera, zoom, slow motion and vignette identical on every frame.

| Jump at 844×390 | Live | New |
| --- | --- | --- |
| Marker, Near | 350 + 200 | 380, Near ×1.15 |
| Marker, Close | 360 + 200 | 400, Close ×1.3 |
| Marker, Tight | 350 + 200 | 430, Tight ×1.5 |
| Marker, Tight, no trick | 210 + 200 | 210 |
| Marker, too far | 290 | 290 |
| Marker, hit | crash | crash |
| Tree, Tight | 230 | 300, Tight ×1.5 |
| Low back flip on Mountain Run: Near, Close, Tight | 760, 770, 760 | 870, 970, 1,100 |
| The same Tight flip with a grab | 1,060 | 1,060 |
| High back flip | 840 | 840 |

## Whole runs

21 kinds of scripted rider, 205 runs. Compared with live without its flat +200:

| | Mountain Run | Alpine Park |
| --- | --- | --- |
| Runs that score more | 1 of 100 | 16 of 105 |
| Most gained | 0.5% | 14.9% |
| Runs that score less | 0 | 0 |

- One trick over and over: a flip repeated 400 times past the snow gains less than one more flip in all. Riders who repeat one low flip gained at most 0.9%.
- Compared with live as it is, a marker passed without a trick is 200 points less. Coins follow the score by the same rule: 18 of 205 runs pay differently, by 6 coins at most.

## Old scores

| What | Result |
| --- | --- |
| One player's storage through live, new, rollback to live, new again | 17 of 17 at 568×320 (Mountain Run) and 17 of 17 at 844×390 (Alpine Park) |
| Version 1 and 2 bests, friend lists and late lists | the same bytes after new runs, links and reloads |
| Links with `beat` and `beat2` | open on their trail, "version 1 scoring" or "version 2 scoring, not compared" |
| New links | carry `beat3`. Live ignores one instead of comparing it |
| The same old link opened here, after the rollback and here again | 5 of 5: listed once, both saved lists unchanged |
| Coins and gear | old rows untouched, one payout per run by the same rule, bought outfit and board still worn |

## Frame time

Release builds in Chromium, 844×390, no graphics card, in the air past markers, trees and low over the snow. Live and new take turns.

| | Live: middle, 95%, 99% | New: middle, 95%, 99% |
| --- | --- | --- |
| Alpine Park, game code | 1.2, 1.8, 2.1 ms | 1.2, 1.7, 2.0 ms |
| Mountain Run, game code | 1.4, 1.9, 2.5 ms | 1.5, 2.1, 2.5 ms |
| Alpine Park, processor slowed 4 times | 6.3, 10.4, 14.4 ms | 6.3, 9.6, 12.8 ms |
| Mountain Run, processor slowed 4 times | 6.8, 16.0, 19.3 ms | 6.3, 13.6, 18.6 ms |

- With drawing, on a software renderer, both take about 340 ms a frame, so this says nothing about a phone. Draw calls are the same (117 and 183). The detector itself takes 3 to 6 µs in the middle step and 25 µs at the 95% mark of a low flip. The whole physics step takes 45 to 90 µs.
- It makes no objects of its own. The physics engine makes about 2 KB of short-lived ones for each look at the snow, only while the rider is tipped over, next to about 9 KB in every step already.

## Checks

| What | Result |
| --- | --- |
| `coins:lab` | 337 of 337, 33 more than live |
| `alpine:lab`, computer and phone snow | 126 of 126 each, 27 new. Of the five added after Dot's review, three failed on the code before it |
| Before that review, not run again: `gear`, `rail`, `controls`, `physics`, `terrain`, `snowball` | 17, 422, 89, 60, 69 and 503, all passed |
| Before that review, not run again: `impact`, computer and phone snow | 168 of 168 each |
| Build | passed |

## Limits

- Not tested on a real iPhone or in Safari. No frame rate from a real phone.
- Scripted riders, not people: how often real players earn it is not known.
- Low flips with a grab earn nothing for the snow, even when the head is truly close.
- The marker's own "CLOSE CALL +200" banner is gone. The slow motion plays as before, and the bonus shows at the landing.
- The best score is one number for both trails, as before.

Pictures, live left and new right: `markers.jpg`, `snow.jpg` (landings), `passes.jpg` (in the air). `small-phone.jpg` is 568×320, live on top.
