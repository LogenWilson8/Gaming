# Hunter on snow

Mountain Run, Chromium touch Medium at 844 × 390. Each pair starts at the same point after RIDE, with the same imposed rolling bail. The camera follows the rider from a fixed offset. The test steps simulation and shell at 60 Hz and draws selected frames without the live particle trail or HUD. The game draws continuous motion. These images cannot measure phone performance.

| Elapsed after contact | Protected branch | Tumble |
|---|---|---|
| Slow · 0.55 s | ![](before-slow33.webp) | ![](after-slow33.webp) |
| Slow · 1.45 s | ![](before-slow87.webp) | ![](after-slow87.webp) |
| Fast · 0.22 s | ![](before-fast13.webp) | ![](after-fast13.webp) |
| Fast · 0.60 s | ![](before-fast36.webp) | ![](after-fast36.webp) |
| Fast · 0.82 s | ![](before-fast49.webp) | ![](after-fast49.webp) |
| Fast · 1.65 s | ![](before-fast99.webp) | ![](after-fast99.webp) |

The first section of `snowball:lab` measures every drawn pose on a 12° slope. The two quick runs also start switch.

| Entry | Steps at 60 Hz | Fully covered | Largest visible turn per step | Lowest deck sample before exit |
|---|---:|---:|---:|---:|
| 4 m/s | 150 | 0 | 0.119 rad | −24 mm |
| 4 m/s, JUMP | 103 | 0 | 0.157 rad | −24 mm |
| 15 m/s | 150 | 34 | 0.210 rad | −23 mm |
| 15 m/s, JUMP | 103 | 24 | 0.226 rad | −23 mm |

Snow packs at 7 m/s of glide speed. An approach at 15 m/s that comes up short on a level rail loses speed to 6.18 m/s on snow. All six such test cases miss the rail, recover for 150 steps without a shell, and return to riding. The rail and impact labs check rolling recovery separately from visible snow. A natural fast edge catch on open snow still gets the handspring. The two optional practice routes in the private build trigger one rolling fall after RIDE. The root game has no staged fall.

## Rear arm

Same run and camera as above, using the right turn after RIDE and the jump preload. The second pair reverses travel relative to the board. The hand travels with the forearm even on the high backswing.

| Action | Protected branch | Limited wrists |
|---|---|---|
| Carve | ![](before-back.webp) | ![](after-back.webp) |
| Switch load | ![](before-switchload.webp) | ![](after-switchload.webp) |

At the end of a free swing, shoulder extension eases out and elbow position absorbs further motion. An active grab and a hand plant override that easing. Their angles have more room to follow contact. There is no extra input filter. `gear:lab` measures the real glove axis against each forearm throughout direction, preload, spin and rail sweeps at 30, 60 and 120 Hz.
