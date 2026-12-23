# Coins: evidence

- Base and rollback: live 1176fde4b697b1253707f4c07defb8413c52db19 (`index-CQAHMSd-.js`). This change: `index-CKfmdEZ2.js`, sha256 `0293baf0cf305d4bb787e02b0bb3a8a53ef98067a1a802ed5cebb1a4ccd99b0d`. Every check below uses these two normal builds. The earn table and the pictures come from the build before the save was hardened (`index-CtzPJoRb.js`); the formula and the row they show did not change.
- No physics, rider, camera, control, scoring, audio or world file changed. No new package, asset or request.

## Earn formula

20 coins for the finish, plus 1 for every 75 points up to 80 more. 50 once per trail. Nothing without about 1 s of riding input.

| Scripted riders, finished runs | Mountain Run: median score (range) | Alpine Park: median score (range) | Coins at the medians |
| --- | --- | --- | --- |
| No input at all | 1,375 | 560 | **0** |
| Steering corrections only | 320 (0 to 1,550), 20 runs | 485 (170 to 890), 12 | 24, 26 |
| Beginner: a few jumps | 1,105 (540 to 3,190), 18 | 1,480 (760 to 2,395), 16 | 34, 39 |
| Casual: jumps and tricks | 3,170 (1,380 to 6,240), 18 | 3,120 (1,130 to 4,825), 12 | 62, 61 |
| Skilled: a trick on most jumps | 4,945 (2,230 to 10,100), 19 | 5,665 (3,450 to 7,640), 16 | 85, 95 |

These are random scripted riders, 14 to 20 tries each, not people. The hill alone gives up to 1,375 points, so the score can't show who rode; the input does.

## Checks

| What | Result |
| --- | --- |
| `npm run coins:lab`: rules in Node, then the ledger in a real Chrome | 137 of 137 |
| 192 payouts from 8 threads at once, 96 of them for the same 12 runs | exact total, 109 rows, one bonus |
| Same run asked for 24 more times, and again after 41 newer runs | paid once |
| Finish, and 12 finishes in a row, both trails | one payout each |
| Restart, main menu, reload mid-run; reload or restart between the line and the sheet; moved to the line | nothing paid |
| Page reloaded in the same moment as the payout, 6 times | paid once or not at all, never twice |
| 4 real tabs finishing together, 3 times | 12 payouts, one bonus |
| Really full 120 MB disk | nothing written, earlier coins kept, next run pays |
| Write that dies between a run and its bonus | neither is kept |
| Newer save, 22 kinds of bad row, wrong store shape, balance too large to count, storage missing or forbidden | nothing written, save untouched, sheet still works |
| Bad score, time, length, top speed, trail, coins or run id; a repeat of a run with other numbers | refused, nothing written |
| Error thrown while opening, starting the write, reading, or adding either row; database closed before the write | an answer, nothing half written, no uncaught error |
| Opening blocked by another tab, or never answered | "Couldn't save the coins" after at most 10 s, and not paid if it opens later |
| Ledger held by another real tab | "Couldn't save the coins" after 10.5 s in the game, not paid later, next run pays |
| Browser neither stops nor finishes a write | "Not confirmed. See your next total" after at most 13 s |
| Site data cleared during 8 payouts | always an answer, then earning starts again from 0 |
| No random numbers for the run id | the run finishes as usual, unpaid |
| Payout, then live's build, then this build again | coins untouched, earning carries on |
| Settings, best score, friends and trail keys | byte for byte the same |
| Best score of 99,999 and a friend link worth 500,000 | pay nothing |

The whole-game rows are 60 checks in the release build. The lab was also run against 14 copies of `coins.ts` with one safeguard broken in each: 13 were caught. The miss is the line that closes the database when a newer game asks for it, which only makes the other tab wait up to 13 s.

## Riding

- 6,400 frames (8 rides, both trails, touch and keys) against live: 0 differences in play, camera, scene, powder, sound, text, shared random numbers and 196 drawn pictures. The Coins row itself is left out of the text, and the clock that seeds the sound is fixed the same way in both. A speed changed by 0.000001 m/s is caught.
- Four whole runs with real fingers or keys end with the same time, top speed, score and position as on live.

## Results sheet

`before.jpg` and `after.jpg`: 667×375, 844×390 and 1280×720 after the same ride. The row is announced politely by screen readers. At 667×375 both buttons now fit without scrolling; live cuts off Ride again. At 568×320 the sheet still scrolls, by 48 px instead of 99.

## Limits

- Browser emulation only. Not tested on a real iPhone or in Safari.
- Coins live only in this browser's storage on this device. The browser or the player can clear them, and nothing brings them back. The game does not promise to keep them.
- A reload in the same instant as the payout can lose that run's coins. The row says Saving… until the browser reports them written.
- The save is on the player's device and can be edited there.
