export type Operation =
  | { type: 'username' }
  | { type: 'profile'; username: string }
  | { type: 'page'; kind: 'followers' | 'following'; cursor: string | null }
  | { type: 'followed_by'; accountIds: string[] }
  | { type: 'search'; username: string }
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

  if (operation.type === 'username') {
    // The page already knows the account name, which saves a request that Instagram often refuses.
    const fromData = [...document.scripts]
      .map((script) => /"PolarisViewer",\[\],\{.{0,4000}?"username":"([\w.]+)"/s.exec(script.textContent ?? '')?.[1])
      .find(Boolean);
    const fromMenu = [...document.querySelectorAll<HTMLAnchorElement>('a[href^="/"]')]
      .filter((link) => link.querySelector('img') && !link.closest('main, article'))
      .map((link) => /^\/([\w.]+)\/$/.exec(link.getAttribute('href') ?? '')?.[1])
      .find((name) => name && document.querySelector(`a[href="/${name}/"] img[alt*="${name}"]`));
    const username = fromData ?? fromMenu;
    if (username) return { type: 'response', viewerId, status: 200, body: { username }, redirectedToLogin: false };
  }

  const headers: Record<string, string> = {
    // Public id of the Instagram web app, the same for everyone.
    'X-IG-App-ID': '936619743392459',
    'X-Requested-With': 'XMLHttpRequest',
    'X-CSRFToken': cookie('csrftoken'),
  };
  let method = 'GET';
  let payload: string | undefined;
  let path: string;
  switch (operation.type) {
    case 'username':
      path = '/api/v1/accounts/edit/web_form_data/';
      break;
    case 'profile':
      path = `/api/v1/users/web_profile_info/?${new URLSearchParams({ username: operation.username })}`;
      break;
    case 'page': {
      const query = new URLSearchParams({ count: '50', search_surface: 'follow_list_page' });
      if (operation.cursor) query.set('max_id', operation.cursor);
      path = `/api/v1/friendships/${viewerId}/${operation.kind}/?${query}`;
      break;
    }
    case 'search': {
      const query = new URLSearchParams({ count: '50', search_surface: 'follow_list_page', query: operation.username });
      path = `/api/v1/friendships/${viewerId}/followers/?${query}`;
      break;
    }
    case 'followed_by':
      // A read, although Instagram takes it as a POST.
      method = 'POST';
      path = '/api/v1/friendships/show_many/';
      payload = new URLSearchParams({ user_ids: operation.accountIds.join(',') }).toString();
      break;
    case 'friendship':
      path = `/api/v1/friendships/show/${operation.accountId}/`;
      break;
    case 'unfollow':
      method = 'POST';
      path = `/api/v1/friendships/destroy/${operation.accountId}/`;
      break;
  }

  if (method === 'POST') headers['Content-Type'] = 'application/x-www-form-urlencoded';

  try {
    const response = await fetch(path, { method, headers, body: payload, credentials: 'include', signal: AbortSignal.timeout(30_000) });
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
