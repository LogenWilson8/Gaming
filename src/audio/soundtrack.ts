import type { Sound } from './sound';

/** File references stay local. Only the current song gets a stream. */
export function setupSoundtrack(sound: Sound) {
  const mix = document.querySelector<HTMLSelectElement>('#mix')!;
  const files = document.querySelector<HTMLInputElement>('#songs')!;
  const play = document.querySelector<HTMLButtonElement>('#playSong')!;
  const next = document.querySelector<HTMLButtonElement>('#nextSong')!;
  const level = document.querySelector<HTMLInputElement>('#mixLevel')!;
  const title = document.querySelector('#track')!;
  const lists = Array.from(mix.options, () => ({ tracks: [] as File[], index: 0 }));
  const current = () => lists[mix.selectedIndex];
  const player = new Audio();
  let gain: GainNode | undefined;
  let url = '';

  function refresh() {
    const { tracks, index } = current();
    play.disabled = next.disabled = !tracks.length;
    play.textContent = player.paused ? 'Play' : 'Pause';
    title.textContent = tracks.length ? (index + 1) + ' / ' + tracks.length + ' · ' + tracks[index].name : 'No songs yet';
  }
  function unload() {
    player.pause();
    player.removeAttribute('src');
    player.load();
    if (url) URL.revokeObjectURL(url);
    url = '';
  }
  function start() {
    const { tracks, index } = current();
    if (!tracks.length) return;
    gain ??= sound.connectMusic(player);
    if (!gain) { title.textContent = 'Audio unavailable'; return; }
    gain.gain.value = level.valueAsNumber;
    if (!url) player.src = url = URL.createObjectURL(tracks[index]);
    const active = url;
    void player.play().catch(() => {
      if (active === url && player.paused) {
        refresh();
        title.textContent = 'Unable to play this file. Try Next or choose another song.';
      }
    });
  }
  function advance() {
    const list = current();
    if (!list.tracks.length) return;
    unload();
    list.index = (list.index + 1) % list.tracks.length;
    start();
  }

  document.querySelector('#chooseSongs')!.addEventListener('click', () => files.click());
  files.onchange = () => {
    if (files.files) current().tracks.push(...Array.from(files.files));
    files.value = '';
    refresh();
  };
  mix.onchange = () => { unload(); refresh(); };
  level.oninput = () => { if (gain) gain.gain.setTargetAtTime(level.valueAsNumber, gain.context.currentTime, 0.03); };
  play.onclick = () => player.paused ? start() : player.pause();
  player.onplay = player.onpause = refresh;
  next.onclick = player.onended = advance;
  document.addEventListener('visibilitychange', () => { if (document.hidden) player.pause(); });
  refresh();
}
