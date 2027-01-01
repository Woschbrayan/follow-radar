import { IgError } from './errors';
import type { Account, Gateway, Scan, Sleep } from './types';

export type FollowStatus = 'follows' | 'not_following' | 'unknown';

const CHUNK = 20;
const DELAY_MS = 350;
const JITTER_MS = 300;
const RATE_LIMIT_WAITS_MS = [30_000, 60_000, 120_000];
/** Former followers asked about per run; the others stay in line for the next one. */
const MAX_MISSING = 150;
const MAX_FAILURES_IN_A_ROW = 5;
/** After this many refusals in a row a source is left aside for the rest of the run. */
const GIVE_UP_SOURCE_AFTER = 3;

/**
 * Being absent from the followers list proves nothing, because Instagram may cut or shuffle it.
 * Only its answer about that one account makes it "not following".
 */
export function followStatus(scan: Scan): (id: string) => FollowStatus {
  const follows = new Set([...scan.followers, ...scan.following.filter((account) => account.followsViewer)].map((account) => account.id));
  const refused = new Set(scan.notFollowing);
  return (id) => (follows.has(id) ? 'follows' : refused.has(id) ? 'not_following' : 'unknown');
}

/** Accounts that still need Instagram's answer: first the ones the person follows, then former followers. */
export function pendingChecks(scan: Scan): Account[] {
  const status = followStatus(scan);
  const open = [...scan.following, ...(scan.missing ?? []).slice(0, MAX_MISSING)].filter((account) => status(account.id) === 'unknown');
  return [...new Map(open.map((account) => [account.id, account])).values()];
}

interface Options {
  gateway: Gateway;
  scan: Scan;
  sleep: Sleep;
  signal: AbortSignal;
  onAnswer: (account: Account, follows: boolean) => void | Promise<void>;
  onWait: (until: number | null) => void;
  random?: () => number;
}

/** Asks about every open account. Anyone Instagram does not answer about stays unknown. */
export async function runCheck({ gateway, scan, sleep, signal, onAnswer, onWait, random = Math.random }: Options): Promise<void> {
  const viewerId = scan.viewer.id;
  const pause = () => sleep(DELAY_MS + random() * JITTER_MS, signal);

  async function patiently<T>(ask: () => Promise<T>): Promise<T> {
    for (let refusals = 0; ; refusals += 1) {
      signal.throwIfAborted();
      try {
        return await ask();
      } catch (error) {
        const wait = error instanceof IgError && error.kind === 'rate_limit' ? RATE_LIMIT_WAITS_MS[refusals] : undefined;
        if (wait === undefined) throw error;
        onWait(Date.now() + wait);
        await sleep(wait, signal);
        onWait(null);
      }
    }
  }
  const isUnanswered = (error: unknown) => error instanceof IgError && (error.kind === 'unexpected' || error.kind === 'network');

  const open = pendingChecks(scan);

  // Asking in groups is quicker, but only its "follows you" is taken as an answer.
  const confirmed = new Set<string>();
  try {
    for (let start = 0; start < open.length; start += CHUNK) {
      const group = open.slice(start, start + CHUNK);
      const follows = await patiently(() => gateway.followedBy(viewerId, group.map((account) => account.id)));
      for (const account of group) {
        if (!follows.has(account.id)) continue;
        confirmed.add(account.id);
        await onAnswer(account, true);
      }
      await pause();
    }
  } catch (error) {
    if (!isUnanswered(error)) throw error;
  }
  const left = open.filter((account) => !confirmed.has(account.id));

  // Two independent answers: the relationship itself and a search in the viewer's own followers.
  // "Follows you" from either one settles it; "does not follow" needs every source that answered to agree.
  const sources: { refusals: number; ask: (account: Account) => Promise<boolean | null> }[] = [
    { refusals: 0, ask: async (account) => (await gateway.friendship(viewerId, account.id)).followedBy },
    { refusals: 0, ask: (account) => gateway.searchFollower(viewerId, account) },
  ];

  async function followsViewer(account: Account): Promise<boolean | null> {
    let answered = false;
    let unsettled = false;
    let failure: unknown = new IgError('unexpected');
    for (const source of sources) {
      if (source.refusals >= GIVE_UP_SOURCE_AFTER) continue;
      try {
        const follows = await patiently(() => source.ask(account));
        source.refusals = 0;
        if (follows) return true;
        if (follows === null) unsettled = true;
        else answered = true;
      } catch (error) {
        if (!isUnanswered(error)) throw error;
        source.refusals += 1;
        failure = error;
      }
    }
    if (answered) return false;
    if (unsettled) return null;
    throw failure;
  }

  let failures = 0;
  for (const account of left) {
    try {
      const follows = await followsViewer(account);
      failures = 0;
      signal.throwIfAborted();
      if (follows !== null) await onAnswer(account, follows);
    } catch (error) {
      if (!isUnanswered(error)) throw error;
      // A single deleted account must not stop the others; a series means Instagram is not answering.
      if (++failures >= MAX_FAILURES_IN_A_ROW) throw error;
    }
    await pause();
  }
}

/** Records one answer. A former follower confirmed as gone moves to the lost list by the caller. */
export function applyAnswer(scan: Scan, account: Account, follows: boolean): Scan {
  const missing = (scan.missing ?? []).filter((item) => item.id !== account.id);
  const notFollowing = (scan.notFollowing ?? []).filter((id) => id !== account.id);
  return follows
    ? { ...scan, missing, notFollowing, followers: [...scan.followers.filter((item) => item.id !== account.id), account] }
    : { ...scan, missing, notFollowing: [...notFollowing, account.id], followers: scan.followers.filter((item) => item.id !== account.id) };
}
