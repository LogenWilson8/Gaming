import * as THREE from 'three';
import '@fontsource/titan-one/400.css';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import RAPIER from '@dimforge/rapier3d-compat';
import { TestSlope } from './world/testSlope';
import { createSky, Snowfall, SKY } from './world/sky';
import { Rider } from './rider/rider';
import { ChaseCamera } from './camera/chaseCamera';
import { Input } from './input/input';
import { SnowTrail, SnowSpray } from './fx/snowTrail';
import { loadPhotoAssets, type PhotoSky } from './world/photoAssets';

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
  renderer.toneMappingExposure = 0.85;

  const scene = new THREE.Scene();
  const skyDome = createSky();
  scene.add(skyDome);
  scene.fog = new THREE.Fog(SKY.horizon.clone(), 260, 3200);
  const snowfall = new Snowfall(isTouch ? 600 : 1400);
  scene.add(snowfall.points);

  const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 5000);

  // ------------------------------------------------------------- lights
  // Cool blue sky fill + warm sun gives snow its blue shadows and golden highlights.
  scene.add(new THREE.HemisphereLight(0xc4dcff, 0xb4c6de, 0.6));
  // Image-based lighting from the sky: realistic reflections on the rider, board and snow.
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  envScene.add(createSky());
  envScene.add(new THREE.Mesh(new THREE.PlaneGeometry(100, 100).rotateX(-Math.PI / 2).translate(0, -2, 0), new THREE.MeshBasicMaterial({ color: 0xe6eef8 })));
  scene.environment = pmrem.fromScene(envScene, 0.02).texture;
  scene.environmentIntensity = 0.55;
  const sun = new THREE.DirectionalLight(0xffeccc, 2.7);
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
  let sunOffset = SKY.sunDir.clone().multiplyScalar(140);

  // ------------------------------------------------------------ physics
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  world.timestep = FIXED_DT;
  const slope = new TestSlope(scene, world, RAPIER);

  // Photo-scanned snow, rock and sky (CC0, Poly Haven). Loads in the background so the
  // game starts instantly on the procedural look, then upgrades when the files arrive.
  const hemi = scene.children.find((o) => o instanceof THREE.HemisphereLight) as THREE.HemisphereLight | undefined;
  function applyPhotoSky(sky: PhotoSky) {
    // Spin the panorama so its sun sits where the run was lit for (sun across and behind).
    const s = new THREE.Vector3(...sky.info.sunDir);
    const yaw = Math.atan2(s.x, s.z) - Math.atan2(SKY.sunDir.x, SKY.sunDir.z);
    const rot = new THREE.Euler(0, -yaw, 0);
    scene.background = sky.background;
    scene.backgroundRotation.copy(rot);
    scene.backgroundIntensity = sky.info.bgIntensity ?? 1;
    const env = pmrem.fromEquirectangular(sky.envHdr).texture;
    scene.environment = env;
    scene.environmentRotation.copy(rot);
    scene.environmentIntensity = sky.info.envIntensity ?? 0.6;
    skyDome.visible = false;
    // The photo's sky already lights the shadows; ease off the fake fill.
    if (hemi) hemi.intensity = 0.25;
    // Light and sparkles follow the real sun (shared vector, updated in place).
    SKY.sunDir.copy(s.applyEuler(rot)).normalize();
    if (SKY.sunDir.y < 0.15) SKY.sunDir.y = 0.15;
    SKY.sunDir.normalize();
    sunOffset = SKY.sunDir.clone().multiplyScalar(140);
    // Fog blends into the photo's own horizon haze.
    const fog = scene.fog as THREE.Fog;
    fog.color.setRGB(...sky.info.horizon, THREE.SRGBColorSpace);
    SKY.horizon.copy(fog.color);
    sky.envHdr.dispose();
  }
  loadPhotoAssets(isTouch, renderer.capabilities.getMaxAnisotropy()).then((assets) => {
    if (!assets) return;
    slope.applyPhotoAssets(assets);
    if (assets.sky) applyPhotoSky(assets.sky);
  });

  // ---------------------------------------------------- rider + controls
  const input = new Input(canvas);
  const rider = new Rider(scene, world, RAPIER);
  const downRay = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });
  const chase = new ChaseCamera(camera, (p) => {
    downRay.origin = { x: p.x, y: p.y + 30, z: p.z };
    const hit = world.castRay(downRay, 80, true, undefined, undefined, undefined, rider.rigidBody ?? undefined);
    return hit ? p.y + 30 - hit.timeOfImpact : null;
  });
  // Line of sight from the rider to the camera, so jumps and rails never block the view.
  const sightRay = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 });
  chase.clearance = (from, to) => {
    const d = to.clone().sub(from);
    const len = d.length();
    if (len < 1e-3) return len;
    d.divideScalar(len);
    sightRay.origin = { x: from.x, y: from.y, z: from.z };
    sightRay.dir = { x: d.x, y: d.y, z: d.z };
    const hit = world.castRay(sightRay, len, true, undefined, undefined, undefined, rider.rigidBody ?? undefined);
    return hit ? hit.timeOfImpact : len;
  };

  const trail = new SnowTrail(isTouch ? 1600 : 3000);
  const spray = new SnowSpray(isTouch ? 500 : 1000);
  scene.add(trail.mesh, spray.points);
  rider.rails = slope.rails;
  rider.pipes = slope.pipes;
  chase.kickers = slope.kickers;


  // Trick callouts.
  const trickEl = document.getElementById('trick')!;
  const trickName = trickEl.querySelector('.name') as HTMLDivElement;
  const trickLanding = trickEl.querySelector('.landing') as HTMLDivElement;
  let trickTimer = 0;
  const trickHype = trickEl.querySelector('.hype') as HTMLElement;
  const flashEl = document.getElementById('flash')!;
  function showTrick(name: string, landing: string, cls: string, time = 2.2, hype = '', tier = 0) {
    trickName.textContent = name;
    trickHype.textContent = hype;
    trickEl.dataset.tier = String(tier);
    trickEl.dataset.landing = cls;
    if (tier >= 2) {
      // Screen flash and a little punch for the big ones.
      flashEl.classList.remove('go');
      void flashEl.offsetWidth;
      flashEl.classList.add('go');
      document.body.classList.remove('punch');
      void document.body.offsetWidth;
      document.body.classList.add('punch');
    }
    trickLanding.textContent = landing;
    trickLanding.className = 'landing ' + cls;
    // Restart the boom-in animation.
    trickEl.classList.remove('show', 'out');
    void trickEl.offsetWidth;
    trickEl.classList.add('show');
    trickTimer = time;
    if (name) snowBurst();
  }
  // Little puff of snowflakes thrown off the text as it lands.
  function snowBurst() {
    const n = 18 + Number(trickEl.dataset.tier || 0) * 10;
    for (let i = 0; i < n; i++) {
      const f = document.createElement('i');
      f.className = 'flake';
      const ang = Math.random() * Math.PI * 2;
      const dist = (60 + Math.random() * 110) * (1 + Number(trickEl.dataset.tier || 0) * 0.35);
      f.style.setProperty('--dx', `${Math.cos(ang) * dist}px`);
      f.style.setProperty('--dy', `${Math.sin(ang) * dist * 0.6 + 30}px`);
      f.style.setProperty('--s', `${0.5 + Math.random()}`);
      f.style.animationDelay = `${Math.random() * 0.08}s`;
      trickEl.appendChild(f);
      setTimeout(() => f.remove(), 1300);
    }
  }
  rider.onTrick = (t) => {
    const label = t.landing === 'clean' ? 'Clean landing' : t.landing === 'sketchy' ? 'Sketchy' : 'Bail!';
    // How big was it? Rotation, flips, grab time, rails and hang time all count.
    const grabT = t.grabs.reduce((a, g) => a + g.time, 0);
    const size = t.spinDeg / 180 + t.flips * 2.2 + Math.min(2, grabT * 1.5) + t.grinds.length * 1.2 + Math.max(0, t.airTime - 0.8) * 1.5;
    let tier = size >= 7 ? 3 : size >= 4 ? 2 : size >= 1.5 ? 1 : 0;
    const words = [
      ['NICE!', 'SMOOTH!', 'CLEAN!'],
      ['SICK!', 'STEEZY!', 'BUTTERY!'],
      ['MASSIVE!', 'HUGE!', 'STOMPED!'],
      ['INSANE!', 'LEGENDARY!', 'SENT IT!'],
    ];
    let hype = t.name ? words[tier][Math.floor(Math.random() * 3)] : '';
    if (t.landing === 'sketchy') { hype = t.name ? 'SKETCHY!' : ''; tier = Math.min(tier, 1); }
    if (t.landing === 'bail') { hype = 'OOF!'; tier = 0; }
    showTrick(t.name || (t.landing === 'bail' ? 'Wipeout' : ''), label, t.landing, t.landing === 'bail' ? 2.6 : 2.2 + tier * 0.3, hype, tier);
  };
  rider.onGrind = (name) => showTrick(name, '', '', 1.2);

  // Phone action buttons.
  const bindHold = (id: string, set: (on: boolean) => void) => {
    const el = document.getElementById(id)!;
    const on = (e: Event) => { e.preventDefault(); set(true); el.classList.add('on'); };
    const off = (e: Event) => { e.preventDefault(); set(false); el.classList.remove('on'); };
    el.addEventListener('pointerdown', on);
    el.addEventListener('pointerup', off);
    el.addEventListener('pointercancel', off);
    el.addEventListener('pointerleave', off);
  };
  bindHold('jumpBtn', (v) => (input.touchJump = v));
  bindHold('grabBtn', (v) => (input.touchGrab = v));

  rider.onLand = (impact) => {
    // Puff of snow on touchdown, bigger for harder landings.
    if (impact > 2) spray.emit(Math.min(60, Math.round(impact * 5)), rider.contact, new THREE.Vector3(), 1.5);
  };

  const startPos = slope.slopeToWorld(0, 1.0, 4);
  function restart() {
    rider.spawn(startPos, 0);
    trail.break();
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

  // Controls live behind the How to play button in the menu bar (tap again to close).
  let howtoOpen = false;
  const howtoBtn = document.getElementById('howto') as HTMLButtonElement;
  const setHowto = (open: boolean) => {
    howtoOpen = open;
    hint.textContent = hintText();
    hint.classList.toggle('hidden', !open);
    howtoBtn.classList.toggle('on', open);
    howtoBtn.setAttribute('aria-expanded', String(open));
  };
  howtoBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    setHowto(!howtoOpen);
    howtoBtn.blur();
  });
  hint.addEventListener('click', () => setHowto(false));
  const hintText = () =>
    input.lastDevice === 'touch' || (isTouch && input.lastDevice === 'keyboard')
      ? 'Left thumb: steer, up = tuck, down = brake · JUMP: hold and release to pop · In the air: left/right spins, up/down flips, GRAB · On rails: up/down press, flick to swap'
      : input.lastDevice === 'gamepad'
        ? 'Stick: steer / tuck / brake · A: hold and release to jump · In the air: stick spins and flips, X or RB grabs · Start: restart'
        : 'A/D steer · W tuck · S brake · Space: hold and release to jump · In the air: A/D spin, W/S flip, K/Shift grab · On rails: W/S press, A/D swap · R restart';

  // Exposed for automated checks in the browser console.
  (window as unknown as { sendIt: unknown }).sendIt = { rider, restart, input, slope, camera, setFollow };

  // --------------------------------------------------------- post effects
  // Soft bloom so sun-lit snow and glints glow a little, like a camera would see it.
  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.22, 0.35, 2.2);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());

  // -------------------------------------------------------------- resize
  function resize() {
    const w = window.innerWidth, h = window.innerHeight;
    renderer.setSize(w, h, false);
    composer.setPixelRatio(renderer.getPixelRatio());
    composer.setSize(w, h);
    // Bloom at reduced resolution on phones to save battery.
    const br = isTouch ? 0.35 : 0.5;
    bloom.resolution.set(w * br, h * br);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    spray.setScale(h * renderer.getPixelRatio(), camera.fov);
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
      rider.postPhysics();
      acc -= FIXED_DT;
    }
    rider.update(dt, acc / FIXED_DT);

    // Board track and snow spray.
    if (rider.active && (rider.state === 'ride' || rider.state === 'pipe') && rider.grounded && rider.speed > 1) {
      const skid = Math.min(1, rider.slip / 4 + (input.brake > 0.1 ? input.brake : 0));
      const width = THREE.MathUtils.lerp(0.3, 0.75, skid) + Math.abs(rider.edge) * 0.05;
      trail.add(rider.contact, rider.across, width, Math.max(Math.abs(rider.edge), skid));
      // Spray comes off the edge: on hard carves at speed and when skidding to a stop.
      const carve = Math.abs(rider.edge) * Math.min(1, rider.speed / 15);
      const amount = (carve > 0.45 ? (carve - 0.45) * 2 : 0) + skid * Math.min(1, rider.speed / 6);
      if (amount > 0.05) {
        const out = rider.across.clone().multiplyScalar(rider.edge >= 0 ? 1 : -1);
        if (skid > carve) out.add(rider.velocity.clone().normalize()).normalize();
        spray.emit(Math.ceil(amount * 90 * dt * 4), rider.contact, out, 2 + rider.speed * 0.25);
      }
    } else trail.break();
    spray.update(dt);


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
    composer.render(dt);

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
    const air = rider.state === 'air' && rider.airTime > 0.25 ? `AIR ${rider.airTime.toFixed(1)}s` : rider.lastAir > 0.4 ? `last air ${rider.lastAir.toFixed(1)}s` : '';
    stats.textContent = `${fps} fps · top ${topSpeed} km/h\n${air}`;

    if (howtoOpen) hint.textContent = hintText();
    if (trickTimer > 0) {
      trickTimer -= dt;
      if (trickTimer <= 0) trickEl.classList.add('out');
    }
  });

  document.getElementById('loading')!.classList.add('hidden');
}

start().catch((err) => {
  console.error(err);
  const el = document.getElementById('loading')!;
  el.textContent = 'Could not start SEND IT: ' + (err?.message ?? err);
});
