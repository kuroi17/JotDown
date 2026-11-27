import { useEffect, useMemo, useRef, useState } from "react";
import {
  appearanceStyle,
  Badge,
  Button,
  ControlGroup,
  CustomSelect,
  cx,
  formatDate,
  Logo,
  presets,
   stripHtml,
  SunContrast,
  Swatches,
  type StoredState,
  type Toast,
} from "../components/DashboardPrimitives";
import {
  Archive,
  Check,
  ChevronDown,
  Download,
  ExternalLink,
  Eye,
  FileDown,
  FileJson,
  FileText,
  HardDrive,
  Highlighter,
  Info,
  Laptop,
  LockKeyhole,
  MessageSquareText,
  MonitorPlay,
  MoveRight,
  Play,
  Printer,
  RotateCcw,
  Settings2,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  Upload,
} from "../components/Icons";
import {
  defaultAppearance,
  seedLectures,
  subjects,
  type Appearance,
  type Bookmark as BookmarkType,
  type Lecture,
  type LibraryFolder,
} from "../data";
import { exportBackupJson, type LocalAiModelId, type WhisperMode } from "../db/jotdownDb";

export function SettingsPage({
  lectures,
  bookmarks,
  folders,
  appearance,
  aiModel,
  whisperMode,
  onAiModelChange,
  onWhisperModeChange,
  onRestore,
  onChange,
  toast,
}: {
  lectures: Lecture[];
  bookmarks: BookmarkType[];
  folders: LibraryFolder[];
  appearance: Appearance;
  aiModel: LocalAiModelId;
  whisperMode: WhisperMode;
  onAiModelChange: (model: LocalAiModelId) => void;
  onWhisperModeChange: (mode: WhisperMode) => void;
  onRestore: (data: StoredState) => void;
  onChange: (lectures: Lecture[]) => void;
  toast: (toast: Toast) => void;
}) {
  const [tab, setTab] = useState<"privacy" | "capture">("privacy");
  return (
    <div className="settings-page">
      <section className="page-heading">
        <h1>Settings</h1>
        <p>Manage local data and understand capture preferences.</p>
      </section>
      <div className="settings-tabs" role="tablist">
        <button className={tab === "privacy" ? "active" : ""} onClick={() => setTab("privacy")}>
          <ShieldCheck size={15} /> Privacy & Storage
        </button>
        <button className={tab === "capture" ? "active" : ""} onClick={() => setTab("capture")}>
          <MonitorPlay size={15} /> Capture Preferences
        </button>
      </div>
      {tab === "privacy" ? (
        <PrivacyPage
          lectures={lectures}
          bookmarks={bookmarks}
          folders={folders}
          appearance={appearance}
          onRestore={onRestore}
          onChange={onChange}
          toast={toast}
          embedded
        />
      ) : (
        <div className="capture-preferences card">
          <div className="settings-row">
            <div>
              <strong>Consent reminders</strong>
              <p>Required before every capture session.</p>
            </div>
            <span className="required-toggle">
              <Check size={13} /> Always on
            </span>
          </div>
          <div className="settings-row">
            <div>
              <strong>Local AI polishing model</strong>
              <p>Runs fully on-device via WebGPU (with automatic WASM CPU fallback).</p>
            </div>
            <CustomSelect
              value={aiModel}
              onChange={(val) => onAiModelChange(val as LocalAiModelId)}
              options={[
                { value: "Qwen2.5-0.5B-Instruct", label: "Qwen2.5-0.5B-Instruct (Default · ~350MB, Taglish)" },
                { value: "SmolLM2-360M-Instruct", label: "SmolLM2-360M-Instruct (Lightweight · ~220MB)" },
              ]}
            />
          </div>
          <div className="settings-row">
            <div>
              <strong>Automatic Taglish Whisper + Local AI</strong>
              <p>
                Automatically transcribes completed slides with on-device Whisper Base (preserves
                Taglish + Meet speaker photos) and polishes notes locally in the background.
              </p>
            </div>
            <CustomSelect
              value={whisperMode}
              onChange={(val) => onWhisperModeChange(val as WhisperMode)}
              options={[
                { value: "auto", label: "Automatic (WebGPU Live / CPU Post-Lecture)" },
                { value: "live", label: "Always Live per Slide" },
                { value: "post", label: "Post-Lecture Auto-Finish Only" },
                { value: "off", label: "Off (Google Meet captions only)" },
              ]}
            />
          </div>
        </div>
      )}
    </div>
  );
}

