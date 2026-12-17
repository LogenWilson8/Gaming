# SEND IT

A stylized 3D arcade snowboarding game focused on freestyle riding, speed, tricks, exploration and progression. Snowboarding only.

It runs in a web browser on computer and phone, and can be added to a phone's home screen to launch full screen like an app.

## Play the current build

Once GitHub Pages is on (see below), the latest build is at:
**https://logenwilson8.github.io/Gaming/**

Right now it's the step 1 grey-box test slope: press **Drop test rider** to send a placeholder rider down one of three lanes (kicker line, rail lane, box lane). There are no riding controls yet; those arrive in step 2.

| Action | Computer | Phone |
| --- | --- | --- |
| Look around | Drag mouse, scroll to zoom | Drag, pinch to zoom |
| Drop test rider | `R` or the button | Button |
| Follow rider / free camera | `C` or the button | Button |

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
src/world/testRider.ts  placeholder physics rider (replaced in step 2)
src/ui/style.css        HUD and button styles
public/                 app icon and web app manifest
docs/ROADMAP.md         development plan
```

See [docs/ROADMAP.md](docs/ROADMAP.md) for the plan.
