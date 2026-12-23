/**
 * SEND IT sound, synthesised live with Web Audio (no audio files to load):
 *  - edge: grainy scrape on groomed snow, louder and brighter with speed and load
 *  - powder: the same ride in loose snow, a low soft rush instead of a scrape
 *  - wind: low rushing noise that builds with speed and in the air
 *  - metal: ringing steel on a rail, a lower hollow slide on a box
 *  - one-shots: ollie pop, landings, clanks, bail crunch, crowd cheer
 * Browsers only allow audio after a tap or key press, so start() is called
 * from the first input.
 *
 * Wiring: loops -> bed (dips under a landing) and one-shots -> hits, both -> ride
 * (silent while paused) -> master (mute and volume). Music joins at master.
 */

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
  inAir: boolean;
  metal: 'rail' | 'box' | null;
  /** Paused, or at the main menu, where the frame loop soon stops calling. */
  paused: boolean;
}

/** One-shot sources that may exist at once, counting those still fading out. A landing is 3 or 4, a cheer 8. With the four loops: 24. */
const MAX_VOICES = 20;
/** A whispered breath on hard hits. Off until somebody has listened to it. */
const BREATH: boolean = false;
/** Seconds between two breaths, so they stay a surprise. */
const BREATH_GAP = 7;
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
  private edge!: { gain: Loop; tone: Dial };
  private powder!: { gain: Loop; tone: Dial };
  private wind!: { gain: Loop; tone: Dial };
  private metal!: { gain: Loop; bands: BiquadFilterNode[]; kind: 'rail' | 'box' };
  private loops: Loop[] = [];
  /** Every one-shot source that has not ended yet, faded or not, and where it plays. */
  private readonly voices = new Map<AudioScheduledSourceNode, { out: GainNode; live: number }>();
  private restTimer = 0;
  private paused = false;
  private cheerEnd = 0;
  private breathNext = 0;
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

  get enabled() {
    return this._enabled;
  }
  set enabled(on: boolean) {
    this._enabled = on;
    this.applyLevel();
  }

  get volume() {
    return this._volume;
  }
  set volume(v: number) {
    this._volume = Math.max(0, Math.min(1, v));
    this.applyLevel();
  }
  private applyLevel() {
    if (!this.ctx) return;
    this.master.gain.setTargetAtTime(this._enabled ? this._volume : 0, this.ctx.currentTime, 0.05);
    this.rest();
  }

  /** Paused, hidden, muted or at volume 0: nobody hears the ride. */
  private get silent() {
    return this.paused || !this._enabled || !this._volume;
  }

  /** Once a silence has faded in, unplug the loops. update() plugs them back in, under the fade back up. */
  private rest() {
    clearTimeout(this.restTimer);
    if (this.silent) this.restTimer = window.setTimeout(() => { for (const l of this.loops) l.unplug(); }, 400);
  }

  /** Route a streaming element through the same mute, volume and limiter as the board. */
  connectMusic(player: HTMLAudioElement) {
    this.start();
    if (!this.ctx) return;
    const gain = this.ctx.createGain();
    this.ctx.createMediaElementSource(player).connect(gain).connect(this.master);
    return gain;
  }

  /** Create the audio graph (must be called from a user gesture). */
  start() {
    if (this.ctx) {
      // Suspended, or taken by a call on iOS ("interrupted").
      if (this.ctx.state !== 'running') void this.ctx.resume().catch(() => undefined);
      return;
    }
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this._enabled ? this._volume : 0;
    const comp = ctx.createDynamicsCompressor();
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
    this.edge = this.loop(this.grain, 'bandpass', 2200, 0.8, 0.05);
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
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.pause(true); });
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
    return { gain: new Loop(this.looped(buffer), [filter], gain.gain, tau), tone: new Dial(filter.frequency, tau, 12) };
  }

  /** Called every frame with the rider's state. */
  update(o: Readonly<RideSound>) {
    const ctx = this.ctx;
    if (!ctx) return;
    const paused = o.paused || document.hidden;
    if (paused !== this.paused) this.pause(paused);
    if (this.silent || ctx.state !== 'running') return;
    const t = ctx.currentTime;
    const s = Math.min(1, o.speed / 25);
    // A board standing still is silent however hard it is tipped.
    const moving = Math.min(1, o.speed / 4);
    // How hard the snow is being pushed: a carve, more so at speed, or a skid.
    const load = Math.min(1, Math.abs(o.edge) * (0.35 + 0.65 * s) + Math.min(1, o.slip / 6) * 0.45 + o.braking * 0.5);
    const snow = o.onSnow ? moving : 0;
    this.edge.gain.to(snow * (1 - o.loose) * (0.07 + s * 0.2 + load * 0.75), t);
    this.edge.tone.to(1500 + s * 1500 + load * 2300, t);
    this.powder.gain.to(snow * o.loose * (0.2 + s * 0.4 + load * 0.7), t);
    this.powder.tone.to(260 + s * 420 + load * 520, t);
    // Wind: builds with speed, a little stronger in the air.
    this.wind.gain.to(Math.min(0.5, s * s * 0.45 + (o.inAir ? 0.08 : 0)), t);
    this.wind.tone.to(250 + s * 900, t);
    if (o.metal && o.metal !== this.metal.kind) {
      const m = METAL[(this.metal.kind = o.metal)];
      for (let i = 0; i < 3; i++) {
        this.metal.bands[i].frequency.setTargetAtTime(m.f[i], t, 0.01);
        this.metal.bands[i].Q.setTargetAtTime(m.q, t, 0.01);
      }
    }
    this.metal.gain.to(o.metal ? moving * (o.metal === 'rail' ? 0.85 + s * 0.9 : 0.4 + s * 0.5) : 0, t);
  }

  /** Pausing fades the ride out and ends every one-shot. Music and menus carry on. */
  private pause(on: boolean) {
    this.paused = on;
    this.ride.gain.setTargetAtTime(on ? 0 : 1, this.ctx!.currentTime, 0.02);
    if (on) this.reset();
    this.rest();
  }

  /** A new run or a pause: every one-shot still sounding fades out and ends. */
  reset() {
    const old = this.hits;
    if (!old?.live) return;
    const t = this.ctx!.currentTime;
    // The old bus takes the fade with it, so the next sound starts at full level.
    this.hits = { out: this.bus(this.ride), live: 0 };
    old.out.gain.setTargetAtTime(0, t, 0.012);
    for (const [v, bus] of this.voices) if (bus === old) v.stop(t + 0.08);
    this.cheerEnd = 0;
  }

  /** The clock to play a one-shot on. Null, before anything is made, when nobody would hear it, too much already sounds, or it would pile up until the browser wakes the sound. */
  private get now() {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running' || this.silent || this.voices.size >= MAX_VOICES) return null;
    return ctx.currentTime;
  }

  /** Start a one-shot, and take it apart when it ends. */
  private voice(src: AudioScheduledSourceNode, out: GainNode, at: number, dur: number, heard = true) {
    const bus = this.hits;
    if (heard) out.connect(bus.out);
    this.voices.set(src, bus);
    bus.live++;
    src.onended = () => {
      this.voices.delete(src);
      src.disconnect();
      out.disconnect();
      if (!--bus.live && bus !== this.hits) bus.out.disconnect();
    };
    if (src instanceof AudioBufferSourceNode) src.start(at, this.random());
    else src.start(at);
    src.stop(at + dur + 0.05);
  }

  private burst(opts: { type: BiquadFilterType; freq: number; q: number; dur: number; vol: number; sweepTo?: number; grain?: boolean }) {
    const t = this.now;
    if (t === null) return;
    const ctx = this.ctx!, src = ctx.createBufferSource(), g = ctx.createGain();
    src.buffer = opts.grain ? this.grain : this.noise;
    const f = this.filter(opts.type, opts.freq, opts.q);
    if (opts.sweepTo) {
      f.frequency.setValueAtTime(opts.freq, t);
      f.frequency.exponentialRampToValueAtTime(opts.sweepTo, t + opts.dur);
    }
    g.gain.setValueAtTime(opts.vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + opts.dur);
    src.connect(f).connect(g);
    this.voice(src, g, t, opts.dur);
  }

  private thump(freq: number, dur: number, vol: number, type: OscillatorType = 'sine', drop = 0.4) {
    const t = this.now;
    if (t === null) return;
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

  /** Board snapping off the snow. */
  pop(charge: number) {
    this.thump(140, 0.12, 0.35 + charge * 0.2);
    this.burst({ type: 'highpass', freq: 2500, q: 0.7, dur: 0.12, vol: 0.25 });
  }

  /** Touchdown: heavier and deeper for bigger impacts. `loose` as in RideSound, or 'metal'. */
  land(impact: number, loose: number | 'metal' = 0) {
    const t = this.now;
    if (t === null) return;
    const k = Math.min(1, impact / 10), vary = 0.94 + this.random() * 0.12;
    // The body's weight, and a knock higher up that a phone speaker can still play.
    this.thump((86 - k * 26) * vary, 0.24 + k * 0.26, 0.32 + k * 0.5, 'sine', 0.5);
    if (loose === 'metal') {
      this.thump(230 * vary, 0.1, 0.16 + k * 0.2, 'triangle', 0.7);
      this.clank(0.05 + k * 0.08);
    } else {
      this.thump((190 - loose * 60) * vary, 0.09 + loose * 0.05, (0.2 + k * 0.34) * (1 - loose * 0.4), 'triangle', 0.5);
      // Groomed snow cracks, loose snow gives way with a long soft whump.
      this.burst(loose > 0.5
        ? { type: 'lowpass', freq: 1100 * vary, q: 0.4, dur: 0.4 + k * 0.4, vol: 0.4 + k * 0.6, sweepTo: 180 }
        : { type: 'lowpass', freq: 3600 * vary, q: 0.5, dur: 0.18 + k * 0.24, vol: 0.32 + k * 0.45, sweepTo: 420, grain: true });
    }
    // The ride ducks under the hit for a moment, which is what makes it land.
    const dip = this.bed.gain;
    dip.cancelScheduledValues(t);
    dip.setTargetAtTime(1 - 0.6 * k, t, 0.008);
    dip.setTargetAtTime(1, t + 0.09, 0.14);
    if (impact > 7) this.breath(0.05 + k * 0.05);
  }

  /** Steel ringing for a moment. */
  private clank(vol: number) {
    const vary = 0.97 + this.random() * 0.06;
    this.thump(690 * vary, 0.3, vol, 'sine', 0.995);
    this.thump(1870 * vary, 0.2, vol * 0.7, 'sine', 0.995);
  }

  /** Clunk onto a rail or box. */
  railOn(kind: 'rail' | 'box' = 'rail') {
    const box = kind === 'box';
    this.thump(box ? 150 : 220, 0.15, box ? 0.45 : 0.3, box ? 'triangle' : 'sine');
    this.burst({ type: 'bandpass', freq: box ? 900 : 3200, q: box ? 2 : 6, dur: box ? 0.14 : 0.25, vol: 0.4 });
    if (!box) this.clank(0.13);
  }

  /** Air knocked out of the rider: whispered, never a sung note, and rarely. */
  private breath(vol: number) {
    const t = this.now;
    if (!BREATH || t === null || t < this.breathNext) return;
    this.breathNext = t + BREATH_GAP + this.random() * 5;
    const ctx = this.ctx!, src = ctx.createBufferSource(), g = ctx.createGain(), at = t + 0.07, dur = 0.26 + this.random() * 0.1;
    src.buffer = this.noise;
    const size = 0.92 + this.random() * 0.16;
    // The throat's own resonances, closing from "ha" toward "oof".
    for (const [from, to, level] of [[720, 420, 1], [1250, 880, 0.6], [2600, 2300, 0.25]]) {
      const f = this.filter('bandpass', from * size, 5), l = ctx.createGain();
      f.frequency.setValueAtTime(from * size, at);
      f.frequency.exponentialRampToValueAtTime(to * size, at + dur);
      l.gain.value = level;
      src.connect(f).connect(l).connect(g);
    }
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(vol * 5, at + 0.035);
    g.gain.exponentialRampToValueAtTime(0.001, at + dur);
    this.voice(src, g, at, dur);
  }

  /** A small trunk snapping: a dry crack over a short knock. */
  crack() {
    this.thump(160, 0.16, 0.55);
    this.burst({ type: 'bandpass', freq: 1900, q: 1.2, dur: 0.16, vol: 0.7, sweepTo: 600 });
  }

  /** Wipeout. */
  bail() {
    this.thump(70, 0.5, 0.7);
    this.burst({ type: 'lowpass', freq: 2500, q: 0.4, dur: 0.9, vol: 0.6, sweepTo: 200 });
    this.breath(0.11);
  }

  /** Crowd roar, bigger for bigger tricks (tier 0–3). */
  cheer(tier: number) {
    const now = this.now;
    // One crowd at a time, and only with room for all of it.
    if (now === null || tier < 1 || now < this.cheerEnd || this.voices.size + 8 > MAX_VOICES) return;
    const ctx = this.ctx!;
    const dur = 1 + tier * 0.6;
    this.cheerEnd = now + dur + 0.5;
    const vol = 0.08 + tier * 0.07;
    // Several formant-ish bands of noise swelling together read as voices.
    for (const f of [500, 900, 1500, 2600]) {
      const t = now;
      const src = ctx.createBufferSource();
      src.buffer = this.noise;
      src.playbackRate.value = 0.9 + this.random() * 0.2;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = f * (0.95 + this.random() * 0.1);
      bp.Q.value = 3;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(vol, t + 0.25);
      g.gain.setTargetAtTime(0.0001, t + dur * 0.45, dur * 0.25);
      // A little flutter so it sounds alive.
      const lfo = ctx.createOscillator();
      lfo.frequency.value = 5 + this.random() * 4;
      const lg = ctx.createGain();
      lg.gain.value = vol * 0.3;
      lfo.connect(lg).connect(g.gain);
      src.connect(bp).connect(g);
      this.voice(src, g, t, dur + 0.45);
      this.voice(lfo, lg, t, dur + 0.45, false); // it only moves the level
    }
  }
}
