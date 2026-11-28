import { useEffect, useRef, useState } from "react";
import { Check, ChevronRight, Copy, Database, ExternalLink, FileText, MessageSquareText, Monitor, Pencil, Play, Square, VideoOff, X } from "lucide-react";
import JotMascot, { type JotMood } from "../components/JotMascot";
import meetIcon from "./google-meet.png";

const DEFAULT_SUBJECT = "Computer science";
const MEET_REQUIRED = "Open an active Google Meet tab to start capture.";
const CAPTURE_START_ERROR = "Could not start capture. Refresh the Meet tab and try again.";
const NOTICE = "I’m capturing captions, shared slides, and tab audio with JotDown for personal study. Audio is transcribed on this device.";
const PREVIEW_STORAGE = "jotdown-extension-state";

type CaptureState = {
  isCapturing?: boolean;
  isPaused?: boolean;
  capturingTabId?: number | null;
  capturedMeetRoomCode?: string;
  activeLectureId?: string | null;
  slideCount?: number;
  wordCount?: number;
  subject?: string;
  audioFallbackActive?: boolean;
  whisperMode?: string;
  lastCompletedLectureId?: string | null;
};

const STATE_KEYS: (keyof CaptureState)[] = [
  "isCapturing", "isPaused", "capturingTabId", "capturedMeetRoomCode", "activeLectureId",
  "slideCount", "wordCount", "subject", "audioFallbackActive", "whisperMode", "lastCompletedLectureId",
];

type ActiveTab = { id?: number; title?: string; url?: string };

function getHostname(url?: string) {
  try {
    return url ? new URL(url).hostname : "";
  } catch {
    return "";
  }
}

