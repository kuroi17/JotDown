import { Headphones } from "lucide-react";
import ListenMode from "../components/ListenMode";
import BackButton from "../components/BackButton";
import AnnotationEditor from "../components/AnnotationEditor";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import {
  appearanceStyle,
  Badge,
  Button,
  CustomSelect,
  cx,
  EmptyState,
  formatDate,
  SlideArtwork,
  type Toast,
} from "../components/DashboardPrimitives";
import DeleteConfirmation, { ConfirmationDialog } from "../components/DeleteConfirmation";
import {
  Bell,
  Bookmark,
  BookmarkCheck,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Download,
  Edit3,
  FileDown,
  FileText,
  MessageSquareText,
  MonitorPlay,
  SlidersHorizontal,
  Sparkles,
  WandSparkles,
} from "../components/Icons";
import { isReviewBookmark, type Appearance, type Bookmark as BookmarkType, type Lecture, type Slide } from "../data";
import { annotationReviewTarget, lectureAnnotations, type AnnotationKind, type HighlightSelection, type SavedAnnotation } from "../lectureAnnotations";
import { getLectureAudioSlideIds, type LocalAiModelId } from "../db/jotdownDb";
import {
  downloadLectureMarkdown,
  printLecturePdf,
  type ExportMode,
} from "./lectureExport";
import { AppearanceDrawer, EditableNote, StudyNotesEditor } from "./ReviewWidgets";
import { SavedLectureAnnotations } from "./ReviewAnnotations";
import { ReviewTranscript, type RawTranscriptTarget } from "./ReviewTranscript";
import { TranscriptHighlighter } from "./TranscriptHighlighter";
import { useLecturePolishing } from "./useLecturePolishing";

export type SlideEdits = Partial<Pick<Slide, "polished">>;

export type ReviewTarget =
  | ({ tab: "raw" } & RawTranscriptTarget)
  | { tab: "polished"; annotationKey?: string }
  | { tab: "personal"; quickNoteId?: string };

const notesTabs = [
  { id: "study", label: "Study Notes" },
  { id: "note", label: "Quick Notes" },
  { id: "bookmark", label: "Bookmarks" },
] as const;