export function GettingStarted({ onStart, onComplete }: { onStart: () => void; onComplete: () => void }) {
  const [openFaq, setOpenFaq] = useState(0);
  const steps = [
    [
      "Enable Google Meet captions",
      "Turn on captions so JotDown can use the visible lecture text as its primary source.",
      MessageSquareText,
    ],
    [
      "Open the JotDown extension",
      "Choose the suggested subject and check the simulated connection status.",
      MonitorPlay,
    ],
    [
      "Confirm capture permission",
      "JotDown reminds you, but it cannot independently verify consent.",
      ShieldCheck,
    ],
    [
      "Start lecture capture",
      "A visible status indicator lets you pause, bookmark, or stop at any time.",
      Play,
    ],
  ] as const;
  const faqs = [
    [
      "What does JotDown capture?",
      "Shared lecture slides, Meet caption text, timestamps, and the bookmarks you add during a session.",
    ],
    [
      "What is not captured?",
      "The prototype does not capture real audio, video, microphones, private chat, or participant cameras.",
    ],
    [
      "Where is my data stored?",
      "In this browser on the current device. Lectures do not automatically synchronize across devices.",
    ],
    [
      "What happens when captions are unavailable?",
      "Transcript capture may be unavailable. A local Whisper-Tiny WebGPU/WASM fallback is proposed, but is simulated here.",
    ],
    [
      "Does JotDown use cloud AI?",
      "No required cloud AI. Proposed polishing runs on-device; this prototype transparently simulates that work.",
    ],
    [
      "Can I edit generated notes?",
      "Yes. Polished and personal notes are editable while the original raw transcript stays read-only.",
    ],
  ];
  return (
    <div className="onboarding">
      <section className="onboarding-hero">
        <div>
          <Badge tone="teal">
            <ShieldCheck size={13} /> Local-first lecture companion
          </Badge>
          <h1>
            Listen now.
            <br />
            <span>Understand later.</span>
          </h1>
          <p>
            JotDown connects every captured slide to the professor’s explanation, so you can stay
            present during Google Meet lectures.
          </p>
          <div className="hero-actions">
            <Button
              icon={Play}
              onClick={() => {
                onComplete();
                onStart();
              }}
            >
              Start Demo Flow
            </Button>
            <Button variant="secondary" icon={ExternalLink} onClick={onStart}>
              View Extension Popup
            </Button>
          </div>
          <div className="hero-benefits">
            <span>
              <MonitorPlay size={18} />
              <b>Automatic slides</b>
              <small>Simulated capture</small>
            </span>
            <span>
              <MessageSquareText size={18} />
              <b>Linked explanations</b>
              <small>Source-preserving notes</small>
            </span>
            <span>
              <Laptop size={18} />
              <b>On-device privacy</b>
              <small>No account required</small>
            </span>
          </div>
        </div>
        <div
          className="hero-visual"
          aria-label="Illustration of Google Meet connected to the JotDown extension"
        >
          <div className="meet-window">
            <div className="window-bar">
              <i />
              <i />
              <i />
              <span>meet.google.com</span>
            </div>
            <div className="presenter">
              <span className="presenter-slide">
                <b>CLIENT</b>
                <MoveRight />
                <b>SERVER</b>
              </span>
              <small>Professor is presenting</small>
            </div>
            <div className="caption">“The client sends a request to the server…”</div>
          </div>
          <div className="extension-mini">
            <Logo />
            <Badge tone="teal">
              <i className="status-dot" /> Ready
            </Badge>
            <strong>IT 314 — Web Systems</strong>
            <small>Captions detected · Local processing</small>
            <span>
              <Play size={14} /> Start capture
            </span>
          </div>
        </div>
      </section>
      <section className="setup-section">
        <div className="section-title">
          <div>
            <h2>Ready before the lecture begins</h2>
            <p>The demo takes less than a minute and never connects to a real meeting.</p>
          </div>
        </div>
        <div className="steps-grid">
          {steps.map(([title, text, Icon], index) => (
            <article className="step-card" key={title}>
              <span className="step-number">{index + 1}</span>
              <div className="step-icon">
                <Icon size={22} />
              </div>
              <h3>{title}</h3>
              <p>{text}</p>
              {index === 0 && (
                <Badge tone="teal">
                  <Check size={12} /> Required
                </Badge>
              )}
            </article>
          ))}
        </div>
      </section>
      <section className="onboarding-bottom">
        <div className="faq-section">
          <h2>Questions students ask</h2>
          {faqs.map(([question, answer], index) => (
            <div className="faq" key={question}>
              <button
                aria-expanded={openFaq === index}
                onClick={() => setOpenFaq(openFaq === index ? -1 : index)}
              >
                <span>{question}</span>
                <ChevronDown size={18} />
              </button>
              {openFaq === index && <p>{answer}</p>}
            </div>
          ))}
        </div>
        <aside className="backup-callout">
          <Archive size={28} />
          <h3>Your browser is the home for your notes</h3>
          <p>
            Clearing browser storage can remove lecture data. Create a JSON backup regularly from
            Privacy & Storage.
          </p>
          <Button variant="navy" icon={ShieldCheck} onClick={onComplete}>
            I understand
          </Button>
        </aside>
      </section>
    </div>
  );
}

