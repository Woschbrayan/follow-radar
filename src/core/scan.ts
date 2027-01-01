import { IgError } from './errors';
import type { Account, Gateway, ListKind, Scan, Sleep, Viewer } from './types';

/** What was read so far, so an interrupted scan can continue from the same page. */
export interface Checkpoint {
  viewer: Viewer;
  kind: ListKind;
  cursor: string | null;
  followers: Account[];
  following: Account[];
}

interface Options {
  gateway: Gateway;
  sleep: Sleep;
  signal: AbortSignal;
  onProgress: (checkpoint: Checkpoint) => void;
  resume?: Checkpoint | null;
  random?: () => number;
}

const PAGE_DELAY_MS = 1200;
const PAGE_JITTER_MS = 1300;
/** Profile totals include deactivated accounts, which the lists leave out. */
const COMPLETE_RATIO = 0.97;

const reachesTotal = (read: number, total: number | null) => total === null || read >= Math.floor(total * COMPLETE_RATIO);

export async function runScan({ gateway, sleep, signal, onProgress, resume, random = Math.random }: Options): Promise<Scan> {
  const viewer = await gateway.viewer();
  const state: Checkpoint =
    resume && resume.viewer.id === viewer.id
      ? { ...resume, viewer }
      : { viewer, kind: 'followers', cursor: null, followers: [], following: [] };
  onProgress({ ...state });

  for (;;) {
    signal.throwIfAborted();
    const page = await gateway.page(viewer.id, state.kind, state.cursor);
    const known = new Set(state[state.kind].map((account) => account.id));
    const fresh = page.accounts.filter((account) => !known.has(account.id) && known.add(account.id));
    state[state.kind] = [...state[state.kind], ...fresh];

    // A repeated cursor would loop forever.
    if (page.cursor !== null && page.cursor === state.cursor) throw new IgError('unexpected');
    state.cursor = page.cursor;

    const finished = page.cursor === null && state.kind === 'following';
    if (page.cursor === null && state.kind === 'followers') state.kind = 'following';
    onProgress({ ...state });
    if (finished) break;
    await sleep(PAGE_DELAY_MS + random() * PAGE_JITTER_MS, signal);
  }

  return {
    viewer,
    followers: state.followers,
    following: state.following,
    finishedAt: Date.now(),
    complete:
      reachesTotal(state.followers.length, viewer.followerCount) && reachesTotal(state.following.length, viewer.followingCount),
  };
}
