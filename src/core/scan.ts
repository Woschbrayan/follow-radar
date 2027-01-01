import { IgError, isAbort } from './errors';
import type { Account, Gateway, ListKind, Scan, Sleep, Viewer } from './types';

export interface ListProgress {
  accounts: Account[];
  cursor: string | null;
  /** Instagram may reorder a list between pages, which repeats some accounts and hides others. */
  repeated: number;
  pass: number;
  done: boolean;
  settled: boolean;
}

/** What was read so far, so an interrupted scan can continue from the same page. */
export interface Checkpoint {
  viewer: Viewer;
  followers: ListProgress;
  following: ListProgress;
  /** Set while waiting because Instagram asked to slow down. */
  waitingUntil: number | null;
}

interface Options {
  gateway: Gateway;
  sleep: Sleep;
  signal: AbortSignal;
  onProgress: (checkpoint: Checkpoint) => void;
  /** Followers of the last scan, checked again before anyone is reported as lost. */
  previousFollowers?: (viewerId: string) => Promise<Account[]>;
  resume?: Checkpoint | null;
  random?: () => number;
}

const PAGE_DELAY_MS = 600;
const PAGE_JITTER_MS = 400;
const MAX_PASSES = 2;
const CHECK_CHUNK = 20;
const MAX_CHECKS = 300;
/** Pages in a row without anyone new before the first pass is given up. */
const MAX_STALE_PAGES = 4;
const RATE_LIMIT_WAITS_MS = [30_000, 60_000, 120_000];
const NETWORK_WAITS_MS = [2_000, 8_000];
/** Profile totals include deactivated accounts, which the lists leave out. */
const COMPLETE_RATIO = 0.97;

const emptyList = (): ListProgress => ({ accounts: [], cursor: null, repeated: 0, pass: 1, done: false, settled: false });

export const emptyCheckpoint = (viewer: Viewer): Checkpoint => ({
  viewer,
  followers: emptyList(),
  following: emptyList(),
  waitingUntil: null,
});

export async function runScan({ gateway, sleep, signal, onProgress, previousFollowers, resume, random = Math.random }: Options): Promise<Scan> {
  const viewer = await gateway.viewer();
  const state: Checkpoint =
    resume && resume.viewer.id === viewer.id ? { ...resume, viewer, waitingUntil: null } : emptyCheckpoint(viewer);
  const publish = () => onProgress({ ...state, followers: { ...state.followers }, following: { ...state.following } });
  publish();

  // One list failing stops the other.
  const local = new AbortController();
  const either = AbortSignal.any([signal, local.signal]);

  async function readPage(kind: ListKind, cursor: string | null) {
    let limited = 0;
    let offline = 0;
    for (;;) {
      // A refusal on one list also holds the other.
      if (state.waitingUntil !== null) await sleep(Math.max(0, state.waitingUntil - Date.now()), either);
      either.throwIfAborted();
      try {
        const page = await gateway.page(viewer.id, kind, cursor);
        state.waitingUntil = null;
        return page;
      } catch (error) {
        const reason = error instanceof IgError ? error.kind : null;
        const wait =
          reason === 'rate_limit' ? RATE_LIMIT_WAITS_MS[limited++] : reason === 'network' ? NETWORK_WAITS_MS[offline++] : undefined;
        if (wait === undefined) throw error;
        if (reason === 'rate_limit') {
          state.waitingUntil = Date.now() + wait;
          publish();
        }
        await sleep(wait, either);
        state.waitingUntil = null;
        publish();
      }
    }
  }

  async function readList(kind: ListKind, total: number | null) {
    const list = state[kind];
    const known = new Set(list.accounts.map((account) => account.id));
    while (!list.done) {
      const before = known.size;
      const cursors = new Set<string>();
      let repeated = 0;
      let stale = 0;
      do {
        const page = await readPage(kind, list.cursor);
        const fresh = page.accounts.filter((account) => !known.has(account.id) && known.add(account.id));
        repeated += page.accounts.length - fresh.length;
        stale = fresh.length === 0 ? stale + 1 : 0;
        list.accounts = [...list.accounts, ...fresh];
        // A cursor seen before would go around forever.
        const looping = page.cursor !== null && cursors.has(page.cursor);
        const enough = list.pass > 1 && total !== null && known.size >= total;
        if (page.cursor !== null) cursors.add(page.cursor);
        list.cursor = looping || enough || (list.pass === 1 && stale >= MAX_STALE_PAGES) ? null : page.cursor;
        list.repeated = repeated;
        publish();
        if (list.cursor !== null) await sleep(PAGE_DELAY_MS + random() * PAGE_JITTER_MS, either);
      } while (list.cursor !== null);

      // Without repeats the order held still, so nobody was skipped.
      const foundNobody = list.pass > 1 && known.size === before;
      const reachedTotal = total !== null && known.size >= total;
      list.settled = repeated === 0 || foundNobody || reachedTotal;
      list.done = list.settled || list.pass >= MAX_PASSES;
      if (!list.done) {
        list.pass += 1;
        await sleep(PAGE_DELAY_MS, either);
      }
      publish();
    }
  }

  const results = await Promise.allSettled(
    ([['followers', viewer.followerCount], ['following', viewer.followingCount]] as const).map(async ([kind, total]) => {
      try {
        await readList(kind, total);
      } catch (error) {
        local.abort();
        throw error;
      }
    }),
  );
  signal.throwIfAborted();
  const failures = results.flatMap((result) => (result.status === 'rejected' ? [result.reason as unknown] : []));
  if (failures.length > 0) throw failures.find((reason) => !isAbort(reason)) ?? failures[0];

  const verified = state.followers.settled || (await checkDoubts());

  /**
   * After a shuffled read, some followers are still missing. Instead of reading everything again, this asks
   * only about the accounts that would otherwise be shown as not following, or as lost since the last scan.
   */
  async function checkDoubts(): Promise<boolean> {
    const known = new Set(state.followers.accounts.map((account) => account.id));
    const previous = (await previousFollowers?.(viewer.id)) ?? [];
    const doubts = new Map(
      [...previous, ...state.following.accounts.filter((account) => !account.followsViewer)]
        .filter((account) => !known.has(account.id))
        .map((account) => [account.id, account]),
    );
    if (doubts.size > MAX_CHECKS) return false;
    const ids = [...doubts.keys()];
    try {
      for (let start = 0; start < ids.length; start += CHECK_CHUNK) {
        const confirmed = await gateway.followedBy(viewer.id, ids.slice(start, start + CHECK_CHUNK));
        state.followers.accounts = [...state.followers.accounts, ...[...confirmed].map((id) => doubts.get(id)!)];
        publish();
        await sleep(PAGE_DELAY_MS, signal);
      }
      return true;
    } catch (error) {
      if (isAbort(error)) throw error;
      // The lists are still useful; the scan is just marked as incomplete.
      return false;
    }
  }

  const reaches = (list: ListProgress, total: number | null) =>
    total === null || list.accounts.length >= Math.floor(total * COMPLETE_RATIO);
  return {
    viewer,
    followers: state.followers.accounts,
    following: state.following.accounts,
    finishedAt: Date.now(),
    complete: verified && reaches(state.followers, viewer.followerCount) && reaches(state.following, viewer.followingCount),
  };
}
