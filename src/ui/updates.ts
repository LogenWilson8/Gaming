/** What is new, in the player's words, for the Updates tab. How to add to it: "Version and updates" in docs/GAME_DETAILS.md. */
interface Update {
  title: string;
  text: string;
  /** The merged pull requests that shipped it. Not shown: they are how a line is checked. */
  prs: number[];
}

/** Newest first. The day is the merge day in California, like the build's own date. Only list what is live. */
const UPDATES: { day: string; items: Update[] }[] = [
  {
    day: '2026-12-25',
    items: [
      { title: 'Cleaner takeoffs on Mountain Run', text: 'Hunter no longer drops or crashes in midair just past the jumps. Slow jumps carry further.', prs: [135] },
      { title: 'Hunter gets hyped', text: 'Hunter claps, knocks on the helmet or throws both hands at the sky before a run. Start riding any time.', prs: [134] },
      { title: 'Direct air control', text: 'Hold a direction as you let go of JUMP and the spin or flip starts at once. Let go to slow it down.', prs: [133] },
    ],
  },
  {
    day: '2026-12-24',
    items: [
      { title: 'Menus on an upright phone', text: 'The menus now work with the phone held upright. Turn it sideways to ride.', prs: [131] },
      { title: 'iPhone app screen fix', text: 'A fix for the strip across the top after turning the phone, and for taps that landed in the wrong place.', prs: [129] },
    ],
  },
  {
    day: '2026-12-23',
    items: [
      { title: 'Rider badges', text: 'Six badges to earn by finishing runs. Stats shows each one and what is still missing.', prs: [128] },
      { title: 'Rider levels', text: 'Finish a run to earn XP. Riding all the way down, clean tricks and variety earn more. It never changes your score or coins.', prs: [126, 127] },
      { title: 'Clean landings build combos', text: 'A sketchy landing keeps half its points but no longer raises the multiplier. Older scores are kept and labelled.', prs: [125] },
      { title: 'Close tricks pay more', text: 'Land a trick that passed close to a tree, rock or marker, or low over the snow upside down.', prs: [124] },
      { title: 'Mix up your tricks', text: 'Butters and repeated tricks fade faster. Older scores are kept and labelled.', prs: [123] },
      { title: 'Give feedback', text: 'The end of a run has a link to a short, anonymous feedback form.', prs: [122] },
      { title: 'What is new, and what is next', text: 'The Updates tab, and a look at what is coming soon.', prs: [121] },
      { title: 'New share picture and icon', text: 'Links to the game carry a new picture, and the app icon matches the menu.', prs: [120] },
      { title: 'The shop is open', text: 'Spend coins on two outfits and two boards. They change how you look, not how you ride.', prs: [118, 119] },
      { title: 'Coins', text: 'Finish a run to earn them. Your first finish on each trail pays extra.', prs: [117] },
      { title: 'New ride sounds', text: 'Groomed snow, powder, rails and boxes each sound different, and big landings hit harder.', prs: [116] },
      { title: 'Hunter moves with weight', text: 'Hips, arms and head follow the ride, and switch looks right.', prs: [113] },
      { title: 'Rail and box camera', text: 'The Cinematic camera gives rail and box tricks their own shots.', prs: [112] },
      { title: 'Faster pipe landings', text: 'A clean drop back into the pipe keeps more of your speed.', prs: [114] },
      { title: 'Powder when you brake', text: 'Braking throws up a soft cloud of snow.', prs: [111] },
      { title: 'New look', text: 'The menus, score and buttons now match, like a snowboard magazine.', prs: [109, 110] },
    ],
  },
  {
    day: '2026-12-22',
    items: [
      { title: 'Late flips onto rails', text: 'A flip that is nearly all the way round now catches the rail or box more often.', prs: [108] },
      { title: 'Deep powder', text: 'Your board cuts a real trench through loose snow.', prs: [106, 107] },
      { title: 'Smoother ramps and landings', text: 'Fixed a hitch on the way up ramps and one after the first Alpine Park jump.', prs: [102, 103] },
      { title: 'Bigger crashes', text: 'Splat on trees and walls, tumble off rocks, or slide out and spring back up. Some small Alpine Park trees snap.', prs: [92, 93, 95] },
      { title: 'New clothes for Hunter', text: 'A new jacket, pants, gloves, goggles and helmet, easier to see while you ride.', prs: [99, 100] },
      { title: 'A sharper mountain', text: 'Warmer sun, bluer shade and more detail on both trails.', prs: [98, 101] },
    ],
  },
  {
    day: '2026-12-21',
    items: [
      { title: 'Steer the snowball', text: 'Roll up in a crash and the stick still steers you.', prs: [91] },
      { title: 'Landings with style', text: 'Perfect, big and sketchy landings each look different.', prs: [87] },
      { title: 'Close calls', text: 'Fly close past a marker in Alpine Park and time slows down.', prs: [77] },
    ],
  },
];

const longDay = (day: string) => new Date(day + 'T00:00Z').toLocaleDateString('en-US', { timeZone: 'UTC', month: 'long', day: 'numeric', year: 'numeric' });

function add(parent: HTMLElement, tag: string, text = '') {
  const el = document.createElement(tag);
  el.textContent = text;
  return parent.appendChild(el);
}

/** Version, commit and commit day of this page, stamped at build time by vite.config.ts. Empty when unknown. */
export const build = document.querySelector<HTMLMetaElement>('meta[name=build]')?.content.split(' ') ?? [];

/** Fills the Updates tab once. */
export function renderUpdates(pane: HTMLElement) {
  if (pane.childElementCount) return;
  const [version, commit, day] = build;
  add(pane, 'h2', 'Version & Updates');
  const now = add(pane, 'p');
  now.className = 'build';
  add(now, 'b', version ? `Version ${version}` : 'Version unknown');
  add(now, 'span', commit ? `Build ${commit}, ${longDay(day)}` : 'Build unknown');
  for (const { day, items } of UPDATES) {
    add(pane, 'h3', longDay(day));
    const list = add(pane, 'ul');
    for (const { title, text } of items) {
      const li = add(list, 'li');
      add(li, 'b', title);
      add(li, 'span', text);
    }
  }
}
