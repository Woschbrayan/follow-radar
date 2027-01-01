import { IgError } from '../core/errors';
import { assertUnfollowed, parseFollowedBy, parseFriendship, parsePage, parseProfile, parseUsername, parseViewer, unwrap } from '../core/parse';
import type { Gateway, Viewer } from '../core/types';
import { hostTab } from './host';
import { instagramCall, type Operation } from './instagramCall';

const STEP: Record<Operation['type'], string> = {
  username: 'conta',
  profile: 'perfil',
  page: 'lista',
  followed_by: 'conferência',
  friendship: 'conferência',
  unfollow: 'deixar de seguir',
};

async function request(operation: Operation, viewerId: string | null) {
  let result;
  try {
    const target = { tabId: await hostTab() };
    [result] = await chrome.scripting.executeScript({ target, func: instagramCall, args: [operation, viewerId] });
  } catch {
    throw new IgError('network');
  }
  const value = result?.result;
  // No value means the page navigated away before answering.
  if (!value || value.type === 'network') throw new IgError('network');
  if (value.type === 'signed_out') throw new IgError('login');
  if (value.type === 'account_changed') throw new IgError('account_changed');
  return value;
}

async function call(operation: Operation, viewerId: string) {
  const step = operation.type === 'page' ? (operation.kind === 'followers' ? 'seguidores' : 'seguindo') : STEP[operation.type];
  return unwrap(await request(operation, viewerId), step);
}

/**
 * The name, photo and totals are only for display, so the scan goes on without them when Instagram
 * refuses these requests. The lists need nothing but the id of the signed-in account.
 */
async function viewer(): Promise<Viewer> {
  const first = await request({ type: 'username' }, null);
  const id = first.viewerId;
  let username = '';
  try {
    username = parseUsername(unwrap(first, STEP.username));
    const profile = parseViewer(await call({ type: 'profile', username }, id));
    if (profile.id === id) return profile;
  } catch (error) {
    const optional = error instanceof IgError && (error.kind === 'rate_limit' || error.kind === 'unexpected');
    if (!optional) throw error;
    console.warn(error.message);
  }
  return { id, username, avatar: '', followerCount: null, followingCount: null };
}

export const chromeGateway: Gateway = {
  viewer,
  page: async (viewerId, kind, cursor) => {
    const start = performance.now();
    const page = parsePage(await call({ type: 'page', kind, cursor }, viewerId));
    console.debug(`[Follow Radar] ${kind}: ${page.accounts.length} contas em ${Math.round(performance.now() - start)} ms`);
    return page;
  },
  followedBy: async (viewerId, accountIds) => parseFollowedBy(await call({ type: 'followed_by', accountIds }, viewerId), accountIds),
  friendship: async (viewerId, accountId) => parseFriendship(await call({ type: 'friendship', accountId }, viewerId)),
  profile: async (viewerId, username) => parseProfile(await call({ type: 'profile', username }, viewerId)),
  unfollow: async (viewerId, accountId) => assertUnfollowed(await call({ type: 'unfollow', accountId }, viewerId)),
};
