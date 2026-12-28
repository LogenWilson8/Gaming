import { fetchClip, RideMusic } from './rideMusic';

// The ride and the music share a master, compressor and final safety curve.
// Loops -> bed, one-shots -> hits. Only these buses duck or reset on impact.

/** What the ride sounds like this frame. The caller keeps one and refills it. */
export interface RideSound {
  speed: number;
  edge: number;
  /** Sideways slide of the board (m/s). */
  slip: number;
  braking: number;
  onSnow: boolean;
  /** 0 groomed, 1 deep loose snow. */
  loose: number;
  /** Icy pipe wall, stored jump energy, angular speed, body on snow. All 0..1. */
  ice: number;
  charge: number;
  rotation: number;
  slide: number;
  grabbing?: boolean;
  rolling?: boolean;
  down?: boolean;
  inAir: boolean;
  metal: 'rail' | 'box' | null;
  /** Paused, or at the main menu, where the frame loop soon stops calling. */
  paused: boolean;
}

// Leave room for four beds, the soundtrack and a local song during a switch.
const MAX_VOICES = 18;
const RIDER_CELL = 1.2;
type Crash = 'tree' | 'wall' | 'rock' | 'snow' | 'metal';
/** Resonances of the metal (Hz), and how sharply they ring. */
const METAL = { rail: { f: [1180, 2790, 5150], q: 16 }, box: { f: [310, 840, 1950], q: 4 } } as const;

/** A sound setting that glides to its target, and leaves the audio thread alone while the target holds. */
class Dial {
  private last = NaN;
  constructor(private readonly param: AudioParam, private readonly tau: number, private readonly step: number) {}
  to(v: number, t: number) {
    if (Math.abs(v - this.last) < this.step && (v !== 0 || this.last === 0)) return;
    this.last = v;
    this.param.setTargetAtTime(v, t, this.tau);
  }
}

/** A looping sound. It only takes work while it can be heard: silent, its source is unplugged. */
class Loop {
  private on = false;
  private quietAt = 0;
  private readonly level: Dial;
  constructor(private readonly src: AudioNode, private readonly into: readonly AudioNode[], gain: AudioParam, private readonly tau: number) {
    this.level = new Dial(gain, tau, 0.004);
  }
  to(v: number, t: number) {
    if (v > 0) {
      if (!this.on) for (const n of this.into) this.src.connect(n);
      this.on = true;
      this.quietAt = t + this.tau * 9;
    } else if (this.on && t > this.quietAt) this.unplug();
    this.level.to(v, t);
  }
  /** Only once nobody can hear it. The next to() plugs it back in. */
  unplug() {
    if (this.on) this.src.disconnect();
    this.on = false;
  }
}

export class Sound {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private noise!: AudioBuffer;
  /** Noise broken into grains, like crumbs of hard snow or a rough steel edge. */
  private grain!: AudioBuffer;
  private ride!: GainNode;
  private bed!: GainNode;
  /** Where one-shots play, and how many of its sources have not ended. A reset fades this one out and starts another. */
  private hits!: { out: GainNode; live: number };
  private edge!: { gain: Loop; tone: Dial; rate: Dial; width: Dial };
  private powder!: { gain: Loop; tone: Dial; rate: Dial; width: Dial };
  private wind!: { gain: Loop; tone: Dial; rate: Dial; width: Dial };
  private metal!: { gain: Loop; bands: BiquadFilterNode[]; kind: 'rail' | 'box' };
  private loops: Loop[] = [];
  /** Every one-shot source that has not ended yet, faded or not, and where it plays. */
  private readonly voices = new Map<AudioScheduledSourceNode, { out: GainNode; live: number }>();
  private restTimer = 0;
  private paused = false;
  private music: RideMusic[] = [];
  private urls: string[] = [];
  private selected = 0;
  private advance?: () => void;
  private quipsUrl = '';
  private quips?: AudioBuffer;
  private lastQuip = -1;
  private rewardNext = 0;
  private previewLevel = 0;
  private reactionUrl = '';
  private reactions?: AudioBuffer;
  private mix = 0;
  private riding = false;
  private scoreBus!: GainNode;
  private held = false;
  private fallen = false;
  private rollNext = 0;
  private gripNext = 0;
  private lastFall = -1;
  private shoutNext = 0;
  private breathNext = 0;
  private scoreNext = 0;
  private sprayNext = 0;
  private flexNext = 0;
  private landNext = 0;
  private bailNext = 0;
  private railNext = 0;
  private popNext = 0;
  private loaded = false;
  private flexed = false;
  private wasOnSnow = false;
  private wasMetal: RideSound['metal'] = null;
  private lastLoad = 0;
  private lastSpin = 0;
  private spinNext = 0;
  private _enabled = true;
  private _volume = 0.8;

