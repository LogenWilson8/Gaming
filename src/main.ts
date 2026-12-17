import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import RAPIER from '@dimforge/rapier3d-compat';
import { TestSlope } from './world/testSlope';
import { createSky, Snowfall, SKY } from './world/sky';
import { Rider } from './rider/rider';
import { ChaseCamera } from './camera/chaseCamera';
import { Input } from './input/input';

const FIXED_DT = 1 / 60;
const isTouch = matchMedia('(pointer: coarse)').matches;

async function start() {
  await RAPIER.init();

  // ------------------------------------------------------------ renderer
  const canvas = document.getElementById('game') as HTMLCanvasElement;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, isTouch ? 1.75 : 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.95;

  const scene = new THREE.Scene();
  scene.add(createSky());
  scene.fog = new THREE.Fog(SKY.horizon.clone(), 260, 3200);
  const snowfall = new Snowfall(isTouch ? 600 : 1400);
  scene.add(snowfall.points);

  const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 5000);

  // ------------------------------------------------------------- lights
  // Cool blue sky fill + warm sun gives snow its blue shadows and golden highlights.
  scene.add(new THREE.HemisphereLight(0xc4dcff, 0xb4c6de, 0.95));
  const sun = new THREE.DirectionalLight(0xffeccc, 3.0);
  sun.castShadow = true;
  sun.shadow.mapSize.setScalar(isTouch ? 1024 : 2048);
  const sc = sun.shadow.camera;
  sc.left = sc.bottom = -40;
  sc.right = sc.top = 40;
  sc.near = 1;
  sc.far = 300;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.03;
  scene.add(sun, sun.target);
  const sunOffset = SKY.sunDir.clone().multiplyScalar(140);

  // ------------------------------------------------------------ physics
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  world.timestep = FIXED_DT;
  const slope = new TestSlope(scene, world, RAPIER);

  // ---------------------------------------------------- rider + controls
  const input = new Input(canvas);
  const rider = new Rider(scene, world, RAPIER);
  const downRay = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });
  const chase = new ChaseCamera(camera, (p) => {
    downRay.origin = { x: p.x, y: p.y + 30, z: p.z };
    const hit = world.castRay(downRay, 80, true, undefined, undefined, undefined, rider.rigidBody ?? undefined);
    return hit ? p.y + 30 - hit.timeOfImpact : null;
  });

  const startPos = slope.slopeToWorld(0, 1.0, 4);
  function restart() {
    rider.spawn(startPos, 0);
    chase.reset();
    setFollow(true);
  }

  // Free camera (orbit around the rider) for looking at the course.
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.maxPolarAngle = Math.PI * 0.49;
  controls.minDistance = 3;
  controls.maxDistance = 400;
  controls.enabled = false;
  let follow = true;

  const restartBtn = document.getElementById('restart') as HTMLButtonElement;
  const camBtn = document.getElementById('camera') as HTMLButtonElement;
  const stats = document.getElementById('stats')!;
  const kmh = document.getElementById('kmh')!;
  const hint = document.getElementById('hint')!;

  function setFollow(on: boolean) {
    follow = on;
    controls.enabled = !on;
    camBtn.textContent = on ? 'Free camera' : 'Follow rider';
    if (!on) controls.target.copy(rider.position);
    else chase.reset();
  }
  restartBtn.addEventListener('click', () => restart());
  camBtn.addEventListener('click', () => setFollow(!follow));
  // Buttons shouldn't keep keyboard focus (Space/Enter would re-trigger them).
  for (const b of [restartBtn, camBtn]) b.addEventListener('pointerup', () => b.blur());

  // Android can lock to landscape once the game is full screen. iPhone Safari
  // ignores this, so the rotate-your-phone screen covers that case.
  if (isTouch) {
    const goLandscape = async () => {
      try {
        if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
          await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
        }
        const o = screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> };
        await o.lock?.('landscape');
      } catch {
        /* not supported on this device: fine */
      }
    };
    addEventListener('pointerdown', goLandscape, { once: true });
  }

  // Control hint, shown at the start and faded once the rider gets going.
  let hintShown = 0;
  const hintText = () =>
    input.lastDevice === 'touch' || (isTouch && input.lastDevice === 'keyboard')
      ? 'Left thumb: drag to steer · push up to tuck · pull down to brake'
      : input.lastDevice === 'gamepad'
        ? 'Left stick: steer · RT / stick up: tuck · LT / stick down: brake · Start: restart'
        : 'A / D or ← →: steer · W / ↑: tuck · S / ↓: brake · R: restart · C: camera';

  // Exposed for automated checks in the browser console.
  (window as unknown as { sendIt: unknown }).sendIt = { rider, restart, input };

  // -------------------------------------------------------------- resize
  function resize() {
    const w = window.innerWidth, h = window.innerHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  addEventListener('resize', resize);
  resize();

  restart();

  // ---------------------------------------------------------------- loop
  const timer = new THREE.Timer();
  timer.connect(document);
  let acc = 0;
  let fpsTime = 0, fpsFrames = 0, fps = 0;
  let topSpeed = 0;

  renderer.setAnimationLoop((now) => {
    timer.update(now);
    const dt = Math.min(timer.getDelta(), 0.1);

    input.update(dt);
    if (input.consume('restart')) restart();
    if (input.consume('camera')) setFollow(!follow);

    acc += dt;
    while (acc >= FIXED_DT) {
      rider.prePhysics(input, FIXED_DT);
      world.step();
      acc -= FIXED_DT;
    }
    rider.update(dt);

    // Fell off the world: put them back at the top.
    if (rider.active && rider.position.y < slope.bottomY - 40) restart();

    if (follow) chase.update(dt, rider);
    else {
      controls.target.lerp(rider.position, 1 - Math.exp(-dt * 4));
      controls.update();
    }
    const focus = follow ? rider.position : controls.target;

    // Keep the shadow box centred on the action.
    sun.target.position.copy(focus);
    sun.position.copy(focus).add(sunOffset);
    snowfall.update(dt, camera.position);
    renderer.render(scene, camera);

    // HUD
    fpsFrames++;
    fpsTime += dt;
    if (fpsTime > 0.5) {
      fps = Math.round(fpsFrames / fpsTime);
      fpsFrames = 0;
      fpsTime = 0;
    }
    const speedKmh = Math.round(rider.speed * 3.6);
    topSpeed = Math.max(topSpeed, speedKmh);
    kmh.textContent = String(speedKmh);
    const air = !rider.grounded && rider.airTime > 0.25 ? `AIR ${rider.airTime.toFixed(1)}s` : rider.lastAir > 0.4 ? `last air ${rider.lastAir.toFixed(1)}s` : '';
    stats.textContent = `${fps} fps · top ${topSpeed} km/h\n${air}`;

    hintShown += dt;
    hint.textContent = hintText();
    hint.classList.toggle('hidden', hintShown > 7 && rider.speed > 4);
  });

  document.getElementById('loading')!.classList.add('hidden');
}

start().catch((err) => {
  console.error(err);
  const el = document.getElementById('loading')!;
  el.textContent = 'Could not start SEND IT: ' + (err?.message ?? err);
});
