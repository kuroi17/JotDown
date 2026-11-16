import {
  AlertCircle,
  Archive,
  ArrowLeft,
  ArrowRight,
  Bell,
  Bold,
  BookOpen,
  Bookmark,
  BookmarkCheck,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleHelp,
  Clock3,
  CloudOff,
  Copy,
  Database,
  Download,
  Edit3,
  ExternalLink,
  Eye,
  FileDown,
  FileJson,
  FileText,
  Folder,
  FolderOpen,
  HardDrive,
  Highlighter,
  Home,
  Info,
  Italic,
  Laptop,
  LayoutDashboard,
  List,
  LockKeyhole,
  Menu,
  MessageSquareText,
  MonitorPlay,
  MoreHorizontal,
  MoveRight,
  Palette,
  Pause,
  Play,
  Plus,
  Printer,
  RotateCcw,
  Search,
  Settings2,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Square,
  Trash2,
  Type,
  Underline,
  Upload,
  UserRound,
  X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import {
  defaultAppearance,
  seedBookmarks,
  seedLectures,
  subjects,
  type Appearance,
  type Bookmark as BookmarkType,
  type Lecture,
  type Slide,
} from "./data";

type Page =
  | "review"
  | "library"
  | "search"
  | "bookmarks"
  | "privacy"
  | "getting-started"
  | "customize";
type CaptureStage = "closed" | "popup" | "consent" | "active" | "processing";
type Toast = { message: string; action?: string; onAction?: () => void };

const STORAGE_KEY = "jotdown-prototype-v2";

type StoredState = {
  lectures: Lecture[];
  bookmarks: BookmarkType[];
  appearance: Appearance;
  onboardingComplete: boolean;
};

function loadState(): StoredState {
  try {
    const value = localStorage.getItem(STORAGE_KEY);
    if (value) return JSON.parse(value) as StoredState;
  } catch {
    // A fresh seed is safer than blocking the prototype when browser storage is malformed.
  }
  return {
    lectures: seedLectures,
    bookmarks: seedBookmarks,
    appearance: defaultAppearance,
    onboardingComplete: false,
  };
}

const navGroups: { label: string; items: { id: Page; label: string; icon: typeof BookOpen }[] }[] =
  [
    {
      label: "Workspace",
      items: [
        { id: "review", label: "Lecture Review", icon: MonitorPlay },
        { id: "library", label: "My Library", icon: FolderOpen },
        { id: "search", label: "Search Notes", icon: Search },
        { id: "bookmarks", label: "Bookmarks", icon: Bookmark },
      ],
    },
    {
      label: "Preferences",
      items: [
        { id: "privacy", label: "Privacy & Storage", icon: ShieldCheck },
        { id: "getting-started", label: "Getting Started", icon: CircleHelp },
        { id: "customize", label: "Customize Notes", icon: Palette },
      ],
    },
  ];

function cx(...values: (string | false | undefined | null)[]) {
  return values.filter(Boolean).join(" ");
}

function Button({
  children,
  variant = "primary",
  icon: Icon,
  className,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "secondary" | "ghost" | "danger" | "navy";
  icon?: typeof BookOpen;
}) {
  return (
    <button className={cx("btn", `btn-${variant}`, className)} {...props}>
      {Icon && <Icon size={16} aria-hidden="true" />}
      {children}
    </button>
  );
}

function Badge({
  children,
  tone = "neutral",
}: {
  children: ReactNode;
  tone?: "neutral" | "violet" | "teal" | "yellow" | "red" | "blue";
}) {
  return <span className={cx("badge", `badge-${tone}`)}>{children}</span>;
}

function Logo({ compact = false }: { compact?: boolean }) {
  return (
    <div className="logo">
      <span className="logo-mark">
        <FileText size={compact ? 17 : 20} />
      </span>
      {!compact && <span>JotDown</span>}
    </div>
  );
}

function EmptyState({
  icon: Icon = Search,
  title,
  text,
  action,
}: {
  icon?: typeof Search;
  title: string;
  text: string;
  action?: ReactNode;
}) {
  return (
    <div className="empty-state">
      <span className="empty-icon">
        <Icon size={24} />
      </span>
      <h3>{title}</h3>
      <p>{text}</p>
      {action}
    </div>
  );
}

function Modal({
  children,
  onClose,
  width = "560px",
}: {
  children: ReactNode;
  onClose?: () => void;
  width?: string;
}) {
  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}
    >
      <div className="modal-card" style={{ maxWidth: width }} role="dialog" aria-modal="true">
        {onClose && (
          <button className="icon-btn modal-close" onClick={onClose} aria-label="Close dialog">
            <X size={19} />
          </button>
        )}
        {children}
      </div>
    </div>
  );
}

function SlideArtwork({ slide, compact = false }: { slide: Slide; compact?: boolean }) {
  return (
    <div className={cx("slide-art", `slide-${slide.theme}`, compact && "slide-art-compact")}>
      <div className="slide-topline">
        <span>{slide.kicker}</span>
        <span>{String(slide.number).padStart(2, "0")}</span>
      </div>
      <div className="slide-art-body">
        <div>
          <p className="slide-eyebrow">IT 314 / WEB SYSTEMS</p>
          <h3>{slide.title}</h3>
          {!compact && <p className="slide-kicker">{slide.kicker}</p>}
          {!compact && (
            <ul>
              {slide.points.slice(0, 3).map((point) => (
                <li key={point}>{point}</li>
              ))}
            </ul>
          )}
        </div>
        <div className="slide-diagram" aria-hidden="true">
          <span />
          <i>
            <MoveRight size={compact ? 14 : 22} />
          </i>
          <span />
        </div>
      </div>
      {!compact && (
        <div className="slide-footer">
          <span>JotDown lecture snapshot</span>
          <span>{slide.time}</span>
        </div>
      )}
    </div>
  );
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(new Date(`${value}T12:00:00`));
}

