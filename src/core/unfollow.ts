import type { Account, Gateway, Sleep } from './types';

export const DEFAULT_INTERVAL_S = 120;
export const MIN_INTERVAL_S = 30;
export const MAX_INTERVAL_S = 3600;
export const DAILY_LIMIT = 100;

export type Outcome = 'unfollowed' | 'follows_you' | 'not_following';

interface Options {
  gateway: Gateway;
  viewerId: string;
  accounts: Account[];
  /** Skip anyone who follows the viewer at the moment of the action, whatever the scan said. */
  onlyNonFollowers: boolean;
  intervalSeconds: number;
  remainingToday: number;
  isProtected: (id: string) => boolean;
  sleep: Sleep;
  signal: AbortSignal;
  onResult: (account: Account, outcome: Outcome) => void | Promise<void>;
  onWait: (nextAt: number) => void;
  random?: () => number;
}

export function clampInterval(seconds: number): number {
  if (!Number.isFinite(seconds)) return DEFAULT_INTERVAL_S;
  return Math.min(MAX_INTERVAL_S, Math.max(MIN_INTERVAL_S, Math.round(seconds)));
}

/** Runs one account at a time. Any Instagram refusal throws and ends the batch. */
export async function runUnfollow(options: Options): Promise<'done' | 'daily_limit'> {
  const { gateway, viewerId, accounts, sleep, signal, random = Math.random } = options;
  const interval = clampInterval(options.intervalSeconds) * 1000;
  let remaining = options.remainingToday;
  let first = true;

  for (const account of accounts) {
    if (options.isProtected(account.id)) continue;
    if (remaining <= 0) return 'daily_limit';
    if (!first) {
      // Up to 20% on top of the chosen interval, never below it.
      const wait = interval * (1 + random() * 0.2);
      options.onWait(Date.now() + wait);
      await sleep(wait, signal);
    }
    first = false;
    signal.throwIfAborted();
    // Protection can be switched on while waiting.
    if (options.isProtected(account.id)) continue;

    const state = await gateway.friendship(viewerId, account.id);
    signal.throwIfAborted();
    if (!state.following) {
      await options.onResult(account, 'not_following');
    } else if (options.onlyNonFollowers && state.followedBy) {
      await options.onResult(account, 'follows_you');
    } else {
      await gateway.unfollow(viewerId, account.id);
      remaining -= 1;
      await options.onResult(account, 'unfollowed');
    }
  }
  return 'done';
}
