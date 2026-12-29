import * as THREE from 'three';
import type RAPIER_NS from '@dimforge/rapier3d-compat';
import { Rider, type TrickResult } from '../rider/rider';
import type { RideInput } from '../input/input';
import type { OutfitId, BoardId } from '../rider/gear';
import type { TestSlope } from '../world/testSlope';
import type { SnowSpray } from '../fx/snowTrail';
import { tailSpray } from '../fx/landingSnow';
import { Snowball } from '../fx/snowball';
import { WIPEOUT } from '../rider/wipeout';
import { Avalanche, IcePatches } from '../fx/raceSnow';

/**
 * The power-up race (private test, off in the public game: build with VITE_RACE=1). Four
 * computer riders on the real Rider race Hunter down Mountain Run. Clean tricks earn a
 * power-up, better ones for more style. First to the bottom wins.
 */
export type Power = 'rocket' | 'ice' | 'snowball' | 'avalanche';
export const POWERS: Record<Power, { name: string; tier: number }> = {
  ice: { name: 'Ice', tier: 1 }, rocket: { name: 'Rocket', tier: 1 },
  snowball: { name: 'Snowball', tier: 2 }, avalanche: { name: 'Avalanche', tier: 3 },
};
export const RACE = {
  /** Points a clean trick needs for each tier of power-up. */
  tiers: [120, 700, 1500],
  /** Seconds of countdown, of snowball, of rocket; the rocket's push (m/s²) and top speed (m/s). */
  count: 2.4, roll: 5, rocket: 2.2, push: 15, rocketTop: 33,
  /** Seconds you can't be knocked down again after getting up. */
  safe: 2.5,
  /** Computer riders: pace (m/s), how much they wait or hurry (per metre) and the limits of that. */
  pace: 16.6, wait: 0.09, waitMost: 5.5, hurryMost: 4,
} as const;

/** The computer riders: start place across the hill, how they look, how fast they are, and their line (z, x pairs down the hill). */
const RIVALS: { name: string; x: number; outfit: OutfitId; board: BoardId; hat: 'helmet' | 'beanie'; skill: number; line: number[] }[] = [
  { name: 'Kai', x: -2.6, outfit: 'rust-belt', board: 'contour', hat: 'helmet', skill: 1.2,
    line: [0, -2, 60, 0, 262, 0, 292, 25, 388, 25, 440, 0, 520, 0, 536, 7, 590, 5] },
  { name: 'Juno', x: 2.6, outfit: 'night-lap', board: 'last-light', hat: 'beanie', skill: -0.1,
    line: [0, 3, 50, 12, 270, 12, 296, 25, 388, 25, 425, 12, 560, 11, 590, 6] },
  { name: 'Mack', x: -5.2, outfit: 'night-lap', board: 'contour', hat: 'helmet', skill: -0.4,
    line: [0, -6, 50, -12, 270, -12, 296, -25, 388, -25, 425, -12, 560, -11, 590, -6] },
  { name: 'Sol', x: 5.2, outfit: 'rust-belt', board: 'last-light', hat: 'beanie', skill: 0.2,
    line: [0, 6, 60, 0, 128, 0, 190, -10, 215, 0, 262, 0, 292, -25, 388, -25, 440, 0, 520, 0, 536, -7, 590, -4] },
];

class Racer {
  /** Slope position (across, down) and how far across and down it moves per second. */
  x = 0; z = 0; vx = 0; vz = 0;
  power: Power | null = null;
  rocket = 0;
  safe = 0;
  /** Finishing place, 0 while racing. */
  done = 0;
  place = 1;
  // The computer's hands.
  readonly input: RideInput = { steer: 0, tuck: 0, brake: 0, jump: false, grab: false, airX: 0, airY: 0 };
  ball: Snowball | null = null;
  think = 0; hop = 3; spin = 0; flip = 0; hold = false; aired = false; stuck = 0; hurt = 0; wander = 0;
  constructor(readonly name: string, readonly rider: Rider, readonly spec: (typeof RIVALS)[number] | null) {}
}

