# GAME_DETAILS.md: how SEND IT works today

`GAME_STATE.md` is the short summary every session reads. This is the detail behind it: read only the section you are about to change. Update it in the same commit when you change controls, trails, rider or known problems. Dated facts go stale, so check the code before you rely on a detail.

## Project

- SEND IT: stylized, realistic-leaning 3D snowboarding (snowboard only). TypeScript, Three.js, Rapier physics, Vite. Runs in a browser on computer and phone (phone is landscape only).
- Owner: Logen (GitHub `LogenWilson8`).
- Live: https://logenwilson8.github.io/Gaming/ (deploys from `claude/project-thread-pqpt3y`).
- Order of work: movement, physics and realism first. Scoring, combos, finish line and HUD polish come after riding feels right.

## Branches

- Live game: `claude/project-thread-pqpt3y`. There is no `main` yet.
- Other branches seen on origin include `claude/project-thread-*` (old feature branches, merged or stale) and `codex/alpine-shell`, `codex/drift-pop`, `codex/summit-rider-motion`. Check the PR before you assume a branch is live.

## Controls (current model, phone)

Source of truth: `src/input/touchStick.ts`, `src/input/input.ts`, `src/ui/settings.ts`. Logen's phone tests are still open.

- Main menu: choose Alpine Park or Mountain Run, then Ride (Space without a focused button, or gamepad A). A different trail saves and reloads as before. Tab and Space or Enter activate the printed controls. The question mark opens How to play. Settings and Stats use the existing panel, with saved best and friend scores under Friends. Close with × or Escape. Shop is disabled pending clothing and board support.
- Left thumb: floating stick. The centre is set where the thumb first touches. Up is tuck, down is brake, diagonal down is a skid turn.
- Stick flick with JUMP held loads a trick. A flick is not a steer.
- JUMP: hold to charge (up to `FEEL.chargeTime`, 0.65 s), release to pop. A tap is a small jump. No timer, no auto-jump.
- GRAB: hold in the air to grab. The stick picks the grab name while held.
- DRIFT (bottom right): hold to slide. It never jumps on its own.
- DRIFT plus a stick flick butters into a spin or flip. Swipe up on DRIFT pops.
- Hill bomb: JUMP or DRIFT held while pushing down on snow, release for a max pop.
- Flips load on flat snow too (PR 61). Flips still need landing room ahead (PR 41).
- Right side of the screen: drag to look around. No taps, swipes or jumps there.
- Settings: control size (compact, standard, large) and opacity, plus Reset controls.
- Keyboard and gamepad: the same actions, with a 0.65 s charge for ollies.

## Interface look

- `src/ui/style.css`, one palette in `:root`, taken from the menu print: cream paper, forest and olive ink, burnt gold `#a56524`, bright gold `#c28b3c`. Lettering is the bundled Barlow Condensed, heavy italic capitals for titles, tabs and buttons.
- Panels (pause, settings, friends, how to play, results) are paper with an olive frame and one faint contour drawing (`--topo`, inline SVG). Only the main actions use the ochre ink texture.
- Over the riding there is no texture, blur or looping motion. Score, speed, tags and messages sit on slanted plates of `--plate`, dark enough for cream text on pure white snow (8:1). Tags: ochre for a clean trick, gold for the biggest, cream for sketchy, forest for a crash.
- Slants are drawn on `::before` behind a normal rectangle, so the tap area is the full rectangle and the layout does not move. Keep it that way: `clip-path` or `skew` on a button itself shrinks its tap area.
- The main menu's own rules and art are separate. Before and after: `docs/interface-theme/`.

## Rider