  /** `seed` is for tests. Sound has its own random numbers, so it never shifts the ones the rider and the snow draw from. */
  constructor(private seed = Date.now()) {}

  private random() {
    let t = (this.seed = (this.seed + 0x6d2b79f5) | 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  selectTrack(index: number) {
    this.selected = index;
    this.syncTracks();
  }

  preview(on: boolean, level = 0) {
    this.previewLevel = on ? level : 0;
    this.syncTracks();
  }

  tracks(urls: string[], reactionUrl: string, quipsUrl: string, advance?: () => void) {
    this.advance = advance;
    this.quipsUrl = quipsUrl;
    this.urls = urls;
    this.reactionUrl = reactionUrl;
  }

  musicLevel(level: number) {
    this.mix = level;
    this.syncTracks();
  }

  private syncTracks() {
    const ctx = this.ctx;
    if (!ctx) return;
    const audible = this.riding && !this.silent && !document.hidden;
    const preview = this.enabled && this.volume && !document.hidden ? this.previewLevel : 0;
    const level = preview || (audible ? this.mix : 0);
    this.music.forEach((track, i) => track.mix(i === this.selected ? level : 0, i === this.selected));
    if (audible && !this.loaded && this.reactionUrl) {
      this.loaded = true;
      if (this.quipsUrl) void fetchClip(this.quipsUrl).then(bytes => new OfflineAudioContext(1, 1, 24000).decodeAudioData(bytes))
        .then(buffer => { this.quips = buffer; }).catch(() => { /* Existing reactions remain available. */ });
      void fetchClip(this.reactionUrl).then(bytes => ctx.decodeAudioData(bytes))
        .then(buffer => { this.reactions = buffer; }).catch(() => { this.loaded = false; });
    }
  }

  get enabled() {
    return this._enabled;
  }
  set enabled(on: boolean) {
    if (on === this._enabled) return;
    this._enabled = on;
    this.applyLevel();
  }

  get volume() {
    return this._volume;
  }
  set volume(v: number) {
    if (v === this._volume) return;
    this._volume = Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0.8;
    this.applyLevel();
  }
  private applyLevel() {
    if (!this.ctx) return;
    this.master.gain.setTargetAtTime(this._enabled ? this._volume : 0, this.ctx.currentTime, 0.05);
    if (this.silent) this.reset();
    this.rest();
    this.syncTracks();
  }

  /** Paused, hidden, muted or at volume 0: nobody hears the ride. */
  private get silent() {
    return document.hidden || this.paused || !this._enabled || !this._volume;
  }

  /** Once a silence has faded in, unplug the loops. update() plugs them back in, under the fade back up. */
  private rest() {
    clearTimeout(this.restTimer);
    if (this.silent) this.restTimer = window.setTimeout(() => { for (const l of this.loops) l.unplug(); }, 400);
  }

  /** Create the audio graph (must be called from a user gesture). */
  start() {
    if (this.ctx) {
      // Suspended, or taken by a call on iOS ("interrupted").
      if (this.ctx.state !== 'running') void this.ctx.resume().catch(() => undefined);
      this.syncTracks();
      return;
    }
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    let ctx: AudioContext;
    try { ctx = new AC(); } catch { return; }
    if (ctx.state === 'suspended') void ctx.resume().catch(() => undefined);
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this._enabled ? this._volume : 0;
    this.scoreBus = this.bus(this.master);
    this.music = this.urls.map((url, i) => new RideMusic(ctx, url, this.scoreBus, () => {
      if (this.selected === i) this.advance?.();
    }));
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -15;
    comp.knee.value = 10;
    comp.ratio.value = 4;
    comp.release.value = 0.16;
    // The compressor lets the first millisecond of a hit through. Past 0.8 this rounds it off below full scale, so nothing clips.
    const half = ctx.createGain(), soft = ctx.createWaveShaper(), curve = new Float32Array(4097);
    for (let i = 0; i < 4097; i++) {
      const x = (i / 2048 - 1) * 2, a = Math.abs(x);
      curve[i] = Math.sign(x) * (a < 0.8 ? a : 0.8 + 0.18 * Math.tanh((a - 0.8) / 0.18));
    }
    half.gain.value = 0.5; // the curve covers -2 to 2
    soft.curve = curve;
    this.master.connect(comp).connect(half).connect(soft).connect(ctx.destination);

    // Two seconds of white noise, looped by the wind and the powder.
    const len = ctx.sampleRate * 2;
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = this.random() * 2 - 1;

    // Grains: about 260 a second, each a sharp start that dies away in a few ms.
    const long = Math.floor(ctx.sampleRate * 1.7), die = Math.exp(-1 / (ctx.sampleRate * 0.0035));
    this.grain = ctx.createBuffer(1, long, ctx.sampleRate);
    const g = this.grain.getChannelData(0);
    for (let i = 0, env = 0; i < long; i++) {
      if (this.random() < 260 / ctx.sampleRate) env = Math.max(env, this.random());
      g[i] = (this.random() * 2 - 1) * (0.22 + 0.78 * env);
      env *= die;
    }

    this.ride = this.bus(this.master);
    this.bed = this.bus(this.ride);
    this.hits = { out: this.bus(this.ride), live: 0 };
    this.edge = this.loop(this.grain, 'bandpass', 1750, 0.95, 0.044);
    this.powder = this.loop(this.noise, 'lowpass', 500, 0.4, 0.09);
    this.wind = this.loop(this.noise, 'lowpass', 400, 0.5, 0.2);
    const out = this.bus(this.bed, 0), src = this.looped(this.grain);
    const bands = METAL.rail.f.map((f, i) => {
      const band = this.filter('bandpass', f, METAL.rail.q);
      const level = this.bus(out, [1, 0.8, 0.5][i]);
      band.connect(level);
      return band;
    });
    this.metal = { gain: new Loop(src, bands, out.gain, 0.025), bands, kind: 'rail' };
    this.loops = [this.edge.gain, this.powder.gain, this.wind.gain, this.metal.gain];
    // A hidden tab stops drawing, so update() can't quiet the ride. It wakes it again on the way back.
    const resume = () => {
      if (!document.hidden && ctx.state !== 'running') void ctx.resume().catch(() => undefined);
    };
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.pause(true); else resume(); });
    window.addEventListener('pagehide', () => this.pause(true));
    window.addEventListener('pageshow', resume);
  }

