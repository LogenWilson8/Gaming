# SEND IT: Phase 2 terrain physics and transitions (report)

## 1. What I inspected

| System | How it works | File |
|---|---|---|
| Run surface | Trimesh slab (1.9 m cells) shaped by `runHeight`, flattened under park features | `src/world/testSlope.ts` |
| Valley walls | Two trimesh sheets beside the run, overlapping it by 1 m | `src/world/scenery.ts` `createWalls` |
| Kickers, box ramps | Separate extruded trimesh solids sitting on the slab | `testSlope.ts` `kicker`, `funBox` |
| Halfpipe | Extruded closed solid (visual and collision); riding is **analytic**: position is an arc length across a perfect profile, so the board follows the curve exactly | `src/rider/pipe.ts`, `rider.ts` `pipeStep` |
| Runout | A flat box at the bottom | `testSlope.ts` `buildGround` |
| Ground detection | One ray from the rider's centre | `rider.ts` `probeGround` |

## 2. Problems found

A geometry audit cast rays every 2 cm across every seam on the real course.

1. **A 27 cm ledge at the bottom of the run.** The 14° run met the flat runout box in a crease, with the box's front face standing 27 cm proud.
2. **A ledge along both run edges.** The walls' 1 m overlap strip poked up to 6.3 cm above the run in places, with a 72° edge.
3. **Feature edges flush with the snow.** Kickers and the halfpipe are separate colliders whose front edges lay exactly at snow level. Rapier pushes back off such an edge, which cost about 3 km/h at every kicker entry (measured at the 462 kicker: 16.8 → 16.0 m/s in one step).
4. **Abrupt halfpipe walls.** The walls started at full 6.5 m height with vertical end faces, so riders off the centre line rode into a cliff.
5. **Ground detection read slopes wrong.** A straight-down ray reads tilted snow as further away than it is (about 20 cm further on a 45° bank), so a rider resting on steep snow could count as airborne. The board was also drawn 0.85 m below the centre, which put it a few cm into tilted snow.
6. **Edge grip on steep snow** used a fixed steepness cut-off, so carving into a bank washed out even when the turn was pressing the board hard into the snow.
7. **No quarterpipe** existed, and halfpipe exits counted as a short "air".

## 3. What changed

- **Run → runout:** the last 20 m of the run now bend smoothly into the flat runout (the slope changes gradually, like a real compression). The runout box sits 3 cm under the end of the snow. The audit shows no step.
- **Wall overlap strip** is tucked 8 cm under the run, so there is no ledge.
- **Kickers start 4 cm under the snow** and rise out of it, so the board meets a gently tilted face instead of an edge. Entry loss dropped from about 0.85 m/s to about 0.18 m/s on the real course.
- **Pipes rebuilt from the analytic profile** (`pipeWallGeometry`): the visual and collision shapes are exactly the riding shape. The run's own snow is the floor, so there is no floor edge. Walls **grow out of the snow** over their first metres (taper), with no cliff ends. The blue coping follows the lip.
- **New quarterpipe:** a 4 m wall along the right edge of the lower run (z 436–526, x 30–36), tapering in and out. You can carve up it straight or on an angle from the box lane. It hands back to normal riding when you roll away from it.
- **Pipe physics:** Coulomb friction from the real load (gravity into the wall plus v²/R in the curve). A lower wall (where it tapers) launches you along its own slope. Rolling out of the end of a pipe is smooth riding, not a fake air. The halfpipe keeps its speed check; the quarterpipe has none.
- **Ground probe** measures at right angles to the slope you're on, and the board is drawn exactly on the snow.
- **Edge grip** compares how hard the board is pressed in (gravity plus the push of a concave transition) with the pull down the slope, so carving into a bank holds.

## 4. The seven tests

They were run with `npm run terrain:lab`, which drives the real `Rider` on test terrain in Node, and confirmed in the real game in headless Chromium. Small drops in speed and height are expected from snow friction (μ 0.035) and air drag.

| # | Test | Result |
|---|---|---|
| 1 | Straight up a 4 m quarterpipe | It climbs 87–95% of the no-friction height, with no hops, a smooth hand-off on and off, and a board-normal change of at most 2.2° per step. In game at 36 km/h it climbs to the vertical, goes up off the coping and comes back into the wall. |
| 2 | Diagonally up it (45°) | It climbs about 90% of the no-friction height from the across speed and comes back out at −47° (mirror −45°). In game at 50 and 72 km/h it rides up, airs at the vertical, lands back in and rides out; on the tapered end it rolls out over the lower lip. |
| 3 | Carving across a 35° banked turn | It stays on the snow the whole time with zero air steps, carves up onto 35° snow at 16 m/s and back down, trading speed for height smoothly. |
| 4 | Halfpipe wall to wall | The motion is smooth and symmetric, with no bounces and no speed jumps. Without pumping it loses height each wall to friction and drag (peaks 3.2 → 1.5 → 0.6 m from 9 m/s); pumping (tuck in the transitions) keeps you going, as before. |
| 5 | Ramp at low speed (6 m/s, 2 m kicker) | It can't reach the lip and rolls back down smoothly, which is correct, since 6 m/s can't climb 2 m. |
| 6 | Ramp at high speed (16 m/s) | It leaves the lip at 12.7 m/s, 22° up, for 1.25 s of air. In game all four kickers give full airs. |
| 7 | Landing on angled ground (3 m deck) | On 0°, 15°, 30° and 40° ground the landings are clean with no bounce, and the board sits flush with the landing slope. Steeper landings keep more speed (40°: 19.7 → 18.1 m/s; flat: 11.8 → 8.5). |

The real course still plays end to end: every kicker airs, halfpipe entry, rail grind, finish and scoring work, there are no bails, and desktop and iPhone render with no console errors.

## 5. Remaining problems

- **Box on-ramps** are straight wedges with a 14° crease at the bottom. They are ridable (speed is redirected, not lost), but not curved.
- **Halfpipe and quarterpipe riding** is analytic (exact on those shapes). Other curved terrain uses trimesh contacts, which is fine up to roughly 45°. Riding natural walls past that, toward vertical, would need the same surface-following on general terrain.
- **The upright capsule** collider can touch steep walls with its side. It's harmless on banks up to about 40°, and pipes don't use it (they're analytic).
- About 0.2 m/s is lost at a kicker's first contact. That's much smaller than before, but not zero.
- Real-time feel on a phone hasn't been measured here (the headless browser runs at about 1 fps); the physics runs at a fixed 60 Hz.

## 6. Files

`src/rider/pipe.ts` (analytic pipes with tapers, quarterpipes, wall geometry), `src/rider/rider.ts` (ground probe, grip and load, pipe hand-offs), `src/world/testSlope.ts` (runout transition, sunk kickers, pipes and quarterpipe), `src/world/scenery.ts` (wall overlap strip), `scripts/terrain-lab.ts` (`npm run terrain:lab`).
