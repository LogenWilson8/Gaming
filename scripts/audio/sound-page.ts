// The game's own Sound on a bare page, for stress.cjs.
import { Sound } from '../../src/audio/sound';
(window as unknown as { Sound: typeof Sound }).Sound = Sound;