  private bus(to: AudioNode, level = 1) {
    const g = this.ctx!.createGain();
    g.gain.value = level;
    g.connect(to);
    return g;
  }

  private filter(type: BiquadFilterType, freq: number, q: number) {
    const f = this.ctx!.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    return f;
  }

  private looped(buffer: AudioBuffer) {
    const src = this.ctx!.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    src.playbackRate.value = 0.85 + this.random() * 0.3;
    src.start();
    return src;
  }

  private loop(buffer: AudioBuffer, type: BiquadFilterType, freq: number, q: number, tau: number) {
    const filter = this.filter(type, freq, q), gain = this.bus(this.bed, 0);
    filter.connect(gain);
    const src = this.looped(buffer);
    return { gain: new Loop(src, [filter], gain.gain, tau), tone: new Dial(filter.frequency, tau, 12),
      rate: new Dial(src.playbackRate, tau, 0.025), width: new Dial(filter.Q, tau, 0.08) };
  }

  /** Called every frame with the rider's state. */
  update(o: Readonly<RideSound>) {
    const ctx = this.ctx;
    if (!ctx) return;
    const paused = o.paused || document.hidden;
    if (paused !== this.paused) this.pause(paused);
    if (this.silent || ctx.state !== 'running') return;
    if (!this.riding) {
      this.riding = true;
      this.syncTracks();
    }
    const t = ctx.currentTime;
    const s = Math.min(1, o.speed / 28);
    // A board standing still is silent however hard it is tipped.
    const moving = Math.min(1, o.speed / 4);
    // How hard the snow is being pushed: a carve, more so at speed, or a skid.
    const load = Math.min(1, Math.abs(o.edge) * (0.35 + 0.65 * s) + Math.min(1, o.slip / 6) * 0.45 + o.braking * 0.5);
    const snow = o.onSnow ? moving : 0;
    const ice = o.ice || 0, spin = o.rotation || 0, slide = o.slide || 0;
    if (o.grabbing && !this.held && t >= this.gripNext) {
      this.gripNext = t + 0.38;
      this.thump(258 + 30 * this.random(), 0.105, 0.17, 'triangle', 0.48);
      this.burst({ type: 'bandpass', freq: 2450, q: 0.9, dur: 0.19, vol: 0.24, grain: true, sweepTo: 560 });
    }
    this.held = !!o.grabbing;
    if (o.rolling && moving && t >= this.rollNext) {
      this.rollNext = t + 0.4 - 0.21 * s + 0.065 * this.random();
      this.thump(115 + 24 * this.random(), 0.26, moving * (0.08 + 0.12 * s));
      this.burst({ type: 'lowpass', freq: 960 + s * 660, q: 0.55, dur: 0.32, attack: 0.033,
        vol: moving * 0.35, grain: true, sweepTo: 250 });
    }
    if (this.fallen && !o.down && o.onSnow) {
      this.burst({ type: 'bandpass', freq: 460, q: 0.68, dur: 0.46, attack: 0.13, vol: 0.27, sweepTo: 2400 });
      this.thump(180, 0.14, 0.14, 'triangle', 0.58, 0.12);
    }
    this.fallen = !!o.down;
    const hard = snow * (1 - o.loose);
    this.edge.gain.to(hard * (0.042 + s * 0.085 + load * 0.205 + ice * 0.14), t);
    this.edge.tone.to(950 + s * 1100 + load * 1200 + ice * 1800, t);
    this.edge.width.to(0.9 + ice * 2.4, t);
    this.edge.rate.to(0.68 + s * 0.5 + load * 0.2 + ice * 0.18, t);
    // A little low-frequency body under packed snow. Broader plough during a slide.
    this.powder.gain.to(snow * (0.055 + o.loose * (0.088 + s * 0.155 + load * 0.24)) + moving * slide * 0.42, t);
    this.powder.tone.to(410 - o.loose * 190 + s * 340 + load * 360 + slide * 560, t);
    this.powder.rate.to(0.72 + s * 0.35 + slide * 0.46, t);
    this.wind.gain.to(0.175 * s * s + (o.inAir ? 0.06 + spin * 0.065 : 0), t);
    this.wind.tone.to(230 + s * 700 + spin * 660, t);
    this.wind.rate.to(0.8 + s * 0.29 + spin * 0.2, t);

    // Respond once when the rider loads the board, cuts across the fall
    // line, clears a lip without popping, or starts a rotation.
    const pressure = Math.max(o.charge || 0, snow * load * 0.7);
    if (pressure < 0.25) this.flexed = false;
    if (!this.flexed && pressure > 0.52 && t >= this.flexNext) {
      this.flexed = true;
      this.flexNext = t + 0.65;
      this.flex(pressure);
    }
    if (snow && load > 0.55 && this.lastLoad <= 0.55 && s > 0.18) this.spray(o.loose, Math.min(1, s + load * 0.4));
    if (this.wasOnSnow && o.inAir && t >= this.popNext && s > 0.18) this.spray(o.loose, s * 0.65);
    if (spin > 0.32 && this.lastSpin <= 0.32 && t >= this.spinNext) {
      this.spinNext = t + 0.65;
      this.burst({ type: 'bandpass', freq: 1220 + 720 * spin, q: 0.72, dur: 0.56 - spin * 0.17, vol: 0.19 + s * 0.13, sweepTo: 290, attack: 0.075 });
    }
    if (this.wasMetal && !o.metal && o.inAir && t >= this.railNext) {
      if (this.wasMetal === 'rail') this.clank(0.037);
      else this.thump(230, 0.095, 0.09, 'triangle', 0.75);
    }
    this.wasOnSnow = o.onSnow;
    this.lastLoad = snow * load;
    this.lastSpin = spin;
    this.wasMetal = o.metal;
    if (o.metal && o.metal !== this.metal.kind) {
      const m = METAL[(this.metal.kind = o.metal)];
      for (let i = 0; i < 3; i++) {
        this.metal.bands[i].frequency.setTargetAtTime(m.f[i], t, 0.01);
        this.metal.bands[i].Q.setTargetAtTime(m.q, t, 0.01);
      }
    }
    this.metal.gain.to(o.metal ? moving * (o.metal === 'rail' ? 0.47 + s * 0.46 : 0.28 + s * 0.28) : 0, t);
  }

