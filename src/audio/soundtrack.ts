import type { Sound } from './sound';
import { saveSettings, type Settings } from '../ui/settings';

import quipsUrl from './reactions.mp3?url';
import slow from './last-chair.mp3?url';
import riderUrl from './falls.wav?url';

const radio = import.meta.glob<string>('./radio/*.mp3', { eager: true, import: 'default', query: '?url' });
const mixes = [
  { name: 'EDM', songs: ['Blue Hour Lift', 'Double Time', 'Left Foot Late', 'Static Jacket'] },
  { name: 'R&B / Hip-Hop', songs: ['Last Chair', 'Fog on Glass', 'One Good Glove', 'Highway Heart'] },
  { name: 'Rock', songs: ['Rip My Ticket', 'Tow Truck', 'Borrowed Boots', 'Straight to July'] },
];
const hooks = [
  "Kill the headlights. Let the blue come through. / I can feel the whole hill move with you.",
  "My heart runs double when the world goes slow. / One little push and the rooftops go.",
  "Left foot late, right on time. / Cut that corner, steal that line.",
  "Static in my jacket, sparks in my teeth. / Turn it up till the floor drops underneath.",
  "",
  "Left your number in the fog on the glass. / Sun came up, now I'm missing the last.",
  "Two cold fries in a paper sack. / One good glove and a long ride back.",
  "I drew a map in the frost with my sleeve. / You put a heart where the highway leaves.",
  "Rip my ticket, I'm sneaking back in! / Little bit of blood on a big dumb grin!",
  "I've got a motor where my brakes should be. / Tell the tow truck to follow me!",
  "Cheap sunglasses, borrowed boots. / Whole damn mountain on a blown out fuse!",
  "Ocean's frozen, the tide's still high. / Surf that sidewalk straight to July!"
];
const urls = mixes.flatMap(({ songs }) => songs.map(title => title === 'Last Chair' ? slow
  : radio['./radio/' + title.toLowerCase().replaceAll(' ', '-') + '.mp3']));

export function setupSoundtrack(sound: Sound, settings: Settings) {
  const mix = document.querySelector<HTMLSelectElement>('#mix')!;
  const level = document.querySelector<HTMLInputElement>('#mixLevel')!;
  const ride = document.querySelector<HTMLInputElement>('#rideMusic')!;
  ride.checked = settings.rideMusic;
  level.value = String(settings.musicVolume);

  const score = document.querySelector<HTMLSelectElement>('#rideScore')!;
  const listen = document.querySelector<HTMLButtonElement>('#audition')!;
  const panel = document.querySelector<HTMLDetailsElement>('#music')!;
  let timer = 0;
  function stopPreview() {
    clearTimeout(timer);
    timer = 0;
    listen.textContent = 'Listen · 15s';
    sound.preview(false);
  }
  function preview() {
    if (!sound.enabled || !sound.volume || !level.valueAsNumber) {
      stopPreview();
      listen.textContent = 'Raise sound and music volume';
      return;
    }
    sound.start();
    sound.preview(true, level.valueAsNumber);
    listen.textContent = 'Stop preview';
    clearTimeout(timer);
    timer = window.setTimeout(stopPreview, 15000);
  }
  for (const { name } of mixes) mix.add(new Option(name));
  mix.selectedIndex = Math.floor(settings.stationTrack / 4);
  function station(index: number) {
    score.replaceChildren(...mixes[mix.selectedIndex].songs.map(title => new Option(title)));
    score.selectedIndex = index;
    tune();
  }
  function tune() {
    const index = mix.selectedIndex * 4 + score.selectedIndex;
    sound.selectTrack(index);
    document.querySelector('#radioDial')!.textContent =
      mixes[mix.selectedIndex].name + '  /  ' + (score.selectedIndex + 1) + ' of ' + score.length;
    const hook = document.querySelector('#radioHook')!;
    hook.textContent = hooks[index] ? 'Instrumental · ' + hooks[index] : 'Vocal mix';
    if (settings.stationTrack !== index) {
      settings.stationTrack = index;
      saveSettings(settings);
    }
    if (timer) preview();
  }
  function skip() {
    score.selectedIndex = (score.selectedIndex + 1) % score.length;
    tune();
  }
  sound.tracks(urls, riderUrl, quipsUrl, skip);
  station(settings.stationTrack % 4);
  score.onchange = tune;
  document.querySelector('#skipRadio')!.addEventListener('click', skip);
  listen.onclick = () => timer ? stopPreview() : preview();
  panel.addEventListener('toggle', () => { if (!panel.open) stopPreview(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) stopPreview(); });
  new IntersectionObserver(([entry]) => {
    if (!entry.isIntersecting && timer) stopPreview();
  }).observe(panel);
  function mixMusic() {
    sound.musicLevel(ride.checked ? level.valueAsNumber : 0);
  }
  mix.onchange = () => station(0);
  ride.onchange = level.oninput = () => {
    settings.rideMusic = ride.checked;
    settings.musicVolume = level.valueAsNumber;
    if (timer) sound.preview(true, level.valueAsNumber);
    mixMusic();
    saveSettings(settings);
  };
  mixMusic();
}
