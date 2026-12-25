# GAME_DETAILS.md: how SEND IT works today

`GAME_STATE.md` is the short summary every session reads. This is the detail behind it: read only the section you are about to change. Update it in the same commit when you change controls, trails, rider or known problems. Dated facts go stale, so check the code before you rely on a detail.

## Project

- SEND IT: stylized, realistic-leaning 3D snowboarding (snowboard only). TypeScript, Three.js, Rapier physics, Vite. Runs in a browser on computer and phone (on a phone the menus work both ways, riding is landscape only).
- Owner: Logen (GitHub `LogenWilson8`).
- Live: https://logenwilson8.github.io/Gaming/ (deploys from `claude/project-thread-pqpt3y`).
- Order of work: movement, physics and realism first. Scoring, combos, finish line and HUD polish come after riding feels right.

## Branches

- Live game: `claude/project-thread-pqpt3y`. There is no `main` yet.
- Other branches seen on origin include `claude/project-thread-*` (old feature branches, merged or stale) and `codex/alpine-shell`, `codex/drift-pop`, `codex/summit-rider-motion`. Check the PR before you assume a branch is live.

## Controls (current model, phone)

Source of truth: `src/input/touchStick.ts`, `src/input/input.ts`, `src/ui/settings.ts`. Logen's phone tests are still open.

- Main menu: choose Alpine Park or Mountain Run, then Ride (Space without a focused button, or gamepad A). A different trail saves, moves the underline, and reloads 0.2 s later. Tab and Space or Enter activate the controls. The question mark opens How to play. Settings and Stats use the existing panel, with saved best and friend scores under Friends. Close with × or Escape. Shop opens the coin shop.
- Left thumb: floating stick. The centre is set where the thumb first touches. Up is tuck, down is brake, diagonal down is a skid turn.
- Spins and flips follow the stick directly (AIR2C). A direction held as JUMP is let go (or as DRIFT pops) turns the rider on that same physics step, however long it was held, and keeps turning until it is let go, reversed, or the landing assist takes over 0.32 s before touchdown. Nothing is queued: a push let go before the pop does nothing. Rolling off a lip without a pop, a held carve or tuck does nothing until it is let go and pushed again (`latchHeld` in `rider.ts`).
- A spin held past full speed (`FEEL.spinMax`) still gains `FEEL.spinBuild` (3 rad/s²) up to `FEEL.assistBoost` times that speed, the limit the landing assist already had. Coming down it eases back to full speed, so there is time to settle. That is how a long hold on the biggest jumps reaches a 900 or a 1080.
- Landing help: ease the stick off (0.15 back from its furthest, or 0.6 over or less) or let it go in the last `FEEL.spinSettle` (0.6 s) before the snow, and Hunter settles on the clean half turn within reach, braking or turning on at up to `FEEL.settleAccel` (18 rad/s²). Let go in the last 0.3 s there is often no time left. A stick held right over to the snow gets only the old assist.
- A spin that comes down on a rail or box settles along it in the last 0.6 s even with the stick held (`railTime` in `rider.ts`), because metal catches a board that turns faster than 2 rad/s and swings it on, across the rail. A turn with no air left to finish still comes on crooked.
- A flip held through a pop with 0.85 to 1.15 s of air tucks tighter: up to `FEEL.flipTight` (10%) faster, and at full speed also with the stick part way over or diagonal (`flipTuck`). That is what lets a normal jump off flat snow go round and ride on. Jump height is the same.
- Two pops don't flip from a hold: a hop with under `FEEL.flipAir` (0.85 s) of air, and one that comes down on a rail or box (`flipRoom`). Spins have no such check.
- The air reads `airX` and `airY` from `Input`: the same stick or keys without the steering's smoothing and the keys' ramps.
- JUMP: hold to charge (up to `FEEL.chargeTime`, 0.65 s), release to pop. A tap is a small jump. No timer, no auto-jump.
- GRAB: hold in the air to grab. The stick picks the grab name while held.
- DRIFT (bottom right): hold to slide. It never jumps on its own.
- DRIFT plus steering butters. Swipe up on DRIFT pops, with the stick held over for a spin or a flip.
- Hill bomb: JUMP or DRIFT held while pushing down on snow, release for a max pop.
- Flips work off flat snow with a half or full charge. A jump's height never depends on the trick (the extra 1 m/s for a loaded flip is gone).
- Right side of the screen: drag to look around. No taps, swipes or jumps there.
- Settings: control size (compact, standard, large) and opacity, plus Reset controls.
- Keyboard and gamepad: the same actions, with a 0.65 s charge for ollies.

## Screen size and the installed iPhone app

- The canvas (`#game`) is the one size for the picture: renderer, camera, post effects, trick tags and the left and right touch halves read it. Keep it `position: fixed`, like every overlay.
- iOS can push the page of an installed app down by the portrait status bar's height after a turn or a return (WebKit bug 322083). `src/ui/viewport.ts` spots that state and rewrites the viewport tag. Evidence and limits: `docs/iphone-viewport/validation.md`.
- Held touches are let go when the canvas changes size, not on every `resize` event. An installed app never asks for full screen.

