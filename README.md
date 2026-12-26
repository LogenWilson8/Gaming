# SEND IT

A stylized 3D arcade snowboarding game focused on freestyle riding, speed, tricks, exploration and progression. Snowboarding only.

It runs in a web browser on computer and phone, and can be added to a phone's home screen to launch full screen like an app.

## Play the current build

Once GitHub Pages is on (see below), the latest build is at:
**https://logenwilson8.github.io/Gaming/**

Right now it's a test slope with real snowboard handling and tricks (steps 2 and 3): carve, tuck, brake, ollie, spin, flip, grab, grind rails and boxes, and land clean (or bail). Scoring comes in step 4.

On a phone, hold it sideways (landscape). Add it to your home screen to play full screen.

| Action | Keyboard | Gamepad | Phone |
| --- | --- | --- | --- |
| Steer (carve) | A / D or ← → | Left stick | Left thumb: drag left / right |
| Tight skid turn (scrubs speed) | Steer + S | Stick diagonally down | Left thumb: diagonally down |
| Tuck (faster, push off) | W or ↑ | RT or stick up | Left thumb: push up |
| Brake (progressive: a little scrubs speed, full stops) | S or ↓ (tap / hold) | LT or stick down | Left thumb: pull down |
| Jump (hold to load, release to pop) | Space | A | JUMP button |
| Spin (in the air) | A / D | Stick left / right | Left thumb left / right |
| Flip (in the air) | W front / S back | Stick up / down | Left thumb up / down |
| Grab (in the air, hold) | K or Shift | X or RB | ACTION stick |
| Restart | R | Start | Menu > Restart run |
| Menu (pause, settings, how to play, main menu) | Esc or M | ☰ button | ☰ button (top right) |
| Free camera / follow | C | Back | Menu > Free camera |

Grabs depend on the direction you hold when you press grab: nothing = Indy, right = Melon, left = Stalefish, up = Nose grab, down = Tail grab. Ride onto a rail or box (or ollie onto it) to grind: straight on is a 50-50, sideways is a boardslide. On the rail, push up for a nose press, down for a tail press, and flick left/right to swing between 50-50 and boardslide. Release jump to pop off; steer as you pop to hop off to that side. Land with the board lined up (forward or switch) and upright for a clean landing; way off and you bail.

## Run it locally

