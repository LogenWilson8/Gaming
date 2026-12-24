# Directions held through the takeoff

Base and rollback: live 5475623d3cd58ab63ebc20c20e5dec2ac1f866ba. Not tested on a real phone or with a real gamepad.

## Cause

`takeoff()` in `src/rider/rider.ts` latched any direction held at that moment, so that a carve into a jump would not spin the rider. The latch only cleared on a release. A direction held before and through the takeoff therefore did nothing for the whole flight: 0° in 936 of 936 rides with keys, touch and gamepad.

## Change

- A direction held more than halfway as the board leaves the snow turns the rider from the first steps in the air, as a new press does. This uses the raw stick or keys (`holdX`, `holdY` in `src/input/input.ts`), not the smoothed steer, so a direction already let go does not count.
- It starts only with air enough for one full turn: about 0.9 s for a 180 and 1.2 s for a flip. It adds turns while there is air for the next one, then the landing assist finishes. A plain fresh press held to the ground wipes out in 95 of 156 flips on live, so removing the latch alone was not an option.
- It waits when the flight comes down on, or just past, a rail or box.
- Reversing in the air counts at once.
- Unchanged: leaving a rail, box or pipe with a direction held, steering, tuck and brake on snow, jump, DRIFT, grabs, camera, scoring rules.

## Checks

Scripted rides through the game's own input code, both trails, regular and switch. Kicker lines on which a rider who holds nothing already crashes are left out.

| Check | Live | Here |
| --- | --- | --- |
| Held through the takeoff, 10.5 to 19 m/s, six directions: rides that turn | 0 of 672 | 618 of 672, the rest lack the air |
| Wipeouts in those rides | 0 | 0 |
| Sketchy landings in those rides | 30 | 24 |
| Rails and boxes, 8,100 approaches: catches lost, new catches, new wipeouts | | 0, 0, 0 |
| Beginners, 192 full runs: finishes, wipeouts | 175, 46 (start moved 1 mm: 162, 48) | 172, 47 |
| Riders who hold tuck, 48 full runs: finishes, wipeouts | 44, 2 | 46, 3 |

- Same ride as live, bit for bit: let go 0.1 s before the takeoff, a 30% push, the gamepad's tuck trigger, a new press in the air, a loaded flick, a grab with nothing held, butters (312 rides each), 162 full runs without the new input, and 120 pipe rides up to their first ordinary jump.
- Height and airtime within 0.05 m and 0.05 s. The heading never jumps and the turning speed stays inside live's limits. 30, 60 and 120 frames a second give the same result.
- `controls:lab` has a new section. 19 of its checks fail on live, all pass here.
- Release build with real touch, key and gamepad events: up, down, left and right turn the rider, nothing held gives the same ride as live.

## Known

- Holding tuck over a big jump is now a front flip and scores as one. Riders who hold tuck all the way score about twice as much.
- A direction held and then reversed in the air crashed in 38 of 220 rides at 17 m/s. On live the turn starts only with the reversal, and 4 crash. The same reversal after a fresh press crashes in 58 on live.
- A gamepad stick still two thirds over one step before the takeoff can nudge the rider by up to 3°. No trick is named.
- In one set of 162 full runs with held directions, finishes went from 145 to 144 and wipeouts from 198 to 192.

![Up held on the stick, phone](held-up-phone.jpg)
![D held, computer](held-right-desk.jpg)
