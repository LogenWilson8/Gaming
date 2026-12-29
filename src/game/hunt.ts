import * as THREE from 'three';
import type RAPIER_NS from '@dimforge/rapier3d-compat';
import { Rider, type TrickResult } from '../rider/rider';
import type { RideInput } from '../input/input';
import type { OutfitId, BoardId } from '../rider/gear';
import type { TestSlope } from '../world/testSlope';
import type { SnowSpray, SnowTrail } from '../fx/snowTrail';
import { tailSpray } from '../fx/landingSnow';
import { BallMesh, Fireworks, Gondola, Lumps, Monster, POWER, Pickups, SPREAD, Shots, Works, pointer, setWeapon, weaponMesh, type Power, type Shot, type Weapon } from '../fx/huntProps';

/**
 * The snowball hunt (private test, off in the public game: build with VITE_HUNT=1). One
 * player is a giant snowball. Riders it hits stick to it, and their arms grab at whoever
 * passes. Riders pick up weapons and traps to crack it. Cracked, it lets everyone go and comes
 * back as an avalanche monster that reshapes the hill in front of them. A gondola with one seat
 * waits at the bottom: the first rider there gets away, the avalanche eats the rest.
 */
export type Role = 'ball' | 'rider';
export const ROLES: Record<Role, { name: string; does: string }> = {
  ball: { name: 'Snowball', does: 'Roll the riders up before they crack you' },
  rider: { name: 'Rider', does: 'Crack the snowball, then race for the only seat' },
};
export const HUNT = {
  count: 2.4,
  /** The ball: radius at the start, smallest and biggest (m); growth in deep snow (per metre rolled and metre of snow) and per rider caught. */
  size: 1.15, least: 0.8, most: 3.4, gather: 0.03, caught: 0.24,
  /** Speed of a small ball, extra per metre of radius, extra while pushing (m/s); how fast it gets there and brakes (m/s²). */
  speed: 18.4, heavy: 1.5, tuck: 2.6, drive: 4, brake: 7,
  /** Sideways grip (g) small and big, tightest turn (rad/s), hop (m/s). */
  grip: [1.35, 0.72], turn: 1.6, hop: 6.4,
  /** A throw: snow it costs (m of radius), seconds between, furthest target (m). */
  lump: 0.13, throwWait: 0.75, range: 46,
  /** Hits that crack it open. A clean trick makes a rider's next hit count for two, and knocks a friend loose. */
  hits: 5,
  /** Still whole this far down (m), the hill gives way under it: the avalanche comes anyway, and whoever it caught stays in it. */
  gives: 385,
  /** How near a rider picks a weapon up, how far a rocket is fired from and how sharply it follows (m, m, rad/s), and how near a trap goes off beyond the ball's side (m). */
  pick: 2.1, shoot: 75, follow: 2.1, tnt: 2, glove: 0.9,
  /** Arms of a caught rider: reach beyond the ball's side, and the player's own lunge (m); the pull (m/s²), the longest hold and the wait after (s). */
  arms: 1.7, lunge: 3.6, pull: 15, hold: 1.5, armWait: 2.4,
  /** The avalanche: seconds before it comes, how far behind the last rider (m), its size (m) and speed (m/s). */
  calm: 2.2, lead: 13, monster: 3.2, chase: 20.6,
  /** The avalanche's powers: seconds between them, and before their owner may use the first. The way out: seconds of film. */
  powerWait: 2.3, film: 7,
  safe: 2,
  /** Computer riders' pace in front of the ball, from behind it and in the escape, and how fast they get there (m/s, m/s²). */
  pace: 15.4, pass: 23, flee: 19.4, push: 3.5,
  /** Everyone is already moving at the drop: riders and the ball (m/s). */
  start: [12, 6],
} as const;

const CREW: { name: string; x: number; outfit: OutfitId; board: BoardId; hat: 'helmet' | 'beanie'; bold: boolean }[] = [
  { name: 'Juno', x: 5, outfit: 'rust-belt', board: 'contour', hat: 'helmet', bold: false },
  { name: 'Mack', x: -9, outfit: 'night-lap', board: 'last-light', hat: 'beanie', bold: false },
  { name: 'Kai', x: 0, outfit: 'night-lap', board: 'contour', hat: 'helmet', bold: true },
  { name: 'Remi', x: -3, outfit: 'rust-belt', board: 'last-light', hat: 'beanie', bold: true },
  { name: 'Sol', x: 11, outfit: 'sage-day', board: 'contour', hat: 'beanie', bold: false },
];

export class Runner {
  x = 0; z = 0; vx = 0; vz = 0;
  stuck = false;
  done = false;
  safe = 0;
  /** What they carry, and whether a clean trick has charged their next hit. */
  weapon: Weapon | null = null;
  charged = false;
  /** Stuck: who their arms hold, for how long, and the wait until the next try. */
  holds: Runner | null = null;
  held = 0; wait = 0; lunge = 0;
  /** Loose: whose arms have them. */
  by: Runner | null = null;
  grabs = 0; hits = 0;
  /** Where they stick, in the ball's own frame. */
  readonly dir = new THREE.Vector3();
  readonly turn = new THREE.Quaternion();
  readonly input: RideInput = { steer: 0, tuck: 0, brake: 0, jump: false, grab: false, airX: 0, airY: 0 };
  think = 0; wander = 0; juke = 0; jukeLeft = 0; spin = 0; flip = 0; hold = false; aired = false; still = 0; hop = 3; aim = 0; quick = 0;
  readonly carried = weaponMesh('rocket');
  /** Points them out to the snowball from far off. */
  readonly mark = pointer();
  constructor(readonly name: string, readonly rider: Rider, readonly spec: (typeof CREW)[number] | null) {}
}

export interface HuntEvents {
  /** One short line. `good`: good for the player. */
  say(text: string, good: boolean): void;
  sound(kind: 'beat' | 'go' | 'hit' | 'gain' | 'use' | 'warn' | 'blast' | 'roar' | 'reward', strength?: number): void;
  shake(amount: number): void;
}

const UP = new THREE.Vector3(0, 1, 0), a = new THREE.Vector3(), b = new THREE.Vector3(), q = new THREE.Quaternion();
const clamp = THREE.MathUtils.clamp;
const NOUN: Record<Weapon, string> = { rocket: 'rocket', tnt: 'TNT', glove: 'boxing glove' };

/** Riders pass through each other's probes and bodies: every query sees the hill only. */
function hillOnly(world: RAPIER_NS.World, R: typeof RAPIER_NS) {
  const fixed = R.QueryFilterFlags.ONLY_FIXED, w = world as unknown as Record<string, (...a: unknown[]) => unknown>;
  const ray = w.castRay.bind(world), normal = w.castRayAndGetNormal.bind(world), shape = w.castShape.bind(world), point = w.projectPoint.bind(world);
  w.castRay = (a, b, c, _f, g, h, i, j) => ray(a, b, c, fixed, g, h, i, j);
  w.castRayAndGetNormal = (a, b, c, _f, g, h, i, j) => normal(a, b, c, fixed, g, h, i, j);
  w.castShape = (a, b, c, d, e, f, g, _f, h, i, j, k) => shape(a, b, c, d, e, f, g, fixed, h, i, j, k);
  w.projectPoint = (a, b, _f, c, d, e, f) => point(a, b, fixed, c, d, e, f);
}