Needs [Node.js](https://nodejs.org) 20 or newer.

```bash
npm install
npm run dev
```

`npm run dev` prints a local address and a network address. Open the network address on your phone (same Wi-Fi) to test there.

`npm run build` makes a production build in `dist/`.

## How the riding works

- **Momentum, not scripted speed.** Gravity pulls you down the slope; Coulomb snow friction (`snowMu`, scaled by how hard the board is pressed into the snow) and air drag hold you back. A tuck only cuts drag (no free thrust); skating only works at a crawl on gentle ground.
- **The board follows the snow without losing speed.** Where the slope changes, the velocity is turned along the new surface instead of being chopped. Over small rollers the legs reach down and keep the board on the snow; bigger crests and lips throw you, as they would for real.
- **Board plane.** The board's tilt comes from four snow samples under the nose, tail and both edges, so it follows the real shape of the slope smoothly instead of snapping between terrain facets.
- **Carving is grip-limited.** At a crawl you pivot the board. At speed the edge carves an arc, and an arc can only be as tight as the edge can hold (`carveG`). Inside that limit the board tracks its own groove with almost no slip, so a clean carve keeps its speed.
- **Heelside and toeside are separate edges.** The toe edge bites a little faster and harder; the heel edge is a touch softer and wider (`toeEdgeRate`, `heelEdgeRate`, `toeGrip`, `heelGrip`). Which one you're on follows your stance and whether you're riding switch.
- **Braking is a skid.** Brake throws the board sideways and the scraping edge slows you, up to about 0.6 g on full brake (`brakeMu`).
- **Crooked landings settle** onto the line of travel over a moment instead of snapping straight.
- **Pipes are exact.** The halfpipe and the quarterpipe are ridden on their true curved profile (no facets): the board follows the wall smoothly to vertical, keeps its speed through the transitions and airs straight up off the coping. Their walls grow out of the snow instead of starting as cliffs.
- Tune any of this in `src/config/tuning.ts`. `npm run terrain:lab` runs the Phase 2 terrain tests (quarterpipe, banks, halfpipe, ramps, angled landings). `npm run physics:lab` runs the real rider on test slopes in Node and prints speeds, stopping distances, carve slip and any sudden speed jumps.

## Camera

Drag with the mouse (or a thumb on the right half of a phone screen, or the right stick) to look around the rider; let go and the camera swings back behind you. Look speed is in Settings.

## Tech

- **TypeScript** for all game code
- **Three.js** for 3D graphics
- **Rapier** (`@dimforge/rapier3d-compat`) for physics
- **Vite** for the dev server and build
- **GitHub Pages** for hosting, deployed by `.github/workflows/deploy.yml`

## Project layout

```
index.html              page shell, HUD and buttons
src/main.ts             renderer, camera, game loop
src/world/testSlope.ts  grey-box test mountain and its colliders
src/config/tuning.ts    every feel number in one place: board handling, camera, scoring
src/rider/rider.ts      snowboard handling (carving, grip, tuck, brake)
src/game/scoring.ts     trick points, combos, multipliers (built, switched off for now)
src/game/run.ts         timed run from start gate to finish gate (switched off for now)
src/rider/riderModel.ts snowboarder model
src/camera/chaseCamera.ts  chase camera
src/input/input.ts      keyboard, gamepad and touch input
src/world/scenery.ts    the slopes beside the run (spurs, gullies, side hits), near forest, snow textures
src/world/mountain.ts   the mountain out to the horizon: ranges, summit, resort valley, distant forest
src/world/resort.ts     base lodge, chalets and the moving chairlift
src/world/rocks.ts      boulders and rock outcrops (solid near the run)
src/world/atmosphere.ts aerial perspective: valley haze, sun-warmed distance
src/world/terrainShade.ts  baked snow shading: blue hollows, warm crests, wind patches
src/world/sky.ts        alpine sky with drifting clouds, falling snow
src/ui/style.css        HUD and button styles
public/                 app icon and web app manifest
docs/ROADMAP.md         development plan
```

See [docs/ROADMAP.md](docs/ROADMAP.md) for the plan.

## Asset credits

- Rider "Hunter" (the current rider): new geometry made by `scripts/hunter.py` on the bind skeleton of Adobe Mixamo's "Remy" (royalty-free for use in games). File: `public/assets/rider/hunter.glb`.
- Rider: Adobe Mixamo character "Remy" (royalty-free for use in games), dressed as a snowboarder by `scripts/dress_remy_blender.py` (baggy jacket and pants, gloves, boots, beanie, goggles cut from his own skinned meshes). File: `public/assets/rider/remy_rider.glb`. Earlier riders below are kept as fallbacks.
- Rider: based on "Snowboarder Onirix" (https://sketchfab.com/3d-models/snowboarder-onirix-b8a85b8427c64d098ca598188baca93c) by onirix (https://sketchfab.com/onirix), licensed under CC-BY-4.0 (http://creativecommons.org/licenses/by/4.0/). Changes: recoloured (red hoodie, black pants, blue goggles), logos and the original board removed, animations stripped; posed in-game by SEND IT's own rig. File: `public/assets/rider/rider_onirix.glb`.
- Fallback rider body: the "X Bot" character from the three.js examples (`examples/models/gltf/Xbot.glb`, originally from Adobe Mixamo, royalty-free for use in games). Animations are stripped; clothing, beanie and goggles are generated in code (`src/rider/riderSkin.ts`).
- Textures and sky: CC0 assets from Poly Haven (see `public/assets/polyhaven/manifest.json`).
