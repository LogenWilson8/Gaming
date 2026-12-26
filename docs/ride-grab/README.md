# Let grip reach shape spin and flip wind-up

Move the board a little sooner on binding grabs and later on tip grabs. Blend the response away before settling. Keep stick commands, angular momentum and landing grades independent of the grip.

In free flight, grip closure and the square of the hand’s reach along the board change how quickly a turn winds up. The maximum lead is about 18 ms and a reach to either tip trails by about 16 ms. Only the change in this angular displacement affects yaw and pitch. The response opens out before the 0.6 s settling window and stays off for pipe airs and rescued falls. No change to controls, trick totals, catches or landing thresholds.

## Comparison with 9d4bdd0

2,688 matched drops against #138, including both stances, grab changes, reversals and held grabs. All 1,858 ride-outs, 830 bails and trick records matched. The first 16 active frames at full input gave Indy / neutral / Nose angles of 36.59° / 32.47° / 28.73° in spin and 46.34° / 41.13° / 36.39° in flip.

Chromium touch emulation at 844×390, through Ride. On the third Mountain Run jump, Indy led live by 7.2° and switch Nose trailed by 6.5° after 35 frames. Each pair landed on the same step. Two simultaneous touches changed Indy to Nose mid-spin, released cleanly and rode out. The private comparison uses a one-time start position and speed after tapping Ride. A scripted input then drives the normal fixed-step simulation for these measurements.

| Live source | Feature |
| --- | --- |
| ![Before](before.webp) | ![After](after.webp) |

Build and 11 lab runs passed. Run `npm run terrain:lab` for the focused checks.

A blocked purchase first took 876 ms under concurrent browser load (820 ms ceiling). With that load cleared, the unchanged coins lab passed 356/356 at 602 ms. Wind-up stays neutral on short hops and pipe airs. Live held-grab penalties still apply. No real-device results yet.