/** The giant snowball: a sphere on the hill with weight, grip and its own drive. */
export class Ball {
  readonly pos = new THREE.Vector3();
  readonly prev = new THREE.Vector3();
  readonly vel = new THREE.Vector3();
  readonly normal = new THREE.Vector3(0, 1, 0);
  readonly contact = new THREE.Vector3();
  readonly across = new THREE.Vector3(1, 0, 0);
  readonly q = new THREE.Quaternion();
  readonly prevQ = new THREE.Quaternion();
  /** Radius now and what it is growing or shrinking to (m). */
  r: number = HUNT.size;
  size: number = HUNT.size;
  x = 0; z = 0;
  grounded = true;
  /** Seconds a hit still slows it. */
  slow = 0;
  throwWait = 0;
  steer = 0;
  landed = 0;
  /** Top speed of the avalanche monster it turns into (m/s), 0 while it is a ball. */
  wild = 0;
  private hopWait = 0;
  private jumpWas = false;
  private readonly ray: RAPIER_NS.Ray;
  constructor(private world: RAPIER_NS.World, R: typeof RAPIER_NS, private slope: TestSlope) {
    this.ray = new R.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });
  }
  get speed() { return this.vel.length(); }

  place(at: THREE.Vector3) {
    this.pos.copy(at);
    this.prev.copy(at);
    this.vel.set(0, 0, 0);
    this.normal.copy(UP);
    this.contact.copy(at);
    this.across.set(1, 0, 0);
    this.q.identity();
    this.prevQ.identity();
    this.r = this.size = HUNT.size;
    this.slow = this.throwWait = this.steer = this.hopWait = this.landed = this.wild = 0;
    this.grounded = true;
    this.jumpWas = true;
  }

  /** Snow won or lost. */
  feed(metres: number) { this.size = clamp(this.size + metres, HUNT.least, HUNT.most); }

  step(dt: number, i: RideInput, held: boolean) {
    this.prev.copy(this.pos);
    this.prevQ.copy(this.q);
    this.landed = 0;
    this.slow = Math.max(0, this.slow - dt);
    this.throwWait = Math.max(0, this.throwWait - dt);
    this.hopWait = Math.max(0, this.hopWait - dt);
    this.r += (this.size - this.r) * (1 - Math.exp(-5 * dt));
    const v = this.vel, o = this.ray.origin, d = this.ray.dir;
    o.x = this.pos.x; o.y = this.pos.y; o.z = this.pos.z;
    d.x = 0; d.y = -1; d.z = 0;
    const hit = this.world.castRayAndGetNormal(this.ray, this.r + 3, true);
    const was = this.grounded;
    this.grounded = false;
    if (hit && hit.normal.y > 0.35) {
      const n = a.set(hit.normal.x, hit.normal.y, hit.normal.z), gap = hit.timeOfImpact * n.y - this.r, into = v.dot(n);
      if (!this.hopWait && gap < (was && into < 1.6 ? 0.3 : 0.04) && into < 3) {
        this.grounded = true;
        // The hill is made of flat pieces: lean from one to the next.
        this.normal.lerp(n, was ? 0.35 : 1).normalize();
        this.pos.addScaledVector(n, -(gap > 0 ? gap : Math.max(gap, -9 * dt - Math.max(0, -into) * dt)));
        if (!was && into < -3.5) this.landed = -into;
        v.addScaledVector(n, -into);
        this.contact.set(o.x, o.y - hit.timeOfImpact, o.z);
      }
    }
    if (held) { v.set(0, 0, 0); this.jumpWas = i.jump; return; }
    this.steer += (i.steer - this.steer) * (1 - Math.exp(-9 * dt));
    const sp = v.length();
    if (this.grounded) {
      const n = this.normal, top = (this.wild ? this.wild + i.tuck * 1.2 : HUNT.speed + (this.r - 1) * HUNT.heavy + i.tuck * HUNT.tuck) * (this.slow ? 0.55 : 1);
      // Gravity along the snow, the ball's own drive, and drag above its top speed.
      v.addScaledVector(b.copy(UP).multiplyScalar(-9.81).addScaledVector(n, 9.81 * n.y), dt);
      if (sp < 0.5) v.addScaledVector(b.set(0, 0, 1).addScaledVector(n, -n.z).normalize(), HUNT.drive * dt);
      const want = i.brake > 0.1 ? Math.max(5, sp - HUNT.brake * i.brake * 2) : top, now = v.length();
      const next = now < want ? Math.min(want, now + (this.wild ? 9 : HUNT.drive) * dt) : Math.max(want, now - (i.brake > 0.1 ? HUNT.brake : this.slow ? 9 : 5) * dt);
      if (now > 0.01) v.multiplyScalar(next / now);
      const grip = this.wild ? 1.1 : THREE.MathUtils.lerp(HUNT.grip[0], HUNT.grip[1], (this.r - HUNT.least) / (HUNT.most - HUNT.least));
      const rate = Math.min(HUNT.turn, (grip * 9.81) / Math.max(4, next)) * (i.brake > 0.1 ? 1.5 : i.tuck > 0.5 ? 0.75 : 1);
      v.applyAxisAngle(n, -this.steer * rate * dt);
      if (!this.wild && this.slope.powder.sample(this.contact, 1.2)) this.feed(HUNT.gather * Math.max(0, this.slope.powder.depth - 0.07) * next * dt);
      if (i.jump && !this.jumpWas) {
        v.addScaledVector(n, HUNT.hop);
        this.hopWait = 0.2;
        this.grounded = false;
      }
    } else {
      v.y -= 9.81 * dt;
      v.applyAxisAngle(UP, -this.steer * 0.35 * dt);
    }
    this.jumpWas = i.jump;
    // Walls of the world: bounce off anything steep, and off the banks at the sides.
    const flat = Math.hypot(v.x, v.z);
    if (flat > 2) {
      o.x = this.pos.x; o.y = this.pos.y; o.z = this.pos.z;
      d.x = v.x / flat; d.y = 0; d.z = v.z / flat;
      const wall = this.world.castRayAndGetNormal(this.ray, this.r + flat * dt, true);
      if (wall && wall.normal.y < 0.4) {
        const n = b.set(wall.normal.x, 0, wall.normal.z).normalize(), into = v.dot(n);
        if (into < 0) { v.addScaledVector(n, -1.5 * into); this.landed = Math.max(this.landed, -into); }
      }
    }
    if (Math.abs(this.pos.x) > 35 && this.pos.x * v.x > 0) v.x *= -0.4;
    this.pos.addScaledVector(v, dt);
    if (sp > 0.3) {
      const axis = this.across.crossVectors(this.normal, v).normalize();
      this.q.premultiply(q.setFromAxisAngle(axis, (sp / this.r) * dt)).normalize();
    }
  }
}

export class Hunt {
  /** Everyone on a board this run. The player is in it when they ride. */
  out: Runner[] = [];
  readonly me: Runner;
  readonly ball: Ball;
  readonly mesh: BallMesh;
  readonly monster: Monster;
  readonly lumps: Lumps;
  readonly pickups: Pickups;
  readonly shots: Shots;
  readonly sparks: Fireworks;
  readonly works: Works;
  readonly gondola: Gondola;
  /** The one who got the seat. */
  winner: Runner | null = null;
  /** The closing shot: where the camera stands and what it looks at. */
  film: { p: THREE.Vector3; t: THREE.Vector3 } | null = null;
  private readonly lens = { p: new THREE.Vector3(), t: new THREE.Vector3() };
  /** The avalanche's next power, and the wait for it. */
  power: Power = 'wall';
  private powerWait = 0;
  private ending = 0;
  private side = 0;
  private clock = 0;
  private readonly crew: Runner[] = [];
  role: Role = 'ball';
  /** The ball hunts, breaks open, and the avalanche comes. */
  phase: 'ball' | 'break' | 'slide' | 'end' = 'ball';
  count: number = HUNT.count;
  cracks = 0;
  caught = 0;
  over = false;
  ballWon = false;
  /** Runs won since the page opened. */
  readonly tally = { ball: 0, riders: 0 };
  /** 0..1 the monster coming up out of the snow, and its arms coming down. */
  private rise = 0;
  private slam = 0;
  private slamWait = 0;
  private calm = 0;
  private lit = false;
  private parked = true;
  private readonly face = new THREE.Quaternion();
  private readonly brain: RideInput = { steer: 0, tuck: 0, brake: 0, jump: false, grab: false, airX: 0, airY: 0 };
  private target: Runner | null = null;
  private brainWait = 0;
  private readonly toSlope: number[];

  constructor(scene: THREE.Scene, world: RAPIER_NS.World, R: typeof RAPIER_NS, private slope: TestSlope,
    private player: Rider, private spray: SnowSpray, private phone: boolean, private on: HuntEvents) {
    hillOnly(world, R);
    slope.frame.updateWorldMatrix(true, false);
    this.toSlope = new THREE.Matrix4().copy(slope.frame.matrixWorld).invert().elements;
    this.ball = new Ball(world, R, slope);
    this.mesh = new BallMesh(slope.snowTex.normal, HUNT.hits);
    scene.add(this.mesh);
    this.monster = new Monster(scene, slope, spray, phone, this.mesh.core);
    this.lumps = new Lumps(scene, this.mesh.core, 9);
    this.pickups = new Pickups(scene, (x, z) => this.snow(x, z, new THREE.Vector3()));
    this.shots = new Shots(scene, 9);
    this.sparks = new Fireworks(phone ? 260 : 600);
    scene.add(this.sparks);
    this.works = new Works(slope, this.mesh.core.material, 5);
    this.gondola = new Gondola(slope, scene);
    this.me = new Runner('You', player, null);
    scene.add(this.me.carried);
    // A phone draws one rider fewer.
    for (const spec of phone ? CREW.slice(0, 4) : CREW) {
      const rider = new Rider(scene, world, R);
      rider.rails = slope.rails;
      // No pipe riding: they go round the halfpipe.
      rider.kickers = slope.kickers;
      rider.solids = slope.solids;
      rider.looseFalls = true;
      rider.model.hype.seed = 11 + this.crew.length * 97;
      const depth = () => slope.powder.sample(rider.physicsPosition, 2) ? slope.powder.depth : 0;
      const soft = (bed: number) => THREE.MathUtils.smoothstep(bed, 0.02, 0.12);
      rider.sampleDepth = depth;
      rider.depthToSoftness = soft;
      rider.sampleSoftness = () => soft(depth());
      const r = new Runner(spec.name, rider, spec);
      scene.add(r.carried, r.mark);
      rider.onTrick = (t) => this.trick(r, t);
      this.crew.push(r);
    }
  }

  /** The computer riders' bodies: Hunter's own light mesh in different clothes. */
  async dress(renderer: THREE.WebGLRenderer) {
    const { loadAlpine } = await import('../rider/alpine');
    for (const r of this.crew) {
      const skin = await loadAlpine(r.rider.model, renderer, true);
      skin.setOutfit(r.spec!.outfit);
      skin.setHeadwear(r.spec!.hat);
      r.rider.model.setBoard(r.spec!.board);
      skin.ctx = r.rider;
      r.rider.skin = skin;
    }
  }

