// Last Chair has cyclic padding. New cuts have their own fades.
export class RideMusic {
  private level: GainNode;
  private buffer?: AudioBuffer;
  private source?: AudioBufferSourceNode;
  private loading = false;
  private selected = false;
  private offset = 0;
  private started = 0;
  private stopTimer = 0;
  private target = 0;
  private attempts = 0;

  constructor(private ctx: AudioContext, private url: string, master: AudioNode, private next: () => void) {
    this.level = ctx.createGain();
    this.level.gain.value = 0;
    this.level.connect(master);
  }

  private async load() {
    this.loading = true;
    this.attempts++;
    try {
      const bytes = await fetchClip(this.url);
      const decoder = new OfflineAudioContext(2, 1, 24000);
      const buffer = await decoder.decodeAudioData(bytes);
      this.attempts = 0;
      if (!this.target) return;
      this.buffer = buffer;
      if (this.target) this.play();
    } catch {
      // Offline or unsupported decoder. Allow another try on a subsequent gesture.
    } finally {
      this.loading = false;
    }
  }

  private play() {
    const t = this.ctx.currentTime;
    if (!this.source) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.buffer!;
      const trim = this.buffer!.duration > 60 ? (this.buffer!.duration - 60) / 2 : 0;
      const length = this.buffer!.duration - trim * 2;
      src.connect(this.level);
      src.onended = () => {
        if (src !== this.source) return;
        src.disconnect();
        this.source = this.buffer = undefined;
        this.offset = 0;
        if (this.target) this.next();
      };
      src.start(t, trim + this.offset, length - this.offset);
      this.started = t;
      this.source = src;
      this.level.gain.setValueAtTime(0, t);
    }
    this.level.gain.setTargetAtTime(this.target, t, 0.065);
  }

  /** Called only on transitions. Rapid pause/resume reverses the fade in place. */
  mix(target: number, selected: boolean) {
    this.selected = selected;
    if (!selected) this.offset = 0;
    if (target === this.target && (!target || this.source)) return;
    this.target = target;
    clearTimeout(this.stopTimer);
    if (target) {
      if (this.buffer) this.play();
      else if (!this.loading && this.attempts < 3) void this.load();
    } else if (this.source) {
      this.level.gain.setTargetAtTime(0, this.ctx.currentTime, 0.022);
      this.stopTimer = window.setTimeout(() => {
        if (this.target || !this.source) return;
        if (this.selected) this.offset = (this.offset + this.ctx.currentTime - this.started) % Math.min(60, this.buffer!.duration);
        this.source.stop();
        this.source.disconnect();
        this.source = this.buffer = undefined;
      }, 210);
    }
  }
}

export async function fetchClip(url: string) {
  const response = await fetch(url);
  if (!response.ok) throw Error('Audio unavailable');
  return response.arrayBuffer();
}
