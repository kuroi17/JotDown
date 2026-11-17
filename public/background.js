// JotDown Extension - Background Service Worker (Manifest V3)

chrome.runtime.onInstalled.addListener(() => {
  chrome.storage.local.set({
    isCapturing: false,
    isPaused: false,
    slideCount: 0,
    wordCount: 0,
    subject: "Computer science",
  });
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.action === "OPEN_DASHBOARD") {
    const dashboardUrl = chrome.runtime.getURL("index.html");
    chrome.tabs.create({ url: dashboardUrl });
    sendResponse({ status: "dashboard_opened" });
  }
});
