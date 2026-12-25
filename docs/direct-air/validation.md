# Direct air control (AIR2C)

Everything down to "Known limits" is the first version (95c0b09). The refinement has its own part at the end.

Base and rollback: live 446d360777db8690d7d3abe444014d6e51feac06. PR #132 (AIR2A R3) was a reference only and stays open and unmerged. Pictures: `before-after.jpg` (release builds in Chromium, the same ride in both).

## What changes

- A direction held as JUMP is let go, or as DRIFT pops, turns the rider on that physics step, however long it was held. It turns for as long as it is held. Letting go or pushing the other way slows and reverses it (`latchHeld` and `airPhysics` in `src/rider/rider.ts`).
- Queued rotations are gone: the flick detector, the wind-up with its label, trick swipes on snow and in the air, and the extra 1 m/s for a loaded flip. A push let go before the pop does nothing.
- Riding off a lip without a pop never turns, however long a carve, tuck or brake is held. Let go and push again and it does.
- Two pops don't flip from a hold: one with under `FEEL.flipAir` (0.85 s) of air, and one that comes down on a rail or box. Without the second rule up and down cost 200 of 258 rail catches. Spins have no such rule.
- The air reads the stick or keys without the steering's smoothing and the keys' ramps (`airX`, `airY`).
- A spin held past full speed still gains `FEEL.spinBuild` (3 rad/s²), up to the speed the landing assist could already use (`FEEL.assistBoost`), and eases back before the landing. Without the queue a held spin stopped at 720. Now 900 and 1080 fit the biggest jumps.
- Stick up stays a front flip and down a back flip (Logen, 2026-12-25).
- Unchanged: landing assist, takeoff speed and path, grabs, rails and boxes themselves, pipes, riding on snow, scoring rules.

## Response, apart from the length of the turn

One Alpine kicker at 19 m/s, regular and switch, the same on touch, keys and a stand-in gamepad. 0 = the first physics step in the air.

| Input | Live: first turn | New: first turn | Live: 90°, 180°, 360° | New: 90°, 180°, 360° |
| --- | --- | --- | --- | --- |
| Left held 1 s, then JUMP | never | step 0 | never | 0.45, 0.68, 1.08 s |
| Up held 1 s, then JUMP | never | step 0 | never | 0.42, 0.63, 1.10 s |
| Left pushed 0.1 s before the pop, kept | step 1 | step 0 | 1.35, 2.65 s, never | 0.45, 0.68, 1.08 s |
| Up pushed 0.1 s before the pop, kept | step 0 | step 0 | 0.73, 1.35, 2.62 s | 0.42, 0.63, 1.10 s |
| Left pushed in the air, touch | step 2 | step 1 | 0.50, 0.73, 1.23 s | 0.47, 0.70, 1.10 s |
| Left pushed in the air, keys | step 0 | step 0 | 0.47, 0.70, 1.20 s | 0.45, 0.68, 1.08 s |

The step left on touch and the gamepad is the thumb's own way out of the dead zone (0.05 s to full in the test).

## Results

Paired rides, the same input in live and in the change.

Kickers: 13 on both trails, regular and switch, 4,602 rides in each build. Keys at 10.5 m/s, a gamepad at 18 m/s and touch at 14.5 m/s, off the middle of the ramp.

| Input | Rides | Tricks, live and new | Wipeouts, live and new |
| --- | --- | --- | --- |
| Nothing held, or a grab | 234, all the same bit for bit | 0, 0 | 36, 36 |
| Carve held for long, no JUMP | 260 | 0, 0 | 10, 10 |
| Tuck or brake held for long, also wobbling, no JUMP | 364 | 90, 0 | 68, 10 |
| Direction let go 0.1 s before the pop | 312 | 284, 0 | 51, 51 |
| Held through JUMP, let go 0.25 to 0.8 s into the air | 936 | 927, 936 | 165, 165 |
| Held through JUMP all the way to the snow | 1,092 | 333, 1,005 | 118, 446 |
| Pushed in the air and held to the snow | 624 | 624, 624 | 266, 256 |
| Butter, then a pop with the stick held to the snow | 156 | 156, 156 | 13, 22 |
| Pushed one way, then the other | 624 | 494, 606 | 150, 127 |