  get playing() { return this.count <= 0 && !this.over; }
  /** Metres from the player to the ball or the wave behind them. */
  get gap() { return this.me.z - (this.phase === 'ball' ? this.ball.z + this.ball.r : this.front(this.me.x)); }
  /** The player's next hit is a double. */
  get charge() { return this.role === 'rider' && this.me.charged && !this.me.stuck; }
  private front(x: number) { return this.ball.z + this.ball.r * 0.7 - Math.abs(x - this.ball.x) * SPREAD; }
  /** The snow's surface at a place on the slope. */
  private snow(x: number, z: number, out: THREE.Vector3) {
    const s = this.slope;
    s.powder.sample(s.slopeToWorld(x, 0, z), 30);
    return out.copy(s.slopeToWorld(x, s.powder.rise, z));
  }

  /** On the menu everything is put away, so Hunter stands there as usual. */
  park() {
    this.parked = true;
    this.mesh.visible = this.me.carried.visible = false;
    this.monster.hide();
    this.pickups.show(false);
    this.shots.clear();
    this.lumps.clear();
    this.sparks.stop();
    this.works.clear();
    this.film = null;
    this.player.carry(false);
    for (const r of this.crew) { r.rider.despawn(); r.carried.visible = r.mark.visible = false; }
  }

  /** Everyone back to the top. The player's rider has just been put on the start line. */
  reset() {
    this.parked = false;
    this.count = HUNT.count;
    this.phase = 'ball';
    this.lit = this.over = this.ballWon = false;
    this.caught = this.cracks = this.brainWait = this.rise = this.slam = this.slamWait = this.calm = 0;
    this.target = this.winner = null;
    this.power = 'wall';
    this.powerWait = this.ending = this.side = 0;
    this.gondola.go(0);
    this.mesh.crack(0);
    this.monster.hide();
    this.pickups.show(true);
    this.shots.clear();
    this.lumps.clear();
    this.sparks.stop();
    this.works.clear();
    this.film = null;
    const riding = this.role === 'rider';
    // The player takes the first computer rider's place.
    const swap = riding ? this.crew[0] : null;
    this.out = this.crew.filter((r) => r !== swap);
    if (riding) this.out.unshift(this.me);
    if (swap) swap.rider.despawn();
    for (const r of [this.me, ...this.crew]) {
      r.stuck = r.done = r.hold = r.aired = r.charged = false;
      r.weapon = r.holds = r.by = null;
      r.carried.visible = r.mark.visible = false;
      r.safe = r.wait = r.held = r.lunge = r.juke = r.jukeLeft = r.still = r.wander = r.spin = r.flip = r.grabs = r.hits = 0;
      r.think = Math.random();
      r.aim = 0.5 + Math.random();
      r.quick = Math.random() * 1.6 - 0.8;
      r.hop = 2 + Math.random() * 3;
      if (r === swap || (r === this.me && !riding)) continue;
      r.rider.spawn(this.slope.slopeToWorld(r.spec ? r.spec.x : swap!.spec!.x, 1, 27 + (r.spec ? (this.crew.indexOf(r) % 3) * 2.5 : 0)), 0);
      r.rider.waiting = true;
      r.rider.capsule?.setCollisionGroups(0x0002fffd);
      this.read(r);
    }
    this.ball.place(this.slope.slopeToWorld(0, HUNT.size + 0.1, 5));
    this.mesh.visible = true;
    if (!riding) {
      // Hunter is in there somewhere.
      this.player.carry(true);
      this.player.carrySize = this.ball.r;
      this.seat(this.me, a.set(0.86, 0.5, 0));
    }
    this.follow();
    this.follow();
  }

  private place(p: THREE.Vector3, out: { x: number; z: number }) {
    const m = this.toSlope;
    out.x = m[0] * p.x + m[4] * p.y + m[8] * p.z + m[12];
    out.z = m[2] * p.x + m[6] * p.y + m[10] * p.z + m[14];
  }
  private read(r: Runner) {
    const m = this.toSlope, v = r.rider.velocity;
    this.place(r.rider.physicsPosition, r);
    r.vx = v.x;
    r.vz = m[2] * v.x + m[6] * v.y + m[10] * v.z;
  }

  // ------------------------------------------------------------------ steps

  before(dt: number, live: boolean, input: RideInput) {
    if (this.parked) return;
    if (live && this.count > 0) {
      const was = Math.ceil(this.count / 0.8);
      this.count -= dt;
      if (!this.lit || Math.ceil(this.count / 0.8) < was) this.on.sound(this.count > 0 ? 'beat' : 'go');
      this.lit = true;
      if (this.count <= 0) {
        this.on.say(ROLES[this.role].does, true);
        this.launch();
      }
    }
    const held = this.count > 0;
    for (const r of this.out) {
      r.rider.waiting = held;
      if (!r.spec) continue;
      if (!held && !r.stuck) this.drive(r, dt);
      r.rider.prePhysics(r.input, dt);
    }
    if (this.role === 'ball') {
      const i = this.brain;
      i.steer = input.steer; i.tuck = input.tuck; i.brake = input.brake; i.jump = input.jump;
    } else this.think(dt, input);
    if (this.over || this.ball.z > this.slope.finishZ) { this.brain.brake = 1; this.brain.tuck = 0; this.brain.jump = false; }
    if (this.phase === 'slide' || this.phase === 'end') {
      // It has no brakes. Holding back is not in its nature, and jump brings its arms down.
      this.brain.brake = this.over ? 1 : 0;
      if (this.brain.jump && !this.slamWait && this.phase === 'slide' && !this.over) this.pounce();
      this.brain.jump = false;
      this.ball.wild = HUNT.chase + (this.slam > 0 ? 6 : 0) + this.hunger();
      // The film is running: nobody else gets to keep their board.
      if (this.phase === 'end') this.ball.wild = clamp((this.slope.finishZ + 2 - this.ball.z) / Math.max(0.6, 3.4 - this.ending), 28, 170);
    }
    if (this.phase === 'end') this.sweep(dt);
    else this.ball.step(dt, this.brain, held || this.phase === 'break');
  }

  /** While the film runs the avalanche clears the hill, straight down to the finish, and stops there to roar. */
  private sweep(dt: number) {
    const ball = this.ball, far = this.slope.finishZ + 1.5;
    ball.prev.copy(ball.pos);
    ball.prevQ.copy(ball.q);
    ball.landed = 0;
    this.place(a.copy(ball.pos).addScaledVector(UP, -ball.r), at);
    const z = Math.min(far, at.z + ball.wild * dt), stop = z >= far;
    this.snow(at.x * Math.exp(-0.9 * dt), z, ball.pos).addScaledVector(UP, ball.r);
    ball.contact.copy(ball.pos).addScaledVector(UP, -ball.r);
    ball.vel.copy(this.slope.downhill).multiplyScalar(stop ? 0.01 : ball.wild);
  }

  /** It never loses touch: faster while the nearest rider is well clear, and while the leader is far down the hill. */
  private hunger() {
    let near = 1e3, far = 0;
    for (const r of this.out) if (!r.stuck && !r.done) { const d = r.z - this.front(r.x); near = Math.min(near, d); far = Math.max(far, d); }
    return near > 900 ? 0 : clamp((near - 16) * 0.12, -0.6, 2.5) + clamp((far - 18) * 0.05, 0, 2.5);
  }
  private pounce() {
    this.slam = 0.75;
    this.slamWait = 3;
    this.on.sound('roar');
    this.on.shake(0.3);
  }

  /** Off the line with some speed, so the chase is on from the first second. */
  private launch() {
    const down = this.slope.downhill;
    this.ball.vel.copy(down).multiplyScalar(HUNT.start[1]);
    for (const r of this.out) r.rider.rigidBody?.setLinvel(a.copy(down).multiplyScalar(HUNT.start[0]), true);
  }

