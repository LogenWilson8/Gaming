# SEND IT physics, second-pass review

Logen's "second-pass physics review" brief. On top of that, Logen gave
feedback on how the board tips onto its edge. Base: live branch at f2adc40.

## Baseline

`npm run build`, `npm run physics:lab` and `npm run terrain:lab` all pass, and
the results match phase 4. In game: full run 42.8 s with no bails; pipe and
rail reached; both down rails grind.

## 1. Normal riding vs pipe physics (`ridePhysics` vs `pipeStep`)

| Area | Finding | Action |
|---|---|---|
| Momentum entering and leaving pipes | New lab test 8: ride→pipe +0.000 m/s, pipe→ride −0.009 m/s (quarterpipe straight and at 45°). Halfpipe airs: pipe→air −0.11, air→pipe −0.16 m/s; the second is the landing friction below. | Fine as is. |
| Gravity | Both use g = 9.81. The pipe projects it analytically onto the wall; riding gets it from Rapier plus the surface redirect. | Fine as is. |
| Friction and braking | Both use Coulomb friction scaled by the load into the snow, with the same skid brake. The pipe was missing the edge's extra friction. | Same law now: `snowMu + edgeMu·edge + brakeMu·brake`. |
| **Steering** | The pipe turned the velocity at a fixed 1.5–2.6 rad/s the instant you touched the stick: 2.37 g sideways in the first 0.1 s, above the edge's grip limit (carveG 2.1 g). On the snow the edge rolls on over time (1.05 g in the first 0.1 s). | The pipe uses the same edge model now: the edge rolls on progressively, grip limits the turn to carveG, and you can still pivot at a crawl. New numbers: peak 2.09 g, 1.32 g in the first 0.1 s. |
| **Re-landing in the pipe** | A sketchy landing back in the pipe cut speed by a flat 20%. On the snow, landings use impact friction (phase 3). | The pipe uses the same impact friction now (`landMu` × impact). |
| Board orientation | After rolling out of the pipe, the first ground probe used the contact normal from *before* the pipe. | The hand-off now sets the contact normal to the snow you rolled out onto. |
| Halfpipe speed check | Above 9 m/s down the pipe, speed is gently capped (3 m/s²) so you get more walls in. | Left as is, flagged: it's a gameplay assist, not physics. |

The two systems stay separate. The pipe is analytic and the run uses the
capsule. They now share the same edge, friction and landing laws.

## 2. Terrain sampling (`probeGround` and the four-point board plane)

- **Misses**: if any of the four samples missed, the board flipped to the
  single contact normal for that step. Now a missed sample is replaced by the
  centre contact point, so the plane still comes from real snow.
- **Edges**: the hand-over between the fitted plane and the contact normal
  was a hard switch (agreement over 0.9 or not). It is now a smooth blend
  between 0.86 and 0.94.
- **Board dimensions**: the samples sit at ±0.7 m along the board and ±0.2 m
  across it. The 156 cm board's contact points are about ±0.6 m and its edges
  about ±0.13 m. I tried the true size, and the board normal got jumpier on the
  bank tests (2.2°→2.5° and 3.1°→3.4° worst step), because the terrain mesh
  uses ~2 m triangles. I kept the wider stance and documented why in the code.
- **Steep slopes**: new lab test 10 puts the board normal within 0.0° of the
  true slope on 25° and 40° traverses. Riding along a 0.3 m step edge stays
  stable, and rolling off a 0.25 m drop stays on the snow with a 0.6° step.
- **Visual vs collision geometry**: they are built from the same meshes
  (checked in phase 2). This pass found no mismatch.

## 3. Ramp and quarterpipe transitions

- Flat-to-curved, diagonal and vertical approaches: lab tests 1, 2 and 8. The
  wall climbs reach 87–95% of the no-friction height, and the hand-offs keep
  their speed.
- The diagonal exit comes out at −47°/−48° instead of a mirrored −45°. That is
  real physics, not a bug: friction always opposes the velocity, and at the
  top of the climb the velocity is all along the wall, so it costs a little
  more along-the-wall speed.
- Landing on a curved transition (new lab test 11): at 10 m/s you land 0.43 m
  up the wall, clean, with no bounce. The speed into the wall is absorbed and
  the speed along it is kept, less landing friction.

## 4. Frame-rate independence

- Physics: fixed 1/60 s steps from an accumulator, with interpolated
  rendering. Render delta is capped at 0.1 s, so a long stall slows the game
  down instead of making it jump.
- Input smoothing (`input.ts`) is rate-limited by dt, and all pose and camera
  smoothing uses `1 − exp(−rate·dt)`. Nothing smooths per frame.
- Edge case, not fixed: a jump tap shorter than one physics step, on a
  120 Hz screen where a frame runs no step, could be missed. Real taps last
  far longer than a step.

## 5. Board edge feel (Logen's feedback)

- The board used to tip `edge × 0.95` rad (54°) *on top of* the whole-body
  tilt (up to 22°), so any full turn stood it up at about 75°. Now the total
  edge angle is the angle that balances the turn's actual sideways force,
  `atan(carve g)`, with a small minimum from the stick. It is capped at
  `boardEdgeMax` = 0.9 rad (52°), body tilt included. A gentle turn means a
  gentle edge, and a full carve means a full edge.
- The board rolls onto its edge more smoothly (smoothing rate 13 → 7).
- Front foot leads, back foot follows: through a turn the nose points a little
  further into the arc, and the board pivots about the front binding, so the
  tail sweeps round behind it.

## Tests after

- Build passes. `physics:lab` gives the same numbers as the baseline.
  `terrain:lab` tests 1–7 are the same as the baseline, and new tests 8–11 are
  as quoted above.
- In game: run 42.8 s, no bails; pipe and rail reached; tricks the same; both
  down rails grind; ollie heights unchanged.

## Remaining

- Big rollers still launch a passive rider. A leg model would need the body
  split from the board.
- The halfpipe speed check is a gameplay assist.
- Real-time phone feel is still untested here (headless runs at about 1 fps).
