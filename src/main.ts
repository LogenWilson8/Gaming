import * as THREE from 'three';
import '@fontsource/barlow-condensed/600.css';
import '@fontsource/barlow-condensed/700.css';
import '@fontsource/barlow-condensed/700-italic.css';
import '@fontsource/barlow-condensed/800-italic.css';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { SMAAPass } from 'three/examples/jsm/postprocessing/SMAAPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { SpeedWarpShader } from './fx/speedWarp';
import { CAMERA } from './config/tuning';
import { SHADOW_LAYER } from './world/trees';
import RAPIER from '@dimforge/rapier3d-compat';
import { TestSlope } from './world/testSlope';
import { AlpinePark, stepTrailPhysics } from './world/alpinePark';
import { createSky, SKY } from './world/sky';
import { installAtmosphere, ATMO } from './world/atmosphere';
import { Rider } from './rider/rider';
import { ChaseCamera } from './camera/chaseCamera';
import { Input, type RideInput } from './input/input';
import { HANDSPRING } from './rider/handspring';
import { SPLAT } from './rider/splat';
import { WIPEOUT } from './rider/wipeout';
import { Snowball } from './fx/snowball';
import { SplatMark } from './fx/splatMark';
import { WoodChips } from './fx/woodChips';
import { WipeoutSnow } from './fx/wipeoutSnow';
import { contactShadow } from './fx/contactShadow';
import { SnowTrail, SnowSpray, SnowClumps, BodyImprints, type Press } from './fx/snowTrail';
import { landingSnow, tailSpray } from './fx/landingSnow';
import { loadPhotoAssets } from './world/photoAssets';
import { POWDER } from './world/powder';
import { setupSoundtrack } from './audio/soundtrack';
import { Sound, type RideSound } from './audio/sound';
import { loadRiderSkin } from './rider/riderSkin';
import { loadSettings, saveSettings, CONTROL_DEFAULTS, CONTROL_SCALE, type ControlSize, type Settings } from './ui/settings';
import { readIncomingChallenge, buildShareUrl, shareScore, beatLine, oldLine, pointsToGo, cleanName, rememberFriend, loadFriends, RULES, OLD_RULES, ruleName, type Challenge, type FriendScore } from './game/challenge';
import { Scoring } from './game/scoring';
import { CloseCalls } from './game/closeCall';
import { CloseTrick } from './game/closeTrick';
import { RunTimer, formatTime, loadBest, saveBest } from './game/run';
import { ActiveRide, coinsFor, coinsText, newRunId, payRun } from './game/coins';
import { RideTime, RunTricks, xpFor } from './game/xp';
import { RUN } from './config/tuning';
import { Shop } from './ui/shop';
import { ShopView } from './ui/shopView';
import { RiderLevel } from './ui/level';
import { build, renderUpdates } from './ui/updates';
import { ControlHints } from './ui/controlHints';
import { holdSideways, turnFreely } from './ui/sideways';
import { healViewport } from './ui/viewport';