export function PrivacyPage({
  lectures,
  bookmarks,
  folders,
  appearance,
  onRestore,
  onChange,
  toast,
  embedded = false,
}: {
  lectures: Lecture[];
  bookmarks: BookmarkType[];
  folders: LibraryFolder[];
  appearance: Appearance;
  onRestore: (data: StoredState) => void;
  onChange: (lectures: Lecture[]) => void;
  toast: (toast: Toast) => void;
  embedded?: boolean;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const active = lectures.filter((item) => !item.deleted);
  const slideTotal = active.reduce((sum, lecture) => sum + lecture.slideCount, 0);
  const [selected, setSelected] = useState<string[]>([]);
  const storageStats = useMemo(() => {
    const bytes = new Blob([
      JSON.stringify({ lectures, bookmarks, folders, appearance }),
    ]).size;
    if (bytes >= 1024 * 1024) {
      const mb = bytes / (1024 * 1024);
      return {
        value: mb.toFixed(2),
        unit: "MB in IndexedDB",
        percent: Math.min(100, Math.max(4, Math.round((mb / 500) * 100))),
      };
    }
    const kb = Math.max(1, Math.round(bytes / 1024));
    return {
      value: String(kb),
      unit: "KB in IndexedDB",
      percent: Math.min(100, Math.max(3, Math.round((bytes / (5 * 1024 * 1024)) * 100))),
    };
  }, [lectures, bookmarks, folders, appearance]);
  const download = (name: string, type: string, content: string) => {
    const url = URL.createObjectURL(new Blob([content], { type }));
    const link = document.createElement("a");
    link.href = url;
    link.download = name;
    link.click();
    URL.revokeObjectURL(url);
  };
  const markdown = active
    .map(
      (lecture) =>
        `# ${lecture.title}\n\n${formatDate(lecture.date)}\n\n${lecture.slides.map((slide) => `## Slide ${slide.number}: ${slide.title}\n\n${stripHtml(slide.polished)}\n\n> ${slide.transcript.map((item) => item.text).join(" ")}`).join("\n\n")}`,
    )
    .join("\n\n---\n\n");
  const removeSelected = () => {
    if (
      !selected.length ||
      !window.confirm(
        `Delete ${selected.length} selected lecture${selected.length === 1 ? "" : "s"}?`,
      )
    )
      return;
    const previous = lectures;
    onChange(
      lectures.map((item) => (selected.includes(item.id) ? { ...item, deleted: true } : item)),
    );
    setSelected([]);
    toast({
      message: "Selected lectures deleted.",
      action: "Undo",
      onAction: () => onChange(previous),
    });
  };
  return (
    <div className={cx(embedded && "privacy-embedded")}>
      {!embedded && (
        <section className="page-heading">
          <h1>Privacy & Storage</h1>
          <p>Review what is stored locally, create backups, and control every lecture record.</p>
        </section>
      )}
      <div className="privacy-hero card">
        <span className="privacy-shield">
          <ShieldCheck size={32} />
        </span>
        <div>
          <Badge tone="teal">Stored locally</Badge>
          <h2>No account. No required cloud AI.</h2>
          <p>
            Lecture slides, transcripts, notes, and preferences remain in this browser profile.
            Nothing automatically synchronizes to another device.
          </p>
        </div>
        <div className="privacy-points">
          <span>
            <Check /> No meeting bot
          </span>
          <span>
            <Check /> Browser-based storage
          </span>
          <span>
            <Check /> Student-controlled exports
          </span>
        </div>
      </div>
      <div className="storage-grid">
        <section className="card storage-overview">
          <div className="card-head">
            <div>
              <h2>Storage Overview</h2>
              <p className="card-subhead">IndexedDB (jotdown-db)</p>
            </div>
            <HardDrive size={22} />
          </div>
          <div className="storage-number">
            <strong>{storageStats.value}</strong>
            <span>{storageStats.unit}</span>
          </div>
          <div className="storage-bar">
            <i style={{ width: `${storageStats.percent}%` }} />
          </div>
          <p>Stored locally in your browser’s IndexedDB database for offline access.</p>
          <div className="storage-stats">
            <span>
              <b>{active.length}</b>Lectures
            </span>
            <span>
              <b>{slideTotal}</b>Slide snapshots
            </span>
            <span>
              <b>Just now</b>Last saved
            </span>
          </div>
        </section>
        {!embedded && (
          <section className="card permission-card">
            <div className="card-head">
              <div>
                <h2>Permissions & Capture</h2>
              </div>
              <Settings2 size={22} />
            </div>
            <div className="drawer-field">
              <span>Caption source preference</span>
              <CustomSelect
                value="meet"
                onChange={() => {}}
                options={[
                  { value: "meet", label: "Google Meet live captions" },
                  { value: "local", label: "Local Whisper fallback (Phase 4)" },
                ]}
              />
            </div>
            <div className="setting-row">
              <span>
                <strong>Session consent reminder</strong>
                <small>Required before every new capture</small>
              </span>
              <span className="switch on">
                <i />
              </span>
            </div>
            <div className="info-callout">
              <Info size={16} />
              <p>
                Captures and AI notes are stored and processed locally for personal study.
              </p>
            </div>
          </section>
        )}
      </div>
      <section className="card data-controls">
        <div className="card-head">
          <div>
            <h2>Export & Backup</h2>
          </div>
          <Download size={22} />
        </div>
        <div className="control-grid">
          <button onClick={() => download("jotdown-notes.md", "text/markdown", markdown)}>
            <span>
              <FileDown />
            </span>
            <strong>Export Markdown</strong>
            <small>Readable lecture notes</small>
          </button>
          <button onClick={() => window.print()}>
            <span>
              <Printer />
            </span>
            <strong>Print / Save as PDF</strong>
            <small>Browser print view</small>
          </button>
          <button
            onClick={() => {
              exportBackupJson()
                .then((json) => {
                  download("jotdown-backup.json", "application/json", json);
                  toast({ message: "JSON backup exported from IndexedDB." });
                })
                .catch(() => toast({ message: "Could not export backup." }));
            }}
          >
            <span>
              <FileJson />
            </span>
            <strong>Create JSON Backup</strong>
            <small>Complete portable copy</small>
          </button>
          <button onClick={() => fileRef.current?.click()}>
            <span>
              <Upload />
            </span>
            <strong>Restore JSON Backup</strong>
            <small>Replace local dataset</small>
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="application/json"
            hidden
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (!file) return;
              file.text().then((text) => {
                try {
                  const data = JSON.parse(text) as StoredState;
                  if (!Array.isArray(data.lectures) || !Array.isArray(data.bookmarks))
                    throw new Error();
                  if (window.confirm("Restore this backup and replace the current local dataset?"))
                    onRestore(data);
                } catch {
                  window.alert("This file is not a valid JotDown backup.");
                }
              });
            }}
          />
        </div>
      </section>
      <section className="card danger-zone">
        <div className="card-head">
          <div>
            <h2>Delete Local Data</h2>
            <p>Choose records carefully. Back up first if you need them on another device.</p>
          </div>
          <Badge tone="red">Destructive actions</Badge>
        </div>
        <div className="delete-list">
          {active.map((lecture) => (
            <label key={lecture.id}>
              <input
                type="checkbox"
                checked={selected.includes(lecture.id)}
                onChange={(e) =>
                  setSelected((items) =>
                    e.target.checked
                      ? [...items, lecture.id]
                      : items.filter((id) => id !== lecture.id),
                  )
                }
              />
              <span>
                <strong>{lecture.title}</strong>
                <small>
                  {subjects.find((item) => item.id === lecture.subjectId)?.code} ·{" "}
                  {formatDate(lecture.date)}
                </small>
              </span>
              <b>{lecture.slideCount} slides</b>
            </label>
          ))}
        </div>
        <div className="danger-actions">
          <Button
            variant="danger"
            icon={Trash2}
            disabled={!selected.length}
            onClick={removeSelected}
          >
            Delete selected ({selected.length})
          </Button>
          <Button
            variant="ghost"
            onClick={() => {
              if (
                window.confirm(
                  "Clear all local lecture data? This cannot be undone unless you created a backup.",
                )
              )
                onChange(lectures.map((item) => ({ ...item, deleted: true })));
            }}
          >
            Clear all local data
          </Button>
        </div>
      </section>
    </div>
  );
}