const carry = new THREE.Vector3(), at = new THREE.Vector3(), way = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
const lineAt = (line: readonly number[], z: number) => {
  for (let i = 2; i < line.length; i += 2) if (z < line[i]) {
    return THREE.MathUtils.lerp(line[i - 1], line[i + 1], Math.max(0, (z - line[i - 2]) / (line[i] - line[i - 2])));
  }
  return line[line.length - 1];
};
export const ordinal = (n: number) => n + (n === 1 ? 'st' : n === 2 ? 'nd' : n === 3 ? 'rd' : 'th');

/** Riders pass through each other's probes and bodies: every query sees the hill only, and bumps are the race's own. */
function hillOnly(world: RAPIER_NS.World, R: typeof RAPIER_NS) {
  const fixed = R.QueryFilterFlags.ONLY_FIXED, w = world as unknown as Record<string, (...a: unknown[]) => unknown>;
  const ray = w.castRay.bind(world), normal = w.castRayAndGetNormal.bind(world), shape = w.castShape.bind(world), point = w.projectPoint.bind(world);
  w.castRay = (a, b, c, _f, g, h, i, j) => ray(a, b, c, fixed, g, h, i, j);
  w.castRayAndGetNormal = (a, b, c, _f, g, h, i, j) => normal(a, b, c, fixed, g, h, i, j);
  w.castShape = (a, b, c, d, e, f, g, _f, h, i, j, k) => shape(a, b, c, d, e, f, g, fixed, h, i, j, k);
  w.projectPoint = (a, b, _f, c, d, e, f) => point(a, b, fixed, c, d, e, f);
}

export interface RaceEvents {
  /** One short line for the player. `good`: they did it, not had it done to them. */
  say(text: string, good: boolean): void;
  sound(kind: 'beat' | 'go' | 'hit' | 'gain' | 'use' | 'warn', strength?: number): void;
  shake(amount: number): void;
}

export class Race {
  readonly racers: Racer[] = [];
  readonly me: Racer;
  /** Seconds until the drop, under 0 once racing. */
  count: number = RACE.count;
  private lit = false;
  private finished = 0;
  private bumpWait = 0;
  readonly ice: IcePatches;
  readonly slide: Avalanche;
  private slideBy: Racer | null = null;
  private slideWarned = false;
  /** World to slope space, by rows. */
  private readonly toSlope: number[];

  constructor(scene: THREE.Scene, world: RAPIER_NS.World, R: typeof RAPIER_NS, private slope: TestSlope,
    private player: Rider, private spray: SnowSpray, private phone: boolean, private on: RaceEvents) {
    hillOnly(world, R);
    slope.frame.updateWorldMatrix(true, false);
    this.toSlope = new THREE.Matrix4().copy(slope.frame.matrixWorld).invert().elements;
    this.ice = new IcePatches(slope);
    this.me = new Racer('You', player, null);
    this.racers.push(this.me);
    // A phone draws one rider fewer.
    for (const spec of phone ? RIVALS.slice(0, 3) : RIVALS) {
      const rider = new Rider(scene, world, R);
      rider.rails = slope.rails;
      rider.pipes = slope.pipes;
      rider.kickers = slope.kickers;
      rider.solids = slope.solids;
      rider.looseFalls = true;
      rider.model.hype.seed = 11 + this.racers.length * 97;
      const depth = () => slope.powder.sample(rider.physicsPosition, 2) ? slope.powder.depth : 0;
      const soft = (bed: number) => THREE.MathUtils.smoothstep(bed, 0.02, 0.12);
      rider.sampleDepth = depth;
      rider.depthToSoftness = soft;
      rider.sampleSoftness = () => soft(depth());
      const racer = new Racer(spec.name, rider, spec);
      racer.ball = new Snowball(slope.snowTex.normal);
      scene.add(racer.ball);
      rider.onTrick = (t) => this.rivalTrick(racer, t);
      rider.onBreach = () => { spray.emit(phone ? 16 : 60, rider.position, up, 4.5, 0.6, rider.velocity); };
      this.racers.push(racer);
    }
    this.slide = new Avalanche(scene, slope, spray, phone, this.racers[1].ball!.core.material);
  }