const FIXED_DT = 1 / 60;
const isTouch = matchMedia('(pointer: coarse)').matches;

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
  const skyDome = createSky(isTouch ? 4 : 5);
  scene.add(skyDome);
  scene.fog = new THREE.FogExp2(SKY.air.clone(), ATMO.density);

  // Far plane reaches the distant ranges (~12 km).
  const camera = new THREE.PerspectiveCamera(60, 1, 0.15, 22000);

  // ------------------------------------------------------------- lights
  // Lighting model: a warm low sun does the key light; the blue sky fills the
  // shadows (so shade on snow reads blue, not grey) and the snow bounces a
  // little warm light back up under the rider and the trees.
  const hemi = new THREE.HemisphereLight(0x84c2ff, 0xbcd8f0, 0.92);
  scene.add(hemi);
  // Image-based lighting from the same sky the player sees, over a sunlit snowfield.
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  envScene.add(createSky(3));
  const envGround = new THREE.Mesh(new THREE.CircleGeometry(3000, 32).rotateX(-Math.PI / 2).translate(0, -40, 0), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.78, 0.83, 0.92) }));
  envScene.add(envGround);
  scene.environment = pmrem.fromScene(envScene, 0.03).texture;
  scene.environmentIntensity = 0.32;
  const sun = new THREE.DirectionalLight(SKY.sunColor.getHex(), 4.3);
  sun.castShadow = true;
  sun.shadow.mapSize.setScalar(isTouch ? 1024 : 2048);
  const sc = sun.shadow.camera;
  sc.left = sc.bottom = -40;
  sc.right = sc.top = 40;
  sc.near = 1;
  sc.far = 300;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.03;
  // Light-weight shadow stand-ins (trees) live on their own layer that only the sun sees.
  sc.layers.enable(SHADOW_LAYER);
  scene.add(sun, sun.target);
  const sunOffset = SKY.sunDir.clone().multiplyScalar(140);
  // The shadow box follows the rider in whole shadow-map texels, so shadow
  // edges stay put on the snow instead of crawling and shimmering as you move.
  const sunZ = sunOffset.clone().normalize();
  const sunX = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), sunZ).normalize();
  const sunY = new THREE.Vector3().crossVectors(sunZ, sunX);
  const shadowFocus = new THREE.Vector3();

  // ------------------------------------------------------------ physics
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  world.timestep = FIXED_DT;
  // Trail choice: the main menu stores it and reloads, since the world is built once at start.
  const trailId = localStorage.getItem('sendit.trail') === 'alpine' ? 'alpine' : 'run';
  // A friend's challenge link names its trail: switch to that trail first (the world is built once, so reload).
  const incoming = readIncomingChallenge();
  if (incoming && incoming.trail !== trailId) {
    localStorage.setItem('sendit.trail', incoming.trail);
    location.reload();
  }
  const challenge: Challenge | null = incoming;
  if (challenge) rememberFriend(challenge);
  const slope: TestSlope | AlpinePark = trailId === 'alpine' ? new AlpinePark(scene, world, RAPIER) : new TestSlope(scene, world, RAPIER);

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
  const downRay = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });
  const chase = new ChaseCamera(camera, (p) => {
    downRay.origin.x = p.x; downRay.origin.y = p.y + 30; downRay.origin.z = p.z;
    const hit = world.castRay(downRay, 80, true, undefined, undefined, undefined, rider.rigidBody ?? undefined);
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
    const hit = world.castRay(sightRay, len, true, undefined, undefined, undefined, rider.rigidBody ?? undefined);
    return hit ? hit.timeOfImpact : len;
  };

  // How far the snow is above or below a point, along the slope. NaN off an edge or on a box, a rock or a wall.
  const snowRay = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });
  const trail = new SnowTrail(slope.snowTex.normal, isTouch ? 1200 : 1800, (p, n) => {
    snowRay.origin.x = p.x + n.x * 0.5; snowRay.origin.y = p.y + n.y * 0.5; snowRay.origin.z = p.z + n.z * 0.5;
    snowRay.dir.x = -n.x; snowRay.dir.y = -n.y; snowRay.dir.z = -n.z;
    const hit = world.castRay(snowRay, 1, true, undefined, undefined, undefined, rider.rigidBody ?? undefined);
    return hit && hit.collider.shapeType() === RAPIER.ShapeType.TriMesh ? 0.5 - hit.timeOfImpact : NaN;
  }, slope.powder);
  const shadow = contactShadow(world, RAPIER.ShapeType.TriMesh, (p) => slope.powder.at(p));
  scene.add(shadow.mesh);
  const spray = new SnowSpray(isTouch ? 360 : 1600);
  const clumps = new SnowClumps(isTouch ? 96 : 420);
  const imprints = new BodyImprints(isTouch ? 14 : 24);
  const wipeoutSnow = new WipeoutSnow(spray, isTouch);
  const snowball = new Snowball(slope.snowTex.normal);
  const splatMark = new SplatMark();
  splatMark.attach(slope.solidMaterials);
  const chips = new WoodChips(isTouch ? 14 : 28);
  const smallTrees = slope instanceof AlpinePark ? slope.smallTrees : null;
  scene.add(chips.mesh, snowball, trail.group, spray.points, clumps.mesh, imprints.group);
  let bailRested = false;
  const sprayOut = new THREE.Vector3(), sprayVelocity = new THREE.Vector3();
  const handP = new THREE.Vector3();
  let lastImpact = 0;
  const lastBank = new THREE.Vector3(1e9, 0, 0);
  rider.rails = slope.rails;
  rider.pipes = slope.pipes;
  chase.kickers = slope.kickers;
  if (slope instanceof AlpinePark) chase.crowns = slope.crowns;
  rider.kickers = slope.kickers;
  rider.solids = slope.solids;
  rider.smallTrees = smallTrees;


  // Trick callouts.
  const trickEl = document.getElementById('trick')!;
  const trickName = trickEl.querySelector('.name') as HTMLDivElement;
  const trickLanding = trickEl.querySelector('.landing') as HTMLDivElement;
  let trickTimer = 0;
  const trickHype = trickEl.querySelector('.hype') as HTMLElement;
  const trickPts = trickEl.querySelector('.pts') as HTMLElement;
  const trickClose = trickEl.querySelector('.close') as HTMLElement;
  function showTrick(name: string, landing: string, cls: string, time = 2.2, hype = '', tier = 0, pts = 0, close = '') {
    tagSize = null;
    trickName.textContent = name;
    trickHype.textContent = hype;
    trickPts.textContent = pts > 0 ? `+${pts}` : '';
    trickClose.textContent = close;
    trickEl.dataset.tier = String(tier);
    trickEl.dataset.landing = cls;
    trickLanding.textContent = landing;
    trickLanding.className = 'landing ' + cls;
    // Restart the pop-in animation.
    trickEl.classList.remove('show', 'out');
    void trickEl.offsetWidth;
    trickEl.classList.add('show');
    trickTimer = time;
  }
  // The tag follows the rider: just off to the side of the feet.
  const tagPos = new THREE.Vector3();
  let tagX = -1, tagY = -1;
  let tagSize: { width: number; height: number } | null = null;
  const buttons = document.getElementById('touchButtons')!;
  const stick = document.querySelector<HTMLElement>('.stick');
  let buttonRect = buttons.getBoundingClientRect();
  let stickRect: DOMRect | undefined;
  function measureControls() {
    buttonRect = buttons.getBoundingClientRect();
    stickRect = stick?.classList.contains('on') ? stick.getBoundingClientRect() : undefined;
    tagSize = null;
  }
  addEventListener('resize', measureControls);
  new ResizeObserver(measureControls).observe(buttons);
  // The floating stick acquires a new centre at each touch.
  if (stick) new MutationObserver(measureControls).observe(stick, { attributeFilter: ['class', 'style'] });
  function blocked(x: number, y: number, width: number, height: number) {
    return (buttonRect.width > 0 && x + width + 16 > buttonRect.left && y + height + 12 > buttonRect.top)
      || (stickRect && x < stickRect.right + 16 && x + width + 16 > stickRect.left
        && y < stickRect.bottom + 12 && y + height + 12 > stickRect.top);
  }
  function placeTrickTag() {
    if (!trickEl.classList.contains('show')) return;
    tagPos.copy(rider.renderPosition).project(camera);
    const w = viewW, h = viewH;
    let x = (tagPos.x * 0.5 + 0.5) * w + Math.min(95, w * 0.085);
    let y = (-tagPos.y * 0.5 + 0.5) * h + Math.min(30, h * 0.05);
    // The tag's size only changes when its text does: measure once per tag, not every frame.
    if (!tagSize) {
      tagSize = { width: trickEl.offsetWidth, height: trickEl.offsetHeight };
    }
    const r = tagSize;
    x = Math.max(8, Math.min(w - r.width - 8, x));
    y = Math.max(60, Math.min(h - r.height - 90, y));
    if (blocked(x, y, r.width, r.height)) {
      x = (w - r.width) * 0.5;
      y = 60;
      if (blocked(x, y, r.width, r.height)) x = w - r.width - 18;
    }
    if (tagX < 0 || trickTimer > 2.1) { tagX = x; tagY = y; }
    tagX += (x - tagX) * 0.25;
    tagY += (y - tagY) * 0.25;
    // Never interpolate through a thumb or across a newly resized button.
    if (blocked(tagX, tagY, r.width, r.height) || tagX + r.width > w || tagY + r.height > h) {
      tagX = x;
      tagY = y;
    }
    trickEl.style.transform = `translate(${tagX.toFixed(1)}px, ${tagY.toFixed(1)}px)`;
  }
  // ------------------------------------------------ scoring + the timed run
  const scoring = new Scoring();
  const run = new RunTimer();
  run.finishZ = slope.finishZ;
  let best = loadBest();
  let railSlipped = false;
  // For XP: what this run landed, and how much of the trail was really ridden.
  const tricks = new RunTricks();
  const ridden = new RideTime();
  const fmt = (n: number) => n.toLocaleString('en-US');
  rider.onTrick = (raw) => {
    // Slipping off a rail is never a clean landing, however you touch down.
    const t = railSlipped && raw.landing === 'clean' ? { ...raw, landing: 'sketchy' as const, perfect: false } : raw;
    railSlipped = false;
    if (run.phase === 'finished') return;
    const sc = scoring.addTrick(t, closeTrick.take(), run.phase === 'running' ? closeTrick.skill() : null);
    if (run.phase === 'running') tricks.land(t);
    const label = sc.grade === 'perfect' ? 'Perfect' : sc.grade === 'clean' ? 'Clean' : sc.grade === 'sketchy' ? 'Sketchy' : 'Crash';
    // How big was it? Sets the size of the tag and the hype word.
    const pts = sc.points;
    let tier = pts >= 2400 ? 3 : pts >= 1300 ? 2 : pts >= 500 ? 1 : 0;
    const words = [
      ['NICE!', 'SMOOTH!', 'CLEAN!'],
      ['SICK!', 'STEEZY!', 'BUTTERY!'],
      ['MASSIVE!', 'HUGE!', 'STOMPED!'],
      ['INSANE!', 'LEGENDARY!', 'SENT IT!'],
    ];
    let hype = t.name ? words[tier][Math.floor(Math.random() * 3)] : '';
    if (sc.grade === 'perfect' && tier < 2) hype = 'PERFECT!';
    if (sc.stale && sc.grade !== 'bail') hype = 'AGAIN?';
    if (sc.grade === 'sketchy') { hype = ''; tier = Math.min(tier, 1); }
    if (sc.grade === 'bail') { hype = 'OOF!'; tier = 0; }
    const skill = sc.skill;
    if (skill) hype = `+${fmt(skill.points)} SKILL`;
    showTrick(t.name || (sc.grade === 'bail' ? 'Wipeout' : ''), label, sc.grade === 'perfect' ? 'clean' : sc.grade, sc.grade === 'bail' ? 2.2 : 2 + tier * 0.25, hype, tier, pts, skill ? `${(skill.ticks * FIXED_DT).toFixed(2)}s ×${skill.mult.toFixed(2)}` : sc.close ? `${sc.close.name} ×${Number(sc.close.mult.toFixed(2))}` : '');
    if (sc.grade === 'clean' || sc.grade === 'perfect') sound.cheer(tier);
  };
  document.body.classList.toggle('noscore', !RUN.enabled);
  // Line score (top right): total, a flow bar that runs down between tricks,
  // and the live combo under it.
  const comboTxt = document.getElementById('comboTxt')!;
  const flowBar = document.querySelector('#lineScore .flow i') as HTMLElement;
  let comboFlash = 0;
  scoring.onBank = (pts, m, n) => {
    comboTxt.textContent = n > 1 ? `+${fmt(pts)}  ${n} tricks ×${m.toFixed(1)}` : `+${fmt(pts)}`;
    comboFlash = 1.6;
  };
  scoring.onLose = (pts) => {
    comboTxt.textContent = `Combo lost  -${fmt(pts)}`;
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
    if (rider.state !== 'air' && rider.state !== 'grind') scoring.bank();
    resultsTimer = 1.3; // let the rider slide through the gate first
  };
  function showResults() {
    scoring.bank();
    const st = scoring.stats;
    const newBest = st.total > best;
    if (newBest) { best = st.total; saveBest(best); }
    const set = (id: string, v: string) => (document.getElementById(id)!.textContent = v);
    set('resScore', fmt(st.total));
    set('resBest', newBest && st.total > 0 ? 'New best!' : `Best ${fmt(best)}`);
    document.getElementById('resSkill')!.hidden = !scoring.skillTotal;
    set('resSkill', `Beta skill +${fmt(scoring.skillTotal)} · separate from line score`);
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
    challengeEl.hidden = true;
    resultsEl.classList.remove('hidden');
  }
  document.getElementById('resShare')!.addEventListener('click', async (e) => {
    const btn = e.currentTarget as HTMLButtonElement;
    btn.blur();
    const text = `I scored ${fmt(lastScore)} on SEND IT. Can you beat it?`;
    const how = await shareScore(text, buildShareUrl(lastScore, settings.name, trailId));
    btn.textContent = how === 'copied' ? 'Link copied' : how === 'failed' ? 'Could not share' : 'Share score';
  });
  // Opens the feedback form in a new tab. The address says which trail and build, and nothing about the run or the rider.
  const feedback = document.getElementById('resFeedback') as HTMLAnchorElement;
  const about = new URLSearchParams({ trail: trailId === 'alpine' ? 'Alpine Park' : 'Mountain Run' });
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
  const stepIn: RideInput = { steer: 0, tuck: 0, brake: 0, jump: false, grab: false, drift: false, trick: null, trickHold: false, airX: 0, airY: 0 };
  const latchIn: RideInput = { steer: 0, tuck: 0, brake: 0, jump: false, grab: false, drift: false };
  let wasGrinding = false;
  rider.onGrind = (name) => {
    showTrick(name, '', '', 1.2);
    if (!wasGrinding) sound.railOn(rider.grindRail?.kind);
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
    },
    closed() {
      mainMenu.inert = false;
      shopView.close();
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
  const riderReady = loadRiderSkin(rider.model, { url: `${base}assets/rider/hunter-sage.glb`, kind: 'clothed', legLength: 0.86, footDrop: 0.043, headFollow: 0.55 })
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
  const sound = new Sound();
  // One reused object: the sound of this frame's ride.
  const heard: RideSound = { speed: 0, edge: 0, slip: 0, braking: 0, onSnow: false, loose: 0, inAir: false, metal: null, paused: false };
  /** How loose the snow under the rider is: 0 groomed, 1 deep. */
  const looseSnow = () => {
    const bed = slope.powder.sample(rider.physicsPosition, 2) ? slope.powder.depth : 0;
    return THREE.MathUtils.smoothstep(bed, POWDER.groomed, POWDER.thin);
  };
  /** What a landing or a body hits right now, for its sound. */
  const landedOn = () => (rider.grounded && !rider.snowContact ? 'metal' : looseSnow());
  setupSoundtrack(sound);
  // Browsers only start audio after a tap or key press.
  const wake = () => sound.start();
  addEventListener('pointerdown', wake);
  addEventListener('keydown', wake);
  rider.onLand = (impact, airTime) => {
    lastImpact = impact;
    chase.impact(impact);
    landingSnow(rider, spray, impact);
    if (impact > 1.5 && airTime > 0.15) sound.land(impact, landedOn());
  };
  rider.onPop = (charge) => { sound.pop(charge); hints.popped(charge); };
  const vignette = document.getElementById('vignette')!;
  const closeCalls = new CloseCalls(slope instanceof AlpinePark ? slope.closeCallProps : []);
  rider.closeCallProps = closeCalls.props;
  // The bonus for a trick that passed close to the snow or something solid. Markers count here too, not above.
  const closeTrick = new CloseTrick(RAPIER, world, rider, slope.solids, closeCalls.props, slope.rails);
  const watch = document.getElementById('proximity')!;
  const time = watch.querySelector('b')!;
  const stamps = Array.from({ length: 601 }, (_, i) => (i * FIXED_DT).toFixed(2) + 's');
  let shownTicks = 0;
  /** Runs down after passing a marker. A pause in that time restarts the slow motion's cooldown, as it always has. */
  let markerT = 0;
  function cancelCloseCall() {
    closeCalls.cancel();
    markerT = 0;
    vignette.classList.remove('on');
    chase.setCloseCall(null, 0);
  }
  // Knuckle huck: a hand touching the snow in the air throws a small, brief burst.
  rider.onKnuckleTouch = (p, vel) => {
    const along = vel.clone().setY(0);
    const dir = along.lengthSq() > 0.01 ? along.normalize().negate() : new THREE.Vector3(0, 0, -1);
    spray.emit(Math.round(10 + rider.speed * 1.2), p, dir.add(new THREE.Vector3(0, 0.7, 0)), 0.8 + rider.speed * 0.08);
  };
  rider.onBail = (impact) => {
    cancelCloseCall();
    sound.bail();
    chase.impact(impact + 3);
    chase.shake(0.25 + impact * 0.03);
    // Crater of snow thrown up where you hit: up and out along the slide.
    const k = Math.min(1, impact / 12);
    const dir = rider.velocity.clone().normalize().add(new THREE.Vector3(0, 0.8, 0));
    // Snow only: a rail, box or mid-air bail throws up no snow crater.
    // Off a rock the snow starts where the rider lands, not at the rock.
    if (rider.snowContact && !rider.fellOffRock) {
      spray.emit(Math.round(60 + k * 90), rider.contact, dir, 3 + rider.speed * 0.3 + k * 3);
      spray.emit(Math.round(26 + k * 34), rider.contact, new THREE.Vector3(), 1.2 + k * 2);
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
    sound.bail();
    chase.impact(impact + 3);
    chase.shake(0.45 + impact * 0.03);
    splatMark.stamp(rider.solidPoint, rider.solidNormal, rider.grounded ? rider.groundNormal : sprayUp, SPLAT.stand);
    bailRested = true; // on the feet or the back, never ploughed into a heap
  };
  rider.onTreeSnap = (impact, before) => {
    closeTrick.spoil();
    chips.burst(rider.solidPoint, before, smallTrees!.snowAt, smallTrees!.snowUp);
    sound.crack();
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
    if (bailed) return;
    sound.land(3 + strength * 6, 'metal');
    chase.impact(3 + strength * 6);
  };
  rider.onRailSlip = () => {
    railSlipped = true;
    sound.land(4, 'metal');
    showTrick('Slipped off', '', 'sketchy', 1.2);
  };
  rider.onBreach = (slap, lip) => {
    wipeoutSnow.burst(rider.contact, rider.groundNormal, slap, rider.velocity, lip);
    chase.shake(lip ? 0.4 : slap ? 0.3 : 0.2);
    if (slap || lip) sound.land(5, landedOn());
  };
  rider.onHandPlant = () => {
    wipeoutSnow.hands(rider.contact, rider.groundNormal, rider.across, rider.velocity);
    chase.shake(0.25);
    sound.land(3);
  };
  rider.onBailHit = (strength) => {
    // Every slam into the snow on the way down throws up another burst.
    sound.land(3 + strength * 7, landedOn());
    if (!rider.snowContact) return;
    wipeoutSnow.slam(rider.contact, rider.groundNormal, strength, rider.velocity);
    if (strength > 0.3) clumps.crater(rider.contact, 0.35 + strength * 0.3, Math.round(4 + strength * 8));
    // Each slam leaves the shape of a body in the snow, twisted by the tumble.
    imprints.stamp(rider.contact, rider.velocity, rider.groundNormal, 0.95 + Math.random() * 0.1, rider.splatting ? 0 : (Math.random() - 0.5) * 2.4);
  };

  // Both trails have a fixed frame. Its inverse Z row gives course progress
  // without cloning the position or updating world matrices each tick.
  slope.frame.updateWorldMatrix(true, false);
  const local = new THREE.Matrix4().copy(slope.frame.matrixWorld).invert().elements;
  const distanceDown = (p: THREE.Vector3) => p.x * local[2] + p.y * local[6] + p.z * local[10] + local[14];

  /** One fixed physics step of the whole game (rider, world). */
  function simStep(inp: RideInput, h: number, headless: boolean) {
    rider.prePhysics(run.phase === 'finished' ? finishInput : inp, h);
    stepTrailPhysics(world, rider, slope instanceof AlpinePark);
    rider.postPhysics();
    if (!atMenu && run.phase !== 'finished') {
      // Marker slow motion only: what step() returns was the old flat bonus, which nothing pays now.
      if (rider.state !== 'bail' && closeCalls.step(rider.physicsPosition, rider.physicsAirVelocity, rider.state === 'air' && !rider.grounded, follow && chase.dynamic > 0)) markerT = 1.65;
      closeTrick.step();
    } else closeTrick.reset();
    if (headless) rider.update(h, 1);
    // Combo window runs down while riding the snow between tricks (half speed in the pipe).
    const riding = rider.grounded && (rider.state === 'ride' || rider.state === 'pipe');
    scoring.update(rider.state === 'pipe' ? h * 0.5 : h, riding);
    const down = distanceDown(rider.physicsPosition);
    if (run.phase === 'running') {
      active.step(h, inp);
      ridden.step(h, inp, RunTimer.progress(down, run.finishZ));
    }
    if (RUN.enabled) run.update(h, down, rider.speed);
    if (resultsTimer > 0) {
      resultsTimer -= h;
      if (resultsTimer <= 0) showResults();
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
    chips.clear();
    rider.spawn(startPos, 0);
    sound.reset();
    scoring.reset();
    run.reset();
    railSlipped = false;
    resultsTimer = -1;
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
  function dropIn() {
    if (!atMenu) return;
    shop.close();
    atMenu = false;
    rider.waiting = false;
    dropLatch = true; // the key that dropped you in doesn't also ollie
    mainMenu.classList.add('hidden');
    document.body.classList.remove('atMenu');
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
    const steer = touch ? 'Left thumb' : pad ? 'Left stick' : 'A / D';
    const jump = touch ? 'JUMP' : pad ? 'A' : 'Space';
    const grab = touch ? 'ACTION' : pad ? 'X or RB' : 'K or Shift';
    return `<p><b>Ride</b> ${steer} to carve. ${touch ? 'Push up' : pad ? 'Push up' : 'W'} to tuck for speed, ${touch ? 'pull down' : pad ? 'pull down' : 'S'} to brake. Brake while turning to skid.</p>
      <p><b>Jump</b> hold ${jump} to load, let go to pop. Pop right at the lip of a kicker.</p>
      ${touch ? `<p><b>Jump</b> is the arrow button. A quick tap is a small jump. The longest hold is the biggest (about two-thirds of a second), and holding longer adds nothing.</p>
      <p><b>Tricks</b> hold the stick over as you let go of ${jump}: sideways spins, up is a front flip, down a back flip. You turn for as long as you hold it. Push the other way to turn back. Let go before you land and the board settles itself.</p>
      <p><b>Slide</b> hold ACTION, the round stick on the right, and steer with your left thumb. Leave the right thumb still and it only slides.</p>
      <p><b>Butter</b> while you slide, push both sticks in towards each other, or both out. The board turns the way your left thumb points. Let go and it settles.</p>
      <p><b>Hill bomb</b> hold JUMP and push the left stick down on the snow. Let go to pop big.</p>` : `<p><b>Tricks</b> hold ${pad ? 'the stick over' : 'A/D (spin) or W/S (flip)'} as you let go of ${jump}. You turn for as long as you hold it. ${pad ? 'Push' : 'Press'} the other way to turn back, and let go before you land. Riding off a jump without ${jump} never spins or flips you by itself.</p>
      <p><b>On the snow</b> hold ${jump} and keep ${pad ? 'the stick' : 'A/D'} over to butter the board round; ease ${pad ? 'it' : 'W/S'} up or down for a nose or tail press.</p>`}
      <p><b>Grabs</b> ${touch ? 'hold ACTION in the air for an Indy, and push that thumb up for Nose, down for Tail, right for Melon, left for Stalefish. Your left thumb keeps the spin or flip.' : `hold ${grab}. The stick picks the grab while you hold it. Hold a direction as you grab for a different one: Indy, Melon, Nose, Tail, Stalefish.`}</p>
      <p><b>Rails</b> land on top to grind. ${touch ? 'Up/down' : pad ? 'Up/down' : 'W/S'} to press. ${touch || pad ? 'Flick the stick hard sideways' : 'Tap A/D'} to turn the board a quarter; hold to keep going round for a 180 or 360. Still spinning as you leave the rail? It carries on.</p>
      <p><b>Look around</b> ${touch ? 'drag on the right side of the screen' : pad ? 'right stick' : 'drag with the mouse'}. The camera swings back behind you when you let go.</p>
      <p><b>Menu</b> ${touch ? 'the ☰ button' : pad ? 'Start or the ☰ button' : 'Esc or the ☰ button'} · <b>Restart</b> ${touch ? 'from the menu' : pad ? 'Start' : 'R'}</p>`;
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
  (window as unknown as { sendIt: unknown }).sendIt = { get lastImpact() { return lastImpact; }, get timeScale() { return closeCalls.scale; }, renderer, scene, rider, restart: () => { dropIn(); restart(); }, showMainMenu, input, slope, camera, setFollow, chase, test, scoring, run };

  // --------------------------------------------------------- post effects
  // Soft bloom so sun-lit snow and glints glow a little, like a camera would see it.
  // The composer renders into a multisampled target so edges stay smooth
  // (a plain render target would throw away the canvas's antialiasing).
  // The track cuts its trench with the stencil while the scene is drawn. Nothing reads it afterwards, and copying it out is slow.
  const composerTarget = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4, stencilBuffer: true, resolveStencilBuffer: false });
  const composer = new EffectComposer(renderer, composerTarget);
  const renderPass = new RenderPass(scene, camera);
  composer.addPass(renderPass);
  // Ambient occlusion (high quality only): contact shade where the board meets
  // the snow, under trees, round rails and kicker bases. It renders the scene
  // itself, so it stands in for the plain render pass when it's on.
  const ao = n8ao && new n8ao.N8AOPass(scene, camera, 1, 1);
  if (ao) {
    ao.configuration.aoRadius = 2.2;
    ao.configuration.distanceFalloff = 1.0;
    ao.configuration.intensity = 2.2;
    ao.configuration.color = new THREE.Color(0.08, 0.13, 0.26); // sky-blue shade, not grey
    ao.configuration.gammaCorrection = false;
    ao.configuration.halfRes = true;
    ao.configuration.stencil = true; // the track cuts its trench with it
    // Transparency-aware AO re-renders the whole scene (and the sun's shadow map)
    // twice more every frame; the only see-through things are snow FX, so skip it.
    ao.autoDetectTransparency = false;
    ao.configuration.transparencyAware = false;
    ao.setQualityMode('Low');
    ao.enabled = false;
    composer.addPass(ao);
  }
  const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.12, 0.3, 2.6);
  composer.addPass(bloom);
  const warp = new ShaderPass(SpeedWarpShader);
  composer.addPass(warp);
  composer.addPass(new OutputPass());
  // AO's own render has no multisampling, so it gets SMAA instead.
  const smaa = new SMAAPass();
  smaa.enabled = false;
  composer.addPass(smaa);

  // -------------------------------------------------------------- resize
  // Post-effect buffers are only (re)allocated when post effects are actually
  // drawn. Phones on Medium/Low never allocate them, and resolution changes
  // don't churn GPU memory (iOS drops the whole WebGL context when it runs out,
  // which shows as a frozen navy screen).
  let postKey = '';
  function sizePost() {
    const w = viewW, h = viewH, pr = renderer.getPixelRatio();
    const key = `${w}x${h}@${pr}:${ao?.enabled ?? false}`;
    if (key === postKey) return;
    postKey = key;
    composer.setPixelRatio(pr);
    composer.setSize(w, h);
    if (ao?.enabled) ao.setSize(w * pr, h * pr);
    // Bloom at reduced resolution on phones to save battery.
    const br = isTouch ? 0.35 : 0.5;
    bloom.resolution.set(w * br, h * br);
  }
  function resize() {
    if (!canvas.clientWidth || !canvas.clientHeight) return; // not on screen: keep the last size
    // The canvas on the page is the one size everything is drawn for.
    const w = (viewW = canvas.clientWidth), h = (viewH = canvas.clientHeight);
    renderer.setSize(w, h, false);
    postKey = '';
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    warp.uniforms.aspect.value = w / h;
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
    sun.shadow.map?.dispose();
    sun.shadow.map = null;
    postKey = '';
    resize();
  });

  showMainMenu();

  let warpOn = true;
  // ------------------------------------------------------------ settings
  const settings: Settings = loadSettings();
  // Quality tiers: 2 = high, 1 = medium, 0 = low. Auto starts high on
  // computers and medium on phones. If frames drop it first renders a little
  // softer (dynamic resolution, hardly visible on sharp screens), then drops a
  // tier; when there's headroom again it sharpens back up.
  const tierOf = (q: Settings['quality']) => (q === 'auto' ? (isTouch ? 1 : 2) : q === 'high' ? 2 : q === 'medium' ? 1 : 0);
  let quality = tierOf(settings.quality);
  const dpr = window.devicePixelRatio;
  let renderScale = 1;
  // Pixels per CSS pixel per tier. Phones have 3x screens and small GPUs: fill
  // rate is their biggest cost (Low at 1x holds 60 on an iPhone where Medium at
  // 1.5x sat at 30), so their tiers step 1.5 / 1.1 / 1.
  const tierRatio = (q: number) => Math.min(dpr, q === 2 ? (isTouch ? 1.5 : 2) : q === 1 ? (isTouch ? 1.1 : 1.5) : 1);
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
  function applyQuality(q: number) {
    quality = q;
    renderScale = 1;
    // The contact shadow stays visible without rendering a shadow map.
    sun.castShadow = q > 0;
    renderer.shadowMap.enabled = sun.castShadow;
    sun.shadow.mapSize.setScalar(q === 2 ? (isTouch ? 2048 : 4096) : q === 1 ? (isTouch ? 1024 : 2048) : 1024);
    sun.shadow.map?.dispose();
    sun.shadow.map = null;
    // Phones: post effects (bloom, speed lens) are High only; Medium draws
    // straight to the screen with the canvas's own (cheap, on-chip) antialiasing.
    const post = isTouch ? q === 2 : q > 0;
    bloom.enabled = post;
    // Tree shadows (their stand-ins on SHADOW_LAYER): phones on High only.
    if (isTouch ? q === 2 : q > 0) sc.layers.enable(SHADOW_LAYER);
    else sc.layers.disable(SHADOW_LAYER);
    // AO on high only (and never on phones: it costs a full-screen pass).
    const aoOn = q === 2 && !!ao;
    if (ao) ao.enabled = aoOn;
    renderPass.enabled = !aoOn;
    smaa.enabled = aoOn;
    warpOn = post;
    // No post effects: draw straight to the screen (the canvas keeps its own
    // antialiasing) and skip the composer's full-screen copies.
    useComposer = post;
    applyRatio();
  }
  function applySettings() {
    input.sensitivity = settings.stick;
    chase.distanceScale = settings.camera;
    chase.lookSensitivity = settings.lookSens;
    chase.dynamic = settings.camStyle === 'steady' ? 0 : 1;
    rider.stance = settings.stance === 'goofy' ? -1 : 1;
    sound.enabled = settings.sound;
    sound.volume = settings.volume;
    rider.skin?.setHeadwear(settings.headwear);
    // Touch and action buttons: size preset and opacity (see #touchButtons in style.css).
    document.documentElement.style.setProperty('--ctl-scale', String(CONTROL_SCALE[settings.controlSize] ?? 1));
    document.documentElement.style.setProperty('--ctl-alpha', String(settings.controlOpacity));
    saveSettings(settings);
  }
  applyQuality(quality);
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
  sQual.value = settings.quality;
  const sCamStyle = document.getElementById('setCamStyle') as HTMLSelectElement;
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
    const friend = (f: FriendScore) => row('', f.name, `${fmt(f.score)}  ·  ${f.trail === 'alpine' ? 'Alpine Park' : 'Mountain Run'}`);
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
  function resetPerf() {
    slowWindows = fastWindows = perfTime = perfFrames = 0;
    perfWarm = 2;
  }
  // Switching tabs or apps pauses the loop: don't count that as a slow frame.
  document.addEventListener('visibilitychange', resetPerf);
  function autoQuality(dt: number) {
    perfTime += dt;
    perfFrames++;
    if (perfTime < 1.5) return;
    const f = perfFrames / perfTime;
    perfTime = perfFrames = 0;
    if (perfWarm > 0) { perfWarm--; return; } // ignore loading hitches
    sinceUp++;
    if (f < 50) {
      fastWindows = 0;
      // Sharpening back up made it slow again: stay put from now on.
      if (sinceUp <= 2) upLocked = true;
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
      if (f > 57 && !upLocked && (renderScale < 1 || restoreTier) && ++fastWindows >= 6) {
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
  function pressAlong(half: number, thin: number, wave: number) {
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
    press.wave = wave * Math.min(1, rider.speed / 12);
    return press;
  }
  function updateSnow(simDt: number) {
    trail.update(simDt);
    const dive = rider.wipeoutTime;
    const rolling = rider.snowballActive;
    snowball.update(rolling ? dive : 0, rider.snowballAngle, rider.wipeoutContact, rider.groundNormal, rider.across, rider.velocity, rider.snowContact);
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
    if (deep) stand.addScaledVector(slope.powder.up, slope.powder.rise);
    if (rider.active && (rider.state === 'pipe' ? rider.grounded : rider.state === 'ride' && rider.snowContact) && (deep || rider.speed > 1)) {
      const skid = Math.min(1, rider.slip / 4 + (input.brake > 0.1 ? input.brake : 0));
      const width = THREE.MathUtils.lerp(0.16, 0.7, skid) + Math.abs(rider.edge) * 0.04;
      // Pushed-up snow goes to the outside of the turn, and there is more of it the harder the edge is loaded.
      const load = Math.max(Math.abs(rider.edge), skid);
      trail.add(deep ? stand : rider.contact, rider.across, rider.groundNormal, width, load, 0.012 + load * (0.035 + 0.03 * Math.min(1, rider.speed / 15)) + skid * 0.03, rider.edge, deep ? pressAlong(0.8, 0.17, Math.min(0.17, bed * (0.5 + load * 0.4))) : undefined);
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
      const cloud = wipeoutSnow.brake(braking, Math.min(1, rider.slip / 4), bed, simDt, quality, rider.contact, rider.groundNormal, edgeLine, rider.velocity);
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
        wipeoutSnow.edge(amount, 0.35 + 0.36 * Math.max(skid, carve), simDt, from, out, board, rider.speed, rider.velocity);
      }
    } else if ((!dive || rider.slideBody > 0.5) && rider.state === 'bail' && !rider.splatting && rider.snowContact && rider.speed > 0.6) {
      // Snow shoved aside as the body slides.
      trail.add(deep ? stand : rider.contact, rider.across, rider.groundNormal, 0.56, 0.6, 0.09, 0, deep ? pressAlong(0.95, 0.36, bed * 0.5) : undefined);
      if (rider.contact.distanceToSquared(lastBank) > 0.35 * 0.35) {
        clumps.bank(bedAt.copy(rider.contact).addScaledVector(slope.powder.up, bed), rider.across, deep ? press.wide + 0.1 : 0.4);
        lastBank.copy(rider.contact);
      }
    } else if (rider.snowContact && rolling && snowball.visible) {
      // The ball presses a furrow and shoulders the snow up on both sides, more as it grows.
      const grown = Math.min(1, snowball.width);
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
    } else if (deep && rider.state === 'bail') {
      // Lying or getting up: the hollow stays open around the body.
      trail.add(stand, rider.across, rider.groundNormal, 0.56, 0.3, 0.05, 0, pressAlong(1, 0.5, 0));
    } else trail.break();
    if (!dive) wakeParticles = 0;
    if (rider.slideBody > 0 || rider.slideHands) {
      // Snow peels off both sides of the body, then only from under the hands. None once the hands leave.
      wakeParticles += simDt * (rider.slideHands ? 0.5 : rider.slideBody) * HANDSPRING.powder[isTouch ? 1 : 0];
      const count = Math.floor(wakeParticles);
      wakeParticles -= count;
      if (count) wipeoutSnow.wake(count, rider.wipeoutContact, rider.groundNormal, rider.across, rider.velocity, rider.slideHands);
    }
    if (dive && snowball.visible && rider.snowContact && rider.speed > 1.5) {
      wakeParticles += simDt * WIPEOUT.trailRate * (isTouch ? 1 : 2.5);
      const count = Math.floor(wakeParticles);
      wakeParticles -= count;
      if (count) wipeoutSnow.roll(count, rider.wipeoutContact, rider.groundNormal, rider.across, rider.velocity, snowball.width);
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
    if (rider.handDrag > 0.12 && rider.speed > 2 && rider.snowContact) {
      // Only while the hand is really at the snow, and from the snow under it.
      rider.model.handWorld(0, handP);
      const gap = handP.dot(rider.groundNormal) - rider.contact.dot(rider.groundNormal);
      handP.addScaledVector(rider.groundNormal, -gap);
      if (gap < 0.3) spray.emit(Math.ceil(simDt * 90), handP, sprayVelocity.copy(rider.velocity).normalize().negate().addScaledVector(sprayUp, 0.6), 1.2 + rider.speed * 0.1);
    }
    clumps.update(simDt);
    splatMark.update(simDt);
    smallTrees?.update(simDt);
    chips.update(simDt);
    rider.skin?.setDust(rider.snowDust);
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
    input.update(dt);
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
      if (input.consume('restart')) restart();
      if (input.consume('camera')) setFollow(!follow);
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
    const halted = test.paused || (menuOpen && !atMenu) || (shop.isOpen && menuFrameReady);
    if (halted || atMenu || rider.state === 'bail' || run.phase === 'finished') {
      if (closeCalls.scale !== 1 || closeCalls.focus || markerT > 0) cancelCloseCall();
    } else {
      closeCalls.update(dt);
      markerT = Math.max(0, markerT - dt);
    }
    vignette.classList.toggle('on', closeCalls.weight > 0.12);
    const simDt = halted ? 0 : dt * closeCalls.scale;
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
        simStep(stepIn, FIXED_DT, false);
      }
      acc -= FIXED_DT;
    }
    rider.preRun = run.phase === 'ready' && !atMenu;
    rider.update(shop.isOpen && !stillShop.matches ? dt : halted ? 0 : simDt, acc / FIXED_DT);

    shadow.update(rider.renderPosition, rider.active && rider.state === 'air');
    // Rider.update resets the visual parent every frame. Leave camera and body alone.
    if (rider.grounded && rider.state === 'ride') {
      rider.model.root.parent!.position.addScaledVector(rider.groundNormal, -0.045 * rider.compress);
    }

    if (!halted) updateSnow(simDt);


    // Fell off the world: put them back at the top.
    if (rider.active && rider.position.y < slope.bottomY - 40) restart();

    if (test.cam) {
      camera.position.copy(test.cam.p);
      camera.lookAt(test.cam.t);
    } else if (shop.isOpen) shopView.update(dt, rider.renderPosition, rider.groundNormal);
    else if (atMenu) menuCamera(dt);
    else if (follow) {
      const [ly, lp] = input.takeLook();
      if (ly || lp) chase.look(ly, lp);
      chase.setCloseCall(closeCalls.focus, closeCalls.weight);
      chase.update(dt, rider, closeCalls.scale);
    }
    else {
      controls.target.lerp(rider.position, 1 - Math.exp(-dt * 4));
      controls.update();
    }
    const focus = follow ? rider.position : controls.target;

    // Speed and g-force stretch the edges of the picture (off at low quality and in menus).
    const wv = follow && !atMenu && !test.cam && warpOn ? chase.lensFx * CAMERA.speedWarp : 0;
    warp.uniforms.strength.value += (wv - warp.uniforms.strength.value) * Math.min(1, dt * 6);
    warp.enabled = warp.uniforms.strength.value > 0.01;
    // Keep the shadow box centred on the action.
    if (sun.castShadow) {
      const texel = (sc.right - sc.left) / sun.shadow.mapSize.x;
      const fx = focus.dot(sunX), fy = focus.dot(sunY);
      shadowFocus.copy(focus)
        .addScaledVector(sunX, Math.round(fx / texel) * texel - fx)
        .addScaledVector(sunY, Math.round(fy / texel) * texel - fy);
      sun.target.position.copy(shadowFocus);
      sun.position.copy(shadowFocus).add(sunOffset);
    }
    slope.update(dt, camera.position);
    // The sky is infinitely far away: it travels with the camera; clouds drift.
    skyDome.position.copy(camera.position);
    (skyDome.material as THREE.ShaderMaterial).uniforms.time.value += dt;
    if (useComposer || warp.enabled) {
      sizePost();
      composer.render(dt);
    }
    else renderer.render(scene, camera);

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
    // HUD text only changes when its value does (each write costs a layout on phones).
    const kmhTxt = String(speedKmh);
    if (kmh.textContent !== kmhTxt) kmh.textContent = kmhTxt;
    const ticks = !atMenu && !menuOpen && run.phase === 'running' ? closeTrick.ticks : 0;
    if (ticks !== shownTicks) {
      watch.hidden = !ticks;
      if (ticks) time.textContent = stamps[Math.min(ticks, stamps.length - 1)];
      shownTicks = ticks;
    }
    // Score, run clock, course progress, combo.
    const scoreChanged = scoring.total !== shownScore;
    if (scoreChanged) scoreEl.textContent = fmt(shownScore = scoring.total);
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
    const combo = scoring.combo;
    if (combo) {
      comboFlash = 0;
      const t = `${fmt(combo.points)} ×${combo.multiplier.toFixed(1)}`;
      if (comboTxt.textContent !== t) comboTxt.textContent = t;
      flowBar.style.width = `${(combo.timeLeft * 100).toFixed(0)}%`;
    } else {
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
    heard.braking = rider.state === 'ride' ? input.brake : 0;
    heard.onSnow = riding && (rider.state === 'pipe' || rider.snowContact);
    heard.loose = heard.onSnow && rider.state === 'ride' ? looseSnow() : 0;
    heard.inAir = rider.state === 'air';
    // A box top ridden without a grind, or a bare rock, scrapes like the box.
    heard.metal = rider.state === 'grind' ? rider.grindRail?.kind ?? 'rail' : riding && !heard.onSnow ? 'box' : null;
    sound.update(heard);
    wasGrinding = rider.state === 'grind';

    if (trickTimer > 0) {
      trickTimer -= dt;
      if (trickTimer <= 0) trickEl.classList.add('out');
    }
    placeTrickTag();
  });

  // Keep the loading screen up until the realistic rider is in, or 8 s pass (a slow or failed download must not block play).
  await Promise.race([riderReady.catch(() => undefined), new Promise((resolve) => setTimeout(resolve, 8000))]);
  document.getElementById('loading')!.classList.add('hidden');
}

start().catch((err) => {
  console.error(err);
  const el = document.getElementById('loading')!;
  el.textContent = 'Could not start SEND IT: ' + (err?.message ?? err);
});
