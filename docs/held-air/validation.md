# Held directions at takeoff (AIR2A R3)

Base and rollback: live 446d360777db8690d7d3abe444014d6e51feac06. Limits T1 to T10 were frozen before the first change. Pictures: `before-after-phone.jpg`, `before-after-desktop.jpg` (release builds in Chromium, the same ride in both).

## What changes

- Live ignores a direction held at takeoff until it is let go. Now it turns the rider from the first step in the air, if there is air for one full turn and no rail or box where the rider comes down (`leaveSnow`, `holdTurn`, `railAhead` in `src/rider/rider.ts`).
- A flip has to be asked for: up or down pushed while JUMP is held, or at most `FEEL.heldWindow` (0.22 s) before JUMP or the lip. That is how "a long tuck with JUMP never flips" and "a charged JUMP with a direction flips" fit together: the newer input is the trick, the older one is riding.
- A spin has no such window, as the brief says.
- `FEEL.heldStick` is 0.6 of the stick. 0.65 on a gamepad is 0.59 after its dead zone, so it still does nothing.
- Without the air to start, a hold stays latched like on live, also when it is reversed. Let go right at the lip, it does nothing.
- Off a rail, box or pipe, after a wipeout, in a nose press and with a flick or butter already loaded on that axis, nothing changes.
- From draft PR #130: the raw stick (`holdX`, `holdY`), `holdTurn`, `railAhead` and `latchHeld`. New: `leaveSnow`, `timeHolds`, the 0.22 s rule and the two rules on starting. PR #130 itself is untouched.

## Results

Paired rides, the same input in live and in the change: 13 kickers on both trails, regular and switch, keys, touch and gamepad. Speeds and lines that were not used while building: 10.5, 14.5 and 19 m/s at 0.8 m to one side of the middle, 12.5 and 17 m/s at 0.6 m to the other. The first three showed three small misses that were then corrected (a hold let go at the lip, one step of slack, a reversal without air) and were ridden again. The last two came after that. 67,860 jumps and 21,312 rail, box and pipe rides in each build. "Same" is bit for bit on every step.

| Limit | Result |
| --- | --- |
| T1 long tuck or brake, with and without JUMP | 5,070 of 5,070 the same as live. No flip. Riders who hold tuck and hop: score, finishes and wipeouts the same in every whole run |
| T2 pushed 0.03, 0.1 or 0.2 s before the lip | 5,861 of 5,861 rides with the air turn, all within 3 steps. Wipeouts in the landing 706 and 706. **All wipeouts 740, live 736: see below** |
| T3 charged JUMP and a direction | 10,595 of 10,597 turn. Wipeouts per kind 12 to 276, live's fresh press after the same pop 610 |
| T4 let go 0.1 s before | 5,460 of 5,460 the same |
| T5 nothing held, fresh press, flick, grab | 15,210 of 15,210 the same |
| T6 onto rails and boxes | Keys 8,100: no catch lost, no new wipeout, one fewer, no snap. Long tuck and brake 1,080 of 1,080 the same. **Gamepad with a slow push 8,100: one catch lost, see below** |
| T7 off rails, boxes and pipes | 4,032 of 4,032 the same |
| T8 held, then reversed | Wipeouts 321, 344, 240, 117 and 36, live's fresh press with the same reversal 354, 360, 242, 142 and 48 |
| T9 gamepad 0.40 to 0.65 | 9,360 of 9,360 the same |
| T10 labs | All pass: physics 60, terrain 69, rail 422, controls 150, snowball 503, alpine 126, impact 168, coins 356, gear 17, xp 234, and alpine, impact and xp with `TOUCH=1`. Type check and build pass. No existing check changed. Of the new checks 32 fail on live |

- Flight against live with the same input: height the same in 19,800 of 19,800, airtime within 0.05 s in 19,798. Against a jump with nothing held the 98% limit is missed by live too, because the stick already changes the run-in.
- 30 and 120 frames a second, 3,484 rides each: the same picture.
- Whole runs, 27 scripted beginners and tuck riders: 162 of 162 the same. 120 more on new seeds: 120 the same.
- Browser, one Alpine kicker, keys, touch and a stand-in gamepad: 43 cases, 12 new turns, 31 the same trick, landing and airtime as live.
- `railAhead` takes 1.4 µs a call with Alpine Park's rails and only runs while a hold waits. It makes no objects (about 50 bytes a call of boxed numbers in V8). Game step in the browser p50 1.2 to 1.3 ms in both builds, p95 1.8 to 2.2. Drawn frames on a software GPU p50 443 to 455 ms, live 440 to 449. The first of three rounds had a higher p95 (659 and 560 ms), the other two were equal (478 and 478, 466 and 466).

## Limits missed as written

- T2, 12.5 m/s, one Alpine kicker, left held: 10 rides land a clean 180, let go, and half a second later run into an obstacle that live's rider just passes. Six other rides crash less. No jump or landing got worse.
- T3: 2 rides don't turn, because the flight passes a box. That is the rail rule at work.
- T6, gamepad: in that ride the rider passes the same rail as live, lands a clean 180, still holds the stick, and so takes another line and misses the next rail 1.7 s later. In the first flight after the pop all 8,100 catches and wipeouts are the same.

## For Logen

- A carve held over a lip or a hop now spins, at any length of hold. 48 runs by a scripted rider who only carves and hops (a different carve, charge and rhythm each run): score 123,510 to 228,905, wipeouts 894 to 805, finishes 21 to 16. The same window as for flips could apply to spins.
- The 0.22 s window: the preview also has 0.12 and 0.35 s.

## Not tested

A real iPhone and a real gamepad. On 2026-12-25 Logen asked to keep PR #132 open and unmerged until it is tried on devices.
