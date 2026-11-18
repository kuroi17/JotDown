import React, { useState, useEffect } from "react";
import {
  AlertCircle,
  MonitorPlay,
  Laptop,
  Play,
  Square,
  Copy,
  ExternalLink,
  Check,
  MessageSquareText,
} from "lucide-react";

type PopupView = "ready" | "consent" | "active";

function isGoogleMeetUrl(url?: string): boolean {
  if (!url) return false;
  try {
    return new URL(url).hostname === "meet.google.com";
  } catch {
    return false;
  }
}

const MEET_REQUIRED_WARNING = "Open an active Google Meet tab to start capture.";

export default function Popup() {
  const [view, setView] = useState<PopupView>("ready");
  const [consentChecked, setConsentChecked] = useState(false);
  const [copiedNotice, setCopiedNotice] = useState(false);
  const [activeTabTitle, setActiveTabTitle] = useState("Google Meet");
  const [isMeetTab, setIsMeetTab] = useState(true);
  const [subject, setSubject] = useState("Computer science");
  const [isEditingSubject, setIsEditingSubject] = useState(false);
  const [isCapturing, setIsCapturing] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [capturingTabId, setCapturingTabId] = useState<number | null>(null);
  const [slideCount, setSlideCount] = useState(0);
  const [wordCount, setWordCount] = useState(0);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  // Sync state with chrome.storage.local (live) or localStorage
  useEffect(() => {
    if (typeof chrome !== "undefined" && chrome.storage && chrome.storage.local) {
      chrome.storage.local.get(
        ["isCapturing", "isPaused", "capturingTabId", "slideCount", "wordCount", "subject"],
        (result: Record<string, any>) => {
          if (result.isCapturing) {
            setIsCapturing(true);
            setIsPaused(Boolean(result.isPaused));
            setCapturingTabId(
              typeof result.capturingTabId === "number" ? result.capturingTabId : null
            );
            setView("active");
            setSlideCount(typeof result.slideCount === "number" ? result.slideCount : 0);
            setWordCount(typeof result.wordCount === "number" ? result.wordCount : 0);
          }
          if (result.subject) setSubject(result.subject);
        }
      );

      // Detect active tab title & verify Google Meet origin
      if (chrome.tabs && chrome.tabs.query) {
        chrome.tabs.query(
          { active: true, currentWindow: true },
          (tabs: Array<{ title?: string; url?: string }>) => {
            if (tabs && tabs[0]) {
              const title = tabs[0].title || "Active Tab";
              setActiveTabTitle(title.length > 32 ? title.substring(0, 32) + "..." : title);
              setIsMeetTab(isGoogleMeetUrl(tabs[0].url));
            } else {
              setIsMeetTab(false);
            }
          }
        );
      }

      const handleStorageChange = (
        changes: Record<string, { newValue?: any }>,
        area: string
      ) => {
        if (area !== "local") return;
        if (changes.isCapturing) {
          const active = Boolean(changes.isCapturing.newValue);
          setIsCapturing(active);
          setView(active ? "active" : "ready");
          if (!active) {
            setIsPaused(false);
            setSlideCount(0);
            setWordCount(0);
          }
        }
        if (changes.isPaused) setIsPaused(Boolean(changes.isPaused.newValue));
        if (changes.slideCount && typeof changes.slideCount.newValue === "number") {
          setSlideCount(changes.slideCount.newValue);
        }
        if (changes.wordCount && typeof changes.wordCount.newValue === "number") {
          setWordCount(changes.wordCount.newValue);
        }
      };

      chrome.storage.onChanged?.addListener(handleStorageChange);
      return () => chrome.storage.onChanged?.removeListener(handleStorageChange);
    } else {
      // Local development fallback
      const saved = localStorage.getItem("jotdown-extension-state");
      if (saved) {
        try {
          const parsed = JSON.parse(saved);
          if (parsed.isCapturing) {
            setIsCapturing(true);
            setIsPaused(Boolean(parsed.isPaused));
            setView("active");
            setSlideCount(typeof parsed.slideCount === "number" ? parsed.slideCount : 0);
            setWordCount(typeof parsed.wordCount === "number" ? parsed.wordCount : 0);
          }
          if (parsed.subject) setSubject(parsed.subject);
        } catch {
          // ignore invalid JSON
        }
      }
    }
  }, []);

  const commitSubject = () => {
    const cleaned = subject.trim() || "Computer science";
    setSubject(cleaned);
    setIsEditingSubject(false);

    if (typeof chrome !== "undefined" && chrome.storage && chrome.storage.local) {
      chrome.storage.local.set({ subject: cleaned });
    } else {
      try {
        const saved = localStorage.getItem("jotdown-extension-state");
        const parsed = saved ? JSON.parse(saved) : {};
        localStorage.setItem(
          "jotdown-extension-state",
          JSON.stringify({ ...parsed, subject: cleaned })
        );
      } catch {
        // ignore
      }
    }
  };

  const handleStartConsent = () => {
    if (!isMeetTab) {
      setErrorMessage(MEET_REQUIRED_WARNING);
      return;
    }
    setErrorMessage(null);
    setView("consent");
  };

  const sendMessageWithInjectFallback = async (
    tabId: number,
    payload: Record<string, unknown>
  ): Promise<boolean> => {
    try {
      await chrome.tabs.sendMessage(tabId, payload);
      return true;
    } catch {
      if (!chrome.scripting) return false;
      try {
        await chrome.scripting.executeScript({
          target: { tabId },
          files: ["content.js"],
        });
        await chrome.tabs.sendMessage(tabId, payload);
        return true;
      } catch {
        return false;
      }
    }
  };

  const handleConfirmStart = async () => {
    setErrorMessage(null);
    const cleanedSubject = subject.trim() || "Computer science";
    const initialState = {
      subject: cleanedSubject,
    };

    if (typeof chrome !== "undefined" && chrome.tabs && chrome.tabs.query) {
      setIsBusy(true);
      try {
        const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
        const activeTab = tabs[0];

        if (!activeTab?.id || !isGoogleMeetUrl(activeTab.url)) {
          setIsMeetTab(false);
          setErrorMessage(MEET_REQUIRED_WARNING);
          setIsBusy(false);
          return;
        }

        if (chrome.storage && chrome.storage.local) {
          chrome.storage.local.set({ subject: cleanedSubject });
        }

        const delivered = await sendMessageWithInjectFallback(activeTab.id, {
          action: "START_CAPTURE",
          state: initialState,
        });

        if (!delivered) {
          setErrorMessage("Could not connect to this tab. Refresh the page and try again.");
          setIsBusy(false);
          return;
        }

        // Only close popup after the message is confirmed delivered to the tab
        window.close();
      } catch {
        setErrorMessage("Could not start capture on this tab. Please try again.");
        setIsBusy(false);
      }
    } else {
      // Local development fallback
      window.dispatchEvent(new CustomEvent("jotdown-start-capture", { detail: initialState }));
    }
  };

  const handleStopCapture = async () => {
    setErrorMessage(null);

    if (typeof chrome !== "undefined" && chrome.tabs && chrome.tabs.query) {
      setIsBusy(true);
      try {
        const activeTabs = await chrome.tabs.query({ active: true, currentWindow: true });
        const targetTabId = capturingTabId ?? activeTabs[0]?.id ?? null;

        if (targetTabId !== null) {
          // Focus the capturing tab if user triggered Stop from another tab
          if (activeTabs[0]?.id !== targetTabId) {
            try {
              await chrome.tabs.update(targetTabId, { active: true });
            } catch {
              // Tab may have been closed; fall through to cleanup below
            }
          }

          const delivered = await sendMessageWithInjectFallback(targetTabId, {
            action: "STOP_CAPTURE",
          });

          if (delivered) {
            // Let the centered "Stop capture?" confirmation modal handle final stop + dashboard open
            window.close();
            return;
          }
        }

        // Fallback if capturing tab was already closed/unreachable: clean up and open dashboard
        if (chrome.runtime && chrome.runtime.sendMessage) {
          await chrome.runtime.sendMessage({ action: "STOP_CAPTURE_SESSION" });
          await chrome.runtime.sendMessage({ action: "OPEN_DASHBOARD" });
        }
        setIsCapturing(false);
        setIsPaused(false);
        setView("ready");
        window.close();
      } catch {
        setIsBusy(false);
      }
    } else {
      localStorage.removeItem("jotdown-extension-state");
      setIsCapturing(false);
      setIsPaused(false);
      setView("ready");
      window.open("/index.html", "_blank");
    }
  };

  const openDashboard = async () => {
    if (typeof chrome !== "undefined" && chrome.runtime && chrome.runtime.sendMessage) {
      try {
        await chrome.runtime.sendMessage({ action: "OPEN_DASHBOARD" });
        window.close();
      } catch {
        const url = chrome.runtime.getURL("index.html");
        chrome.tabs.create({ url });
      }
    } else {
      window.open("/index.html", "_blank");
    }
  };

  const copyNoticeText = async () => {
    const text =
      "I'm capturing captions and shared slides with JotDown for personal study. The capture stays on my device.";
    try {
      if (navigator.clipboard) {
        await navigator.clipboard.writeText(text);
      }
      setCopiedNotice(true);
      setTimeout(() => setCopiedNotice(false), 2000);
    } catch {
      // ignore
    }
  };

  const statusDotClass = isCapturing
    ? isPaused
      ? "bg-amber-500"
      : "bg-red-500 animate-pulse"
    : "bg-emerald-500";
  const statusLabel = isCapturing ? (isPaused ? "Paused" : "Capturing") : "Ready";

  return (
    <div className="w-[360px] min-h-[460px] bg-[#f8fafc] text-[#0f172a] font-sans antialiased p-4 flex flex-col justify-between select-none">
      {/* VIEW: READY STATE (S2 Wireframe) or ACTIVE CAPTURE */}
      {view !== "consent" && (
        <div className="flex-1 flex flex-col">
          {/* Header */}
          <div className="flex items-center justify-between pb-3 border-b border-slate-200">
            <div className="flex items-center gap-2.5">
              <img
                src="/logo.png"
                alt="JotDown logo"
                className="w-8 h-8 rounded-lg object-cover shadow-sm"
              />
              <div>
                <h1 className="text-sm font-semibold tracking-tight leading-none text-slate-900">
                  JotDown
                </h1>
                <p className="text-[11px] text-slate-500 mt-0.5 leading-none">
                  Local First Note Taker
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-medium bg-slate-100 border border-slate-200">
              <span className={`w-2 h-2 rounded-full ${statusDotClass}`} />
              <span className="text-slate-700">{statusLabel}</span>
            </div>
          </div>

          {/* Active Tab Card */}
          <div className="mt-3.5 bg-white border border-slate-200 rounded-lg p-3 shadow-xs">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-bold tracking-wider text-slate-400 uppercase">
                Active Tab
              </span>
              <span className="text-[10px] font-semibold text-slate-500 bg-slate-100 px-1.5 py-0.5 rounded border border-slate-200">
                LOCAL ONLY
              </span>
            </div>
            <p className="text-xs font-semibold text-slate-800 mt-1 truncate">
              {activeTabTitle}
            </p>

            <div className="mt-2.5 pt-2 border-t border-slate-100 flex items-center justify-between text-xs">
              <span className="text-slate-500 text-[11px]">Subject (suggested)</span>
              {isEditingSubject ? (
                <input
                  type="text"
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  onBlur={commitSubject}
                  onKeyDown={(e) => e.key === "Enter" && commitSubject()}
                  autoFocus
                  className="text-xs font-semibold text-slate-800 border-b border-indigo-500 outline-none px-1 py-0.5 w-32"
                />
              ) : (
                <div className="flex items-center gap-1.5">
                  <span className="font-semibold text-slate-800">{subject}</span>
                  <button
                    onClick={() => setIsEditingSubject(true)}
                    className="text-[11px] text-indigo-600 hover:text-indigo-800 cursor-pointer font-medium"
                  >
                    Edit
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Value Badges Row */}
          <div className="mt-3 grid grid-cols-3 gap-2">
            <div className="bg-slate-100/90 border border-slate-200 rounded-md py-1.5 px-2 text-center">
              <span className="text-[11px] font-medium text-slate-700 flex items-center justify-center gap-1">
                <Check className="w-3 h-3 text-emerald-600" /> No bot
              </span>
            </div>
            <div className="bg-slate-100/90 border border-slate-200 rounded-md py-1.5 px-2 text-center">
              <span className="text-[11px] font-medium text-slate-700 flex items-center justify-center gap-1">
                <Laptop className="w-3 h-3 text-indigo-600" /> On-device
              </span>
            </div>
            <div className="bg-slate-100/90 border border-slate-200 rounded-md py-1.5 px-2 text-center">
              <span className="text-[11px] font-medium text-slate-700 flex items-center justify-center gap-1">
                <Check className="w-3 h-3 text-emerald-600" /> Free
              </span>
            </div>
          </div>

          {/* Non-Meet Tab Warning */}
          {!isCapturing && !isMeetTab && (
            <div className="mt-3 flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 p-2.5 text-[11px] text-amber-900">
              <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <span className="leading-snug">{MEET_REQUIRED_WARNING}</span>
            </div>
          )}

          {/* Main Action Button */}
          <div className="mt-4">
            {!isCapturing ? (
              <button
                disabled={!isMeetTab}
                onClick={handleStartConsent}
                className={`w-full py-2.5 px-4 rounded-lg font-medium text-xs flex items-center justify-center gap-2 transition-all ${
                  isMeetTab
                    ? "bg-[#1e293b] hover:bg-[#0f172a] text-white cursor-pointer shadow-sm active:scale-[0.99]"
                    : "bg-slate-200 text-slate-500 cursor-not-allowed"
                }`}
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                Start Lecture Capture
              </button>
            ) : (
              <button
                disabled={isBusy}
                onClick={handleStopCapture}
                className="w-full bg-slate-800 hover:bg-slate-900 text-white py-2.5 px-4 rounded-lg font-medium text-xs flex items-center justify-center gap-2 cursor-pointer shadow-sm transition-all active:scale-[0.99]"
              >
                <Square className="w-3.5 h-3.5 fill-current text-red-400" />
                Stop & Review
              </button>
            )}
          </div>

          {/* Stats Metrics (Wireframe: Slides & Words) */}
          <div className="mt-4 grid grid-cols-2 gap-2.5">
            <div className="bg-white border border-slate-200 rounded-lg p-2.5 shadow-2xs">
              <span className="text-[10px] font-bold tracking-wider text-slate-400 uppercase">
                Slides
              </span>
              <p className="text-xl font-bold text-slate-900 mt-0.5">
                {isCapturing ? slideCount : 0}
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-lg p-2.5 shadow-2xs">
              <span className="text-[10px] font-bold tracking-wider text-slate-400 uppercase">
                Words
              </span>
              <p className="text-xl font-bold text-slate-900 mt-0.5">
                {isCapturing ? wordCount.toLocaleString() : 0}
              </p>
            </div>
          </div>
        </div>
      )}

      {/* VIEW: CONSENT DIALOG (S3 Wireframe - "Ready to capture your lecture?") */}
      {view === "consent" && (
        <div className="flex-1 flex flex-col">
          <div className="pb-2 border-b border-slate-200">
            <h2 className="text-sm font-bold text-slate-900">
              Ready to capture your lecture?
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              JotDown captures lecture content.
            </p>
          </div>

          {/* What will be captured */}
          <div className="mt-3">
            <h3 className="text-[11px] font-bold text-slate-800 uppercase tracking-wide">
              What will be captured
            </h3>
            <div className="mt-2 space-y-2">
              <div className="flex items-start gap-2.5">
                <MessageSquareText className="w-4 h-4 text-slate-600 mt-0.5 shrink-0" />
                <div>
                  <strong className="text-xs font-semibold text-slate-800 block leading-tight">
                    Live captions
                  </strong>
                  <span className="text-[11px] text-slate-500 block leading-tight">
                    Available captions from the meeting
                  </span>
                </div>
              </div>
              <div className="flex items-start gap-2.5">
                <MonitorPlay className="w-4 h-4 text-slate-600 mt-0.5 shrink-0" />
                <div>
                  <strong className="text-xs font-semibold text-slate-800 block leading-tight">
                    Shared slides
                  </strong>
                  <span className="text-[11px] text-slate-500 block leading-tight">
                    Detected presentation content
                  </span>
                </div>
              </div>
              <div className="flex items-start gap-2.5">
                <Laptop className="w-4 h-4 text-slate-600 mt-0.5 shrink-0" />
                <div>
                  <strong className="text-xs font-semibold text-slate-800 block leading-tight">
                    Local storage
                  </strong>
                  <span className="text-[11px] text-slate-500 block leading-tight">
                    Captured data stays on this device.
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Consent Checkbox */}
          <div className="mt-3.5 pt-2.5 border-t border-slate-200">
            <p className="text-[11px] text-slate-600 mb-2">
              Let other participants know when required.
            </p>
            <label className="flex items-start gap-2 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={consentChecked}
                onChange={(e) => setConsentChecked(e.target.checked)}
                className="mt-0.5 h-3.5 w-3.5 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
              />
              <span className="text-xs font-medium text-slate-800 leading-tight">
                The instructor has allowed capture for personal study.
              </span>
            </label>
          </div>

          {/* Notice to share box */}
          <div className="mt-3 bg-white border border-slate-200 rounded-lg p-2.5">
            <div className="flex items-center justify-between mb-1">
              <span className="text-[10px] font-bold text-slate-700">
                Notice to share when required
              </span>
            </div>
            <p className="text-[11px] text-slate-600 italic leading-snug">
              "I'm capturing captions and shared slides with JotDown for personal study. The capture
              stays on my device."
            </p>
            <div className="mt-1.5 flex justify-end">
              <button
                onClick={copyNoticeText}
                className="text-[11px] text-indigo-600 hover:text-indigo-800 font-semibold flex items-center gap-1 cursor-pointer"
              >
                <Copy className="w-3 h-3" />
                {copiedNotice ? "Copied!" : "Copy notice"}
              </button>
            </div>
          </div>

          {/* Inline Error Banner (e.g., restricted chrome:// page) */}
          {errorMessage && (
            <div className="mt-3 flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 p-2.5 text-[11px] text-amber-900">
              <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <span className="leading-snug">{errorMessage}</span>
            </div>
          )}

          {/* Action Buttons */}
          <div className="mt-4 flex items-center gap-2">
            <button
              onClick={() => {
                setErrorMessage(null);
                setView("ready");
              }}
              className="flex-1 bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 py-2 rounded-lg font-medium text-xs cursor-pointer text-center"
            >
              Cancel
            </button>
            <button
              disabled={!consentChecked || isBusy || !isMeetTab}
              onClick={handleConfirmStart}
              className={`flex-1 py-2 rounded-lg font-medium text-xs text-center transition-all ${
                consentChecked && !isBusy && isMeetTab
                  ? "bg-[#1e293b] hover:bg-[#0f172a] text-white cursor-pointer shadow-sm"
                  : "bg-slate-300 text-slate-500 cursor-not-allowed"
              }`}
            >
              {isBusy ? "Opening..." : "Start Lecture Capture"}
            </button>
          </div>
        </div>
      )}

      {/* Persistent Footer: Open Lecture Dashboard Link */}
      <div className="mt-4 pt-3 border-t border-slate-200 text-center">
        <button
          onClick={openDashboard}
          className="text-xs text-slate-600 hover:text-indigo-600 font-medium inline-flex items-center gap-1 cursor-pointer transition-colors"
        >
          <span>Open Lecture Dashboard</span>
          <ExternalLink className="w-3 h-3" />
        </button>
      </div>
    </div>
  );
}
