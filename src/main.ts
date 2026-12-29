import * as THREE from 'three';
import '@fontsource/barlow-condensed/600.css';
import '@fontsource/barlow-condensed/700.css';
import '@fontsource/barlow-condensed/700-italic.css';
import '@fontsource/barlow-condensed/800-italic.css';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { SMAAPass } from 'three/examples/jsm/postprocessing/SMAAPass.js';
import { ridingOutput } from './fx/speedWarp';
import { gladeView } from './camera/gladeView';
import { CSM } from 'three/examples/jsm/csm/CSM.js';
import { SHADOW_LAYER, spruce } from './world/trees';
import RAPIER from '@dimforge/rapier3d-compat';
import { Countryside } from './world/countryside';
import { TestSlope } from './world/testSlope';
import { AlpinePark, stepTrailPhysics } from './world/alpinePark';
import { createSky, SKY, LIGHT, Snowfall } from './world/sky';
import { installAtmosphere, ATMO } from './world/atmosphere';
import { Rider } from './rider/rider';
import { ChaseCamera } from './camera/chaseCamera';
import { Input, type RideInput } from './input/input';
import { SLIDE } from './rider/handspring';
import { SPLAT } from './rider/splat';
import { WIPEOUT } from './rider/wipeout';
import { Snowball } from './fx/snowball';
import { SplatMark } from './fx/splatMark';
import { WoodChips } from './fx/woodChips';
import { WipeoutSnow } from './fx/wipeoutSnow';
import { contactShadow } from './fx/contactShadow';
import { deckCentre, deckAxis } from './world/powder';
import { boardTrackWidth, SnowTrail, SnowSpray, SnowClumps, BodyImprints, type Press } from './fx/snowTrail';
import { landingSnow, tailSpray } from './fx/landingSnow';
import { loadPhotoAssets } from './world/photoAssets';
import { POWDER } from './world/powder';
import { setupSoundtrack } from './audio/soundtrack';
import { Sound, type RideSound } from './audio/sound';
import { loadAlpine } from './rider/alpine';
import { loadRiderSkin } from './rider/riderSkin';
import { loadSettings, saveSettings, CONTROL_DEFAULTS, CONTROL_SCALE, type ControlSize, type Settings } from './ui/settings';
import { readIncomingChallenge, buildShareUrl, shareScore, beatLine, oldLine, pointsToGo, cleanName, rememberFriend, loadFriends, RULES, OLD_RULES, ruleName, type Challenge, type FriendScore } from './game/challenge';
import { Scoring } from './game/scoring';
import { SkillClock } from './ui/skillClock';
import { CloseCalls } from './game/closeCall';
import { CloseTrick } from './game/closeTrick';
import { RunTimer, formatTime, loadBest, saveBest } from './game/run';
import { ActiveRide, coinsFor, coinsText, newRunId, payRun } from './game/coins';
import { RideTime, RunTricks, xpFor } from './game/xp';
import { RUN } from './config/tuning';
import { Hunt } from './game/hunt';
import { HuntHud } from './ui/huntHud';
import { HuntMirror } from './fx/huntMirror';
import { Shop } from './ui/shop';
import { ShopView } from './ui/shopView';
import { RiderLevel } from './ui/level';
import { build, renderUpdates } from './ui/updates';
import { ControlHints } from './ui/controlHints';
import { holdSideways, turnFreely } from './ui/sideways';
import { healViewport } from './ui/viewport';

const FIXED_DT = 1 / 60;
const isTouch = matchMedia('(pointer: coarse)').matches;

// The three Alpine glades sit inside the run, separate from the forest's
// shadow batches. Use their existing world-space envelopes for one cheap
// caster draw. Drop a broken tree's standing shadow and restore it on reset.
function gladeShadows(scene: THREE.Scene, park: AlpinePark) {
  const shape = spruce(45, true, true);
  shape.computeBoundingBox();
  const bounds = shape.boundingBox!;
  const radius = Math.max(bounds.max.x, bounds.max.z, -bounds.min.x, -bounds.min.z);
  const trees = new THREE.InstancedMesh(shape, new THREE.MeshBasicMaterial(), park.crowns.length);
  trees.layers.set(SHADOW_LAYER);
  trees.castShadow = true;
  scene.add(trees);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), scale = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  return () => {
    let count = 0;
    for (const crown of park.crowns) {
      if (crown.tree?.broken) continue;
      const width = crown.radius / radius;
      scale.set(width, crown.high / bounds.max.y, width);
      trees.setMatrixAt(count++, m.compose(crown.foot, q.setFromUnitVectors(up, crown.up), scale));
    }
    trees.count = count;
    trees.instanceMatrix.needsUpdate = true;
  };
}

/** Use a conservative, fixed field of view for the light volumes so the chase
 * lens can move freely without reallocating frustums or changing texel sizes. */
function createCascades(scene: THREE.Scene, camera: THREE.PerspectiveCamera, strength: number) {
  const bounds = new THREE.PerspectiveCamera(76, camera.aspect, camera.near, camera.far);
  const lighting = THREE.ShaderChunk.lights_pars_begin;
  const csm = new CSM({
    parent: scene, camera: bounds, cascades: 3, maxFar: 112, mode: 'custom',
    customSplitsCallback: (_count, _near, far, splits) => { splits.push(10 / far, 36 / far, 1); },
    lightDirection: SKY.sunDir.clone().negate(), lightIntensity: strength,
    shadowMapSize: 1536, lightNear: 0.5, lightFar: 520, lightMargin: 82,
  });
  csm.fade = true;
  // Splits never change. Supply those constants directly to the CSM lighting
  // chunk, so custom snow shaders and late-loading skins keep onBeforeCompile.
  const ranges = csm.breaks.map((end, i) => `vec2(${(csm.breaks[i - 1] ?? 0).toFixed(7)}, ${end.toFixed(7)})`);
  THREE.ShaderChunk.lights_pars_begin = /* glsl */ `
    #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS == 3
      #define USE_CSM
      #define CSM_CASCADES 3
      #define CSM_FADE
      const float cameraNear = ${bounds.near.toFixed(6)};
      const float shadowFar = ${csm.maxFar.toFixed(6)};
      const vec2 CSM_cascades[3] = vec2[3](${ranges.join(', ')});
      uniform mat4 directionalShadowMatrix[3];
    #endif
    ${lighting}`;
  for (let i = 0; i < csm.lights.length; ++i) {
    const light = csm.lights[i];
    light.color.copy(SKY.sunColor);
    // Only trees need long-range silhouettes. The two near maps also
    // include the board, park hardware and rider.
    if (i === 2) light.shadow.camera.layers.set(SHADOW_LAYER);
    else light.shadow.camera.layers.enable(SHADOW_LAYER);
    light.shadow.bias = [-0.000018, -0.000055, -0.00016][i];
    light.shadow.radius = 1.55;
    light.shadow.normalBias = [0.006, 0.024, 0.075][i];
  }
  return csm;
}

