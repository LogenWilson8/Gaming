# SEND IT: Phase 1 core snowboard physics (audit and report)

## 1. How riding worked before this change

| Question | Answer (file) |
|---|---|
| How is movement calculated? | Hybrid. The rider is a Rapier **dynamic capsule** (rotation locked, zero friction). Every 1/60 s fixed step, `Rider.prePhysics` reads the body's velocity, rewrites it with snowboard rules, and hands it back to Rapier, which adds gravity and resolves contacts (`src/rider/rider.ts`, loop in `src/main.ts` `simStep`). |
| Rigidbody or custom? | Both. The rigidbody supplies gravity and collisions; the board's behaviour (edge grip, turning, friction, braking) is custom code in `ridePhysics`. |
| Gravity and acceleration | World gravity is −9.81 m/s². Downhill acceleration comes from Rapier: the contact cancels the part of gravity into the slope, and the rest pulls along it. |
| Turning and carving | The board's heading (`yaw`) is rotated directly. The turn rate is speed ÷ radius, and the radius is grip-limited (`carveG`). Afterwards the sideways velocity was decayed exponentially and partly redirected forward (`carveKeep`). |
| Ground detection | One straight-down ray from the capsule centre. Grounded if the snow is within 18 cm of the feet and the surface is shallower than about 70°. |
| Board orientation | The normal of the single terrain triangle under the centre, smoothed for display, plus yaw and a lean from turn force (`update()`). |
| Terrain collisions | Rapier trimesh colliders with `FIX_INTERNAL_EDGES` for the run, mountain and features. Primitive colliders for buildings and rocks. |
| Jumping and air | Ollie: hold to charge, release to pop. Air spin and flip are momentum-based, with landing checks in `land()`. Kicker lips launch you when the velocity points out of the new surface. |
| Separate board and body physics? | No. There is one physics body. The board and body are visual only (`riderModel.ts`, `riderSkin.ts`). This is right for this kind of game: it means a single physics system on desktop and mobile. |

## 2. Biggest problems found (measured, not guessed)

`npm run physics:lab` runs the real `Rider` class on test terrain in Node. The terrain uses the same 1.9 m trimesh cells as the run.

1. **Speed was chopped on every terrain change.** On the ground, any velocity pointing out of the snow was clipped to 0.5 m/s and the rest was deleted. Each roller and crest therefore cost real speed. Riding over big rollers lost 15% of speed compared with a smooth slope (68 vs 80 km/h).
2. **Kicker lips "re-landed" the rider.** One step after launching, the table was still a few cm under the board. The rider counted as landed, and the velocity was flattened onto the knuckle (−7 km/h). Then it launched again weakly. In-game this caused 9 micro-airs on a straight run, killed the first kicker's air and led to bails at kicker 1 in scripted tests.
3. **Carving always skidded.** Exponential sideways grip left the board pointing about 12° away from its path in every hard carve, whatever the speed, so clean carves scrubbed speed like skids.
4. **The tuck added free thrust at any speed** (+0.5 m/s²). The tucked top speed on a 14° slope was 144 km/h, against 80 km/h upright. Momentum was not earned.
5. **Braking grew without limit with speed.** It peaked at 1.18 g from 72 km/h, which is far beyond what an edge can hold.
6. **Board tilt came from one triangle.** It jumped at every facet edge and was hidden by smoothing.
7. **Heelside and toeside were the same edge with the sign flipped.**

## 3. What changed

All of this is in `src/rider/rider.ts` (`ridePhysics`, `probeGround`, the landing guard in `prePhysics`) and `src/config/tuning.ts`.