## Interface look

- `src/ui/style.css`, one palette in `:root`, shared with the main menu: `--ink` navy, `--bone` paper, `--snow` cut edge, `--slate` quiet text, `--ice` glacier blue, `--citrus`. Citrus only marks the action that matters now: RIDE, Resume, a loading JUMP, the combo clock and the biggest trick. Lettering is the bundled Barlow Condensed in heavy italic.
- Over the riding there are no plates, texture, blur or looping motion. Score, speed and messages are navy lettering with a snow edge (`--cut`, `--cut-big`, plain text shadows), like the menu's cut-out drawings, so they read on bright snow and dark trees (15:1 against their own edge).
- Trick tags are the menu's torn RIDE strip (`slab.webp`, used as a mask): navy when clean, citrus at tier 3, glacier blue when sketchy, snow with a line through it for a crash. The landing word is underlined when clean and scribbled when sketchy. All of it is done within 0.4 s and is still with reduced motion.
- Touch buttons and the stick are snow discs with a pencilled ring. GRAB and DRIFT ink in navy when pressed. JUMP fills with citrus over 0.65 s: keep the `load` animation equal to `FEEL.chargeTime`. It shows how long the button has been held, not the rider's charge.
- Panels have no card. `body::before` is a torn sheet that runs off the screen edge behind `#menu`, and it stops taps on what it hides. `body::after` holds the word Paused and, on the Play tab, a menu drawing. Both use `:has()`; without it the panel gets a flat paper background.
- Lettering grew but line heights and padding keep every tap area where it was. Do not put `clip-path`, `skew` or a mask on a button itself: it shrinks its tap area. Draw on `::before`.
- The combo clock and speed repaint all the time, so they are plain shapes and text. An SVG background there doubled paint time.
- Pencil marks (`--ring`, `--swoosh`, `--torn` and others) are small inline SVGs. No extra files load during a ride.
- Before and after: `docs/riding-ui/`. The older print theme is in `docs/interface-theme/`.

## Main menu look

