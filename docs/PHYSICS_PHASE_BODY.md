# SEND IT physics: rider body control, terrain absorption and air

This pass covers Logen's brief "Phase 3: rider body control, terrain
absorption and air physics". The existing controller was not rewritten.

## Why rollers launched a passive rider

The rider was one rigid mass. The Rapier capsule is both the board's
contact with the snow and the body. So whenever the snow fell away faster
than gravity could follow (v²κ > g·cos θ over a crest), the whole rider left
the snow. A fixed "absorb window" (0.3 m reach and 1 m/s outward speed)
kept the board down by pulling the whole body onto the snow, which no real
force does, and anything past that launched.

The cause was missing suspension between the board and the body, not the
terrain collision and not the board contact.

## New: leg suspension (`rider.ts`: `legX`, `legStep`; `tuning.ts`: `leg*`)

- **The board stays authoritative.** The capsule still follows the snow
  exactly as before.
- **The legs sit between the board and the body.** They are a 1-D state along
  the snow's normal: they fold up to 40 cm and reach 22 cm down from the
  riding stance. They act as a well-damped spring back to the stance
  (4.5 rad/s, critically damped), so the body takes a low-passed line over the
  terrain.
- **What drives them** is the snow's push on the board beyond carrying the
  rider's weight. That is the step-to-step change in the board's normal speed
  (gravity and weight support cancel out of it). A roller's face or a
  touchdown folds the legs, and a crest makes them reach.
- **Leaving the snow follows the legs.** The board leaves the snow when the
  legs run out of reach while the body is still moving away (the body takes
  the board with its share, 85% of the mass). It also leaves when the snow
  drops away faster than the legs can drive the board down (2.2 m/s, as at a
  kicker lip). This replaces the fixed 0.3 m / 1 m/s window and the old
  1.2 m/s lip rule.
- **The visible knees follow the legs.** They fold on faces and landings,
  reach over crests and drive straight on the pop. They replace the canned
  landing dip.
- **Other states:** on rails, pipe walls and in wipeouts the legs just
  recover. A landing in the pipe or onto a rail folds them too.

## Input: jump-tap buffer (`src/input/jumpBuffer.ts`, `input.ts`, `main.ts`)

The buffer records every press (key, touch button, pad edge) and holds jump
down for exactly one physics step. A tap that starts and ends between two
steps then still pops a light ollie. With no press it never jumps, and it
is cleared while paused, in menus and for the press that drops you in.

## Results (before → after)

| Test | Before | After |
|---|---|---|
| Gentle rollers 0.15 m / 18 m, 14° | 0 air steps | 0 (legs ±5–7 cm) |
| Medium rollers 0.25 m / 14 m, 14° (~75 km/h) | 386 air steps, hops to 0.47 s / 45 cm | **0**, 75 km/h (was 71) |
| Rollers 0.35 m / 14 m on 8° from 12 m/s | 350 air steps, hops to 30 cm | **0** |
| Rollers 0.35 m / 10 m on 6° | 636 air steps | 60 (sharp rollers still throw you) |
| Big rollers 0.35 m / 14 m, 14° (~79 km/h) | 663 air steps, hops 0.6 s | 25 air steps, 72 km/h (was 60) |
| Kicker 2 m, 16 m/s | leaves lip 12.66 m/s, 22° | same |
| Landings 0–40° from a 3 m deck | clean, no bounce | same, legs fold 40 cm and recover in ~0.45 s |
| Landing on a curved wall at 10 m/s | clean, no bounce | same |
| QP air at 11 and 13 m/s | — (new test) | 0.62 and 2.47 m over the coping, clean back in |
| Spins and flips (new test) | — | 180s clean; a backflip is refused without enough air and lands clean from 6 m |
| 8 ms tap between steps on a 120 Hz screen | 0 pops | 1 pop; holding pops once, no press pops 0 |
| In game: full run | 5 micro-hops | 1 (the drop-in); same time, no bails |

Flat, slope, carving and braking results in the physics lab are identical to
before. The terrain lab's pipe, bank, ramp and hand-off tests are identical
too.

## Not changed / limits

- The upper body already rode on springs (lean, twist, bend: PR 12). This
  pass connected the legs to real physics and left those springs alone.
- Big, sharp rollers still launch you at speed, as they should: the legs have
  about 60 cm of travel in all.
- The body's legs don't move the capsule. The camera and collisions follow
  the board, as before.
- In-game trick test: one scripted wind-up now gives a 180 instead of a 360,
  because the approach speed is slightly different. The wind-up timing itself
  is unchanged.
