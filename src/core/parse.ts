import { IgError } from './errors';
import { search } from './lists';
import type { Account, Friendship, Page, ProfileDetails, Viewer } from './types';

type Json = Record<string, unknown>;

export interface RawResponse {
  status: number;
  /** Parsed JSON body; empty when Instagram returned something else (usually an HTML page). */
  body: unknown;
  redirectedToLogin: boolean;
}

const asObject = (value: unknown): Json => (value && typeof value === 'object' ? (value as Json) : {});
const asText = (value: unknown): string => (typeof value === 'string' ? value : '');
const asCount = (value: unknown): number | null => (typeof value === 'number' ? value : null);

/** Returns the JSON body, or throws the reason Instagram refused the request. */
export function unwrap(response: RawResponse, step = ''): Json {
  const detail = [step, response.status].filter(Boolean).join(' ');
  const body = asObject(response.body);
  const message = asText(body.message).toLowerCase();
  if (message.includes('checkpoint') || message.includes('challenge') || body.checkpoint_url) throw new IgError('challenge', detail);
  if (response.status === 429 || message.includes('wait a few minutes') || message.includes('feedback_required') || body.spam === true) {
    throw new IgError('rate_limit', detail);
  }
  if (response.redirectedToLogin || response.status === 401 || message.includes('login_required')) throw new IgError('login', detail);
  if (response.status !== 200 || !response.body || body.status === 'fail') throw new IgError('unexpected', detail);
  return body;
}

export function parseAccount(value: unknown): Account | null {
  const user = asObject(value);
  // String ids come first: numeric ones can lose precision.
  const id = asText(user.pk_id) || asText(user.pk) || asText(user.id) || (typeof user.pk === 'number' ? String(user.pk) : '');
  const username = asText(user.username);
  if (!id || !username) return null;
  return {
    id,
    username,
    fullName: asText(user.full_name),
    avatar: asText(user.profile_pic_url),
    verified: user.is_verified === true,
    private: user.is_private === true,
    ...(asObject(user.friendship_status).followed_by === true && { followsViewer: true as const }),
    ...(user.has_anonymous_profile_picture === true && { noPhoto: true as const }),
  };
}

export function parsePage(body: Json): Page {
  if (!Array.isArray(body.users)) throw new IgError('unexpected');
  const next = body.next_max_id;
  return {
    accounts: body.users.map(parseAccount).filter((account): account is Account => account !== null),
    cursor: next === undefined || next === null || next === '' ? null : typeof next === 'object' ? JSON.stringify(next) : String(next),
  };
}

export function parseUsername(body: Json): string {
  const username = asText(body.username) || asText(asObject(body.form_data).username);
  if (!username) throw new IgError('unexpected');
  return username;
}

/** Reads the profile the way Instagram's own website receives it. */
export function parseViewer(body: Json): Viewer {
  const user = asObject(asObject(body.data).user);
  const account = parseAccount(user);
  if (!account) throw new IgError('unexpected');
  return {
    id: account.id,
    username: account.username,
    avatar: account.avatar,
    followerCount: asCount(asObject(user.edge_followed_by).count),
    followingCount: asCount(asObject(user.edge_follow).count),
  };
}

export function parseProfile(body: Json): ProfileDetails {
  const user = asObject(asObject(body.data).user);
  const posts = asCount(asObject(user.edge_owner_to_timeline_media).count);
  const followers = asCount(asObject(user.edge_followed_by).count);
  const following = asCount(asObject(user.edge_follow).count);
  // A missing number must not count as zero posts or zero followers.
  if (posts === null || followers === null || following === null) throw new IgError('unexpected');
  return { posts, followers, following, hasBio: asText(user.biography).trim() !== '' };
}

export function parseFriendship(body: Json): Friendship {
  if (typeof body.following !== 'boolean' || typeof body.followed_by !== 'boolean') throw new IgError('unexpected');
  return { following: body.following, followedBy: body.followed_by };
}

export function parseFollowedBy(body: Json, asked: string[]): Set<string> {
  const statuses = asObject(body.friendship_statuses);
  const answers = asked.map((id) => [id, asObject(statuses[id]).followed_by] as const);
  // A missing answer must not pass for "does not follow".
  if (answers.some(([, answer]) => typeof answer !== 'boolean')) throw new IgError('unexpected');
  return new Set(answers.filter(([, answer]) => answer).map(([id]) => id));
}

/** Whether the search in the followers list found this account; null when the result does not settle it. */
export function foundInSearch(page: Page, { id, username }: Pick<Account, 'id' | 'username'>): boolean | null {
  if (page.accounts.some((account) => account.id === id || account.username === username)) return true;
  const related = search(page.accounts, username).length;
  // Short usernames match many people. A long result about other people means the term was ignored.
  if (page.accounts.length >= 10 && related < page.accounts.length / 2) throw new IgError('unexpected');
  return page.cursor === null ? false : null;
}

/** Instagram may answer 200 without applying the action, so the returned state is what counts. */
export function assertUnfollowed(body: Json): void {
  if (asObject(body.friendship_status).following !== false) throw new IgError('unexpected');
}
