import { RUN } from '../config/tuning';

export type RunPhase = 'ready' | 'running' | 'finished';

/**
 * The timed run: waits at the top, starts the clock when you drop in past
 * the start line, and stops it at the finish line at the bottom.
 */
export class RunTimer {
  /** Where the timed run ends on the current trail (slope z). */
  finishZ = RUN.finishZ;
  phase: RunPhase = 'ready';
  time = 0;
  topSpeed = 0;
  onStart: (() => void) | null = null;
  onFinish: (() => void) | null = null;

  reset() {
    this.phase = 'ready';
    this.time = 0;
    this.topSpeed = 0;
  }

  /** z = rider's distance down the slope (slope space), speed in m/s. */
  update(dt: number, z: number, speed: number) {
    if (this.phase === 'ready' && z > RUN.startZ) {
      this.phase = 'running';
      this.onStart?.();
    }
    if (this.phase !== 'running') return;
    this.time += dt;
    this.topSpeed = Math.max(this.topSpeed, speed);
    if (z >= this.finishZ) {
      this.phase = 'finished';
      this.onFinish?.();
    }
  }

  /** 0..1 how far down the course you are. */
  static progress(z: number, finishZ = RUN.finishZ) {
    return Math.max(0, Math.min(1, (z - RUN.startZ) / (finishZ - RUN.startZ)));
  }
}

export function formatTime(t: number) {
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return `${m}:${s < 10 ? '0' : ''}${s.toFixed(1)}`;
}

const BEST_KEY = 'sendit.best.v2';
/** The best score under the old scoring. Only older builds write it, so it survives here and after a rollback. */
const OLD_BEST_KEY = 'sendit.best.v1';
export function loadBest(old = false): number {
  try {
    return Number(localStorage.getItem(old ? OLD_BEST_KEY : BEST_KEY)) || 0;
  } catch {
    return 0;
  }
}
export function saveBest(score: number) {
  try {
    localStorage.setItem(BEST_KEY, String(score));
  } catch {
    /* storage unavailable */
  }
}
