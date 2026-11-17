import React, { useState, useEffect } from "react";
import {
  ShieldCheck,
  MonitorPlay,
  Laptop,
  CheckCircle2,
  Folder,
  Play,
  Square,
  Copy,
  ExternalLink,
  Check,
  MessageSquareText,
  FileText,
  Radio,
  Pencil,
  SlidersHorizontal,
} from "lucide-react";

type PopupView = "ready" | "consent" | "active";

export default function Popup() {
  const [view, setView] = useState<PopupView>("ready");
  const [consentChecked, setConsentChecked] = useState(false);
  const [copiedNotice, setCopiedNotice] = useState(false);
  const [activeTabTitle, setActiveTabTitle] = useState("Google Meet");
  const [subject, setSubject] = useState("Computer science");
  const [isEditingSubject, setIsEditingSubject] = useState(false);
  const [isCapturing, setIsCapturing] = useState(false);
  const [slideCount, setSlideCount] = useState(0);
  const [wordCount, setWordCount] = useState(0);

  // Sync state with chrome.storage.local or localStorage
  useEffect(() => {
    if (typeof chrome !== "undefined" && chrome.storage && chrome.storage.local) {
      chrome.storage.local.get(
        ["isCapturing", "slideCount", "wordCount", "subject"],
        (result) => {
          if (result.isCapturing) {
            setIsCapturing(true);
            setView("active");
            setSlideCount(result.slideCount || 14);
            setWordCount(result.wordCount || 1248);
          }
          if (result.subject) setSubject(result.subject);
        }
      );

      // Detect active tab title
      if (chrome.tabs && chrome.tabs.query) {
        chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
          if (tabs && tabs[0]) {
            const title = tabs[0].title || "Google Meet";
            setActiveTabTitle(title.length > 32 ? title.substring(0, 32) + "..." : title);
          }
        });
      }
    } else {
      // Local development fallback
      const saved = localStorage.getItem("jotdown-extension-state");
      if (saved) {
        try {
          const parsed = JSON.parse(saved);
          if (parsed.isCapturing) {
            setIsCapturing(true);
            setView("active");
            setSlideCount(parsed.slideCount || 14);
            setWordCount(parsed.wordCount || 1248);
          }
        } catch (e) {
          // ignore
        }
      }
    }
  }, []);

  const handleStartConsent = () => {
    setView("consent");
  };

  const handleConfirmStart = () => {
    const initialState = {
      subject: subject,
      slideCount: 14,
      wordCount: 1248,
    };

    if (typeof chrome !== "undefined" && chrome.tabs && chrome.tabs.query) {
      chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
        if (tabs && tabs[0]?.id) {
          const tabId = tabs[0].id;
          chrome.tabs.sendMessage(tabId, {
            action: "START_CAPTURE",
            state: initialState,
          }).catch(() => {
            // If content script was not already loaded on this page, inject it
            if (chrome.scripting && tabId) {
              chrome.scripting.executeScript(
                {
                  target: { tabId },
                  files: ["content.js"],
                },
                () => {
                  setTimeout(() => {
                    chrome.tabs.sendMessage(tabId, {
                      action: "START_CAPTURE",
                      state: initialState,
                    }).catch(() => {});
                  }, 100);
                }
              );
            }
          });
        }
        // Auto-close extension dropdown so user can interact with the middle modal
        window.close();
      });
    } else {
      // Local development fallback
      window.dispatchEvent(new CustomEvent("jotdown-start-capture", { detail: initialState }));
    }
  };

  const handleStopCapture = () => {
    setIsCapturing(false);
    setView("ready");

    if (typeof chrome !== "undefined" && chrome.storage && chrome.storage.local) {
      chrome.storage.local.set({ isCapturing: false });
      // Notify active tab to open confirmation or remove pill
      if (chrome.tabs && chrome.tabs.query) {
        chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
          if (tabs && tabs[0]?.id) {
            chrome.tabs.sendMessage(tabs[0].id, { action: "STOP_CAPTURE" }).catch(() => {});
          }
        });
      }
    } else {
      localStorage.removeItem("jotdown-extension-state");
    }

    openDashboard();
  };

  const openDashboard = () => {
    if (typeof chrome !== "undefined" && chrome.tabs && chrome.runtime) {
      const url = chrome.runtime.getURL("index.html");
      chrome.tabs.create({ url });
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
    } catch (err) {
      // fallback
    }
  };

  return (
    <div className="w-[360px] min-h-[460px] bg-[#f8fafc] text-[#0f172a] font-sans antialiased border border-slate-200 shadow-xl rounded-xl p-4 flex flex-col justify-between select-none">
      {/* VIEW: READY STATE (S2 Wireframe) or ACTIVE CAPTURE */}
      {view !== "consent" && (
        <div className="flex-1 flex flex-col">
          {/* Header */}
          <div className="flex items-center justify-between pb-3 border-b border-slate-200">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-indigo-600 text-white flex items-center justify-center font-bold text-base shadow-sm">
                J
              </div>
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
              <span
                className={`w-2 h-2 rounded-full ${
                  isCapturing ? "bg-red-500 animate-pulse" : "bg-emerald-500"
                }`}
              />
              <span className="text-slate-700">{isCapturing ? "Capturing" : "Ready"}</span>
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
                  onBlur={() => setIsEditingSubject(false)}
                  onKeyDown={(e) => e.key === "Enter" && setIsEditingSubject(false)}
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

          {/* Main Action Button */}
          <div className="mt-4">
            {!isCapturing ? (
              <button
                onClick={handleStartConsent}
                className="w-full bg-[#1e293b] hover:bg-[#0f172a] text-white py-2.5 px-4 rounded-lg font-medium text-xs flex items-center justify-center gap-2 cursor-pointer shadow-sm transition-all active:scale-[0.99]"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                Start Lecture Capture
              </button>
            ) : (
              <button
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

          {/* Action Buttons */}
          <div className="mt-4 flex items-center gap-2">
            <button
              onClick={() => setView("ready")}
              className="flex-1 bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 py-2 rounded-lg font-medium text-xs cursor-pointer text-center"
            >
              Cancel
            </button>
            <button
              disabled={!consentChecked}
              onClick={handleConfirmStart}
              className={`flex-1 py-2 rounded-lg font-medium text-xs text-center transition-all ${
                consentChecked
                  ? "bg-[#1e293b] hover:bg-[#0f172a] text-white cursor-pointer shadow-sm"
                  : "bg-slate-300 text-slate-500 cursor-not-allowed"
              }`}
            >
              Start Lecture Capture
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
