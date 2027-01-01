import { describe, expect, it, vi } from 'vitest';
import { IgError } from '../src/core/errors';
import type { Friendship, Gateway } from '../src/core/types';
import { clampInterval, runUnfollow } from '../src/core/unfollow';
import { account } from './helpers';

function setup(states: Record<string, Friendship> = {}) {
  const unfollow = vi.fn(async () => {});
  const gateway: Gateway = {
    viewer: vi.fn(),
    page: vi.fn(),
    followedBy: vi.fn(),
    searchFollower: vi.fn(),
    profile: vi.fn(),
    friendship: async (_viewer, id) => states[id] ?? { following: true, followedBy: false },
    unfollow,
  };
  const onResult = vi.fn();
  const sleep = vi.fn(async (_ms: number, _signal: AbortSignal) => {});
  const options = {
    gateway, viewerId: '1', accounts: ['a', 'b', 'c'].map((id) => account(id)), onlyNonFollowers: true, intervalSeconds: 60,
    remainingToday: 10, isProtected: (_id: string) => false, sleep, signal: new AbortController().signal, onResult, onWait: () => {}, random: () => 0,
  };
  const removed = () => (unfollow.mock.calls as unknown as string[][]).map((call) => call[1]);
  return { options, unfollow, onResult, sleep, removed };
}

describe('runUnfollow', () => {
  it('waits the chosen interval between accounts', async () => {
    const { options, sleep, removed } = setup();
    expect(await runUnfollow(options)).toBe('done');
    expect(removed()).toEqual(['a', 'b', 'c']);
    expect(sleep.mock.calls.map((call) => call[0])).toEqual([60_000, 60_000]);
  });

  it('keeps anyone who follows back now, even if the scan said otherwise', async () => {
    const { options, onResult, removed } = setup({ b: { following: true, followedBy: true } });
    await runUnfollow(options);
    expect(removed()).toEqual(['a', 'c']);
    expect(onResult).toHaveBeenCalledWith(account('b'), 'follows_you');
  });

  it('respects protection switched on while waiting', async () => {
    const { options, sleep, removed } = setup();
    const kept = new Set<string>();
    sleep.mockImplementation(async () => void kept.add('b'));
    await runUnfollow({ ...options, isProtected: (id) => kept.has(id) });
    expect(removed()).toEqual(['a', 'c']);
  });

  it('stops at the daily limit', async () => {
    const { options, removed } = setup();
    expect(await runUnfollow({ ...options, remainingToday: 1 })).toBe('daily_limit');
    expect(removed()).toEqual(['a']);
  });

  it('ends the batch on the first refusal', async () => {
    const { options, unfollow } = setup();
    unfollow.mockRejectedValue(new IgError('rate_limit'));
    await expect(runUnfollow(options)).rejects.toMatchObject({ kind: 'rate_limit' });
    expect(unfollow).toHaveBeenCalledTimes(1);
  });

  it('stops when aborted', async () => {
    const { options, sleep, removed } = setup();
    const controller = new AbortController();
    sleep.mockImplementation(async () => controller.abort());
    await expect(runUnfollow({ ...options, signal: controller.signal })).rejects.toThrow();
    expect(removed()).toEqual(['a']);
  });

  it('keeps the interval inside safe bounds', () => {
    expect([clampInterval(1), clampInterval(NaN), clampInterval(99_999)]).toEqual([30, 120, 3600]);
  });
});