  /** Fade the ride and score. An explicitly chosen local playlist has its own transport. */
  private pause(on: boolean) {
    this.paused = on;
    this.syncTracks();
    this.ride.gain.setTargetAtTime(on ? 0 : 1, this.ctx!.currentTime, 0.02);
    if (on) this.reset();
    this.rest();
  }

  /** A new run or a pause: every one-shot still sounding fades out and ends. */
  reset() {
    this.held = this.fallen = false;
    this.rollNext = this.gripNext = 0;
    if (this.scoreBus) {
      const level = this.scoreBus.gain, t = this.ctx!.currentTime;
      level.cancelScheduledValues(t);
      level.setTargetAtTime(1, t, 0.045);
    }
    this.wasMetal = null;
    this.wasOnSnow = this.flexed = false;
    this.lastLoad = this.lastSpin = 0;
    this.popNext = this.landNext = this.bailNext = this.railNext = 0;
    const old = this.hits;
    if (!old?.live) return;
    const t = this.ctx!.currentTime;
    // The old bus takes the fade with it, so the next sound starts at full level.
    this.hits = { out: this.bus(this.ride), live: 0 };
    old.out.gain.setTargetAtTime(0, t, 0.012);
    for (const [v, bus] of this.voices) if (bus === old) v.stop(t + 0.08);
  }

