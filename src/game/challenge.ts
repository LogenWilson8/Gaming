/**
 * Share links and friend challenges. There is no server: a score travels
 * inside the link (?beat=, ?from=, ?trail=), and the friend who opens it has
 * that score to beat on the same trail.
 *
 * Scores in a link are not verified. Anyone can type a number into a URL.
 */

export interface Challenge {
  /** The score to beat. */
  score: number;
  /** Display name of whoever set it. */
  from: string;
  /** Trail the score was made on: 'run' or 'alpine'. */
  trail: string;
}

export const DEFAULT_NAME = 'Rider';

const fmt = (n: number) => Math.round(n).toLocaleString('en-US');

/** Short, plain names so they fit on the HUD and in a link. */
export function cleanName(raw: string): string {
  const s = raw.replace(/[^\p{L}\p{N} _-]/gu, '').trim().slice(0, 14).trim();
  return s || DEFAULT_NAME;
}

function cleanTrail(raw: string | null | undefined): 'run' | 'alpine' {
  return raw === 'alpine' ? 'alpine' : 'run';
}

/** The challenge a friend sent in the address, if any. */
export function readIncomingChallenge(search: string = location.search): Challenge | null {
  const p = new URLSearchParams(search);
  if (!p.has('beat')) return null;
  const score = Number(p.get('beat'));
  if (!Number.isFinite(score) || score <= 0 || score > 1e9) return null;
  return { score: Math.round(score), from: cleanName(p.get('from') ?? ''), trail: cleanTrail(p.get('trail')) };
}

/** A link to this game that sets the score for a friend to beat. */
export function buildShareUrl(score: number, name: string, trail: string): string {
  const u = new URL(location.href);
  u.search = '';
  u.hash = '';
  u.searchParams.set('beat', String(Math.round(score)));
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

/** How a finished run compares with the challenge. */
export function beatLine(c: Challenge, score: number): { won: boolean; text: string } {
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

const FRIENDS_KEY = 'sendit.friends.v1';
const MAX_FRIENDS = 20;

/** Scores friends have sent you, best first. */
export function loadFriends(): FriendScore[] {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(FRIENDS_KEY) || '[]');
    if (!Array.isArray(raw)) return [];
    return raw
      .filter((f): f is FriendScore => typeof f?.name === 'string' && typeof f?.score === 'number' && typeof f?.trail === 'string')
      .slice(0, MAX_FRIENDS);
  } catch {
    return [];
  }
}

/** Adds a challenge's score to the friends list (no duplicates). */
export function rememberFriend(c: Challenge): FriendScore[] {
  const list = loadFriends();
  if (!list.some((f) => f.name === c.from && f.score === c.score && f.trail === c.trail)) {
    list.push({ name: c.from, score: c.score, trail: c.trail });
  }
  const kept = list.sort((a, b) => b.score - a.score).slice(0, MAX_FRIENDS);
  try {
    localStorage.setItem(FRIENDS_KEY, JSON.stringify(kept));
  } catch {
    /* storage unavailable: list lasts for this visit only */
  }
  return kept;
}
