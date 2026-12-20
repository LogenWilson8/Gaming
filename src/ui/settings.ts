/** Player settings, saved on the device. */
export interface Settings {
  sound: boolean;
  /** Touch/gamepad steering sensitivity, 0.5 (fine) .. 1.5 (twitchy). */
  stick: number;
  /** Camera distance multiplier. */
  camera: number;
  quality: 'auto' | 'high' | 'medium' | 'low';
  /** Dynamic: landing kick, big-air framing, speed shake. Steady: none of that. */
  camStyle: 'dynamic' | 'steady';
  /** Which foot leads. */
  stance: 'regular' | 'goofy';
  /** Camera look-around (drag / right stick) speed. */
  lookSens: number;
  /** Master volume 0..1. */
  volume: number;
  /** Helmet or beanie. */
  headwear: 'helmet' | 'beanie';
  /** Frame-rate readout in the corner. */
  showFps: boolean;
  /** Name shown on shared scores and challenges. */
  name: string;
  /** Phone and touch action buttons: Compact, Standard or Large. */
  controlSize: ControlSize;
  /** Button opacity 0.3 (faint) .. 1 (solid). */
  controlOpacity: number;
}

export type ControlSize = 'compact' | 'standard' | 'large';
/** Button size multiplier per preset (CSS variable --ctl-scale). */
export const CONTROL_SCALE: Record<ControlSize, number> = { compact: 0.8, standard: 1, large: 1.25 };
export const CONTROL_DEFAULTS = { controlSize: 'standard' as ControlSize, controlOpacity: 1 };

const KEY = 'sendit.settings.v1';
const DEFAULTS: Settings = { sound: true, stick: 1, camera: 1, quality: 'auto', camStyle: 'dynamic', showFps: false, stance: 'regular', volume: 0.8, headwear: 'helmet', lookSens: 1, name: 'Rider', ...CONTROL_DEFAULTS };

export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return { ...DEFAULTS, ...JSON.parse(raw) };
  } catch {
    /* private mode or bad data: use defaults */
  }
  return { ...DEFAULTS };
}

export function saveSettings(s: Settings) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* storage unavailable: settings last for this visit only */
  }
}
