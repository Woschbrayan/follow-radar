export type Operation =
  | { type: 'username' }
  | { type: 'profile'; username: string }
  | { type: 'page'; kind: 'followers' | 'following'; cursor: string | null }
  | { type: 'friendship'; accountId: string }
  | { type: 'unfollow'; accountId: string };

export type CallResult =
  | { type: 'response'; viewerId: string; status: number; body: unknown; redirectedToLogin: boolean }
  | { type: 'signed_out' }
  | { type: 'account_changed' }
  | { type: 'network' };

/**
 * Runs inside the instagram.com tab through chrome.scripting, using the session already open there.
 * It is serialized and injected, so it must not reference anything outside its own body.
 * Chrome drops null fields from the arguments on the way in, so absent values are checked by truthiness.
 */
export async function instagramCall(operation: Operation, expectedViewerId: string | null): Promise<CallResult> {
  const cookie = (name: string) =>
    document.cookie.split('; ').find((item) => item.startsWith(`${name}=`))?.slice(name.length + 1) ?? '';
  const viewerId = cookie('ds_user_id');
  if (!/^\d+$/.test(viewerId)) return { type: 'signed_out' };
  if (expectedViewerId && expectedViewerId !== viewerId) return { type: 'account_changed' };
  if ('accountId' in operation && !/^\d+$/.test(operation.accountId)) return { type: 'network' };

  const headers: Record<string, string> = {
    // Public id of the Instagram web app, the same for everyone.
    'X-IG-App-ID': '936619743392459',
    'X-Requested-With': 'XMLHttpRequest',
    'X-CSRFToken': cookie('csrftoken'),
  };
  let method = 'GET';
  let path: string;
  switch (operation.type) {
    case 'username':
      path = '/api/v1/accounts/edit/web_form_data/';
      break;
    case 'profile':
      path = `/api/v1/users/web_profile_info/?${new URLSearchParams({ username: operation.username })}`;
      break;
    case 'page': {
      const query = new URLSearchParams({ count: '50' });
      if (operation.cursor) query.set('max_id', operation.cursor);
      path = `/api/v1/friendships/${viewerId}/${operation.kind}/?${query}`;
      break;
    }
    case 'friendship':
      path = `/api/v1/friendships/show/${operation.accountId}/`;
      break;
    case 'unfollow':
      method = 'POST';
      path = `/api/v1/friendships/destroy/${operation.accountId}/`;
      headers['Content-Type'] = 'application/x-www-form-urlencoded';
      break;
  }

  try {
    const response = await fetch(path, { method, headers, credentials: 'include', signal: AbortSignal.timeout(30_000) });
    const text = await response.text();
    let body: unknown = null;
    try {
      body = JSON.parse(text);
    } catch {
      // Not JSON: the caller decides from the status and the final address.
    }
    return {
      type: 'response',
      viewerId,
      status: response.status,
      body,
      redirectedToLogin: new URL(response.url).pathname.startsWith('/accounts/login'),
    };
  } catch {
    return { type: 'network' };
  }
}
