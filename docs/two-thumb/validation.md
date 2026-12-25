# Two-thumb touch controls (CTRL2): what was checked

Base and rollback: live 2bf79e1cc2fe5b464877229b0bb58f77586a68b0. First built and previewed on 9b0cbd9, then moved here and tested again. Pictures: `before-after.jpg` (live left, new right, same moments and size, 844x390). In the slide pictures the live left stick is at 45% and the new one at 100%, because a full push on live is a butter.

## What changed on a phone
| | Live | New |
| --- | --- | --- |
| Right thumb | GRAB, JUMP, DRIFT | JUMP and the ACTION stick |
| Slide | hold DRIFT, steer under half way. Board 2 to 4 degrees across its path | hold ACTION, steer as far as you like. Up to about 24 degrees across, more on very steep snow |
| Butter | hold DRIFT and steer past half way | both sticks in, or both out |
| Pick a grab | GRAB and the left stick, which also spins and flips | ACTION's own direction |
| Swipe up on DRIFT, or DRIFT with stick down | pops | gone: only JUMP jumps |

Keys, gamepad, the left stick, JUMP, AIR2C and the landing help are not changed.

## Results
- Keys, gamepad, and left stick with JUMP: 12 random rides of 25 s on both trails, release builds in Chromium. Position and heading identical to live on every step.
- `controls:lab`: sections 1 to 21 print the same numbers as live. Section 22 is new and plays both thumbs through the real `Input`:
  - A resting right thumb with the left stick hard over: 54 rides, no butter, pop or wipeout. The board is at least 8 times as far across its path as in a carve.
  - In and out butter to the right and left, regular and switch. Eight other pairs of pushes never do.
  - Five grabs during a left spin, right spin, front flip, back flip and no turn. The turn is the same to 0.00001 rad with and without a grab.
  - Held over a lip, from a grab down to snow, onto and off a rail, cancelled, paused: no accidental grab, slide, butter or pop.
- Real simultaneous touches on the release build, both trails: `flow-*.txt`, 16 of 16 each. Includes a cancelled touch, the menu, a turned phone, and a drag beside the controls.
- Whole scripted runs, 320 per row, both trails, same riders and same moments for live and new. No accidental butter, pop or grab, and no slide out of a held grab.

  | Right thumb | Live: wipeouts a minute, per km, finished | New |
  | --- | --- | --- |
  | not used | 1.66, 2.62, 228 | the same rides (10 compared) |
  | grabs only | 1.93, 3.08, 226 | 1.88, 2.92, 240 |
  | slides only, gentle steering | 1.15, 1.58, 296 | 1.18, 1.63, 291 |
  | slides and grabs, gentle steering | 1.23, 1.59, 302 | 1.15, 1.44, 313 |
  | slides only, any steering | a butter on live | 1.55, 2.33, 256 |
  | slides and grabs, any steering | 1.85, 2.53, 297 | 1.84, 2.78, 264 |

  One standard error is about 0.07 a minute and 0.1 per km. An earlier note said riders who slide fall more (1.93 against 1.64). That compared riders who slide and grab with riders who never grab. The extra falls come from the random grabs, which cost the same on live.
- Layout: 667x375, 812x375, 844x390 and 932x430, three button sizes, with and without a notch (667 without only): 21 of 21. ACTION is 78 px at the smallest size.
- Input step: about 1 microsecond in Node.
- All other labs pass: rail, alpine, impact (both also with touch), snowball, terrain, physics, coins, gear, xp (also with touch).

## Limits
- Not tested on a phone. Thumb reach, the feel of the slide and frame rate on a real device are open. Chromium's touch emulation cannot answer them.
- The slide is new riding physics, only with ACTION held. It turns about half as tightly as a carve. Steering past half way was a butter on live and is a slide now, so riders who throw the stick about while sliding cover less ground and finish less often than on live (264 against 297 of 320), with the same wipeouts a minute.
- One right thumb can't hold ACTION and load JUMP together. Popping out of a slide or a butter means moving the thumb, and the butter settles meanwhile.
- A press on ACTION waits 0.08 s for a direction before it is an Indy, and 0.12 s after takeoff before it is a grab.
- Desktop shows the same two controls. The mouse can use them.
