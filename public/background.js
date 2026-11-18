// JotDown Extension - Background Service Worker (Manifest V3)

const DEFAULT_STATE = {
  isCapturing: false,
  isPaused: false,
  capturingTabId: null,
  slideCount: 0,
  wordCount: 0,
  subject: "Computer science",
};

chrome.runtime.onInstalled.addListener(() => {
  chrome.storage.local.get(Object.keys(DEFAULT_STATE), (existing) => {
    chrome.storage.local.set({
      ...DEFAULT_STATE,
      ...existing,
      // Always start clean on install/reload
      isCapturing: false,
      isPaused: false,
      capturingTabId: null,
    });
  });
});

async function openOrFocusDashboard(afterCapture = false) {
  const baseUrl = chrome.runtime.getURL("index.html");
  const targetUrl = afterCapture ? `${baseUrl}?captured=1` : baseUrl;
  const tabs = await chrome.tabs.query({});
  const existing = tabs.find((tab) => tab.url && tab.url.startsWith(baseUrl));

  if (existing && existing.id !== undefined) {
    await chrome.tabs.update(existing.id, afterCapture ? { active: true, url: targetUrl } : { active: true });
    if (existing.windowId !== undefined) {
      await chrome.windows.update(existing.windowId, { focused: true });
    }
    return;
  }

  await chrome.tabs.create({ url: targetUrl });
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.action === "GET_TAB_ID") {
    sendResponse({ tabId: sender.tab?.id ?? null });
    return false;
  }

  if (message.action === "START_CAPTURE_SESSION") {
    const tabId = sender.tab?.id ?? null;
    chrome.storage.local.set(
      {
        isCapturing: true,
        isPaused: false,
        capturingTabId: tabId,
        slideCount: message.slideCount ?? 14,
        wordCount: message.wordCount ?? 1248,
        ...(message.subject ? { subject: message.subject } : {}),
        startTime: Date.now(),
      },
      () => sendResponse({ status: "started", tabId })
    );
    return true;
  }

  if (message.action === "STOP_CAPTURE_SESSION") {
    chrome.storage.local.set(
      {
        isCapturing: false,
        isPaused: false,
        capturingTabId: null,
      },
      () => sendResponse({ status: "stopped" })
    );
    return true;
  }

  if (message.action === "OPEN_DASHBOARD") {
    openOrFocusDashboard(Boolean(message.afterCapture))
      .then(() => sendResponse({ status: "dashboard_opened" }))
      .catch(() => sendResponse({ status: "error" }));
    return true;
  }
});

// Auto-cleanup capture session if the user closes the capturing tab directly
chrome.tabs.onRemoved.addListener((closedTabId) => {
  chrome.storage.local.get(["isCapturing", "capturingTabId"], (result) => {
    if (result.isCapturing && result.capturingTabId === closedTabId) {
      chrome.storage.local.set({
        isCapturing: false,
        isPaused: false,
        capturingTabId: null,
      });
    }
  });
});