  /** The computer riders' bodies. Hunter's own light mesh, each in different clothes. */
  async dress(renderer: THREE.WebGLRenderer) {
    const { loadAlpine } = await import('../rider/alpine');
    for (const r of this.racers) {
      if (!r.spec) continue;
      const skin = await loadAlpine(r.rider.model, renderer, true);
      skin.setOutfit(r.spec.outfit);
      skin.setHeadwear(r.spec.hat);
      r.rider.model.setBoard(r.spec.board);
      skin.ctx = r.rider;
      r.rider.skin = skin;
    }
  }

  get racing() { return this.count <= 0; }

  /** Everyone back on the start line. */
  reset() {
    this.count = RACE.count;
    this.lit = this.slideWarned = false;
    this.finished = this.bumpWait = this.threat.gap = 0;
    this.slideBy = null;
    this.slide.stop();
    this.ice.clear();
    for (const r of this.racers) {
      r.power = null;
      r.rocket = r.safe = r.done = r.think = r.stuck = r.hurt = r.wander = 0;
      r.spin = r.flip = 0;
      r.hold = r.aired = false;
      r.hop = 2 + Math.random() * 3;
      if (r.spec) {
        r.rider.spawn(this.slope.slopeToWorld(r.spec.x, 1, 4), 0);
        r.rider.waiting = true;
      }
      this.quiet(r.rider);
      this.read(r);
    }
    this.rank();
  }

  /** Riders don't collide with each other's bodies: the snow, rails and trees still do. */
  private quiet(rider: Rider) { rider.capsule?.setCollisionGroups(0x0002fffd); }

  private read(r: Racer) {
    const m = this.toSlope, p = r.rider.physicsPosition, v = r.rider.velocity;
    r.x = m[0] * p.x + m[4] * p.y + m[8] * p.z + m[12];
    r.z = m[2] * p.x + m[6] * p.y + m[10] * p.z + m[14];
    r.vx = m[0] * v.x + m[4] * v.y + m[8] * v.z;
    r.vz = m[2] * v.x + m[6] * v.y + m[10] * v.z;
  }

  private rank() {
    for (const r of this.racers) {
      let n = 1;
      for (const o of this.racers) if (o !== r && (r.done ? o.done && o.done < r.done : o.done || o.z > r.z)) n++;
      r.place = n;
    }
  }

  // ------------------------------------------------------------------ steps

  /** Before the physics step: the start, the computer's hands and the rockets. */
  before(dt: number, live: boolean) {
    if (live && this.count > 0) {
      const was = Math.ceil(this.count / 0.8);
      this.count -= dt;
      if (!this.lit || Math.ceil(this.count / 0.8) < was) this.on.sound(this.count > 0 ? 'beat' : 'go');
      this.lit = true;
    }
    const held = this.count > 0;
    this.player.waiting = held;
    for (const r of this.racers) {
      if (r.rocket > 0) this.burn(r, dt);
      if (!r.spec) continue;
      r.rider.waiting = held;
      if (!held) this.drive(r, dt);
      r.rider.prePhysics(r.input, dt);
    }
  }

  after(dt: number) {
    for (const r of this.racers) {
      if (r.spec) r.rider.postPhysics();
      this.read(r);
      if (r.rider.state === 'bail') { if (!r.rider.rolling) r.safe = RACE.safe; }
      else r.safe = Math.max(0, r.safe - dt);
      if (!r.done && r.z >= this.slope.finishZ) r.done = ++this.finished;
    }
    if (this.count > 0) return;
    this.rank();
    this.bumps(dt);
    this.balls();
    this.ice.step(dt);
    for (const r of this.racers) {
      if (r.rider.state !== 'ride' || !r.rider.snowContact || r.safe > 0 || r.done) continue;
      const by = this.ice.under(r.rider.contact, r);
      if (by) this.down(r, by as Racer, 'ice', way.set(0, 0.5, 0), 7);
    }
    if (this.slide.active) this.sweep(dt);
    this.watch();
  }