function App() {
  const initial = useMemo(loadState, []);
  const [lectures, setLectures] = useState(initial.lectures);
  const [bookmarks, setBookmarks] = useState(initial.bookmarks);
  const [appearance, setAppearance] = useState(initial.appearance);
  const [onboardingComplete, setOnboardingComplete] = useState(initial.onboardingComplete);
  const [page, setPage] = useState<Page>("review");
  const [lectureId, setLectureId] = useState("lecture-client-server");
  const [slideId, setSlideId] = useState("l1-s1");
  const [captureStage, setCaptureStage] = useState<CaptureStage>("closed");
  const [toast, setToast] = useState<Toast | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [customizeDirty, setCustomizeDirty] = useState(false);

  useEffect(() => {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ lectures, bookmarks, appearance, onboardingComplete }),
    );
  }, [lectures, bookmarks, appearance, onboardingComplete]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 5000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const activeLectures = lectures.filter((lecture) => !lecture.deleted);
  const lecture = activeLectures.find((item) => item.id === lectureId) || activeLectures[0];

  const navigate = (target: Page) => {
    if (
      page === "customize" &&
      target !== "customize" &&
      customizeDirty &&
      !window.confirm("Leave without applying your appearance changes?")
    ) {
      return;
    }
    if (page === "customize" && target !== "customize") setCustomizeDirty(false);
    setPage(target);
    setSidebarOpen(false);
  };

  const openLecture = (nextLectureId: string, nextSlideId?: string) => {
    if (
      page === "customize" &&
      customizeDirty &&
      !window.confirm("Leave without applying your appearance changes?")
    ) {
      return;
    }
    const nextLecture = lectures.find((item) => item.id === nextLectureId);
    if (!nextLecture) return;
    setCustomizeDirty(false);
    setLectureId(nextLectureId);
    setSlideId(nextSlideId || nextLecture.slides[0]?.id);
    setPage("review");
  };

  const updateSlide = (nextSlide: Slide) => {
    setLectures((current) =>
      current.map((item) =>
        item.id === lecture.id
          ? {
              ...item,
              slides: item.slides.map((slide) => (slide.id === nextSlide.id ? nextSlide : slide)),
            }
          : item,
      ),
    );
  };

  const addBookmark = (
    currentLecture: Lecture,
    slide: Slide,
    category: BookmarkType["category"] = "Definitions",
  ) => {
    const existing = bookmarks.find(
      (item) => item.lectureId === currentLecture.id && item.slideId === slide.id,
    );
    if (existing) {
      const removed = existing;
      setBookmarks((items) => items.filter((item) => item.id !== existing.id));
      setToast({
        message: "Bookmark removed.",
        action: "Undo",
        onAction: () => setBookmarks((items) => [...items, removed]),
      });
      return;
    }
    setBookmarks((items) => [
      ...items,
      {
        id: `b-${Date.now()}`,
        lectureId: currentLecture.id,
        slideId: slide.id,
        title: slide.title,
        category,
        timestamp: slide.time,
        excerpt: slide.transcript[0]?.text || "Saved lecture moment",
      },
    ]);
    setToast({ message: "Moment added to bookmarks." });
  };

  const counts = {
    review: 0,
    library: activeLectures.length,
    search: 0,
    bookmarks: bookmarks.length,
    privacy: 0,
    "getting-started": onboardingComplete ? 0 : 1,
    customize: 0,
  };

  const pageTitle = navGroups
    .flatMap((group) => group.items)
    .find((item) => item.id === page)?.label;

  return (
    <div className="app-shell">
      <aside className={cx("sidebar", sidebarOpen && "sidebar-open")}>
        <div className="sidebar-head">
          <Logo />
          <button
            className="icon-btn sidebar-close"
            onClick={() => setSidebarOpen(false)}
            aria-label="Close navigation"
          >
            <X size={18} />
          </button>
        </div>
        <div className="sidebar-rule" />
        <nav aria-label="Primary navigation">
          {navGroups.map((group) => (
            <div className="nav-group" key={group.label}>
              <p className="nav-label">{group.label}</p>
              {group.items.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    className={cx("nav-item", page === item.id && "nav-item-active")}
                    key={item.id}
                    onClick={() => navigate(item.id)}
                  >
                    <Icon size={18} />
                    <span>{item.label}</span>
                    {counts[item.id] > 0 && <span className="nav-count">{counts[item.id]}</span>}
                  </button>
                );
              })}
            </div>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="privacy-card">
            <div className="privacy-card-icon">
              <ShieldCheck size={18} />
            </div>
            <div>
              <strong>Private by design</strong>
              <p>Your lectures stay on this device.</p>
            </div>
          </div>
          <div className="student-row">
            <span className="avatar avatar-small">JD</span>
            <span>
              <strong>Student Workspace</strong>
              <small>
                <i /> Local-only prototype
              </small>
            </span>
          </div>
        </div>
      </aside>

      <main className="main-shell">
        <header className="topbar">
          <div className="breadcrumb">
            <button
              className="icon-btn menu-btn"
              onClick={() => setSidebarOpen(true)}
              aria-label="Open navigation"
            >
              <Menu size={19} />
            </button>
            <span>JotDown</span>
            <ChevronRight size={14} />
            <strong>{pageTitle}</strong>
          </div>
          <div className="top-actions">
            <Badge tone="teal">
              <HardDrive size={13} /> Saved locally
            </Badge>
            <Button icon={MonitorPlay} onClick={() => setCaptureStage("popup")}>
              Capture Demo
            </Button>
            <span className="avatar" title="Student profile">
              JD
            </span>
          </div>
        </header>

        <div className="page-wrap">
          {page === "review" && lecture && (
            <ReviewPage
              lecture={lecture}
              initialSlideId={slideId}
              bookmarks={bookmarks}
              appearance={appearance}
              onSlideChange={setSlideId}
              onUpdateSlide={updateSlide}
              onBookmark={(slide) => addBookmark(lecture, slide)}
              onCustomize={() => navigate("customize")}
              toast={setToast}
            />
          )}
          {page === "library" && (
            <LibraryPage
              lectures={lectures}
              onOpenLecture={openLecture}
              onCapture={() => setCaptureStage("popup")}
              onChange={setLectures}
              toast={setToast}
            />
          )}
          {page === "search" && (
            <SearchPage lectures={activeLectures} bookmarks={bookmarks} onOpen={openLecture} />
          )}
          {page === "bookmarks" && (
            <BookmarksPage
              lectures={activeLectures}
              bookmarks={bookmarks}
              onOpen={openLecture}
              onRemove={(bookmark) => {
                setBookmarks((items) => items.filter((item) => item.id !== bookmark.id));
                setToast({
                  message: "Bookmark removed.",
                  action: "Undo",
                  onAction: () => setBookmarks((items) => [...items, bookmark]),
                });
              }}
            />
          )}
          {page === "privacy" && (
            <PrivacyPage
              lectures={lectures}
              bookmarks={bookmarks}
              appearance={appearance}
              onRestore={(data) => {
                setLectures(data.lectures);
                setBookmarks(data.bookmarks);
                if (data.appearance) setAppearance(data.appearance);
                setToast({ message: "Backup restored successfully." });
              }}
              onChange={setLectures}
              toast={setToast}
            />
          )}
          {page === "getting-started" && (
            <GettingStarted
              onStart={() => setCaptureStage("popup")}
              onComplete={() => {
                setOnboardingComplete(true);
                setToast({ message: "Getting started checklist completed." });
              }}
            />
          )}
          {page === "customize" && (
            <CustomizePage
              applied={appearance}
              onDirtyChange={setCustomizeDirty}
              onApply={(next) => {
                setAppearance(next);
                setCustomizeDirty(false);
                setToast({ message: "Reading preferences applied to Lecture Review." });
              }}
              onReview={() => navigate("review")}
            />
          )}
        </div>
      </main>

      {captureStage !== "closed" && (
        <CaptureFlow
          stage={captureStage}
          setStage={setCaptureStage}
          onComplete={() => {
            setOnboardingComplete(true);
            openLecture("lecture-client-server", "l1-s1");
            setCaptureStage("closed");
            setToast({ message: "Lecture saved locally and ready to review." });
          }}
          onBookmark={() =>
            addBookmark(
              lecture,
              lecture.slides[Math.min(3, lecture.slides.length - 1)],
              "Questions",
            )
          }
        />
      )}
      {toast && (
        <div className="toast" role="status">
          <CheckCircle2 size={18} />
          <span>{toast.message}</span>
          {toast.action && (
            <button
              onClick={() => {
                toast.onAction?.();
                setToast(null);
              }}
            >
              {toast.action}
            </button>
          )}
          <button
            className="toast-close"
            onClick={() => setToast(null)}
            aria-label="Dismiss notification"
          >
            <X size={15} />
          </button>
        </div>
      )}
    </div>
  );
}