  after(dt: number) {
    if (this.parked) return;
    const ball = this.ball;
    this.place(ball.pos, ball);
    if (ball.landed > 4) {
      this.spray.emit(this.phone ? 20 : 70, ball.contact, UP, 4, 0.8, ball.vel);
      if (this.role === 'ball') { this.on.sound('hit', Math.min(1, ball.landed / 14)); this.on.shake(Math.min(0.4, ball.landed * 0.02)); }
    }
    for (const r of this.out) {
      r.wait = Math.max(0, r.wait - dt);
      r.lunge = Math.max(0, r.lunge - dt);
      if (r.stuck) { r.x = ball.x; r.z = ball.z; continue; }
      if (r.spec) r.rider.postPhysics();
      this.read(r);
      r.safe = Math.max(0, r.safe - dt);
      if (!r.done && r.z >= this.slope.finishZ) {
        r.done = true;
        if (r === this.me && this.phase === 'ball') this.on.say('The gondola stays shut while the ball is whole!', false);
      }
    }
    this.clock += dt;
    if (this.playing && (this.phase === 'break' || this.phase === 'slide')) {
      const first = this.out.find((r) => r.done && !r.stuck);
      if (first) this.board(first);
    }
    this.slam = Math.max(0, this.slam - dt);
    this.slamWait = Math.max(0, this.slamWait - dt);
    if (this.phase === 'break') this.breaking(dt);
    this.follow();
    if (!this.playing) return;
    this.pickups.step(dt);
    if (this.phase !== 'break') {
      this.catches();
      this.arms(dt);
    }
    this.collect();
    this.powerWait = Math.max(0, this.powerWait - dt);
    this.works.step(dt, (w) => {
      this.on.sound(w.kind === 'gap' ? 'warn' : 'hit');
      this.on.shake(0.2);
      this.spray.emit(this.phone ? 30 : 110, this.slope.slopeToWorld(w.x, w.y + 0.5, w.z), UP, w.kind === 'slab' ? 9 : 6, 0.9);
    });
    this.obstacles();
    this.flyShots(dt);
    this.flyLumps(dt);
    this.caught = 0;
    let left = 0;
    for (const r of this.out) { if (r.stuck) this.caught++; else if (!r.done) left++; }
    if (this.phase === 'end') { if ((this.ending += dt) > (this.winner ? HUNT.film : 1.8)) this.finish(); }
    else if (this.phase === 'ball' && !left) this.finish();
    else if (this.phase === 'ball' && ball.z > HUNT.gives) this.burst(null);
    else if (this.phase === 'slide' && !left) { this.phase = 'end'; this.on.say(this.role === 'ball' ? 'You ate every last one of them!' : 'Nobody got away', this.role === 'ball'); this.on.sound('roar'); }
  }

  private finish() {
    this.over = true;
    // Nobody on the gondola: the snow has won.
    this.ballWon = !this.winner;
    this.tally[this.ballWon ? 'ball' : 'riders']++;
  }
  /** Did the player win? */
  get won() { return this.role === 'ball' ? this.ballWon : this.winner === this.me; }

  /** First to the bottom takes the seat, and the door shuts. */
  private board(r: Runner) {
    this.phase = 'end';
    this.winner = r;
    this.ending = 0;
    this.letGo(r.by);
    r.weapon = null;
    r.rider.carry(true);
    this.film = this.lens;
    this.on.sound('reward');
    this.on.say(r === this.me ? 'You got the seat! Bye, everyone' : this.role === 'ball' ? `${r.name} got away on the gondola` : `${r.name} took the only seat!`, r === this.me);
  }

  /** What the avalanche has done to the hill, for whoever rides into it. */
  private obstacles() {
    const s = this.slope;
    for (const w of this.works.all) {
      if (!w.live || w.age < Works.warn) continue;
      const size = POWER[w.kind], landing = w.age < Works.warn + 0.1;
      for (const r of this.out) {
        if (r.stuck || r.done || w.hit.includes(r) || Math.abs(r.x - w.x) > size.half || Math.abs(r.z - w.z) > size.long + (landing ? 0.6 : 0.1)) continue;
        const rider = r.rider;
        if (w.kind === 'gap' ? !rider.grounded : s.powder.sample(rider.physicsPosition, 30) && -s.powder.rise > 0.87 + size.high * 0.6) continue;
        w.hit.push(r);
        if (!rider.knock(a.copy(rider.velocity).multiplyScalar(w.kind === 'gap' ? -0.75 : -0.6).addScaledVector(UP, w.kind === 'gap' ? 1 : 3.5), 11, w.kind)) continue;
        r.weapon = null;
        this.spray.emit(this.phone ? 20 : 60, rider.physicsPosition, UP, 5, 0.8);
        const what = w.kind === 'wall' ? 'hit your wall' : w.kind === 'gap' ? 'fell in the gap' : 'got slabbed';
        if (r === this.me) { this.on.say(w.kind === 'wall' ? 'Into the wall!' : w.kind === 'gap' ? 'Down the gap!' : 'Flattened by a slab!', false); this.on.shake(0.5); }
        else if (this.role === 'ball') { this.on.say(`${r.name} ${what}!`, true); this.on.sound('gain'); }
      }
    }
  }

  /** The avalanche reshapes the hill: in front of whoever is most in its lane. */
  private conjure(r: Runner | null) {
    if (this.powerWait > 0 || this.phase !== 'slide') return false;
    const ball = this.ball;
    if (!r) {
      let best = 1e9;
      for (const o of this.out) {
        if (o.stuck || o.done) continue;
        const cost = Math.abs(o.x - ball.x) * 2 + (o.z - ball.z);
        if (cost < best) { best = cost; r = o; }
      }
    }
    const ahead = Works.warn + 0.45, x = r ? r.x + r.vx * ahead * 0.8 : ball.x, z = r ? r.z + Math.max(8, r.vz) * ahead : ball.z + 40;
    if (z > this.slope.finishZ - 7) return false;
    this.works.add(this.power, clamp(x, -29, 29), z);
    this.power = this.power === 'wall' ? 'gap' : this.power === 'gap' ? 'slab' : 'wall';
    this.powerWait = HUNT.powerWait;
    return true;
  }

  /** Whoever is on or in the ball goes where it goes. */
  private follow() {
    const b = this.ball;
    const move = (r: Runner) => {
      r.rider.carrySize = b.r;
      r.rider.carryLift = 6.4 * this.rise;
      r.rider.carryTo(b.pos, b.vel, b.normal, b.contact, b.grounded);
    };
    if (this.role === 'ball') move(this.me);
    for (const r of this.out) if (r.stuck) move(r);
    if (this.winner) { const c = this.gondola.cabin.position; this.winner.rider.carryTo(c, STILL, UP, c, false); }
  }

  private catches() {
    const ball = this.ball, wild = this.phase !== 'ball';
    for (const r of this.out) {
      if (r === this.winner || r.stuck || (r.done && this.phase !== 'end')) continue;
      if (r.safe > 0) continue;
      if (wild ? r.z > this.front(r.x) + (this.phase === 'end' && ball.z > this.slope.finishZ - 12 ? 300 : 0) : ball.pos.distanceToSquared(r.rider.physicsPosition) > (ball.r + 0.55) ** 2) continue;
      this.stick(r);
    }
  }
  /** Out of the snow from the waist, facing out. */
  private seat(r: Runner, dir: THREE.Vector3) {
    r.dir.copy(dir).normalize();
    r.turn.setFromUnitVectors(UP, r.dir).multiply(q.setFromAxisAngle(UP, Math.random() * 6.28));
  }
  private stick(r: Runner) {
    const ball = this.ball, wild = this.phase !== 'ball';
    if (wild) a.set(Math.random() - 0.5, 0.5 + Math.random() * 0.3, -0.5 * Math.random());
    else {
      a.subVectors(r.rider.physicsPosition, ball.pos);
      if (a.lengthSq() < 0.01) a.set(0, 1, 0);
      a.normalize().applyQuaternion(q.copy(ball.q).invert());
    }
    a.normalize();
    // Spread them out: slide round to the emptiest side nearby.
    for (let k = 0; k < 8; k++) for (const o of this.out) if (o !== r && o.stuck && o.dir.dot(a) > 0.6) a.addScaledVector(o.dir, -0.4).normalize();
    this.seat(r, a);
    const by = r.by;
    this.letGo(by);
    r.stuck = true;
    r.weapon = r.holds = null;
    r.charged = false;
    r.wait = 0.6;
    r.rider.carry(true);
    if (!wild) ball.feed(HUNT.caught);
    this.spray.emit(this.phone ? 20 : 70, r.rider.physicsPosition, UP, 5, 0.8, ball.vel);
    const n = this.out.filter((o) => o.stuck).length;
    if (by) by.grabs++;
    if (r === this.me) this.on.say(wild ? 'The avalanche ate you!' : 'You are part of it now. Grab your friends!', false);
    else if (by === this.me) this.on.say(`You pulled ${r.name} in!`, true);
    else this.on.say(this.role === 'ball' ? `Got ${r.name}! ${n} of ${this.out.length}` : `${r.name} got ${wild ? 'eaten' : 'caught'}`, this.role === 'ball');
    if (this.role === 'ball' || r === this.me) { this.on.sound('gain', n); this.on.sound('hit', 0.8); this.on.shake(0.25); }
  }

  /** Off the ball again, thrown up and to one side. */
  private free(r: Runner, side: number, up: number) {
    const ball = this.ball;
    this.letGo(r);
    r.stuck = false;
    r.rider.reaching = 0;
    r.rider.carry(false, a.copy(ball.pos).addScaledVector(ball.across, side * (ball.r + 1.1)).addScaledVector(UP, 0.8),
      b.copy(this.slope.downhill).multiplyScalar(Math.max(14, ball.speed)).addScaledVector(ball.across, side * 4).addScaledVector(UP, up));
    r.rider.capsule?.setCollisionGroups(0x0002fffd);
    this.read(r);
    r.safe = HUNT.safe;
  }

