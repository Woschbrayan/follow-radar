import type { Account, Scan } from './types';

/** Followers known from earlier scans that this one did not list. */
export function missingFollowers(previous: Scan | null, current: Scan): Account[] {
  if (!previous) return [];
  const now = new Set(current.followers.map((account) => account.id));
  const known = new Map([...previous.followers, ...(previous.missing ?? [])].map((account) => [account.id, account]));
  return [...known.values()].filter((account) => !now.has(account.id));
}

const normalize = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

export function search(accounts: Account[], query: string): Account[] {
  const term = normalize(query.trim().replace(/^@/, ''));
  if (!term) return accounts;
  return accounts.filter((account) => normalize(`${account.username} ${account.fullName}`).includes(term));
}
