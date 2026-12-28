/** Player settings, saved on the device. */
export interface Settings {
  sound: boolean;
  stationTrack: number;
  rideMusic: boolean;
  musicVolume: number;
  /** Touch/gamepad steering sensitivity, 0.5 (fine) .. 1.5 (twitchy). */
  stick: number;
  /** Camera distance multiplier. */
  camera: number;
  quality: 'auto' | 'ultra' | 'high' | 'medium' | 'low';
  motionBlur: 'off' | 'subtle' | 'sport';
  daylight: 'morning' | 'midday' | 'golden';
  flurries: boolean;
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
// Uniform shared by snow materials. Auto uses the inexpensive medium effect so
// its adaptive resolution/tier fallback never leaves a High-only shader active.
export const sparkleQuality = { value: 1 };
function syncSparkleQuality(quality: Settings['quality']) {
  sparkleQuality.value = quality === 'high' || quality === 'ultra' ? 2 : quality === 'low' ? 0 : 1;
}

const DEFAULTS: Settings = { sound: true, rideMusic: true, stationTrack: 4, musicVolume: 0.4, stick: 1, camera: 1, quality: 'auto', motionBlur: 'subtle', daylight: 'morning', flurries: false, camStyle: 'dynamic', showFps: false, stance: 'regular', volume: 0.8, headwear: 'beanie', lookSens: 1, name: 'Rider', ...CONTROL_DEFAULTS };

export function loadSettings(): Settings {
  const motionBlur = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches ? 'off' : DEFAULTS.motionBlur;
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const settings: Settings = { ...DEFAULTS, motionBlur, ...JSON.parse(raw) };
      if (settings.motionBlur !== 'sport' && settings.motionBlur !== 'subtle') settings.motionBlur = 'off';
      if (settings.daylight !== 'midday' && settings.daylight !== 'golden') settings.daylight = 'morning';
      if (!Number.isInteger(settings.stationTrack) || settings.stationTrack < 0 || settings.stationTrack >= 12) settings.stationTrack = 4;
      settings.rideMusic = settings.rideMusic !== false;
      if (!Number.isFinite(settings.musicVolume) || settings.musicVolume < 0 || settings.musicVolume > 1) settings.musicVolume = DEFAULTS.musicVolume;
      settings.flurries = settings.flurries === true;
      if (settings.quality === 'ultra' && matchMedia('(pointer: coarse)').matches) settings.quality = 'auto';
      syncSparkleQuality(settings.quality);
      return settings;
    }
  } catch {
    /* private mode or bad data: use defaults */
  }
  syncSparkleQuality(DEFAULTS.quality);
  return { ...DEFAULTS, motionBlur };
}

export function saveSettings(s: Settings) {
  syncSparkleQuality(s.quality);
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* storage unavailable: settings last for this visit only */
  }
}