export function CustomizePage({
  applied,
  onDirtyChange,
  onApply,
  onReview,
}: {
  applied: Appearance;
  onDirtyChange: (dirty: boolean) => void;
  onApply: (appearance: Appearance) => void;
  onReview: () => void;
}) {
  const [draft, setDraft] = useState(applied);
  const [tab, setTab] = useState<"raw" | "polished" | "personal">("polished");
  const unsaved = JSON.stringify(draft) !== JSON.stringify(applied);
  useEffect(() => {
    const beforeUnload = (event: BeforeUnloadEvent) => {
      if (unsaved) event.preventDefault();
    };
    window.addEventListener("beforeunload", beforeUnload);
    return () => window.removeEventListener("beforeunload", beforeUnload);
  }, [unsaved]);
  useEffect(() => {
    onDirtyChange(unsaved);
  }, [onDirtyChange, unsaved]);
  const set = <K extends keyof Appearance>(key: K, value: Appearance[K]) =>
    setDraft((current) => ({ ...current, [key]: value }));
  const sampleSlide = seedLectures[0].slides[3];
  void sampleSlide;
  return (
    <div>
      <section className="page-heading split-heading">
        <div>
          <h1>Customize Notes</h1>
          <p>
            Adjust only your note content. Navigation, controls, and slide images stay unchanged.
          </p>
        </div>
        <span className={cx("unsaved-label", unsaved && "visible")}>
          <i /> Unsaved changes
        </span>
      </section>
      <div className="preset-row">
        {Object.entries(presets).map(([name, value]) => (
          <button
            key={name}
            className={JSON.stringify(draft) === JSON.stringify(value) ? "active" : ""}
            onClick={() => setDraft(value)}
          >
            <span>
              {name === "Default" ? (
                <FileText />
              ) : name === "Reader Friendly" ? (
                <Eye />
              ) : name === "Exam Focus" ? (
                <Highlighter />
              ) : (
                <SunContrast />
              )}
            </span>
            <strong>{name}</strong>
            <small>
              {name === "Default"
                ? "Balanced spacing"
                : name === "Reader Friendly"
                  ? "Larger, relaxed text"
                  : name === "Exam Focus"
                    ? "Highlights key ideas"
                    : "Maximum clarity"}
            </small>
          </button>
        ))}
      </div>
      <div className="customize-grid">
        <section className="card controls-panel">
          <div className="card-head">
            <div>
              <h2>Note Display</h2>
            </div>
            <SlidersHorizontal size={21} />
          </div>
          <ControlGroup title="Text Size" description={`${draft.size}px`}>
            <div className="segmented">
              {([12, 14, 18, 22] as const).map((value) => (
                <button
                  className={draft.size === value ? "active" : ""}
                  key={value}
                  onClick={() => set("size", value)}
                >
                  <span style={{ fontSize: `${Math.max(11, value - 3)}px` }}>Aa</span>
                  <small>
                    {value === 12
                      ? "Small"
                      : value === 14
                        ? "Medium"
                        : value === 18
                          ? "Large"
                          : "Extra Large"}
                  </small>
                </button>
              ))}
            </div>
          </ControlGroup>
          <div className="control-pair">
            <ControlGroup title="Font Family">
              <CustomSelect
                value={draft.font}
                onChange={(val) => set("font", val as Appearance["font"])}
                options={["DM Sans", "Arial", "Georgia"].map((item) => ({ value: item, label: item }))}
              />
            </ControlGroup>
            <ControlGroup title="Line Spacing">
              <CustomSelect
                value={String(draft.line)}
                onChange={(val) => set("line", Number(val) as Appearance["line"])}
                options={[
                  { value: "1.2", label: "1.2" },
                  { value: "1.4", label: "1.4" },
                  { value: "1.6", label: "1.6" },
                  { value: "1.8", label: "1.8" },
                ]}
              />
            </ControlGroup>
          </div>
          <ControlGroup title="Paragraph Spacing" description={`${draft.paragraph}px`}>
            <input
              className="range"
              type="range"
              min="0"
              max="32"
              step="4"
              value={draft.paragraph}
              onChange={(e) => set("paragraph", Number(e.target.value))}
            />
          </ControlGroup>
          <div className="control-pair">
            <ControlGroup title="Text Color">
              <Swatches
                values={["Navy", "Dark Gray", "Violet", "Teal"]}
                selected={draft.text}
                onSelect={(value) => set("text", value as Appearance["text"])}
              />
            </ControlGroup>
            <ControlGroup title="Accent Color">
              <Swatches
                values={["Violet", "Blue", "Green", "Yellow"]}
                selected={draft.accent}
                onSelect={(value) => set("accent", value as Appearance["accent"])}
              />
            </ControlGroup>
          </div>
          <ControlGroup title="Background Mode">
            <div className="background-options">
              {(["Default Light", "Warm Paper", "High Contrast", "Dark Mode"] as const).map(
                (item) => (
                  <button
                    className={cx(
                      draft.background === item && "active",
                      `bg-${item.toLowerCase().replace(/ /g, "-")}`,
                    )}
                    key={item}
                    onClick={() => set("background", item)}
                  >
                    <i />
                    <span>{item}</span>
                    {draft.background === item && <Check size={14} />}
                  </button>
                ),
              )}
            </div>
          </ControlGroup>
          <ControlGroup title="Display Options">
            <div className="toggle-list">
              {[
                ["boldTerms", "Bold Key Terms", "Make definitions easier to scan"],
                ["timestamps", "Show Slide Timestamps", "Keep source timing visible"],
                ["examTips", "Emphasize Exam Tips", "Use the selected accent color"],
                ["compact", "Compact Mode", "Reduce note padding and gaps"],
              ].map(([key, label, text]) => (
                <label key={key}>
                  <span>
                    <strong>{label}</strong>
                    <small>{text}</small>
                  </span>
                  <input
                    type="checkbox"
                    checked={draft[key as keyof Appearance] as boolean}
                    onChange={(e) => set(key as keyof Appearance, e.target.checked as never)}
                  />
                  <i />
                </label>
              ))}
            </div>
          </ControlGroup>
        </section>
        <section className="preview-sticky">
          <div className="preview-label">
            <div>
              <h2>Live Preview</h2>
            </div>
            <Badge tone="teal">
              <Eye size={13} /> Preview
            </Badge>
          </div>
          <div className="preview-window">
            <div className="preview-meta">
              <span>
                <b>IT 314</b> Lecture 4
              </span>
              <small>Client–Server Architecture</small>
            </div>
            <div className="tabs preview-tabs">
              <button
                className={tab === "polished" ? "active" : ""}
                onClick={() => setTab("polished")}
              >
                AI Polished
              </button>
              <button className={tab === "raw" ? "active" : ""} onClick={() => setTab("raw")}>
                Raw Transcript
              </button>
              <button
                className={tab === "personal" ? "active" : ""}
                onClick={() => setTab("personal")}
              >
                My Notes
              </button>
            </div>
            <div className="preview-note" style={appearanceStyle(draft)}>
              {draft.timestamps && <span className="preview-time">05:15 · Slide 4</span>}
              {tab === "polished" && (
                <>
                  <h2>Request / Response Cycle</h2>
                  <p>
                    A <strong>client–server architecture</strong> separates the interface from the
                    system that processes its requests.
                  </p>
                  <h3>Important concepts</h3>
                  <ul>
                    <li>The client initiates a request.</li>
                    <li>The server validates and returns a response.</li>
                  </ul>
                  {draft.examTips && (
                    <aside>
                      <strong>Exam tip</strong>
                      <p>Be ready to trace the complete direction of a request.</p>
                    </aside>
                  )}
                </>
              )}
              {tab === "raw" && (
                <>
                  <div className="source-lock">
                    <LockKeyhole size={15} /> Read-only source
                  </div>
                  <p>
                    “For the exam, I may give you an interaction
                    and ask you to trace it from browser to server, then back.”
                  </p>
                </>
              )}
              {tab === "personal" && (
                <>
                  <h2>My review note</h2>
                  <p>
                    Draw the arrows myself and compare the path with the HTTP methods from slide 5.
                  </p>
                </>
              )}
            </div>
          </div>
          <div className="preview-actions">
            <Button onClick={() => onApply(draft)} disabled={!unsaved}>
              Apply Changes
            </Button>
            <Button
              variant="secondary"
              icon={RotateCcw}
              onClick={() => setDraft(defaultAppearance)}
            >
              Reset to Default
            </Button>
            <Button variant="ghost" onClick={onReview}>
              Return to Lecture
            </Button>
          </div>
        </section>
      </div>
    </div>
  );
}