- **Surface following without speed loss.** When the slope under you changes, the part of the velocity that points into or out of the new surface is turned along it, not deleted, which is what the snow's push at right angles does. This step's own gravity is excluded, so no speed is invented.
- **Legs absorb small rollers.** If the snow drops away by less than 30 cm and you aren't moving away from it faster than 1 m/s, the board stays in contact (`absorbReach`, `absorbOut`). Bigger crests and lips still throw you.
- **No landing on snow you're leaving.** In the first 0.15 s after takeoff, a surface you're moving away from doesn't count as a landing. This fixes problem 2.
- **Board plane from four samples** under the nose, tail and both edges. It is used for the board's look and its landing angle, and falls back to the snow underfoot at sharp edges such as lips and boxes.
- **Edge grip is a force limit, as friction is.** Within its grip (up to 2.4 g on edge, 0.3 g flat, 0.6 g when braking) the board tracks its groove with about 1.6° of slip. Past it, it skids and scrubs speed.
- **Separate heel and toe edges.** The toe edge engages faster (8.5/s against 7/s) and grips harder (100% against 90%). Which edge you're on follows stance and switch.
- **Coulomb snow friction** (μ 0.035, plus a little for an edge cutting in) scales with how hard the board presses on the snow, including turn load. It replaces the old fixed drag.
- **Tuck only cuts drag** (about 40% less frontal area). Skating works only below 4 m/s on ground gentler than about 10°.
- **Braking is a skid** with a friction limit (μ 0.6, so about 0.6 g on flat snow), plus a little extra at a crawl to finish the stop. It can hold you still on the run's slope.

## 4. Test results (physics lab, before → after)

| Test | Before | After |
|---|---|---|
| Coast on flat from 10 m/s | stops in 25.6 s / 109 m | 21.9 s / 95 m |
| Full brake on flat from 10 m/s | 1.78 s / 7.8 m | 1.45 s / 7.3 m |
| Straight down 6° / 10° / 14° / 20°, speed at 40 s | 47 / 66 / 80 / 97 km/h | 45 / 65 / 79 / 97 km/h |
| Tucked top speed on 14° | 144 km/h | 102 km/h |
| Gentle rollers on 14°, speed at 30 s vs smooth | 79 vs 80 km/h | 78 vs 79 km/h |
| Big rollers on 14°, speed at 30 s vs smooth | 68 vs 80 km/h | 74 vs 79 km/h |
| Hard carve from 54 km/h: max slip angle | 12.0° | 1.6° |
| Heelside vs toeside carve (1.5 s) | identical (110°) | 98° vs 112° |
| Full brake on 14° from 72 km/h: peak decel | 1.18 g | 0.71 g |
| Largest unexplained one-step speed change on smooth slopes | under 0.06 m/s | under 0.06 m/s |

**In the real game** (headless Chromium, scripted rider on the actual course):

- Straight run: micro-airs dropped from 9 to 4. Every kicker now gives a full air, with no bails, and the run finishes in 43.5 s (44.8 s before).
- Kicker 1 with a spin and grab: it bailed before (lip re-land) and lands now ("Frontside 180 Melon"). The front flip lands clean.
- Halfpipe entry, rail grind, finish gate and scoring all work.
- Desktop and iPhone landscape screenshots render with no console errors.

## 5. Existing features

Controls, the trick system, scoring and combos, customization, camera settings, menus, HUD, desktop and mobile are unchanged and were checked as above. The halfpipe keeps its own movement code, which is Phase 2.

## 6. Physics issues that remain

- **Kicker leading edges.** The kicker collider meets the run with a small step, which costs about 3 km/h on entry (it was there before too). This is a collision-geometry seam for Phase 2.
- **Halfpipe** still runs on a separate scripted mode (`pipeStep`), not on terrain physics.
- **Big rollers at speed** throw the rider, which is physically right, but the hop-to-hop landings still cost about 6% of speed.
- **The braking visual** swings the board about 60° sideways, but the physics heading stays put. The look is right; the board's true angle isn't simulated.
- Real-time smoothness on a phone hasn't been measured here, because the headless browser renders at about 1 fps. The physics is fixed-step and doesn't depend on frame rate.

## 7. Suggested for Phase 2

- Clean up the collision seams at kicker and feature edges, and check that visual and collision meshes match.
- Run quarterpipe and halfpipe walls on real terrain physics, so the board follows curved transitions and leaves the lip naturally.
- Banked turns, and the full transition test list.
