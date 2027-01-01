import { describe, expect, it, vi } from 'vitest';
import { applyAnswer, followStatus, pendingChecks, runCheck } from '../src/core/check';
import { IgError } from '../src/core/errors';
import type { Gateway, Scan } from '../src/core/types';
import { account, scanOf } from './helpers';

/** Instagram's truth; the followers list in each scan is cut short on purpose. */
const truth = new Set(['a', 'b', 'c']);

async function check(scan: Scan, gateway: Partial<Gateway> = {}) {
  let current = scan;
  const friendship = vi.fn(async (_viewer: string, id: string) => ({ following: true, followedBy: truth.has(id) }));
  const full: Gateway = {
    viewer: vi.fn(), page: vi.fn(), profile: vi.fn(), unfollow: vi.fn(), friendship,
    searchFollower: async (_viewer, item) => truth.has(item.id),
    followedBy: async (_viewer, ids) => new Set(ids.filter((id) => truth.has(id))),
    ...gateway,
  };
  const sleep = vi.fn(async (_ms: number, _signal: AbortSignal) => {});
  const error = await runCheck({
    gateway: full, scan, sleep, signal: new AbortController().signal, onWait: () => {},
    onAnswer: (item, follows) => void (current = applyAnswer(current, item, follows)),
  }).then(() => null, (reason: unknown) => reason);
  const status = followStatus(current);
  return { error, friendship, sleep, current, result: scan.following.map((item) => status(item.id)) };
}

describe('follow status', () => {
  it('never says "not following" just because someone is absent from the list', () => {
    const status = followStatus(scanOf([], ['a', 'b']));
    expect([status('a'), status('b')]).toEqual(['unknown', 'unknown']);
  });

  it('gets everyone right when the followers list was cut short', async () => {
    const { result, friendship } = await check(scanOf(['a'], ['a', 'b', 'c', 'x']));
    expect(result).toEqual(['follows', 'follows', 'follows', 'not_following']);
    // A group answer never settles a "no": the account is asked about on its own.
    expect(friendship.mock.calls.map((call) => call[1])).toEqual(['x']);
  });

  it('asks one by one when the group request is not available', async () => {
    const { result, friendship } = await check(scanOf([], ['a', 'x']), {
      followedBy: async () => {
        throw new IgError('unexpected');
      },
    });
    expect(result).toEqual(['follows', 'not_following']);
    expect(friendship).toHaveBeenCalledTimes(2);
  });

  it('believes the source that says "follows you" when they disagree', async () => {
    const wrong = { friendship: async () => ({ following: true, followedBy: false }) };
    const noGroup = { followedBy: async () => Promise.reject(new IgError('unexpected')) };
    expect((await check(scanOf([], ['a', 'x']), { ...wrong, ...noGroup })).result).toEqual(['follows', 'not_following']);
  });

  it('settles everyone by search when the relationship request is refused', async () => {
    const refused = async () => Promise.reject(new IgError('unexpected'));
    const friendship = vi.fn(refused);
    const { result } = await check(scanOf([], ['a', 'x', 'b', 'y', 'c']), { followedBy: refused, friendship });
    expect(result).toEqual(['follows', 'not_following', 'follows', 'not_following', 'follows']);
    expect(friendship).toHaveBeenCalledTimes(3);
  });

  it('leaves someone unknown when Instagram does not answer, and goes on', async () => {
    const { result, error } = await check(scanOf([], ['x', 'y']), {
      searchFollower: async (_viewer, item) => {
        if (item.id === 'x') throw new IgError('unexpected');
        return false;
      },
      friendship: async (_viewer, id) => {
        if (id === 'x') throw new IgError('unexpected');
        return { following: true, followedBy: false };
      },
    });
    expect([result, error]).toEqual([['unknown', 'not_following'], null]);
  });

  it('goes on past any number of unsettled searches', async () => {
    const ids = ['m', 'n', 'o', 'p', 'q', 'r', 's', 'a', 'x'];
    const refused = async () => Promise.reject(new IgError('unexpected'));
    const { result, error } = await check(scanOf([], ids), {
      followedBy: refused,
      friendship: refused,
      searchFollower: async (_viewer, item) => (item.id === 'a' ? true : item.id === 'x' ? false : null),
    });
    expect(error).toBeNull();
    expect(result).toEqual([...Array<string>(7).fill('unknown'), 'follows', 'not_following']);
  });

  it('waits when asked to slow down', async () => {
    let refused = false;
    const { result, sleep } = await check(scanOf([], ['x']), {
      friendship: async () => {
        if (!refused) {
          refused = true;
          throw new IgError('rate_limit');
        }
        return { following: true, followedBy: false };
      },
    });
    expect(result).toEqual(['not_following']);
    expect(sleep.mock.calls.map((call) => call[0])).toContain(30_000);
  });

  it('keeps the remaining accounts unknown when Instagram keeps refusing', async () => {
    const { result, error } = await check(scanOf([], ['x', 'y']), {
      friendship: async () => {
        throw new IgError('rate_limit');
      },
    });
    expect(error).toMatchObject({ kind: 'rate_limit' });
    expect(result).toEqual(['unknown', 'unknown']);
  });

  it('checks former followers too', () => {
    const scan = scanOf(['a'], ['b'], { missing: [account('p')] });
    expect(pendingChecks(scan).map((item) => item.id)).toEqual(['b', 'p']);
  });

  it('treats scans saved by older versions as unconfirmed', () => {
    expect(pendingChecks(scanOf(['a'], ['a', 'x'])).map((item) => item.id)).toEqual(['x']);
  });
});
