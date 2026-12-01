// Hey AI — Background Service Worker (v3.0)
// Auto-refreshes open ChatGPT/Gemini tabs on extension install/reload
// so stale content scripts never linger in memory.

chrome.runtime.onInstalled.addListener(() => {
  chrome.tabs.query({}, (tabs) => {
    for (const tab of tabs) {
      if (
        tab.id &&
        tab.id > 0 &&
        tab.url &&
        (tab.url.includes('chatgpt.com') ||
          tab.url.includes('chat.openai.com') ||
          tab.url.includes('gemini.google.com'))
      ) {
        chrome.tabs.reload(tab.id).catch(() => {});
      }
    }
  });
});
