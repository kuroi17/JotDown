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
  ShieldCheck,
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
  const [audioFallbackActive, setAudioFallbackActive] = useState(false);
  const [liveWhisperActive, setLiveWhisperActive] = useState(false);
  const [whisperDevice, setWhisperDevice] = useState<"webgpu" | "wasm">("wasm");
  const [whisperMode, setWhisperMode] = useState<"auto" | "live" | "post" | "off">("auto");

  // Sync state with chrome.storage.local (live) or localStorage
  useEffect(() => {
    if (typeof chrome !== "undefined" && chrome.storage && chrome.storage.local) {
      chrome.storage.local.get(
        [
          "isCapturing",
          "isPaused",
          "capturingTabId",
          "slideCount",
          "wordCount",
          "subject",
          "audioFallbackActive",
          "liveWhisperActive",
          "whisperDevice",
          "whisperMode",
        ],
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
            setAudioFallbackActive(Boolean(result.audioFallbackActive));
            setLiveWhisperActive(Boolean(result.liveWhisperActive));
            if (result.whisperDevice === "webgpu" || result.whisperDevice === "wasm") {
              setWhisperDevice(result.whisperDevice);
            }
          }
          if (result.subject) setSubject(result.subject);
          if (
            result.whisperMode === "auto" ||
            result.whisperMode === "live" ||
            result.whisperMode === "post" ||
            result.whisperMode === "off"
          ) {
            setWhisperMode(result.whisperMode);
          }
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
        if (changes.audioFallbackActive) {
          setAudioFallbackActive(Boolean(changes.audioFallbackActive.newValue));
        }
        if (changes.liveWhisperActive) {
          setLiveWhisperActive(Boolean(changes.liveWhisperActive.newValue));
        }
        if (changes.whisperDevice?.newValue) {
          setWhisperDevice(changes.whisperDevice.newValue === "webgpu" ? "webgpu" : "wasm");
        }
        if (changes.whisperMode?.newValue) {
          setWhisperMode(changes.whisperMode.newValue);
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
          chrome.storage.local.set({ subject: cleanedSubject, whisperMode });
        }

        // Prime tab audio capture directly inside this valid MV3 Popup user-gesture click
        // so Hybrid Whisper (Live on WebGPU + Per-Slide Post-Lecture Verification) activates seamlessly.
        if (whisperMode !== "off" && chrome.tabCapture && chrome.tabCapture.getMediaStreamId) {
          try {
            const streamId = await new Promise<string | null>((resolve) => {
              chrome.tabCapture.getMediaStreamId({ targetTabId: activeTab.id }, (id: string) => {
                if (chrome.runtime.lastError || !id) {
                  resolve(null);
                  return;
                }
                resolve(id);
              });
            });
            if (streamId) {
              await chrome.runtime.sendMessage({
                action: "PRIME_AUDIO_STREAM",
                tabId: activeTab.id,
                streamId,
                whisperMode,
              });
            }
          } catch {
            // Non-blocking: Google Meet caption capture still works cleanly even if tabCapture is unavailable
          }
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
    : isMeetTab
      ? "bg-emerald-500"
      : "bg-slate-400";
  const statusLabel = isCapturing
    ? isPaused
      ? "Paused"
      : "Recording"
    : isMeetTab
      ? "Meet connected"
      : "Standby";

  return (
    <div className="w-[360px] min-h-[400px] bg-white text-slate-900 font-sans antialiased p-4 flex flex-col justify-between select-none">
      {/* VIEW: READY STATE or ACTIVE RECORDING */}
      {view !== "consent" && (
        <div className="flex-1 flex flex-col">
          {/* Header */}
          <div className="flex items-center justify-between pb-3 border-b border-slate-100">
            <div className="flex items-center gap-2.5">
              <img
                src="/logo.png"
                alt="JotDown"
                className="w-7 h-7 rounded-lg object-cover shadow-xs"
              />
              <div>
                <h1 className="text-sm font-semibold tracking-tight text-slate-900 leading-none">
                  JotDown
                </h1>
                <p className="text-[10px] text-slate-400 mt-0.5 font-medium leading-none">
                  Lecture Companion
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-medium bg-slate-50 border border-slate-200/80">
              <span className={`w-1.5 h-1.5 rounded-full ${statusDotClass}`} />
              <span className="text-slate-600 font-medium">{statusLabel}</span>
            </div>
          </div>

          {!isCapturing ? (
            /* IDLE / READY STATE: FOCUSED WORKBENCH CONTROLS */
            <div className="mt-4 flex-1 flex flex-col justify-between">
              <div className="space-y-3">
                {/* Active Tab Target */}
                <div className="bg-slate-50/70 border border-slate-200/80 rounded-lg p-3">
                  <span className="text-[10px] font-semibold tracking-wider text-slate-400 uppercase block">
                    Target Meeting
                  </span>
                  <p className="text-xs font-medium text-slate-800 mt-1 truncate">
                    {activeTabTitle}
                  </p>
                </div>

                {/* Subject / Course Name Input */}
                <div className="bg-slate-50/70 border border-slate-200/80 rounded-lg p-3">
                  <label htmlFor="subject-input" className="text-[10px] font-semibold tracking-wider text-slate-400 uppercase block">
                    Course / Subject
                  </label>
                  <input
                    id="subject-input"
                    type="text"
                    value={subject}
                    onChange={(e) => setSubject(e.target.value)}
                    onBlur={commitSubject}
                    onKeyDown={(e) => e.key === "Enter" && commitSubject()}
                    placeholder="e.g. CS 101, Web Systems..."
                    className="mt-1 w-full text-xs font-semibold text-slate-900 bg-transparent border-b border-slate-300 focus:border-indigo-600 outline-none py-1 transition-colors"
                  />
                </div>

                {/* Hybrid Local Whisper Verification Mode */}
                <div className="bg-slate-50/70 border border-slate-200/80 rounded-lg p-3">
                  <div className="flex items-center justify-between">
                    <label htmlFor="whisper-mode-select" className="text-[10px] font-semibold tracking-wider text-slate-400 uppercase block">
                      Hybrid Whisper Assist
                    </label>
                    <span className="text-[10px] font-medium text-indigo-600">On-Device</span>
                  </div>
                  <select
                    id="whisper-mode-select"
                    value={whisperMode}
                    onChange={(e) => {
                      const next = e.target.value as "auto" | "live" | "post" | "off";
                      setWhisperMode(next);
                      if (typeof chrome !== "undefined" && chrome.storage?.local) {
                        chrome.storage.local.set({ whisperMode: next });
                      }
                    }}
                    className="mt-1.5 w-full text-xs font-medium text-slate-800 bg-white border border-slate-200 rounded-md px-2 py-1.5 outline-none focus:border-indigo-600 cursor-pointer"
                  >
                    <option value="auto">Adaptive (WebGPU Live / CPU Post-Lecture)</option>
                    <option value="live">Live Assist (Verify gibberish live)</option>
                    <option value="post">Post-Lecture Only (Zero live CPU load)</option>
                    <option value="off">Off (Google Meet captions only)</option>
                  </select>
                </div>

                {/* Non-Meet Tab Warning */}
                {!isMeetTab && (
                  <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50/70 p-2.5 text-[11px] text-amber-900">
                    <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                    <span className="leading-snug">{MEET_REQUIRED_WARNING}</span>
                  </div>
                )}
              </div>

              {/* Primary Action Button */}
              <div className="mt-4 pt-2">
                <button
                  disabled={!isMeetTab}
                  onClick={handleStartConsent}
                  className={`w-full py-2.5 px-4 rounded-lg font-semibold text-xs flex items-center justify-center gap-2 transition-all ${
                    isMeetTab
                      ? "bg-[#5f45db] hover:bg-[#5037cc] text-white cursor-pointer shadow-xs active:scale-[0.99]"
                      : "bg-slate-100 text-slate-400 cursor-not-allowed border border-slate-200"
                  }`}
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                  Start Lecture Capture
                </button>
              </div>
            </div>
          ) : (
            /* ACTIVE CAPTURE HUD: REAL-TIME METRICS & CONTROLS */
            <div className="mt-4 flex-1 flex flex-col justify-between">
              <div className="space-y-3">
                {/* Live Session Status Card */}
                <div className="bg-slate-50 border border-slate-200/80 rounded-lg p-3.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-slate-500">Subject</span>
                    <span className="text-xs font-semibold text-slate-900">{subject}</span>
                  </div>
                  <div className="mt-2 pt-2 border-t border-slate-200/60 flex items-center justify-between">
                    <span className="text-xs font-medium text-slate-500">Status</span>
                    <span className="text-xs font-semibold text-red-600 flex items-center gap-1.5">
                      <span className="w-2 h-2 rounded-full bg-red-500 animate-pulse" />
                      Capturing in background
                    </span>
                  </div>
                </div>

                {/* Real-Time Live Stats Grid */}
                <div className="grid grid-cols-2 gap-2.5">
                  <div className="bg-white border border-slate-200/80 rounded-lg p-3 shadow-2xs">
                    <span className="text-[10px] font-semibold tracking-wider text-slate-400 uppercase block">
                      Slides Captured
                    </span>
                    <p className="text-xl font-bold text-slate-900 mt-0.5">
                      {slideCount}
                    </p>
                  </div>
                  <div className="bg-white border border-slate-200/80 rounded-lg p-3 shadow-2xs">
                    <span className="text-[10px] font-semibold tracking-wider text-slate-400 uppercase block">
                      Words Transcribed
                    </span>
                    <p className="text-xl font-bold text-slate-900 mt-0.5">
                      {wordCount.toLocaleString()}
                    </p>
                  </div>
                </div>

                {/* Hybrid Whisper Audio Verification State or Trigger */}
                {audioFallbackActive ? (
                  <div className="flex items-center justify-between text-xs px-3 py-2 rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-200">
                    <span className="flex items-center gap-1.5 font-medium text-[11px]">
                      <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                      {liveWhisperActive
                        ? `Hybrid Whisper Live (${whisperDevice.toUpperCase()})`
                        : "Audio Saved for Post-Lecture Whisper"}
                    </span>
                    <button
                      type="button"
                      onClick={() => chrome.runtime.sendMessage({ action: "STOP_AUDIO_FALLBACK" })}
                      className="text-[10px] text-emerald-700 hover:text-emerald-900 underline font-semibold cursor-pointer"
                    >
                      Turn Off
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      chrome.tabs.query({ active: true, currentWindow: true }, (tabs: Array<{ id?: number }>) => {
                        const tabId = capturingTabId ?? tabs[0]?.id;
                        if (tabId) {
                          chrome.runtime.sendMessage({
                            action: "START_AUDIO_FALLBACK",
                            tabId,
                            whisperMode: whisperMode === "off" ? "live" : whisperMode,
                          });
                        }
                      });
                    }}
                    className="w-full text-left flex items-center justify-between p-2.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs text-slate-700 transition-colors cursor-pointer"
                  >
                    <span className="text-[11px] font-medium text-slate-600">
                      Gibberish or captions off?
                    </span>
                    <span className="text-[11px] text-indigo-600 font-semibold hover:text-indigo-800">
                      Enable Whisper Assist →
                    </span>
                  </button>
                )}
              </div>

              {/* Stop & Review Button */}
              <div className="mt-4 pt-2">
                <button
                  disabled={isBusy}
                  onClick={handleStopCapture}
                  className="w-full bg-red-600 hover:bg-red-700 text-white py-2.5 px-4 rounded-lg font-semibold text-xs flex items-center justify-center gap-2 cursor-pointer shadow-xs transition-all active:scale-[0.99]"
                >
                  <Square className="w-3.5 h-3.5 fill-current" />
                  Stop & Review Lecture
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* VIEW: PERMISSION CONFIRMATION MODAL */}
      {view === "consent" && (
        <div className="flex-1 flex flex-col justify-between">
          <div>
            <div className="pb-3 border-b border-slate-100">
              <h2 className="text-sm font-bold text-slate-900">
                Ready to capture your lecture?
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                JotDown runs locally to capture your class notes.
              </p>
            </div>

            {/* What will be captured */}
            <div className="mt-3.5 space-y-2">
              <div className="flex items-start gap-2.5 p-2 rounded-lg bg-[#faf9ff] border border-[#ece8ff]">
                <div className="w-6 h-6 rounded-md bg-[#ede9fe] text-[#5f45db] flex items-center justify-center shrink-0 mt-0.5">
                  <MessageSquareText className="w-3.5 h-3.5" />
                </div>
                <div>
                  <strong className="text-xs font-semibold text-slate-800 block">Live captions</strong>
                  <span className="text-[11px] text-slate-500 leading-snug block">Available captions from the meeting</span>
                </div>
              </div>

              <div className="flex items-start gap-2.5 p-2 rounded-lg bg-[#faf9ff] border border-[#ece8ff]">
                <div className="w-6 h-6 rounded-md bg-[#ede9fe] text-[#5f45db] flex items-center justify-center shrink-0 mt-0.5">
                  <MonitorPlay className="w-3.5 h-3.5" />
                </div>
                <div>
                  <strong className="text-xs font-semibold text-slate-800 block">Shared slides</strong>
                  <span className="text-[11px] text-slate-500 leading-snug block">Detected presentation content</span>
                </div>
              </div>

              <div className="flex items-start gap-2.5 p-2 rounded-lg bg-[#f0fdf9] border border-[#ccfbf1]">
                <div className="w-6 h-6 rounded-md bg-[#ccfbf1] text-teal-700 flex items-center justify-center shrink-0 mt-0.5">
                  <ShieldCheck className="w-3.5 h-3.5" />
                </div>
                <div>
                  <strong className="text-xs font-semibold text-slate-800 block">Local storage</strong>
                  <span className="text-[11px] text-slate-500 leading-snug block">Captured data stays on this device</span>
                </div>
              </div>
            </div>

            {/* Clean Checkbox Confirmation */}
            <div className="mt-3 p-2.5 bg-slate-50/90 border border-slate-200/80 rounded-lg">
              <label className="flex items-start gap-2.5 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={consentChecked}
                  onChange={(e) => setConsentChecked(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 text-[#5f45db] focus:ring-[#7054f0] cursor-pointer"
                />
                <span className="text-xs font-medium text-slate-700 leading-snug">
                  The instructor has allowed capture for personal study.
                </span>
              </label>
            </div>

            {/* Inline Error Banner */}
            {errorMessage && (
              <div className="mt-3 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-[11px] text-amber-900">
                <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <span className="leading-snug">{errorMessage}</span>
              </div>
            )}
          </div>

          {/* Action Buttons */}
          <div className="mt-4 pt-3 border-t border-slate-100 flex items-center gap-2">
            <button
              onClick={() => {
                setErrorMessage(null);
                setView("ready");
              }}
              className="flex-1 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 py-2 rounded-lg font-medium text-xs cursor-pointer text-center transition-colors"
            >
              Cancel
            </button>
            <button
              disabled={!consentChecked || isBusy || !isMeetTab}
              onClick={handleConfirmStart}
              className={`flex-1 py-2 rounded-lg font-semibold text-xs text-center transition-all ${
                consentChecked && !isBusy && isMeetTab
                  ? "bg-[#5f45db] hover:bg-[#5037cc] text-white cursor-pointer shadow-xs"
                  : "bg-slate-100 text-slate-400 cursor-not-allowed border border-slate-200"
              }`}
            >
              {isBusy ? "Opening..." : "Start Lecture Capture"}
            </button>
          </div>
        </div>
      )}

      {/* Persistent Footer: Open Lecture Dashboard Link */}
      <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-center">
        <button
          onClick={openDashboard}
          className="text-xs text-slate-500 hover:text-slate-900 font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors"
        >
          <span>Open Lecture Dashboard</span>
          <ExternalLink className="w-3 h-3 text-slate-400" />
        </button>
      </div>
    </div>
  );
}