- A snowboard magazine cover: bone snow, alpine navy ink, glacier blue, and citrus on RIDE only. The ride and all panels use the same palette.
- `sendit.webp` is the lettering, `slab.webp` the RIDE strip, `relief.svg` the contour map. `flip1` to `flip5.webp` are the five original pencil drawings cut out of `title.webp`, line for line, with the green print removed. `title.webp` stays in the repo as their source and is not loaded.
- All words on controls are live HTML text. Positions use `--u` (a thousandth of the cover's width) and `--v` (its height unit, 1.2 times taller on 16:9 and squarer screens), so the last drawing always lands on RIDE. Below 185:100 the slope `--tilt` steepens to match.
- RIDE starts the run in the same tap; the page slides off over it in 0.22 s (`#mainMenu.hidden`). Nothing moves with reduced motion.
- Before and after: `docs/main-menu/`.
- Phone upright (`pointer: coarse` and portrait, in the Phone part of `style.css`): the same cover as one tall column, tools with the icon on top, and the shop's sheet from the bottom (`--low`, which `shopView.ts` measures to keep Hunter over it). RIDE upright sets `body.turning`, which shows the turn-your-phone screen with a way back; turning the phone starts the run. Upright during a ride shows that screen without the way back. Only RIDE asks Android for full screen and landscape (`src/ui/sideways.ts`); Back and the return to the main menu let the screen turn freely again, also when the answer comes late. The manifest names no orientation, so an installed app follows the phone's own rotation setting. Chrome checks an installed app's manifest about once a day, so older installs stay sideways until then. Checks and pictures: `docs/portrait-menu/`.

## Version and updates

- The Updates tab in the menu panel (`src/ui/updates.ts`) shows the version, the build and what is new. It opens from Updates on the main menu and from the pause menu.
- Version is `version` in `package.json`. Build is the commit the page was built from, with its day in California. `buildStamp` in `vite.config.ts` writes both into a `<meta name="build">` tag in the page, not into the script, so the script's name and bytes change only when the game does. A `+` after the build means it had uncommitted changes, which should never show on the public site.
- `UPDATES` is the list, newest day first. Add a line once a change is live, in the next pull request: one short title, one plain sentence a player would understand, and the merged pull request numbers. Use the merge day in California. Leave out fixes nobody can notice, and drop the oldest day when the list gets long.
- Coming soon (`.soon` in `index.html`) is two disabled buttons, Racing and New trails, with no code behind them. No dates. When one ships, remove its button and add the real thing.
- The panel's tabs are real tabs for screen readers. Left and right arrows change tab, up and down scroll the panel.
- Before and after: `docs/menu-updates/`.

## Feedback link

- Give feedback on the results sheet (`#resFeedback`) opens an anonymous form on another site, in a new tab. The game sends nothing itself and asks that site for nothing until the player taps.
- Its address holds only `trail` ("Alpine Park" or "Mountain Run", the names the form knows) and `version` (such as `0.1.0-149e289`). Never add score, coins, names or ids. `noreferrer` keeps the game's own address, which can hold a friend's name and score, from being passed on.
- Enter restarts a finished run, so the link keeps that key to itself. Without that, opening the form by keyboard would clear the results.
- It sits in the sheet's corner so the sheet stays as tall as before. A 390 px high phone has no room for another row.
- Before and after: `docs/feedback-link/`.

## Share picture and app icons

- `public/share-v1.jpg` (1200×630) is the picture in link previews. Apps keep old previews for a long time, so new art gets a new file name (`share-v2.jpg`) in both tags in `index.html`. The address there must be absolute.
- There is no `og:url` or canonical link on purpose. Friend links carry the score in the address (`?beat4=`), and those tags can make an app replace it with the plain one.
- `icon-512.png`, `icon-192.png` and `apple-touch-icon.png` (180) show the menu's S over the torn slab. The S stays inside the middle 80%, so the same files also serve as `maskable` icons. Keep them square and without transparency.
- The manifest has no `id`, so `start_url` is the installed app's identity. Do not change it.
- Pictures and checks: `docs/app-art/`.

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
- Body motion (`src/rider/bodyMotion.ts`, class `BodyMotion`, Phase A1): drawing only. `PoseParams` still says what each pose is. This layer decides how the body gets there: hips sink and rebound, weight goes to the back foot and then the front one, and chest, shoulders, arms, wrists and head follow a beat later. `Rider.driveBody` tells it what the ride is doing, plus one `land()` per touchdown and one `pop()` per jump. Nothing comes back, and the board and both boots never follow it.
  - Arms: a free arm settles bent (`REACH.rest` to `bent`) and a swing never opens it past `most`. A hand on the board stays on `GRAB_TARGETS`, and a held grab is the plain pose. A reach for a grab eases into the end of the arm (`stretch`, used by the rig and by the skin).
  - Stance: `lead` is the end that leads travel, so the arms, the weight and the landing hand (`touchArm`) swap ends in switch.
  - Crashes keep their own poses (`live` = 0, arms only smoothed). The body gets its weight back as the board lands. Planted handspring hands still push with straight arms.
  - Springs take steps of 1/120 s at most, so 30, 60 and 120 frames a second look the same, and a pause holds still. No allocations per frame.
  - The skin measures each leg on its own (`lengths.thigh`, `lengths.shin`). Before, one length for both left the right boot up to 1.8 mm off its binding.
  - Check: last section of `physics:lab` (same ride with the layer off, elbows, knees, boots, grab, switch, screen rates, pause). Numbers and pictures: `docs/body-motion/`.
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
  - PR #77 Alpine airflow and close calls: 16° fall line, all nine kickers have ~27° pitched landing centers and pitch-limited recovery. 18 narrow-core flag/windsock/lantern markers with 2.2 m analytical shells. Safe airborne passes count once per mark per run (their flat +200 is gone, see close tricks under Scoring); Dynamic follow predicts a 0.34× close-call shot, then returns to 1×. The older head-only cinematic is replaced. No Mountain Run terrain, control mapping, rider assets, or trick logic changes.

  - The final landing eases to flat at 635 m before the 640 m finish. Snow base clears the mesh by 1 m. The center route clears the first glade. Lip markers sit downhill for airborne prediction.

## Camera

- Centered chase camera with a small speed pullback. Dynamic widens on sustained airs, then settles behind the board.
- Jump charge gives a subtle dip. Crashes carry slide momentum through recovery. A rail stays ignored until clear after a failed entry.
- Wipeout framing (`frameWipeout`, `WIPE` in `src/config/tuning.ts`): Cinematic only, at most about 1 m off the normal chase shot. The shot steps back for the snowball, to one side for a splat, low then out for a handspring, low and to one side for a ramp rescue, and a touch closer for the ride away. Every part is a critically damped glide that fades before control returns. `shake(strength)` adds a short rotation of about 0.7° at most that is gone in 0.7 s. Steady gets neither.
- Rail and box shots (`frameSlide`, `SLIDE` in `src/config/tuning.ts`): Cinematic only, from a real catch (`rider.grindRail`) to the exit. On a rail the lens drifts up to 1.6 m beside the rail line as the end comes up, at most about 25° off it and always behind the rider, who sits a little off centre and higher so the rail and its exit show. On a box the shot stays about 1.2 m further back, 0.75 m higher and 2° wider. The sweep takes the side the lens is already on, else the chest side, unless something stands there. Every part is a critically damped glide on top of the chase shot, so a ride with no catch is unchanged, a camera drag lets it go, and it is within 8 cm of home 1.5 s after the exit. `rail:lab` section 25 checks this and that Steady is untouched.
- Tree crowns (`avoidCrowns`, both modes): `AlpinePark.crowns` lists the drawn branches of the 36 glade trees, measured off the geometry. They have no collider, so the camera slides up to 2.2 m sideways round them, starting before the rider reaches the tree. It uses the crowns for the lens only; nothing about the ride changes. `alpine:lab` section 7 checks this and that Steady never shakes.

## Physics and terrain
- PR #103 merged the ramp ascent fix. Both trails use `stepTrailPhysics` for the registered kicker ramps. When riding snow within the ramp width plus the capsule radius, from 1 m before the face to the lip, Rapier can finish a tick across successive mesh facets with up to eight continuous collision detection substeps. It preserves higher limits and restores the previous setting immediately. The first Alpine landing exit keeps the same treatment from the last fifth of the landing through the first half of its recovery, plus one coarse cell.
- Near and touchdown are separate (`rider.ts`). `near` is the 18 cm ground probe after the takeoff guards: it only lets a rail or box catch the board. `Rider.touchdown` is the last landing `land()` was asked to grade, written just before it: speed, impact, normal, point, clearance and surface. It is one reused object. `count` only goes up, `age` is fixed steps since (-1 when none since the rider was placed), and a new ride clears the rest. Pipe re-entries and grinds are not in it. Nothing reads it yet, and landings still start from the same probe at the same step. Do not change the 18 cm: over half of the lab grinds need it. Check: `terrain:lab` section 14, and `scripts/contact/` to compare a change with live step by step.
- At a registered lip, the down ray can strike a steep back face well below an airborne rider. The projected distance to that face's plane can suggest a false touchdown. The rider stays airborne when the vertical hit is beyond the usual foot reach and the capsule is moving away from the snow. Physical collisions still run. No pop, coyote, gravity or drag adjustments. Clearer travel means reaching the lip earlier, so the same timed release can occur at a different position. `alpine:lab` checks ascent and landing displacement and an early charged pop on both meshes (run again with `TOUCH=1`).

- Tracks (`SnowTrail` in `src/fx/snowTrail.ts`): one draw call for the board, a sliding body and the snowball. Each 0.3 m slice is a groove with raised banks on both sides, real relief about 8 cm high for a hard carve, 11 cm for a skid, 9 cm for a body and 17 cm for the ball (uneven, 25 cm at most). The outside of a turn gets more snow. Slices are laid only with `rider.snowContact` (the pipe uses `grounded`), taper at both ends, never join across more than 3 m, settle and fade from 4 to 14 seconds, and are cleared on restart. For wide tracks one ray per side finds the snow under the bank. Off an edge, or against a box, rock or wall, that side has no bank. The ring holds 1200 slices on touch and 1800 on desktop, and only new slices go to the GPU. The grain comes from the run's own snow normal map (`CRUMBS`), so there is no new texture.
- Loose snow (S2B, `src/world/powder.ts`): looks only. `Powder` raises the drawn ground of each trail once at load, so there is no extra ground mesh, and the collider is built from the copy taken before (`userData.solid`). Depth is `runPowder` and `parkPowder`: 5.5 cm on groomed lanes, 13 to 33 cm in wind drifts elsewhere, and bare at rails, boxes, ramps, pipe walls, the cliff edge and the side lines. Add a new feature's footprint there (`BARE`, `GROOMED`, or the lists in `parkPowder`). The rider, camera and colliders never read it.
  - Trench: where the snow is deeper than 3 cm, `SnowTrail.add` lays a trench instead of a groove. Its floor is the riding surface, its walls reach the drawn snow, and four slices ahead of the board carry the nose and the bow wave (17 cm at most). Two small unseen draws open the ground over it: `cut` marks the mouth in the stencil buffer where the ground shows, `floor` writes the trench's depth there. The ground has to be drawn first (`GROUND_ORDER`), and the canvas, the composer target and N8AO all need a stencil buffer. Keep `resolveStencilBuffer: false` on the composer target: copying the stencil out each frame stalls software GPUs for seconds.
  - The hole fits what makes it: the board by its angle to the path, a lying body, or the ball where the snow reaches up it. It stays open around a rider who stops or lies down. A bounce shorter than 0.25 s and 1.6 m goes on in the same trench. A trench closes by itself between 4 and 14 s. For one frame after touchdown `rider.contact` is still the takeoff point, so the trench waits for it.
  - `WipeoutSnow.bow` rolls loose grains off both sides of the nose, at most 46 a second on touch and 150 on desktop, from the same pool. `snowball:lab` section 10 checks all of this against the real trails.
- Snow on the ball (`Shell` in `src/fx/snowball.ts`): every point of the shell keeps how much snow stuck to it, and only the patch on the ground gathers more, by distance rolled and only on snow. The build-up is capped at 15 cm and is looks only: `WIPEOUT.radius` still sets the rolling, steering and exit. `snowball:lab` section 9 checks gathering, the cap, gaps, tapered ends, fading and restart.
- Softer plumes respond to slip, edge and landing impact. Lumps along a track (`SnowClumps.bank`) melt away with it.
- Powder (`SnowSpray` in `src/fx/snowTrail.ts`, `src/fx/wipeoutSnow.ts`): one pool, 360 grains on touch and 1600 on desktop. Snow leaves from the loaded edge, the side of a sliding body or the palms, coarse grains first and fine powder hanging behind. Board, body, hand and landing spray need `rider.snowContact` (the pipe uses `grounded`), so a box, rail or rock throws none. Every quality level uses the plain shader from before Phase 8 (one soft falloff per pixel), and no contact throws more grains than it did then (`snowball:lab` section 8). Mist spreads 0.6 m/s, was 0.9, so carving, skids and falls cover less of a phone screen than PR #95. The rolling ball throws loose grains off both edges of its furrow (`roll`): the same count as before on touch with less mist, 2.5 times on desktop. With no snow in the air nothing is updated or drawn.
- Braking cloud (V1, `WipeoutSnow.brake`, `SnowSpray.billow`): looks only. A braking board heaves up a low rolling cloud of puffs, with lumps and light flakes in it, from the same pool and the same draw as the rest of the powder.
  - Strength is the brake as the rider shows it (`rider.skid`, 0 in a hill bomb) times speed (full at 14 m/s), a little more when the board also slips sideways. Loose snow depth makes it bigger and fuller. It runs only where the board track does: `snowContact`, or `grounded` in the pipe. It also shows when the rider brakes by themselves after the finish.
  - Budget: `BRAKE` holds the most puffs, lumps and flakes a second by touch or desktop and by graphics quality. The plain edge spray gives up to 75% of its grains to the cloud, so a full brake throws no more than before (480 a second; desktop High up to 680). A puff keeps its place in the pool until it has faded (`slot`), or a phone's 360 grains would cut it off in plain sight.
  - Puffs are lit per pixel from one 128 px texture drawn at load (`puffTexture`), white in the sun and blue in the creases, so they show against white snow. They thin out within 3 m of the lens. `snowball:lab` section 8 checks the budget, the scaling and the pool. Before and after: `docs/brake-cloud/`.

- Sketchy snow landings recover up to a 70% speed floor before skid, limited by horizontal takeoff speed and incoming speed. PR #77 adds contact-normal impact plus incoming tangent recovery on steep downhill snow (not rail-side impacts); 135 ms coyote, 170 ms release buffer, averaged lip normals, 200 ms pop lockout. Kicker pop uses 75% world up, 25% forward-aligned ramp normal; ordinary jib/flat ollies retain their existing impulse. Phone check pending on both trails.

- Physics phases 1 to 4 and the review pass are merged (`docs/PHYSICS_*.md`).
- Rails and boxes share flip grading only after the normal top-entry checks pass. Keep the 0.6 rad pitch limit and existing catches through 3 rad/s. For faster finishes, accumulated turn error and predicted contact pitch must both be within 0.44 rad. Keep the original rail recovery based on pitch easing. On a descending catch also allow the bounded rotation predicted by uniform braking over one 1.6 m board length at the incoming along speed. The sweep must fit 0.44 rad and finish within 0.6 rad of level. This grades the incoming rotation only. The grind still arrests flip velocity, eases pitch at 10/s and preserves actual trick credit. The final 120 ms of airborne braking and the magnet remain rail-only. Box drift, side exits, switch stance and grind spins are unchanged. See `rail:lab` sections 20–24.
- Halfpipe and quarterpipe: `src/rider/pipe.ts`, checked with `terrain:lab`.
  - Dropping back in over the coping (`pipeAirStep` in `rider.ts`): a clean landing turns half of the energy going into the wall down along it, 0.75 m/s at most (`pipeReentryKeep`, `pipeReentryMax`). It fades out as you tuck or brake. Sketchy landings, bails and rides that never clear the coping get nothing. Evidence: `docs/pipe-reentry/`.

- Jump and grab capture their pointers. Interrupted jumps and respawns clear stored charge. Camera, rider and pipe calculations reuse scratch objects. Auto quality ignores pauses and menus and can recover after sustained high FPS.

## Sound

- `src/audio/sound.ts`, all Web Audio synthesis, no files. `main.ts` refills one `RideSound` object a frame, and the callbacks play one-shots.
- Board on snow: a grainy scrape on groomed snow and a low soft rush in loose snow, mixed by the drawn snow depth (`slope.powder`, read only). Edge, slide, brake and speed make both louder and brighter. A rail rings, a box is lower and duller.
- Landings: a deep thump, a knock a phone speaker can play, then snow or metal. The ride ducks for a moment under the hit. A whispered breath on hard hits is written but off (`BREATH`) until somebody has listened to it.
- Pause, the main menu, a hidden tab, mute and volume 0 silence the ride and then unplug its loops; the next frame plugs them back in under a fade. A restart ends every one-shot. Music joins at the master volume, so it plays on while paused. At most 20 one-shot sources exist at once, counting those fading out, and nothing is built once they are full. A final curve keeps the output below full scale.
- `Sound` has its own random numbers. Never call `Math.random` there: the rider and the snow draw from it.
- Tests: `scripts/audio/README.md`. Evidence: `docs/ride-sound/`.

## Scoring

- `src/game/scoring.ts`, numbers in `SCORING` (`src/config/tuning.ts`). Spins, flips, grabs, grinds and hang time each earn points. A part done again in the same run pays 60% of the time before, down to 5%. Hang time never fades.
- Landings: Perfect adds 50%, clean adds 20%, sketchy halves the trick and banks the combo, a crash loses the combo. The multiplier grows 0.5 for each different trick name, up to 5. A sketchy trick adds no step: the combo is banked at the multiplier it had, so saving a landing still pays more than skipping the trick, and far less than landing it clean. Evidence: `docs/sketchy-landings/`.
- Tricks on the snow (`ground` on the trick: butters and presses) count as one trick whatever their side or size: half value, one shared repeat count, one multiplier step per combo. They fade to nothing (a butter 180 after about five). A trick worth nothing keeps a combo alive but never raises the multiplier. Before this, a run of butters scored like a run of mixed jumps with hardly a crash.
- Close tricks (`src/game/closeTrick.ts`, numbers in `CLOSE_TRICK`): a clean or perfect trick in the air that passed close to something is worth more, on both trails. It replaces the flat +200 for passing a marker.
  - Tiers: Near ×1.15, Close ×1.3, Tight ×1.5, for a gap of 0.9, 0.7 or 0.5 m from the head to the snow, or 1.5, 0.8 or 0.35 m from the body to a tree, rock, wall or marker. The closest pass of the flight counts, once.
  - It multiplies the trick's own spins, flips and grabs after repeats and the landing grade. Hang time, grinds and butters never count. It is no new trick name, so it adds no combo step.
  - Each further pass of the same kind in a run pays 60% of the last, so a kind can never pay more in all than 1.25 times the best trick it was used on (before the combo multiplier).
  - A pass is a gap that closes by 0.3 m and opens again by 0.3 m in the air. Launches and landings only do half of that. Nothing for flights under 0.7 s, a touch or side hit, a broken tree, metal or rock landings, pipes, or air after a wipeout.
  - Snow counts only while upside down, and never in a flight with a grab, before or after the pass: a tuck moves the drawn head up to half a metre from the point that is measured. That point sits 3 to 11 cm short of the drawn head, so a gap is never flattered.
  - It reads the physics step and changes nothing. The marker slow motion (`closeCall.ts`) is separate and unchanged; `CloseCalls.step` still returns its old points, which nothing uses.
  - Mountain Run has nothing solid within about 60 m of its middle, so there only low flips earn it. `alpine:lab` checks real jumps on both trails, `coins:lab` the points. Evidence: `docs/close-tricks/`.
- Scores are kept by version and never compared across versions: 1 is before the butter change, 2 before close tricks, 3 before sketchy landings stopped raising the multiplier, 4 is today's (`RULES` in `src/game/challenge.ts`). Best scores are `sendit.best.v1` to `.v4` (one for both trails), friends' scores `sendit.friends.v1` to `.v4`. Only version 4 is written. The older ones belong to older builds, so a rollback finds them as it left them. Friends lists each version under its own label.
- Old links opened since are in `sendit.friends.v1.late`, `.v2.late` and `.v3.late`. After a rollback a list and its late list can hold the same score: Friends shows it once and changes neither.
- Share links carry `beat4`. A link with `beat`, `beat2` or `beat3` is from version 1, 2 or 3: it opens on its trail and shows its score as "version 3 scoring, not compared". Older builds do not know `beat4`, so they ignore a new link instead of judging it by their own rules.
- Next time a change makes scores incomparable, add version 5 the same way. `coins:lab` checks all of this.

## Coins

- `src/game/coins.ts`. A finished run pays 20 coins plus 1 for every 75 points, at most 100. The first finish on each trail adds 50, once. Coins are fictional and stay in this browser's storage, which the browser or the player can clear: no account, network, real money or promise to keep them.
- A run nobody rode pays nothing. `ActiveRide` adds up the time any control is used, plus 0.4 s for each new press, and a run needs 1 s: two quick taps or one short hold. Zero-input runs score 1,375 (Mountain Run) and 560 to 570 (Alpine Park) from the hill alone. A run that covers more ground than its top speed and time allow also pays nothing.
- `showResults` in `main.ts` pays, right after it saves the best score. The Coins row says Saving… until the browser reports the write is on disk, or for 13 s at most. Best scores, friend links and old scores never pay.
- The save is IndexedDB `sendit.shop`, store `ledger`: one row per payout or purchase, only ever added. The total is the sum of the rows. Row ids are the store's key (`run:<random id made at the start line>`, `first:<trail>`), so a second payout of a run is refused by the browser, and write transactions from several tabs run one after another. Never keep a separate balance.
- `useSave` is the only way into the save, for coins and for the shop. A newer version, a row that isn't exactly what its version writes, a full disk or no storage: nothing is written, the row says so, and the run ends as usual. Never reset or repair such a save.
- `payRun` never rejects. `SAVE.wait` (10 s) covers the whole job: waiting for other tabs, opening and writing. Then it gives up: a database that opens later is closed unpaid, and a write under way is aborted. It reports a failure only once this call can no longer pay. If the browser confirms neither the end nor the abort within `SAVE.grace` (3 s), the row says Not confirmed.
- Version 1 holds payouts only. Version 2 adds purchases and worn gear. A save stays at version 1 until its first purchase, so a player who never buys can go back to an older release. The move changes no old row. The new version, the charge and the gear are one browser transaction (`onupgradeneeded` in `useSave`), so a first purchase that fails leaves version 1 as it was. Never split that into two. Free starters and too few coins move nothing. After it, older releases say the save is newer and leave it alone. Any other change to the rows needs a new `SAVE.version`.
- Check: `npm run coins:lab` (rules in Node, then coins, moves between versions and purchases in a real Chrome). Pictures: `docs/coins/`.

## XP and levels

- Rules and save: `src/game/xp.ts`. On the screen: `src/ui/level.ts`. XP is separate from score, coins and gear, and none of them know about it.
- A finished run earns 24 to 120 XP: 20 for the finish, 4 to 20 for riding, 15 for the first clean landing of each family (flip, rail, grab, spin) and 20 for flow. Points, Perfect, hang time, combos and butters don't count, and nothing takes XP away.
- Riding is `RideTime`, for XP only. It cuts the trail into ten equal parts and adds up the real seconds a control is held in each: steering, tucking, braking, JUMP or DRIFT, not GRAB alone. A part counts from 0.11 s, about one ordinary press. Fewer than four such parts earn no XP at all. Otherwise each gives 1 point, and 1 more from 0.8 s. So a burst of taps or one long hold fills only the part it happens in.
- Never use the coins' `ActiveRide` for this: it adds 0.4 s for every press, so a dozen quick taps look like 5 s of riding. It stays as it is, because coins depend on it.
- Known and accepted: one control held all the way down earns the full 20 for riding (40 XP), and three quick taps every 6 s all the way down earn about 25.
- A landing belongs to one family. With a rail or box in it, it is a rail trick (0.4 s in all). With a grab, a grab (0.3 s). Then a flip, then a spin (180 or more). GRAB with the stick held also turns the rider, so without this rule one repeated melon collected spins too.
- Flow: two of flip, grab and a spin of 360 or more without a grab, landed clean, and at least two thirds of all tries clean. A 180 isn't enough: when a hop is too short for the grab, a held stick still lands one.
- Level 2 needs 100 XP and each level after it 25 more than the one before. Level 30 starts at 13,050 and is the last. The level is worked out from the total, never saved.
- The save is its own IndexedDB, `sendit.rider`, store `runs`: one row per run under the coin payout's run id. It never opens the coin save, whose strict shape would lock older releases out if it changed. Rows are only added. The total is the sum of the rows.
- `useXpSave` is the only way in. It works like `useSave` for coins: every row is checked, a run is called saved only once the browser says the transaction is done, and it stops after `XP_SAVE.wait` (10 s). A newer or damaged save is left as it is. The same run with other facts is a conflict, and the saved row stays. It opens the save once and never tries again by itself.
- Rows are checked against the formula. Once players have XP, a changed number needs a new `XP_SAVE.version`.
- In `main.ts`, `RunTricks` gets the same trick as `scoring.addTrick`, after the rail slip rule and only while the clock runs. `payXp` runs right after `payCoins`, under the same run id. Neither waits for the other, and a restart, the main menu or an idle run saves nothing.
- `RiderLevel` asks the save once per finished run and shows an amount only when the browser says it is saved. Otherwise the sheet says what happened in words, and never offers to try again. An answer that comes after Ride again or Main menu changes only the level on the menu. The bar and the level-up move once, and not at all with reduced motion.
- The results sheet has two columns from 560 px wide, so Ride again stays on the screen at 568×320. The level is under Stats on the main menu, with its progress at the top of the Stats panel.
- Check: `npm run xp:lab` (rules in Node, real rail and box rides on both trails, then the save in a real Chrome). Evidence: `docs/xp-levels/`, and `docs/xp-foundation/` for the save.

## Badges

- Six permanent badges under the level in the Stats panel. Rules: `BADGES`, `BADGE` and `recordOf` in `src/game/xp.ts`. Words and drawings: `src/ui/badges.ts`. They pay nothing: no coins, gear, XP or score.
- First Tracks: any saved run. Both Trails: a saved run on Mountain Run and on Alpine Park. Full Bag: a flip, a rail or box, a grab and a spin landed clean, over any runs. Mixed Line: one run with Variety and at least three of those four kinds. All-Mountain: a run with Variety on each of the two trails. Variety is the 20 XP for flow above.
- Local: 1,800 saved XP in total, plus Full Bag, plus All-Mountain. The 1,800 is a fixed number, not a level. It happens to be where level 10 starts today, and a new level curve must not move it.
- Badges are worked out from the saved runs each time and never saved, so there is no new store, version or write. Runs from before the badges count.
- A badge can't be taken back, so a rule may get easier but never harder. A third trail doesn't change the two trails above. A future save version must carry over every row with its XP, trail, families and flow, or players lose badges.
- `saveXp` compares the badges before and after its own row inside the one saving transaction, and answers with the new ones in `fresh`. Only the call that added the row can have any, so a repeated run, a reload, Stats, a failed or unconfirmed save and a second tab never announce one again.
- On the results sheet the new badge stands where the XP to the next level was, for that run only, so the sheet stays as tall as before. "Level up!" and the marked level stay next to it. With several, it names the last in the order above and how many more ("Mixed Line +1"); screen readers get them all.
- If Ride again or the main menu comes before the answer, the news is dropped for good. The badge is in Stats all the same.
- Check: `npm run xp:lab`. Evidence: `docs/rider-badges/`.

## Gear looks

- `src/rider/gear.ts` lists the outfits (Sage Day, Night Lap, Rust Belt) and boards (Ridge Day, Contour, Last Light). The first of each is the starter and must stay byte for byte as it is. They change colors and prints only: same cut, cloth, weight and riding.
- To put one on: `rider.skin?.setOutfit('night-lap')` and `rider.model.setBoard('contour')`. Only the shop calls them: at load, in the open shop and at the main menu, never in a ride. An outfit repaints one texture and a board two, in place, so no texture, material or shader is added.
- `hunterFabric` draws the clothes from the outfit's colors. When it only repaints, it skips the weave and roughness maps, which every outfit shares.
- Collar, cargo pocket, glove cuffs and tabs, goggle strap and frame, neck gaiter and helmet stripes are painted on the model's points, not in the texture. `dyeParts` scales the sage, cream and gaiter families from the starter's colors and keeps the baked shadows. Black, grey and white parts and the amber lens stay.
- Fallback riders ignore outfits but take boards. The helmet and beanie setting works as before with every outfit.
- `src/rider/mapBoard.ts` draws the two map boards. The deck shows its texture mirrored, so they are drawn flipped; the starter's small wordmark has always read backwards and was left alone.
- Check: `npm run gear:lab`. Pictures and numbers: `docs/gear/`.

## Shop

- `src/game/shop.ts` holds the price list and the wallet. `src/ui/shop.ts` is the screen, `src/ui/shopView.ts` its camera. Opens from the main menu only. Prices are provisional: Night Lap 120, Rust Belt 260, Contour 180, Last Light 360. Sage Day and Ridge Day are free.
- A purchase is one row `buy:<item>` with minus the price, written together with the worn gear in one transaction. The row's id is the store's key, so a second purchase of the same thing is refused. Gear is owned only if its row exists. A later price change never touches what was bought.
- Version 2 adds the store `gear`: one row per slot (`outfit`, `board`). An unknown or unowned id there counts as the starter and costs nothing.
- Buying takes two taps. Yes ignores taps for its first 0.45 s and while a purchase is being saved. If the result is unclear, the shop says so and reads the save again.
- The preview is the real Hunter in the live scene. While the shop is open only the idle pose and camera run: physics, snow and the clock are held. A closed menu still draws nothing. Trying things on repaints at most once every 0.35 s, and the last tap wins. Closing puts the worn gear back.
- Worn gear is read once at load (2 s at most), before the loading screen lifts. `dress()` refuses outside the main menu, so a purchase that finishes during a ride shows at the next menu.
- The open shop takes every key. A jump held while it closes doesn't start a ride (`jumpHeld` in `main.ts`). With reduced motion, Hunter and the camera stand still.
- Pictures and numbers: `docs/shop/`.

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
- Custom control layouts are not done.
- Scoring polish, combos and HUD are later work.

## Labs

- `npm run build`, `coins:lab`, `xp:lab` and `gear:lab` (all three need Chrome, or `CHROME=<path>`), `rail:lab`, `controls:lab`, `physics:lab`, `terrain:lab`, `snowball:lab`, `impact:lab` and `alpine:lab` (both also with `TOUCH=1`). Each lab exits 1 on a failed check.
- `.github/workflows/tests.yml` runs all of them on every push, every pull request and before every deploy. A failure stops the deploy. A deploy also refuses to publish a commit that is not the newest on its branch, so re-running an old deploy cannot roll the site back.
