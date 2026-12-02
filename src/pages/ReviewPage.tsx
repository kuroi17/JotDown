import { Headphones } from "lucide-react";
import ListenMode from "../components/ListenMode";
import BackButton from "../components/BackButton";
import AnnotationEditor from "../components/AnnotationEditor";
import { useEffect, useMemo, useRef, useState } from "react";
import { cancelLocalPolish, polishSlideLocally, type PolishProgress } from "../ai/localPolisher";
import {
  cancelLocalWhisper,
  saveWhisperComparison,
  transcribeSlideAudioLocally,
  type WhisperProgress,
} from "../ai/localWhisper";
import {
  appearanceStyle,
  Badge,
  Button,
  cx,
  EmptyState,
  formatDate,
  PersonalNotesToolbar,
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
  getSpeakerColor,
  getSpeakerInitials,
  MessageSquareText,
  MonitorPlay,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  WandSparkles,
} from "../components/Icons";
import { isReviewBookmark, type Appearance, type Bookmark as BookmarkType, type Lecture, type Slide } from "../data";
import { findAnnotationTranscript, lectureAnnotations, type AnnotationKind, type SavedAnnotation } from "../lectureAnnotations";
import { getLectureAudioSlideIds, type LocalAiModelId } from "../db/jotdownDb";
import {
  downloadLectureMarkdown,
  isPlaceholderPolished,
  printLecturePdf,
  type ExportMode,
} from "./lectureExport";
import { AppearanceDrawer, EditableNote } from "./ReviewWidgets";
import { AnnotationPreviews, SavedLectureAnnotations, TranscriptAnnotationIndicators } from "./ReviewAnnotations";

export type ReviewTarget =
  | { tab: "raw"; transcriptId?: string; showOriginal?: boolean; annotationKey?: string }
  | { tab: "polished" }
  | { tab: "personal"; quickNoteId?: string };