- Grounded wipeouts follow the slope on a kinematic capsule. Slow crashes, failed flips and crashes with a kicker ahead tumble into a rolling shell and bursts back out in the incoming stance. Even slow impacts turn during gathering, then rotation follows distance. The ball gains 5/7 of gravity's pull down the slope (a rolling solid ball) and keeps its speed through slope changes. The left stick steers it: the turn only rotates the velocity, capped by `steerG` and `steerRate`. On normal snow the last roll eases out onto the board. At a registered kicker lip at 6 m/s or more the shell bursts and the rider is in an ordinary jump with no pop or trick loaded. Other ledges release the rider to gravity with no snow effect. A steep face ahead ends the roll so the ball cannot pass through it. Check with `npm run snowball:lab` (m/s at every stage). No below-surface animation. Packed snow uses a continuous shaded shell with fragments only during breakout. Powder trails use a time-based emission rate. JUMP speeds up recovery. Tune `WIPEOUT` in `src/rider/wipeout.ts`. Verify Hunter and Medium FPS on phone.
- Fast snow crashes that are not failed flips slide out and handspring back onto the board (`src/rider/handspring.ts`, `slideFor` and `poseSlide` in `rider.ts`). Only `land()` picks them: tangent speed 9 m/s or more, no flip, not over-pitched, not metal or pipe, and no registered kicker within 2.6 s on the line (so the ramp rescue stays). Travel toward the chest gives a belly slide, toward the back a back slide. The capsule stays on the slope with full gravity, body friction `mu` and riding air drag, and the stick still turns it a little. Boots stay on the board, hands are placed on the snow by IK (`PoseParams.plant`, `RiderModel.palms`), and snow comes only from the body or hands in contact. 1.82 s against the ball's 2.5 s. A ledge ends it in the ordinary tumble. All other snow crashes keep the snowball. Check: `npm run snowball:lab` section 6.
- Solid hits (`hitSolid` in `rider.ts`, `src/rider/splat.ts`, `src/fx/splatMark.ts`): each trail fills `solids` (collider handle to `tree`, `wall` or `rock`) for the 36 Alpine Park glade trunks (30 large, 6 small) and, on Mountain Run, the buildings, lift towers (as `tree`) and solid rocks. Colliders are unchanged, and forest trees without one are still ridden through. A hit counts with the rail limits (6 m/s into the surface, or 4.2 if square) and at least half the speed going into it. Softer and shallower hits keep the plain bump. A rock face that leans back (normal.y over 0.5) counts when it takes 3.5 m/s of forward speed in one step (`rockStop`), so coming down on top of a rock is still a landing. Contacts are only read after a sudden loss of speed.
  - Tree or wall: speed goes to zero, the body is pressed flat and squashed for 0.3 s, dazed to 0.52, flat on the back at 0.8, kips up from 0.9 and is riding at 1.5 s (1.05 with JUMP held). In the air it slips down and lands first. The kip-up leaves at walking pace (`roll`, 1.6 m/s) on the clear heading nearest to downhill, or toward the stick. The rider-shaped dent is shading inside the obstacle's own material (`solidMaterials`): one mark at a time, no geometry, gone after 8.5 s.
  - Rock: the rider keeps the speed the solver leaves and tumbles. The snowball starts only once the body touches snow (`onRock`, `rockFall`), never in the air or on the rock, and there is no snow crater at the rock.
  - Breakable trees (`snapTree` in `rider.ts`, `SNAP` in `splat.ts`, `src/world/smallTrees.ts`): 6 of the 36 glade trees (`SMALL` in `alpinePark.ts`, two per glade) are planted small, 3.4 m tall with a 24 cm trunk. At 20 m/s or more into the trunk, and 85% or more of the speed going into it, the trunk snaps in the step the rider reaches it: its collider goes off, the rider keeps 45% of the speed into it and stays on the board with full control, and a 1.1 s head shake plays as a pose only. Slower, glancing and already-crashed hits, and all 30 large trees, keep the splat. Upright riders reach the glades at about 18.6 to 20 m/s, tucked ones at 19.7 to 21.5. The top falls to the far side without a collider, throws snow only where it lands, then sinks into the snow by 2.4 s and leaves a 10 cm stump the board rides over. `restart()` stands every tree up again. Chips: `src/fx/woodChips.ts`, one pool, 28 (14 on touch).
  - Check: `npm run impact:lab` (section 1b for the breakable trees), also with `TOUCH=1`.
- Rail and box bails (`rider.onMetal`, `snowContact`): a bail on a rail or box top, or in the air, has no snow glide, snowball, crater, sink or snow spray. The arms reach for balance on the metal, then the rider drops off. Only a qualifying snow contact starts the rolling recovery. `rail:lab` section 18 checks this at 0° and 12°.
- Landing style (`startLandStyle`, `clearLandStyle` in `rider.ts`): visual only. It is set once per touchdown, before `onLand`, so the snow effects (`src/fx/landingSnow.ts`) read the current landing, and it is cleared in the air, on rails and boxes, in pipes and in bails. Perfect: low crouch, lean back, hand near the snow. Big air (1 s or more): deeper knees and a cloud behind the rider; the existing landing compression presses the board to the snow, and any extra drop hides it. Every sketchy landing braces with bent knees and wide arms, fading from 0.32 to 0.88 s. Skid spray and the occasional windmill remain. The cross gesture is off (`CROSS_GESTURE`) until Logen approves its pose. Checks: physics lab (landing style) and rail lab 19.