  /** The clock to play a one-shot on. Null, before anything is made, when nobody would hear it, too much already sounds, or it would pile up until the browser wakes the sound. */
  private get now() {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running' || this.silent || this.voices.size >= MAX_VOICES) return null;
    return ctx.currentTime;
  }

  /** Start a one-shot, and take it apart when it ends. */
  private voice(src: AudioScheduledSourceNode, out: GainNode, at: number, dur: number, offset?: number) {
    const bus = this.hits;
    out.connect(bus.out);
    this.voices.set(src, bus);
    bus.live++;
    src.onended = () => {
      this.voices.delete(src);
      src.disconnect();
      out.disconnect();
      if (!--bus.live && bus !== this.hits) bus.out.disconnect();
    };
    if (src instanceof AudioBufferSourceNode) src.start(at, offset ?? this.random() * 0.55);
    else src.start(at);
    src.stop(at + dur + (offset === undefined ? 0.05 : 0));
  }

  private burst(opts: { type: BiquadFilterType; freq: number; q: number; dur: number; vol: number; sweepTo?: number; grain?: boolean; attack?: number; delay?: number }) {
    const now = this.now;
    if (now === null) return;
    const t = now + (opts.delay ?? 0);
    const ctx = this.ctx!, src = ctx.createBufferSource(), g = ctx.createGain();
    src.buffer = opts.grain ? this.grain : this.noise;
    src.playbackRate.value = 0.89 + this.random() * 0.22;
    const f = this.filter(opts.type, opts.freq, opts.q);
    if (opts.sweepTo) {
      f.frequency.setValueAtTime(opts.freq, t);
      f.frequency.exponentialRampToValueAtTime(opts.sweepTo, t + opts.dur);
    }
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(opts.vol, t + (opts.attack ?? 0.003));
    g.gain.exponentialRampToValueAtTime(0.001, t + opts.dur);
    src.connect(f).connect(g);
    this.voice(src, g, t, opts.dur);
  }

