import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { instagramCall, type Operation } from '../src/platform/instagramCall';

const fetchMock = vi.fn(async (path: string, _init: RequestInit) => ({
  status: 200,
  url: `https://www.instagram.com${path}`,
  text: async () => '{"status":"ok"}',
}));

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal('document', { cookie: 'csrftoken=token; ds_user_id=77' });
});
afterEach(() => {
  vi.unstubAllGlobals();
  fetchMock.mockClear();
});

describe('instagramCall', () => {
  it('asks for the first page without a cursor, even when Chrome drops the null field', async () => {
    const received = { type: 'page', kind: 'followers' } as Operation;
    await instagramCall(received, '77');
    expect(fetchMock.mock.calls[0]![0]).toBe('/api/v1/friendships/77/followers/?count=50');
  });

  it('does nothing when the signed-in account changed', async () => {
    expect(await instagramCall({ type: 'unfollow', accountId: '5' }, '78')).toEqual({ type: 'account_changed' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('refuses ids that are not numeric', async () => {
    await instagramCall({ type: 'unfollow', accountId: '5/../6' }, '77');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('reports a signed-out browser', async () => {
    vi.stubGlobal('document', { cookie: '' });
    expect(await instagramCall({ type: 'username' }, null)).toEqual({ type: 'signed_out' });
  });
});