  private burn(r: Racer, dt: number) {
    r.rocket -= dt;
    const body = r.rider.rigidBody, st = r.rider.state;
    if (!body || (st !== 'ride' && st !== 'air')) return;
    const v = body.linvel(), sp = Math.hypot(v.x, v.y, v.z);
    if (sp < 0.5 || sp > RACE.rocketTop) return;
    const k = (sp + RACE.push * (st === 'air' ? 0.35 : 1) * dt) / sp;
    v.x *= k; v.z *= k;
    if (st === 'ride') v.y *= k;
    body.setLinvel(v, true);
  }

  /** Shoulder to shoulder riders nudge each other apart. */
  private bumps(dt: number) {
    this.bumpWait = Math.max(0, this.bumpWait - dt);
    for (let i = 0; i < this.racers.length; i++) for (let j = i + 1; j < this.racers.length; j++) {
      const a = this.racers[i], b = this.racers[j];
      if (a.rider.state !== 'ride' || b.rider.state !== 'ride') continue;
      const dx = a.x - b.x, dz = a.z - b.z, d = Math.hypot(dx, dz);
      if (d > 1.05) continue;
      const push = (1.05 - d) * 22 * dt, side = dx >= 0 ? 1 : -1;
      this.shove(a.rider, side * push);
      this.shove(b.rider, -side * push);
      if (a === this.me && !this.bumpWait) { this.bumpWait = 0.8; this.on.sound('hit', 0.2); this.on.shake(0.12); }
    }
  }
  private shove(rider: Rider, x: number) {
    const v = rider.rigidBody?.linvel();
    if (v) { v.x += x; rider.rigidBody!.setLinvel(v, true); }
  }

  /** Any rolling snowball flattens whoever it reaches, called up or not. */
  private balls() {
    for (const a of this.racers) {
      if (!a.rider.snowballActive) continue;
      const reach = WIPEOUT.radius * a.rider.ballSize * 0.95 + 0.45;
      for (const b of this.racers) {
        if (a === b || b.done || b.safe > 0 || b.rider.state === 'bail') continue;
        const d = at.subVectors(b.rider.physicsPosition, a.rider.physicsPosition);
        if (Math.hypot(d.x, d.z) > reach || Math.abs(d.y) > reach + 0.6) continue;
        const side = Math.sign(b.x - a.x) || 1;
        this.down(b, a, 'snowball', way.set(side * 4.5, 4.2, 0).addScaledVector(a.rider.velocity, 0.18), 11);
      }
    }
  }

  private sweep(dt: number) {
    const s = this.slide;
    s.step(dt);
    const by = this.slideBy!;
    const ahead = this.me.z - s.z;
    if (by !== this.me && !this.slideWarned && ahead > 0 && !this.me.done && Math.abs(this.me.x - s.x) < s.half + 4) {
      this.slideWarned = true;
      this.on.sound('warn');
    }
    for (const r of this.racers) {
      if (r === by || r.done || r.safe > 0 || r.rider.state === 'bail') continue;
      if (Math.abs(r.x - s.x) > s.half || r.z > s.z + 1.5 || r.z < s.z - 6) continue;
      // High enough over it and you clear it.
      if (!r.rider.grounded && s.clears(r.rider.physicsPosition)) continue;
      way.set(0, 3.4, 0).addScaledVector(this.slope.downhill, 6);
      this.down(r, by, 'avalanche', way, 10);
    }
    if (!s.active) this.slideBy = null;
  }