  private thump(freq: number, dur: number, vol: number, type: OscillatorType = 'sine', drop = 0.4, delay = 0) {
    const now = this.now;
    if (now === null) return;
    const t = now + delay;
    const ctx = this.ctx!, o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    o.frequency.exponentialRampToValueAtTime(freq * drop, t + dur);
    // A 2 ms start: heavy, without a click.
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.002);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g);
    this.voice(o, g, t, dur);
  }

  private flex(pressure: number) {
    this.thump(174 + 22 * this.random(), 0.17, 0.064 + pressure * 0.04, 'triangle', 0.65);
    this.burst({ type: 'bandpass', freq: 610, q: 3, dur: 0.18, vol: 0.25, sweepTo: 360, grain: true, attack: 0.025 });
  }

  spray(loose: number, force: number) {
    const t = this.now;
    if (t === null || t < this.sprayNext) return;
    this.sprayNext = t + 0.38;
    this.burst({ type: 'bandpass', freq: 4200 - loose * 1800, q: 0.8, dur: 0.33, delay: 0.062,
      vol: 0.14 * force, grain: true, sweepTo: 1240 });
    const soft = loose > 0.45;
    this.burst({ type: soft ? 'lowpass' : 'bandpass', freq: (soft ? 1550 : 3450) * (0.86 + 0.28 * this.random()),
      q: 0.65, dur: 0.28 + 0.25 * loose, vol: (soft ? 0.43 : 0.24) * force, sweepTo: soft ? 360 : 880, grain: !soft, attack: 0.042 });
  }

  pop(charge: number, loose = 0, speed = 0) {
    const t = this.now;
    if (t === null || t < this.popNext) return;
    this.popNext = t + 0.18;
    // Spring release stretches into a rising zip on a full charge.
    this.thump(176 + 40 * charge, 0.18 + charge * 0.14, 0.18, 'triangle', 3.1 + charge * 2.2, 0.052);
    this.thump(145 + 22 * this.random(), 0.12, 0.16 + charge * 0.17);
    this.thump(330 - charge * 73, 0.085, 0.055 + charge * 0.042, 'triangle', 0.68, 0.024);
    this.burst({ type: 'bandpass', freq: (2600 - loose * 1400) * (0.94 + this.random() * 0.12), q: 0.6, dur: 0.15 + loose * 0.11,
      vol: 0.21 + Math.min(0.17, speed * 0.008), sweepTo: 780, grain: true });
    if (charge > 0.45) this.burst({ type: 'bandpass', freq: 380, q: 0.72, dur: 0.38, attack: 0.072,
      vol: 0.17 * charge, sweepTo: 1750, delay: 0.03 });
  }

  /** Touchdown weight comes from velocity into the slope, not vertical speed. */
  land(impact: number, loose: number | 'metal' | 'box' | 'rock' = 0) {
    const t = this.now;
    if (t === null) return;
    if (t < this.landNext) return;
    this.landNext = t + 0.085;
    if (impact >= 3) {
      this.thump(135, 0.22, 0.16, 'triangle', 0.32, 0.028);
      this.burst({ type: 'bandpass', freq: 2150, q: 1, dur: 0.095, vol: 0.24, delay: 0.045, sweepTo: 480 });
    }
    const k = Math.min(1, impact / 12), vary = 0.94 + this.random() * 0.12;
    // The body's weight, and a knock higher up that a phone speaker can still play.
    this.thump((86 - k * 26) * vary, 0.24 + k * 0.26, 0.12 + k * 0.4, 'sine', 0.5);
    if (loose === 'rock') {
      this.thump(350 * vary, 0.13, 0.1 + k * 0.14, 'triangle', 0.66);
      this.burst({ type: 'bandpass', freq: 2800, q: 1.2, dur: 0.27, vol: 0.24 + k * 0.18, grain: true });
    } else if (loose === 'box') {
      this.thump(146 * vary, 0.16, 0.2 + k * 0.2, 'triangle', 0.7);
      this.thump(290, 0.1, 0.1, 'triangle', 0.8, 0.034);
    } else if (loose === 'metal') {
      this.thump(230 * vary, 0.1, 0.16 + k * 0.2, 'triangle', 0.7);
      this.clank(0.05 + k * 0.08);
    } else {
      this.thump((190 - loose * 60) * vary, 0.09 + loose * 0.05, (0.125 + k * 0.19) * (1 - loose * 0.4), 'triangle', 0.5);
      // Groomed snow cracks, loose snow gives way with a long soft whump.
      this.burst(loose > 0.5
        ? { type: 'lowpass', freq: 1100 * vary, q: 0.4, dur: 0.4 + k * 0.4, vol: 0.25 + k * 0.48, sweepTo: 180 }
        : { type: 'lowpass', freq: 3600 * vary, q: 0.5, dur: 0.18 + k * 0.24, vol: 0.26 + k * 0.37, sweepTo: 420, grain: true });
    }
    // The ride ducks under the hit for a moment, which is what makes it land.
    const dip = this.bed.gain;
    dip.cancelScheduledValues(t);
    dip.setTargetAtTime(0.82 - 0.5 * k, t, 0.008);
    dip.setTargetAtTime(1, t + 0.09, 0.14);
    if (impact > 8) this.duck(0.72, 0.095);
  }

  /** Steel ringing for a moment. */
  private clank(vol: number) {
    const vary = 0.97 + this.random() * 0.06;
    this.thump(690 * vary, 0.3, vol, 'sine', 0.995);
    this.thump(1870 * vary, 0.2, vol * 0.7, 'sine', 0.995);
  }

  /** Clunk onto a rail or box. */
  railOn(kind: 'rail' | 'box' = 'rail', speed = 14) {
    const t = this.now;
    if (t === null || t < this.railNext) return;
    this.railNext = t + 0.12;
    const box = kind === 'box', v = 0.61 + Math.min(1, speed / 28) * 0.49;
    this.thump(box ? 150 : 220, 0.15, (box ? 0.35 : 0.24) * v, box ? 'triangle' : 'sine');
    this.burst({ type: 'bandpass', freq: box ? 900 : 3200, q: box ? 2 : 6, dur: box ? 0.14 : 0.25, vol: 0.3 * v });
    if (!box) this.clank(0.073 * v);
    else this.thump(302, 0.12, 0.11 * v, 'triangle', 0.78, 0.046);
  }

  // Leave the player's own playlist alone. Restore the original score smoothly.
  private duck(depth: number, hold: number) {
    const level = this.scoreBus.gain, t = this.ctx!.currentTime;
    level.cancelScheduledValues(t);
    level.setTargetAtTime(depth, t, 0.023);
    level.setTargetAtTime(1, t + hold, 0.21);
  }

  // Oof, ow, fack, ugh, woo. Keep a cooldown across retries.
  private react(cell: number, chance: number) {
    const t = this.now;
    if (t === null || !this.reactions || t < this.breathNext || this.random() > chance) return;
    if (cell !== 4) {
      if (cell === this.lastFall) cell = cell === 0 ? 1 : 0;
      this.lastFall = cell;
      if (cell === 2) this.shoutNext = t + 48;
    }
    this.breathNext = t + 5 + this.random() * 4;
    const ctx = this.ctx!, src = ctx.createBufferSource(), g = ctx.createGain();
    src.buffer = this.reactions;
    const rate = 0.965 + this.random() * 0.07;
    src.playbackRate.value = rate;
    const at = t + 0.045, dur = RIDER_CELL / rate;
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(cell === 4 ? 0.18 : 0.36, at + 0.019);
    g.gain.setTargetAtTime(0, at + dur - 0.07, 0.01);
    src.connect(g);
    this.voice(src, g, at, dur, cell * RIDER_CELL);
  }

  crack(impact = 10) {
    const k = Math.min(1, impact / 16);
    this.thump(165, 0.16, 0.16 + 0.22 * k);
    this.burst({ type: 'bandpass', freq: 1900, q: 1.2, dur: 0.16, vol: 0.39 + k * 0.2, sweepTo: 600 });
    this.burst({ type: 'bandpass', freq: 3400, q: 1, dur: 0.21, vol: 0.26, grain: true, delay: 0.047 });
  }

  bail(impact = 8, material: Crash = 'snow', loose = 0) {
    const t = this.now;
    if (t === null || t < this.bailNext) return;
    this.bailNext = t + 0.32;
    const k = Math.min(1, impact / 14), vary = 0.91 + this.random() * 0.18;
    // A failed touchdown already has its initial thump.
    if (t >= this.landNext) this.thump((89 - k * 22) * vary, 0.32 + 0.18 * k, 0.23 + 0.32 * k);
    if (material === 'snow') {
      this.burst({ type: 'lowpass', freq: (2450 - loose * 1300) * vary, q: 0.5,
        dur: 0.55 + loose * 0.34, vol: 0.32 + k * 0.38, sweepTo: 200, attack: 0.022 });
      this.burst({ type: 'bandpass', freq: (1660 - loose * 610) * vary, q: 0.8, dur: 0.4, vol: 0.21, sweepTo: 420, grain: true, delay: 0.115 });
    } else if (material === 'metal') {
      this.clank(0.08 + k * 0.06);
      this.thump(183, 0.19, 0.21, 'triangle', 0.6, 0.05);
    } else {
      const wood = material === 'tree', stone = material === 'rock';
      this.thump((wood ? 275 : stone ? 411 : 142) * vary, wood ? 0.14 : 0.24, 0.13 + 0.16 * k, 'triangle', wood ? 0.7 : 0.48);
      this.burst({ type: 'bandpass', freq: (wood ? 1400 : stone ? 3150 : 690) * vary, q: wood ? 1.6 : 0.7,
        dur: stone ? 0.32 : 0.21, vol: 0.29 + k * 0.21, grain: stone, sweepTo: 370 });
      this.thump(wood ? 190 : 115, 0.19, 0.15, 'triangle', 0.55, wood ? 0.056 : 0.096);
    }
    if (this.quips && t >= this.breathNext && this.random() < 0.74) {
      // Powder, tree, rock, rail and wall each have their own pair of lines.
      const first = material === 'tree' ? 3 : material === 'rock' ? 5 : material === 'metal' ? 7
        : material === 'wall' ? 9 : loose > 0.45 ? 1 : 0;
      let cell = first + (this.random() < 0.5 ? 0 : 1);
      if (material === 'snow' && !first && cell === 1) cell = 11;
      if (cell === this.lastQuip) cell = cell === first ? (first ? first + 1 : 11) : first;
      this.lastQuip = cell;
      const ctx = this.ctx!, src = ctx.createBufferSource(), out = ctx.createGain();
      src.buffer = this.quips;
      const at = t + 0.12, offset = cell === 11 ? 21.54 : cell * 2 + 0.07;
      const duration = cell === 11 ? 2.2 : 1.53;
      out.gain.setValueAtTime(0.52, at);
      out.gain.setTargetAtTime(0, at + duration - 0.055, 0.009);
      src.connect(out);
      this.voice(src, out, at, duration, offset);
      this.breathNext = t + 6 + this.random() * 3;
      this.duck(0.38, duration);
      return;
    }
    this.duck(0.48, 0.36);
    const shout = impact >= 10 && t >= this.shoutNext && this.random() < 0.32;
    this.react(shout ? 2 : this.random() < 0.45 ? 0 : impact >= 7 ? 1 : 3, impact >= 5 ? 1 : 0.52);
  }

  /** Palm-muted riff, octave stab, then a sliding lead on the biggest tricks. */
  cheer(tier: number, perfect = false) {
    const t = this.now;
    if (t === null || t < this.scoreNext || this.voices.size > MAX_VOICES - 5) return;
    this.scoreNext = t + 0.45;
    this.duck(0.64, 0.18 + tier * 0.075);
    const root = (perfect ? 220 : 196) * (tier === 1 ? 1.25 : tier === 2 ? 1.5 : 1);
    this.thump(root, 0.22, 0.16, 'triangle', 0.84, 0.08);
    if (tier >= 1) this.thump(root * 1.5, 0.18, 0.11, 'triangle', 1.08, 0.145);
    if (tier >= 2) this.thump(root * 2, 0.24, 0.061, 'square', 0.96, 0.22);
    if (tier >= 3) {
      this.thump(root * 3, 0.38, 0.088, 'triangle', 2, 0.29);
      this.burst({ type: 'bandpass', freq: 630, q: 0.5, dur: 0.78, vol: 0.23, attack: 0.18, sweepTo: 3150 });
      this.react(4, 0.58);
    }
  }

  reward(big: boolean) {
    const t = this.now;
    if (t === null || t < this.rewardNext || this.voices.size > MAX_VOICES - 4) return;
    this.rewardNext = t + 0.65;
    const delay = t < this.scoreNext ? 0.34 : 0;
    this.thump(152, 0.17, 0.19, 'triangle', 0.37, delay);
    this.thump(228, 0.13, 0.14, 'triangle', 0.39, delay + 0.09);
    if (big) this.thump(304, 0.15, 0.13, 'triangle', 0.41, delay + 0.16);
    this.burst({ type: 'bandpass', freq: 3800, q: 0.7, grain: true, vol: 0.36,
      dur: big ? 0.48 : 0.23, sweepTo: 710, delay: delay + (big ? 0.25 : 0.16) });
  }
}