- Of the 936 held and let go, 882 turn on step 0. The others leave the lip before JUMP is let go.
- No snap: a spin never gains more than 0.25 rad/s in a step and a flip 0.32, the live rates. The height is within 0.011 m of live and the airtime within one step, except where a carve changes the run-in (0.08 s).
- Passive tuck: live's 90 tricks came from a wobbling thumb that counted as let go and pushed again.
- Jumps at rails and boxes (T6), 9 m/s on keys and 15 m/s on touch, 5,400 rides: nothing held 1,080 of 1,080 the same. Up or down held: caught 1,154 on live, 1,292 now, none lost. Left or right held: caught 891 and 891, 2 lost and 2 gained at 15 m/s. **Of those 891, 29 come off crooked and crash on live and 108 now**, because the held spin goes on onto the metal. Largest turn in a step 0.14 rad on both.
- Leaving rails, boxes and pipes with a direction held, 2,112 rides: 1,536 the same, wipeouts 398 on live, 332 now.
- Whole runs, 25 scripted riders, both trails, two seeds, 100 runs: riders who only tuck, steer, brake or do nothing are the same in 20 of 20. Riders who jump and trick: score 202,925 and 193,325, wipeouts 139 and 136, finishes 75 and 75. **Riders who hold tuck or a carve and keep pressing JUMP now turn on every hop, as asked: score 15,635 and 46,560, wipeouts 209 and 203. Those who hold tuck wipe out more, 17 and 44, and those who carve less, 192 and 159.**
- Longest spins: the three biggest Alpine jumps at 22 and 24 m/s, regular and switch. Held for 1.9 s, 11 of 12 land a 900. Held for 2.2 s or to the snow, 4 of 12 land a 1080 and the others a 900 or a crash. Live's queue also reached a 1080 only on these.
- Browser, release builds, one Alpine kicker, touch, keys and a stand-in gamepad: up or down held 2 s, then JUMP, flips from the first step and lands clean; left held 0.7 s lands a 360; riding off the lip never turns.
- Labs, once on the final code: rail 422, controls 137, snowball 503, physics 60, terrain 69, impact 168, alpine 126, xp 234, gear 17, coins 356, all pass, and impact, alpine and xp again with `TOUCH=1`. Type check and build pass. In `controls:lab`, `alpine:lab`, `rail:lab` and the contact tests, checks that flicked the stick now hold it, because the flick is gone. No limit was loosened, except that the snow close-call check in `alpine:lab` skips lines within 2 cm of its edge, as its neighbour does.

## Known limits

- A direction held all the way down to the snow can crash, as a fresh push in the air does on live. Let go 0.25 to 0.8 s into the air it lands as often as live.
- A spin held onto a rail or box is caught as often as live but can come on crooked and fall off: see T6. On live a direction held that long did nothing.
- Not tested on a real iPhone or a real gamepad.

# Refinement: landings, rails and ground flips

Asked for by Logen on 2026-12-25, 07:26 and 07:44 UTC. Compared with the first version and with live, the same input in each.

## Cause

- Rails: all 108 crashes were clean catches by a board still turning. Metal catches a board that turns faster than 2 rad/s and swings it on a quarter, across the rail, and a rail or box whose end is level with the snow then throws the rider.
- Landings: with 0.3 to 0.6 s left, the assist chased the next half turn when there was no air for it, or could not brake in time.
- Ground flips: a flip needs about 0.94 s at full speed. A jump held 0.2 to 0.33 s off flat snow has 0.83 to 0.94 s, and a diagonal stick turned slower still.

## What changes

- `spinSettle`, `settleEase`, `settleAccel`: in the last 0.6 s before the snow, a stick eased off or let go settles the spin on the half turn within reach. A stick held right over is as before.
- `railTime`: onto a rail or box this also happens with the stick held, and the board slows to under 2 rad/s before it touches.
- `flipTight`, `flipTightAir`: a flip held through a pop with 0.85 to 1.15 s of air turns up to 10% faster, also with a diagonal stick.

## Results

| Rides | Live | First version | Refined |
| --- | --- | --- | --- |
| The 891 catches that showed the fault: crashes | 29 | 108 | 0 |
| All spins onto rails and boxes, 2,330 catches, 9 to 15 m/s, touch and keys: crashes | 291 | 360 | 0 |
| Spin eased off or let go with 15 to 75% of the air left, 360 kicker rides: crashes |  | 33 | 6 |
| The same rides: landed within 9° of straight |  | 54% | 81% |
| Jump held 0.2, 0.27, 0.33 s on flat snow, stick up, 32 each: clean flips | 0 (needs a flick) | 0, 0, 20 | 8, 24, 32 |
| The same: crashes | 0 | 32, 8, 8 | 8, 0, 0 |
| Leaving rails and boxes with a direction held, 1,056 rides: crashes | 72 | 68 | 64 |

- Unchanged from the first version, bit for bit: nothing held, riding off a lip in a carve or tuck, a direction held to the snow, butters, and up or down in kicker air. The first turn is on the same step in all 380 paired kicker rides, and airtime is within one step.
- Rails: no catch lost or gained against the first version. Rides that miss the rail or come down unfinished still crash: 172 of 1,080 at 9 m/s, 253 at 15 m/s.
- Largest turn in a step onto rails 0.148 rad, as before.
- Browser, release builds, emulated phone touch: up, or up and right, through a jump on flat snow (0.85 s of air) wiped out in the first version and lands clean now.
- Labs, once more on the final code: rail 430, controls 142, snowball 503, physics 60, terrain 69, impact 168, alpine 126, xp 234, gear 17, coins 356, and impact, alpine and xp with `TOUCH=1`. The new rail and ground flip checks fail on the first version; the landing help was compared on kickers.

## Limits

- Logen tried the refined preview on the iPhone on 2026-12-25 and approved the release.
- Let go in the last 0.3 s there is often no time left: those are the 6 crashes.
- Up or down tapped for 0.2 s in the air toward a rail is caught 52 times, live 212, as in the first version. Held for 0.67 s it is equal.
- Side effect: a push of about 0.2 s through a tap hop unwinds and lands straight; before it was a sketchy 180.
- Not tested on a real gamepad.