export default function Popup() {
  const extension = typeof chrome !== "undefined" && Boolean(chrome.storage?.local && chrome.tabs);
  const [interfaceReady, setInterfaceReady] = useState(!extension);
  const [state, setState] = useState<CaptureState | null>(null);
  const [tab, setTab] = useState<ActiveTab | null>(null);
  const [recordingTab, setRecordingTab] = useState<ActiveTab | null>(null);
  const [onboardingComplete, setOnboardingComplete] = useState(false);
  const [permissionOpen, setPermissionOpen] = useState(false);
  const [consentChecked, setConsentChecked] = useState(false);
  const [subjectDraft, setSubjectDraft] = useState<string | null>(null);
  const editSubjectButton = useRef<HTMLButtonElement>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const feedbackTimer = useRef<number | undefined>(undefined);
  const audioAutoRequestedRef = useRef<string | null>(null);

  useEffect(() => {
    if (!extension) {
      try {
        const preview = JSON.parse(localStorage.getItem(PREVIEW_STORAGE) ?? "{}");
        setState({ subject: preview?.subject });
      } catch {
        setState({});
      }
      setTab({ url: "https://meet.google.com" });
      return;
    }

    let disposed = false;
    let activeTabId: number | undefined;
    const onTabUpdated = (tabId: number, changes: Pick<ActiveTab, "url" | "title">, updatedTab: ActiveTab) => {
      if (tabId !== activeTabId || (changes.url === undefined && changes.title === undefined)) return;
      setTab(updatedTab);
      if (changes.url !== undefined) setConsentChecked(false);
    };
    const onStorageChange = (changes: Record<string, { newValue?: unknown }>, area: string) => {
      if (area !== "local") return;
      const updated = Object.fromEntries(STATE_KEYS.filter((key) => key in changes).map((key) => [key, changes[key].newValue]));
      setState((previous) => ({ ...previous, ...updated }));
      if (changes.isCapturing || changes.activeLectureId) setSubjectDraft(null);
      if (changes.isCapturing && !changes.isCapturing.newValue) {
        setPermissionOpen(false);
        setConsentChecked(false);
        setCopied(false);
      }
    };
    chrome.storage.onChanged.addListener(onStorageChange);
    chrome.tabs.onUpdated.addListener(onTabUpdated);
    chrome.storage.local.get(STATE_KEYS).then(async (saved: CaptureState) => {
      if (disposed) return;
      if (saved.isCapturing && typeof saved.capturingTabId === "number") {
        await chrome.tabs.sendMessage(saved.capturingTabId, { action: "CLOSE_LIVE_PREVIEW" }).catch(() => {});
      }
      if (!disposed) setState((updated) => ({ ...saved, ...updated }));
    }).catch(() => {
      if (!disposed) {
        setState((updated) => updated ?? {});
        setError("Could not load JotDown settings. Reopen the popup to try again.");
      }
    }).finally(() => {
      if (!disposed) setInterfaceReady(true);
    });
    chrome.tabs.query({ active: true, currentWindow: true }).then(async ([activeTab]: ActiveTab[]) => {
      if (disposed) return;
      activeTabId = activeTab?.id;
      setTab(activeTab ?? {});
      if (typeof activeTab?.id === "number") {
        // Prevent double-popup: if the centered Meet modal was open, hide it cleanly when user opens toolbar Popup
        if (getHostname(activeTab.url) === "meet.google.com") {
          chrome.tabs.sendMessage(activeTab.id, { action: "DISMISS_MEET_PROMPT" }).catch(() => {});
        }
        const { failedCaptureTabId } = await chrome.storage.session.get("failedCaptureTabId").catch(() => ({}));
        if (!disposed && failedCaptureTabId === activeTab.id) setError(CAPTURE_START_ERROR);
      }
    }).catch(() => {
      if (!disposed) setTab({});
    });

    return () => {
      disposed = true;
      chrome.storage.onChanged.removeListener(onStorageChange);
      chrome.tabs.onUpdated.removeListener(onTabUpdated);
    };
  }, [extension]);

  useEffect(() => () => window.clearTimeout(feedbackTimer.current), []);

  const hostname = getHostname(tab?.url);
  const isMeet = hostname === "meet.google.com";
  const tabAddress = isMeet ? tab?.url : hostname;
  const isActive = Boolean(state?.isCapturing);
  const recordingTabId = isActive ? state?.capturingTabId : null;
  const recordingUrl = recordingTab?.id === recordingTabId ? recordingTab?.url : undefined;
  const roomCode = state?.capturedMeetRoomCode;
  const recordingAddress = recordingUrl && getHostname(recordingUrl) === "meet.google.com"
    && (!roomCode || new URL(recordingUrl).pathname.split("/")[1]?.toLowerCase() === roomCode)
    ? recordingUrl
    : roomCode ? `https://meet.google.com/${roomCode}` : "meet.google.com";
  const subject = state?.subject || DEFAULT_SUBJECT;
  const showingOnboarding = !isActive && !onboardingComplete;
  const showingPermission = permissionOpen && !isActive;
  const savedLecture = Boolean(tab && !isMeet && !isActive && state?.lastCompletedLectureId);

  useEffect(() => {
    if (!extension || typeof recordingTabId !== "number") return;

    let disposed = false;
    let urlChanged = false;
    const onUpdated = (tabId: number, changes: Pick<ActiveTab, "url">, updatedTab: ActiveTab) => {
      if (tabId !== recordingTabId || changes.url === undefined) return;
      urlChanged = true;
      setRecordingTab(updatedTab);
    };
    chrome.tabs.onUpdated.addListener(onUpdated);
    chrome.tabs.get(recordingTabId).then((capturedTab: ActiveTab) => {
      if (!disposed && !urlChanged) setRecordingTab(capturedTab);
    }).catch(() => {});

    return () => {
      disposed = true;
      chrome.tabs.onUpdated.removeListener(onUpdated);
    };
  }, [extension, recordingTabId]);

  // Opening the toolbar Popup grants Chrome activeTab permission automatically:
  // if capture started from the centered Meet modal without tabCapture audio, attach Whisper audio now.
  useEffect(() => {
    const lectureId = state?.activeLectureId;
    if (
      !extension ||
      !isActive ||
      !lectureId ||
      typeof recordingTabId !== "number" ||
      Boolean(state?.audioFallbackActive) ||
      state?.whisperMode === "off" ||
      audioAutoRequestedRef.current === lectureId
    ) {
      return;
    }
    audioAutoRequestedRef.current = lectureId;
    chrome.runtime
      .sendMessage({ action: "START_AUDIO_FALLBACK", tabId: recordingTabId })
      .then((result: { status?: string } | undefined) => {
        if (result?.status !== "active") setError("Tab audio is unavailable. Open JotDown from the Meet tab to reconnect.");
      })
      .catch(() => setError("Tab audio is unavailable. Open JotDown from the Meet tab to reconnect."));
  }, [extension, isActive, recordingTabId, state?.activeLectureId, state?.audioFallbackActive, state?.whisperMode]);

  async function saveSubject(subject: string) {
    setError("");
    try {
      if (isActive) {
        const result = await chrome.runtime.sendMessage({
          action: "UPDATE_ACTIVE_CAPTURE_SUBJECT",
          lectureId: state?.activeLectureId,
          subject,
        });
        if (result?.status !== "saved") throw new Error("Subject update failed");
      } else if (extension) {
        await chrome.storage.local.set({ subject });
      } else {
        localStorage.setItem(PREVIEW_STORAGE, JSON.stringify({ ...state, subject }));
      }
    } catch {
      setError("Could not save your changes. Try again.");
    }
  }

  function commitSubject(): string {
    if (subjectDraft === null) return subject;
    const cleaned = subjectDraft.trim() || DEFAULT_SUBJECT;
    setSubjectDraft(null);
    if (cleaned !== subject) {
      if (!isActive) setState((previous) => ({ ...previous, subject: cleaned }));
      void saveSubject(cleaned);
    }
    return cleaned;
  }

  function resetPermission(open: boolean) {
    window.clearTimeout(feedbackTimer.current);
    setCopied(false);
    setError("");
    setConsentChecked(false);
    setPermissionOpen(open);
  }

  function backToOnboarding() {
    resetPermission(false);
    setOnboardingComplete(false);
  }

  async function copyNotice() {
    setError("");
    try {
      await navigator.clipboard.writeText(NOTICE);
      window.clearTimeout(feedbackTimer.current);
      setCopied(true);
      feedbackTimer.current = window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setError("Could not copy the notice. You can select and copy the text.");
    }
  }

  async function startCapture() {
    if (!consentChecked || busy || !isMeet || isActive) return;
    if (!extension) {
      resetPermission(false);
      return;
    }
    if (typeof tab?.id !== "number") {
      setError(MEET_REQUIRED);
      return;
    }
    setError("");
    setBusy(true);
    const activeSubject = commitSubject().trim() || DEFAULT_SUBJECT;
    try {
      const response = await chrome.runtime.sendMessage({
        action: "START_CAPTURE_FROM_POPUP",
        tabId: tab.id,
        subject: activeSubject,
        permissionConfirmed: true,
      });
      if (response?.status === "started" || response?.status === "busy") {
        window.close();
        return;
      }
      setError(response?.error || CAPTURE_START_ERROR);
    } catch {
      setError(CAPTURE_START_ERROR);
    } finally {
      setBusy(false);
    }
  }

  async function requestStopCapture() {
    setError("");
    setBusy(true);
    try {
      const result = await chrome.runtime.sendMessage({
        action: "REQUEST_STOP_CAPTURE",
        lectureId: state?.activeLectureId,
      });
      if (result?.status !== "shown") throw new Error("Stop confirmation unavailable");
      window.close();
    } catch {
      setError("Could not open the stop confirmation. Use Stop & Review in Google Meet.");
    } finally {
      setBusy(false);
    }
  }

  async function openDashboard() {
    if (!extension) {
      window.open("/index.html", "_blank");
      return;
    }
    try {
      await chrome.runtime.sendMessage({ action: "OPEN_DASHBOARD" });
    } catch {
      await chrome.tabs.create({ url: chrome.runtime.getURL("index.html") });
    }
    window.close();
  }

  if (!interfaceReady) return null;

  let mood: JotMood = isMeet ? "ready" : "idle";
  if (showingOnboarding) mood = "idle";
  else if (isActive) mood = state?.isPaused ? "paused" : "listening";
  else if (!tab) mood = "thinking";
  else if (showingPermission) mood = "ready";
  else if (savedLecture) mood = "done";
  if (copied) mood = "success";
  if (busy) mood = "processing";
  if (error) mood = "error";

  const dashboardLink = (
    <button type="button" className="dashboard-link" onClick={openDashboard}>
      Open Lecture Dashboard <ExternalLink size={17} aria-hidden="true" />
    </button>
  );

  const subjectField = (
    <div className="capture-subject" onBlur={(event) => {
      if (!event.currentTarget.contains(event.relatedTarget)) commitSubject();
    }}>
      <div>
        <label htmlFor={subjectDraft !== null ? "popup-subject" : undefined}>Subject</label>
        {subjectDraft === null ? <strong className="capture-subject-name" title={subject}>{subject}</strong> : (
          <input
            id="popup-subject"
            className="capture-subject-name"
            autoFocus
            value={subjectDraft}
            onChange={(event) => setSubjectDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing || (event.key !== "Enter" && event.key !== "Escape")) return;
              event.preventDefault();
              if (event.key === "Enter") commitSubject();
              else setSubjectDraft(null);
              editSubjectButton.current?.focus();
            }}
          />
        )}
      </div>
      <button type="button" ref={editSubjectButton} className="popup-text-button edit-subject" onClick={() => subjectDraft === null ? setSubjectDraft(subject) : commitSubject()} aria-label="Edit subject" aria-pressed={subjectDraft !== null}>
        <Pencil size={15} aria-hidden="true" /> Edit
      </button>
    </div>
  );

  return (
    <main className="popup" data-view={isActive ? "recording" : showingOnboarding ? "onboarding" : showingPermission ? "permission" : "capture"}>
      <header className="popup-header">
        <img src="/logo.png" className="popup-logo" alt="" width="38" height="38" />
        <h1>JotDown</h1>
        <button type="button" className="popup-close" onClick={() => window.close()} aria-label="Close popup">
          <X size={19} aria-hidden="true" />
        </button>
      </header>

      <div className="popup-mascot">
        <JotMascot mood={mood} />
      </div>

      {isActive ? (
        <section className="popup-recording" aria-labelledby="recording-title">
          <div className="popup-intro" role="status">
            <h2 id="recording-title">{state?.isPaused ? "Lecture capture paused" : "Capturing your lecture…"}</h2>
            <p>{state?.isPaused ? "Resume capture in Google Meet when you’re ready." : "JotDown is capturing captions and shared slides."}</p>
          </div>

          <div className="capture-card recording-status">
            <div className="tab-details">
              <img src={meetIcon} alt="" width="27" height="22" />
              <div><strong>Google Meet</strong><p title={recordingAddress}>{recordingAddress}</p></div>
            </div>
            {subjectField}
          </div>

          <dl className="recording-metrics">
            <div>
              <span className="privacy-icon"><Monitor aria-hidden="true" /></span>
              <dt>Slides Captured</dt>
              <dd>{(state?.slideCount ?? 0).toLocaleString()}</dd>
            </div>
            <div>
              <span className="privacy-icon"><FileText aria-hidden="true" /></span>
              <dt>Words Transcribed</dt>
              <dd>{(state?.wordCount ?? 0).toLocaleString()}</dd>
            </div>
          </dl>

          {error && <p className="popup-error" role="alert">{error}</p>}
          <div className="recording-actions">
            <button type="button" className="dashboard-link" onClick={openDashboard} disabled={busy}>
              <ExternalLink size={17} aria-hidden="true" /> Dashboard
            </button>
            <button type="button" className="popup-primary" onClick={requestStopCapture} disabled={busy}>
              <Square size={15} fill="currentColor" aria-hidden="true" /> Stop &amp; Review Lecture
            </button>
          </div>
        </section>
      ) : showingOnboarding ? (
        <section className="popup-onboarding" aria-labelledby="onboarding-title">
          <div className="popup-intro">
            <h2 id="onboarding-title">Your lecture, on your device.</h2>
          </div>
          <div className="privacy-cards">
            <section>
              <span className="privacy-icon"><MessageSquareText size={24} aria-hidden="true" /></span>
              <div>
                <h3>Captured</h3>
                <p>JotDown enables Meet captions, hides them during capture, and saves their text and shared slides. Captions become visible again when you stop.</p>
              </div>
            </section>
            <section>
              <span className="privacy-icon"><VideoOff size={24} aria-hidden="true" /></span>
              <div>
                <h3>Not captured</h3>
                <p>No microphone or camera recordings.</p>
              </div>
            </section>
            <section>
              <span className="privacy-icon"><Database size={24} aria-hidden="true" /></span>
              <div>
                <h3>Processed locally</h3>
                <p>Allow Chrome to share the Meet tab audio. On-device Whisper compares the speech with Meet captions and preserves the original text.</p>
              </div>
            </section>
          </div>
          {error && <p className="popup-error" role="alert">{error}</p>}
          <button type="button" className="popup-primary" disabled={!state || busy} onClick={() => setOnboardingComplete(true)}>
            Start Recording <ChevronRight size={20} aria-hidden="true" />
          </button>
          {dashboardLink}
        </section>
      ) : showingPermission ? (
        <section className="popup-permission" aria-labelledby="permission-title">
          <div className="popup-intro">
            <h2 id="permission-title">Confirm capture permission</h2>
            <p>Review this one-session permission for</p>
            <strong className="subject-pill" title={subject}>{subject}</strong>
          </div>
          <label className="permission-confirmation">
            <input type="checkbox" checked={consentChecked} disabled={busy} onChange={(event) => setConsentChecked(event.target.checked)} />
            <span>The instructor has allowed capture for personal study.</span>
          </label>
          <div className="permission-notice">
            <strong>Notice to share when required</strong>
            <p>“{NOTICE}”</p>
            <button type="button" className="popup-text-button" onClick={copyNotice}>
              {copied ? <Check size={17} aria-hidden="true" /> : <Copy size={17} aria-hidden="true" />}
              Copy notice
            </button>
          </div>
          {error && <p className="popup-error" role="alert">{error}</p>}
          <div className="setup-actions permission-actions">
            <button type="button" className="popup-secondary" disabled={busy} onClick={() => resetPermission(false)}>Back</button>
            <button type="button" className="popup-primary" disabled={!consentChecked || busy || !isMeet || isActive} onClick={startCapture}>
              <Play size={16} fill="currentColor" aria-hidden="true" /> Start Capture
            </button>
          </div>
        </section>
      ) : (
        <section className="popup-capture" aria-label="Lecture capture">
          <div className="capture-banner" data-state={!isMeet && !savedLecture ? "waiting" : "ready"} role="status">
            {(isMeet || savedLecture) && (
              <span className="capture-ready-icon"><Check size={15} aria-hidden="true" /></span>
            )}
            <div>
              <h2>{savedLecture ? "Lecture saved" : isMeet ? "Ready to capture" : tab ? "Waiting for Google Meet" : "Checking active tab"}</h2>
              <p>{savedLecture
                  ? "Your last capture is ready in the dashboard."
                  : isMeet
                    ? "Auto-enabled captions with smart transcription."
                    : tab ? MEET_REQUIRED : "Looking for an open Google Meet tab."}</p>
            </div>
          </div>

          <div className="capture-card">
            <div className="tab-heading">
              <span>ACTIVE TAB</span>
              {isMeet && <span className="meet-badge">MEET DETECTED</span>}
            </div>
            <div className="tab-details">
              {isMeet ? <img src={meetIcon} alt="" width="32" height="26" /> : <Monitor size={23} aria-hidden="true" />}
              <div>
                <strong>{isMeet ? "Google Meet" : tab?.title || (tab ? "Active tab" : "Checking tab…")}</strong>
                {tabAddress && <p title={tabAddress}>{tabAddress}</p>}
              </div>
            </div>
            {subjectField}
          </div>

          {error && <p className="popup-error" role="alert">{error}</p>}

          <div className="setup-actions">
            <button type="button" className="popup-secondary" disabled={busy} onClick={backToOnboarding}>Back</button>
            <button type="button" className="popup-primary" disabled={busy || !isMeet} onClick={() => { commitSubject(); resetPermission(true); }}>
              Continue <ChevronRight size={20} aria-hidden="true" />
            </button>
          </div>
        </section>
      )}
    </main>
  );
}
