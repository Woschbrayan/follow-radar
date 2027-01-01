import type { LostFollower, ProfileDetails, Scan } from '../core/types';
import type { Trace } from '../core/diagnostics';
import type { Sort } from '../core/sort';
import { isExtension } from './env';

export interface Daily {
  day: string;
  count: number;
}

/** Everything is stored per Instagram account, so switching accounts never mixes lists. */
interface Schema {
  lastViewer: string;
  interval: number;
  sort: Sort;
  traces: Trace[];
  [scan: `scan:${string}`]: Scan;
  [lost: `lost:${string}`]: LostFollower[];
  [kept: `protected:${string}`]: string[];
  [profiles: `profiles:${string}`]: Record<string, ProfileDetails>;
  [daily: `daily:${string}`]: Daily;
}

export async function load<K extends keyof Schema>(key: K): Promise<Schema[K] | null> {
  if (isExtension) return ((await chrome.storage.local.get(key as string))[key as string] as Schema[K]) ?? null;
  const text = localStorage.getItem(key as string);
  return text ? (JSON.parse(text) as Schema[K]) : null;
}

export async function save<K extends keyof Schema>(key: K, value: Schema[K]): Promise<void> {
  if (isExtension) await chrome.storage.local.set({ [key]: value });
  else localStorage.setItem(key as string, JSON.stringify(value));
}

export function today(): string {
  return new Date().toLocaleDateString('sv-SE');
}

export async function unfollowedToday(viewerId: string): Promise<number> {
  const daily = await load(`daily:${viewerId}`);
  return daily?.day === today() ? daily.count : 0;
}

export async function countUnfollow(viewerId: string): Promise<number> {
  const count = (await unfollowedToday(viewerId)) + 1;
  await save(`daily:${viewerId}`, { day: today(), count });
  return count;
}
