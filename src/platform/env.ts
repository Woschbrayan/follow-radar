/** False under `npm run dev`, where the page runs outside Chrome's extension system. */
export const isExtension = typeof chrome !== 'undefined' && Boolean(chrome.runtime?.id);
