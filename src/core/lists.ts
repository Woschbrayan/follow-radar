import type { Account, LostFollower, Scan } from './types';

export function followerIds(scan: Scan): Set<string> {
  const confirmed = scan.following.filter((account) => account.followsViewer);
  return new Set([...scan.followers, ...confirmed].map((account) => account.id));
}

export function nonFollowers(scan: Scan): Account[] {
  const followers = followerIds(scan);
  return scan.following.filter((account) => !followers.has(account.id));
}

/**
 * Adds followers missing since the previous scan and drops the ones who came back.
 * Partial scans are ignored: a missing account there proves nothing.
 */
export function updateLost(lost: LostFollower[], previous: Scan | null, current: Scan): LostFollower[] {
  if (!current.complete) return lost;
  const now = new Set(current.followers.map((account) => account.id));
  const kept = lost.filter((entry) => !now.has(entry.account.id));
  if (!previous?.complete) return kept;
  const listed = new Set(kept.map((entry) => entry.account.id));
  const gone = previous.followers
    .filter((account) => !now.has(account.id) && !listed.has(account.id))
    .map((account) => ({ account, noticedAt: current.finishedAt }));
  return [...gone, ...kept];
}

const normalize = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

export function search(accounts: Account[], query: string): Account[] {
  const term = normalize(query.trim().replace(/^@/, ''));
  if (!term) return accounts;
  return accounts.filter((account) => normalize(`${account.username} ${account.fullName}`).includes(term));
}
