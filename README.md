# SEND IT

A stylized 3D arcade snowboarding game focused on freestyle riding, speed, tricks, exploration and progression. Snowboarding only.

It runs in a web browser on computer and phone, and can be added to a phone's home screen to launch full screen like an app.

## Play the current build

Once GitHub Pages is on (see below), the latest build is at:
**https://logenwilson8.github.io/Gaming/**

Right now it's a test slope with real snowboard handling (step 2): carve down the run, tuck for speed, skid to brake, and hit the kickers, rails, boxes and halfpipe. Tricks and scoring come in steps 3 and 4.

On a phone, hold it sideways (landscape). Add it to your home screen to play full screen.

| Action | Keyboard | Gamepad | Phone |
| --- | --- | --- | --- |
| Steer | A / D or ← → | Left stick | Left thumb: drag left / right |
| Tuck (faster, push off) | W or ↑ | RT or stick up | Left thumb: push up |
| Brake (skid) | S or ↓ | LT or stick down | Left thumb: pull down |
| Restart | R | Start | Restart button |
| Free camera / follow | C | Back | Camera button |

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