  /** Caught riders grab at whoever comes near and haul them in. */
  private arms(dt: number) {
    const ball = this.ball;
    for (const o of this.out) {
      if (!o.stuck) continue;
      const v = o.holds;
      if (v) {
        const pos = v.rider.physicsPosition, d = pos.distanceTo(ball.pos);
        // A jump shakes them off, and so does getting well clear.
        const off = v.rider.state === 'air' && v.rider.airTime > 0.12 || d > ball.r + HUNT.lunge + 1.6 || (o.held += dt) > HUNT.hold;
        if (v.stuck || v.done || off) {
          if (off && !v.stuck) {
            if (v === this.me) this.on.say('Shook them off!', true);
            else if (o === this.me) this.on.say(`${v.name} got loose`, false);
          }
          this.letGo(o);
          continue;
        }
        const body = v.rider.rigidBody!, u = body.linvel(), k = 1 - Math.exp(-2.4 * dt);
        a.subVectors(ball.pos, pos).multiplyScalar(1 / d);
        b.set(u.x, u.y, u.z).lerp(ball.vel, k).addScaledVector(a, HUNT.pull * dt);
        body.setLinvel(b, true);
        continue;
      }
      if (o.wait > 0) continue;
      const mine = o === this.me, reach = ball.r + (mine ? HUNT.lunge : HUNT.arms);
      if (mine ? o.lunge <= 0 : Math.random() > dt * 5) continue;
      for (const r of this.out) {
        if (r.stuck || r.done || r.by || r.safe > 0 || r.rider.state === 'air' || r.rider.physicsPosition.distanceToSquared(ball.pos) > reach * reach) continue;
        o.holds = r;
        r.by = o;
        o.held = o.lunge = 0;
        if (r === this.me) { this.on.say(`${o.name} has your leg! Jump!`, false); this.on.sound('warn'); }
        else if (mine) this.on.say(`You grabbed ${r.name}!`, true);
        else if (this.role === 'ball') this.on.say(`${o.name} grabbed ${r.name}!`, true);
        break;
      }
    }
  }
  private letGo(o: Runner | null) {
    if (!o?.holds) return;
    o.holds.by = null;
    o.holds = null;
    o.wait = HUNT.armWait;
  }

  // ----------------------------------------------------------- weapons

  private collect() {
    for (const p of this.pickups.all) {
      if (p.gone > 0) continue;
      for (const r of this.out) {
        if (r.stuck || r.done || r.weapon || r.rider.state === 'bail' || Math.abs(r.x - p.x) > HUNT.pick || Math.abs(r.z - p.z) > HUNT.pick || r.rider.physicsPosition.y - p.at.y > 4) continue;
        r.weapon = p.kind;
        setWeapon(r.carried, p.kind);
        this.pickups.take(p);
        r.aim = 0.8 + Math.random() * 1.8;
        if (r === this.me) { const late = this.phase !== 'ball', what = p.kind === 'rocket' ? 'Rocket! ' : p.kind === 'tnt' ? 'TNT! ' : 'Boxing glove! ';
          this.on.say(what + (p.kind === 'rocket' ? (late ? 'Take out whoever is ahead' : 'Fire it at the ball') : late ? 'Drop it on whoever follows' : 'Drop it in the ball\'s way'), true); this.on.sound('gain'); }
        break;
      }
    }
  }

  /** Rockets go for the ball, traps stay where they are dropped. */
  private fire(r: Runner) {
    const kind = r.weapon;
    if (!kind || r.stuck || r.done || r.rider.state === 'bail') return false;
    const power = r.charged ? 2 : 1, ball = this.ball;
    if (kind === 'rocket') {
      const p = this.shots.add(kind, a.copy(r.rider.physicsPosition).addScaledVector(UP, 1.1), 3.4, power, r);
      // Once the ball is gone it is everyone for themselves: whoever is in front gets it.
      p.prey = this.phase === 'ball' ? null : this.rival(r);
      p.vel.subVectors(p.prey ? (p.prey as Runner).rider.physicsPosition : ball.pos, p.pos).normalize().multiplyScalar(30).addScaledVector(UP, 5);
    } else {
      const x = clamp(r.x - r.vx * 0.1, -33, 33), z = r.z - 1.8, p = this.shots.add(kind, this.snow(x, z, a), 20, power, r);
      p.x = x;
      p.z = z;
    }
    r.weapon = null;
    r.charged = false;
    r.aim = 1;
    this.spray.emit(this.phone ? 8 : 24, r.rider.contact, UP, 3, 0.7, r.rider.velocity);
    if (r === this.me) this.on.sound('use');
    return true;
  }

  /** The nearest rider in front, for a shove in the back. */
  private rival(r: Runner) {
    let best: Runner | null = null, near = 48;
    for (const o of this.out) if (o !== r && !o.stuck && !o.done && o.z > r.z + 2 && o.z - r.z < near) { near = o.z - r.z; best = o; }
    return best;
  }
  /** One rider's weapon hits another. */
  private backstab(p: Shot, r: Runner) {
    const by = p.by as Runner;
    this.sparks.burst(a.copy(r.rider.physicsPosition), this.phone ? 30 : 90, p.kind === 'tnt' ? 0 : 1, 12);
    this.on.sound(p.kind === 'glove' ? 'hit' : 'blast', 0.5);
    r.rider.knock(b.copy(r.rider.velocity).multiplyScalar(-0.45).addScaledVector(UP, 5 + p.power * 1.5), 10, p.kind);
    r.weapon = null;
    by.hits++;
    if (p.kind === 'glove') { p.sprung = 0.001; p.life = 2; } else this.shots.end(p);
    if (r === this.me) this.on.say(`${by.name}'s ${NOUN[p.kind]} got you!`, false);
    else if (by === this.me) this.on.say(`You took ${r.name} out!`, true);
    else if (this.role === 'ball') this.on.say(`${by.name} took ${r.name} out!`, true);
  }

  private flyShots(dt: number) {
    const ball = this.ball, wild = this.phase !== 'ball';
    for (const p of this.shots.all) {
      if (p.life <= 0) continue;
      p.life -= dt;
      p.age += dt;
      p.prev.copy(p.pos);
      if (p.sprung > 0) { if (p.sprung > 0.8) this.shots.end(p); continue; }
      const prey = p.prey as Runner | null;
      if (this.phase === 'end' || (prey && (prey.stuck || prey.done)) || (this.phase === 'break' && !prey && p.kind === 'rocket')) { this.shots.end(p); continue; }
      if (wild && p.kind !== 'rocket' && p.age > 0.6) {
        const r = this.out.find((o) => o !== p.by && !o.stuck && !o.done && o.rider.grounded && Math.abs(o.x - p.x) < 1.7 && Math.abs(o.z - p.z) < 1.2);
        if (r) { this.backstab(p, r); continue; }
      }
      if (p.kind === 'rocket') {
        // It leans toward the ball, but a hop or a hard turn at the end can still beat it.
        const sp = Math.min(40, p.vel.length() + 14 * dt), want = a.subVectors(prey ? prey.rider.physicsPosition : ball.pos, p.pos).normalize(), now = b.copy(p.vel).normalize();
        const turn = Math.acos(clamp(want.dot(now), -1, 1));
        if (turn > 0.001) now.lerp(want, Math.min(1, (HUNT.follow * dt) / turn)).normalize();
        p.vel.copy(now).multiplyScalar(sp);
        p.pos.addScaledVector(p.vel, dt);
        if (this.slope.powder.sample(p.pos, 6) && this.slope.powder.rise > -0.6) p.pos.y += this.slope.powder.rise + 0.6;
        if (prey) { if (p.pos.distanceToSquared(prey.rider.physicsPosition) < 1.7) { this.backstab(p, prey); continue; } }
        else if (p.pos.distanceToSquared(ball.pos) < (ball.r + 0.75) ** 2) { this.hurt(p); continue; }
        if (p.life <= 0) { this.sparks.burst(p.pos, this.phone ? 12 : 30, 1, 7); this.shots.end(p); }
        continue;
      }
      if (p.life <= 0) { this.shots.end(p); continue; }
      const reach = ball.r * 0.85 + (p.kind === 'tnt' ? HUNT.tnt : HUNT.glove);
      if (this.phase === 'break') continue;
      const near = wild ? p.z < this.front(p.x) + 1 : Math.abs(p.x - ball.x) < reach && Math.abs(p.z - ball.z) < reach && ball.pos.y - ball.r - p.pos.y < 1.1;
      if (p.age > 0.35 && near) this.hurt(p);
      else if (p.z < ball.z - 12) this.shots.end(p);
    }
  }

