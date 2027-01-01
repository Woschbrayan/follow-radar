import type { Account, Scan } from '../src/core/types';

export const account = (id: string, extra: Partial<Account> = {}): Account => ({
  id, username: `user_${id}`, fullName: '', avatar: '', verified: false, private: false, ...extra,
});

export const scanOf = (followers: string[], following: string[], extra: Partial<Scan> = {}): Scan => ({
  viewer: { id: '1', username: 'me', avatar: '', followerCount: null, followingCount: null },
  followers: followers.map((id) => account(id)),
  following: following.map((id) => account(id)),
  finishedAt: 1000,
  complete: true,
  ...extra,
});
