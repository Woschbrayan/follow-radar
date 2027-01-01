// Opens the analyzer, or focuses it when it is already open, so two tabs never run actions at once.
chrome.action.onClicked.addListener(async () => {
  const url = chrome.runtime.getURL('analyzer.html');
  const contexts = await chrome.runtime.getContexts({
    contextTypes: [chrome.runtime.ContextType.TAB],
    documentUrls: [url],
  });
  const open = contexts[0];
  if (open && open.tabId >= 0) {
    await chrome.tabs.update(open.tabId, { active: true });
    await chrome.windows.update(open.windowId, { focused: true });
    return;
  }
  await chrome.tabs.create({ url });
});
