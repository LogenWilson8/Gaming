import type { Sound } from './sound';

// Public track links only. The game never requests Spotify audio or account access.
const mixes = [
  {
    name: 'First Chair · EDM',
    songs: [
      ['The Days (NOTION Remix)', 'Chrystal, NOTION', '2FAZskT9yRjp2Oow9szJD8'],
      ['If U Need It', 'Sammy Virji', '2f4TRt1cOXFu2DVUh7PYSg'],
      ['She’s Gone, Dance On', 'Disclosure', '29I9dv9Nq704w0Oc5yFGsR'],
      ['Delilah (Pull Me Out of This)', 'Fred again..', '5j2sMJpSZiiEMiChLkxR7s'],
      ['Glue', 'BICEP', '2aJDlirz6v2a4HREki98cP'],
    ],
  },
  {
    name: 'Golden Hour · R&B',
    songs: [
      ['Doses & Mimosas', 'Cherub', '44CZRkOxv7UItaAUmh8PgN'],
      ['YOU’RE THE ONE', 'KAYTRANADA, Syd', '2kYf8lZWXI4Ajd7ZhVhKhu'],
      ['Lost', 'Frank Ocean', '3GZD6HmiNUhxXYf8Gch723'],
      ['Dark Red', 'Steve Lacy', '3EaJDYHA0KnX88JvDhL9oa'],
      ['Girl (Radio Edit)', 'The Internet, KAYTRANADA', '2gvkz0Cxw7OtEh2d5G9uEC'],
    ],
  },
  {
    name: 'Full Send · Rock',
    songs: [
      ['Smells Like Teen Spirit', 'Nirvana', '5ghIJDpPoe3CfHMGu71E6T'],
      ['Go With the Flow', 'Queens of the Stone Age', '45DElIx0dXqUH4A88yQFdE'],
      ['Tick Tick Boom', 'The Hives', '2KwRk9kZVn0cZQaJXawCWa'],
      ['Joker and the Thief', 'Wolfmother', '2CZAMynlO79PbfLnIpfeaN'],
      ['The Pretender', 'Foo Fighters', '6HNruFQlzQx4ulL4ppRLYI'],
    ],
  },
] as const;

/** File references stay local. Only the current song gets a stream. */
export function setupSoundtrack(sound: Sound) {
  const mix = document.querySelector<HTMLSelectElement>('#mix')!;
  const files = document.querySelector<HTMLInputElement>('#songs')!;
  const play = document.querySelector<HTMLButtonElement>('#playSong')!;
  const next = document.querySelector<HTMLButtonElement>('#nextSong')!;
  const level = document.querySelector<HTMLInputElement>('#mixLevel')!;
  const title = document.querySelector('#track')!;
  const picks = document.querySelector('#songPicks')!;
  for (const { name } of mixes) mix.add(new Option(name));
  function showPicks() {
    picks.replaceChildren();
    for (const [song, artist, id] of mixes[mix.selectedIndex].songs) {
      const row = document.createElement('li');
      const link = document.createElement('a');
      link.href = 'https://open.spotify.com/track/' + id;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      const by = document.createElement('small');
      by.textContent = artist;
      link.append(song, by);
      row.append(link);
      picks.append(row);
    }
  }
  showPicks();
  const lists = mixes.map(() => ({ tracks: [] as File[], index: 0 }));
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
  mix.onchange = () => { unload(); showPicks(); refresh(); };
  level.oninput = () => { if (gain) gain.gain.setTargetAtTime(level.valueAsNumber, gain.context.currentTime, 0.03); };
  play.onclick = () => player.paused ? start() : player.pause();
  player.onplay = player.onpause = refresh;
  next.onclick = player.onended = advance;
  document.addEventListener('visibilitychange', () => { if (document.hidden) player.pause(); });
  refresh();
}