async function start() {
  // Phones never use ambient occlusion, so they skip its download.
  const [n8ao] = await Promise.all([isTouch ? null : import('n8ao').catch(() => null), RAPIER.init()]);

  // ------------------------------------------------------------ renderer
  const canvas = document.getElementById('game') as HTMLCanvasElement;
  /** The picture's size in CSS pixels, set by resize(). */
  let viewW = 1, viewH = 1, viewStale = false;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', stencil: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, isTouch ? 1.75 : 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.8;

  // Aerial perspective (valley haze, sun-warmed distance) replaces three's flat fog.
  installAtmosphere();
  const scene = new THREE.Scene();
  const skyDome = createSky();
  scene.add(skyDome);
  scene.fog = new THREE.FogExp2(SKY.air.clone(), ATMO.density);

  // Far plane reaches the distant ranges (~12 km).
  const camera = new THREE.PerspectiveCamera(60, 1, 0.15, 22000);
  const treeView = isTouch ? new THREE.Frustum() : null;
  const viewProjection = new THREE.Matrix4();

  // ------------------------------------------------------------- lights
  // A broad, nearly neutral fill lifts the underside of the board and
  // softens the transition to shade. Keep the low sun for surface relief.
  const hemi = new THREE.HemisphereLight(0xc5d5ea, 0xe4ddd5, 1.28);
  scene.add(hemi);
  // Image-based lighting from the same sky the player sees, over a sunlit snowfield.
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  envScene.add(createSky());
  const envGround = new THREE.Mesh(new THREE.CircleGeometry(3000, 32).rotateX(-Math.PI / 2).translate(0, -40, 0), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.78, 0.83, 0.92) }));
  envScene.add(envGround);
  scene.environment = pmrem.fromScene(envScene, 0.03).texture;
  pmrem.dispose();
  scene.environmentIntensity = 0.25;
  const sun = new THREE.DirectionalLight(SKY.sunColor.getHex(), 8.25);
  const csm = isTouch ? null : createCascades(scene, camera, sun.intensity);
  const sc = sun.shadow.camera;
  sc.near = 1;
  sc.far = 300;
  // Keep the depth offset below a texel at this low sun angle. A large
  // constant bias visibly detaches the feet and rail posts from the snow.
  sun.shadow.bias = -0.00008;
  sun.shadow.normalBias = 0.016;
  sun.shadow.radius = 1.7;
  // Light-weight shadow stand-ins (trees) live on their own layer that only the sun sees.
  sc.layers.enable(SHADOW_LAYER);
  scene.add(sun, sun.target);
  const sunOffset = SKY.sunDir.clone().multiplyScalar(140);
  // On phones the shadow box follows the rider in whole shadow-map texels, so shadow
  // edges stay put on the snow instead of crawling and shimmering as you move.
  const sunZ = sunOffset.clone().normalize();
  const sunX = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), sunZ).normalize();
  const sunY = new THREE.Vector3().crossVectors(sunZ, sunX);
  const shadowFocus = new THREE.Vector3();

  // ------------------------------------------------------------ physics
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  world.timestep = FIXED_DT;
  // Trail choice: the main menu stores it and reloads, since the world is built once at start.
  const choice = localStorage.getItem('sendit.trail');
  const trailId = choice === 'country' || choice === 'alpine' ? choice : 'run';
  const trailName = (id: string) => id === 'country' ? 'Countryside' : id === 'alpine' ? 'Alpine Park' : 'Mountain Run';
  // A friend's challenge link names its trail: switch to that trail first (the world is built once, so reload).
  const incoming = readIncomingChallenge();
  if (incoming && incoming.trail !== trailId) {
    localStorage.setItem('sendit.trail', incoming.trail);
    location.reload();
  }
  const challenge: Challenge | null = incoming;
  if (challenge) rememberFriend(challenge);
  const slope = trailId === 'country' ? new Countryside(scene, world, RAPIER)
    : trailId === 'alpine' ? new AlpinePark(scene, world, RAPIER) : new TestSlope(scene, world, RAPIER);

  // Photo-scanned snow and rock (CC0, Poly Haven). Loads in the background so the
  // game starts instantly on the procedural look, then upgrades when the files arrive.
  // The sky is our own (an alpine sky that matches the haze), so the HDRI isn't fetched.
  loadPhotoAssets(isTouch, renderer.capabilities.getMaxAnisotropy(), { sky: false }).then((assets) => {
    if (assets) slope.applyPhotoAssets(assets);
  });

  // ---------------------------------------------------- rider + controls
  const input = new Input(canvas);
  const rider = new Rider(scene, world, RAPIER);
  rider.model.hype.seed = Math.floor(Math.random() * 1000);
  // A foreground trunk crossing the sight ray used to snap the camera to
  // the rider. Skip only glade trees for the camera, never for the rider.
  const hardSurface = (c: RAPIER.Collider) => slope.solids.get(c.handle) !== 'tree';
  function cameraHit(ray: RAPIER.Ray, length: number) {
    const body = rider.rigidBody ?? undefined;
    const hit = world.castRay(ray, length, true, undefined, undefined, undefined, body);
    if (hit && slope instanceof AlpinePark && !hardSurface(hit.collider)) {
      return world.castRay(ray, length, true, undefined, undefined, undefined, body, hardSurface);
    }
    return hit;
  }
  const downRay = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });
  // A downward floor probe must see through overhangs. The separate
  // rider-to-lens ray and all rider contacts still hit the solid roof.
  const countryFloor = (c: RAPIER.Collider) => !slope.solids.has(c.handle);
  const chase = new ChaseCamera(camera, (p) => {
    downRay.origin.x = p.x; downRay.origin.y = p.y + 30; downRay.origin.z = p.z;
    const hit = slope instanceof Countryside
      ? world.castRay(downRay, 80, true, undefined, undefined, undefined, rider.rigidBody ?? undefined, countryFloor)
      : cameraHit(downRay, 80);
    return hit ? p.y + 30 - hit.timeOfImpact : null;
  });
  // Line of sight from the rider to the camera, so jumps and rails never block the view.
  const sightRay = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 });
  const sightDir = new THREE.Vector3();
  chase.clearance = (from, to) => {
    const d = sightDir.subVectors(to, from);
    const len = d.length();
    if (len < 1e-3) return len;
    d.divideScalar(len);
    sightRay.origin.x = from.x; sightRay.origin.y = from.y; sightRay.origin.z = from.z;
    sightRay.dir.x = d.x; sightRay.dir.y = d.y; sightRay.dir.z = d.z;
    const hit = cameraHit(sightRay, len);
    return hit ? hit.timeOfImpact : len;
  };

  // How far the snow is above or below a point, along the slope. NaN off an edge or on a box, a rock or a wall.
  const snowRay = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });
  const trackLife = isTouch ? 20 : 30;
  const trail = new SnowTrail(slope.snowTex.normal, isTouch ? 1200 : 1800, (p, n) => {
    snowRay.origin.x = p.x + n.x * 0.5; snowRay.origin.y = p.y + n.y * 0.5; snowRay.origin.z = p.z + n.z * 0.5;
    snowRay.dir.x = -n.x; snowRay.dir.y = -n.y; snowRay.dir.z = -n.z;
    const hit = world.castRay(snowRay, 1, true, undefined, undefined, undefined, rider.rigidBody ?? undefined);
    return hit && hit.collider.shapeType() === RAPIER.ShapeType.TriMesh ? 0.5 - hit.timeOfImpact : NaN;
  }, slope.powder, trackLife);
  const shadow = contactShadow(world, RAPIER.ShapeType.TriMesh, (p) => slope.powder.at(p));
  scene.add(shadow.mesh);
  const spray = new SnowSpray(isTouch ? 360 : 1600);
  const snow = new Snowfall(isTouch ? 400 : 2500, rider.renderPosition);
  scene.add(snow.points);
  const clumps = new SnowClumps(isTouch ? 96 : 420, trackLife);
  const imprints = new BodyImprints(isTouch ? 14 : 24);
  const wipeoutSnow = new WipeoutSnow(spray, isTouch);
  const snowball = new Snowball(slope.snowTex.normal);
  const splatMark = new SplatMark();
  splatMark.attach(slope.solidMaterials);
  const canvasMSAA = renderer.getContext().getContextAttributes()?.antialias === true;
  const gladeFocus = slope instanceof AlpinePark ? gladeView(slope.solidMaterials[0], slope.solidMaterials[1]) : null;
  const chips = new WoodChips(isTouch ? 14 : 28);
  const smallTrees = slope instanceof AlpinePark ? slope.smallTrees : null;
  const refreshGlades = slope instanceof AlpinePark ? gladeShadows(scene, slope) : null;
  scene.add(chips.mesh, snowball, trail.group, spray.points, clumps.mesh, imprints.group);
  let bailRested = false;
  const sprayOut = new THREE.Vector3(), sprayVelocity = new THREE.Vector3();
  const handP = new THREE.Vector3();
  let lastImpact = 0;
  const lastBank = new THREE.Vector3(1e9, 0, 0);
  rider.rails = slope.rails;
  rider.pipes = slope.pipes;
  if (slope instanceof Countryside) chase.rideGrade = Math.tan(slope.frame.rotation.x);
  chase.kickers = slope.kickers;
  if (slope instanceof AlpinePark) chase.crowns = slope.crowns;
  rider.kickers = slope.kickers;
  rider.solids = slope.solids;
  rider.smallTrees = smallTrees;


  // Trick callouts.
  const trickEl = document.getElementById('trick')!;
  const trickName = trickEl.querySelector('.name') as HTMLDivElement;
  const trickLanding = trickEl.querySelector('.landing') as HTMLDivElement;
  let trickTimer = 0, warmingTag = false;
  function finishTagWarmup() {
    if (!warmingTag) return;
    warmingTag = false;
    skillClock.prime(false);
    trickClose.textContent = trickHype.textContent = '';
    trickEl.classList.remove('show');
    trickName.textContent = trickLanding.textContent = trickPts.textContent = '';
    trickEl.style.removeProperty('opacity');
    trickEl.style.removeProperty('transform');
    trickEl.style.removeProperty('z-index');
    trickEl.removeAttribute('aria-hidden');
  }
  const trickHype = trickEl.querySelector('.hype') as HTMLElement;
  const trickPts = trickEl.querySelector('.pts') as HTMLElement;
  const trickClose = trickEl.querySelector('.close') as HTMLElement;
  function showTrick(name: string, landing: string, cls: string, time = 2.2, hype = '', tier = 0, pts = 0, close = '') {
    if (!name || run.phase === 'finished') { clearTag(); return; }
    const changing = preview && time === Infinity;
    preview = false;
    trickName.title = name;
    if (name.length > 26) name = name.replaceAll('Frontside', 'FS').replaceAll('Backside', 'BS').replaceAll('Double ', '2× ').replaceAll('Triple ', '3× ').replaceAll(' to ', ' › ');
    trickName.textContent = name;
    trickHype.textContent = hype;
    trickPts.textContent = pts > 0 ? `+${pts}` : '';
    trickClose.textContent = close;
    trickEl.dataset.tier = String(tier);
    trickEl.dataset.landing = cls;
    trickLanding.textContent = landing;
    trickLanding.className = 'landing ' + cls;
    // Restart the pop-in animation.
    if (!changing) { trickEl.classList.remove('show', 'out'); void trickEl.offsetWidth; }
    trickEl.classList.add('show');
    trickTimer = time;
  }
  // Refresh the preview only when a named component changes.
  let preview = false, turns = 0, flips = 0, grip = '';
  function clearTag() {
    preview = false;
    trickTimer = 0;
    trickEl.classList.remove('show', 'out');
  }
  function trackAir() {
    if (rider.state !== 'air' || run.phase === 'finished') {
      if (preview) clearTag();
      return;
    }
    const n = rider.airHalfTurns, f = rider.airFlips, g = rider.grabName || '';
    if (!preview && !n && !f && !g) {
      if (rider.doingAirTrick && trickTimer > 0) clearTag();
      return;
    }
    if (preview && turns === n && flips === f && grip === g) return;
    turns = n; flips = f; grip = g;
    const parts = [];
    if (f) parts.push((Math.abs(f) > 1 ? Math.abs(f) + '× ' : '') + (f > 0 ? 'Front flip' : 'Back flip'));
    if (n) parts.push((n > 0 ? 'FS ' : 'BS ') + Math.abs(n) * 180);
    if (g) parts.push(g);
    if (!parts.length) { clearTag(); return; }
    showTrick(parts.join(' '), 'In air', '', Infinity);
    preview = true;
  }
  // ------------------------------------------------ scoring + the timed run
  const scoring = new Scoring();
  const hudCombo = { points: 0, multiplier: 1, tricks: 0, timeLeft: 0 };
  const skillClock = new SkillClock();
  // Falls you steer, a private test: build with VITE_LOOSE=1. Mountain Run only, so the other
  // trails show today's falls for comparison. Its runs are never kept as a best or shared.
  const huntTest = import.meta.env.VITE_HUNT === '1' && trailId === 'run';
  const looseTest = (import.meta.env.VITE_LOOSE === '1' || huntTest) && trailId === 'run';
  rider.looseFalls = input.looseFalls = looseTest;
  const run = new RunTimer();
  run.finishZ = slope.finishZ;
  let best = looseTest ? 0 : loadBest();
  let railSlipped = false;
  // For XP: what this run landed, and how much of the trail was really ridden.
  const tricks = new RunTricks();
  const ridden = new RideTime();
  const fmt = (n: number) => n.toLocaleString('en-US');
  rider.onTrick = (raw) => {
    const t = railSlipped && raw.landing !== 'bail'
      ? { ...raw, landing: 'sketchy' as const, perfect: false, linkDrop: false } : raw;
    railSlipped = false;
    if (run.phase === 'finished') return;
    const sc = scoring.addTrick(t, closeTrick.take(), run.phase === 'running' ? closeTrick.takeSkill() : null);
    if (sc.skill) skillClock.bank(sc.skill, chase.dynamic > 0);
    else skillClock.reset();
    if (t.linkDrop) return;
    if (run.phase === 'running') tricks.land(t);
    hunt?.trick(hunt.me, t);
    const label = sc.grade === 'perfect' ? 'Perfect' : sc.grade === 'clean' ? 'Clean' : sc.grade === 'sketchy' ? 'Sketchy' : 'Crash';
    if (!t.name && sc.grade !== 'bail') { clearTag(); return; }
    // Keep the grade and repeat warning independent of the score tier.
    const pts = sc.points;
    let tier = pts >= 2400 ? 3 : pts >= 1300 ? 2 : pts >= 500 ? 1 : 0;
    let hype = sc.stale ? 'Repeat' : '';
    if (sc.grade === 'sketchy') { hype = ''; tier = Math.min(tier, 1); }
    if (sc.grade === 'bail') { hype = ''; tier = 0; }
    showTrick(t.name || (sc.grade === 'bail' ? 'Wipeout' : ''), sc.grade === 'bail' ? t.cause || 'Crash' : label, sc.grade === 'perfect' ? 'clean' : sc.grade, sc.grade === 'bail' ? 2.2 : 2 + tier * 0.25, hype, tier, pts, sc.close ? `${sc.close.name} ×${Number(sc.close.mult.toFixed(2))}` : '');
    if (pts > 0 && !sc.stale && (sc.grade === 'clean' || sc.grade === 'perfect')) sound.cheer(tier, sc.grade === 'perfect');
  };
  document.body.classList.toggle('noscore', !RUN.enabled);
  // Line score (top right): total, a flow bar that runs down between tricks,
  // and the live combo under it.
  const comboTxt = document.getElementById('comboTxt')!;
  const flowBar = document.querySelector('#lineScore .flow i') as HTMLElement;
  let comboFlash = 0, countLeft = 0, pending = -1, pendingMult = 0;
  const countSteps: string[] = [];
  scoring.onBank = (pts, _m, n) => {
    if (n > 1 || pts >= 2400) sound.reward(n >= 4 || pts >= 2400);
    if (pts >= 2400 && !stillShop.matches && chase.dynamic > 0) {
      // Format a bounded set of display steps only at the bank event.
      for (let i = 0; i <= 14; i++) countSteps[i] = fmt(Math.round(scoring.total - pts * (1 - i / 14) ** 3));
      countLeft = 0.42;
      scoreEl.animate([{ scale: '1.14', color: 'var(--ink)' }, { scale: '1' }], 320);
    } else countLeft = 0;
    comboTxt.textContent = 'Banked +' + fmt(pts);
    comboFlash = 1.6;
  };
  scoring.onLose = (pts) => {
    comboTxt.textContent = `Lost −${fmt(pts)}`;
    comboFlash = 1.6;
  };
  const scoreEl = document.getElementById('scoreTotal')!;
  const challengeEl = document.getElementById('challenge')!;
  let challengeTxt = '';
  if (challenge && challenge.rules !== RULES) challengeEl.textContent = oldLine(challenge);
  let lastScore = 0;
  const timeEl = document.getElementById('runTime')!;
  const progEl = document.querySelector('#progress i') as HTMLElement;
  const resultsEl = document.getElementById('results')!;
  let resultsTimer = -1;
  const active = new ActiveRide();
  const level = new RiderLevel();
  void level.read();
  let runId = '';
  run.onStart = () => {
    runId = newRunId();
    active.reset();
    tricks.reset();
    ridden.reset();
  };
  /** Pays the finished run and fills in the Coins row. A later run may be on the sheet by the time the save answers. */
  function payCoins(score: number) {
    const row = document.getElementById('resCoins')!, id = runId;
    const coins = coinsFor({ score, time: run.time, topSpeed: run.topSpeed, length: run.finishZ - RUN.startZ, active: active.seconds });
    row.textContent = coins ? 'Saving…' : coinsText(null);
    if (coins) payRun(id, trailId, score, coins).then((p) => { if (id === runId) row.textContent = coinsText(p); });
  }
  /** Saves the finished run's XP under the same id. Its own save: neither waits for the other. */
  function payXp() {
    const id = runId;
    void level.finish(id, trailId, xpFor({ time: run.time, topSpeed: run.topSpeed, length: run.finishZ - RUN.startZ }, ridden, tricks), () => id === runId);
  }
  run.onFinish = () => {
    if (resultsTimer !== -1) return;
    resultsTimer = 1.3;
    skillClock.reset();
    if (rider.state !== 'bail') clearTag();
    document.body.classList.add('rideOut');
    input.resetTouch();
    scoring.bank();
    const st = scoring.stats;
    const newBest = st.total > best;
    if (newBest) { best = st.total; if (!looseTest) saveBest(best); sound.reward(true); }
    const set = (id: string, v: string) => (document.getElementById(id)!.textContent = v);
    set('resScore', fmt(st.total));
    set('resBest', newBest && st.total > 0 ? 'New best!' : `Best ${fmt(best)}`);
    document.getElementById('resSkill')!.hidden = !scoring.skillTotal;
    set('resSkill', 'Practice skill +' + fmt(scoring.skillTotal) + ' · separate from score');
    set('resTime', formatTime(run.time));
    set('resSpeed', `${Math.round(run.topSpeed * 3.6)} km/h`);
    set('resTrick', st.bestTrick ? `${st.bestTrick.name} (${fmt(st.bestTrick.points)})` : 'None yet');
    set('resCombo', fmt(st.bestCombo));
    set('resLandings', `${st.perfect} perfect · ${st.clean} clean · ${st.bails} crashes`);
    payCoins(st.total);
    payXp();
    resultsEl.classList.toggle('best', newBest && st.total > 0);
    lastScore = st.total;
    (document.getElementById('resShare') as HTMLButtonElement).textContent = 'Share score';
    const beatEl = document.getElementById('resBeat')!;
    beatEl.hidden = !challenge;
    if (challenge) {
      const bl = beatLine(challenge, st.total);
      beatEl.textContent = bl.text;
      beatEl.classList.toggle('won', bl.won);
    }
    if (hunt) {
      huntHud!.results(hunt);
      sound.reward(hunt.won);
    }
  };
  document.getElementById('resShare')!.hidden = looseTest;
  document.getElementById('resShare')!.addEventListener('click', async (e) => {
    const btn = e.currentTarget as HTMLButtonElement;
    btn.blur();
    const text = `I scored ${fmt(lastScore)} on SEND IT. Can you beat it?`;
    const how = await shareScore(text, buildShareUrl(lastScore, settings.name, trailId));
    btn.textContent = how === 'copied' ? 'Link copied' : how === 'failed' ? 'Could not share' : 'Share score';
  });
  // Opens the feedback form in a new tab. The address says which trail and build, and nothing about the run or the rider.
  const feedback = document.getElementById('resFeedback') as HTMLAnchorElement;
  const about = new URLSearchParams({ trail: trailName(trailId) });
  if (build.length) about.set('version', build.slice(0, 2).join('-'));
  feedback.search = String(about);
  feedback.addEventListener('click', () => feedback.blur());
  // Enter opens the form here. Anywhere else it restarts the run, which would clear the results.
  feedback.addEventListener('keydown', (e) => { if (e.key === 'Enter') e.stopPropagation(); });
  document.getElementById('resAgain')!.addEventListener('click', (e) => {
    (e.currentTarget as HTMLElement).blur();
    restart();
  });
  // After the finish the rider coasts and brakes to a stop on their own.
  const finishInput: RideInput = { steer: 0, tuck: 0, brake: 0.8, jump: false, grab: false };
  const stepIn: RideInput = { steer: 0, tuck: 0, brake: 0, jump: false, grab: false, drift: false, airX: 0, airY: 0 };
  const latchIn: RideInput = { steer: 0, tuck: 0, brake: 0, jump: false, grab: false, drift: false };
  rider.onGrind = (name, event) => {
    showTrick(name, '', '', 1.2);
    if (event === 'entry') sound.railOn(rider.grindRail?.kind, rider.speed);
  };

  input.onCancelJump = () => rider.cancelJumpInput();
  const hints = new ControlHints(document.getElementById('ctlHint')!);

  // The shop opens from the main menu only. It shows the live scene beside its sheet, and puts gear on Hunter.
  const stillShop = matchMedia('(prefers-reduced-motion: reduce)');
  const shopView = new ShopView(camera, document.querySelector<HTMLElement>('#shop .sheet')!, () => stillShop.matches);
  const shop = new Shop({
    dress(look) {
      // Never in a ride: gear saved too late for this one goes on at the next menu.
      if (!atMenu) return;
      rider.skin?.setOutfit(look.outfit);
      rider.model.setBoard(look.board);
    },
    view: (slot) => { shopView.slot = slot; },
    turn: () => shopView.turn(),
    drag: (px) => shopView.drag(px),
    opened() {
      input.resetTouch();
      mainMenu.inert = true;
      shopView.open();
      rider.skin?.alpine?.shop(true);
    },
    closed() {
      mainMenu.inert = false;
      shopView.close();
      rider.skin?.alpine?.shop(false);
      jumpHeld = input.jump;
    },
  }, document.getElementById('mmShop')!);
  // What is worn, read once at the start. A save that doesn't answer soon must not hold up the game.
  const gearRead = Promise.race([shop.load().then(() => shop.dress()), new Promise((resolve) => setTimeout(resolve, 2000))]);

  // The realistic rider loads in the background; the stand-in rides until then.
  // CC-BY 4.0 requires crediting the rider model's author wherever the game is shared.
  // Rider: the artist-made snowboarder (recoloured), falling back to the code-dressed body.
  const base = import.meta.env.BASE_URL;
  // Hunter uses the same bind skeleton as Remy. Keep the older skins as fallbacks.
  // start() waits on this (briefly) so the menu never shows the stand-in before the real rider arrives.
  const riderReady = loadAlpine(rider.model, renderer, isTouch)
    .catch(error => { console.warn('Loading original Hunter', error); return null; })
    .then(s => s ?? loadRiderSkin(rider.model, { url: `${base}assets/rider/hunter-sage.glb`, kind: 'clothed', legLength: 0.86, footDrop: 0.043, headFollow: 0.55 }))
    .then(async (s) => s ?? (await loadRiderSkin(rider.model, { url: `${base}assets/rider/remy_rider.glb`, kind: 'clothed', legLength: 0.86, footDrop: 0.05, headFollow: 0.55 })))
    .then(async (s) => s ?? (await loadRiderSkin(rider.model, { url: `${base}assets/rider/send_it_rider_v2.glb`, kind: 'parts', modelScale: 0.84, headFollow: 0.55 })))
    .then(async (s) => s ?? (await loadRiderSkin(rider.model, { url: `${base}assets/rider/rider_onirix.glb`, kind: 'clothed', legLength: 0.7, footDrop: 0, headFollow: 0.55 })))
    .then(async (s) => (rider.skin = s ?? (await loadRiderSkin(rider.model, { url: `${base}assets/rider/rider_base.glb`, kind: 'dress' }))))
    .then((s) => {
      // Riding state for hands, cloth, head look and breath (read only).
      if (s) s.ctx = rider;
      s?.setHeadwear(loadSettings().headwear);
      return gearRead;
    })
    .then(() => shop.dress());
  const settings: Settings = loadSettings();
  const sound = new Sound();
  // One reused object: the sound of this frame's ride.
  const heard: RideSound = { speed: 0, edge: 0, slip: 0, braking: 0, onSnow: false, loose: 0, ice: 0, charge: 0, rotation: 0, slide: 0, inAir: false, metal: null, paused: false };
  /** How loose the snow under the rider is: 0 groomed, 1 deep. */
  const snowDepth = () => slope.powder.sample(rider.physicsPosition, 2) ? slope.powder.depth : 0;
  const depthToSoftness = (bed: number) => THREE.MathUtils.smoothstep(bed, POWDER.groomed, POWDER.thin);
  const looseSnow = () => depthToSoftness(snowDepth());
  rider.sampleSoftness = looseSnow;
  rider.sampleDepth = snowDepth;
  rider.depthToSoftness = depthToSoftness;
  /** What a landing or a body hits right now, for its sound. */
  const landedOn = (softness?: number) => rider['onRock'] ? 'rock' : rider['onMetal'] ? (rider['metalBox'] ? 'box' : 'metal') : (softness ?? looseSnow());
  let previousYaw = 0, railCrash = false;
  setupSoundtrack(sound, settings);
  // Browsers only start audio after a tap or key press.
  const wake = () => sound.start();
  addEventListener('pointerdown', wake);
  addEventListener('pointerup', wake); // some mobile browsers unlock only at the end of a tap
  addEventListener('keydown', wake);
  rider.onLand = (impact, airTime) => {
    lastImpact = impact;
    chase.impact(impact);
    landingSnow(rider, spray, impact);
    if (impact > 1.5 && airTime > 0.15) sound.land(impact, landedOn());
  };
  rider.onPop = (charge) => {
    clearTag();
    if (follow && !test.cam && chase.dynamic > 0 && chase.filming) chase.lip.pop(rider, chase.kickers);
    sound.pop(charge, heard.loose, heard.speed);
    hints.popped(charge);
  };
  const vignette = document.getElementById('vignette')!;
  const closeCalls = new CloseCalls(slope instanceof AlpinePark ? slope.closeCallProps : []);
  rider.closeCallProps = closeCalls.props;
  // The bonus for a trick that passed close to the snow or something solid. Markers count here too, not above.
  const closeTrick = new CloseTrick(RAPIER, world, rider, slope.solids, closeCalls.props, slope.rails);
  /** Runs down after passing a marker. A pause in that time restarts the slow motion's cooldown, as it always has. */
  let markerT = 0;
  function cancelCloseCall() {
    closeCalls.cancel();
    markerT = 0;
    vignette.classList.remove('on');
    chase.setCloseCall(null, 0);
  }
  rider.onHelmetTouch = () => {
    // A real strike vetoes both ledgers even when the player chose Steady.
    closeTrick.spoil();
    skillClock.reset();
    if (run.phase !== 'running' || !follow || test.cam || !chase.dynamic || !chase.filming) return;
    if (closeCalls.focus) cancelCloseCall();
    chase.lip.strike(rider.stance);
  };
  // Knuckle huck: a hand touching the snow in the air throws a small, brief burst.
  rider.onKnuckleTouch = (p, vel) => {
    sound.spray(looseSnow(), 0.45);
    const along = vel.clone().setY(0);
    const dir = along.lengthSq() > 0.01 ? along.normalize().negate() : new THREE.Vector3(0, 0, -1);
    spray.emit(Math.round(10 + rider.speed * 1.2), p, dir.add(new THREE.Vector3(0, 0.7, 0)), 0.8 + rider.speed * 0.08);
  };
  rider.onBail = (impact) => {
    skillClock.reset();
    cancelCloseCall();
    const metal = railCrash || rider['onMetal'] || heard.metal !== null;
    sound.bail(impact, rider.fellOffRock ? 'rock' : metal ? 'metal' : 'snow', rider.snowContact ? looseSnow() : 0);
    railCrash = false;
    chase.impact(impact + 3);
    chase.shake(Math.min(0.68, 0.036 * impact + 0.007 * rider.speed), rider.dustSide);
    // Crater of snow thrown up where you hit: up and out along the slide.
    const k = Math.min(1, impact / 14 + rider.speed / 110);
    const dir = rider.velocity.clone().normalize().add(new THREE.Vector3(0, 0.8, 0));
    // Snow only: a rail, box or mid-air bail throws up no snow crater.
    // Off a rock the snow starts where the rider lands, not at the rock.
    if (rider.snowContact && !rider.fellOffRock) {
      const response = (0.32 + 0.68 * k) * (0.6 + 0.4 * looseSnow());
      spray.emit(Math.round(response * (60 + k * 90)), rider.contact, dir, 3 + rider.speed * 0.3 + k * 3);
      spray.emit(Math.round(response * (26 + k * 34)), rider.contact, new THREE.Vector3(), 1.2 + k * 2);
      const bed = slope.powder.at(rider.contact), turn = (Math.random() - 0.5) * 0.8;
      clumps.crater(rider.contact.clone().addScaledVector(slope.powder.up, bed), 0.5 + k * 0.5, Math.round(6 + k * 8));
      // In deep snow the body leaves a real hollow instead.
      if (bed < 0.08) imprints.stamp(rider.contact, rider.velocity, rider.groundNormal, 1, turn);
    }
    bailRested = false;
  };
  rider.onSolidHit = (kind, impact) => {
    if (kind === 'rock') return; // onBail has the crash
    cancelCloseCall();
    sound.bail(impact, kind);
    chase.impact(impact + 3);
    chase.shake(0.45 + impact * 0.03);
    if (rider.splatting) splatMark.stamp(rider.solidPoint, rider.solidNormal, rider.grounded ? rider.groundNormal : sprayUp, SPLAT.stand);
    bailRested = true; // on the feet or the back, never ploughed into a heap
  };
  rider.onTreeSnap = (impact, before) => {
    refreshGlades?.();
    closeTrick.spoil();
    chips.burst(rider.solidPoint, before, smallTrees!.snowAt, smallTrees!.snowUp);
    sound.crack(impact);
    chase.impact(impact * 0.6);
    chase.shake(0.6);
  };
  if (smallTrees) smallTrees.onDown = (at) => {
    // The top lands on the snow: that is the only snow a snapped tree throws up.
    spray.emit(isTouch ? 14 : 36, at, sprayUp, 1.6, 0.6);
    sound.land(3);
  };
  rider.onSideHit = (strength, bailed) => {
    // Clipped the side of a rail or box: a knock (the bail itself has its own crash).
    closeTrick.spoil();
    if (bailed) {
      if (rider.state !== 'air') showTrick('Side hit', 'Rail / box', 'bail');
      railCrash = true;
      return;
    }
    sound.land(3 + strength * 6, 'metal');
    chase.impact(3 + strength * 6);
  };
  rider.onRailSlip = () => {
    railSlipped = true;
    sound.land(4, 'metal');
    showTrick('Slipped off', '', 'sketchy', 1.2);
  };
  rider.onBreach = (slap, lip) => {
    if (!lip && !rider.snowContact) return;
    const load = slap ? rider.recoveryWeight : Math.min(1, rider.speed / 18);
    const soft = slap ? looseSnow() : undefined;
    const grains = soft !== undefined ? (0.24 + 0.76 * load) * (0.62 + 0.38 * soft) : 1;
    wipeoutSnow.burst(slap ? rider.wipeoutContact : rider.contact, rider.groundNormal, slap, rider.velocity, lip, grains);
    chase.shake((lip ? 0.4 : slap ? 0.3 : 0.2) * load, rider.dustSide);
    if (slap || lip) sound.land(2 + load * 3, landedOn(soft));
  };
  rider.onHandPlant = () => {
    const load = Math.min(1, rider.speed / 15);
    const soft = looseSnow();
    wipeoutSnow.hands(rider.palms, rider.handLoads, rider.groundNormal, rider.across, rider.velocity,
      (0.28 + 0.72 * load) * (0.59 + 0.41 * soft));
    chase.shake(0.16 * load * rider.palmPressure, rider.dustSide);
    sound.land(1.5 + 1.5 * load, landedOn(soft));
  };
  rider.onBailHit = (strength, softness) => {
    // Every slam into the snow on the way down throws up another burst.
    const soft = softness ?? (rider.snowContact ? looseSnow() : undefined);
    sound.land(3 + strength * 7, landedOn(soft));
    if (!rider.snowContact || soft === undefined) return;
    const part = rider.model.spill.contactPart;
    const side = part === 0 || part === 3 ? -1 : part === 1 || part === 4 ? 1 : rider.dustSide;
    chase.shake(0.31 * strength * (1 - 0.48 * soft), side);
    wipeoutSnow.slam(rider.contact, rider.groundNormal, strength * (0.58 + 0.42 * soft), rider.velocity);
    if (strength > 0.3) clumps.crater(rider.contact, 0.35 + strength * 0.3, Math.round(4 + strength * 8));
    // Each slam leaves the shape of a body in the snow, twisted by the tumble.
    imprints.stamp(rider.contact, rider.velocity, rider.groundNormal, 0.95 + Math.random() * 0.1, rider.splatting ? 0 : (Math.random() - 0.5) * 2.4);
  };

  // All trails have a fixed frame. Its inverse Z row gives course progress
  // without cloning the position or updating world matrices each tick.
  slope.frame.updateWorldMatrix(true, false);
  const local = new THREE.Matrix4().copy(slope.frame.matrixWorld).invert().elements;
  const distanceDown = (p: THREE.Vector3) => p.x * local[2] + p.y * local[6] + p.z * local[10] + local[14];

  // The snowball hunt, a private test: build with VITE_HUNT=1. Mountain Run only.
  const hunt: Hunt | null = huntTest && slope instanceof TestSlope ? new Hunt(scene, world, RAPIER, slope, rider, spray, isTouch, {
    say: (text, good) => huntHud!.say(text, good),
    sound(kind, strength = 1) {
      if (kind === 'beat') sound.pop(0.2);
      else if (kind === 'go') sound.reward(true);
      else if (kind === 'hit') sound.land(3 + strength * 8);
      else if (kind === 'gain') sound.reward(strength > 1);
      else if (kind === 'use') sound.spray(1, 1);
      else if (kind === 'reward') sound.reward(true);
      else if (kind === 'blast') { sound.land(12 * strength, 'box'); sound.crack(10); }
      else if (kind === 'roar') { sound.land(12); sound.spray(1, 1); }
      else sound.crack(6);
    },
    shake: (amount) => chase.shake(amount),
  }) : null;
  const huntHud = hunt ? new HuntHud(() => hunt.use(), (role) => { hunt.role = role; }) : null;
  const huntMirror = hunt ? new HuntMirror(isTouch) : null;

  /** One fixed physics step of the whole game (rider, world). */
  function simStep(inp: RideInput, h: number, headless: boolean) {
    hunt?.before(h, !atMenu, inp);
    rider.prePhysics(run.phase === 'finished' || hunt?.me.done ? finishInput : inp, h);
    stepTrailPhysics(world, rider, slope instanceof AlpinePark, slope instanceof Countryside);
    rider.postPhysics();
    hunt?.after(h);
    if (!atMenu && run.phase !== 'finished') {
      // A safe pass starts the marker timer. CloseTrick scores separately on landing.
      if (rider.state !== 'bail' && closeCalls.step(rider.physicsPosition, rider.physicsAirVelocity, rider.state === 'air' && !rider.grounded, follow && chase.dynamic > 0 && !chase.lip.active)) markerT = 1.65;
      closeTrick.step();
      chase.lip.step(rider, closeTrick.helmetGap);
    } else closeTrick.reset();
    if (headless) {
      rider.update(h, 1);
      hunt?.draw(h, 1, camera.position);
    }
    // Combo window runs down while riding the snow between tricks (half speed in the pipe).
    const riding = rider.grounded && (rider.state === 'ride' || rider.state === 'pipe');
    scoring.update(rider.state === 'pipe' ? h * 0.5 : h, riding);
    const down = distanceDown(rider.physicsPosition);
    if (run.phase === 'running') {
      active.step(h, inp);
      ridden.step(h, inp, RunTimer.progress(down, run.finishZ));
    }
    // The hunt decides when it is over, not the line.
    if (RUN.enabled) run.update(h, !hunt ? down : hunt.over ? run.finishZ : Math.min(down, run.finishZ - 1), rider.speed);
    if (resultsTimer > 0) {
      resultsTimer -= h;
      if (resultsTimer <= 0) {
        if (rider.state === 'bail' || !rider.grounded || rider.state === 'grind') resultsTimer = 0.28;
        else {
          resultsTimer = 0;
          clearTag();
          challengeEl.hidden = true;
          resultsEl.scrollTop = 0;
          resultsEl.classList.remove('hidden');
        }
      }
    }
  }

  const startPos = slope.slopeToWorld(0, 1.0, 4);
  function restart() {
    input.resetTouch();
    cancelCloseCall();
    closeCalls.reset();
    closeTrick.reset();
    splatMark.clear();
    smallTrees?.reset();
    refreshGlades?.();
    chips.clear();
    rider.spawn(startPos, 0);
    if (atMenu) hunt?.park();
    else hunt?.reset();
    sound.reset();
    scoring.reset();
    skillClock.reset();
    run.reset();
    railSlipped = railCrash = false;
    resultsTimer = -1;
    document.body.classList.remove('rideOut');
    countLeft = 0;
    pending = -1;
    clearTag();
    resultsEl.classList.add('hidden');
    challengeEl.hidden = !challenge;
    comboFlash = 0;
    comboTxt.textContent = '';
    trail.clear();
    clumps.clear();
    imprints.clear();
    spray.clear();
    lastBank.set(1e9, 0, 0);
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
  restartBtn.addEventListener('click', () => { restart(); setMenu(false); });
  camBtn.addEventListener('click', () => { setFollow(!follow); setMenu(false); });

  // ---------------------------------------------------------- menus
  // ☰ (top right) opens the menu and pauses the ride. Tabs: Play, Friends, Settings, How to play, Updates.
  const menuBtn = document.getElementById('menuBtn') as HTMLButtonElement;
  const menuEl = document.getElementById('menu')!;
  const mainMenu = document.getElementById('mainMenu')!;
  let menuOpen = false;
  let atMenu = true;
  let menuFrameReady = false;
  let jumpHeld = false; // coming back to the menu with jump down isn't dropping in
  let menuOpener: HTMLElement | null = null;
  // Let the browser activate focused buttons with Space before the global jump handler.
  for (const el of [mainMenu, menuEl, menuBtn]) {
    el.addEventListener('keydown', (e) => {
      if (atMenu && e.code === 'Space' && e.target instanceof HTMLButtonElement) e.stopPropagation();
    });
  }
  function setTab(tab: string) {
    menuEl.querySelectorAll<HTMLButtonElement>('.tabs button').forEach((b) => {
      const on = b.dataset.tab === tab;
      b.classList.toggle('on', on);
      b.setAttribute('aria-selected', String(on));
    });
    menuEl.querySelectorAll<HTMLElement>('section').forEach((sec) => (sec.hidden = sec.dataset.tab !== tab));
    if (tab === 'friends') renderFriends();
    if (tab === 'howto') hint.innerHTML = hintHtml();
    if (tab === 'updates') renderUpdates(document.getElementById('pane-updates')!);
    menuEl.scrollTop = 0;
  }
  function setMenu(open: boolean, tab = 'play') {
    menuOpen = open;
    menuEl.classList.toggle('hidden', !open);
    menuBtn.setAttribute('aria-expanded', String(open));
    menuBtn.setAttribute('aria-label', open ? 'Close menu' : atMenu ? 'How to play' : 'Menu');
    mainMenu.inert = open || !atMenu;
    if (open) {
      input.resetTouch();
      setTab(tab);
      menuEl.querySelector<HTMLButtonElement>('.tabs .on')?.focus({ preventScroll: true });
    } else {
      menuBtn.blur();
      if (atMenu) menuOpener?.focus({ preventScroll: true });
      menuOpener = null;
    }
  }
  function openMainPanel(opener: HTMLElement, tab: string) {
    menuOpener = opener;
    setMenu(true, tab);
  }
  menuBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (atMenu && !menuOpen) openMainPanel(menuBtn, 'howto');
    else setMenu(!menuOpen);
  });
  menuEl.querySelectorAll<HTMLButtonElement>('.tabs button').forEach((b) => b.addEventListener('click', () => setTab(b.dataset.tab!)));
  // Arrow keys: left and right change tab, up and down scroll the panel instead of reaching the ride's input.
  menuEl.addEventListener('keydown', (e) => {
    if (!(e.target instanceof HTMLButtonElement) || !e.code.startsWith('Arrow')) return;
    e.stopPropagation();
    const tabs = [...menuEl.querySelectorAll<HTMLButtonElement>('.tabs button')];
    const at = tabs.indexOf(e.target);
    const by = e.code === 'ArrowRight' ? 1 : e.code === 'ArrowLeft' ? -1 : 0;
    if (at < 0 || !by) return;
    e.preventDefault();
    const next = tabs[(at + by + tabs.length) % tabs.length];
    setTab(next.dataset.tab!);
    next.focus();
  });
  document.getElementById('resume')!.addEventListener('click', () => setMenu(false));
  document.getElementById('toMain')!.addEventListener('click', () => { setMenu(false); showMainMenu(); });
  // Tap outside the panel closes it.
  canvas.addEventListener('pointerdown', () => { if (menuOpen) setMenu(false); });
  addEventListener('keydown', (e) => {
    if (e.code !== 'Escape' && e.target instanceof HTMLElement && e.target.closest('input,select,textarea,[contenteditable]')) return;
    if (e.code === 'Escape' || e.code === 'KeyM') { if (!atMenu || menuOpen) setMenu(!menuOpen); }
  });

  function showMainMenu() {
    atMenu = true;
    menuFrameReady = false;
    turnFreely();
    jumpHeld = input.jump;
    menuBtn.setAttribute('aria-label', 'How to play');
    restart();
    rider.waiting = true;
    shop.dress();
    void level.read();
    mainMenu.classList.remove('hidden');
    mainMenu.inert = false;
    document.body.classList.add('atMenu');
  }
  let dropLatch = false;
  let againHeld = true;
  function dropIn() {
    if (!atMenu) return;
    finishTagWarmup();
    shop.close();
    atMenu = false;
    rider.waiting = false;
    dropLatch = true; // the key that dropped you in doesn't also ollie
    mainMenu.classList.add('hidden');
    document.body.classList.remove('atMenu');
    hunt?.reset();
    chase.reset();
    setMenu(false);
  }
  // The menus work on a phone held upright, riding doesn't: RIDE then asks for the turn, and the turn drops you in.
  const upright = matchMedia('(pointer: coarse) and (orientation: portrait)');
  const askTurn = (on: boolean) => {
    document.body.classList.toggle('turning', on);
    mainMenu.inert = on || menuOpen || !atMenu;
  };
  function ride() {
    if (document.body.classList.contains('turning')) return;
    if (isTouch) void holdSideways();
    if (upright.matches) askTurn(true);
    else dropIn();
  }
  upright.addEventListener('change', () => {
    if (upright.matches || !document.body.classList.contains('turning')) return;
    askTurn(false);
    dropIn();
  });
  document.getElementById('notNow')!.addEventListener('click', () => {
    turnFreely();
    askTurn(false);
    jumpHeld = input.jump;
  });
  document.getElementById('dropIn')!.addEventListener('click', (e) => { (e.currentTarget as HTMLElement).blur(); ride(); });
  // Trail row on the main menu: picking one reloads the page into that trail.
  document.querySelectorAll<HTMLButtonElement>('#mainMenu [data-trail]').forEach((b) => {
    b.setAttribute('aria-pressed', String(b.dataset.trail === trailId));
    b.addEventListener('click', () => {
      if (b.dataset.trail === trailId) return;
      localStorage.setItem('sendit.trail', b.dataset.trail!);
      // Let the pencil underline move to the new line, then load it.
      mainMenu.inert = true;
      document.querySelectorAll('#mainMenu [data-trail]').forEach((o) => o.setAttribute('aria-pressed', String(o === b)));
      setTimeout(() => location.reload(), matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 200);
    });
  });
  const statsBtn = document.getElementById('mmStats')!;
  const settingsBtn = document.getElementById('mmSettings')!;
  statsBtn.addEventListener('click', () => openMainPanel(statsBtn, 'friends'));
  settingsBtn.addEventListener('click', () => openMainPanel(settingsBtn, 'settings'));
  const updatesBtn = document.getElementById('mmUpdates')!;
  updatesBtn.addEventListener('click', () => openMainPanel(updatesBtn, 'updates'));

  const hintHtml = () => {
    const touch = input.lastDevice === 'touch' || (isTouch && input.lastDevice !== 'gamepad');
    const pad = input.lastDevice === 'gamepad';
    if (!touch) {
      const left = input.mouseMode === 'ride';
      const look = input.mouseMode === 'look';
      const mouse = `<p><b>Mouse + keys</b> A/D carve · W tuck · S brake. Hold Space to load, release to jump. Arrows work too.</p>
        <p><b>Slide</b> Hold ${look ? '' : left ? 'right mouse or ' : 'left mouse or '}${input.driftKey.slice(-1)} and steer. Drag ${look ? 'the mouse' : 'with the middle button'} to look.</p>
        <p><b>Grab</b> ${look ? '' : 'Hold ' + (left ? 'left' : 'right') + ' mouse for Indy. Drag from the click to choose a grab. '}Shift or K Indy · U both hands · I Nose · comma Tail · J Stalefish · L Melon.</p>`;
      const controller = `<p><b>Controller</b> Left stick carves · RT/R2 tuck · LT/L2 brake · LB/L1 or B/○ slide. Hold A/× to load, release to jump.</p>
        <p><b>Grab</b> Hold RB/R1 or X/□ for Indy and aim with the right stick. Y/△ holds both hands. Centre the stick after a grab to look again.</p>`;
      return (pad ? controller + mouse : mouse + controller) + `
        <p><b>Aim a grab</b> Up Nose · down Tail · left Stalefish · right Melon. Keep turning independently.</p>
        <p><b>Spin & flip</b> At release or in the air, use WASD or the left stick. Sideways spins, up flips forward, down flips back. Centre before landing.</p>
        <p><b>On snow</b> Hold jump and steer to butter. Hold up or down for two-thirds of a second then centre before popping to press.</p>
${huntTest ? `
        <p><b>Snowball</b> Steer, hold W to push, S to brake and turn tighter, Space to hop. E throws snow. Roll the riders up before they crack you.</p>
        <p><b>Avalanche</b> Cracked open, you become the avalanche. E raises a wall, opens a gap or drops a slab in front of a rider, Space lunges. Leave nobody for the gondola.</p>
        <p><b>Riders</b> Ride through a rocket, TNT or a boxing glove to pick it up, E uses it. A clean trick makes your next hit count double. Then race for the gondola, it has one seat. Caught? E grabs your friends. On a controller E is Y/△ on the snow or D-pad up.</p>` : ''}
${looseTest ? `
        <p><b>Falls</b> Steer as you tumble. Hold slide or grab to curl into a snowball and keep rolling, let go to get up. Roll off a jump and you are riding again.</p>` : ''}
        <p><b>Rails</b> Land on top. Up/down presses, a sideways flick turns a quarter. Hold to turn further.</p>
        <p><b>Menu</b> Esc or Start/Options · R restarts · Settings changes mouse and slide bindings.</p>`;
    }
    return `<p><b>Ride</b> Left thumb to carve. Push up to tuck for speed, pull down to brake. Brake while turning to skid.</p>
      <p><b>Jump</b> hold JUMP to load, let go to pop. Pop right at the lip of a kicker.</p>
      <p><b>Jump</b> is the arrow button. A quick tap is a small jump. The longest hold is the biggest (about two-thirds of a second), and holding longer adds nothing.</p>
      <p><b>Tricks</b> hold the stick over as you let go of JUMP: sideways spins, up is a front flip, down a back flip. You turn for as long as you hold it. Push the other way to turn back. Let go before you land and the board settles itself.</p>
      <p><b>Slide</b> hold ACTION, the round stick on the right, and steer with your left thumb. Leave the right thumb still and it only slides.</p>
      <p><b>Butter</b> while you slide, push both sticks in towards each other, or both out. The board turns the way your left thumb points. Let go and it settles.</p>
      <p><b>Hill bomb</b> hold JUMP and push the left stick down on the snow. Let go to pop big.</p>
      <p><b>Grabs</b> hold ACTION in the air for an Indy, and push that thumb up for Nose, down for Tail, right for Melon or left for Stalefish. Tap ACTION, then hold it for a two-hand Indy. Keep spinning with your left thumb.</p>
${looseTest ? `
      <p><b>Falls</b> steer with your left thumb. Hold ACTION to curl into a snowball and keep rolling, let go to get up. Roll off a jump and you are riding again.</p>` : ''}
      <p><b>Rails</b> land on top to grind. Up/down to press. Flick the stick hard sideways to turn the board a quarter; hold to keep going round for a 180 or 360. Still spinning as you leave the rail? It carries on.</p>
      <p><b>Look around</b> drag on the right side of the screen. The camera swings back behind you when you let go.</p>
      <p><b>Menu</b> the ? button · <b>Restart</b> from the menu</p>`;
  };

  // Exposed for automated checks in the browser console.
  // test.advance(seconds, input) runs the game simulation as fast as possible
  // (no rendering) so a scripted rider can check physics and scoring headlessly.
  const test = {
    paused: false,
    /** Fixed camera for screenshots (position, target), or null. */
    cam: null as { p: THREE.Vector3; t: THREE.Vector3 } | null,
    advance(seconds: number, inp: Partial<RideInput> = {}) {
      const ri: RideInput = { steer: 0, tuck: 0, brake: 0, jump: false, grab: false, ...inp };
      for (let n = Math.round(seconds / FIXED_DT); n > 0; n--) simStep(ri, FIXED_DT, true);
    },
  };
  (window as unknown as { sendIt: unknown }).sendIt = { get lastImpact() { return lastImpact; }, get timeScale() { return Math.min(closeCalls.scale, chase.lip.scale); }, renderer, scene, rider, restart: () => { dropIn(); restart(); }, showMainMenu, input, slope, camera, setFollow, chase, test, scoring, run, hunt };

  // --------------------------------------------------------- post effects
  // Soft bloom so sun-lit snow and glints glow a little, like a camera would see it.
  // The composer renders into a multisampled target so edges stay smooth
  // (a plain render target would throw away the canvas's antialiasing).
  // Touch post effects sample colour only. Keep depth/stencil while drawing
  // (including the trench), but never copy them out of the MSAA target.
  const composerTarget = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4, stencilBuffer: true, resolveStencilBuffer: false, resolveDepthBuffer: !isTouch });
  const composer = new EffectComposer(renderer, composerTarget);
  composer.setPixelRatio(1);
  const renderPass = new RenderPass(scene, camera);
  composer.addPass(renderPass);
  // Ambient occlusion (desktop Ultra only): contact shade where the board meets
  // the snow, under trees, round rails and kicker bases. It renders the scene
  // itself, so it stands in for the plain render pass when it's on.
  const ao = n8ao && new n8ao.N8AOPass(scene, camera, 1, 1);
  if (ao) {
    // Short-range sky visibility. The terrain already contains broad shade.
    ao.configuration.aoRadius = 1.18;
    ao.configuration.distanceFalloff = 1.0;
    ao.configuration.intensity = 1.04;
    ao.configuration.color = new THREE.Color(0.19, 0.19, 0.19);
    ao.configuration.gammaCorrection = false;
    ao.configuration.halfRes = false;
    ao.configuration.stencil = true; // the track cuts its trench with it
    // Transparency-aware AO re-renders the whole scene (and the sun's shadow map)
    // twice more every frame; the only see-through things are snow FX, so skip it.
    ao.autoDetectTransparency = false;
    ao.configuration.transparencyAware = false;
    ao.setQualityMode('Medium');
    ao.enabled = false;
    composer.addPass(ao);
  }
  // Above the diffuse bed. Only the solar disc and tiny specular peaks spill.
  const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.055, 0.25, 3.65);
  composer.addPass(bloom);
  const { output, speedBlur } = ridingOutput();
  composer.addPass(output);
  // AO's own render has no multisampling, so it gets SMAA instead.
  const smaa = new SMAAPass();
  smaa.enabled = false;
  composer.addPass(smaa);

  // -------------------------------------------------------------- resize
  // Post-effect buffers are only (re)allocated when post effects are actually
  // drawn. Phones on Medium/Low never allocate them, and resolution changes
  // don't churn GPU memory (iOS drops the whole WebGL context when it runs out,
  // which shows as a frozen navy screen).
  let postDirty = true;
  function sizePost() {
    postDirty = false;
    const w = canvas.width, h = canvas.height;
    composer.setSize(w, h);
    // EffectComposer sizes every pass, even when disabled. Release the
    // full-resolution AO and edge buffers on the way back from Ultra.
    if (!ao?.enabled) {
      ao?.setSize(2, 2);
      smaa.setSize(2, 2);
    }
    const scale = isTouch ? .32 : .42;
    bloom.setSize(Math.round(w * scale), Math.round(h * scale));
  }
  function resize() {
    if (!canvas.clientWidth || !canvas.clientHeight) return; // not on screen: keep the last size
    // The canvas on the page is the one size everything is drawn for.
    const w = (viewW = canvas.clientWidth), h = (viewH = canvas.clientHeight);
    renderer.setSize(w, h, false);
    postDirty = true;
    camera.aspect = w / h;
    if (csm) {
      (csm.camera as THREE.PerspectiveCamera).aspect = camera.aspect;
      csm.updateFrustums();
    }
    camera.updateProjectionMatrix();
    spray.setScale(h * renderer.getPixelRatio(), camera.fov);
  }
  // iOS reports the old size mid-rotation, so follow the canvas itself. The next
  // frame resizes: doing it here would leave the canvas blank for one frame.
  new ResizeObserver(([{ contentRect: r }]) => { viewStale = r.width > 0 && r.height > 0; }).observe(canvas);
  resize();
  healViewport(() => input.resetTouch());

  // If the GPU drops the WebGL context anyway (memory pressure, app switch),
  // ask for it back instead of leaving a frozen screen; three re-uploads
  // everything when it returns.
  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    console.warn('WebGL context lost; waiting for it to come back');
  });
  canvas.addEventListener('webglcontextrestored', () => {
    resetShadowMaps();
    warmSpray = true;
    postDirty = true;
    resize();
  });

  showMainMenu();

  // ------------------------------------------------------------ settings
  // Quality tiers: 3 = desktop Ultra (manual only), 2 = high, 1 = medium, 0 = low. Auto starts high on
  // computers and medium on phones. If frames drop it first renders a little
  // softer (dynamic resolution, hardly visible on sharp screens), then drops a
  // tier; when there's headroom again it sharpens back up.
  const tierOf = (q: Settings['quality']) => (q === 'auto' ? (isTouch ? 1 : 2) : q === 'ultra' && !isTouch ? 3 : q === 'high' ? 2 : q === 'medium' ? 1 : 0);
  let quality = tierOf(settings.quality);
  const dpr = window.devicePixelRatio;
  let renderScale = 1;
  // Pixels per CSS pixel per tier. Phones have 3x screens and small GPUs: fill
  // rate is their biggest cost (Low at 1x holds 60 on an iPhone where Medium at
  // 1.5x sat at 30), so their tiers step 1.5 / 1.1 / 1.
  const tierRatio = (q: number) => Math.min(dpr, q >= 2 ? (isTouch ? 1.5 : 2) : q === 1 ? (isTouch ? 1.1 : 1.5) : 1);
  // Lowest resolution scale. Auto: never below 1 pixel per CSS pixel while a
  // lower tier is still available (it drops effects instead). A tier you picked
  // yourself keeps its effects and only gets softer, down to 1 pixel per CSS pixel.
  const minScale = (q: number) =>
    q > 0 ? Math.min(1, Math.max(settings.quality === 'auto' ? 0.75 : 0.6, 1 / tierRatio(q))) : Math.max(0.7, 0.75 / tierRatio(q));
  let useComposer = true;
  function applyRatio() {
    renderer.setPixelRatio(tierRatio(quality) * renderScale);
    resize();
  }
  function resetShadowMaps() {
    sun.shadow.map?.dispose();
    sun.shadow.map = null;
    if (csm) for (const light of csm.lights) {
      light.shadow.map?.dispose();
      light.shadow.map = null;
    }
  }
  let warmSpray = true;
  function applyQuality(q: number) {
    if (isTouch && q > 2) q = 2;
    const ultra = q === 3;
    warmSpray = true;
    slope.setTreeDetail(ultra);
    wipeoutSnow.ultra = ultra;
    quality = q;
    renderScale = 1;
    // Low keeps the contact shadow and a single unshadowed key. The other
    // desktop tiers use the cascades as one sun. Touch has one moving map.
    renderer.shadowMap.enabled = q > 0;
    sun.visible = !csm || q === 0;
    sun.castShadow = !csm && q > 0;
    sun.shadow.mapSize.setScalar(q >= 2 ? 1536 : 1024);
    sc.right = sc.top = q === 1 ? 23 : 40;
    sc.left = sc.bottom = -sc.right;
    sc.updateProjectionMatrix();
    resetShadowMaps();
    if (csm) {
      csm.shadowMapSize = ultra ? 2048 : q === 2 ? 1536 : 1024;
      for (const light of csm.lights) {
        light.visible = q > 0;
        light.shadow.mapSize.setScalar(csm.shadowMapSize);
      }
    }
    // Phones: post effects (bloom, speed lens) are High only; Medium draws
    // straight to the screen with the canvas's own (cheap, on-chip) antialiasing.
    const post = isTouch ? q === 2 : q > 0;
    bloom.enabled = post;
    // High uses the multisampled scene directly. Reserve the extra depth,
    // occlusion, colour and SMAA textures for the larger Ultra budget.
    const aoOn = ultra && !!ao;
    if (ao) ao.enabled = aoOn;
    renderPass.enabled = !aoOn;
    smaa.enabled = aoOn;
    // No post effects: draw straight to the screen (the canvas keeps its own
    // antialiasing) and skip the composer's full-screen copies.
    if (!post && useComposer) {
      composer.setSize(2, 2);
      speedBlur.value = 0;
    }
    useComposer = post;
    applyRatio();
  }
  function applyDaylight() {
    const palette = LIGHT[settings.daylight];
    const sky = (skyDome.material as THREE.ShaderMaterial).uniforms;
    sky.top.value.setHex(palette.top);
    sky.twilight.value.setHex(palette.sky);
    sky.horizon.value.setHex(palette.horizon);
    sky.sunHaze.value.setHex(palette.haze);
    sky.sunColor.value.setHex(palette.sun);
    scene.fog!.color.setHex(palette.air);
    hemi.color.setHex(palette.fill);
    hemi.intensity = palette.bounce;
    sun.color.setHex(palette.sun);
    sun.intensity = palette.key;
    if (csm) for (const light of csm.lights) {
      light.color.copy(sun.color);
      light.intensity = palette.key;
    }
  }
  function applySettings() {
    input.sensitivity = settings.stick;
    chase.distanceScale = settings.camera;
    chase.lookSensitivity = settings.lookSens;
    chase.dynamic = settings.camStyle === 'steady' || stillShop.matches ? 0 : 1;
    rider.stance = settings.stance === 'goofy' ? -1 : 1;
    sound.enabled = settings.sound;
    sound.volume = settings.volume;
    rider.skin?.setHeadwear(settings.headwear);
    // Touch and action buttons: size preset and opacity (see #touchButtons in style.css).
    document.documentElement.style.setProperty('--ctl-scale', String(CONTROL_SCALE[settings.controlSize] ?? 1));
    document.documentElement.style.setProperty('--ctl-alpha', String(settings.controlOpacity));
    saveSettings(settings);
  }
  // Prime cold shader variants on the real target before the first jump or
  // crash. Zero-scale stand-ins share the live resources without changing
  // the visibility, pose or simulation of any active effect.
  const warmFx = new THREE.Group();
  // Prime the instanced snow shader before the first impact. The real
  // clumps have a zero draw count until a crash, so use one hidden copy.
  const warmClump = new THREE.InstancedMesh(clumps.mesh.geometry, clumps.mesh.material, 1);
  warmClump.castShadow = warmClump.receiveShadow = true;
  warmFx.scale.setScalar(0);
  warmFx.add(warmClump);
  scene.add(warmFx);
  {
    const stamp = imprints.group.children[0] as THREE.Mesh;
    const breath = new THREE.Sprite(new THREE.SpriteMaterial({ map: shadow.mesh.material.map, depthWrite: false }));
    warmFx.add(new THREE.Mesh(stamp.geometry, stamp.material), new THREE.Mesh(shadow.mesh.geometry, shadow.mesh.material), breath);
    snowball.traverse(part => {
      if (part instanceof THREE.Mesh) warmFx.add(new THREE.Mesh(part.geometry, part.material));
    });
    for (const child of warmFx.children) child.frustumCulled = false;
  }
  applyQuality(quality);
  applyDaylight();
  snow.points.visible = settings.flurries;
  applySettings();
  // Graphics state, for profiling in the console.
  Object.assign((window as unknown as { sendIt: object }).sendIt, {
    gfx: { composer, ao, bloom, sun, get quality() { return quality; }, get renderScale() { return renderScale; }, setQuality: applyQuality },
  });

  const sSound = document.getElementById('setSound') as HTMLInputElement;
  const sStick = document.getElementById('setStick') as HTMLInputElement;
  const sCam = document.getElementById('setCam') as HTMLInputElement;
  const sQual = document.getElementById('setQuality') as HTMLSelectElement;
  sSound.checked = settings.sound;
  sStick.value = String(settings.stick);
  sCam.value = String(settings.camera);
  if (!isTouch) sQual.add(new Option('Ultra', 'ultra'), 1);
  sQual.value = settings.quality;
  const daylight = document.getElementById('setLight') as HTMLSelectElement;
  const flurries = document.getElementById('setFlurries') as HTMLInputElement;
  daylight.value = settings.daylight;
  flurries.checked = settings.flurries;
  daylight.addEventListener('change', () => {
    settings.daylight = daylight.value as Settings['daylight'];
    applyDaylight();
    saveSettings(settings);
  });
  flurries.addEventListener('change', () => {
    settings.flurries = snow.points.visible = flurries.checked;
    saveSettings(settings);
  });
  const sCamStyle = document.getElementById('setCamStyle') as HTMLSelectElement;
  const motionBlur = document.getElementById('setMotionBlur') as HTMLSelectElement;
  motionBlur.value = settings.motionBlur;
  motionBlur.addEventListener('change', () => {
    settings.motionBlur = motionBlur.value as Settings['motionBlur'];
    saveSettings(settings);
  });
  sCamStyle.value = settings.camStyle;
  sCamStyle.addEventListener('change', () => { settings.camStyle = sCamStyle.value as Settings['camStyle']; applySettings(); });
  sSound.addEventListener('change', () => { settings.sound = sSound.checked; applySettings(); });
  sStick.addEventListener('input', () => { settings.stick = Number(sStick.value); applySettings(); });
  sCam.addEventListener('input', () => { settings.camera = Number(sCam.value); applySettings(); });
  sQual.addEventListener('change', () => {
    settings.quality = sQual.value as Settings['quality'];
    upLocked = false;
    sinceUp = 99;
    applySettings();
    applyQuality(tierOf(settings.quality));
    resetPerf();
  });
  const sStance = document.getElementById('setStance') as HTMLSelectElement;
  sStance.value = settings.stance;
  sStance.addEventListener('change', () => { settings.stance = sStance.value as Settings['stance']; applySettings(); });
  const sName = document.getElementById('setName') as HTMLInputElement;
  sName.value = settings.name;
  sName.addEventListener('change', () => { settings.name = cleanName(sName.value); sName.value = settings.name; saveSettings(settings); renderFriends(); });
  // Button size and opacity for the touch buttons. Reset puts both back to Standard, solid.
  const sCtlSize = document.getElementById('setCtlSize') as HTMLSelectElement;
  const sCtlAlpha = document.getElementById('setCtlAlpha') as HTMLInputElement;
  const syncControlInputs = () => { sCtlSize.value = settings.controlSize; sCtlAlpha.value = String(settings.controlOpacity); };
  syncControlInputs();
  sCtlSize.addEventListener('change', () => { settings.controlSize = sCtlSize.value as ControlSize; applySettings(); });
  sCtlAlpha.addEventListener('input', () => { settings.controlOpacity = Number(sCtlAlpha.value); applySettings(); });
  document.getElementById('desktopBindings')!.hidden = isTouch;
  const bindings = ['mouseMode', 'driftKey'] as const;
  for (const name of bindings) {
    const select = document.getElementById(name) as HTMLSelectElement;
    try { select.value = localStorage.getItem('sendit.' + name) || input[name]; } catch { /* session only */ }
    if (!select.value) select.selectedIndex = 0;
    input[name] = select.value;
    select.addEventListener('change', () => {
      input[name] = select.value;
      try { localStorage.setItem('sendit.' + name, select.value); } catch { /* session only */ }
    });
    document.getElementById('setCtlReset')!.addEventListener('click', () => {
      select.selectedIndex = 0;
      select.dispatchEvent(new Event('change'));
    });
  }
  document.getElementById('setCtlReset')?.addEventListener('click', () => { Object.assign(settings, CONTROL_DEFAULTS); syncControlInputs(); applySettings(); hints.reset(); });
  // Friends tab: scores friends sent you (kept on this device), next to your own best.
  const friendsEl = document.getElementById('friendsList')!;
  const renderFriends = () => {
    const row = (cls: string, text: string, right = '') => {
      const li = document.createElement('li');
      if (cls) li.className = cls;
      const a = document.createElement('span');
      a.textContent = text;
      const b = document.createElement('b');
      b.textContent = right;
      li.append(a, b);
      friendsEl.append(li);
    };
    friendsEl.replaceChildren();
    const personalBest = loadBest();
    row('you', `${settings.name} (you)`, personalBest ? fmt(personalBest) : 'No score yet');
    const list = loadFriends();
    if (!list.length) row('empty', 'No friend scores yet. Open a link a friend sends you.');
    const friend = (f: FriendScore) => row('', f.name, `${fmt(f.score)}  ·  ${trailName(f.trail)}`);
    list.forEach(friend);
    // Scores from before the rules changed: kept, each set apart from the rest.
    for (const rules of OLD_RULES) {
      const oldBest = loadBest(rules), oldList = loadFriends(rules);
      if (!oldBest && !oldList.length) continue;
      row('empty', `${ruleName(rules)}: kept, but not compared with new scores`);
      if (oldBest) row('', `${settings.name} (you)`, fmt(oldBest));
      oldList.forEach(friend);
    }
  };
  renderFriends();
  const sLook = document.getElementById('setLook') as HTMLInputElement;
  sLook.value = String(settings.lookSens);
  sLook.addEventListener('input', () => { settings.lookSens = Number(sLook.value); applySettings(); });
  const sVol = document.getElementById('setVolume') as HTMLInputElement;
  sVol.value = String(settings.volume);
  sVol.addEventListener('input', () => { settings.volume = Number(sVol.value); applySettings(); });
  const sHead = document.getElementById('setHead') as HTMLSelectElement;
  sHead.value = settings.headwear;
  sHead.addEventListener('change', () => { settings.headwear = sHead.value as Settings['headwear']; applySettings(); });
  const sFps = document.getElementById('setFps') as HTMLInputElement;
  sFps.checked = settings.showFps;
  sFps.addEventListener('change', () => { settings.showFps = sFps.checked; applySettings(); });
  // Auto quality: watch the frame rate; soften resolution, then drop a tier
  // when it can't keep up, and sharpen back when there's room again.
  let slowWindows = 0, fastWindows = 0, perfTime = 0, perfFrames = 0, perfWarm = 3, upLocked = false, sinceUp = 99;
  let lateFrames = 0;
  function resetPerf() {
    slowWindows = fastWindows = perfTime = perfFrames = lateFrames = 0;
    perfWarm = 2;
  }
  // Switching tabs or apps pauses the loop: don't count that as a slow frame.
  document.addEventListener('visibilitychange', resetPerf);
  function autoQuality(dt: number) {
    perfTime += dt;
    perfFrames++;
    // A 60/30 cadence can average above 50 yet miss a refresh every few
    // frames. React to sustained misses, never to a single long frame.
    const mobileHigh = isTouch && quality === 2;
    if (mobileHigh && dt > 0.022) lateFrames++;
    if (perfTime < (mobileHigh ? 0.75 : 1.5)) return;
    const f = perfFrames / perfTime;
    const uneven = mobileHigh && lateFrames >= 3 && lateFrames * 8 >= perfFrames;
    perfTime = perfFrames = lateFrames = 0;
    if (perfWarm > 0) { perfWarm--; return; } // ignore loading hitches
    sinceUp++;
    if (f < 50 || uneven) {
      fastWindows = 0;
      // Sharpening back up made it slow again: stay put from now on.
      if (sinceUp <= (mobileHigh ? 4 : 2)) upLocked = true;
      if (++slowWindows < 2) return;
      slowWindows = 0;
      perfWarm = 1;
      if (renderScale > minScale(quality) + 0.01) {
        renderScale = Math.max(minScale(quality), renderScale - 0.125);
        applyRatio();
      } else if (quality > 0 && settings.quality === 'auto') applyQuality(quality - 1);
    } else {
      slowWindows = 0;
      if (f <= 57) fastWindows = 0;
      const restoreTier = settings.quality === 'auto' && quality < tierOf('auto');
      if (f > 57 && !upLocked && (renderScale < 1 || restoreTier) && ++fastWindows >= (mobileHigh ? 12 : 6)) {
        fastWindows = 0;
        sinceUp = 0;
        if (renderScale < 1) {
          renderScale = Math.min(1, renderScale + 0.125);
          applyRatio();
        } else {
          applyQuality(quality + 1);
          perfWarm = 1;
        }
      }
    }
  }

  // ---------------------------------------------------------------- loop
  const timer = new THREE.Timer();
  timer.connect(document);
  let acc = 0;
  let fpsTime = 0, fpsFrames = 0, fps = 0;
  let topSpeed = 0;

  // Main menu shot: a slow, low orbit round the rider waiting at the top,
  // framed off to the right so the menu sits on the left.
  let orbit = 0.9;
  const menuAim = new THREE.Vector3();
  function menuCamera(dt: number) {
    orbit += dt * 0.12;
    const r = rider.renderPosition;
    const a = 0.9 + Math.sin(orbit) * 0.55;
    const dist = 4.2 + Math.sin(orbit * 0.7) * 0.4;
    camera.position.set(r.x + Math.sin(a) * dist, r.y + 0.35 + Math.sin(orbit * 0.5) * 0.15, r.z + Math.cos(a) * dist);
    const right = new THREE.Vector3().subVectors(r, camera.position).setY(0).normalize();
    right.set(-right.z, 0, right.x);
    menuAim.copy(r).add(new THREE.Vector3(0, 0.1, 0)).addScaledVector(right, -1.1);
    camera.lookAt(menuAim);
    if (camera.fov !== 50) { camera.fov = 50; camera.updateProjectionMatrix(); }
  }

  let wakeParticles = 0;
  const edgeLine = new THREE.Vector3(), edgeAt = new THREE.Vector3();
  const sprayUp = new THREE.Vector3(0, 1, 0);
  // What is ploughing through the loose snow (looks only). The rider and their colliders never read it.
  const press: Press = { travel: new THREE.Vector3(0, 0, 1), long: 0, wide: 0, wave: 0, round: false }, bedAt = new THREE.Vector3();
  const foot = new THREE.Vector3(), stand = new THREE.Vector3();
  let standing = false;
  /** A board (or a body) lying along `yaw`, `half` its length and `thin` its width, moving over the snow. */
  function pressAlong(half: number, thin: number, wave: number, board = false) {
    const n = rider.groundNormal, t = press.travel, v = rider.velocity;
    edgeLine.set(Math.sin(rider.yaw), 0, Math.cos(rider.yaw)).addScaledVector(n, -(Math.sin(rider.yaw) * n.x + Math.cos(rider.yaw) * n.z)).normalize();
    if (rider.speed > 0.8) {
      const back = rider.speed < 3 && t.dot(v) < 0 ? -1 : 1; // rocking back in the same hole is not a new direction
      t.copy(v).addScaledVector(n, -v.dot(n)).multiplyScalar(back).normalize();
    }
    else if (rider.speed < 0.1 || t.dot(n) > 0.3) t.copy(edgeLine);
    const along = Math.min(1, Math.abs(edgeLine.dot(t))), turned = Math.sqrt(1 - along * along);
    press.long = half * along + thin * turned;
    press.wide = half * turned + thin * along;
    press.round = false;
    press.board = board;
    press.wave = wave * Math.min(1, rider.speed / 12);
    return press;
  }
  function updateSnow(simDt: number) {
    trail.update(simDt);
    if (rider.carried) {
      // In the giant snowball: only the ball marks the snow.
      hunt!.groove(trail);
      snowball.visible = false;
      clumps.update(simDt);
      spray.update(simDt);
      return;
    }
    const dive = rider.wipeoutTime;
    const rolling = rider.snowballActive;
    snowball.update(rolling ? dive : 0, rider.snowballAngle, rider.wipeoutContact, rider.groundNormal, rider.across, rider.velocity, rider.snowContact, rider.spillSoftness, rider.ballSize);
    trail.under.value.set(rider.wipeoutContact.x, rider.wipeoutContact.y, rider.wipeoutContact.z, rolling && rider.snowContact ? snowball.width : 0);
    // Board track and snow spray.
    // Tracks and spray need snow under the board: a box top or a rock gets neither.
    // How deep the loose snow is here. In it, the track is a trench and stays open around a rider who stops.
    // The ground's facets swing the contact point from side to side: steady it, then set it back on the snow.
    // For one frame after touchdown it is still where the rider took off, so it has to be near them too.
    stand.subVectors(rolling ? rider.wipeoutContact : rider.contact, rider.position);
    const onSnow = rider.snowContact && rider.state !== 'pipe' && stand.lengthSq() < 4;
    foot.lerp(stand, standing ? 1 - Math.exp(-simDt * 12) : 1);
    standing = onSnow;
    slope.powder.sample(stand.addVectors(rider.position, foot), 0.6);
    const bed = onSnow ? slope.powder.depth : 0, deep = bed > 0.03;
    // Even less than 3 cm can cover the 13 mm deck. Keep the body and ball thresholds.
    const cutBoard = rider.state === 'ride' && bed > 0;
    if (deep || cutBoard) stand.addScaledVector(slope.powder.up, slope.powder.rise);
    if (rider.active && (rider.state === 'pipe' ? rider.grounded : rider.state === 'ride' && rider.snowContact) && (cutBoard || rider.speed > 1)) {
      const skid = Math.min(1, rider.slip / 4 + (input.brake > 0.1 ? input.brake : 0));
      const smear = THREE.MathUtils.smoothstep(skid, .12, .86);
      const width = boardTrackWidth(rider.edge, smear);
      // Pushed-up snow goes to the outside of the turn, and there is more of it the harder the edge is loaded.
      const load = Math.max(Math.abs(rider.edge), skid);
      trail.add(cutBoard ? stand : rider.contact, rider.across, rider.groundNormal, width, load, .005 + load * (.013 + .037 * Math.max(smear, THREE.MathUtils.smoothstep(bed, .08, .21))), rider.edge, cutBoard ? pressAlong(0.8, 0.17, Math.min(0.17, bed * (0.5 + load * 0.4)), true) : undefined);
      if (rider.speed > 1) tailSpray(rider, spray, simDt);
      // The nose shoulders loose snow off to both sides.
      const plough = Math.min(1, bed / 0.24) * THREE.MathUtils.smoothstep(rider.speed, 3, 14) * (0.55 + load * 0.45);
      if (bed > 0.09) wipeoutSnow.bow(plough, simDt, bedAt.copy(rider.contact).addScaledVector(rider.groundNormal, bed), rider.groundNormal, press.travel, press.long, press.wide, rider.edge, rider.velocity);
      // Spray comes off the edge: on hard carves at speed and when skidding to a stop.
      const carve = Math.abs(rider.edge) * Math.min(1, rider.speed / 15);
      // Braking: the board is thrown across the slope (as drawn, `skid`) and heaves up powder. A hill bomb holds the stick down but doesn't brake.
      const braking = rider['bombing'] ? 0 : rider['skid'], across = rider.yaw + braking * 1.1;
      edgeLine.set(Math.sin(across), 0, Math.cos(across));
      edgeLine.addScaledVector(rider.groundNormal, -edgeLine.dot(rider.groundNormal)).normalize().multiplyScalar(0.72);
      const cloud = wipeoutSnow.brake(braking, Math.min(1, rider.slip / 4), bed, simDt, Math.min(2, quality), rider.contact, rider.groundNormal, edgeLine, rider.velocity);
      // The cloud holds most of the snow now, so the plain spray gives up its share of the pool.
      const amount = (carve > 0.45 ? (carve - 0.45) * 2 : 0) + skid * Math.min(1, rider.speed / 6) * (1 - 0.75 * cloud);
      if (amount > 0.05 && rider.speed > 1) {
        // Carving throws a sheet of snow off the edge, out of the turn and back;
        // a skid sprays forward along the slide with more powder in it.
        const out = sprayOut.copy(rider.across).multiplyScalar(rider.edge >= 0 ? 1 : -1);
        if (skid > carve) out.add(sprayVelocity.copy(rider.velocity).normalize()).normalize();
        else out.addScaledVector(sprayVelocity.copy(rider.velocity).normalize(), -0.35).normalize();
        // It leaves from the edge that is in the snow, along the part of the board that is loaded.
        const board = edgeLine.set(Math.sin(rider.yaw), 0, Math.cos(rider.yaw));
        board.addScaledVector(rider.groundNormal, -board.dot(rider.groundNormal)).normalize().multiplyScalar(0.55);
        const from = edgeAt.copy(rider.contact).addScaledVector(rider.across, 0.12 * Math.sign(rider.edge || 1) * (1 - skid)).addScaledVector(rider.groundNormal, bed * 0.7);
        wipeoutSnow.edge(amount, 0.35 + 0.36 * Math.max(skid, carve), simDt, from, out, board, rider.speed, rider.velocity, bed);
      }
    } else if ((!dive || rider.slideBody > 0.5) && rider.state === 'bail' && !rider.splatting && rider.snowContact && rider.speed > 0.6) {
      // Snow shoved aside as the body slides.
      const load = Math.min(1, 0.36 + 0.38 * rider.model.spill.compression + 0.35 * rider.model.spill.shock + rider.speed / 70);
      trail.add(deep ? stand : rider.contact, rider.across, rider.groundNormal, 0.56 * load, 0.6, 0.09 * load, 0, deep ? pressAlong(0.95, 0.36 * load, bed * 0.5 * load) : undefined);
      if (rider.contact.distanceToSquared(lastBank) > 0.35 * 0.35) {
        clumps.bank(bedAt.copy(rider.contact).addScaledVector(slope.powder.up, bed), rider.across, deep ? press.wide + 0.1 : 0.4);
        lastBank.copy(rider.contact);
      }
    } else if (rider.snowContact && rolling && snowball.visible) {
      // The ball presses a furrow and shoulders the snow up on both sides, more as it grows.
      const grown = Math.min(1, snowball.width / WIPEOUT.radius);
      if (deep) {
        // As wide as the ball is where the loose snow reaches up it.
        pressAlong(0, 0, bed * 0.6);
        press.round = true;
        press.long = press.wide = Math.max(0.34 * grown, Math.sqrt(Math.max(0, bed * (2 * snowball.width - bed))));
      }
      trail.add(deep ? stand : rider.wipeoutContact, rider.across, rider.groundNormal, 0.78 * grown, 0.9, 0.17 * grown, 0, deep ? press : undefined);
      if (grown > 0.6 && rider.wipeoutContact.distanceToSquared(lastBank) > (isTouch ? 0.36 : 0.12)) {
        clumps.bank(bedAt.copy(rider.wipeoutContact).addScaledVector(slope.powder.up, bed), rider.across, deep ? press.wide + 0.12 : 0.72 * grown);
        lastBank.copy(rider.wipeoutContact);
      }
    } else if (deep && rider.state === 'bail' && rider.snowContact && rider.model.spill.skip < 0.045) {
      // Lying or getting up: the hollow stays open around the body.
      trail.add(stand, rider.across, rider.groundNormal, 0.56, 0.3, 0.05, 0, pressAlong(1, 0.5, 0));
    } else trail.break();
    if (!dive) wakeParticles = 0;
    if (rider.slideBody > 0 || rider.slideHands) {
      // Snow peels off both sides of the body, then only from under the hands. None once the hands leave.
      const cutting = Math.min(1, rider.speed / 13) * (0.52 + 0.48 * Math.min(1, bed / 0.18));
      wakeParticles += simDt * cutting * (rider.slideHands ? 0.5 * rider.palmPressure : rider.slideBody) * SLIDE.powder[isTouch ? 1 : 0];
      const count = Math.floor(wakeParticles);
      wakeParticles -= count;
      if (count) wipeoutSnow.wake(count, rider.wipeoutContact, rider.groundNormal, rider.across, rider.velocity, rider.slideHands ? rider.palms : undefined, rider.handLoads);
    }
    if (dive && snowball.visible && rider.snowContact && rider.speed > 1.5) {
      // During the first cartwheel spend the body wake budget around
      // the rolling contact. Once buried, only the shell cuts the trench.
      const wheel = rider.model.spill.touching ? 1 - THREE.MathUtils.smoothstep(dive, 0.43, WIPEOUT.full) : 0;
      wakeParticles += simDt * (WIPEOUT.trailRate * (isTouch ? 1 : 2.5) + wheel * SLIDE.powder[isTouch ? 1 : 0] * 0.65);
      const count = Math.floor(wakeParticles);
      wakeParticles -= count;
      if (count) wipeoutSnow.roll(count, rider.wipeoutContact, rider.groundNormal, rider.across, rider.velocity,
        Math.max(0.44 * wheel, snowball.width));
    } else if (!dive && rider.state === 'bail' && !rider.splatting && rider.snowContact && rider.speed > 1.5) {
      // Snow piles up and sprays off the front of you as you plough.
      const fwd = sprayVelocity.copy(rider.velocity).normalize();
      fwd.y += 0.6;
      spray.emit(Math.ceil(rider.speed * simDt * 22), rider.contact, fwd, 1 + rider.speed * 0.25);
    }
    if (!dive && rider.state === 'bail' && !bailRested && rider.speed < 1.2 && rider.snowContact) {
      // Stopped: you're sitting in a heap of the snow you pushed.
      bailRested = true;
      const dir = rider.velocity.lengthSq() > 0.01 ? rider.velocity.clone().setY(0).normalize() : new THREE.Vector3(0, 0, 1);
      clumps.pile(bedAt.copy(rider.contact).addScaledVector(slope.powder.up, bed), dir, 12);
      if (bed < 0.08) imprints.stamp(rider.contact, dir, rider.groundNormal, 1.05, 0);
    }
    // Knuckle landing: the dragging hand kicks up a little snow.
    if (rider.speed > 2 && rider.snowContact && rider.state === 'ride'
        && rider.dragSnow(handP)) {
      spray.emit(Math.ceil(simDt * 90), handP, sprayVelocity.copy(rider.velocity).normalize().negate().addScaledVector(sprayUp, 0.6), 1.2 + rider.speed * 0.1);
    }
    clumps.update(simDt);
    splatMark.update(simDt);
    smallTrees?.update(simDt);
    chips.update(simDt);
    rider.skin?.setDust(rider.snowDust, rider.dustSide);
    spray.update(simDt);
  }

  let shownScore = -1, shownTime = -1, shownProgress = -1;
  renderer.setAnimationLoop((now) => {
    if (viewStale) {
      viewStale = false;
      if (canvas.clientWidth !== viewW || canvas.clientHeight !== viewH) {
        resize();
        input.resetTouch(); // the controls moved: let go
      }
    }
    timer.update(now);
    // Never negative: the first frame's timestamp can be older than the timer, and stepping
    // the pose easing backwards throws the rider's body far away.
    const dt = THREE.MathUtils.clamp(timer.getDelta(), 0, 0.1);

    input.where = rider.state === 'air' ? 'air' : rider.state === 'grind' ? 'metal' : rider.state === 'bail' ? 'off' : 'snow';
    input.mouseEnabled = !atMenu && !menuOpen && follow && !shop.isOpen && run.phase !== 'finished';
    input.update(dt);
    if (input.consume('menu') && !shop.isOpen) setMenu(!menuOpen, 'howto');
    if (atMenu) {
      // Main menu: jump (Space / A / the JUMP button) drops you in.
      if (!input.jump) jumpHeld = false;
      if (input.jump && !menuOpen && !shop.isOpen && !jumpHeld) ride();
      input.consume('restart');
      input.consume('camera');
      // Warm the scene once, then only poll for input under the opaque print.
      // The shop shows the scene, so it keeps drawing while it is open.
      if (atMenu && menuFrameReady && !test.cam && !shop.isOpen) {
        input.jumpBuffer.clear();
        return;
      }
      menuFrameReady = rider.grounded;
    } else {
      if (input.consume('restart') && !menuOpen) restart();
      if (input.consume('camera') && !menuOpen) setFollow(!follow);
      if (hunt) {
        const any = input.consume('power'), onSnow = input.consume('powerOnSnow');
        if ((any || (onSnow && (rider.grounded || rider.carried))) && !menuOpen) {
          if (run.phase === 'finished') huntHud!.next();
          else hunt.use();
        }
        // A controller rides again with the button that jumps.
        if (resultsTimer !== 0) againHeld = true;
        else if (!input.jump) againHeld = false;
        else if (!againHeld && input.lastDevice === 'gamepad' && !menuOpen) {
          restart();
          dropLatch = true;
        }
      }
    }
    // The key or button that dropped you in doesn't count as an ollie until it's let go.
    if (dropLatch && !input.jump) dropLatch = false;
    let rideIn: RideInput = input;
    if (dropLatch) {
      latchIn.steer = input.steer; latchIn.tuck = input.tuck; latchIn.brake = input.brake; latchIn.grab = input.grab; latchIn.drift = input.drift; latchIn.butter = input.butter; latchIn.pick = input.pick;
      rideIn = latchIn;
    }

    // The menu pauses the ride (the main menu doesn't: the rider idles there).
    // In the shop only Hunter's idle pose moves: no physics, no snow, so the ride starts as if it was never open.
    const halted = resultsTimer === 0 || test.paused || (menuOpen && !atMenu) || (shop.isOpen && menuFrameReady);
    if (halted || atMenu || rider.state === 'bail' || run.phase === 'finished') {
      if (closeCalls.scale !== 1 || closeCalls.focus || markerT > 0) cancelCloseCall();
    } else {
      closeCalls.update(dt);
      markerT = Math.max(0, markerT - dt);
    }
    if (follow && !test.cam && !shop.isOpen && !atMenu) {
      const [ly, lp] = input.takeLook();
      if (ly || lp) chase.look(ly, lp);
    }
    // Marker and lip shots never stack. A verified lip approach can continue
    // into the first part of a snow bail, independently of the marker cooldown.
    if (halted || atMenu || run.phase === 'finished' || !follow || test.cam ||
        !chase.dynamic || !chase.filming || closeCalls.focus) chase.lip.reset();
    else chase.lip.update(dt);
    const simScale = Math.min(closeCalls.scale, chase.lip.scale);
    vignette.classList.toggle('on', closeCalls.weight > 0.12);
    const simDt = halted ? 0 : dt * simScale;
    // Paused: hold the clock still, so the rider isn't re-interpolated between
    // two physics states every frame (that read as flicker in the pause menu).
    if (!halted) acc += simDt;
    hints.update(simDt, input, !halted && !atMenu && run.phase !== 'finished' && input.lastDevice === 'touch', rider.speed > 2);
    // A buffered jump tap is only for riding: not paused, not the press that dropped you in.
    if (halted || dropLatch || atMenu) input.jumpBuffer.clear();
    while (acc >= FIXED_DT) {
      if (!halted) {
        // One reused input object per step (no garbage in the frame loop).
        stepIn.steer = rideIn.steer;
        stepIn.tuck = rideIn.tuck;
        stepIn.brake = rideIn.brake;
        stepIn.grab = rideIn.grab;
        stepIn.drift = rideIn.drift;
        stepIn.jump = input.jumpBuffer.step(rideIn.jump);
        stepIn.down = input.down;
        stepIn.airX = input.airX;
        stepIn.airY = input.airY;
        stepIn.butter = input.butter;
        stepIn.pick = input.pick;
        stepIn.curl = input.action.held || input.drift || input.grab;
        simStep(stepIn, FIXED_DT, false);
      }
      acc -= FIXED_DT;
    }
    rider.preRun = run.phase === 'ready' && !atMenu;
    rider.update(shop.isOpen && !stillShop.matches ? dt : halted ? 0 : simDt, acc / FIXED_DT);
    hunt?.draw(halted ? 0 : simDt, acc / FIXED_DT, camera.position, canvas.height * 0.6);

    shadow.update(rider.renderPosition, rider.active && rider.state === 'air');
    // Rider.update resets the visual parent every frame. Leave camera and body alone.
    if (rider.grounded && rider.state === 'ride' && !rider.carried) {
      const visual = rider.model.root.parent!.position;
      visual.addScaledVector(rider.groundNormal, -0.045 * rider.compress);
      // Landing compression and eased tilt can put the deck below its own track.
      // Measure the rendered base after both, keeping the boots and board together.
      if (rider.snowContact) {
        const rise = slope.powder.boardRise(rider.model.board.getWorldPosition(bedAt));
        visual.addScaledVector(slope.powder.up, rise);
      }
    }

    // Read the animated board after pose and compression. The contact term
    // falls away by itself as the board separates from the rendered snow.
    const deck = rider.model.board;
    deck.updateWorldMatrix(true, false);
    deckCentre.value.setFromMatrixPosition(deck.matrixWorld);
    deckAxis.value.setFromMatrixColumn(deck.matrixWorld, 2).normalize();
    if (!halted) updateSnow(simDt);


    // Fell off the world: put them back at the top.
    if (rider.active && rider.position.y < slope.bottomY - 40) restart();

    const shot = test.cam ?? hunt?.film;
    if (shot) {
      camera.position.copy(shot.p);
      camera.lookAt(shot.t);
    } else if (shop.isOpen) shopView.update(dt, rider.renderPosition, rider.groundNormal);
    else if (atMenu) menuCamera(dt);
    else if (follow) {
      chase.setCloseCall(closeCalls.focus, closeCalls.weight);
      chase.update(dt, rider, simScale);
    }
    else {
      controls.target.lerp(rider.position, 1 - Math.exp(-dt * 4));
      controls.update();
    }
    const focus = follow ? rider.position : controls.target;

    // Never smear a pause, orbit, close call, steady shot or recovery.
    const shutter = quality >= 2 && follow && !atMenu && !halted && !test.cam && !shop.isOpen
      && run.phase !== 'finished' && settings.motionBlur !== 'off' ? chase.lensFx : 0;
    const targetBlur = shutter * (settings.motionBlur === 'sport' ? 1.65 : 1);
    speedBlur.value = targetBlur > 0 ? THREE.MathUtils.damp(speedBlur.value, targetBlur, 10, dt) : 0;
    // Keep the shadow box centred on the action.
    if (gladeFocus) {
      const p = rider.renderPosition;
      // Positive selects sample coverage, negative selects the single-sample fade.
      const coverage = useComposer ? !ao?.enabled : canvasMSAA;
      const active = follow && !atMenu && !test.cam && !shop.isOpen;
      gladeFocus.set(p.x, p.y, p.z, active ? (coverage ? 1 : -1) : 0);
    }
    if (csm && quality > 0) {
      camera.updateMatrixWorld();
      csm.camera.matrixWorld.copy(camera.matrixWorld);
      csm.update();
    } else {
      const texel = (sc.right - sc.left) / sun.shadow.mapSize.x;
      const fx = focus.dot(sunX), fy = focus.dot(sunY);
      shadowFocus.copy(focus)
        .addScaledVector(sunX, Math.round(fx / texel) * texel - fx)
        .addScaledVector(sunY, Math.round(fy / texel) * texel - fy);
      sun.target.position.copy(shadowFocus);
      sun.position.copy(shadowFocus).add(sunOffset);
    }
    if (treeView) {
      camera.updateMatrixWorld();
      treeView.setFromProjectionMatrix(viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    }
    slope.update(dt, camera.position, rider.position, treeView);
    // The sky is infinitely far away: it travels with the camera; clouds drift.
    skyDome.position.copy(camera.position);
    (skyDome.material as THREE.ShaderMaterial).uniforms.time.value += dt;
    if (snow.points.visible) snow.update(dt, rider.speed, canvas.height);
    // Exercise both shader stages on the real target before the first carve.
    if (warmSpray) warmFx.visible = true;
    if (warmSpray && !spray.alive) {
      spray.points.visible = true;
      spray.priming.value = true;
    }
    if (useComposer) {
      if (postDirty) sizePost();
      composer.render(dt);
    }
    else renderer.render(scene, camera);
    huntMirror?.render(renderer, scene, hunt!.role === 'rider' && hunt!.playing && !hunt!.me.stuck && !hunt!.film && !atMenu && follow, rider.renderPosition, (slope as TestSlope).downhill);
    if (warmSpray) {
      warmFx.visible = false;
      spray.priming.value = false;
      spray.points.visible = spray.alive > 0;
      warmSpray = false;
    }

    // HUD
    fpsFrames++;
    fpsTime += dt;
    if (fpsTime > 0.5) {
      fps = Math.round(fpsFrames / fpsTime);
      fpsFrames = 0;
      fpsTime = 0;
    }
    if (hunt) huntHud!.update(dt, hunt, !atMenu && !menuOpen && run.phase !== 'finished', input.lastDevice);
    const speedKmh = Math.round(rider.speed * 3.6);
    topSpeed = Math.max(topSpeed, speedKmh);
    // HUD text only changes when its value does (each write costs a layout on phones).
    const kmhTxt = String(speedKmh);
    if (kmh.textContent !== kmhTxt) kmh.textContent = kmhTxt;
    if (atMenu || menuOpen || run.phase !== 'running') {
      skillClock.hide();
    } else skillClock.update(dt, closeTrick.clock, scoring);
    // Score, run clock, course progress, combo.
    const scoreChanged = scoring.total !== shownScore;
    if (scoreChanged) shownScore = scoring.total;
    if (countLeft > 0) {
      countLeft = Math.max(0, countLeft - dt);
      scoreEl.textContent = countSteps[14 - Math.round(countLeft / 0.03)];
    } else if (scoreChanged) scoreEl.textContent = fmt(shownScore);
    if (challenge?.rules === RULES && scoreChanged) {
      const togo = pointsToGo(challenge, scoring.total);
      const chTxt = `Beat ${challenge.from} ${fmt(challenge.score)} · ${togo > 0 ? `${fmt(togo)} to go` : 'beaten!'}`;
      if (chTxt !== challengeTxt) {
        challengeTxt = chTxt;
        challengeEl.textContent = chTxt;
        challengeEl.classList.toggle('done', togo === 0);
      }
    }
    const tenth = run.phase === 'ready' ? -1 : Math.round(run.time * 10);
    if (tenth !== shownTime) {
      shownTime = tenth;
      timeEl.textContent = tenth < 0 ? 'Drop in!' : formatTime(run.time);
    }
    const progress = Math.round(RunTimer.progress(distanceDown(rider.position), slope.finishZ) * 1000);
    if (progress !== shownProgress) {
      shownProgress = progress;
      progEl.style.width = (progress / 10) + '%';
    }
    const combo = scoring.readCombo(hudCombo);
    if (combo) {
      comboFlash = 0;
      const value = Math.round(combo.points * combo.multiplier);
      if (pending !== value || pendingMult !== combo.multiplier) {
        pendingMult = combo.multiplier;
        pending = value;
        comboTxt.textContent = 'Pending ' + fmt(value) + ' · ×' + combo.multiplier.toFixed(1);
      }
      flowBar.style.width = `${(combo.timeLeft * 100).toFixed(0)}%`;
    } else {
      pending = -1;
      flowBar.style.width = '0%';
      if (comboFlash > 0) {
        comboFlash -= dt;
        if (comboFlash <= 0) comboTxt.textContent = '';
      }
    }
    const st = settings.showFps ? `${fps} fps` : '';
    if (stats.textContent !== st) stats.textContent = st;
    if (!halted && !atMenu) autoQuality(dt);

    // Sound follows the ride.
    const riding = rider.grounded && (rider.state === 'ride' || rider.state === 'pipe');
    heard.paused = halted || atMenu;
    heard.speed = rider.speed;
    heard.edge = rider.edge;
    heard.slip = rider.slip;
    heard.braking = rider.state === 'ride' && !rider['bombing'] ? input.brake : 0;
    heard.onSnow = riding && (rider.state === 'pipe' || rider.snowContact);
    heard.loose = heard.onSnow && rider.state === 'ride' ? looseSnow() : 0;
    // The steep, hard-packed pipe walls are the icy surface. No extra raycast.
    heard.ice = heard.onSnow && rider.state === 'pipe' ? THREE.MathUtils.smoothstep(1 - rider.groundNormal.y, 0.05, 0.55) : 0;
    heard.charge = rider.charge;
    heard.slide = rider.state === 'bail' && rider.snowContact && !rider.splatting ? (rider.snowballActive ? 1 : rider.slideBody) : 0;
    heard.grabbing = rider.state === 'air' && !!rider.grabName;
    heard.rolling = rider.snowballActive && rider.snowContact;
    heard.down = rider.state === 'bail';
    heard.inAir = rider.state === 'air';
    const yawStep = rider.yaw - previousYaw;
    const spin = heard.inAir && simDt > 0 ? Math.abs(Math.atan2(Math.sin(yawStep), Math.cos(yawStep))) / simDt : 0;
    heard.rotation = heard.inAir ? Math.min(1, Math.max(spin, rider.flipRate) / 9) : 0;
    previousYaw = rider.yaw;
    // A box top ridden without a grind, or a bare rock, scrapes like the box.
    heard.metal = rider.state === 'grind' ? rider.grindRail?.kind ?? 'rail' : riding && !heard.onSnow ? 'box' : null;
    sound.update(heard);

    if (trickTimer > 0) {
      trickTimer -= dt;
      if (trickTimer <= 0) trickEl.classList.add('out');
    }
    if (!warmingTag && !atMenu) trackAir();
  });

  // Keep the loading screen up until the realistic rider is in, or 8 s pass (a slow or failed download must not block play).
  const everyone = hunt ? riderReady.then(() => hunt.dress(renderer)).catch((e) => console.warn('Computer riders keep the stand-in', e)) : riderReady;
  await Promise.race([everyone.catch(() => undefined), new Promise((resolve) => setTimeout(resolve, hunt ? 14000 : 8000))]);
  document.getElementById('loading')!.classList.add('hidden');

  // The first raster of the rotated mask and outlined landing text can
  // stall touch browsers even after every WebGL program has linked.
  // Prime its compositor layer at near-zero alpha as the menu appears.
  // Dropping in immediately ends the warmup before any riding HUD draws.
  if (isTouch && atMenu) {
    warmingTag = true;
    skillClock.prime(true);
    trickClose.textContent = 'Tight';
    trickHype.textContent = 'Clean';
    trickEl.setAttribute('aria-hidden', 'true');
    // Browser occlusion culls layers underneath the menu artwork.
    trickEl.style.zIndex = '31';
    trickEl.style.opacity = '0.008';
    trickEl.style.transform = 'translate(30vw,30vh)';
    trickName.textContent = 'SEND IT';
    trickLanding.textContent = 'Loading';
    trickPts.textContent = '+0';
    trickEl.classList.add('show');
    setTimeout(finishTagWarmup, 500);
  }
}

start().catch((err) => {
  console.error(err);
  const el = document.getElementById('loading')!;
  el.textContent = 'Could not start SEND IT: ' + (err?.message ?? err);
});
