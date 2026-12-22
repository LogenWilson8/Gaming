/**
 * SEND IT sound, synthesised live with Web Audio (no audio files to load):
 *  - carve: filtered noise that hisses louder and brighter with speed and edge
 *  - wind: low rushing noise that builds with speed and in the air
 *  - rail: metallic scrape while grinding
 *  - one-shots: ollie pop, landing thud, bail crunch, crowd cheer
 * Browsers only allow audio after a tap or key press, so start() is called
 * from the first input.
 */
export class Sound {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private noise!: AudioBuffer;
  private carve!: { gain: GainNode; filter: BiquadFilterNode };
  private wind!: { gain: GainNode; filter: BiquadFilterNode };
  private rail!: { gain: GainNode; filter: BiquadFilterNode };
  private _enabled = true;
  private _volume = 0.8;

  get enabled() {
    return this._enabled;
  }
  set enabled(on: boolean) {
    this._enabled = on;
    if (this.ctx) this.master.gain.setTargetAtTime(on ? this._volume : 0, this.ctx.currentTime, 0.05);
  }

  get volume() {
    return this._volume;
  }
  set volume(v: number) {
    this._volume = Math.max(0, Math.min(1, v));
    if (this.ctx) this.master.gain.setTargetAtTime(this._enabled ? this._volume : 0, this.ctx.currentTime, 0.05);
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
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return;
    }
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this._enabled ? this._volume : 0;
    const comp = ctx.createDynamicsCompressor();
    this.master.connect(comp).connect(ctx.destination);

    // Two seconds of white noise, looped by every continuous sound.
    const len = ctx.sampleRate * 2;
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;

    this.carve = this.loop('bandpass', 1800, 0.7);
    this.wind = this.loop('lowpass', 400, 0.5);
    this.rail = this.loop('bandpass', 2600, 9);
    // A second resonance makes the rail ring like steel.
    const ring = ctx.createBiquadFilter();
    ring.type = 'peaking';
    ring.frequency.value = 4300;
    ring.Q.value = 12;
    ring.gain.value = 14;
    this.rail.filter.disconnect();
    this.rail.filter.connect(ring).connect(this.rail.gain);
  }

  private loop(type: BiquadFilterType, freq: number, q: number) {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    src.playbackRate.value = 0.7 + Math.random() * 0.6;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = freq;
    filter.Q.value = q;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    src.connect(filter).connect(gain).connect(this.master);
    src.start();
    return { gain, filter };
  }

  /** Called every frame with the rider's state. */
  update(o: { speed: number; edge: number; onSnow: boolean; inAir: boolean; grinding: boolean; braking: number }) {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    const s = Math.min(1, o.speed / 25);
    // Carve: louder with speed, edge and braking; brighter on a hard edge.
    const carveVol = o.onSnow ? Math.min(0.55, s * 0.35 + Math.abs(o.edge) * 0.18 + o.braking * 0.25) : 0;
    this.carve.gain.gain.setTargetAtTime(carveVol, t, 0.06);
    this.carve.filter.frequency.setTargetAtTime(900 + s * 1400 + Math.abs(o.edge) * 1600 + o.braking * 1200, t, 0.08);
    // Wind: builds with speed, a little stronger in the air.
    const windVol = Math.min(0.5, s * s * 0.45 + (o.inAir ? 0.08 : 0));
    this.wind.gain.gain.setTargetAtTime(windVol, t, 0.2);
    this.wind.filter.frequency.setTargetAtTime(250 + s * 900, t, 0.2);
    // Rail scrape.
    this.rail.gain.gain.setTargetAtTime(o.grinding ? 0.12 + s * 0.15 : 0, t, 0.03);
  }

  private burst(opts: { type: BiquadFilterType; freq: number; q: number; dur: number; vol: number; sweepTo?: number }) {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = opts.type;
    f.frequency.setValueAtTime(opts.freq, t);
    if (opts.sweepTo) f.frequency.exponentialRampToValueAtTime(opts.sweepTo, t + opts.dur);
    f.Q.value = opts.q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(opts.vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + opts.dur);
    src.connect(f).connect(g).connect(this.master);
    src.start(t, Math.random());
    src.stop(t + opts.dur + 0.05);
  }

  private thump(freq: number, dur: number, vol: number) {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(freq, t);
    o.frequency.exponentialRampToValueAtTime(freq * 0.4, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g).connect(this.master);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  /** Board snapping off the snow. */
  pop(charge: number) {
    this.thump(140, 0.12, 0.35 + charge * 0.2);
    this.burst({ type: 'highpass', freq: 2500, q: 0.7, dur: 0.12, vol: 0.25 });
  }

  /** Touchdown: heavier and deeper for bigger impacts. */
  land(impact: number) {
    const k = Math.min(1, impact / 10);
    this.thump(90 - k * 30, 0.25 + k * 0.2, 0.3 + k * 0.5);
    this.burst({ type: 'lowpass', freq: 1800, q: 0.5, dur: 0.3 + k * 0.3, vol: 0.25 + k * 0.4, sweepTo: 300 });
  }

  /** Clunk onto a rail or box. */
  railOn() {
    this.thump(220, 0.15, 0.3);
    this.burst({ type: 'bandpass', freq: 3200, q: 6, dur: 0.25, vol: 0.4 });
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
  }

  /** Crowd roar, bigger for bigger tricks (tier 0–3). */
  cheer(tier: number) {
    const ctx = this.ctx;
    if (!ctx || tier < 1) return;
    const dur = 1 + tier * 0.6;
    const vol = 0.08 + tier * 0.07;
    // Several formant-ish bands of noise swelling together read as voices.
    for (const f of [500, 900, 1500, 2600]) {
      const t = ctx.currentTime;
      const src = ctx.createBufferSource();
      src.buffer = this.noise;
      src.playbackRate.value = 0.9 + Math.random() * 0.2;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = f * (0.95 + Math.random() * 0.1);
      bp.Q.value = 3;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(vol, t + 0.25);
      g.gain.setTargetAtTime(0.0001, t + dur * 0.45, dur * 0.25);
      // A little flutter so it sounds alive.
      const lfo = ctx.createOscillator();
      lfo.frequency.value = 5 + Math.random() * 4;
      const lg = ctx.createGain();
      lg.gain.value = vol * 0.3;
      lfo.connect(lg).connect(g.gain);
      src.connect(bp).connect(g).connect(this.master);
      src.start(t, Math.random());
      lfo.start(t);
      src.stop(t + dur + 0.5);
      lfo.stop(t + dur + 0.5);
    }
  }
}
