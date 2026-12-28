/**
 * Share links and friend challenges. There is no server: a score travels
 * inside the link (?beat4=, ?from=, ?trail=), and the friend who opens it has
 * that score to beat on the same trail.
 *
 * Links with ?beat=, ?beat2= and ?beat3= carry scores from older rules. They still
 * open, but that score is only shown. The new name also makes older builds
 * ignore new links instead of comparing them by their own rules.
 *
 * Scores in a link are not verified. Anyone can type a number into a URL.
 */

/** Which scoring rules a score was made under. Scores compare only within one set. */
export type Rules = 1 | 2 | 3 | 4;
/** Today's: 2 changed butters and repeats (2026-12-23), 3 replaced the flat close call with close tricks, 4 stopped sketchy landings from raising the multiplier. */
export const RULES: Rules = 4;
/** Newest first. */
export const OLD_RULES: readonly Rules[] = [3, 2, 1];
export const ruleName = (rules: Rules) => `Version ${rules} scoring`;
const LINK: Record<Rules, string> = { 1: 'beat', 2: 'beat2', 3: 'beat3', 4: 'beat4' };

export interface Challenge {
  /** The score to beat. */
  score: number;
  /** Display name of whoever set it. */
  from: string;
  /** Trail the score was made on: 'run', 'alpine' or 'country'. */
  trail: string;
  /** Not today's: shown with a label, never compared. */
  rules: Rules;
}

export const DEFAULT_NAME = 'Rider';

const fmt = (n: number) => Math.round(n).toLocaleString('en-US');

/** Short, plain names so they fit on the HUD and in a link. */
export function cleanName(raw: string): string {
  const s = raw.replace(/[^\p{L}\p{N} _-]/gu, '').trim().slice(0, 14).trim();
  return s || DEFAULT_NAME;
}

function cleanTrail(raw: string | null | undefined): 'run' | 'alpine' | 'country' {
  return raw === 'country' || raw === 'alpine' ? raw : 'run';
}

/** The challenge a friend sent in the address, if any. */
export function readIncomingChallenge(search: string = location.search): Challenge | null {
  const p = new URLSearchParams(search);
  const rules = [RULES, ...OLD_RULES].find((r) => p.has(LINK[r])) ?? 1;
  const score = Number(p.get(LINK[rules]));
  if (!Number.isFinite(score) || score <= 0 || score > 1e9) return null;
  return { score: Math.round(score), from: cleanName(p.get('from') ?? ''), trail: cleanTrail(p.get('trail')), rules };
}

/** A link to this game that sets the score for a friend to beat. */
export function buildShareUrl(score: number, name: string, trail: string): string {
  const u = new URL(location.href);
  u.search = '';
  u.hash = '';
  u.searchParams.set(LINK[RULES], String(Math.round(score)));
  u.searchParams.set('from', cleanName(name));
  u.searchParams.set('trail', cleanTrail(trail));
  return u.toString();
}

/** Opens the system share sheet where there is one, otherwise copies the text and link. */
export async function shareScore(text: string, url: string): Promise<'shared' | 'copied' | 'cancelled' | 'failed'> {
  const nav = navigator as Navigator & { share?: (d: ShareData) => Promise<void> };
  if (nav.share) {
    try {
      await nav.share({ title: 'SEND IT', text, url });
      return 'shared';
    } catch (e) {
      if ((e as Error).name === 'AbortError') return 'cancelled';
      // anything else: fall through to copying
    }
  }
  try {
    await navigator.clipboard.writeText(`${text} ${url}`);
    return 'copied';
  } catch {
    return 'failed';
  }
}

/** A score from older rules, for the HUD and the results. */
export const oldLine = (c: Challenge) => `${c.from}'s ${fmt(c.score)} · version ${c.rules} scoring`;

/** How a finished run compares with the challenge. */
export function beatLine(c: Challenge, score: number): { won: boolean; text: string } {
  if (c.rules !== RULES) return { won: false, text: `${oldLine(c)}, not compared` };
  const diff = Math.round(score) - c.score;
  if (diff > 0) return { won: true, text: `You beat ${c.from}'s ${fmt(c.score)} by ${fmt(diff)}` };
  if (diff === 0) return { won: false, text: `Tied with ${c.from}'s ${fmt(c.score)}` };
  return { won: false, text: `${c.from}'s ${fmt(c.score)} is ${fmt(-diff)} ahead` };
}

/** Points still needed to beat the challenge, given the score so far. */
export function pointsToGo(c: Challenge, total: number): number {
  return Math.max(0, c.score - Math.round(total));
}

/** A score a friend sent you, kept on this device. */
export interface FriendScore {
  name: string;
  score: number;
  trail: string;
}

const friendsKey = (rules: Rules) => `sendit.friends.v${rules}`;
/** Old links opened since their rules ended. The list itself is the older builds' own: never written here. */
const lateKey = (rules: Rules) => `${friendsKey(rules)}.late`;
const MAX_FRIENDS = 20;

function readFriends(key: string): FriendScore[] {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(key) || '[]');
    if (!Array.isArray(raw)) return [];
    return raw
      .filter((f): f is FriendScore => typeof f?.name === 'string' && typeof f?.score === 'number' && typeof f?.trail === 'string')
      .slice(0, MAX_FRIENDS);
  } catch {
    return [];
  }
}

const same = (a: FriendScore, b: FriendScore) => a.name === b.name && a.score === b.score && a.trail === b.trail;

/** Scores friends have sent you, best first, under one set of rules. */
export function loadFriends(rules: Rules = RULES): FriendScore[] {
  // An older build, after a rollback, can list a link that is in the late list too: show it once, leave both lists alone.
  const all = [...readFriends(friendsKey(rules)), ...(rules === RULES ? [] : readFriends(lateKey(rules)))];
  return all.filter((f, i) => all.findIndex((g) => same(f, g)) === i).sort((a, b) => b.score - a.score);
}

/** Adds a challenge's score to the friends list (no duplicates). */
export function rememberFriend(c: Challenge) {
  const sent = { name: c.from, score: c.score, trail: c.trail };
  if (loadFriends(c.rules).some((f) => same(f, sent))) return;
  const key = c.rules === RULES ? friendsKey(RULES) : lateKey(c.rules);
  const kept = [...readFriends(key), sent].sort((a, b) => b.score - a.score).slice(0, MAX_FRIENDS);
  try {
    localStorage.setItem(key, JSON.stringify(kept));
  } catch {
    /* storage unavailable */
  }
}