function ReviewPage({
  lecture,
  initialSlideId,
  bookmarks,
  appearance,
  onSlideChange,
  onUpdateSlide,
  onBookmark,
  onCustomize,
  toast,
}: {
  lecture: Lecture;
  initialSlideId: string;
  bookmarks: BookmarkType[];
  appearance: Appearance;
  onSlideChange: (id: string) => void;
  onUpdateSlide: (slide: Slide) => void;
  onBookmark: (slide: Slide) => void;
  onCustomize: () => void;
  toast: (toast: Toast) => void;
}) {
  const startIndex = Math.max(
    0,
    lecture.slides.findIndex((slide) => slide.id === initialSlideId),
  );
  const [index, setIndex] = useState(startIndex);
  const [tab, setTab] = useState<"polished" | "raw" | "personal">("polished");
  const [saved, setSaved] = useState(true);
  const slide = lecture.slides[index] || lecture.slides[0];

  useEffect(() => {
    const nextIndex = lecture.slides.findIndex((item) => item.id === initialSlideId);
    if (nextIndex >= 0) setIndex(nextIndex);
  }, [initialSlideId, lecture.id, lecture.slides]);

  const go = (next: number) => {
    const bounded = Math.max(0, Math.min(lecture.slides.length - 1, next));
    setIndex(bounded);
    onSlideChange(lecture.slides[bounded].id);
  };

  const noteStyle = appearanceStyle(appearance);
  const bookmarked = bookmarks.some(
    (item) => item.lectureId === lecture.id && item.slideId === slide.id,
  );

  const editHtml = (field: "polished" | "personal", value: string) => {
    onUpdateSlide({ ...slide, [field]: value });
    setSaved(false);
  };

  return (
    <div className="review-page">
      <section className="page-heading lecture-heading">
        <div>
          <div className="eyebrow">
            Lecture workspace <span>/</span>{" "}
            {subjects.find((item) => item.id === lecture.subjectId)?.name}
          </div>
          <h1>{lecture.title}</h1>
          <p>
            {subjects.find((item) => item.id === lecture.subjectId)?.code} <span>•</span>{" "}
            {lecture.instructor} <span>•</span> {formatDate(lecture.date)}
          </p>
        </div>
        <div className="lecture-badges">
          <Badge>
            <Clock3 size={13} /> {lecture.duration}
          </Badge>
          <Badge>
            <LayoutDashboard size={13} /> {lecture.slideCount} slides
          </Badge>
          <Badge tone="violet">
            <Bookmark size={13} />{" "}
            {bookmarks.filter((item) => item.lectureId === lecture.id).length} bookmarks
          </Badge>
          {lecture.announcement && (
            <Badge tone="yellow">
              <Bell size={13} /> {lecture.announcement}
            </Badge>
          )}
        </div>
      </section>

      <div className="review-grid">
        <section className="card slide-viewer">
          <div className="card-head">
            <div>
              <span className="section-kicker">
                Slide {slide.number} of {lecture.slides.length}
              </span>
              <h2>{slide.title}</h2>
            </div>
            <Badge tone="neutral">
              <Clock3 size={13} /> {slide.time}
            </Badge>
          </div>
          <SlideArtwork slide={slide} />
          <div className="slide-controls">
            <Button
              variant="secondary"
              icon={ChevronLeft}
              disabled={index === 0}
              onClick={() => go(index - 1)}
            >
              Previous
            </Button>
            <button
              className={cx("bookmark-slide", bookmarked && "bookmarked")}
              onClick={() => onBookmark(slide)}
            >
              {bookmarked ? <BookmarkCheck size={17} /> : <Bookmark size={17} />}
              {bookmarked ? "Bookmarked" : "Bookmark slide"}
            </button>
            <Button
              variant="secondary"
              disabled={index === lecture.slides.length - 1}
              onClick={() => go(index + 1)}
            >
              Next <ChevronRight size={16} />
            </Button>
          </div>
          <div className="thumbnail-strip" aria-label="Lecture slides">
            {lecture.slides.map((item, itemIndex) => (
              <button
                key={item.id}
                className={cx("slide-thumb", itemIndex === index && "slide-thumb-active")}
                onClick={() => go(itemIndex)}
                aria-label={`Open slide ${item.number}: ${item.title}`}
              >
                <SlideArtwork slide={item} compact />
                <span>{item.number}</span>
              </button>
            ))}
          </div>
        </section>

        <section className="card notes-panel">
          <div className="notes-head">
            <div>
              <span className="section-kicker">Slide-linked content</span>
              <h2>Lecture Notes</h2>
            </div>
            <Button variant="secondary" icon={Palette} onClick={onCustomize}>
              Appearance
            </Button>
          </div>
          <div className="tabs" role="tablist">
            <button
              className={tab === "polished" ? "active" : ""}
              onClick={() => setTab("polished")}
            >
              <Sparkles size={15} /> AI Polished
            </button>
            <button className={tab === "raw" ? "active" : ""} onClick={() => setTab("raw")}>
              <MessageSquareText size={15} /> Raw Transcript
            </button>
            <button
              className={tab === "personal" ? "active" : ""}
              onClick={() => setTab("personal")}
            >
              <Edit3 size={15} /> My Notes
            </button>
          </div>
          {tab !== "raw" && <EditorToolbar />}
          <div
            className={cx("note-surface", appearance.compact && "compact-notes")}
            style={noteStyle}
          >
            {tab === "raw" ? (
              <div className="transcript-list">
                <div className="source-lock">
                  <LockKeyhole size={15} />
                  <span>
                    <strong>Original source preserved</strong>
                    <small>This read-only transcript never changes when notes are edited.</small>
                  </span>
                </div>
                {slide.transcript.map((segment) => (
                  <article className="transcript-segment active-segment" key={segment.id}>
                    {appearance.timestamps && <time>{segment.time}</time>}
                    <div>
                      <strong>{segment.speaker}</strong>
                      <p>{segment.text}</p>
                    </div>
                  </article>
                ))}
                {slide.number === 6 && (
                  <div className="note-warning">
                    <AlertCircle size={16} />
                    <span>
                      <strong>Taglish and technical terms may need correction.</strong> Compare any
                      polished output with this source.
                    </span>
                  </div>
                )}
              </div>
            ) : (
              <div
                className="editable-note"
                contentEditable
                suppressContentEditableWarning
                dangerouslySetInnerHTML={{
                  __html:
                    tab === "polished"
                      ? slide.polished
                      : slide.personal ||
                        '<p class="placeholder-note">Add your own explanation, mnemonic, or question…</p>',
                }}
                onInput={(event) =>
                  editHtml(
                    tab === "polished" ? "polished" : "personal",
                    event.currentTarget.innerHTML,
                  )
                }
                aria-label={
                  tab === "polished" ? "Editable polished notes" : "Editable personal notes"
                }
              />
            )}
          </div>
          {tab === "polished" && (
            <div className="notes-actions">
              <Button
                variant="primary"
                icon={Sparkles}
                onClick={() =>
                  toast({ message: "Local AI re-polish simulated. No model was run." })
                }
              >
                Re-polish with Local AI
              </Button>
              <Button
                variant="ghost"
                icon={RotateCcw}
                onClick={() => {
                  onUpdateSlide({ ...slide, polished: slide.originalPolished });
                  setSaved(true);
                  toast({ message: "Original polished note restored." });
                }}
              >
                Restore Original
              </Button>
              <span className="save-status">
                <i className={saved ? "saved-dot" : "unsaved-dot"} />{" "}
                {saved ? "Saved locally" : "Unsaved edit"}
              </span>
              {!saved && (
                <Button
                  variant="secondary"
                  onClick={() => {
                    setSaved(true);
                    toast({ message: "Note saved locally." });
                  }}
                >
                  Save
                </Button>
              )}
            </div>
          )}
          {tab === "personal" && (
            <div className="notes-actions">
              <Button
                onClick={() => {
                  setSaved(true);
                  toast({ message: "Personal note saved locally." });
                }}
              >
                Save note
              </Button>
              <Button
                variant="ghost"
                icon={Trash2}
                onClick={() => {
                  if (window.confirm("Clear your personal note for this slide?"))
                    onUpdateSlide({ ...slide, personal: "" });
                }}
              >
                Clear
              </Button>
              <span className="save-status">
                <i className={saved ? "saved-dot" : "unsaved-dot"} />{" "}
                {saved ? "Saved locally" : "Unsaved edit"}
              </span>
            </div>
          )}
          <div className="linked-footer">
            <span>
              <LinkIcon /> Linked to slide {slide.number}
            </span>
            <span>
              {slide.time}–
              {index < lecture.slides.length - 1
                ? lecture.slides[index + 1].time
                : lecture.duration}
            </span>
          </div>
        </section>
      </div>
    </div>
  );
}