  private down(r: Racer, by: Racer, how: Power, push: THREE.Vector3, impact: number) {
    if (!r.rider.knock(push, impact, POWERS[how].name)) return;
    r.rocket = 0;
    r.hurt = Math.random();
    this.spray.emit(this.phone ? 20 : 80, r.rider.contact, up, 4 + impact * 0.3, 0.6, r.rider.velocity);
    if (by === this.me) {
      this.on.say(how === 'ice' ? `${r.name} hit your ice` : how === 'avalanche' ? `You buried ${r.name}` : `You flattened ${r.name}`, true);
      this.on.sound('hit', 1);
      this.on.shake(0.25);
    } else if (r === this.me) this.on.say(how === 'ice' ? `${by.name}'s ice got you` : how === 'avalanche' ? `${by.name} buried you` : `${by.name} flattened you`, false);
  }

  // --------------------------------------------------------------- power-ups

  /** A trick landed. Only clean ones earn, and only a better power-up replaces the one you hold. */
  earn(r: Racer, points: number, perfect: boolean) {
    if (this.count > 0 || r.done) return;
    let tier = 0;
    while (tier < 3 && points >= RACE.tiers[tier]) tier++;
    if (tier && tier < 3 && perfect) tier++;
    if (!tier || (r.power && POWERS[r.power].tier >= tier)) return;
    const first = r.place === 1;
    // Leading, nobody is ahead to hit: something to defend with instead.
    r.power = tier === 1 ? (first || Math.random() < 0.4 ? 'ice' : 'rocket')
      : tier === 2 ? 'snowball' : first ? 'snowball' : 'avalanche';
    if (r === this.me) {
      this.on.say(POWERS[r.power].name, true);
      this.on.sound('gain', tier);
    }
  }

  use(r: Racer = this.me) {
    const p = r.power, rider = r.rider;
    if (!p || this.count > 0 || r.done || rider.state === 'bail') return false;
    if (p === 'snowball') {
      if (rider.speed < 5 || !rider.rollUp(RACE.roll)) return false;
    } else if (p === 'rocket') r.rocket = RACE.rocket;
    else if (p === 'ice') {
      if (!rider.snowContact) return false;
      this.ice.drop(rider.contact, rider.velocity, r);
    } else {
      if (this.slide.active) return false;
      this.slideBy = r;
      this.slideWarned = false;
      this.slide.start(r.x, r.z + 3, r.vz);
    }
    r.power = null;
    if (r === this.me) this.on.sound('use', POWERS[p].tier);
    return true;
  }

  private rivalTrick(r: Racer, t: TrickResult) {
    if (t.landing !== 'clean' || !t.name) return;
    // Roughly what the player's own scoring would give it.
    const worth = 150 + t.spinDeg * 1.6 + t.flips * 500 + t.grabs.length * 120 + t.airTime * 120;
    if (Math.random() < 0.75) this.earn(r, worth, t.perfect && Math.random() < 0.4);
  }

  // ----------------------------------------------------------- computer riders

