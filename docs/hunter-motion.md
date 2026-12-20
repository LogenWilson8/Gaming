# SEND IT | Hunter movement plan

The first pass focuses on the rider silhouette, contact with the board and motion continuity. Hunter uses new Blender geometry on the existing Remy bind skeleton. Run `blender -b -P scripts/hunter.py` from the repository root to regenerate the game asset. The GLB contains the skinned rider. The game poses it live using the board, knees, shoulders and wrists. The separate Blender file contains a baked study with a simplified board material.

## 1. Establish a repeatable baseline • completed locally

With Vite running, open `/scripts/grab-lab.html`. The lab simulates a drop using Rapier at 60 Hz and updates the rider at 30 and 60 Hz. It checks Indy, Melon, Stalefish, Nose, Tail and a change from Indy to Melon. It checks release and measures wrist and ankle error after settling, from step 26 to 79 while the grip is at least 99% closed. The thresholds are 20 mm at the wrist and 5 mm at the ankle. These measurements concern joint targets. Check the actual glove surface separately.

All 12 cases passed. Peak measured errors were 11.12 mm at a wrist during a switch and 1.05 mm at an ankle. Controls and rails passed. The production build succeeded. Physics and terrain measurements matched e7133c8, including the 3 m drop whose label predicts refusal but whose result is a clean backflip. Reproduce that separately before changing flip eligibility.

| Rider asset | Triangles | Mesh primitives | Joints | Bytes |
| --- | ---: | ---: | ---: | ---: |
| Remy | 37,240 | 12 | 67 | 2,251,084 |
| Hunter | 7,224 | 4 | 25 | 329,908 |

## 2. Test the actual phone and inspect contact • pending

Record the same downhill line on an iPhone in landscape at Medium on each version. Warm the device for one run and compare three matched runs. Log median and 95th percentile frame times, frames over 33 ms and memory over repeated restarts. Compare with the reported 58 fps baseline. Profile the slowest frames before changing graphics quality. The smaller asset alone cannot establish a frame rate.

Ride both stances. Hold JUMP and push down, carve, release over a kicker, grab and change edges. Review the side and chase views at slow speed. Check glove penetration, boot separation, coat clipping, helmet fit and the transition back to snow. Test short taps separately from sustained holds. The current build retains the existing DRIFT plus down shortcut. Resolve that conflict with the intended slide-only mapping in a separate controls pass.

## 3. Confirm takeoff and landing mechanics • pending

Capture stick direction, stance, pitch velocity, eligibility, assist target and landing normal on each fixed step around takeoff. Replay matched forward and switch attempts on flat snow, the short drop and Alpine kickers. Separate a true pitch reversal from an inverted visual or a mislabeled trick. Add a failing replay before changing direction logic.

Test early release, late release and a held grab through touchdown. Check that downward velocity drives compression and recovery without changing travel distance, landing grade or rail entry. Preserve the 8 cm rail displacement limit. Any future change to airborne inertia should compare equal takeoff velocities and angular momentum for tucked and extended poses, with no extra impulse from pressing GRAB.

## 4. Release and monitor

Run controls, physics and the production build before committing. Include rail and terrain checks for shared rider changes. Compare the published asset and phone traces against the local build. If a presentation regression appears, restore Remy as the first loader choice while isolating the cause. Keep mountain and scoring work separate.