function LinkIcon() {
  return (
    <span className="link-icon" aria-hidden="true">
      ↗
    </span>
  );
}

function EditorToolbar() {
  const command = (value: string, extra?: string) => document.execCommand(value, false, extra);
  return (
    <div className="editor-toolbar" aria-label="Formatting controls">
      <button
        aria-label="Bold"
        onMouseDown={(e) => {
          e.preventDefault();
          command("bold");
        }}
      >
        <Bold size={15} />
      </button>
      <button
        aria-label="Italic"
        onMouseDown={(e) => {
          e.preventDefault();
          command("italic");
        }}
      >
        <Italic size={15} />
      </button>
      <button
        aria-label="Underline"
        onMouseDown={(e) => {
          e.preventDefault();
          command("underline");
        }}
      >
        <Underline size={15} />
      </button>
      <span />
      <button
        aria-label="Violet text"
        onMouseDown={(e) => {
          e.preventDefault();
          command("foreColor", "#6247F5");
        }}
      >
        <Type size={15} />
        <i className="violet-line" />
      </button>
      <button
        aria-label="Yellow highlight"
        onMouseDown={(e) => {
          e.preventDefault();
          command("hiliteColor", "#FFE58A");
        }}
      >
        <Highlighter size={15} />
      </button>
      <button
        aria-label="Bulleted list"
        onMouseDown={(e) => {
          e.preventDefault();
          command("insertUnorderedList");
        }}
      >
        <List size={15} />
      </button>
    </div>
  );
}

function LibraryPage({
  lectures,
  onOpenLecture,
  onCapture,
  onChange,
  toast,
}: {
  lectures: Lecture[];
  onOpenLecture: (lectureId: string) => void;
  onCapture: () => void;
  onChange: (lectures: Lecture[]) => void;
  toast: (toast: Toast) => void;
}) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("all");
  const [sort, setSort] = useState("date");
  const [openSubject, setOpenSubject] = useState<string | null>(null);
  const active = lectures.filter((lecture) => !lecture.deleted);
  const visible = active
    .filter(
      (lecture) =>
        (filter === "all" || lecture.subjectId === filter) &&
        (!openSubject || lecture.subjectId === openSubject),
    )
    .filter((lecture) =>
      `${lecture.title} ${lecture.instructor}`.toLowerCase().includes(query.toLowerCase()),
    )
    .sort((a, b) =>
      sort === "title"
        ? a.title.localeCompare(b.title)
        : sort === "subject"
          ? a.subjectId.localeCompare(b.subjectId)
          : sort === "instructor"
            ? a.instructor.localeCompare(b.instructor)
            : b.date.localeCompare(a.date),
    );

  const rename = (lecture: Lecture) => {
    const title = window.prompt("Rename lecture", lecture.title);
    if (title?.trim())
      onChange(
        lectures.map((item) => (item.id === lecture.id ? { ...item, title: title.trim() } : item)),
      );
  };
  const move = (lecture: Lecture) => {
    const next = window.prompt(
      "Move to subject code: IT 314, IT 321, or CS 311",
      subjects.find((item) => item.id === lecture.subjectId)?.code,
    );
    const subject = subjects.find((item) => item.code.toLowerCase() === next?.toLowerCase());
    if (subject) {
      onChange(
        lectures.map((item) =>
          item.id === lecture.id ? { ...item, subjectId: subject.id } : item,
        ),
      );
      toast({ message: `Lecture moved to ${subject.code}.` });
    }
  };
  const remove = (lecture: Lecture) => {
    if (!window.confirm(`Delete “${lecture.title}”? You can undo this action.`)) return;
    onChange(lectures.map((item) => (item.id === lecture.id ? { ...item, deleted: true } : item)));
    toast({
      message: "Lecture deleted.",
      action: "Undo",
      onAction: () =>
        onChange(
          lectures.map((item) => (item.id === lecture.id ? { ...item, deleted: false } : item)),
        ),
    });
  };

  return (
    <div>
      <section className="page-heading split-heading">
        <div>
          <div className="eyebrow">Your local study space</div>
          <h1>My Lecture Library</h1>
          <p>
            {active.length} lectures across {subjects.length} subjects — all stored on this device.
          </p>
        </div>
        <Button icon={Plus} onClick={onCapture}>
          New Capture
        </Button>
      </section>
      <div className="library-tools">
        <label className="search-box">
          <Search size={18} />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search lecture titles or instructors…"
          />
          <kbd>⌘ K</kbd>
        </label>
        <select
          value={filter}
          onChange={(e) => {
            setFilter(e.target.value);
            setOpenSubject(null);
          }}
          aria-label="Filter by subject"
        >
          <option value="all">All subjects</option>
          {subjects.map((subject) => (
            <option value={subject.id} key={subject.id}>
              {subject.code}
            </option>
          ))}
        </select>
        <select value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort lectures">
          <option value="date">Newest first</option>
          <option value="title">Title A–Z</option>
          <option value="subject">Subject</option>
          <option value="instructor">Instructor</option>
        </select>
      </div>
      {!openSubject && !query && filter === "all" && (
        <>
          <div className="section-title">
            <div>
              <h2>Subject folders</h2>
              <p>Choose a subject to focus your library.</p>
            </div>
          </div>
          <div className="subject-grid">
            {subjects.map((subject) => {
              const subjectLectures = active.filter((lecture) => lecture.subjectId === subject.id);
              return (
                <button
                  className="subject-card"
                  key={subject.id}
                  style={
                    { "--subject": subject.color, "--subject-soft": subject.soft } as CSSProperties
                  }
                  onClick={() => setOpenSubject(subject.id)}
                >
                  <span className="subject-folder">
                    <Folder size={24} fill="currentColor" />
                  </span>
                  <span className="subject-count">{subjectLectures.length} lectures</span>
                  <strong>{subject.code}</strong>
                  <p>{subject.name}</p>
                  <span className="subject-link">
                    Open subject <ArrowRight size={15} />
                  </span>
                </button>
              );
            })}
          </div>
        </>
      )}
      <div className="section-title recent-title">
        <div>
          {openSubject && (
            <button className="back-link" onClick={() => setOpenSubject(null)}>
              <ArrowLeft size={15} /> All subjects
            </button>
          )}
          <h2>
            {openSubject
              ? `${subjects.find((item) => item.id === openSubject)?.code} Lectures`
              : "Recent Lectures"}
          </h2>
          <p>
            {visible.length} matching lecture{visible.length === 1 ? "" : "s"}
          </p>
        </div>
      </div>
      {visible.length ? (
        <div className="lecture-list">
          {visible.map((lecture) => {
            const subject = subjects.find((item) => item.id === lecture.subjectId)!;
            return (
              <article className="lecture-row" key={lecture.id}>
                <div
                  className="lecture-cover"
                  style={
                    { "--subject": subject.color, "--subject-soft": subject.soft } as CSSProperties
                  }
                >
                  <FileText size={24} />
                  <span>{subject.code}</span>
                </div>
                <button className="lecture-main" onClick={() => onOpenLecture(lecture.id)}>
                  <strong>{lecture.title}</strong>
                  <span>
                    {subject.code} <i>•</i> {lecture.instructor}
                  </span>
                </button>
                <div className="lecture-meta">
                  <span>{formatDate(lecture.date)}</span>
                  <small>
                    {lecture.duration} · {lecture.slideCount} slides
                  </small>
                </div>
                <details className="row-menu">
                  <summary aria-label={`Actions for ${lecture.title}`}>
                    <MoreHorizontal size={19} />
                  </summary>
                  <div>
                    <button onClick={() => onOpenLecture(lecture.id)}>
                      <ExternalLink size={15} /> Open lecture
                    </button>
                    <button onClick={() => rename(lecture)}>
                      <Edit3 size={15} /> Rename
                    </button>
                    <button onClick={() => move(lecture)}>
                      <Folder size={15} /> Move subject
                    </button>
                    <button className="danger-text" onClick={() => remove(lecture)}>
                      <Trash2 size={15} /> Delete
                    </button>
                  </div>
                </details>
              </article>
            );
          })}
        </div>
      ) : (
        <EmptyState
          title={query ? "No lectures match your search" : "This folder is empty"}
          text={
            query
              ? "Try a shorter title, instructor name, or clear your filters."
              : "Move a lecture here or start a new capture."
          }
          action={
            <Button
              variant="secondary"
              onClick={() => {
                setQuery("");
                setFilter("all");
                setOpenSubject(null);
              }}
            >
              Clear filters
            </Button>
          }
        />
      )}
    </div>
  );
}

