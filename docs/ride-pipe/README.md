# Keep an aligned tuck through pipe returns

An aligned tuck now retains the same capped recovery as coasting on a clean drop back over the coping. Returning down a curve uses tucked air drag. Climb, pump impulse, brake and launch rules are unchanged.

After a clean coping air, compare the board with its takeoff line in either stance. A tuck retains normal recovery within the clean yaw window, fading to the old tuck rule by bail yaw. Braking still reduces recovery. There is no change to pitch grading or automatic stance selection. Below the lip, only a descending tuck on the curve without braking gets the regular tucked drag. The pump force and upright friction are unchanged.

## Comparison with 9d4bdd0

720 sloped pipe comparisons against #138 retained the same first launch, peak wall height, re-entry step and state sequence. All 144 coasts and 144 brake runs matched. Without pump force, an 8 m/s entry returned at 6.930 → 6.968 m/s on the 4 m wall and 6.843 → 6.889 on the 6.5 m wall.

Chromium touch emulation at 844×390, through Ride. Mountain Run returned at 12.85 → 13.02 m/s with a pump after turnaround and 11.87 → 12.34 m/s tucked over the coping. Both coping runs launched on step 43 and returned on step 159. The private comparison uses a one-time start position and speed after tapping Ride. A scripted input then drives the normal fixed-step simulation for these measurements.

| Live source | Feature |
| --- | --- |
| ![Before](before.webp) | ![After](after.webp) |

Build and 11 lab runs passed. Run `npm run terrain:lab` for the focused checks.

Four sustained-tuck traces differed by up to −0.004 m/s at the sampled foot of the wall. The faster return can change the timing of subsequent walls. No new landing penalties or stance corrections. No real-device results yet.