export function ReviewPage({
  lecture,
  visible,
  backDestination,
  onBack,
  initialSlideId,
  searchTarget,
  bookmarks,
  appearance,
  liveStatus,
  aiModel,
  autoFinish,
  onAutoFinishConsumed,
  onSlideChange,
  onUpdateSlide,
  onSaveStudyNote,
  onUpdateQuickNote,
  onSaveHighlight,
  onBookmark,
  onSaveBookmarkNote,
  onRemoveBookmark,
  onApplyAppearance,
  toast,
}: {
  lecture: Lecture;
  visible: boolean;
  backDestination: string;
  onBack: () => void;
  initialSlideId?: string;
  searchTarget?: ReviewTarget;
  bookmarks: BookmarkType[];
  appearance: Appearance;
  liveStatus: "active" | "paused" | null;
  aiModel: LocalAiModelId;
  autoFinish: boolean;
  onAutoFinishConsumed: () => void;
  onSlideChange: (id: string, target?: ReviewTarget) => void;
  onUpdateSlide: (id: string, fields: SlideEdits) => void;
  onSaveStudyNote: (slideId: string, html: string, showAfterSave?: boolean) => Promise<boolean>;
  onUpdateQuickNote: (slide: Slide, noteId: string, text: string | null) => Promise<boolean>;
  onSaveHighlight: (slide: Slide, kind: AnnotationKind, selection: HighlightSelection, text: string, id: string) => Promise<boolean>;
  onBookmark: (slide: Slide) => void;
  onSaveBookmarkNote: (id: string, text: string) => Promise<boolean>;
  onRemoveBookmark: (bookmark: BookmarkType) => void;
  onApplyAppearance: (appearance: Appearance) => void;
  toast: (toast: Toast) => void;
}) {
  const startIndex = Math.max(
    0,
    lecture.slides.findIndex((slide) => slide.id === initialSlideId),
  );
  const [index, setIndex] = useState(startIndex);
  const [tab, setTab] = useState<ReviewTarget["tab"] | "listen">("raw");
  const [notesTab, setNotesTab] = useState<(typeof notesTabs)[number]["id"]>("study");
  const notesTabId = useId();
  const [saved, setSaved] = useState(true);
  const [appearanceOpen, setAppearanceOpen] = useState(false);
  const [appearanceDraft, setAppearanceDraft] = useState(appearance);
  const [discardAppearance, setDiscardAppearance] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [exportMode, setExportMode] = useState<ExportMode>("both");
  const [audioSlideIds, setAudioSlideIds] = useState<Set<string>>(() => new Set());
  const polishing = useLecturePolishing({
    lecture, aiModel, autoFinish, liveStatus, onAutoFinishConsumed,
    onPolished: () => setSaved(true), toast,
  });
  const exportRef = useRef<HTMLDivElement>(null);
  const thumbStripRef = useRef<HTMLDivElement>(null);
  const notesContentRef = useRef<HTMLDivElement>(null);
  const [personalNoteToDelete, setPersonalNoteToDelete] = useState<{ lectureId: string; slideId: string } | null>(null);
  const [quickNoteToDelete, setQuickNoteToDelete] = useState<{ lectureId: string; slide: Slide; noteId: string } | null>(null);
  const [editingAnnotation, setEditingAnnotation] = useState<{ lectureId: string; annotation: SavedAnnotation } | null>(null);
  const slide = lecture.slides[index] || lecture.slides[0];
  const annotations = useMemo(() => lectureAnnotations(lecture, bookmarks), [lecture, bookmarks]);
  const availableSlides = useMemo(() => new Set(lecture.slides.map(({ id }) => id)), [lecture.slides]);
  const activeTarget = slide?.id === initialSlideId && searchTarget?.tab === tab ? searchTarget : undefined;
  const rawTarget = activeTarget?.tab === "raw" ? activeTarget : undefined;
  const rawTargetAvailable = rawTarget?.annotationKey
    ? annotations.some(({ key, slideId }) => key === rawTarget.annotationKey && slideId === slide?.id)
    : slide?.transcript.some(({ id }) => id === rawTarget?.transcriptId);

  useEffect(() => {
    if (!searchTarget) return;
    setTab(searchTarget.tab);
    if (searchTarget.tab === "personal") setNotesTab(searchTarget.quickNoteId ? "note" : "study");
  }, [searchTarget]);

  useEffect(() => {
    const content = notesContentRef.current;
    if (!content) return;
    if (!activeTarget || (activeTarget.tab === "personal" && notesTab !== (activeTarget.quickNoteId ? "note" : "study"))) {
      if (tab !== "listen") content.scrollTop = 0;
      return;
    }
    const destination = content.querySelector("[data-annotation-target]")
      ?? content.querySelector("[data-search-match]");
    if (!destination) return;
    const viewport = content.getBoundingClientRect();
    const target = destination.getBoundingClientRect();
    if (target.top < viewport.top || target.height >= viewport.height) {
      content.scrollTop += target.top - viewport.top;
    } else if (target.bottom > viewport.bottom) {
      content.scrollTop += target.bottom - viewport.bottom;
    }
  }, [activeTarget, slide?.id, rawTargetAvailable, tab, notesTab]);

  useEffect(() => {
    let active = true;
    getLectureAudioSlideIds(lecture.id)
      .then((ids) => {
        if (active) setAudioSlideIds(new Set(ids));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [lecture.id, lecture.slides.length, liveStatus]);

  const prevSlideCountRef = useRef(lecture.slides.length);
  const prevLectureIdRef = useRef(lecture.id);

  useEffect(() => {
    if (prevLectureIdRef.current !== lecture.id) {
      prevLectureIdRef.current = lecture.id;
      prevSlideCountRef.current = lecture.slides.length;
      const nextIndex = lecture.slides.findIndex((item) => item.id === initialSlideId);
      setIndex(nextIndex >= 0 ? nextIndex : Math.max(0, lecture.slides.length - 1));
      return;
    }

    const prevCount = prevSlideCountRef.current;
    const nextCount = lecture.slides.length;
    prevSlideCountRef.current = nextCount;

    // Smart auto-follow during live capture: if user was viewing the latest slide when a new slide arrived,
    // follow along automatically. If user scrolled back to an earlier slide, preserve their reading position.
    if (liveStatus === "active" && nextCount > prevCount) {
      if (index >= prevCount - 1) {
        const latestIdx = nextCount - 1;
        setIndex(latestIdx);
        onSlideChange(lecture.slides[latestIdx].id);
        return;
      }
    }

    const nextIndex = lecture.slides.findIndex((item) => item.id === initialSlideId);
    if (nextIndex >= 0 && nextIndex !== index) {
      setIndex(nextIndex);
    } else if (index >= nextCount && nextCount > 0) {
      setIndex(nextCount - 1);
    }
  }, [initialSlideId, lecture.id, lecture.slides, liveStatus]);

  useEffect(() => {
    const strip = thumbStripRef.current;
    const activeThumb = strip?.querySelector(".slide-thumb-active");
    if (!strip || !activeThumb) return;
    const thumb = activeThumb.getBoundingClientRect();
    const viewport = strip.getBoundingClientRect();
    strip.scrollBy({ left: thumb.left - viewport.left + (thumb.width - viewport.width) / 2, behavior: "smooth" });
  }, [index, lecture.id]);

  useEffect(() => {
    const onKeyNav = (e: KeyboardEvent) => {
      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
      if (appearanceOpen || personalNoteToDelete || quickNoteToDelete || editingAnnotation) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.closest(".slide-jump, .transcript-highlight-overlay") ||
          target.isContentEditable)
      ) {
        return;
      }
      e.preventDefault();
      const delta = e.key === "ArrowLeft" ? -1 : 1;
      const bounded = Math.max(0, Math.min(lecture.slides.length - 1, index + delta));
      if (bounded !== index) {
        setIndex(bounded);
        onSlideChange(lecture.slides[bounded].id);
      }
    };
    window.addEventListener("keydown", onKeyNav);
    return () => window.removeEventListener("keydown", onKeyNav);
  }, [index, lecture.slides, onSlideChange, appearanceOpen, personalNoteToDelete, quickNoteToDelete, editingAnnotation]);

  useEffect(() => {
    if (!appearanceOpen) setAppearanceDraft(appearance);
  }, [appearance, appearanceOpen]);

  useEffect(() => {
    if (!exportOpen) return;
    const onOutside = (e: MouseEvent) => {
      if (exportRef.current && !exportRef.current.contains(e.target as Node)) {
        setExportOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setExportOpen(false);
    };
    window.addEventListener("mousedown", onOutside);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onOutside);
      window.removeEventListener("keydown", onKey);
    };
  }, [exportOpen]);

  const go = (next: number) => {
    const bounded = Math.max(0, Math.min(lecture.slides.length - 1, next));
    setIndex(bounded);
    onSlideChange(lecture.slides[bounded].id);
  };

  const handleExportMarkdown = (mode: ExportMode = exportMode) => {
    setExportOpen(false);
    downloadLectureMarkdown(lecture, { mode, bookmarks });
    toast({ tone: "success", message: "Exported lecture notes as Markdown (.md)." });
  };

  const handleExportPdf = (mode: ExportMode = exportMode) => {
    setExportOpen(false);
    printLecturePdf(lecture, { mode, bookmarks });
  };

  const liveAppearance = appearanceOpen ? appearanceDraft : appearance;
  const closeAppearance = () => {
    setAppearanceOpen(false);
    setAppearanceDraft(appearance);
    window.setTimeout(() => document.querySelector<HTMLButtonElement>(".appearance-trigger")?.focus(), 0);
  };
  const noteStyle = appearanceStyle(liveAppearance);
  const bookmarked = Boolean(
    slide && bookmarks.some((item) => item.lectureId === lecture.id && item.slideId === slide.id && isReviewBookmark(item)),
  );

  const editPolished = (polished: string) => {
    if (!slide) return;
    onUpdateSlide(slide.id, { polished });
    setSaved(false);
  };


  const selectedQuickNote = activeTarget?.tab === "personal" && activeTarget.quickNoteId
    ? annotations.find((entry) => entry.kind === "note" && entry.slideId === slide?.id && entry.noteId === activeTarget.quickNoteId)
    : undefined;
  const renderSavedAnnotations = (kind: AnnotationKind) => (
    <SavedLectureAnnotations
      annotations={annotations}
      kind={kind}
      availableSlides={availableSlides}
      targetKey={selectedQuickNote?.key}
      onGo={(annotation) => onSlideChange(annotation.slideId, annotationReviewTarget(annotation.key, annotation.highlight))}
      onEdit={(annotation) => setEditingAnnotation({ lectureId: lecture.id, annotation })}
      onDelete={(annotation) => {
        if (annotation.kind === "bookmark") onRemoveBookmark(annotation.bookmark);
        else setQuickNoteToDelete({ lectureId: lecture.id, slide: annotation.slide, noteId: annotation.noteId });
      }}
    />
  );
  const editing = editingAnnotation?.lectureId === lecture.id ? editingAnnotation.annotation : null;
  const annotationDialogs = (
    <>
      {editing && (
        <AnnotationEditor
          key={editing.key}
          kind={editing.kind}
          text={editing.text}
          passage={editing.highlight?.text}
          onClose={() => setEditingAnnotation(null)}
          onSave={(text) => editing.kind === "bookmark"
            ? onSaveBookmarkNote(editing.bookmark.id, text)
            : onUpdateQuickNote(editing.slide, editing.noteId, text)}
        />
      )}
      {quickNoteToDelete && (
        <DeleteConfirmation
          title="Delete this quick note?"
          description="This note will be removed from the slide."
          onClose={() => setQuickNoteToDelete(null)}
          onConfirm={async () => {
            if (quickNoteToDelete.lectureId === lecture.id) {
              await onUpdateQuickNote(quickNoteToDelete.slide, quickNoteToDelete.noteId, null);
            }
          }}
        />
      )}
    </>
  );
  const surfaceClass = cx(
    "note-surface",
    liveAppearance.compact && "compact-notes",
    !liveAppearance.examTips && "deemphasize-exam",
  );

  if (!slide) {
    return (
      <div className="review-page">
        <BackButton destination={backDestination} onBack={onBack} />
        <EmptyState
          icon={MonitorPlay}
          title="Capturing first slide…"
          text="JotDown is listening to your active lecture tab. Captured slides and live captions will appear here automatically."
        />
        {annotations.length > 0 && renderSavedAnnotations("bookmark")}
        {annotationDialogs}
      </div>
    );
  }

  return (
    <div className="review-page">
      <BackButton destination={backDestination} onBack={onBack} />
      <section className="page-heading lecture-heading">
        <div>
          <h1>{lecture.title}</h1>
          <p className="lecture-meta-line">{formatDate(lecture.date)}</p>
        </div>
        <div className="lecture-badges">
          {liveStatus && (
            <span className={cx("live-badge", liveStatus === "paused" && "paused")}>
              <i className="live-dot" />
              {liveStatus === "paused" ? "Capture paused" : "Capturing live"}
            </span>
          )}
          {lecture.announcement && (
            <Badge tone="yellow">
              <Bell size={13} /> {lecture.announcement}
            </Badge>
          )}
          <div className="export-menu-wrap" ref={exportRef}>
            <Button
              variant="secondary"
              icon={Download}
              onClick={() => setExportOpen((open) => !open)}
              aria-expanded={exportOpen}
              aria-haspopup="menu"
            >
              Export <ChevronDown size={14} />
            </Button>
            {exportOpen && (
              <div className="export-dropdown" role="menu" style={{ minWidth: 230 }}>
                <div
                  style={{
                    padding: "6px 8px 8px",
                    borderBottom: "1px solid var(--line)",
                    marginBottom: 4,
                  }}
                >
                  <div
                    style={{
                      fontSize: 11,
                      fontWeight: 700,
                      color: "var(--muted)",
                      marginBottom: 6,
                      textTransform: "uppercase",
                      letterSpacing: "0.04em",
                    }}
                  >
                    Include (+ Notes &amp; Bookmarks)
                  </div>
                  <div style={{ display: "flex", gap: 4 }}>
                    {(
                      [
                        ["both", "Both"],
                        ["raw", "Raw"],
                        ["polished", "AI Polished"],
                      ] as const
                    ).map(([value, label]) => (
                      <button
                        key={value}
                        type="button"
                        onClick={() => setExportMode(value)}
                        style={{
                          flex: 1,
                          padding: "4px 6px",
                          fontSize: 11.5,
                          fontWeight: 600,
                          borderRadius: 6,
                          border:
                            exportMode === value
                              ? "1px solid var(--violet)"
                              : "1px solid var(--line)",
                          background:
                            exportMode === value
                              ? "color-mix(in srgb, var(--violet) 12%, white)"
                              : "transparent",
                          color: exportMode === value ? "var(--violet)" : "var(--navy)",
                          justifyContent: "center",
                        }}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
                <button role="menuitem" onClick={() => handleExportPdf(exportMode)}>
                  <FileDown size={15} />
                  <span>PDF (.pdf)</span>
                </button>
                <button role="menuitem" onClick={() => handleExportMarkdown(exportMode)}>
                  <FileText size={15} />
                  <span>Markdown (.md)</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </section>

      <div className="review-grid">
        <section className="card slide-viewer">
          <div className="card-head">
            <div>
              <h2>{slide.title || `Slide ${slide.number}`}</h2>
            </div>
            <div className="slide-header-actions">
              <Badge tone="neutral"><Clock3 size={13} /> {slide.time}</Badge>
              <CustomSelect
                className="slide-jump"
                triggerLabel="Jump to Slide"
                value={slide.id}
                options={lecture.slides.map(({ id, number }) => ({ value: id, label: `Slide ${number}` }))}
                onChange={(id) => {
                  const next = lecture.slides.findIndex((item) => item.id === id);
                  if (next >= 0 && next !== index) go(next);
                }}
              />
            </div>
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
          <div className="thumbnail-strip" ref={thumbStripRef} aria-label="Lecture slides">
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
              <h2>Lecture Notes</h2>
            </div>
            <Button
              variant="secondary"
              icon={SlidersHorizontal}
              className="appearance-trigger"
              onClick={() => {
                setAppearanceDraft(appearance);
                setAppearanceOpen(true);
              }}
            >
              Appearance
            </Button>
          </div>
          <div className="tabs lecture-notes-tabs" role="tablist" aria-label="Lecture Notes">
            <button role="tab" aria-selected={tab === "raw"} className={tab === "raw" ? "active" : ""} onClick={() => setTab("raw")}>
              <MessageSquareText size={15} /> Raw Transcript
            </button>
            <button
              role="tab" aria-selected={tab === "polished"} className={tab === "polished" ? "active" : ""}
              onClick={() => setTab("polished")}
            >
              <Sparkles size={15} /> AI Polished
            </button>
            <button
              role="tab" aria-selected={tab === "personal"} className={tab === "personal" ? "active" : ""}
              onClick={() => setTab("personal")}
            >
              <Edit3 size={15} /> Notes &amp; Bookmarks
            </button>
            <button role="tab" aria-selected={tab === "listen"} className={tab === "listen" ? "active" : ""} onClick={() => setTab("listen")}>
              <Headphones size={15} /> Listen Mode
            </button>
          </div>
          {tab === "personal" && (
            <div className="review-notes-subtabs" role="tablist" aria-label="Notes and bookmarks">
              {notesTabs.map(({ id, label }, position) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  id={`${notesTabId}-${id}`}
                  aria-controls={`${notesTabId}-${id}-panel`}
                  aria-selected={notesTab === id}
                  tabIndex={notesTab === id ? 0 : -1}
                  onClick={() => setNotesTab(id)}
                  onKeyDown={(event) => {
                    const last = notesTabs.length - 1;
                    let next: number;
                    switch (event.key) {
                      case "ArrowLeft": next = position === 0 ? last : position - 1; break;
                      case "ArrowRight": next = position === last ? 0 : position + 1; break;
                      case "Home": next = 0; break;
                      case "End": next = last; break;
                      default: return;
                    }
                    event.preventDefault();
                    event.stopPropagation();
                    const nextTab = notesTabs[next].id;
                    setNotesTab(nextTab);
                    document.getElementById(`${notesTabId}-${nextTab}`)?.focus();
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
          )}
          <div className="review-notes-content" ref={notesContentRef} role="region" aria-label="Lecture Notes content" tabIndex={tab === "personal" ? -1 : 0}>
            {tab === "personal" && notesTabs.map(({ id }) => (
              <div
                key={id}
                className="review-notes-subpanel"
                id={`${notesTabId}-${id}-panel`}
                role="tabpanel"
                aria-labelledby={`${notesTabId}-${id}`}
                tabIndex={0}
                hidden={notesTab !== id}
              >
                {notesTab === id && (id === "study" ? (
                  <StudyNotesEditor
                    slide={slide}
                    className={surfaceClass}
                    style={noteStyle}
                    searchMatch={activeTarget?.tab === "personal" && !activeTarget.quickNoteId}
                    onChange={(html) => { void onSaveStudyNote(slide.id, html); }}
                    onSave={async () => {
                      if (!await onSaveStudyNote(slide.id, slide.personal ?? "")) return;
                      setSaved(true);
                      toast({ tone: "success", message: "Study note saved locally." });
                    }}
                    onClear={() => setPersonalNoteToDelete({ lectureId: lecture.id, slideId: slide.id })}
                  />
                ) : renderSavedAnnotations(id))}
              </div>
            ))}
            {(tab === "raw" || tab === "polished") && (
              <div
                className={surfaceClass}
                style={noteStyle}
                data-search-match={activeTarget?.tab === "polished" || undefined}
              >
                <TranscriptHighlighter
                  key={`${slide.id}:${tab}`}
                  slide={slide}
                  surface={tab}
                  annotations={annotations.filter((annotation) => annotation.slideId === slide.id && annotation.highlight)}
                  target={activeTarget?.tab === "raw" || activeTarget?.tab === "polished" ? activeTarget : undefined}
                  enabled={visible}
                  onSave={(kind, selection, text, id) => onSaveHighlight(slide, kind, selection, text, id)}
                >
                  {tab === "raw" ? (
                    <ReviewTranscript
                      transcript={slide.transcript}
                      annotations={annotations.filter((annotation) => annotation.slideId === slide.id && !annotation.highlight)}
                      target={rawTarget}
                      showTimestamps={liveAppearance.timestamps}
                      emptyContent={liveStatus === "active" ? "Listening for live captions on this slide…" : "No raw captions were captured for this slide."}
                    />
                  ) : (
                    <EditableNote
                      syncKey={`${slide.id}:polished`}
                      html={slide.polished}
                      placeholder="Add your own explanation, mnemonic, or question…"
                      ariaLabel="Editable polished notes"
                      onChange={editPolished}
                    />
                  )}
                </TranscriptHighlighter>
              </div>
            )}
            {tab === "listen" && <ListenMode key={lecture.id} lecture={lecture} slideId={slide.id} onSlideChange={onSlideChange} />}
            {polishing.progress && (
              <div className="ai-polish-progress" role="status" aria-live="polite">
                <div className="ai-polish-progress-head">
                  <span>{polishing.progress.message}</span>
                  <Button variant="ghost" disabled={polishing.progress.stopping} onClick={polishing.requestCancel}>
                    Cancel
                  </Button>
                </div>
                <div className="ai-polish-progress-bar">
                  <i style={{ width: `${Math.max(4, Math.min(100, polishing.progress.progress))}%` }} />
                </div>
              </div>
            )}
            {tab === "raw" && !liveStatus && !autoFinish && !slide.whisperCompared && audioSlideIds.has(slide.id) && (
              <div className="notes-actions">
                <Button
                  variant="secondary"
                  icon={Sparkles}
                  disabled={polishing.busy}
                  onClick={() => polishing.startManual("whisper", slide)}
                >
                  Retry Local Transcription
                </Button>
              </div>
            )}
            {tab === "polished" && (
              <div className="notes-actions">
                <Button
                  variant="primary"
                  icon={Sparkles}
                  disabled={polishing.busy}
                  onClick={() => polishing.startManual("slide", slide)}
                >
                  Re-polish with Local AI
                </Button>
                <Button
                  variant="secondary"
                  icon={WandSparkles}
                  disabled={polishing.busy || lecture.slides.length <= 1}
                  onClick={() => polishing.startManual("lecture", slide)}
                >
                  Polish all slides
                </Button>
                {!saved && (
                  <Button
                    variant="secondary"
                    onClick={() => {
                      setSaved(true);
                      toast({ tone: "success", message: "Note saved locally." });
                    }}
                  >
                    Save
                  </Button>
                )}
              </div>
            )}
          </div>
        </section>
      </div>
      {annotationDialogs}
      {polishing.cancelTarget && (
        <ConfirmationDialog
          title="Cancel AI polishing?"
          description={[
            "AI polishing makes your lecture notes easier to study by improving readability, punctuation, and organization.",
            "If you cancel now, the remaining slides won't be polished. Your saved lecture will stay available.",
          ]}
          mascotMood="delete"
          cancelLabel="Keep Polishing"
          confirmLabel="Cancel Polishing"
          onConfirm={polishing.confirmCancel}
          onClose={polishing.dismissCancel}
        />
      )}
      {personalNoteToDelete && (
        <DeleteConfirmation
          title="Clear this study note?"
          description="This will remove your study note from this slide."
          errorMessage="Could not clear the study note. Try again."
          onConfirm={async () => {
            if (personalNoteToDelete.lectureId !== lecture.id) return;
            const targetSlide = lecture.slides.find(({ id }) => id === personalNoteToDelete.slideId);
            if (!targetSlide) return;
            if (!await onSaveStudyNote(targetSlide.id, "", true)) throw new Error("Could not clear the study note.");
            toast({ tone: "success", message: "Study note cleared." });
          }}
          onClose={() => setPersonalNoteToDelete(null)}
        />
      )}
      {appearanceOpen && (
        <AppearanceDrawer
          applied={appearance}
          draft={appearanceDraft}
          onChange={setAppearanceDraft}
          onApply={() => onApplyAppearance(appearanceDraft)}
          onClose={() => {
            const unsaved = JSON.stringify(appearanceDraft) !== JSON.stringify(appearance);
            if (unsaved) setDiscardAppearance(true);
            else closeAppearance();
          }}
        />
      )}
      {discardAppearance && (
        <ConfirmationDialog
          title="Discard unsaved appearance changes?"
          description="Your last saved appearance settings will be kept."
          cancelLabel="Keep editing"
          confirmLabel="Discard changes"
          onConfirm={closeAppearance}
          onClose={() => setDiscardAppearance(false)}
        />
      )}
    </div>
  );
}
