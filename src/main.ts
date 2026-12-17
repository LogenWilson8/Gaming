import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import RAPIER from '@dimforge/rapier3d-compat';
import { TestSlope, LANES } from './world/testSlope';
import { TestRider } from './world/testRider';
import { createSky, Snowfall, SKY } from './world/sky';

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

  const camera = new THREE.PerspectiveCamera(62, 1, 0.1, 5000);

  // ------------------------------------------------------------- lights
  // Cool blue sky fill + warm low sun gives snow its blue shadows and golden highlights.
  scene.add(new THREE.HemisphereLight(0xc4dcff, 0xb4c6de, 0.95));
  const sun = new THREE.DirectionalLight(0xffeccc, 3.0);
  sun.castShadow = true;
  sun.shadow.mapSize.setScalar(isTouch ? 1024 : 2048);
  const sc = sun.shadow.camera;
  sc.left = sc.bottom = -45;
  sc.right = sc.top = 45;
  sc.near = 1;
  sc.far = 250;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.03;
  scene.add(sun, sun.target);
  const sunOffset = SKY.sunDir.clone().multiplyScalar(140);

  // ------------------------------------------------------------ physics
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  world.timestep = FIXED_DT;
  const slope = new TestSlope(scene, world, RAPIER);

  // --------------------------------------------------------------- rider
  const rider = new TestRider(scene, world, RAPIER);
  const lanes = [LANES.kickers, LANES.rail, LANES.box];
  const laneNames = ['kicker line', 'rail lane', 'box lane'];
  let laneIndex = -1;
  let follow = false;

  // ------------------------------------------------------------- camera
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.maxPolarAngle = Math.PI * 0.49;
  controls.minDistance = 4;
  controls.maxDistance = 400;
  // Start with an overview looking down the whole run from above the gate.
  const overviewTarget = slope.slopeToWorld(0, 0, 150);
  camera.position.copy(slope.slopeToWorld(-48, 38, 10));
  controls.target.copy(overviewTarget);
  controls.update();

  const dropBtn = document.getElementById('drop') as HTMLButtonElement;
  const camBtn = document.getElementById('camera') as HTMLButtonElement;
  const stats = document.getElementById('stats')!;
  // Exposed for automated checks in the browser console.
  (window as unknown as { sendIt: unknown }).sendIt = { rider, drop };

  function drop() {
    laneIndex = (laneIndex + 1) % lanes.length;
    rider.spawn(slope.slopeToWorld(lanes[laneIndex], 1.4, 6));
    setFollow(true);
  }
  function setFollow(on: boolean) {
    follow = on && rider.active;
    controls.enabled = !follow;
    camBtn.textContent = follow ? 'Free camera' : rider.active ? 'Follow rider' : 'Free camera';
    if (!follow && rider.active) controls.target.copy(rider.position);
  }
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

  dropBtn.addEventListener('click', drop);
  camBtn.addEventListener('click', () => setFollow(!follow));
  addEventListener('keydown', (e) => {
    if (e.code === 'KeyR' || e.code === 'Enter') drop();
    if (e.code === 'KeyC') setFollow(!follow);
  });

  // -------------------------------------------------------------- resize
  function resize() {
    const w = window.innerWidth, h = window.innerHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    // Wider vertical FOV in portrait so the slope still fits on a phone.
    camera.fov = w < h ? 78 : 62;
    camera.updateProjectionMatrix();
  }
  addEventListener('resize', resize);
  resize();

  // ---------------------------------------------------------------- loop
  const timer = new THREE.Timer();
  timer.connect(document);
  let acc = 0;
  let fpsTime = 0, fpsFrames = 0, fps = 0;
  const camGoal = new THREE.Vector3();
  const lookGoal = new THREE.Vector3();
  const lookAt = new THREE.Vector3().copy(overviewTarget);
  const flatVel = new THREE.Vector3();
  const lastDir = slope.downhill.clone();

  renderer.setAnimationLoop((now) => {
    timer.update(now);
    const dt = Math.min(timer.getDelta(), 0.1);
    acc += dt;
    while (acc >= FIXED_DT) {
      rider.prePhysics();
      world.step();
      acc -= FIXED_DT;
    }
    rider.update(dt);

    // Reset the rider if they fall off the world or reach the end of the runout.
    if (rider.active && (rider.position.y < slope.bottomY - 30)) {
      rider.despawn();
      setFollow(false);
    }

    if (follow && rider.active) {
      flatVel.copy(rider.velocity).setY(0);
      if (flatVel.lengthSq() > 4) lastDir.lerp(flatVel.normalize(), 1 - Math.exp(-dt * 3)).normalize();
      camGoal.copy(rider.position).addScaledVector(lastDir, -10).add(new THREE.Vector3(0, 4.5, 0));
      lookGoal.copy(rider.position).addScaledVector(lastDir, 6).add(new THREE.Vector3(0, 0.5, 0));
      const k = 1 - Math.exp(-dt * 5);
      camera.position.lerp(camGoal, k);
      lookAt.lerp(lookGoal, 1 - Math.exp(-dt * 8));
      camera.lookAt(lookAt);
    } else {
      controls.update();
      lookAt.copy(controls.target);
    }

    // Keep the shadow box centred on what we're looking at.
    sun.target.position.copy(lookAt);
    sun.position.copy(lookAt).add(sunOffset);

    snowfall.update(dt, camera.position);
    renderer.render(scene, camera);

    fpsFrames++;
    fpsTime += dt;
    if (fpsTime > 0.5) {
      fps = Math.round(fpsFrames / fpsTime);
      fpsFrames = 0;
      fpsTime = 0;
    }
    const lines = [`${fps} fps`];
    if (rider.active) {
      lines.push(`${Math.round(rider.speed * 3.6)} km/h · ${laneNames[laneIndex]}`);
      lines.push(rider.airborne ? `AIR ${rider.airTime.toFixed(1)}s` : rider.lastAir > 0.3 ? `last air ${rider.lastAir.toFixed(1)}s` : '');
    } else {
      lines.push(isTouch ? 'Drag to look · pinch to zoom' : 'Drag to look · scroll to zoom · R to drop');
    }
    stats.textContent = lines.join('\n');
  });

  document.getElementById('loading')!.classList.add('hidden');
}

start().catch((err) => {
  console.error(err);
  const el = document.getElementById('loading')!;
  el.textContent = 'Could not start SEND IT: ' + (err?.message ?? err);
});
