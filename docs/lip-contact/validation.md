# Early crashes past the Mountain Run lips (LIPCONTACT1)

Base and rollback: live 9c34793708b0f910b6eabe2ea0e7805ad32b1b40. Picture: `before-after.jpg` (release builds in Chromium, 844x390, the same ride and steps in both).

## Cause

- `probeGround` casts one ray straight down and measures the gap along the normal of the face it hits.
- A Mountain Run ramp is a collider mesh with a flat top behind the lip (0.6 x height, 1.4 m on z 234), then a steep back (normal y 0.47 to 0.49). What you see is the same mesh, so nothing invisible is solid.
- With Hunter over that back, the ray hits it 1.3 to 1.6 m below his centre. The plane of the face carries on up through the air and passes 0.65 to 0.77 m from him, under the 0.775 m limit, so the check says "on the snow". A second ray along that normal finds snow only 1.33 to 2.5 m away: the plane is not snow there.
- The rule meant for this (`atKickerLip`, PR #103) stops 1.2 m past the lip, measured level. All the false crashes were 1.20 to 1.45 m past it. Every other condition of the rule held each time.
- Alpine Park ramps drop away right at the lip, so the 1.2 m is enough there.

## Fix

From 1.2 to 2.2 m past a registered lip (`WIPEOUT.lipBack`) the same rule applies, but only if a ray along the face's normal finds no snow within 5 cm of where the plane is (`pastLipFace` in `rider.ts`). Up to 1.2 m nothing changed. No change to the solver, landing grades, controls, pops, speeds, rails, boxes or pipes.

## Rides, live against new

Recorded grid: 4 Mountain Run jumps, 3,168 rides; 9 Alpine jumps and the drop, 7,920 rides.

| | Live | New |
| --- | --- | --- |
| Recorded early crashes, Mountain Run | 33 (29 flips, 4 without) | 0 |
| All crashes, Mountain Run | 216 | 184 |
| Alpine Park, every step of 7,920 rides | | identical |

Second grid with other speeds (5 to 14.5 m/s), pop points, side offsets up to 85% of the ramp, spins, grabs and tucks: 2,376 Mountain Run rides (9 fewer crash) and 5,940 Alpine rides (identical, every step).

- No ride that stayed up on live crashes now, on either grid.
- While the new rule held Hunter in the air, his capsule was 0.21 to 0.64 m clear of everything. Every real touchdown in the table has a gap of 0.18 m or less.
- 232 rides (62 on a brand new world each) were replayed: exactly the rides where the rule fired differ from live, all others match on every step. In the shared worlds above, a few more differ by a hair because an earlier ride left the solver warm.
- Flips that really hit the ramp still crash at the same spot (`alpine:lab`, z 234 and z 470).

## What else changes

The same false touchdown also happened without a crash: Hunter "landed" about half a metre up, lost speed (6.3 to 4.8 m/s in a typical one) and was pulled down the back of the ramp. 196 of the 3,168 rides did that and now fly on to a real landing. Mostly these roll off the lip or pop early at 6 to 9 m/s. So slow jumps over z 157, z 234 and z 470 carry further than before.

## Browser, release builds, stepped clock

- Phone size with touch, and 1280x720: the recorded rides on z 157, z 234 and z 470 crash at 1.2 to 1.3 m on live and land 7.4 to 12.6 m past the lip in the change. A low flip into the ramp crashes on the same step in both.
- Real keys (Space, then down): live crashes at 1.28 m, new lands at 9.4 m. Real touches (JUMP and the stick): 1.29 m and 9.22 m. Same flip in both. No page errors.
- This is emulation in software rendering. Not tested on a phone, and frame rate was not measured: there is no GPU here. Drawing is untouched. The rider's physics step costs the same in both builds (54,720 steps over the jumps, three runs each: median 0.023 ms, p95 0.062 to 0.066, p99 0.086 to 0.096). The extra ray is cast only while the false touchdown would have happened.

## Known limits

- Below 6 m/s at the lip the rule from PR #103 is still off on both trails, so a slow hop can still touch down, or crash, up to about 0.6 m too early. Same as live. Fixing it means changing how slow riders leave every lip, so it was left alone.

## Labs

Final version: build, then snowball 503, rail 430, coins 356, xp 234 (also with `TOUCH=1`), impact 168 (also `TOUCH=1`), controls 142, alpine 136 (also `TOUCH=1`), physics 82, terrain 69, gear 17 checks passed, none failed. On live, 8 of the 10 new `alpine:lab` checks fail; the two real ramp crashes pass on both.