  /** A hit on the ball, or on the monster it became. */
  private hurt(p: Shot) {
    const ball = this.ball, by = p.by as Runner, mine = by === this.me, big = p.power > 1, wild = this.phase === 'slide';
    a.copy(p.kind === 'rocket' ? p.pos : ball.pos).addScaledVector(UP, 0.4);
    if (p.kind !== 'glove') this.sparks.burst(a, (this.phone ? 45 : 130) * (big ? 1.5 : 1), p.kind === 'tnt' ? 0 : 1, big ? 19 : 14);
    this.spray.emit(this.phone ? 40 : 160, a, UP, 8, 0.9, ball.vel);
    this.on.sound(p.kind === 'glove' ? 'hit' : 'blast');
    this.on.shake(clamp(0.7 - Math.abs(this.gap) * (this.role === 'ball' ? 0 : 0.012), 0.08, 0.7));
    if (p.kind === 'glove') { p.sprung = 0.001; p.life = 2; } else this.shots.end(p);
    by.hits++;
    if (wild) {
      ball.slow = Math.max(ball.slow, big ? 1.6 : 0.9);
      this.on.say(mine ? 'That slowed it down!' : `${by.name}'s ${NOUN[p.kind]} slowed ${this.role === 'ball' ? 'you' : 'it'}`, this.role !== 'ball');
      return;
    }
    this.cracks = Math.min(HUNT.hits, this.cracks + p.power);
    this.mesh.crack(this.cracks);
    ball.slow = Math.max(ball.slow, 0.5);
    if (p.kind === 'glove') {
      // Punched up into the air and back the way it came.
      ball.vel.multiplyScalar(0.15).addScaledVector(UP, 9);
      ball.pos.y += 0.3;
    } else ball.vel.multiplyScalar(p.kind === 'tnt' ? 0.35 : 0.6);
    // Chips fly, and a charged hit shakes a friend loose.
    for (let i = 0; i < 3; i++) this.lumps.throw(a.copy(ball.pos).addScaledVector(UP, ball.r * 0.5), b.set((Math.random() - 0.5) * 14, 5 + Math.random() * 5, (Math.random() - 0.5) * 9).add(ball.vel), true);
    if (this.cracks >= HUNT.hits) return this.burst(by);
    const friend = big ? this.out.find((r) => r.stuck) : null;
    if (friend) { this.free(friend, Math.random() < 0.5 ? -1 : 1, 6); ball.feed(-HUNT.caught); }
    this.on.say(friend ? `${mine ? 'You' : by.name} blew ${friend === this.me ? 'you' : friend.name} loose!` : mine ? (big ? 'Double hit! It is cracking' : 'Hit! It is cracking') : `${by.name}'s ${NOUN[p.kind]} hit ${this.role === 'ball' ? 'you' : 'it'}`, this.role !== 'ball');
  }

  /** Cracked right through: everyone in it flies out, and the mountain wakes up. With nobody to thank, they stay in. */
  private burst(by: Runner | null) {
    const ball = this.ball;
    this.phase = 'break';
    this.calm = HUNT.calm;
    this.mesh.visible = false;
    let side = 1;
    for (const r of this.out) {
      this.letGo(r);
      if (r.stuck && by) this.free(r, side = -side, 8 + Math.random() * 3);
    }
    for (let i = 0; i < 9; i++) this.lumps.throw(a.copy(ball.pos).addScaledVector(UP, 0.6), b.set(Math.cos(i * 0.7) * 11, 7 + Math.random() * 8, Math.sin(i * 0.7) * 11), true);
    this.sparks.burst(ball.pos, this.phone ? 90 : 260, 4, 22);
    this.spray.emit(this.phone ? 90 : 400, ball.pos, UP, 12, 0.9);
    ball.vel.set(0, 0, 0);
    this.on.sound('blast');
    this.on.sound('roar');
    this.on.shake(0.8);
    if (!by) this.on.say(this.role === 'ball' ? 'The hill gives way. Now you are the avalanche!' : 'The hill gives way! AVALANCHE! Go go go!', this.role === 'ball');
    else this.on.say(this.role === 'ball' ? 'They cracked you. Now you are the avalanche!' : by === this.me ? 'You cracked it! AVALANCHE! Go go go!' : 'It cracked! AVALANCHE! Go go go!', true);
  }
  private breaking(dt: number) {
    const ball = this.ball, was = this.calm;
    this.calm -= dt;
    if (was > HUNT.calm - 0.9 && this.calm <= HUNT.calm - 0.9) {
      // It comes up out of the snow behind the last of them.
      let last = ball.z;
      for (const r of this.out) if (!r.done && !r.stuck) last = Math.min(last, r.z);
      const z = Math.max(4, last - HUNT.lead);
      ball.place(this.snow(clamp(ball.x, -20, 20), z, a).addScaledVector(UP, HUNT.monster));
      ball.r = ball.size = HUNT.monster;
      ball.wild = HUNT.chase;
      this.place(ball.pos, ball);
      this.face.setFromUnitVectors(b.set(0, 0, 1), a.copy(this.slope.downhill).setY(0).normalize());
      if (this.role === 'ball') this.seat(this.me, a.set(0.1, 0.9, -0.45));
      this.follow();
    }
    if (this.calm < HUNT.calm - 0.9) this.rise = Math.min(1, this.rise + dt / 0.9);
    if (this.calm > 0) return;
    this.phase = 'slide';
    this.rise = 1;
    ball.vel.copy(this.slope.downhill).multiplyScalar(18);
    this.on.sound('roar');
  }

  /** Throws a lump of the ball at whoever is most in front of it. */
  private throw() {
    const ball = this.ball;
    if (ball.throwWait > 0 || ball.size <= HUNT.least + 0.02) return false;
    let best: Runner | null = null, bestScore = 0.8;
    const sp = Math.max(1, Math.hypot(ball.vel.x, ball.vel.z));
    for (const r of this.out) {
      if (r.stuck || r.done || r.rider.state === 'bail') continue;
      const d = a.subVectors(r.rider.physicsPosition, ball.pos), len = Math.hypot(d.x, d.z);
      if (len > HUNT.range || len < 1) continue;
      const score = (d.x * ball.vel.x + d.z * ball.vel.z) / (len * sp) - len * 0.002;
      if (score > bestScore) { bestScore = score; best = r; }
    }
    const from = a.copy(ball.pos).addScaledVector(UP, ball.r * 0.75);
    if (best) {
      const t = clamp(from.distanceTo(best.rider.physicsPosition) / 21, 0.25, 1.9);
      b.subVectors(best.rider.physicsPosition, from).multiplyScalar(1 / t).add(best.rider.velocity);
      b.y += 0.5 * 9.81 * t;
    } else b.copy(ball.vel).multiplyScalar(1.7).addScaledVector(UP, 4);
    this.lumps.throw(from, b).prey = best;
    ball.throwWait = HUNT.throwWait;
    ball.feed(-HUNT.lump);
    return true;
  }

  private flyLumps(dt: number) {
    for (const l of this.lumps.all) {
      if (l.life <= 0) continue;
      l.life -= dt;
      l.prev.copy(l.pos);
      l.vel.y -= 9.81 * dt;
      const prey = l.prey as Runner | null;
      if (prey && !prey.stuck) {
        // It bends a little toward who it was thrown at.
        const d = a.subVectors(prey.rider.physicsPosition, l.pos), left = Math.max(0.15, Math.hypot(d.x, d.z) / 21), k = 1 - Math.exp(-3 * dt), u = prey.rider.velocity;
        l.vel.x += (d.x / left + u.x - l.vel.x) * k;
        l.vel.z += (d.z / left + u.z - l.vel.z) * k;
      }
      l.pos.addScaledVector(l.vel, dt);
      let gone = l.life <= 0;
      if (!l.chip) for (const r of this.out) {
        if (r.stuck || r.done || r.rider.state === 'bail' || l.pos.distanceToSquared(r.rider.physicsPosition) > 1.35 ** 2) continue;
        if (r.rider.knock(b.copy(l.vel).multiplyScalar(0.06).addScaledVector(UP, 2), 8, 'Snowball')) {
          gone = true;
          r.weapon = null;
          if (r === this.me) this.on.say('Snowball to the back!', false);
          else if (this.role === 'ball') { this.on.say(`Knocked ${r.name} down`, true); this.on.sound('hit', 0.6); }
        }
      }
      if (!gone && this.slope.powder.sample(l.pos, 6) && this.slope.powder.rise > 0) gone = true;
      if (!gone) continue;
      this.spray.emit(this.phone ? 8 : 26, l.pos, UP, 3.5, 0.7, b.copy(l.vel).multiplyScalar(0.3));
      this.lumps.end(l);
    }
  }

  /** The one extra button: throw as the ball, use the weapon as a rider, grab when caught. */
  use() {
    if (!this.playing) return false;
    const r = this.me;
    if (this.role === 'ball') {
      if (this.phase !== 'ball') { const ok = this.conjure(null); if (ok) this.on.sound('use'); return ok; }
      const ok = this.throw();
      if (ok) this.on.sound('use');
      return ok;
    }
    if (!r.stuck) return this.fire(r);
    if (r.wait > 0 || r.holds) return false;
    r.lunge = 0.45;
    r.wait = 0;
    this.on.sound('use');
    return true;
  }
  /** 0 to 1: how ready that button is. */
  get ready() {
    const r = this.me;
    if (this.role === 'ball') return this.phase !== 'ball' ? (this.phase === 'slide' ? 1 - this.powerWait / HUNT.powerWait : 0) : this.ball.size <= HUNT.least + 0.02 ? 0 : 1 - this.ball.throwWait / HUNT.throwWait;
    return r.stuck ? (r.holds || r.wait > 0 ? 0 : 1) : r.weapon ? 1 : 0;
  }
  /** What the button does right now. */
  get button(): 'throw' | Power | 'grab' | Weapon | 'none' {
    return this.role === 'ball' ? (this.phase === 'ball' ? 'throw' : this.power) : this.me.stuck ? 'grab' : this.me.weapon ?? 'none';
  }

  /** A clean trick charges the rider's next hit. */
  trick(r: Runner, t: TrickResult) {
    if (!this.playing || r.done || r.stuck || r.charged || t.landing !== 'clean' || t.ground || (t.spinDeg < 170 && !t.flips && !t.grabs.length)) return;
    if (r === this.me && this.role === 'ball') return;
    r.charged = true;
    if (r === this.me) { this.on.say('Clean! Your next hit counts double', true); this.on.sound('gain', 2); }
  }

