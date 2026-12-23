# P1a clean pipe re-entry: evidence

- Base and rollback: live a28db253f8cc67ffdca2d253f8d5c8e9a1e8e362 (`index-DK1mP0Pz.js`). This change: `index-DEBWIfLj.js`, sha256 `a5233e91e28ddc48572b9d5ecf0891722ec122cdd7fa8429835bfae19f1629bb`.
- Scope: `pipeAirStep` in `src/rider/rider.ts`, two numbers in `src/config/tuning.ts`, three checks in `scripts/terrain-lab.ts`, docs. Friction, pump, launch, taper, jump and steering code is untouched.
- Rule: after a clean landing back in over the coping, `vs² + 0.5 × (1 − tuck) × (1 − brake) × vn²`, at most 0.75 m/s more, same direction. Nothing for sketchy landings, bails, or rides that never clear the coping.

## Speed at the foot of the wall, no input (m/s)

| Wall | Entry | Live | P1a | Tuck |
| --- | --- | --- | --- | --- |
| Run quarterpipe | 12 | 7.98 | 8.54 | 9.32 |
| Alpine wall | 12 | 7.36 | 7.95 | 8.48 |
| Alpine quarterpipe | 14 | 9.39 | 9.95 | 10.86 |
| Run quarterpipe | 10 | 7.71 | 7.89 | 9.20 |
| Run halfpipe | 14 | 10.31 | 10.53 | 12.54 |

## Gates, 107 planned rides and 38 reconstructed ones

| Gate | Result |
| --- | --- |
| Full tuck, both, brake, sketchy, and rides below the coping equal live on every frame | 87 of 87 |
| Equal to live up to the first re-entry | 145 of 145 |
| No energy added at touchdown; gain 0 to 0.75 m/s; no reversal | 95 of 95 landings |
| Launches at the lip, live height, live speed rule | 114 of 114 |
| No rolled exit becomes airborne, no new bail | 145 of 145 |
| Timing within one step of live given the same added speed | 145 of 145 |
| No input never beats tuck | 16 of 16 |
| Target of 0.5 to 0.75 m/s | 3 of 3 |
| Same order of events | **143 of 145** |

The two misses are late, no-input drops on Alpine Park (wall at 11.5 m/s, quarterpipe at 14 m/s). Live flies off the taper; P1a rolls out. Logen accepted these two on 2026-12-23.

Later launches: 12 extra halfpipe rides with no input until the first re-entry, then tuck. The second launch comes 50 to 117 ms earlier with 0.23 to 0.73 m/s more lip speed. All 12 match live given the same added speed to the step, and keep the launch rule and event order.

## Labs and browser

- Build passed. Nine lab runs: 1,671 passed, 0 failed (3 new).
- Chromium emulation, 844×390 touch and 1280×720 keys, both trails: 32 of 32 general checks (menu, Drop in, turns, JUMP, GRAB, landing, Restart).
- 20 pipe rides per build with real keys or touch (no input, stick up, JUMP held, steering after landing, stick down in the air): same states as live in all 20. No page errors.
- Pictures: live above, P1a below, same ride and step.

## Limits

- The original 38 traces are missing. The 38 rides here are representative, not the historical set.
- Holding down in the air is a flip and crashes on two of the walls, on live too. Braking is therefore also checked at touchdown only, in `terrain:lab`.
- Browser rides after the first share one page, so their starts differ from live by up to 0.6 mm.
- Rides that turn round below the lip are unchanged. That is P1b.
- No real phone and no graphics card: feel and frame time are not tested.