function SearchPage({
  lectures,
  bookmarks,
  onOpen,
}: {
  lectures: Lecture[];
  bookmarks: BookmarkType[];
  onOpen: (lectureId: string, slideId?: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [mode, setMode] = useState<"keyword" | "smart">("keyword");
  const [subject, setSubject] = useState("all");
  const [instructor, setInstructor] = useState("all");
  const [bookmarkedOnly, setBookmarkedOnly] = useState(false);
  const [sort, setSort] = useState("relevance");
  const smartTerms: Record<string, string[]> = {
    cache: ["cache", "freshness", "invalidating"],
    privacy: ["local", "device", "cloud", "privacy"],
    usability: ["heuristics", "interface", "user control"],
    security: ["authentication", "authorization", "trust"],
  };
  const terms =
    mode === "smart"
      ? Array.from(
          new Set([
            query,
            ...(Object.entries(smartTerms).find(([key]) =>
              query.toLowerCase().includes(key),
            )?.[1] || []),
          ]),
        ).filter(Boolean)
      : query.trim().split(/\s+/).filter(Boolean);
  const results = lectures
    .flatMap((lecture) =>
      lecture.slides.map((slide) => ({
        lecture,
        slide,
        haystack: `${slide.title} ${slide.transcript.map((item) => item.text).join(" ")} ${stripHtml(slide.polished)}`,
      })),
    )
    .filter(
      ({ lecture, slide, haystack }) =>
        (!query || terms.some((term) => haystack.toLowerCase().includes(term.toLowerCase()))) &&
        (subject === "all" || lecture.subjectId === subject) &&
        (instructor === "all" || lecture.instructor === instructor) &&
        (!bookmarkedOnly ||
          bookmarks.some((item) => item.lectureId === lecture.id && item.slideId === slide.id)),
    )
    .sort((a, b) =>
      sort === "date"
        ? b.lecture.date.localeCompare(a.lecture.date)
        : a.slide.number - b.slide.number,
    );
  const clear = () => {
    setQuery("");
    setSubject("all");
    setInstructor("all");
    setBookmarkedOnly(false);
  };

  return (
    <div>
      <section className="page-heading">
        <div className="eyebrow">Across your local library</div>
        <h1>Search Notes</h1>
        <p>
          Find source passages, not generated answers. Results open at the exact lecture moment.
        </p>
      </section>
      <div className="search-hero card">
        <label className="search-box search-box-large">
          <Search size={20} />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Try “cache”, “user control”, or “authentication”…"
          />
          {query && (
            <button onClick={() => setQuery("")} aria-label="Clear search">
              <X size={17} />
            </button>
          )}
        </label>
        <div className="search-mode">
          <button className={mode === "keyword" ? "active" : ""} onClick={() => setMode("keyword")}>
            <Search size={15} /> Keyword Search
          </button>
          <button className={mode === "smart" ? "active" : ""} onClick={() => setMode("smart")}>
            <Sparkles size={15} /> Smart Search <Badge tone="violet">Simulated</Badge>
          </button>
        </div>
        {mode === "smart" && (
          <p className="simulation-note">
            <Info size={15} /> Uses deterministic concept matching in this prototype; no local model
            is running.
          </p>
        )}
      </div>
      <div className="filter-bar">
        <select value={subject} onChange={(e) => setSubject(e.target.value)}>
          <option value="all">All subjects</option>
          {subjects.map((item) => (
            <option value={item.id} key={item.id}>
              {item.code}
            </option>
          ))}
        </select>
        <select value={instructor} onChange={(e) => setInstructor(e.target.value)}>
          <option value="all">All instructors</option>
          {Array.from(new Set(lectures.map((item) => item.instructor))).map((item) => (
            <option key={item}>{item}</option>
          ))}
        </select>
        <label className="checkbox-filter">
          <input
            type="checkbox"
            checked={bookmarkedOnly}
            onChange={(e) => setBookmarkedOnly(e.target.checked)}
          />{" "}
          Bookmarked only
        </label>
        <select value={sort} onChange={(e) => setSort(e.target.value)}>
          <option value="relevance">Most relevant</option>
          <option value="date">Newest lecture</option>
        </select>
        <button className="clear-link" onClick={clear}>
          Clear filters
        </button>
      </div>
      <div className="results-head">
        <span>
          <strong>{query ? results.length : "All"}</strong>{" "}
          {query ? "matching passages" : "searchable passages"}
        </span>
        {query && <span>for “{query}”</span>}
      </div>
      {results.length ? (
        <div className="search-results">
          {results.slice(0, query ? 30 : 8).map(({ lecture, slide }) => {
            const subjectData = subjects.find((item) => item.id === lecture.subjectId)!;
            return (
              <article className="result-card card" key={`${lecture.id}-${slide.id}`}>
                <div className="result-thumb">
                  <SlideArtwork slide={slide} compact />
                  <span>
                    <Play size={12} fill="currentColor" /> {slide.time}
                  </span>
                </div>
                <div className="result-copy">
                  <div>
                    <Badge tone="violet">{subjectData.code}</Badge>
                    <span className="result-slide">Slide {slide.number}</span>
                  </div>
                  <h3>{slide.title}</h3>
                  <p className="result-lecture">
                    {lecture.title} <span>•</span> {lecture.instructor}
                  </p>
                  <p>{highlight(slide.transcript[0]?.text || stripHtml(slide.polished), terms)}</p>
                </div>
                <Button variant="secondary" onClick={() => onOpen(lecture.id, slide.id)}>
                  Open moment <ArrowRight size={15} />
                </Button>
              </article>
            );
          })}
        </div>
      ) : (
        <EmptyState
          title="No source passages found"
          text="Try a broader keyword, another subject, or clear bookmarked-only."
          action={
            <Button variant="secondary" onClick={clear}>
              Clear filters
            </Button>
          }
        />
      )}
    </div>
  );
}

function stripHtml(value: string) {
  return value.replace(/<[^>]*>/g, " ");
}

function highlight(text: string, terms: string[]) {
  if (!terms.length) return text;
  const pattern = new RegExp(
    `(${terms.map((term) => term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`,
    "gi",
  );
  return text
    .split(pattern)
    .map((part, index) =>
      terms.some((term) => part.toLowerCase() === term.toLowerCase()) ? (
        <mark key={index}>{part}</mark>
      ) : (
        part
      ),
    );
}

function BookmarksPage({
  lectures,
  bookmarks,
  onOpen,
  onRemove,
}: {
  lectures: Lecture[];
  bookmarks: BookmarkType[];
  onOpen: (lectureId: string, slideId?: string) => void;
  onRemove: (bookmark: BookmarkType) => void;
}) {
  const [filter, setFilter] = useState("All");
  const filtered = bookmarks.filter((bookmark) => filter === "All" || bookmark.category === filter);
  const grouped = lectures
    .map((lecture) => ({
      lecture,
      items: filtered.filter((item) => item.lectureId === lecture.id),
    }))
    .filter((group) => group.items.length);
  return (
    <div>
      <section className="page-heading split-heading">
        <div>
          <div className="eyebrow">Important lecture moments</div>
          <h1>Bookmarks</h1>
          <p>{bookmarks.length} saved moments across your local library.</p>
        </div>
        <Badge tone="violet">
          <Bookmark size={13} /> {filtered.length} shown
        </Badge>
      </section>
      <div className="pill-filters">
        {["All", "Exam Tips", "Definitions", "Questions"].map((item) => (
          <button
            key={item}
            className={filter === item ? "active" : ""}
            onClick={() => setFilter(item)}
          >
            {item}
            {item === "All" && <span>{bookmarks.length}</span>}
          </button>
        ))}
      </div>
      {grouped.length ? (
        grouped.map(({ lecture, items }) => (
          <section className="bookmark-group" key={lecture.id}>
            <div className="group-title">
              <div>
                <span>{subjects.find((item) => item.id === lecture.subjectId)?.code}</span>
                <h2>{lecture.title}</h2>
              </div>
              <small>
                {items.length} saved moment{items.length === 1 ? "" : "s"}
              </small>
            </div>
            <div className="bookmark-list">
              {items.map((bookmark) => {
                const slide =
                  lecture.slides.find((item) => item.id === bookmark.slideId) || lecture.slides[0];
                return (
                  <article className="bookmark-card card" key={bookmark.id}>
                    <div className="bookmark-thumb">
                      <SlideArtwork slide={slide} compact />
                    </div>
                    <div className="bookmark-copy">
                      <div>
                        <Badge
                          tone={
                            bookmark.category === "Exam Tips"
                              ? "yellow"
                              : bookmark.category === "Questions"
                                ? "blue"
                                : "teal"
                          }
                        >
                          {bookmark.category}
                        </Badge>
                        <span>
                          {formatDate(lecture.date)} · {bookmark.timestamp} · Slide {slide.number}
                        </span>
                      </div>
                      <h3>{bookmark.title}</h3>
                      <p>“{bookmark.excerpt}”</p>
                    </div>
                    <div className="bookmark-actions">
                      <Button variant="secondary" onClick={() => onOpen(lecture.id, slide.id)}>
                        Open Moment
                      </Button>
                      <button
                        className="icon-btn"
                        onClick={() => onRemove(bookmark)}
                        aria-label="Remove bookmark"
                      >
                        <Trash2 size={17} />
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          </section>
        ))
      ) : (
        <EmptyState
          icon={Bookmark}
          title="No bookmarks in this category"
          text="Save an important moment from Lecture Review, or choose another filter."
        />
      )}
    </div>
  );
}

function GettingStarted({ onStart, onComplete }: { onStart: () => void; onComplete: () => void }) {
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
      "Confirm instructor permission",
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
            <span className="section-kicker">Four simple steps</span>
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
          <span className="section-kicker">Before you begin</span>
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

function CaptureFlow({
  stage,
  setStage,
  onComplete,
  onBookmark,
}: {
  stage: CaptureStage;
  setStage: (stage: CaptureStage) => void;
  onComplete: () => void;
  onBookmark: () => void;
}) {
  const [consent, setConsent] = useState(false);
  const [popupState, setPopupState] = useState<"ready" | "captions" | "processing">("ready");
  const [paused, setPaused] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [bookmarkCount, setBookmarkCount] = useState(0);
  const [processStep, setProcessStep] = useState(0);
  const [processError, setProcessError] = useState(false);

  useEffect(() => {
    if (stage !== "active" || paused) return;
    const timer = window.setInterval(() => setSeconds((value) => value + 1), 1000);
    return () => window.clearInterval(timer);
  }, [stage, paused]);

  useEffect(() => {
    if (stage !== "processing" || processError) return;
    const timer = window.setInterval(() => setProcessStep((step) => Math.min(5, step + 1)), 850);
    return () => window.clearInterval(timer);
  }, [stage, processError]);

  if (stage === "popup") {
    return (
      <Modal onClose={() => setStage("closed")} width="430px">
        <div className="extension-popup">
          <div className="extension-head">
            <Logo />
            <Badge tone="blue">Simulated integration</Badge>
          </div>
          <div className="lecture-now">
            <span className="meet-icon">
              <MonitorPlay size={20} />
            </span>
            <div>
              <small>Current meeting</small>
              <strong>IT 314 — Web Systems</strong>
              <p>Client–Server Architecture</p>
            </div>
          </div>
          <div className="state-tabs">
            {(["ready", "captions", "processing"] as const).map((item) => (
              <button
                key={item}
                className={popupState === item ? "active" : ""}
                onClick={() => setPopupState(item)}
              >
                {item === "ready" ? "Ready" : item === "captions" ? "No captions" : "Weak device"}
              </button>
            ))}
          </div>
          {popupState === "ready" ? (
            <div className="status-stack">
              <StatusRow
                icon={CheckCircle2}
                label="Google Meet connected"
                value="Simulated"
                tone="teal"
              />
              <StatusRow
                icon={MessageSquareText}
                label="Captions detected"
                value="Available"
                tone="teal"
              />
              <StatusRow icon={Folder} label="Suggested subject" value="IT 314" tone="violet" />
              <StatusRow icon={Laptop} label="Local processing" value="Ready" tone="teal" />
            </div>
          ) : popupState === "captions" ? (
            <div className="popup-warning">
              <AlertCircle size={22} />
              <div>
                <strong>Meet captions are unavailable</strong>
                <p>
                  Turn on captions in Meet. A proposed local audio fallback may be affected by noise
                  and is not active in this prototype.
                </p>
              </div>
            </div>
          ) : (
            <div className="popup-warning">
              <Laptop size={22} />
              <div>
                <strong>Local polishing may be slow</strong>
                <p>
                  This device may not support the proposed WebGPU model. Capture can continue and
                  raw captions will stay available.
                </p>
              </div>
            </div>
          )}
          <div className="popup-privacy">
            <ShieldCheck size={18} />
            <span>
              <strong>Private by design</strong>
              <small>No bot joins. Data remains in this browser.</small>
            </span>
          </div>
          <Button
            className="full-btn"
            icon={Play}
            disabled={popupState === "captions"}
            onClick={() => setStage("consent")}
          >
            Start Lecture Capture
          </Button>
          <Button
            className="full-btn"
            variant="ghost"
            icon={LayoutDashboard}
            onClick={() => setStage("closed")}
          >
            Open Dashboard
          </Button>
        </div>
      </Modal>
    );
  }

  if (stage === "consent") {
    return (
      <Modal onClose={() => setStage("popup")}>
        <div className="consent-modal">
          <span className="modal-icon">
            <ShieldCheck size={24} />
          </span>
          <Badge tone="yellow">Required each session</Badge>
          <h2>Before you start capturing</h2>
          <p>
            Make sure your instructor has allowed capture for personal study. JotDown can remind
            you, but cannot independently verify permission.
          </p>
          <ul>
            <li>
              <Check size={15} /> Lecture slides and spoken caption content may be captured.
            </li>
            <li>
              <Check size={15} /> Original transcript data is stored locally.
            </li>
            <li>
              <Check size={15} /> JotDown does not join as a meeting bot.
            </li>
          </ul>
          <label className="consent-check">
            <input
              type="checkbox"
              checked={consent}
              onChange={(e) => setConsent(e.target.checked)}
            />
            <span>
              <strong>The instructor has allowed capture for personal study.</strong>
              <small>I understand my school’s policies still apply.</small>
            </span>
          </label>
          <div className="modal-actions">
            <Button variant="ghost" onClick={() => setStage("popup")}>
              Cancel
            </Button>
            <Button
              variant="secondary"
              icon={Copy}
              onClick={async () => {
                await navigator.clipboard?.writeText(
                  "Hello, may I use JotDown to capture lecture slides and captions for my personal study notes? The data stays on my device and will not be shared.",
                );
              }}
            >
              Copy Permission Request
            </Button>
            <Button disabled={!consent} onClick={() => setStage("active")}>
              Start Capture
            </Button>
          </div>
        </div>
      </Modal>
    );
  }

  if (stage === "active") {
    const slideCount = paused
      ? Math.max(1, Math.floor(seconds / 7) + 1)
      : Math.max(1, Math.floor(seconds / 7) + 1);
    return (
      <div className="capture-overlay">
        <div className="meet-simulation">
          <div className="meet-top">
            <span>IT 314 — Web Systems & Technologies</span>
            <Badge tone="blue">Simulated Google Meet</Badge>
          </div>
          <div className="meeting-stage">
            <div className="presented-slide">
              <p>LECTURE 4</p>
              <h2>Request / Response Cycle</h2>
              <div>
                <span>CLIENT</span>
                <MoveRight size={38} />
                <span>SERVER</span>
              </div>
              <small>Engr. R. Santos is presenting</small>
            </div>
          </div>
          <div className="meet-caption">
            Engr. R. Santos: “The browser sends a request, the server processes it, then returns a
            response…”
          </div>
          <div className="meet-controls">
            <i />
            <i />
            <button>
              <Square size={18} />
            </button>
            <i />
            <i />
          </div>
        </div>
        <div className="capture-panel">
          <div className="capture-active-head">
            <div>
              <i className={cx("pulse-dot", paused && "paused-dot")} />
              <span>
                <strong>{paused ? "JotDown Paused" : "JotDown Active"}</strong>
                <small>Visible capture indicator</small>
              </span>
            </div>
            <Badge tone="blue">Simulation</Badge>
          </div>
          <div className="capture-stats">
            <span>
              <Clock3 size={17} />
              <b>{formatTimer(seconds)}</b>
              <small>Elapsed</small>
            </span>
            <span>
              <LayoutDashboard size={17} />
              <b>{slideCount}</b>
              <small>Slides</small>
            </span>
            <span>
              <Bookmark size={17} />
              <b>{bookmarkCount}</b>
              <small>Bookmarks</small>
            </span>
          </div>
          {paused && (
            <div className="paused-banner">
              <Pause size={16} />
              <span>
                <strong>Capture is paused</strong> New slides and captions are not being saved.
              </span>
            </div>
          )}
          <div className="capture-actions">
            <Button
              variant="secondary"
              icon={paused ? Play : Pause}
              onClick={() => setPaused(!paused)}
            >
              {paused ? "Resume" : "Pause"}
            </Button>
            <Button
              variant="secondary"
              icon={Bookmark}
              disabled={paused}
              onClick={() => {
                setBookmarkCount((value) => value + 1);
                onBookmark();
              }}
            >
              Bookmark Moment
            </Button>
            <Button variant="danger" icon={Square} onClick={() => setStage("processing")}>
              Stop & Review
            </Button>
          </div>
          <div className="detection-card">
            <div>
              <strong>Slide detection timeline</strong>
              <Badge tone="violet">Simulated</Badge>
            </div>
            <p>Sample every 2.5s · 32×32 grayscale · &gt;12% change · persistent ≥3s</p>
            <ul>
              <li>
                <CheckCircle2 />{" "}
                <span>
                  <b>00:05 Confirmed transition</b> New slide persisted for 3.2s
                </span>
              </li>
              <li>
                <Eye />{" "}
                <span>
                  <b>00:13 Transient ignored</b> Cursor overlay lasted 1.1s
                </span>
              </li>
              <li>
                <Clock3 />{" "}
                <span>
                  <b>00:20 Capture delayed</b> Unstable Meet frames
                </span>
              </li>
              {paused && (
                <li>
                  <Pause />
                  <span>
                    <b>{formatTimer(seconds)} Capture paused</b> Detection suspended
                  </span>
                </li>
              )}
            </ul>
          </div>
        </div>
      </div>
    );
  }

  const steps = [
    "Finalizing slide snapshots",
    "Aligning transcript timestamps",
    "Preparing slide-linked notes",
    "Simulating on-device note polishing",
    "Saving lecture locally",
  ];
  return (
    <Modal width="700px">
      <div className="processing-modal">
        <span className={cx("processing-orb", processStep >= 5 && "processing-done")}>
          {processStep >= 5 ? <Check size={28} /> : <Sparkles size={27} />}
        </span>
        <Badge tone="violet">Transparent simulation</Badge>
        <h2>
          {processStep >= 5
            ? "Your lecture is ready"
            : processError
              ? "Processing paused"
              : "Preparing your lecture"}
        </h2>
        <p>
          {processStep >= 5
            ? "Slides, transcripts, and notes were added to the shared local dataset."
            : "No transcription or language model is actually running in this prototype."}
        </p>
        {processError ? (
          <div className="processing-error">
            <AlertCircle size={21} />
            <span>
              <strong>Simulated local model unavailable</strong>
              <p>
                Keep the raw Meet captions and continue without polished notes, or retry the
                simulated workflow.
              </p>
            </span>
          </div>
        ) : (
          <div className="process-steps">
            {steps.map((item, index) => (
              <div
                className={cx(index < processStep && "done", index === processStep && "current")}
                key={item}
              >
                <span>{index < processStep ? <Check size={14} /> : index + 1}</span>
                <p>
                  {item}
                  <small>
                    {index === 3
                      ? "Proposed: SmolLM2-360M or Qwen2.5-0.5B via Transformers.js"
                      : index === 1
                        ? "Primary source: Google Meet live captions"
                        : index === 0
                          ? "Predefined transitions; no real frame analysis"
                          : ""}
                  </small>
                </p>
                {index === processStep && processStep < 5 && <i />}
              </div>
            ))}
          </div>
        )}
        <div className="architecture-note">
          <Info size={16} />
          <p>
            <strong>Proposed fallback:</strong> Whisper-Tiny via WebGPU/WASM. Background noise, weak
            devices, and technical Taglish may reduce quality and require manual correction.
          </p>
        </div>
        <div className="modal-actions">
          {processStep < 5 && !processError && (
            <Button variant="ghost" onClick={() => setProcessError(true)}>
              Simulate error
            </Button>
          )}
          {processError && (
            <Button
              variant="secondary"
              onClick={() => {
                setProcessError(false);
                setProcessStep(2);
              }}
            >
              Retry simulation
            </Button>
          )}
          {processStep >= 5 && (
            <Button icon={BookOpen} onClick={onComplete}>
              Open Lecture Review
            </Button>
          )}
        </div>
      </div>
    </Modal>
  );
}

function StatusRow({
  icon: Icon,
  label,
  value,
  tone,
}: {
  icon: typeof Check;
  label: string;
  value: string;
  tone: "teal" | "violet";
}) {
  return (
    <div className="status-row">
      <span className={`status-icon ${tone}`}>
        <Icon size={17} />
      </span>
      <strong>{label}</strong>
      <Badge tone={tone}>{value}</Badge>
    </div>
  );
}

function formatTimer(seconds: number) {
  return `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
}

function PrivacyPage({
  lectures,
  bookmarks,
  appearance,
  onRestore,
  onChange,
  toast,
}: {
  lectures: Lecture[];
  bookmarks: BookmarkType[];
  appearance: Appearance;
  onRestore: (data: StoredState) => void;
  onChange: (lectures: Lecture[]) => void;
  toast: (toast: Toast) => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const active = lectures.filter((item) => !item.deleted);
  const slideTotal = active.reduce((sum, lecture) => sum + lecture.slideCount, 0);
  const [selected, setSelected] = useState<string[]>([]);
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
        `# ${lecture.title}\n\n${lecture.instructor} · ${formatDate(lecture.date)}\n\n${lecture.slides.map((slide) => `## Slide ${slide.number}: ${slide.title}\n\n${stripHtml(slide.polished)}\n\n> ${slide.transcript.map((item) => item.text).join(" ")}`).join("\n\n")}`,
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
    <div>
      <section className="page-heading">
        <div className="eyebrow">Your data, your device</div>
        <h1>Privacy & Storage</h1>
        <p>Review what is stored locally, create backups, and control every lecture record.</p>
      </section>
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
              <span className="section-kicker">Illustrative estimate</span>
              <h2>Storage Overview</h2>
            </div>
            <HardDrive size={22} />
          </div>
          <div className="storage-number">
            <strong>184.6</strong>
            <span>MB estimated</span>
          </div>
          <div className="storage-bar">
            <i style={{ width: "23%" }} />
          </div>
          <p>Prototype capacity estimate only — not a real browser quota.</p>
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
        <section className="card permission-card">
          <div className="card-head">
            <div>
              <span className="section-kicker">Capture settings</span>
              <h2>Permissions & Capture</h2>
            </div>
            <Settings2 size={22} />
          </div>
          <label>
            Caption source preference
            <select defaultValue="meet">
              <option value="meet">Google Meet live captions</option>
              <option value="local">Proposed local fallback</option>
            </select>
          </label>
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
              JotDown cannot independently verify instructor permission. The local fallback is
              proposed and simulated.
            </p>
          </div>
        </section>
      </div>
      <section className="card data-controls">
        <div className="card-head">
          <div>
            <span className="section-kicker">Portable by default</span>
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
            onClick={() =>
              download(
                "jotdown-backup.json",
                "application/json",
                JSON.stringify(
                  { lectures, bookmarks, appearance, onboardingComplete: true },
                  null,
                  2,
                ),
              )
            }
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
            <span className="section-kicker">Data controls</span>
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
      <div className="single-device-note">
        <CloudOff size={22} />
        <div>
          <strong>Single-device storage</strong>
          <p>
            Browser data clearing may remove saved lectures. JotDown does not automatically sync, so
            create backups regularly.
          </p>
        </div>
      </div>
    </div>
  );
}

const presets: Record<string, Appearance> = {
  Default: defaultAppearance,
  "Reader Friendly": { ...defaultAppearance, size: 18, line: 1.8, paragraph: 20 },
  "Exam Focus": {
    ...defaultAppearance,
    size: 14,
    accent: "Yellow",
    boldTerms: true,
    examTips: true,
    background: "Warm Paper",
  },
  "High Contrast": {
    ...defaultAppearance,
    size: 18,
    line: 1.6,
    text: "Navy",
    background: "High Contrast",
    boldTerms: true,
  },
};

function CustomizePage({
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
  const [tab, setTab] = useState<"polished" | "raw" | "personal">("polished");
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
  return (
    <div>
      <section className="page-heading split-heading">
        <div>
          <div className="eyebrow">Reading preferences</div>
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
              <span className="section-kicker">Reading & appearance</span>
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
              <select
                value={draft.font}
                onChange={(e) => set("font", e.target.value as Appearance["font"])}
              >
                {["Inter", "Arial", "Open Sans", "Georgia"].map((item) => (
                  <option key={item}>{item}</option>
                ))}
              </select>
            </ControlGroup>
            <ControlGroup title="Line Spacing">
              <select
                value={draft.line}
                onChange={(e) => set("line", Number(e.target.value) as Appearance["line"])}
              >
                {[1.2, 1.4, 1.6, 1.8].map((item) => (
                  <option key={item}>{item}</option>
                ))}
              </select>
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
              <span className="section-kicker">Updates immediately</span>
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
              <small>Client–Server Architecture · Engr. R. Santos</small>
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
                    <strong>Engr. R. Santos:</strong> “For the exam, I may give you an interaction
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

function SunContrast() {
  return <Eye />;
}

function ControlGroup({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <div className="control-group">
      <div className="control-title">
        <strong>{title}</strong>
        {description && <span>{description}</span>}
      </div>
      {children}
    </div>
  );
}

const swatchColors: Record<string, string> = {
  Navy: "#14153F",
  "Dark Gray": "#343642",
  Violet: "#6247F5",
  Teal: "#0F766E",
  Blue: "#2775E7",
  Green: "#18885E",
  Yellow: "#F2C84B",
};

function Swatches({
  values,
  selected,
  onSelect,
}: {
  values: string[];
  selected: string;
  onSelect: (value: string) => void;
}) {
  return (
    <div className="swatches">
      {values.map((value) => (
        <button
          key={value}
          title={value}
          aria-label={value}
          className={selected === value ? "active" : ""}
          style={{ background: swatchColors[value] }}
          onClick={() => onSelect(value)}
        >
          {selected === value && (
            <Check size={13} color={value === "Yellow" ? "#14153F" : "white"} />
          )}
        </button>
      ))}
    </div>
  );
}

function appearanceStyle(appearance: Appearance): CSSProperties {
  const text = { Navy: "#14153F", "Dark Gray": "#343642", Violet: "#4331A8", Teal: "#0B625C" }[
    appearance.text
  ];
  const accent = { Violet: "#6247F5", Blue: "#1E64C8", Green: "#137A54", Yellow: "#A26A00" }[
    appearance.accent
  ];
  const background = {
    "Default Light": "#FFFFFF",
    "Warm Paper": "#FFFDF4",
    "High Contrast": "#FFFFFF",
    "Dark Mode": "#191A36",
  }[appearance.background];
  return {
    "--note-size": `${appearance.size}px`,
    "--note-line": appearance.line,
    "--paragraph-gap": `${appearance.paragraph}px`,
    "--note-text": appearance.background === "Dark Mode" ? "#F7F7FC" : text,
    "--note-accent": appearance.background === "Dark Mode" ? "#A99AFB" : accent,
    "--note-bg": background,
    "--note-weight": appearance.boldTerms ? 750 : 600,
    fontFamily: appearance.font,
  } as CSSProperties;
}

export default App;