  // ----------------------------------------------------------- computer players

  /** The computer's snowball, when the player rides. */
  private think(dt: number, input: RideInput) {
    const i = this.brain, ball = this.ball, wild = this.phase === 'slide';
    i.tuck = i.brake = 0;
    i.jump = false;
    this.brainWait -= dt;
    const gone = (r: Runner | null) => !r || r.stuck || r.done || r.z < ball.z - 5;
    if (gone(this.target) || this.brainWait < 0) {
      this.brainWait = 2.5;
      let best = 1e9;
      this.target = null;
      for (const r of this.out) {
        if (gone(r) || r.safe > 0) continue;
        const cost = r.z - ball.z + Math.abs(r.x - ball.x) * 1.6 + (r.rider.state === 'bail' ? -15 : 0);
        if (cost < best) { best = cost; this.target = r; }
      }
    }
    const t = this.target, look = Math.max(7, ball.speed * 0.6);
    const ahead = t ? clamp((t.z - ball.z) / Math.max(4, ball.speed), 0, 1.2) : 0;
    let to = t ? t.x + t.vx * ahead * 0.7 : 0;
    const reach = t ? clamp(t.z - ball.z, look, 40) : look;
    if (!wild) for (const p of this.shots.all) {
      // Round the traps it sees in time, or over them. It does not see them all.
      if (p.life <= 0 || p.sprung || p.kind === 'rocket' || (Math.floor(p.x * 7) & 1) || p.z < ball.z || p.z - ball.z > 20 || Math.abs(p.x - ball.x) > ball.r + 2.5) continue;
      if (p.z - ball.z < ball.speed * 0.4) i.jump = Math.random() < 0.05;
      else to = p.x + (Math.sign(ball.x - p.x) || 1) * (ball.r + 4);
    }
    i.steer = clamp((Math.atan2(ball.vel.x, Math.max(1, ball.vel.z)) - Math.atan2(to - ball.x, reach)) * 3, -1, 1);
    if (t && t.z - ball.z > 18) i.tuck = 1;
    if (wild) {
      if (!this.powerWait && this.phase === 'slide' && Math.random() < dt * 0.7) this.conjure(!this.me.stuck && Math.random() < 0.45 ? this.me : null);
      i.jump = !!t && t.z - this.front(t.x) < 7 && Math.random() < dt * 1.5;
      return;
    }
    // Everyone is behind: let them come past.
    if (!t && this.playing) i.brake = 0.5;
    // Someone the player is stuck to can lean on the ball.
    if (this.me.stuck) i.steer = clamp(i.steer + input.steer * 0.8, -1, 1);
    if (t && this.playing && ball.size > 1.1 && t.z - ball.z > 9 && t.z - ball.z < 32 && Math.random() < dt * 0.3) this.throw();
  }

  private drive(r: Runner, dt: number) {
    const i = r.input, rider = r.rider, ball = this.ball, flee = this.phase !== 'ball';
    i.steer = i.tuck = i.brake = i.airX = i.airY = 0;
    i.grab = i.jump = i.curl = false;
    if (r.done) { i.brake = 0.8; return; }
    if (rider.state === 'air' || !rider.grounded && rider.state !== 'bail') return this.fly(r);
    r.aired = false;
    const speed = rider.speed, behind = r.z - ball.z, off = r.x - ball.x;
    r.think -= dt;
    r.jukeLeft -= dt;
    if (r.think <= 0) { r.think = 0.9 + Math.random() * 1.6; r.wander = (Math.random() - 0.5) * 7; }

    // Down their own part of the hill, round either side of the halfpipe.
    const z = r.z + Math.max(9, speed * 0.95), spec = r.spec!;
    let to = spec.x + r.wander;
    if (!r.weapon) {
      // The nearest weapon they can still turn for.
      let best = 60;
      for (const p of this.pickups.all) {
        const d = p.z - r.z;
        if (d < 3 || d > 48 || Math.abs(p.x - r.x) > d * 0.6) continue;
        const cost = d + Math.abs(p.x - r.x) * 1.5;
        if (cost < best) { best = cost; to = p.x; }
      }
    }
    if (z > 268 && z < 396) to = (r.x || spec.x) >= 0 ? 25 : -25;
    else if (z > 540) to = clamp(to, -8, 8) || 6;
    let leap = 1e3, pace = flee ? HUNT.flee + r.quick : HUNT.pace + clamp((26 - behind) * 0.12, -3.2, 2.2);

    if (flee) {
      // Straight down, but round whatever the avalanche puts in the way, if they see it in time.
      for (const w of this.works.all) {
        const d = w.z - r.z, half = POWER[w.kind].half + 1.2;
        if (!w.live || d < -1 || d > 26 || Math.abs(w.x - r.x) > half || (w.seen + this.out.indexOf(r) * 0.37) % 1 > 0.6) continue;
        if (Math.abs(w.x - r.x) > half * 0.35 && d > 8) to = w.x + Math.sign(r.x - w.x) * (half + 1);
        else if (w.kind !== 'slab') leap = d;
      }
    } else if (behind < -3 && ball.z < 565) {
      // The ball went by: get round it and back in front, where the bottom is.
      pace = HUNT.pass;
      if (behind > -30 && Math.abs(to - ball.x) < ball.r + 6) to = ball.x + (Math.sign(off) || 1) * (ball.r + 6);
      if (Math.abs(to) > 33) to = ball.x - Math.sign(to) * (ball.r + 6);
    } else if (behind > 0 && behind < 17 && Math.abs(off) < ball.r + 3.2) {
      // About to be rolled over: break to one side, late, and hold it.
      if (r.jukeLeft <= 0) {
        r.jukeLeft = 0.9 + Math.random() * 0.7;
        r.juke = Math.abs(off) > 0.7 ? Math.sign(off) : Math.random() < 0.5 ? -1 : 1;
        if (Math.abs(r.x + r.juke * 8) > 32) r.juke = -r.juke;
      }
      to = r.x + r.juke * 7;
    }
    const look = Math.max(9, speed * 0.95), lip = this.toLip(r);
    i.steer = clamp((Math.atan2(r.vx, Math.max(1, r.vz)) - Math.atan2(clamp(to, -33, 33) - r.x, look)) * 3.4, -1, 1);
    if (rider.state === 'bail') { i.jump = rider.wipeoutTime > 0.8; return; }
    i.tuck = speed < pace ? 1 : 0;
    if (speed < pace && this.playing && rider.snowContact) {
      const v = rider.rigidBody!.linvel(), k = 1 + (HUNT.push * dt) / Math.max(2, speed);
      v.x *= k; v.y *= k; v.z *= k;
      rider.rigidBody!.setLinvel(v, true);
    }
    i.brake = speed > pace + 1.5 ? clamp((speed - pace) * 0.12, 0, 0.8) : 0;
    if (speed < 3) { i.tuck = 1; i.steer *= 0.5; }

    // The bold ones pop off everything, the rest now and then. Held by an arm, anyone jumps.
    r.hop -= dt;
    if (r.by) i.jump = Math.random() > dt * 1.6;
    else if (leap < 20) i.jump = leap > speed * 0.3 && leap < speed * 0.85;
    else if (lip < 1e3) i.jump = lip < speed * 0.8 && lip > speed * 0.06;
    else if (!flee && r.hop < 0 && speed > 9 && Math.abs(i.steer) < 0.45) {
      i.jump = r.hop > -0.5;
      if (!i.jump) r.hop = (spec.bold ? 3 : 6) + Math.random() * 3;
    }
    if (r.weapon && this.playing && this.phase !== 'break' && (r.aim -= dt) < 0 && r.z > 40) {
      const near = flee ? r.z - this.front(r.x) : behind;
      if (r.weapon === 'rocket' ? Math.abs(near) > 7 && Math.abs(near) < 50 && Math.random() < dt * 0.8 : near > 6 && near < 42 && (flee || Math.abs(off) < 4) && Math.random() < dt * 2.2) this.fire(r);
    }

    r.still = speed < 1.2 ? r.still + dt : 0;
    if (r.still > 2.5) {
      r.still = 0;
      rider.spawn(this.slope.slopeToWorld(clamp(to, -30, 30), 2.5, r.z + 6), 0);
      rider.capsule?.setCollisionGroups(0x0002fffd);
    }
  }

  /** Metres to the lip of a kicker the rider is lined up with, or a big number. */
  private toLip(r: Runner) {
    for (const k of this.slope.kickers) {
      this.place(k.lip, lipAt);
      if (Math.abs(r.x - lipAt.x) < k.halfWidth && lipAt.z > r.z && lipAt.z - r.z < 30) return lipAt.z - r.z;
    }
    return 1e4;
  }

