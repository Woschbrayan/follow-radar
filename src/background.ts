import { removeModalInPage, toggleModalInPage } from './platform/modal';

const INSTAGRAM = 'https://www.instagram.com/';

function toggle(tabId: number) {
  return chrome.scripting.executeScript({ target: { tabId }, func: toggleModalInPage, args: [chrome.runtime.getURL('analyzer.html')] });
}

function loaded(tabId: number): Promise<void> {
  return new Promise((resolve) => {
    const finish = () => {
      chrome.tabs.onUpdated.removeListener(onUpdated);
      chrome.tabs.onRemoved.removeListener(onRemoved);
      resolve();
    };
    const onUpdated = (id: number, change: chrome.tabs.TabChangeInfo) => void (id === tabId && change.status === 'complete' && finish());
    const onRemoved = (id: number) => void (id === tabId && finish());
    chrome.tabs.onUpdated.addListener(onUpdated);
    chrome.tabs.onRemoved.addListener(onRemoved);
  });
}

chrome.action.onClicked.addListener(async (tab) => {
  // The address is only visible on hosts the extension may access.
  if (tab.id !== undefined && tab.url?.startsWith(INSTAGRAM)) {
    await toggle(tab.id);
    return;
  }
  const created = await chrome.tabs.create({ url: INSTAGRAM });
  if (created.id === undefined) return;
  await loaded(created.id);
  await toggle(created.id);
});

// After an update, modals left on open pages belong to the old version and no longer work.
chrome.runtime.onInstalled.addListener(async () => {
  for (const tab of await chrome.tabs.query({ url: `${INSTAGRAM}*` })) {
    if (tab.id !== undefined && !tab.discarded) {
      await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: removeModalInPage }).catch(() => {});
    }
  }
});
