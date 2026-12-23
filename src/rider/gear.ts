/**
 * What Hunter can wear and ride. Looks only: colors and prints on the same cut, cloth and board.
 * The first of each is the starter. Apply with RiderSkin.setOutfit and RiderModel.setBoard.
 */
export interface Outfit {
  /** Body, its darker side panels, and its darkest details. */
  main: string; deep: string; dark: string;
  /** Yoke, upper sleeve, leg stripe and beanie cuff, then the shadow in the cuff's ribs and the vent zip on the stripe. */
  yoke: string; yokeDeep: string; vent: string;
  /** Piping, storm flap, hem and cuffs. */
  trim: string;
  /** Lettering and drawn marks. */
  mark: string;
  pants: string; seat: string; knee: string; cuff: string;
  /** Beanie dome: yarn, rib, groove. */
  knit: string; rib: string; groove: string;
  gaiter: string;
  /** Drawn on the body, sleeves and hood under the yoke. */
  print?: 'flurry' | 'belt';
}

export const OUTFITS = {
  'sage-day': {
    main: '#7b8f77', deep: '#566855', dark: '#323d34', yoke: '#d6caae', yokeDeep: '#8b8168', vent: '#8d8468', trim: '#3a3c40', mark: '#e4dac2',
    pants: '#66656b', seat: '#4a494f', knee: '#3b3a40', cuff: '#242428', knit: '#45464c', rib: '#5c5d65', groove: '#17181b', gaiter: '#5c6059',
  },
  'night-lap': {
    main: '#253a5a', deep: '#182841', dark: '#0f1a2b', yoke: '#a3c1d2', yokeDeep: '#647f92', vent: '#647f92', trim: '#1a2331', mark: '#dce8ee',
    pants: '#6d747f', seat: '#4d535e', knee: '#3e434d', cuff: '#23262d', knit: '#2a3c58', rib: '#40557a', groove: '#111a29', gaiter: '#46566b',
    print: 'flurry',
  },
  'rust-belt': {
    main: '#9a4a34', deep: '#703526', dark: '#3b211b', yoke: '#e0d7c4', yokeDeep: '#928a7b', vent: '#928a7b', trim: '#2b2d31', mark: '#eee7d9',
    pants: '#4a4b50', seat: '#36373b', knee: '#2b2c30', cuff: '#1d1e21', knit: '#3b3c41', rib: '#54555b', groove: '#141518', gaiter: '#5e5a55',
    print: 'belt',
  },
} satisfies Record<string, Outfit>;

export interface Board {
  /** Base: ground, bar and pinstripe. */
  base: [string, string, string];
  /** A map design's ground, lines and high snowfields. Without one it is today's ridge and sunset bands. */
  map?: { ground: string; line: string; snow: string; scene: 'route' | 'sunset' };
}

export const BOARDS = {
  'ridge-day': { base: ['#16171b', '#c4161c', '#f4f3ee'] },
  contour: { base: ['#e9e4d8', '#10233a', '#8fb2c5'], map: { ground: '#ece8dd', line: '#10233a', snow: '#a9c6d5', scene: 'route' } },
  'last-light': { base: ['#10233a', '#f08a4b', '#ffbe14'], map: { ground: '#10233a', line: '#8fb2c5', snow: '#1c3858', scene: 'sunset' } },
} satisfies Record<string, Board>;

export type OutfitId = keyof typeof OUTFITS;
export type BoardId = keyof typeof BOARDS;