  private drive(r: Racer, dt: number) {
    const i = r.input, rider = r.rider, spec = r.spec!;
    if (r.done) {
      i.steer = i.tuck = i.airX = i.airY = 0;
      i.brake = 0.8;
      i.jump = i.grab = i.curl = false;
      return;
    }
    const speed = rider.speed;
    i.steer = i.tuck = i.brake = i.airX = i.airY = 0;
    i.grab = false;
    r.think -= dt;
    if (r.think <= 0) {
      r.think = 0.8 + Math.random() * 1.4;
      r.wander = (Math.random() - 0.5) * 3;
      this.consider(r);
    }
    // Aim at the line a second ahead, round any ice on it.
    const look = Math.max(9, speed * 0.95), ahead = r.z + look;
    const onRamp = this.ramp(r);
    let to = lineAt(spec.line, ahead) + (onRamp ? 0 : r.wander);
    to += this.ice.dodge(r.x, r.z, to, r);
    const want = Math.atan2(to - r.x, look), have = Math.atan2(r.vx, Math.max(1, r.vz));
    i.steer = THREE.MathUtils.clamp((have - want) * 3.4, -1, 1);

    if (rider.state === 'bail') {
      // Some get straight up, some roll on for a while.
      i.curl = r.hurt > 0.6 && rider.wipeoutTime < 2.2;
      i.jump = false;
      r.stuck = 0;
      return;
    }
    i.curl = false;
    if (rider.state === 'air' || !rider.grounded) return this.fly(r, dt);
    r.aired = false;
    // Wait for the player a little, hurry when behind.
    const gap = this.me.done ? 0 : this.me.z - r.z;
    const pace = RACE.pace + spec.skill + THREE.MathUtils.clamp(gap * RACE.wait, -RACE.waitMost, RACE.hurryMost);
    i.tuck = speed < pace ? 1 : 0;
    i.brake = speed > pace + 5 ? 0.35 : 0;
    if (speed < 3) { i.tuck = 1; i.steer *= 0.5; }
    // Pop off the kickers, and off the open snow now and then.
    r.hop -= dt;
    const lip = this.toLip(r);
    if (lip < speed * 0.8 && lip > speed * 0.06) i.jump = true;
    else if (lip < 1e3) i.jump = false;
    else if (r.hop < 0 && speed > 9 && Math.abs(i.steer) < 0.4) {
      i.jump = r.hop > -0.45;
      if (!i.jump) r.hop = 3 + Math.random() * 4;
    } else i.jump = false;

    r.stuck = speed < 1.2 ? r.stuck + dt : 0;
    if (r.stuck > 2.5) {
      r.stuck = 0;
      rider.spawn(this.slope.slopeToWorld(lineAt(spec.line, r.z + 6), 2.5, r.z + 6), 0);
      this.quiet(rider);
    }
  }

  /** Metres to the lip of a kicker the rider is lined up with, or a big number. */
  private toLip(r: Racer) {
    const m = this.toSlope;
    for (const k of this.slope.kickers) {
      const lx = m[0] * k.lip.x + m[4] * k.lip.y + m[8] * k.lip.z + m[12], lz = m[2] * k.lip.x + m[6] * k.lip.y + m[10] * k.lip.z + m[14];
      if (Math.abs(r.x - lx) < k.halfWidth && lz > r.z && lz - r.z < 30) return lz - r.z;
    }
    return 1e4;
  }
  private ramp(r: Racer) { return this.toLip(r) < 1e3; }

  /** In the air: pick a trick that fits the time there is, turn it, grab, and let go in time to land. */
  private fly(r: Racer, _dt: number) {
    const i = r.input, rider = r.rider, left = rider.airTimeLeft;
    i.steer = 0;
    i.jump = false;
    if (!r.aired && rider.airTime > 0.08) {
      r.aired = true;
      const t = left, k = Math.random();
      r.flip = t > 1.15 && k < 0.3 ? (k < 0.15 ? 1 : -1) : 0;
      r.spin = r.flip ? 0 : t > 1.25 ? (k < 0.65 ? 2 : 3) : t > 0.95 ? (k < 0.6 ? 2 : 1) : t > 0.55 ? 1 : 0;
      if (Math.random() < 0.5) r.spin = -r.spin;
      r.hold = t > 0.7 && Math.random() < 0.8;
      i.pick = (['indy', 'melon', 'nose', 'tail', 'stale'] as const)[Math.floor(Math.random() * 5)];
    }
    if (!r.aired) return;
    if (r.spin && left > 0.22) {
      const turned = Math.abs(rider['spinAccum']) + Math.abs(rider['spinVel']) * 0.12;
      if (turned < Math.abs(r.spin) * Math.PI) i.airX = Math.sign(r.spin);
    }
    if (r.flip && left > 0.22) {
      const turned = Math.abs(rider['flipAccum']) + rider.flipRate * 0.12;
      if (turned < Math.PI * 2) i.airY = r.flip;
    }
    i.grab = r.hold && left > 0.38 && rider.airTime > 0.16;
  }