- Wipeout and landing variations (`src/rider/flair.ts`, `vary`): pose only. The cause picks the side (which way the board was sliding, or the free side of a trunk) and the speed or impact picks the weight. The rest comes from a seed made of the fall count and the impact, so the same ride always looks the same. After a wipeout, a perfect landing or a rescue the rider rides off with a loose half second (head shake, brushing off snow, a style lean, or groggy); any input fades it at once. Speed, timing and the kind of fall never depend on it (`snowball:lab` section 7). During a slide the board no longer takes the tumble's random tilt, which could put its tip 15 cm into flat snow for one frame.
- Landing saves on snow start only for sketchy pitch beyond cleanPitch, with clean heading and roll, over 4 m/s horizontal and clear of side hits. The end leading travel determines nose or tail in either stance. Nose pivots 180 over 0.78 s using steer, residual spin or a stance fallback. A real pop with sideways input in the first 0.24 s can start a nollie instead. Assisted rotation gives no trick credit. Tail sits low, sprays and slaps down. The last 0.06 rad below the bail limit with impact above 5 m/s triggers the longer back slide. Both use the binding rig. See physics lab and matched frames in `docs/landing-saves`.
- Hunter V3 uses the Remy skeleton and 14,974 triangles. Rebuild with `blender -b -P scripts/hunter.py`. The preview and game share `src/rider/hunterFabric.ts`: panels, seams and cloth folds are drawn into the three shared textures once at load, so folds cost nothing per frame. Atlas regions there must match `islands` in `hunter.py`. Beanie by default, saved helmets preserved. The helmet is two meshes built in `buildHelmet` (`riderSkin.ts`). Its size comes from fixed head measurements there, not from the beanie, so the beanie can change shape freely. Phase 10 pictures: `docs/hunter-phase10/`.
- Reading Hunter from the chase camera (Phase 10B): that camera mostly sees the rear arm, hip and outer leg on the side away from the sun. The look rests on large light and dark shapes there: a cream yoke and upper sleeve that drops lower on the right, sage body, charcoal piping, a wide cream stripe down the outer leg, a sage cargo pocket, cream glove cuffs and a cream beanie cuff. A fleece layer shows under the jacket at the back and sides. The boots kept their exact surface. The trouser backs bulge over the boot so the shaft stays covered when the ankle bends. Pictures: `docs/hunter-phase10b/`.
- A 55 cm stance and 10° binding angles drive the boots and knees. Turn pressure and predicted impact drive the pose. Extra damping applies only during the first compression of a firm landing.

## Trails
- Both trails use a clear blue sky, cool shade, smooth groomers and ice-blue features. Mountain walls keep their rock and snow detail.
- Light and contrast (Phase 9): a strong warm sun (`main.ts`, `SKY.sunColor`) against a dimmer blue sky fill makes sunlit snow near white and shade blue. Haze color and thickness are `SKY.horizon` and `ATMO`. Jump lips, pipe edges and box sides are a deeper teal or blue so they stand out on bright snow. Before and after: `docs/alpine-light/`.
- Surfaces and scenery (Phase 9B): `src/world/surfaces.ts` draws every texture once at load. No files, nothing per frame. Before and after: `docs/alpine-detail/`.
  - Snow: one 6 m groomer pass (`SNOW_TILE`), 1024 px color and normal, with corduroy, packed powder, crumbs and a spill line. `buildRiddenLines` adds other riders' grooves in one draw call (26 on touch, 44 on desktop). Its shader clamps the vertex color, because antialiasing reads past the edge of thin strips and sparks dots without it.
  - Mountain: `addMountainRelief` decides rock or snow per pixel from the `rock` attribute with two reads of one 512 px texture, on phones too. It replaces the desktop-only rock scan there. `skyline` in `mountain.ts` raises the far summits only beyond 1,750 m (`SKYLINE`). The solid part ends at about 1,650 m, so keep any reshaping past that line.
  - Trees: `spruce` in `trees.ts` builds separate boughs. All trees share one 256 px bough texture. In the Alpine glades the boughs are scaled to `CROWN`, the space the camera steers round. Change `CROWN` only together with the camera checks.
  - Air: `SKY.air` (bluer than `SKY.horizon`) colors distant haze, and `ATMO` is thinner, so ranges step back in layers.

