import { IgError } from '../core/errors';
import { assertUnfollowed, parseFriendship, parsePage, parseViewer, unwrap } from '../core/parse';
import type { Gateway } from '../core/types';
import { instagramCall, type Operation } from './instagramCall';
import { sleep } from './timer';

const INSTAGRAM = 'https://www.instagram.com/';
const LOAD_TIMEOUT_MS = 30_000;

let tabId: number | null = null;

async function findTab(): Promise<number> {
  const tabs = await chrome.tabs.query({ url: `${INSTAGRAM}*` });
  const known = tabs.find((tab) => tab.id === tabId) ?? tabs.find((tab) => !tab.discarded) ?? tabs[0];
  const tab = known ?? (await chrome.tabs.create({ url: INSTAGRAM, active: false }));
  if (tab.id === undefined) throw new IgError('network');
  if (tab.discarded) await chrome.tabs.reload(tab.id);
  tabId = tab.id;

  const deadline = Date.now() + LOAD_TIMEOUT_MS;
  const never = new AbortController().signal;
  for (;;) {
    const current = await chrome.tabs.get(tab.id);
    // The address is only visible here while the tab is on a host the extension may access.
    if (current.status === 'complete' && current.url?.startsWith(INSTAGRAM)) return tab.id;
    if (Date.now() > deadline) throw new IgError('network');
    await sleep(300, never);
  }
}

async function call(operation: Operation, viewerId: string | null) {
  let result;
  try {
    const target = { tabId: await findTab() };
    [result] = await chrome.scripting.executeScript({ target, func: instagramCall, args: [operation, viewerId] });
  } catch (error) {
    throw error instanceof IgError ? error : new IgError('network');
  }
  const value = result?.result;
  // No value means the tab navigated away before answering.
  if (!value || value.type === 'network') throw new IgError('network');
  if (value.type === 'signed_out') throw new IgError('login');
  if (value.type === 'account_changed') throw new IgError('account_changed');
  return unwrap(value);
}

export const chromeGateway: Gateway = {
  viewer: async () => parseViewer(await call({ type: 'viewer' }, null)),
  page: async (viewerId, kind, cursor) => parsePage(await call({ type: 'page', kind, cursor }, viewerId)),
  friendship: async (viewerId, accountId) => parseFriendship(await call({ type: 'friendship', accountId }, viewerId)),
  unfollow: async (viewerId, accountId) => assertUnfollowed(await call({ type: 'unfollow', accountId }, viewerId)),
};