  /** In the air: pick a trick that fits the time there is, turn it, grab, and let go in time to land. */
  private fly(r: Runner) {
    const i = r.input, rider = r.rider, left = rider.airTimeLeft, bold = r.spec!.bold;
    if (!r.aired && rider.airTime > 0.08) {
      r.aired = true;
      const k = Math.random();
      r.flip = bold && left > 1.15 && k < 0.35 ? (k < 0.18 ? 1 : -1) : 0;
      r.spin = r.flip || (!bold && k < 0.6) ? 0 : left > 1.3 ? 2 : left > 0.55 ? 1 : 0;
      if (Math.random() < 0.5) r.spin = -r.spin;
      r.hold = left > 0.7 && Math.random() < 0.7;
      i.pick = (['indy', 'melon', 'nose', 'tail', 'stale'] as const)[Math.floor(Math.random() * 5)];
    }
    if (!r.aired) return;
    if (r.spin && left > 0.22 && Math.abs(rider['spinAccum']) + Math.abs(rider['spinVel']) * 0.12 < Math.abs(r.spin) * Math.PI) i.airX = Math.sign(r.spin);
    if (r.flip && left > 0.22 && Math.abs(rider['flipAccum']) + rider.flipRate * 0.12 < Math.PI * 2) i.airY = r.flip;
    i.grab = r.hold && left > 0.38 && rider.airTime > 0.16;
  }

  // ------------------------------------------------------------------ drawing

  /** `px`: pixels a metre covers one metre away. */
  draw(dt: number, alpha: number, eye: THREE.Vector3, px = 600) {
    if (this.parked) return;
    const ball = this.ball, g = this.mesh, wild = this.phase !== 'ball';
    g.position.lerpVectors(ball.prev, ball.pos, alpha);
    if (!wild) {
      g.quaternion.slerpQuaternions(ball.prevQ, ball.q, alpha);
      g.scale.setScalar(ball.r / 1.03);
      if (dt > 0 && ball.grounded && ball.speed > 3) {
        this.spray.emit(this.phone ? 2 : 5, ball.contact, UP, 2.5 + ball.r, 0.8, ball.vel);
        if (Math.abs(ball.steer) > 0.5) this.spray.emit(this.phone ? 2 : 6, ball.contact, a.copy(ball.across).multiplyScalar(-Math.sign(ball.steer)), 5, 0.7, ball.vel);
      }
    } else if (this.rise > 0) {
      // The monster keeps its face down the hill and leans into its turns.
      if (ball.speed > 3) this.face.slerp(q.setFromUnitVectors(b.set(0, 0, 1), a.copy(ball.vel).setY(0).normalize()), 1 - Math.exp(-6 * dt));
      g.quaternion.copy(this.face);
      const lunge = this.slam > 0 ? Math.sin(Math.min(1, (0.75 - this.slam) * 2.2) * Math.PI) : 0;
      this.place(g.position, at);
      this.monster.draw(dt, g.position, at.x, at.z, this.face, ball.r, this.rise, lunge);
    }
    this.works.draw(this.clock);
    this.lumps.draw(alpha);
    this.pickups.draw(dt);
    this.shots.draw(alpha, dt);
    for (const p of this.shots.all) if (p.life > 0 && p.kind === 'rocket' && dt > 0) this.sparks.trail(p.mesh.position, this.phone ? 1 : 3, p.power > 1 ? 3 : 0);
    this.sparks.step(dt, px);
    if (this.role === 'ball') {
      // Hunter goes under while the ball is in pieces.
      this.player.object.visible = this.phase !== 'break' || this.rise > 0;
      this.wear(this.me);
    }
    for (const r of this.out) {
      const rider = r.rider;
      if (r.spec) {
        rider.update(dt, alpha);
        if (!r.stuck && rider.grounded && rider.state === 'ride') {
          const drawn = rider.model.root.parent!.position;
          drawn.addScaledVector(rider.groundNormal, -0.045 * rider.compress);
          // Only the player cuts a trench, so the others ride on top of the loose snow.
          if (rider.snowContact) drawn.addScaledVector(this.slope.powder.up, this.slope.powder.at(rider.contact) * 0.85);
          if (dt > 0 && rider.snowContact && rider.speed > 4 && rider.renderPosition.distanceToSquared(eye) < 50 ** 2) {
            tailSpray(rider, this.spray, dt);
            if (Math.abs(rider.edge) * Math.min(1, rider.speed / 15) > 0.45 && Math.random() < 0.5) this.spray.emit(this.phone ? 1 : 3, rider.contact, a.copy(rider.across).multiplyScalar(rider.edge >= 0 ? 1 : -1), 3, 0.6);
          }
        }
      }
      // Whatever they have picked up rides over their head, so the ball can see who is dangerous.
      const c = r.carried;
      c.visible = !!r.weapon && !r.stuck;
      if (c.visible) {
        c.position.copy(rider.renderPosition).addScaledVector(UP, r.spec ? 1.25 : 1.05);
        c.scale.setScalar((r.weapon === 'rocket' ? 0.8 : 0.62) * (r.spec ? 1 : 0.6) * (r.charged ? 1.35 + Math.sin(performance.now() * 0.012) * 0.12 : 1));
        c.rotation.y = r.weapon === 'rocket' ? Math.atan2(rider.velocity.x, rider.velocity.z) : performance.now() * 0.002;
      }
      if (r.stuck) this.wear(r);
      const far = this.role === 'ball' && !r.stuck && r !== this.winner ? rider.renderPosition.distanceTo(eye) : 0;
      if (r.mark.visible = far > 14) {
        r.mark.position.copy(rider.renderPosition).addScaledVector(UP, 1.6 + far * 0.03 + (r.weapon ? 0.9 : 0));
        r.mark.scale.setScalar(far * 0.032);
      }
    }
    if (this.winner) this.depart();
  }

  /** The winner waves goodbye, and the camera drifts off with them. */
  private depart() {
    const r = this.winner!, t = this.ending, c = this.gondola.cabin, visual = r.rider.model.root.parent!, now = performance.now() * 0.001;
    this.gondola.go(t);
    r.rider.object.position.copy(c.position);
    visual.position.set(0, 0.08 - r.rider.model.root.position.y, 0);
    visual.quaternion.copy(c.quaternion).multiply(q.setFromAxisAngle(UP, -1.15));
    r.rider.reaching = 1;
    r.rider.model.palms[0].set(0.3, 0.95, -0.35);
    r.rider.model.palms[1].set(0.25, 1.78, 0.42 + 0.2 * Math.sin(now * 8));
    // From below and in front, so the hill and what is on it stay in the picture.
    const down = a.copy(this.slope.downhill).setY(0).normalize(), k = Math.min(1, t / HUNT.film), far = 7 + 6 * k * k;
    const across = b.crossVectors(UP, down);
    if (!this.side) this.side = b.dot(this.lens.t.subVectors(this.ball.pos, c.position)) < 0 ? -1 : 1;
    this.lens.t.subVectors(this.ball.pos, c.position).multiplyScalar(0.16).clampLength(0, 2).add(c.position).addScaledVector(UP, 1.2);
    this.lens.p.copy(c.position).addScaledVector(down, far).addScaledVector(across, this.side * (2.6 + 3 * k)).addScaledVector(UP, 1.7 + 2.2 * k);
  }

  /** Draws a caught rider sticking out of the ball from the waist, arms waving or hauling someone in. */
  private wear(r: Runner) {
    const visual = r.rider.model.root.parent!, g = this.mesh, R = this.ball.r, v = r.holds, now = performance.now() * 0.001 + r.x, model = r.rider.model;
    if (v) {
      // The one who has hold of somebody leans out on that side.
      a.subVectors(v.rider.renderPosition, g.position).normalize().applyQuaternion(q.copy(g.quaternion).invert());
      r.dir.lerp(a, 0.25).normalize();
      r.turn.setFromUnitVectors(UP, r.dir);
    }
    r.rider.object.position.copy(g.position);
    visual.quaternion.multiplyQuaternions(g.quaternion, r.turn);
    visual.quaternion.multiply(q.setFromAxisAngle(a.set(1, 0, 0), Math.sin(now * 13) * (v ? 0.05 : 0.13)));
    visual.position.copy(r.dir).applyQuaternion(g.quaternion).multiplyScalar((this.phase === 'ball' ? R : R * 1.6) - 0.95 - model.root.position.y);
    visual.updateWorldMatrix(true, false);
    model.root.updateWorldMatrix(true, false);
    // Hands for the next time the arms are posed.
    r.rider.reaching = 1;
    for (let i = 0; i < 2; i++) {
      const side = i ? 1 : -1, hand = model.palms[i];
      if (v) model.root.worldToLocal(hand.copy(v.rider.renderPosition)).add(a.set(0, 0, side * 0.12));
      else {
        const far = r.lunge > 0 ? 0.35 : 0;
        hand.set(0.32 + far + 0.2 * Math.sin(now * 9 + i * 2), 1.72 + 0.22 * Math.sin(now * 11 + i * 1.7) + far, side * (0.55 - far * 0.6 + 0.12 * Math.sin(now * 7 + i)));
      }
    }
    model.palmDir.copy(UP);
  }

  /** The furrow the ball rolls into the snow. */
  groove(trail: SnowTrail) {
    const b = this.ball;
    if (this.phase === 'ball' && b.grounded && b.speed > 1) trail.add(b.contact, b.across, b.normal, b.r * 1.15, 0.9, 0.12 + 0.05 * b.r);
    else trail.break();
  }
}
const STILL = new THREE.Vector3();
const lipAt = { x: 0, z: 0 }, at = { x: 0, z: 0 };
