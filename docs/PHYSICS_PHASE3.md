# SEND IT physics, phase 3: air, landings and rails

Logen's "master gameplay physics overhaul" brief. Phases 1 and 2 (PRs 14 and 15)
already rebuilt ground riding and terrain transitions, so this pass covers what
was left: air control, landings and rails. The rest of the brief was checked
against the labs and left alone where it already worked.

## Baseline (before this pass, commit 38b2489)

- `npm run build`, `npm run physics:lab` and `npm run terrain:lab` all pass.
- In game: full straight run finishes in 43.7 s, 79 km/h top speed, no bails,
  finish speed 49 km/h. Pipe and rail are both reached.

## The five biggest problems found

1. **Landings gave free speed.** At touchdown the speed into the slope went
   through the same "redirect" used for smooth transitions, so any landing whose
   impact was under half the speed along the slope was turned into extra speed
   (about +0.3 to +0.7 m/s per ollie or kicker landing). File: `rider.ts`
   (`land`, `ridePhysics`).
2. **Landings were judged against the horizon, not the slope.** The board's
   pitch in the air was measured from level and the board relaxed to level in
   the air, so the nose angle on a 30° landing was never really checked, and
   edge tilt was ignored. File: `rider.ts` (`land`, `predictLanding`, visual
   normal).
3. **The board was snapped straight.** In the last 0.32 s the assist pulled the
   heading onto the travel line and levelled the nose with exponential snaps,
   and after touchdown the board was swung straight at rate 10. The brief asks
   to avoid snapping into a perfect landing. File: `rider.ts` (`airPhysics`,
   `ridePhysics`).
4. **Arbitrary landing speed cuts.** Speed was multiplied by up to 0.7 above a
   5 m/s impact and by 0.85 on any sketchy landing, regardless of physics.
   File: `rider.ts` (`land`).
5. **Rail entry reset momentum.** Grind speed was capped at 8.5 m/s on entry
   (and 10 m/s during the grind) and cut by a flat 6 to 18%, and the rail assist
   kept pulling you toward the rail while you carved away. Files: `rider.ts`
   (`tryGrind`, `grindStep`, `railMagnet`), `tuning.ts`.

## What changed

- **Board attitude in the air** (`airUp`): the board leaves tilted like the
  snow it left and the rider tilts it toward the slope it will land on, at most
  1.6 rad/s (`airAttitudeRate`). The landing slope comes from the flight-path
  sweep that already predicted touchdown time. Spin and flip angles are now
  measured in that frame, and the model is drawn in it (it used to relax to
  level).
- **Touchdown grading** (`gradeTouchdown`): heading against the travel direction
  along the landing slope (switch still counts as straight), nose against the
  slope, edge tilt against the slope. Same clean/sketchy/bail thresholds as
  before.
- **No snapping**: the in-air heading trim is limited to 1.1 rad/s
  (`airYawTrim`), nose levelling to 1.6 rad/s (`airPitchTrim`), and the
  post-landing swing to 3 rad/s (`landAlignRate`). The rotation assist itself
  (torque-limited, finishes spins and flips you committed to) is unchanged.
- **Landing physics**: the legs absorb all the speed into the slope, then the
  board slapping the snow loses `landMu` (0.1) × impact of speed along the
  slope. A crooked board loses more by skidding until it is straight (the
  existing edge grip does that). No more multipliers.
- **Rails**: on contact the rail stops the part of your speed across it and you
  keep the part along it, less friction on that impact (`railEntryMu`). No speed
  caps; gravity and rail friction set the grind speed. The ground rail assist
  switches off while you steer away. Dead balance-meter code removed.

## Results after

- Build, physics lab and terrain lab pass. Ground riding, carving, braking,
  pipes, quarterpipe, banks and ramps are unchanged (same numbers as baseline).
- Landing lab: 0°, 15°, 30° and 40° landings are clean with no bounce; speed
  after touchdown 8.4 / 10.7 / 14.1 / 17.4 m/s (before 8.5 / 10.6 / 13.7 / 18.1).
- Big rollers lab: 60 km/h vs 70 before. Those rollers launch you at 79 km/h
  (centripetal need about 3.5 g over the crest), and each landing now costs
  speed instead of adding it.
- In game: run finishes in 42.8 s, 77 km/h top, no bails, finish 68 km/h
  (rail no longer caps speed). Pipe and rail reached; score 1540 vs 1570.
- Tricks with a normal wind-up (360, front flip, grabs, 180s) give the same
  results as before. Over-loading a wind-up for the air you have still comes up
  short and bails, by design.

## Still open

- Real-time feel on a phone has not been tried (headless testing runs about
  1 fps); landings may feel a little stricter on crooked spins.
- Pop height (3.6 to 6.2 m/s, up to about 2 m) is higher than a real ollie;
  left as is because rail and feature spacing are built around it.
- Natural walls steeper than about 45° still use capsule contacts.
