import { describe, expect, it, vi } from 'vitest';
import { IgError } from '../src/core/errors';
import { runScan, type Checkpoint } from '../src/core/scan';
import type { Gateway, Page, Viewer } from '../src/core/types';
import { account } from './helpers';

const viewer: Viewer = { id: '1', username: 'me', avatar: '', followerCount: 3, followingCount: 2 };
const sleep = async () => {};

function gatewayWith(page: Gateway['page'], who = viewer): Gateway {
  return { viewer: async () => who, page, friendship: vi.fn(), unfollow: vi.fn() };
}

const pages: Record<string, Page> = {
  'followers:null': { accounts: [account('a'), account('b')], cursor: 'x' },
  'followers:x': { accounts: [account('b'), account('c')], cursor: null },
  'following:null': { accounts: [account('a'), account('d')], cursor: null },
};
const read: Gateway['page'] = async (_id, kind, cursor) => pages[`${kind}:${cursor}`]!;

describe('runScan', () => {
  it('reads every page of both lists without duplicates', async () => {
    const scan = await runScan({ gateway: gatewayWith(read), sleep, signal: new AbortController().signal, onProgress: () => {} });
    expect(scan.followers.map((item) => item.id)).toEqual(['a', 'b', 'c']);
    expect(scan.following.map((item) => item.id)).toEqual(['a', 'd']);
    expect(scan.complete).toBe(true);
  });

  it('marks the scan incomplete when Instagram returns fewer accounts than the profile total', async () => {
    const gateway = gatewayWith(read, { ...viewer, followerCount: 50 });
    const scan = await runScan({ gateway, sleep, signal: new AbortController().signal, onProgress: () => {} });
    expect(scan.complete).toBe(false);
  });

  it('continues from the page where it failed', async () => {
    let saved: Checkpoint | null = null;
    const onProgress = (state: Checkpoint) => void (saved = state);
    const failing = gatewayWith(async (id, kind, cursor) => {
      if (cursor === 'x') throw new IgError('rate_limit');
      return read(id, kind, cursor);
    });
    const signal = new AbortController().signal;
    await expect(runScan({ gateway: failing, sleep, signal, onProgress })).rejects.toMatchObject({ kind: 'rate_limit' });

    const page = vi.fn(read);
    const scan = await runScan({ gateway: gatewayWith(page), sleep, signal, onProgress, resume: saved });
    expect(page.mock.calls[0]).toEqual(['1', 'followers', 'x']);
    expect(scan.followers).toHaveLength(3);
  });

  it('does not reuse progress from another account', async () => {
    const resume: Checkpoint = { viewer: { ...viewer, id: '2' }, kind: 'following', cursor: null, followers: [account('z')], following: [] };
    const scan = await runScan({ gateway: gatewayWith(read), sleep, signal: new AbortController().signal, onProgress: () => {}, resume });
    expect(scan.followers.map((item) => item.id)).toEqual(['a', 'b', 'c']);
  });

  it('stops instead of looping when the cursor repeats', async () => {
    const gateway = gatewayWith(async () => ({ accounts: [account('a')], cursor: 'same' }));
    await expect(runScan({ gateway, sleep, signal: new AbortController().signal, onProgress: () => {} })).rejects.toBeInstanceOf(IgError);
  });
});
