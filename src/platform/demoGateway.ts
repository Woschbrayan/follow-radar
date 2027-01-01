import { IgError } from '../core/errors';
import type { Account, Gateway } from '../core/types';

// Made-up accounts for `npm run dev`, so the interface can be worked on without Instagram.
const NAMES = ['Ana Prado', 'Bruno Leal', 'Carla Nunes', 'Diego Rocha', 'Elisa Moura', 'Fábio Reis', 'Gabi Torres', 'Hugo Sales'];

const make = (index: number): Account => {
  const name = NAMES[index % NAMES.length]!;
  const slug = name.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(' ', '.');
  return {
    id: String(1000 + index),
    username: `${slug}.demo${index}`,
    fullName: name,
    avatar: '',
    verified: index % 41 === 0,
    private: index % 5 === 0,
  };
};

const range = (from: number, to: number) => Array.from({ length: to - from }, (_, offset) => make(from + offset));
const lists = { followers: range(23, 268), following: range(0, 180) };
const PAGE = 50;

const delay = () => new Promise((resolve) => setTimeout(resolve, 150));

export const demoGateway: Gateway = {
  async viewer() {
    await delay();
    return { id: '1', username: 'conta.demo', avatar: '', followerCount: lists.followers.length, followingCount: lists.following.length };
  },
  async page(_viewerId, kind, cursor) {
    await delay();
    const start = Number(cursor ?? 0);
    const end = start + PAGE;
    return { accounts: lists[kind].slice(start, end), cursor: end < lists[kind].length ? String(end) : null };
  },
  async followedBy(_viewerId, accountIds) {
    await delay();
    return new Set(accountIds.filter((id) => lists.followers.some((account) => account.id === id)));
  },
  async searchFollower(_viewerId, account) {
    await delay();
    return lists.followers.some((item) => item.id === account.id);
  },
  async friendship(_viewerId, accountId) {
    await delay();
    const has = (accounts: Account[]) => accounts.some((account) => account.id === accountId);
    return { following: has(lists.following), followedBy: has(lists.followers) };
  },
  async profile(_viewerId, username) {
    await delay();
    const fake = username.length % 2 === 0;
    return fake ? { posts: 0, followers: 12, following: 1900, hasBio: false } : { posts: 84, followers: 640, following: 510, hasBio: true };
  },
  async unfollow(_viewerId, accountId) {
    await delay();
    if (!lists.following.some((account) => account.id === accountId)) throw new IgError('unexpected');
    lists.following = lists.following.filter((account) => account.id !== accountId);
  },
};
