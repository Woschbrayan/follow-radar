import { describe, expect, it, vi } from 'vitest';
import { IgError } from '../src/core/errors';
import { emptyCheckpoint, runScan, type Checkpoint } from '../src/core/scan';
import type { Gateway, ListKind, Page, Viewer } from '../src/core/types';
import { account } from './helpers';

const viewer: Viewer = { id: '1', username: 'me', avatar: '', followerCount: 3, followingCount: 2 };
const noTotals: Viewer = { ...viewer, followerCount: null, followingCount: null };
const page = (ids: string, cursor: string | null = null): Page => ({ accounts: [...ids].map((id) => account(id)), cursor });
const ids = (accounts: { id: string }[]) => accounts.map((item) => item.id).join('');

function start(read: Gateway['page'], who = viewer, extra: Partial<Parameters<typeof runScan>[0]> = {}, followedBy?: Gateway['followedBy']) {
  const gateway: Gateway = { viewer: async () => who, page: read, followedBy: async () => new Set(), friendship: vi.fn(), profile: vi.fn(), unfollow: vi.fn(), ...(followedBy && { followedBy }) };
  return runScan({ gateway, sleep: async () => {}, signal: new AbortController().signal, onProgress: () => {}, ...extra });
}

const pages: Record<string, Page> = {
  'followers:null': page('ab', 'x'),
  'followers:x': page('c'),
  'following:null': page('ad'),
};
const read: Gateway['page'] = async (_id, kind, cursor) => pages[`${kind}:${cursor}`]!;

describe('runScan', () => {
  it('reads every page of both lists', async () => {
    const scan = await start(read);
    expect([ids(scan.followers), ids(scan.following), scan.complete]).toEqual(['abc', 'ad', true]);
  });

  it('reads both lists at the same time', async () => {
    const asked: ListKind[] = [];
    let release = () => {};
    const both = new Promise<void>((resolve) => (release = resolve));
    await start(async (id, kind, cursor) => {
      asked.push(kind);
      if (new Set(asked).size === 2) release();
      await both;
      return read(id, kind, cursor);
    });
    expect(asked.slice(0, 2).sort()).toEqual(['followers', 'following']);
  });

  it('walks the list again when Instagram shuffled it and hid someone', async () => {
    const passes = [page('ab', 'x'), page('b'), page('ca', 'x'), page('b')];
    const scan = await start(async (id, kind, cursor) => (kind === 'followers' ? passes.shift()! : read(id, kind, cursor)));
    expect([ids(scan.followers), scan.complete]).toEqual(['abc', true]);
  });

  it('gives up after a few passes and says the scan is incomplete', async () => {
    let calls = 0;
    const scan = await start(async (_id, kind) => (kind === 'followers' ? page(calls++ === 0 ? 'aa' : 'a') : page('ad')), { ...viewer, followerCount: 50 });
    expect(scan.complete).toBe(false);
    expect(calls).toBeLessThanOrEqual(4);
  });

  describe('when a follower stays hidden by the shuffle', () => {
    const shuffled: Gateway['page'] = async (_id, kind) => page(kind === 'followers' ? 'aa' : 'ad');
    let turn = 0;
    const neverSettles: Gateway['page'] = async (id, kind, cursor) =>
      kind === 'followers' ? page(['aa', 'bb'][turn++ % 2]!) : shuffled(id, kind, cursor);
    const previousFollowers = async () => [account('p'), account('q')];

    it('asks only about the doubtful accounts', async () => {
      turn = 0;
      const ask = vi.fn(async () => new Set(['d', 'p']));
      const scan = await start(neverSettles, noTotals, { previousFollowers }, ask);
      expect(ask.mock.calls).toEqual([['1', ['p', 'q', 'd']]]);
      expect([ids(scan.followers), scan.complete]).toEqual(['abdp', true]);
    });

    it('marks the scan incomplete when that check is refused', async () => {
      turn = 0;
      const scan = await start(neverSettles, noTotals, { previousFollowers }, async () => {
        throw new IgError('unexpected');
      });
      expect([ids(scan.followers), scan.complete]).toEqual(['ab', false]);
    });
  });

  it('ends when the cursors go around in circles', async () => {
    let calls = 0;
    const scan = await start(async (_id, kind, cursor) => {
      if (kind === 'following') return page('a');
      calls += 1;
      return page('ab', cursor === 'x' ? 'y' : 'x');
    }, noTotals);
    expect(ids(scan.followers)).toBe('ab');
    expect(calls).toBeLessThan(20);
  });

  it('waits and continues when Instagram asks to slow down', async () => {
    let refused = false;
    const sleep = vi.fn(async (_ms: number, _signal: AbortSignal) => {});
    const scan = await start(async (id, kind, cursor) => {
      if (cursor === 'x' && !refused) {
        refused = true;
        throw new IgError('rate_limit');
      }
      return read(id, kind, cursor);
    }, viewer, { sleep });
    expect(ids(scan.followers)).toBe('abc');
    expect(sleep.mock.calls.map((call) => call[0])).toContain(30_000);
  });

  it('stops after repeated refusals and resumes from the same page', async () => {
    let saved: Checkpoint | null = null;
    const onProgress = (state: Checkpoint) => void (saved = state);
    await expect(
      start(async (id, kind, cursor) => {
        if (cursor === 'x') throw new IgError('rate_limit');
        return read(id, kind, cursor);
      }, viewer, { onProgress }),
    ).rejects.toMatchObject({ kind: 'rate_limit' });

    const second = vi.fn(read);
    const scan = await start(second, viewer, { resume: saved });
    expect(second.mock.calls).toEqual([['1', 'followers', 'x']]);
    expect([ids(scan.followers), ids(scan.following)]).toEqual(['abc', 'ad']);
  });

  it('does not reuse progress from another account', async () => {
    const resume = emptyCheckpoint({ ...viewer, id: '2' });
    resume.followers.accounts = [account('z')];
    expect(ids((await start(read, viewer, { resume })).followers)).toBe('abc');
  });
});