export function ReviewPage({
  lecture,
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
  onUpdateQuickNote,
  onBookmark,
  onSaveBookmarkNote,
  onRemoveBookmark,
  onApplyAppearance,
  toast,
}: {
  lecture: Lecture;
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
  onUpdateSlide: (slide: Slide) => void;
  onUpdateQuickNote: (slide: Slide, noteId: string, text: string | null) => Promise<boolean>;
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
  const [saved, setSaved] = useState(true);
  const [appearanceOpen, setAppearanceOpen] = useState(false);
  const [appearanceDraft, setAppearanceDraft] = useState(appearance);
  const [discardAppearance, setDiscardAppearance] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [exportMode, setExportMode] = useState<ExportMode>("both");
  const [polishStatus, setPolishStatus] = useState<{ message: string; progress: number } | null>(
    null,
  );
  const [whisperStatus, setWhisperStatus] = useState<{ message: string; progress: number } | null>(
    null,
  );
  const [audioSlideIds, setAudioSlideIds] = useState<Set<string>>(() => new Set());
  const polishAbortRef = useRef(false);
  const whisperAbortRef = useRef(false);
  const exportRef = useRef<HTMLDivElement>(null);
  const thumbStripRef = useRef<HTMLDivElement>(null);
  const slideViewerRef = useRef<HTMLElement>(null);
  const notesPanelRef = useRef<HTMLElement>(null);
  const [personalNoteToDelete, setPersonalNoteToDelete] = useState<{ lectureId: string; slideId: string } | null>(null);
  const [quickNoteToDelete, setQuickNoteToDelete] = useState<{ lectureId: string; slide: Slide; noteId: string } | null>(null);
  const [editingAnnotation, setEditingAnnotation] = useState<{ lectureId: string; annotation: SavedAnnotation } | null>(null);
  const [annotationDisclosure, setAnnotationDisclosure] = useState<{
    target?: ReviewTarget;
    group?: { lineId: string; kind: AnnotationKind };
  }>();
  const slide = lecture.slides[index] || lecture.slides[0];
  const annotations = useMemo(() => lectureAnnotations(lecture, bookmarks), [lecture, bookmarks]);
  const availableSlides = useMemo(() => new Set(lecture.slides.map(({ id }) => id)), [lecture.slides]);
  const activeTarget = slide?.id === initialSlideId && searchTarget?.tab === tab ? searchTarget : undefined;
  const rawTarget = activeTarget?.tab === "raw" ? activeTarget : undefined;
  const requestedAnnotation = rawTarget?.annotationKey
    ? annotations.find(({ key, slideId }) => key === rawTarget.annotationKey && slideId === slide?.id)
    : undefined;
  const annotationLine = slide && requestedAnnotation
    ? findAnnotationTranscript(slide, requestedAnnotation.timestamp, requestedAnnotation.transcriptId)
    : undefined;
  const targetLineId = rawTarget?.transcriptId ?? annotationLine?.id;
  const expandedGroup = annotationDisclosure?.target === rawTarget
    ? annotationDisclosure?.group
    : annotationLine && requestedAnnotation
      ? { lineId: annotationLine.id, kind: requestedAnnotation.kind }
      : undefined;
  const annotationsByLine = new Map<string, SavedAnnotation[]>();
  const annotationsWithoutCaptions: SavedAnnotation[] = [];
  if (tab === "raw" && slide) {
    for (const annotation of annotations) {
      if (annotation.slideId !== slide.id) continue;
      const line = findAnnotationTranscript(slide, annotation.timestamp, annotation.transcriptId);
      if (!line) {
        annotationsWithoutCaptions.push(annotation);
      } else {
        const linked = annotationsByLine.get(line.id) ?? [];
        linked.push(annotation);
        annotationsByLine.set(line.id, linked);
      }
    }
  }

  useEffect(() => {
    if (searchTarget) setTab(searchTarget.tab);
  }, [searchTarget]);

  useEffect(() => {
    if (!activeTarget) return;
    const panel = notesPanelRef.current;
    const destination = panel?.querySelector("[data-annotation-target]")
      ?? panel?.querySelector("[data-search-match]")
      ?? slideViewerRef.current;
    destination?.scrollIntoView({ block: "nearest" });
  }, [activeTarget, slide?.id, targetLineId]);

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
    const activeThumb = thumbStripRef.current?.querySelector(".slide-thumb-active");
    if (activeThumb instanceof HTMLElement) {
      activeThumb.scrollIntoView({ behavior: "smooth", block: "nearest", inline: "center" });
    }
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

  const editHtml = (field: "polished" | "personal", value: string) => {
    if (!slide) return;
    onUpdateSlide({ ...slide, [field]: value });
    setSaved(false);
  };

  const getSlideRawText = (targetSlide: Slide) =>
    targetSlide.transcript
      .map((seg) => `(${seg.time}) ${seg.correctedText || seg.text}`)
      .join("\n")
      .trim();

  const handleCancelPolish = () => {
    polishAbortRef.current = true;
    cancelLocalPolish();
    setPolishStatus(null);
    toast({ message: "Local AI polishing cancelled." });
  };

  const handleCancelWhisper = () => {
    whisperAbortRef.current = true;
    cancelLocalWhisper();
    setWhisperStatus(null);
    toast({ message: "Local Whisper verification cancelled." });
  };

  const handleVerifySlideAudio = async () => {
    if (!slide || whisperStatus || polishStatus) return;
    whisperAbortRef.current = false;
    setWhisperStatus({ message: `Preparing Whisper Base for Slide ${slide.number}…`, progress: 4 });

    try {
      const result = await transcribeSlideAudioLocally(
        slide.id,
        slide.number,
        (p: WhisperProgress) => {
          if (!whisperAbortRef.current) {
            setWhisperStatus({ message: p.message, progress: p.progress });
          }
        },
      );
      if (whisperAbortRef.current) return;

      const transcript = await saveWhisperComparison(lecture.id, slide.id, result.text);
      if (transcript) onUpdateSlide({ ...slide, transcript, whisperCompared: true });
      setWhisperStatus(null);
    } catch (err) {
      setWhisperStatus(null);
      const msg = err instanceof Error ? err.message : String(err);
      if (msg === "WHISPER_CANCELLED") return;
      toast({ message: `Whisper verification failed (${msg}).` });
    }
  };

  const handlePolishCurrentSlide = async () => {
    if (!slide || polishStatus) return;
    const rawText = getSlideRawText(slide);
    if (!rawText) {
      toast({ message: "No raw captions on this slide to polish." });
      return;
    }

    polishAbortRef.current = false;
    setPolishStatus({ message: `Starting ${aiModel}…`, progress: 5 });

    try {
      const result = await polishSlideLocally(
        {
          modelId: aiModel,
          slideNumber: slide.number,
          slideTitle: slide.title,
          lectureTitle: lecture.title,
          rawTranscript: rawText,
        },
        (p: PolishProgress) => {
          if (!polishAbortRef.current) {
            setPolishStatus({ message: p.message, progress: p.progress });
          }
        },
      );

      if (polishAbortRef.current) return;
      onUpdateSlide({ ...slide, polished: result.html });
      setSaved(true);
      setPolishStatus(null);
      toast({
        tone: "success",
        message: `Slide ${slide.number} polished locally (${result.modelId} · ${result.device.toUpperCase()}).`,
      });
    } catch (err) {
      setPolishStatus(null);
      const msg = err instanceof Error ? err.message : String(err);
      if (msg === "POLISH_CANCELLED") return;
      toast({
        message: `Local AI polishing unavailable (${msg}). Raw captions remain preserved.`,
      });
    }
  };

  const handlePolishAllSlides = async () => {
    if (polishStatus) return;
    const candidates = lecture.slides.filter((s) => getSlideRawText(s).length > 0);
    if (candidates.length === 0) {
      toast({ message: "No raw captions found in this lecture to polish." });
      return;
    }

    polishAbortRef.current = false;
    let completed = 0;

    try {
      for (const target of candidates) {
        if (polishAbortRef.current) return;
        const stepLabel = `Polishing Slide ${target.number} of ${lecture.slides.length}`;
        setPolishStatus({
          message: `${stepLabel}…`,
          progress: Math.round((completed / candidates.length) * 100),
        });

        const result = await polishSlideLocally(
          {
            modelId: aiModel,
            slideNumber: target.number,
            slideTitle: target.title,
            lectureTitle: lecture.title,
            rawTranscript: getSlideRawText(target),
          },
          (p: PolishProgress) => {
            if (polishAbortRef.current) return;
            if (p.stage === "loading") {
              setPolishStatus({ message: p.message, progress: p.progress });
            } else {
              setPolishStatus({
                message: `${stepLabel} (${p.device.toUpperCase()})…`,
                progress: Math.max(
                  10,
                  Math.round(((completed + 0.5) / candidates.length) * 100),
                ),
              });
            }
          },
        );

        if (polishAbortRef.current) return;
        onUpdateSlide({ ...target, polished: result.html });
        completed++;
      }

      setSaved(true);
      setPolishStatus(null);
      toast({ tone: "success", message: `Polished ${completed} slides locally with ${aiModel}.` });
    } catch (err) {
      setPolishStatus(null);
      const msg = err instanceof Error ? err.message : String(err);
      if (msg === "POLISH_CANCELLED") return;
      toast({
        message: `Polishing paused after ${completed} slide(s): ${msg}. Raw captions remain preserved.`,
      });
    }
  };

  // Automatic zero-friction post-lecture completion:
  // On WebGPU, slides 1..N-1 were already Taglish-verified & AI-polished live during class, so this finishes
  // only the final slide in ~3s. On CPU-only laptops, it automatically completes Taglish Whisper + Local AI polish.
  const autoFinishedRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (!autoFinish || liveStatus || lecture.slides.length === 0) return;
    if (autoFinishedRef.current.has(lecture.id)) return;

    autoFinishedRef.current.add(lecture.id);

    let cancelled = false;
    const timer = window.setTimeout(async () => {
      if (cancelled) return;
      try {
        const audioIds = new Set(await getLectureAudioSlideIds(lecture.id));
        if (cancelled) return;
        setAudioSlideIds(audioIds);

        // Step 1: Automatically finish Taglish Whisper verification on any remaining slides with saved audio
        const slidesToVerify = lecture.slides.filter(
          (s) =>
            audioIds.has(s.id) &&
            !s.whisperCompared && !s.transcript.some((seg) => seg.source === "whisper-verified"),
        );

        const updatedSlideMap = new Map<string, Slide>();
        if (slidesToVerify.length > 0) {
          whisperAbortRef.current = false;
          for (let i = 0; i < slidesToVerify.length; i++) {
            if (cancelled || whisperAbortRef.current) break;
            const target = slidesToVerify[i];
            setWhisperStatus({
              message: `Auto-verifying Taglish audio (Slide ${target.number} · ${i + 1}/${slidesToVerify.length})…`,
              progress: Math.round((i / slidesToVerify.length) * 100),
            });
            try {
              const res = await transcribeSlideAudioLocally(
                target.id,
                target.number,
                (p: WhisperProgress) => {
                  if (!cancelled && !whisperAbortRef.current) {
                    setWhisperStatus({ message: p.message, progress: p.progress });
                  }
                },
              );
              if (cancelled || whisperAbortRef.current) break;
              const transcript = await saveWhisperComparison(lecture.id, target.id, res.text);
              if (transcript) {
                const verifiedSlide = { ...target, transcript, whisperCompared: true };
                updatedSlideMap.set(target.id, verifiedSlide);
                onUpdateSlide(verifiedSlide);
              }
            } catch (error) {
              if (!/silent|no clear speech|WHISPER_CANCELLED/i.test(String(error))) {
                toast({ message: `Local transcription failed for Slide ${target.number}.` });
              }
            }
          }
          setWhisperStatus(null);
        }

        // Step 2: Automatically polish any remaining unpolished slides with lean Local LLM
        const slidesToPolish = lecture.slides
          .map((s) => updatedSlideMap.get(s.id) || s)
          .filter((s) => isPlaceholderPolished(s.polished) && getSlideRawText(s).length > 0);

        if (slidesToPolish.length > 0 && !cancelled) {
          polishAbortRef.current = false;
          for (let i = 0; i < slidesToPolish.length; i++) {
            if (cancelled || polishAbortRef.current) break;
            const target = slidesToPolish[i];
            const label = `Auto-polishing Slide ${target.number} (${i + 1}/${slidesToPolish.length})`;
            setPolishStatus({
              message: `${label}…`,
              progress: Math.round((i / slidesToPolish.length) * 100),
            });
            try {
              const res = await polishSlideLocally(
                {
                  modelId: aiModel,
                  slideNumber: target.number,
                  slideTitle: target.title,
                  lectureTitle: lecture.title,
                  rawTranscript: getSlideRawText(target),
                },
                (p: PolishProgress) => {
                  if (!cancelled && !polishAbortRef.current) {
                    setPolishStatus({
                      message: p.stage === "loading" ? p.message : `${label} (${p.device.toUpperCase()})…`,
                      progress:
                        p.stage === "loading"
                          ? p.progress
                          : Math.max(10, Math.round(((i + 0.5) / slidesToPolish.length) * 100)),
                    });
                  }
                },
              );
              if (cancelled || polishAbortRef.current) break;
              onUpdateSlide({ ...target, polished: res.html });
            } catch {
              break;
            }
          }
          setPolishStatus(null);
        }
      } catch {
        setWhisperStatus(null);
        setPolishStatus(null);
      } finally {
        if (!cancelled) onAutoFinishConsumed();
      }
    }, 1200);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [autoFinish, liveStatus, lecture.id, aiModel]);

  const selectedQuickNote = activeTarget?.tab === "personal" && activeTarget.quickNoteId
    ? annotations.find((entry) => entry.kind === "note" && entry.slideId === slide?.id && entry.noteId === activeTarget.quickNoteId)
    : undefined;
  const savedAnnotationsSection = (
    <SavedLectureAnnotations
      annotations={annotations}
      availableSlides={availableSlides}
      targetKey={selectedQuickNote?.key}
      onGo={(annotation) => onSlideChange(annotation.slideId, { tab: "raw", annotationKey: annotation.key })}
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
        {annotations.length > 0 && savedAnnotationsSection}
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
        <section className="card slide-viewer" ref={slideViewerRef}>
          <div className="card-head">
            <div>
              <h2>{slide.title || `Slide ${slide.number}`}</h2>
            </div>
            <Badge tone="neutral"><Clock3 size={13} /> {slide.time}</Badge>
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

        <section className="card notes-panel" ref={notesPanelRef}>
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
              <Edit3 size={15} /> My Notes
            </button>
            <button role="tab" aria-selected={tab === "listen"} className={tab === "listen" ? "active" : ""} onClick={() => setTab("listen")}>
              <Headphones size={15} /> Listen Mode
            </button>
          </div>
          {tab === "personal" && savedAnnotationsSection}
          {tab === "personal" && (
            <section className="review-personal-notes" aria-label="Personal Notes">
              <h3>Personal Notes</h3>
              <PersonalNotesToolbar />
              <div
                className={surfaceClass}
                style={noteStyle}
                data-search-match={(activeTarget?.tab === "personal" && !activeTarget.quickNoteId) || undefined}
              >
                <EditableNote
                  syncKey={`${slide.id}:personal`}
                  html={slide.personal}
                  placeholder="Add your own explanation, mnemonic, or question…"
                  ariaLabel="Editable personal notes"
                  onChange={(value) => editHtml("personal", value)}
                />
              </div>
              <div className="notes-actions">
                <Button onClick={() => {
                  setSaved(true);
                  toast({ tone: "success", message: "Personal note saved locally." });
                }}>
                  Save note
                </Button>
                <Button
                  variant="ghost"
                  icon={Trash2}
                  onClick={() => setPersonalNoteToDelete({ lectureId: lecture.id, slideId: slide.id })}
                >
                  Clear
                </Button>
              </div>
            </section>
          )}
          {(tab === "raw" || tab === "polished") && (
            <div
              className={surfaceClass}
              style={noteStyle}
              data-search-match={activeTarget?.tab === "polished" || undefined}
            >
              {tab === "raw" ? (
                <div className="transcript-list">
                  {slide.transcript.length === 0 ? (
                    <p className="placeholder-note">
                      {liveStatus === "active"
                        ? "Listening for live captions on this slide…"
                        : "No raw captions were captured for this slide."}
                    </p>
                  ) : (
                    slide.transcript.map((segment, sIdx, arr) => {
                      const speakerName = (segment.speaker && segment.speaker.trim()) || "Speaker";
                      const isNewSpeaker = sIdx === 0 || arr[sIdx - 1].speaker !== segment.speaker;
                      const palette = getSpeakerColor(speakerName);
                      const initials = getSpeakerInitials(speakerName);
                      const transcriptMatch = targetLineId === segment.id;
                      const linked = annotationsByLine.get(segment.id);
                      const expanded = expandedGroup?.lineId === segment.id ? expandedGroup.kind : undefined;

                      return (
                        <article className="transcript-segment" key={segment.id} data-search-match={transcriptMatch ? true : undefined}>
                          {isNewSpeaker && (
                            <div className="transcript-speaker-badge">
                              {segment.avatarUrl ? (
                                <img
                                  src={segment.avatarUrl}
                                  alt={speakerName}
                                  className="speaker-avatar-img"
                                  onError={(e) => {
                                    const target = e.currentTarget;
                                    target.style.display = "none";
                                    const fallback = target.nextElementSibling as HTMLElement | null;
                                    if (fallback) fallback.style.display = "inline-flex";
                                  }}
                                />
                              ) : null}
                              <span
                                className="speaker-avatar-initials"
                                style={{
                                  backgroundColor: palette.bg,
                                  color: palette.color,
                                  display: segment.avatarUrl ? "none" : "inline-flex",
                                }}
                              >
                                {initials}
                              </span>
                              <strong className="speaker-name">{speakerName}</strong>
                              {(segment.source === "whisper-verified" ||
                                segment.source === "whisper-fallback") && (
                                <span
                                  className="whisper-verified-badge"
                                  title="Transcribed locally from lecture audio"
                                >
                                  ✓ Whisper
                                </span>
                              )}
                            </div>
                          )}
                          <div className="transcript-body-line">
                            {(liveAppearance.timestamps || linked) && (
                              <div className="transcript-moment">
                                {liveAppearance.timestamps && <time>{segment.time}</time>}
                                {linked && (
                                  <TranscriptAnnotationIndicators
                                    annotations={linked}
                                    expanded={expanded}
                                    onToggle={(kind) => setAnnotationDisclosure({
                                      target: rawTarget,
                                      group: expanded === kind ? undefined : { lineId: segment.id, kind },
                                    })}
                                  />
                                )}
                              </div>
                            )}
                            <div>
                              <p>{segment.correctedText || segment.text}</p>
                              {segment.correctedText && (
                                <details className="transcript-original" open={transcriptMatch && rawTarget?.showOriginal ? true : undefined}>
                                  <summary>Original Meet caption</summary>
                                  <p>{segment.text}</p>
                                </details>
                              )}
                            </div>
                          </div>
                          {expanded && linked && (
                            <AnnotationPreviews
                              annotations={linked.filter(({ kind }) => kind === expanded)}
                              targetKey={rawTarget?.annotationKey}
                            />
                          )}
                        </article>
                      );
                    })
                  )}
                  {annotationsWithoutCaptions.length > 0 && (
                    <section className="unlinked-annotations" aria-label="Saved annotations without captions">
                      <h3>Saved annotations without captions</h3>
                      <AnnotationPreviews annotations={annotationsWithoutCaptions} targetKey={rawTarget?.annotationKey} />
                    </section>
                  )}
                </div>
              ) : (
                <EditableNote
                  syncKey={`${slide.id}:polished`}
                  html={slide.polished}
                  placeholder="Add your own explanation, mnemonic, or question…"
                  ariaLabel="Editable polished notes"
                  onChange={(value) => editHtml("polished", value)}
                />
              )}
            </div>
          )}
          {tab === "listen" && <ListenMode key={lecture.id} lecture={lecture} slideId={slide.id} onSlideChange={onSlideChange} />}
          {whisperStatus && (
            <div className="ai-polish-progress" role="status" aria-live="polite">
              <div className="ai-polish-progress-head">
                <span>{whisperStatus.message}</span>
                <Button variant="ghost" onClick={handleCancelWhisper}>
                  Cancel
                </Button>
              </div>
              <div className="ai-polish-progress-bar">
                <i style={{ width: `${Math.max(4, Math.min(100, whisperStatus.progress))}%` }} />
              </div>
            </div>
          )}
          {polishStatus && (
            <div className="ai-polish-progress" role="status" aria-live="polite">
              <div className="ai-polish-progress-head">
                <span>{polishStatus.message}</span>
                <Button variant="ghost" onClick={handleCancelPolish}>
                  Cancel
                </Button>
              </div>
              <div className="ai-polish-progress-bar">
                <i style={{ width: `${Math.max(4, Math.min(100, polishStatus.progress))}%` }} />
              </div>
            </div>
          )}
          {tab === "raw" && !liveStatus && !autoFinish && !slide.whisperCompared && audioSlideIds.has(slide.id) && (
            <div className="notes-actions">
              <Button
                variant="secondary"
                icon={Sparkles}
                disabled={Boolean(whisperStatus) || Boolean(polishStatus)}
                onClick={handleVerifySlideAudio}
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
                disabled={Boolean(polishStatus)}
                onClick={handlePolishCurrentSlide}
              >
                Re-polish with Local AI
              </Button>
              <Button
                variant="secondary"
                icon={WandSparkles}
                disabled={Boolean(polishStatus) || lecture.slides.length <= 1}
                onClick={handlePolishAllSlides}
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
        </section>
      </div>
      {annotationDialogs}
      {personalNoteToDelete && (
        <DeleteConfirmation
          title="Delete this personal note?"
          description="This will remove your personal note from this slide."
          onConfirm={() => {
            if (personalNoteToDelete.lectureId !== lecture.id) return;
            const targetSlide = lecture.slides.find(({ id }) => id === personalNoteToDelete.slideId);
            if (!targetSlide) return;
            onUpdateSlide({ ...targetSlide, personal: "" });
            toast({ tone: "success", message: "Personal note cleared." });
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