  /** When to use what it holds. */
  private consider(r: Racer) {
    if (!r.power || r.z < 40 || r.rider.state !== 'ride') return;
    let near = 1e9, back = 1e9;
    for (const o of this.racers) {
      if (o === r || o.done) continue;
      const d = o.z - r.z;
      if (d > 0 && Math.abs(o.x - r.x) < 7) near = Math.min(near, d);
      if (d < 0 && Math.abs(o.x - r.x) < 5) back = Math.min(back, -d);
    }
    const clear = !this.ramp(r);
    if (r.power === 'rocket' ? clear : r.power === 'ice' ? back < 28 && clear
      : r.power === 'snowball' ? near < 24 && clear : r.place > 1 && near < 60) this.use(r);
  }

  // ------------------------------------------------------------------ drawing

  draw(dt: number, alpha: number) {
    for (const r of this.racers) {
      const rider = r.rider;
      if (r.rocket > 0 && dt > 0 && rider.snowContact) {
        way.copy(rider.velocity).multiplyScalar(-0.35).addScaledVector(rider.groundNormal, 4);
        this.spray.emit(this.phone ? 5 : 14, rider.contact, way.normalize(), 8, 0.8, carry.copy(rider.velocity).multiplyScalar(0.35));
      }
      if (!r.spec) continue;
      rider.update(dt, alpha);
      r.ball!.update(rider.snowballActive ? rider.wipeoutTime : 0, rider.snowballAngle, rider.wipeoutContact, rider.groundNormal, rider.across, rider.velocity, rider.snowContact, rider.spillSoftness, rider.ballSize);
      if (rider.grounded && rider.state === 'ride') {
        const drawn = rider.model.root.parent!.position;
        drawn.addScaledVector(rider.groundNormal, -0.045 * rider.compress);
        // Only the player's board cuts a trench, so the others ride on top of the loose snow.
        if (rider.snowContact) drawn.addScaledVector(this.slope.powder.up, this.slope.powder.at(rider.contact) * 0.85);
        if (dt > 0 && rider.snowContact && rider.speed > 4 && Math.abs(r.z - this.me.z) < 45) {
          tailSpray(rider, this.spray, dt);
          const carve = Math.abs(rider.edge) * Math.min(1, rider.speed / 15);
          if (carve > 0.45 && Math.random() < 0.5) this.spray.emit(this.phone ? 1 : 3, rider.contact, way.copy(rider.across).multiplyScalar(rider.edge >= 0 ? 1 : -1), 3, 0.6);
        }
      } else if (r.ball!.visible && dt > 0) this.spray.emit(this.phone ? 1 : 3, rider.wipeoutContact, up, 3, 0.7, rider.velocity);
    }
    this.slide.draw(dt);
  }

  /** What is coming down on the player from behind, and how far back it is (m). `gap` is 0 with nothing there. */
  readonly threat = { gap: 0, what: 'avalanche' as Power };
  private watch() {
    const t = this.threat, me = this.me;
    t.gap = 0;
    if (me.done || me.rider.state === 'bail') return;
    const s = this.slide, back = me.z - s.z;
    if (s.active && this.slideBy !== me && back > 0 && back < 60 && Math.abs(me.x - s.x) < s.half + 3) {
      t.gap = back;
      t.what = 'avalanche';
    }
    for (const r of this.racers) {
      const d = me.z - r.z;
      if (r === me || !r.rider.snowballActive || d < 1 || d > 30 || Math.abs(me.x - r.x) > 5 || (t.gap && t.gap < d)) continue;
      t.gap = d;
      t.what = 'snowball';
    }
  }

  /** The finishing order so far, then everyone still riding by how far down they are. */
  standings() {
    return [...this.racers].sort((a, b) => a.place - b.place).map((r) => r.name);
  }
}
