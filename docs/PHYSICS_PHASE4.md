# SEND IT physics, phase 4: rollers, pop, real-time feel, camera

This pass works through the open items from phase 3 and Part 7 (camera) of Logen's master brief.

## Rollers (measured, physics left as is)

The physics lab now reports how long the longest hop lasts and how high it goes.

- Gentle rollers (0.15 m every 18 m): no air at all at 77 km/h.
- Big rollers (0.35 m every 14 m) at 79 km/h: hops of up to 0.6 s and 66 cm.

That is real physics, not a bug. At the crest the snow curves away at
about 3.5 g, far more than gravity can follow, so a rider who does nothing
leaves the snow. A real rider stays on by sucking the legs up on the face
and pushing them down over the back. The game's capsule *is* the board's
contact with the snow, so a proper leg model would mean splitting the body
from the board. That is a big architecture change, so I'm flagging it here
instead of making it. Rollers that size aren't on the current run.

## Ollie pop (`tuning.ts`)

The old pop was 3.6 m/s plus 2.6 m/s when charged. That threw a 0.8 m ollie
from a tap and a 2 m ollie from a full charge on flat snow, which is about
twice what a strong rider manages. It is now 2.6 + 1.8 m/s: a tap gives
0.33 m and a full charge 0.89 m. Off a kicker you still only get 40% of the
pop, so jump distances barely change.

Checked in game: both down rails (left and right) still lock on with a short
or long ollie, and the kickers, pipe and box rail give the same results.

## Real-time feel

- Physics runs at a fixed 1/60 s step with interpolated rendering, so riding
  is identical at 30, 60 or 120 fps.
- All visual and camera smoothing is time-based. No smoothing is done per
  frame.
- The camera was measured over a whole run at 30 fps and at 60 fps. The rider's
  centre is never off screen. Its worst distance from the centre of the frame
  is 0.47 to 0.56 of the half-screen.

## Camera (`chaseCamera.ts`)

The problem: at takeoff (an ollie or a lip) the rider's upward speed changes
in an instant, and the lens was looking straight at the rider. So it started
tilting at full speed in a single frame, which showed as a visible jolt on
every jump.

The fix: the height the lens looks at now follows the rider through a
critically damped spring. It is stiffer on snow and softer in the air, so
the tilt builds over a few frames and the rider drifts up in the frame a
touch, which sells the height. Results:

- The 99th-percentile turn rate of the lens fell from 0.92 to 0.63 rad/s.
- The takeoff jolt is gone from the worst-spike list.

The landing shake is a deliberate setting (Landing shake), so I left it alone.

## Tests

- `npm run build`: passes.
- `npm run physics:lab` and `npm run terrain:lab`: same numbers as phase 3.
  The roller lines now also show the hop length and height.
- In game: full run 42.8 s with no bails; pipe and rail reached; tricks the
  same as phase 3.
