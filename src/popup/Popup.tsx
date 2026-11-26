import { useEffect, useRef, useState } from "react";
import { Check, ChevronRight, Copy, Database, ExternalLink, MessageSquareText, Monitor, Pencil, Play, VideoOff, X } from "lucide-react";
import JotMascot, { type JotMood } from "../components/JotMascot";
import meetIcon from "./google-meet.png";

const DEFAULT_SUBJECT = "Computer science";
const MEET_REQUIRED = "Open an active Google Meet tab to start capture.";
const CAPTURE_START_ERROR = "Could not start capture. Refresh the Meet tab and try again.";
const NOTICE = "I’m capturing captions and shared slides with JotDown for personal study.";
const PREVIEW_STORAGE = "jotdown-extension-state";

type CaptureState = {
  isCapturing?: boolean;
  capturingTabId?: number | null;
  subject?: string;
  lastCompletedLectureId?: string | null;
  hasSeenOnboarding?: boolean;
};

const STATE_KEYS: (keyof CaptureState)[] = [
  "isCapturing", "capturingTabId", "subject", "lastCompletedLectureId", "hasSeenOnboarding",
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
  const [state, setState] = useState<CaptureState | null>(null);
  const [tab, setTab] = useState<ActiveTab | null>(null);
  const [manualOnboarding, setManualOnboarding] = useState(false);
  const [permissionOpen, setPermissionOpen] = useState(false);
  const [consentChecked, setConsentChecked] = useState(false);
  const [subjectDraft, setSubjectDraft] = useState<string | null>(null);
  const editSubjectButton = useRef<HTMLButtonElement>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const feedbackTimer = useRef<number | undefined>(undefined);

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
    const onStorageChange = (changes: Record<string, { newValue?: unknown }>, area: string) => {
      if (area !== "local") return;
      const updated = Object.fromEntries(STATE_KEYS.filter((key) => key in changes).map((key) => [key, changes[key].newValue]));
      setState((previous) => ({ ...previous, ...updated }));
      if (changes.isCapturing) {
        setSubjectDraft(null);
        if (!changes.isCapturing.newValue) {
          setPermissionOpen(false);
          setConsentChecked(false);
          setCopied(false);
        }
      }
    };
    chrome.storage.onChanged.addListener(onStorageChange);
    chrome.storage.local.get(STATE_KEYS).then((saved: CaptureState) => {
      if (!disposed) setState((updated) => ({ ...saved, ...updated }));
    }).catch(() => {
      if (!disposed) {
        setState((updated) => updated ?? {});
        setError("Could not load JotDown settings. Reopen the popup to try again.");
      }
    });
    chrome.tabs.query({ active: true, currentWindow: true }).then(async ([activeTab]: ActiveTab[]) => {
      if (disposed) return;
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
    };
  }, [extension]);

  useEffect(() => () => window.clearTimeout(feedbackTimer.current), []);

  const hostname = getHostname(tab?.url);
  const isMeet = hostname === "meet.google.com";
  const isActive = Boolean(state?.isCapturing);
  const subject = state?.subject || DEFAULT_SUBJECT;
  const showingOnboarding = !isActive && (manualOnboarding || (state !== null && !state.hasSeenOnboarding));
  const showingPermission = permissionOpen && !isActive;
  const savedLecture = Boolean(tab && !isMeet && !isActive && state?.lastCompletedLectureId);

  async function saveSubject(subject: string) {
    setError("");
    try {
      if (extension) {
        await chrome.storage.local.set({ subject });
      } else {
        localStorage.setItem(PREVIEW_STORAGE, JSON.stringify({ ...state, subject }));
      }
    } catch {
      setError("Could not save your changes. Try again.");
    }
  }

  function commitSubject() {
    if (subjectDraft === null) return;
    const cleaned = subjectDraft.trim() || DEFAULT_SUBJECT;
    setSubjectDraft(null);
    if (cleaned !== subject) {
      setState((previous) => ({ ...previous, subject: cleaned }));
      void saveSubject(cleaned);
    }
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
    setManualOnboarding(true);
  }

  function dismissOnboarding() {
    setManualOnboarding(false);
    setState((previous) => ({ ...previous, hasSeenOnboarding: true }));
    if (extension) {
      void chrome.storage.local.set({ hasSeenOnboarding: true }).catch(() => {});
    }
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
    try {
      const response = await chrome.runtime.sendMessage({
        action: "START_CAPTURE_FROM_POPUP",
        tabId: tab.id,
        subject: subject.trim() || DEFAULT_SUBJECT,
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

  async function returnToMeeting() {
    setError("");
    setBusy(true);
    try {
      if (typeof state?.capturingTabId !== "number") {
        setError("Switch to Google Meet to use the capture controls.");
        return;
      }
      const meetingTab = await chrome.tabs.update(state.capturingTabId, { active: true });
      if (typeof meetingTab?.windowId === "number") {
        await chrome.windows.update(meetingTab.windowId, { focused: true });
      }
      window.close();
    } catch {
      setError("Could not open the capture tab. Switch to Google Meet to use the capture controls.");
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

  let mood: JotMood = isMeet ? "ready" : "idle";
  if (showingOnboarding) mood = "idle";
  else if (isActive) mood = "listening";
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

  return (
    <main className="popup" data-view={showingOnboarding ? "onboarding" : showingPermission ? "permission" : "capture"}>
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

      {showingOnboarding ? (
        <section className="popup-onboarding" aria-labelledby="onboarding-title">
          <div className="popup-intro">
            <h2 id="onboarding-title">Your lecture, on your device.</h2>
            <p>Automatic captions and smarter lecture notes.</p>
          </div>
          <div className="privacy-cards">
            <section>
              <span className="privacy-icon"><MessageSquareText size={24} aria-hidden="true" /></span>
              <div>
                <h3>Captured</h3>
                <p>Live captions and shared slides from the meeting.</p>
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
                <h3>Stored locally</h3>
                <p>Captures and notes are processed on this device.</p>
              </div>
            </section>
          </div>
          <p className="onboarding-note">Confirm the instructor has allowed capture for personal study.</p>
          {error && <p className="popup-error" role="alert">{error}</p>}
          <button type="button" className="popup-primary" disabled={!state || busy} onClick={isActive ? returnToMeeting : dismissOnboarding}>
            Continue <ChevronRight size={20} aria-hidden="true" />
          </button>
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
          <div className="capture-banner" data-state={!isMeet && !isActive && !savedLecture ? "waiting" : "ready"} role="status">
            {!isActive && (isMeet || savedLecture) && (
              <span className="capture-ready-icon"><Check size={15} aria-hidden="true" /></span>
            )}
            <div>
              <h2>{isActive ? "Capture in progress" : savedLecture ? "Lecture saved" : isMeet ? "Ready to capture" : tab ? "Waiting for Google Meet" : "Checking active tab"}</h2>
              <p>{isActive
                ? "Use the capture controls in Google Meet."
                : savedLecture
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
                {hostname && <p>{hostname}</p>}
              </div>
            </div>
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
              {!isActive && (
                <button type="button" ref={editSubjectButton} className="popup-text-button edit-subject" onClick={() => subjectDraft === null ? setSubjectDraft(subject) : commitSubject()} aria-label="Edit subject" aria-pressed={subjectDraft !== null}>
                  <Pencil size={15} aria-hidden="true" /> Edit
                </button>
              )}
            </div>
          </div>

          {error && <p className="popup-error" role="alert">{error}</p>}

          <div className="setup-actions">
            <button type="button" className="popup-secondary" disabled={busy} onClick={backToOnboarding}>Back</button>
            <button type="button" className="popup-primary" disabled={busy || (!isMeet && !isActive)} onClick={isActive ? returnToMeeting : () => resetPermission(true)}>
              Continue <ChevronRight size={20} aria-hidden="true" />
            </button>
          </div>
          {dashboardLink}
        </section>
      )}
    </main>
  );
}
