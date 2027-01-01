import { IgError } from '../core/errors';
import { toggleModalInPage } from './modal';

/** The Instagram tab that holds this modal. */
export async function hostTab(): Promise<number> {
  const tab = await chrome.tabs.getCurrent();
  if (tab?.id === undefined) throw new IgError('network');
  return tab.id;
}

export async function toggleModal(): Promise<void> {
  const target = { tabId: await hostTab() };
  await chrome.scripting.executeScript({ target, func: toggleModalInPage, args: [chrome.runtime.getURL('analyzer.html')] });
}

export async function showWorking(working: boolean): Promise<void> {
  const tabId = await hostTab();
  await chrome.action.setBadgeBackgroundColor({ tabId, color: '#0866ff' });
  await chrome.action.setBadgeText({ tabId, text: working ? '…' : '' });
}