- Mountain Run: `src/world/testSlope.ts` and the run in `src/game/run.ts`. Timed run with the score HUD (`RUN.enabled = true` in `tuning.ts`).
- Alpine Park: second trail, `src/world/alpinePark.ts`. Picked on the main menu (stored as `sendit.trail` in localStorage) and reloads the page. Lab: `npm run alpine:lab`.
  - Phase 1 (merged in PR #64) extends the park to 610 m with three tree runs, four main jumps through a step-down, five jib features and creative lines. The rainbow is omitted because grinds use straight segments. Test all nine ramps with `npm run alpine:lab` and `TOUCH=1 npm run alpine:lab`. Check connected turns and Medium fps on iPhone.
  - Phase 2 (merged in PR #65): brighter shared sky/snow, fuller conifers and clearer board tracks; Alpine-only painted features, flags, fences, start tent and finish gate. No terrain or collider changes. Physical phone QA pending.
  - PR #77 Alpine airflow and close calls: 16° fall line, all nine kickers have ~27° pitched landing centers and pitch-limited recovery. 18 narrow-core flag/windsock/lantern markers with 2.2 m analytical shells. Safe airborne passes award +200 once per mark per run; Dynamic follow predicts a 0.34× close-call shot, then returns to 1×. The older head-only cinematic is replaced. No Mountain Run terrain, control mapping, rider assets, or trick logic changes.

  - The final landing eases to flat at 635 m before the 640 m finish. Snow base clears the mesh by 1 m. The center route clears the first glade. Lip markers sit downhill for airborne prediction.

## Camera

- Centered chase camera with a small speed pullback. Dynamic widens on sustained airs, then settles behind the board.
- Jump charge gives a subtle dip. Crashes carry slide momentum through recovery. A rail stays ignored until clear after a failed entry.
- Wipeout framing (`frameWipeout`, `WIPE` in `src/config/tuning.ts`): Cinematic only, at most about 1 m off the normal chase shot. The shot steps back for the snowball, to one side for a splat, low then out for a handspring, low and to one side for a ramp rescue, and a touch closer for the ride away. Every part is a critically damped glide that fades before control returns. `shake(strength)` adds a short rotation of about 0.7° at most that is gone in 0.7 s. Steady gets neither.
- Tree crowns (`avoidCrowns`, both modes): `AlpinePark.crowns` lists the drawn branches of the 36 glade trees, measured off the geometry. They have no collider, so the camera slides up to 2.2 m sideways round them, starting before the rider reaches the tree. It uses the crowns for the lens only; nothing about the ride changes. `alpine:lab` section 7 checks this and that Steady never shakes.

## Physics and terrain
- PR #103 merged the ramp ascent fix. Both trails use `stepTrailPhysics` for the registered kicker ramps. When riding snow within the ramp width plus the capsule radius, from 1 m before the face to the lip, Rapier can finish a tick across successive mesh facets with up to eight continuous collision detection substeps. It preserves higher limits and restores the previous setting immediately. The first Alpine landing exit keeps the same treatment from the last fifth of the landing through the first half of its recovery, plus one coarse cell.
- At a registered lip, the down ray can strike a steep back face well below an airborne rider. The projected distance to that face's plane can suggest a false touchdown. The rider stays airborne when the vertical hit is beyond the usual foot reach and the capsule is moving away from the snow. Physical collisions still run. No pop, coyote, gravity or drag adjustments. Clearer travel means reaching the lip earlier, so the same timed release can occur at a different position. `alpine:lab` checks ascent and landing displacement and an early charged pop on both meshes (run again with `TOUCH=1`).

- Tracks (`SnowTrail` in `src/fx/snowTrail.ts`): one draw call for the board, a sliding body and the snowball. Each 0.3 m slice is a groove with raised banks on both sides, real relief about 8 cm high for a hard carve, 11 cm for a skid, 9 cm for a body and 17 cm for the ball (uneven, 25 cm at most). The outside of a turn gets more snow. Slices are laid only with `rider.snowContact` (the pipe uses `grounded`), taper at both ends, never join across more than 3 m, settle and fade from 4 to 14 seconds, and are cleared on restart. For wide tracks one ray per side finds the snow under the bank. Off an edge, or against a box, rock or wall, that side has no bank. The ring holds 1200 slices on touch and 1800 on desktop, and only new slices go to the GPU. The grain comes from the run's own snow normal map (`CRUMBS`), so there is no new texture.
- Snow on the ball (`Shell` in `src/fx/snowball.ts`): every point of the shell keeps how much snow stuck to it, and only the patch on the ground gathers more, by distance rolled and only on snow. The build-up is capped at 15 cm and is looks only: `WIPEOUT.radius` still sets the rolling, steering and exit. `snowball:lab` section 9 checks gathering, the cap, gaps, tapered ends, fading and restart.
- Softer plumes respond to slip, edge and landing impact. Lumps along a track (`SnowClumps.bank`) melt away with it.
- Powder (`SnowSpray` in `src/fx/snowTrail.ts`, `src/fx/wipeoutSnow.ts`): one pool, 360 grains on touch and 1600 on desktop. Snow leaves from the loaded edge, the side of a sliding body or the palms, coarse grains first and fine powder hanging behind. Board, body, hand and landing spray need `rider.snowContact` (the pipe uses `grounded`), so a box, rail or rock throws none. Every quality level uses the plain shader from before Phase 8 (one soft falloff per pixel), and no contact throws more grains than it did then (`snowball:lab` section 8). Mist spreads 0.6 m/s, was 0.9, so carving, skids and falls cover less of a phone screen than PR #95. The rolling ball throws loose grains off both edges of its furrow (`roll`): the same count as before on touch with less mist, 2.5 times on desktop. With no snow in the air nothing is updated or drawn.

- Sketchy snow landings recover up to a 70% speed floor before skid, limited by horizontal takeoff speed and incoming speed. PR #77 adds contact-normal impact plus incoming tangent recovery on steep downhill snow (not rail-side impacts); 135 ms coyote, 170 ms release buffer, averaged lip normals, 200 ms pop lockout. Kicker pop uses 75% world up, 25% forward-aligned ramp normal; ordinary jib/flat ollies retain their existing impulse. Phone check pending on both trails.

- Physics phases 1 to 4 and the review pass are merged (`docs/PHYSICS_*.md`).
- Rails: contact-based grind entry, rails-only magnet, spins carry off the end (`rail:lab` must pass). Rail-only flip recovery checks accumulated turns, pitch at contact and estimated drift at the grind leveling rate. Boxes keep the 0.6 rad / 3 rad/s cutoff. The last 120 ms of a predicted aligned descent can brake a finishing flip once landing assist controls it, including held inputs and slight overshoot. Rail entries also absorb impact with the knees and torso. See sections 20–24 for contact, misses, short stick-driven flips and charged ground jumps across three rail shapes.
- Halfpipe and quarterpipe: `src/rider/pipe.ts`, checked with `terrain:lab`.

- Jump and grab capture their pointers. Interrupted jumps and respawns clear stored charge. Camera, rider and pipe calculations reuse scratch objects. Auto quality ignores pauses and menus and can recover after sustained high FPS.

## Known open items
- Start-up: the loading screen now waits up to 8 s for the Hunter skin (`riderReady` in `src/main.ts`), so the menu never shows the stand-in rider. Before this, the first seconds showed only boots and board.
- Stand-in rider (simple shapes, only seen if every rider model fails to load): its body used to vanish after start-up because the first frame could have a negative time step. The loop now clamps it to zero. The rider IK was never at fault.
- Speed readout sits above the JUMP/GRAB/DRIFT cluster on every layout, and its height follows `--ctl-scale`. Verified in headless Chromium only, not on a phone.
- First download: `vite.config.ts` ships the physics engine as its own `.wasm` file instead of base64 inside the script, and phones skip the ambient occlusion code. Script plus engine went from 2.08 MB to 1.53 MB compressed on phones. The build stops with an error if a rapier update changes the inlined format.
- Phone Medium uses 1024px sun shadows without tree casters or post. Phone High adds tree shadows and bloom. AO remains desktop High only. Verify FPS on iPhone.
- Trick labels now avoid the action buttons and active thumbstick. Check long combos on iPhone.

- Local branch `claude/phone-flip-direction` off live e03b484 fixes reversed switch flips and landing prediction. Verify both stances on iPhone before closing the issue.
- Two glade trunks close together can still put the lens among the branches for a few frames, and trees between the lens and the rider can still cross the view (about 40% as often as before).
- Camera checks torso and lower-body clearance after smoothing. Cinematic recenters earlier on descent. Recheck the box slowdown at 1m43s on phone, still unconfirmed.
- Phone play of the current control model (PR 45 to 47 and later) is not yet tested by Logen.
- Custom control layouts and removing the old trick-swipe code are not done.
- Scoring polish, combos and HUD are later work.

## Labs

- `npm run build`, `rail:lab`, `controls:lab`, `physics:lab`, `terrain:lab`, `snowball:lab`, `impact:lab` and `alpine:lab` (both also with `TOUCH=1`). Each lab exits 1 on a failed check.
- `.github/workflows/tests.yml` runs all of them on every push, every pull request and before every deploy. A failure stops the deploy. A deploy also refuses to publish a commit that is not the newest on its branch, so re-running an old deploy cannot roll the site back.
