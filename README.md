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
| Steer | A / D or ← → | Left stick | Left thumb: drag left / right |
| Tuck (faster, push off) | W or ↑ | RT or stick up | Left thumb: push up |
| Brake (progressive: a little scrubs speed, full stops) | S or ↓ (tap / hold) | LT or stick down | Left thumb: pull down |
| Jump (hold to load, release to pop) | Space | A | JUMP button |
| Spin (in the air) | A / D | Stick left / right | Left thumb left / right |
| Flip (in the air) | W front / S back | Stick up / down | Left thumb up / down |
| Grab (in the air, hold) | K or Shift | X or RB | GRAB button |
| Restart | R | Start | Restart button |
| Free camera / follow | C | Back | Camera button |

Grabs depend on the direction you hold when you press grab: nothing = Indy, right = Melon, left = Stalefish, up = Nose grab, down = Tail grab. Ride onto a rail or box (or ollie onto it) to grind: straight on is a 50-50, sideways is a boardslide. On the rail, push up for a nose press, down for a tail press, and flick left/right to swing between 50-50 and boardslide. Release jump to pop off; steer as you pop to hop off to that side. Land with the board lined up (forward or switch) and upright for a clean landing; way off and you bail.

## Run it locally

Needs [Node.js](https://nodejs.org) 20 or newer.

```bash
npm install
npm run dev
```

`npm run dev` prints a local address and a network address. Open the network address on your phone (same Wi-Fi) to test there.

`npm run build` makes a production build in `dist/`.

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
src/rider/rider.ts      snowboard handling (carving, grip, tuck, brake)
src/rider/riderModel.ts snowboarder model
src/camera/chaseCamera.ts  chase camera
src/input/input.ts      keyboard, gamepad and touch input
src/world/scenery.ts    valley, forest, peaks, snow textures
src/world/sky.ts        sky and falling snow
src/ui/style.css        HUD and button styles
public/                 app icon and web app manifest
docs/ROADMAP.md         development plan
```

See [docs/ROADMAP.md](docs/ROADMAP.md) for the plan.

## Asset credits

- Rider: based on "Snowboarder Onirix" (https://sketchfab.com/3d-models/snowboarder-onirix-b8a85b8427c64d098ca598188baca93c) by onirix (https://sketchfab.com/onirix), licensed under CC-BY-4.0 (http://creativecommons.org/licenses/by/4.0/). Changes: recoloured (red hoodie, black pants, blue goggles), logos and the original board removed, animations stripped; posed in-game by SEND IT's own rig. File: `public/assets/rider/rider_onirix.glb`.
- Fallback rider body: the "X Bot" character from the three.js examples (`examples/models/gltf/Xbot.glb`, originally from Adobe Mixamo, royalty-free for use in games). Animations are stripped; clothing, beanie and goggles are generated in code (`src/rider/riderSkin.ts`).
- Textures and sky: CC0 assets from Poly Haven (see `public/assets/polyhaven/manifest.json`).
