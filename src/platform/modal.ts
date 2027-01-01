/**
 * Shows or hides the modal on the Instagram page. Serialized and injected through chrome.scripting,
 * so it must not reference anything outside its own body.
 */
export function toggleModalInPage(url: string): void {
  const id = 'follow-radar-modal';
  const existing = document.getElementById(id);
  if (existing) {
    // Hidden instead of removed: a scan or batch in progress goes on.
    const show = existing.style.display === 'none';
    existing.style.setProperty('display', show ? 'block' : 'none', 'important');
    return;
  }
  const host = document.createElement('div');
  host.id = id;
  host.style.cssText = 'display:block!important;position:fixed!important;inset:0!important;z-index:2147483647!important';
  const root = host.attachShadow({ mode: 'closed' });
  const backdrop = document.createElement('div');
  backdrop.style.cssText = 'position:absolute;inset:0;display:grid;place-items:center;background:rgb(17 19 24 / .55)';
  backdrop.addEventListener('click', (event) => {
    if (event.target === backdrop) host.style.setProperty('display', 'none', 'important');
  });
  backdrop.addEventListener('wheel', (event) => event.preventDefault(), { passive: false });
  const frame = document.createElement('iframe');
  frame.src = url;
  frame.title = 'Follow Radar';
  frame.allow = 'clipboard-write';
  frame.style.cssText =
    'width:min(1180px,calc(100vw - 32px));height:min(860px,calc(100vh - 32px));border:0;border-radius:20px;background:#f7f8fa;box-shadow:0 24px 80px rgb(17 19 24 / .35)';
  frame.addEventListener('load', () => frame.focus());
  backdrop.append(frame);
  root.append(backdrop);
  document.documentElement.append(host);
}

export function removeModalInPage(): void {
  document.getElementById('follow-radar-modal')?.remove();
}
