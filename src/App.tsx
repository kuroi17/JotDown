import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { jotdownApp } from "./composition/container";
import {
  Button,
  cx,
  EmptyState,
  LEGACY_STORAGE_KEY,
  Logo,
  navGroups,
  type Page,
} from "./components/DashboardPrimitives";
import DeleteConfirmation, { ConfirmationDialog } from "./components/DeleteConfirmation";
import AnnotationEditor from "./components/AnnotationEditor";
import { BookOpen, Menu, X } from "./components/Icons";
import { useToast } from "./components/useToast";
import SharedSpace from "./components/SharedSpace";
import {
  defaultAppearance,
  getSlideQuickNotes,
  type Appearance,
  type Bookmark as BookmarkType,
  type Lecture,
  type LibraryFolder,
  type LocalAiModelId,
  type Slide,
} from "./data";
import type { AnnotationKind, HighlightSelection, SavedAnnotation } from "./lectureAnnotations";
import { LibraryPage } from "./pages/LibraryPage";
import { ReviewPage, type ReviewTarget, type SlideEdits } from "./pages/ReviewPage";
import { NotesBookmarksPage, savedNotesAndBookmarks } from "./pages/NotesBookmarksPage";
import { SettingsPage } from "./pages/SettingsPages";

type WorkspacePage = Exclude<Page, "review">;
type StudyNoteDraft = { lectureId: string; slideId: string; html: string };
type NoteDeletion = { lectureId: string; slideId: string } & (
  | { kind: "quick"; noteId: string }
  | { kind: "study" }
);

const studyNoteKey = (lectureId: string, slideId: string) => JSON.stringify([lectureId, slideId]);

const backDestinations: Record<WorkspacePage, string> = {
  library: "Library",
  bookmarks: "Notes & Bookmarks",
  shared: "Shared Space",
  settings: "Settings",
};

function App() {
  const initialParams = useMemo(() => {
    const params = new URLSearchParams(window.location.search);
    return {
      arrivedFromCapture: params.get("captured") === "1",
      capturedLectureId: params.get("lectureId"),
    };
  }, []);
  const { arrivedFromCapture, capturedLectureId } = initialParams;
  const [lectures, setLectures] = useState<Lecture[]>([]);
  const [studyNoteDrafts, setStudyNoteDrafts] = useState(() => new Map<string, StudyNoteDraft>());
  const [bookmarks, setBookmarks] = useState<BookmarkType[]>([]);
  const [bookmarkToDelete, setBookmarkToDelete] = useState<BookmarkType | null>(null);
  const [noteToDelete, setNoteToDelete] = useState<NoteDeletion | null>(null);
  const [editingAnnotation, setEditingAnnotation] = useState<{ lectureId: string; annotation: SavedAnnotation } | null>(null);
  const [appearance, setAppearance] = useState<Appearance>(defaultAppearance);
  const [lectureAppearances, setLectureAppearances] = useState<Record<string, Appearance>>({});
  const [folders, setFolders] = useState<LibraryFolder[]>([]);
  const [aiModel, setAiModel] = useState<LocalAiModelId>("Qwen2.5-0.5B-Instruct");
  const [page, setPage] = useState<Page>(arrivedFromCapture ? "review" : "library");
  const [reviewParent, setReviewParent] = useState<WorkspacePage>("library");
  const [lectureId, setLectureId] = useState(capturedLectureId);
  const [liveLectureId, setLiveLectureId] = useState<string | null>(null);
  const [slideId, setSlideId] = useState<string>();
  const [reviewSearchTarget, setReviewSearchTarget] = useState<ReviewTarget>();
  const [isLiveCapturing, setIsLiveCapturing] = useState(false);
  const [isLivePaused, setIsLivePaused] = useState(false);
  const [autoFinishLectureId, setAutoFinishLectureId] = useState<string | null>(
    arrivedFromCapture && capturedLectureId ? capturedLectureId : null,
  );
  const [lectureSavedNotice, setLectureSavedNotice] = useState<{ lecture?: Lecture } | null>(null);
  const setToast = useToast();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [libraryFolderId, setLibraryFolderId] = useState<string | null>(null);
  const [sharedIncomingCount, setSharedIncomingCount] = useState(0);
  const openFolderId = folders.some(({ id }) => id === libraryFolderId) ? libraryFolderId : null;
  const workspaceKey = page === "library" && openFolderId ? `folder:${openFolderId}` : page;
  const workspaceView = useRef<{ page: WorkspacePage; key: string } | null>(null);
  const workspaceScroll = useRef(new Map<string, number>());
  const resultsScrollRef = useRef<HTMLDivElement>(null);
  const reviewLectureId = useRef<string | null>(null);

  const rememberWorkspaceScroll = useCallback(() => {
    const view = workspaceView.current;
    if (view) workspaceScroll.current.set(view.key, resultsScrollRef.current?.scrollTop ?? window.scrollY);
  }, []);

  useLayoutEffect(() => {
    workspaceView.current = page === "review" ? null : { page, key: workspaceKey };
    const scrollTop = workspaceScroll.current.get(workspaceKey) ?? 0;
    const results = resultsScrollRef.current;
    window.scrollTo({ top: results ? 0 : scrollTop, behavior: "instant" });
    if (results) results.scrollTop = scrollTop;
  }, [page, workspaceKey]);

  useLayoutEffect(() => {
    reviewLectureId.current = page === "review" ? lectureId : null;
  }, [page, lectureId]);

  const hydratedRef = useRef(false);
  const liveLectureIdRef = useRef<string | null>(null);
  const isLiveCapturingRef = useRef(false);
  const lastSyncedLectures = useRef(lectures);
  const lastSyncedFolders = useRef(folders);
  const lastSyncedAppearance = useRef<Appearance>(defaultAppearance);
  const lastSyncedAiModel = useRef<LocalAiModelId>("Qwen2.5-0.5B-Instruct");
  const refreshTriggerRef = useRef<((immediate?: boolean) => void) | null>(null);
  const studyNoteWrites = useRef(new Map<string, { html: string; done: Promise<boolean> }>());

  useEffect(() => {
    liveLectureIdRef.current = liveLectureId;
  }, [liveLectureId]);

  useEffect(() => {
    isLiveCapturingRef.current = isLiveCapturing;
  }, [isLiveCapturing]);

  // Hydrate from IndexedDB (migrating legacy localStorage once if present) + subscribe to live DB updates
  useEffect(() => {
    let cancelled = false;
    let refreshSeq = 0;
    let refreshTimer: number | null = null;

    const applySnapshot = (snapshot: {
      lectures: Lecture[];
      bookmarks: BookmarkType[];
      folders: LibraryFolder[];
      appearance: Appearance;
      lectureAppearances: Record<string, Appearance>;
      aiModel: LocalAiModelId;
    }) => {
      if (cancelled) return;
      lastSyncedLectures.current = snapshot.lectures;
      lastSyncedFolders.current = snapshot.folders;
      lastSyncedAppearance.current = snapshot.appearance;
      lastSyncedAiModel.current = snapshot.aiModel;
      setLectures(snapshot.lectures);
      // A refresh can complete while the editor already contains a newer draft.
      const pendingStudyNotes = new Set(studyNoteWrites.current.keys());
      setStudyNoteDrafts((drafts) => {
        let remaining = drafts;
        for (const [key, draft] of drafts) {
          if (pendingStudyNotes.has(key)) continue;
          const lecture = snapshot.lectures.find(({ id, deleted }) => id === draft.lectureId && !deleted);
          const slide = lecture?.slides.find(({ id }) => id === draft.slideId);
          if (!slide || (slide.personal ?? "") === draft.html) {
            if (remaining === drafts) remaining = new Map(drafts);
            remaining.delete(key);
          }
        }
        return remaining;
      });
      setBookmarks(snapshot.bookmarks);
      setFolders(snapshot.folders);
      setAppearance(snapshot.appearance);
      setLectureAppearances(snapshot.lectureAppearances);
      setAiModel(snapshot.aiModel);
    };

    const runSnapshotRefresh = () => {
      const seq = ++refreshSeq;
      jotdownApp.library
        .readSnapshot({
          skipWriteBackLectureId: isLiveCapturingRef.current ? liveLectureIdRef.current : null,
        })
        .then((snapshot) => {
          // Drop stale out-of-order reads so an older read can never overwrite a newer one
          if (cancelled || seq !== refreshSeq) return;
          applySnapshot(snapshot);
        })
        .catch(() => {});
    };

    const scheduleRefresh = (immediate = false) => {
      refreshSeq++;
      if (refreshTimer !== null) window.clearTimeout(refreshTimer);
      if (immediate) {
        refreshTimer = null;
        runSnapshotRefresh();
        return;
      }
      refreshTimer = window.setTimeout(() => {
        refreshTimer = null;
        runSnapshotRefresh();
      }, 100);
    };
    refreshTriggerRef.current = scheduleRefresh;

    jotdownApp.library
      .loadWorkspace(LEGACY_STORAGE_KEY)
      .then((snapshot) => {
        if (cancelled) return;
        applySnapshot(snapshot);
        hydratedRef.current = true;
        if (arrivedFromCapture) {
          const lecture = snapshot.lectures.find(({ id }) => id === capturedLectureId);
          setLectureSavedNotice((current) => current ?? { lecture });
        }
      })
      .catch(() => {
        if (cancelled) return;
        hydratedRef.current = true;
        if (arrivedFromCapture) setLectureSavedNotice((current) => current ?? {});
      });

    const unsubscribe = jotdownApp.library.subscribeSync(() => {
      scheduleRefresh();
    });

    const onVisibility = () => {
      if (!document.hidden) scheduleRefresh();
    };
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      cancelled = true;
      refreshTriggerRef.current = null;
      if (refreshTimer !== null) window.clearTimeout(refreshTimer);
      document.removeEventListener("visibilitychange", onVisibility);
      unsubscribe();
    };
  }, [arrivedFromCapture, capturedLectureId]);

  useEffect(() => {
    if (arrivedFromCapture) {
      window.history.replaceState({}, "", window.location.pathname);
    }
  }, [arrivedFromCapture]);

  // Request persistent storage so Chrome never evicts cached Whisper / Qwen WebGPU models,
  // and silently pre-warm the cached Local AI model in the Web Worker so polishing feels instant.
  useEffect(() => {
    try {
      void navigator.storage?.persist?.();
    } catch {}
    jotdownApp.polish.prewarmModel(aiModel);
  }, [aiModel]);

  // Open newly captured lecture without reloading the tab (keeps Local AI Web Worker hot in GPU memory)
  useEffect(() => {
    if (typeof chrome === "undefined" || !chrome.runtime?.onMessage) return;
    const onMsg = (msg: any) => {
      if (msg?.action === "OPEN_CAPTURED_LECTURE") {
        jotdownApp.library
          .readSnapshot()
          .then((snapshot) => {
            lastSyncedLectures.current = snapshot.lectures;
            setLectures(snapshot.lectures);
            const targetId = msg.lectureId || snapshot.lectures[0]?.id;
            if (targetId) {
              const target = snapshot.lectures.find((l) => l.id === targetId);
              rememberWorkspaceScroll();
              setReviewParent("library");
              setLectureId(targetId);
              setReviewSearchTarget(undefined);
              if (target?.slides[0]) setSlideId(target.slides[0].id);
              setAutoFinishLectureId(targetId);
              setPage("review");
              setLectureSavedNotice({ lecture: target });
            }
          })
          .catch(() => {});
      }
    };
    chrome.runtime.onMessage.addListener(onMsg);
    return () => chrome.runtime.onMessage.removeListener(onMsg);
  }, [rememberWorkspaceScroll]);

  // Sync live capture state from Chrome Extension storage (or localStorage dev fallback)
  useEffect(() => {
    const openActiveSession = (paused: boolean, targetLectureId?: string | null) => {
      const resolvedId = targetLectureId ?? null;
      rememberWorkspaceScroll();
      setReviewParent("library");
      setIsLiveCapturing(true);
      setIsLivePaused(paused);
      setLiveLectureId(resolvedId);
      setLectureId(resolvedId);
      setReviewSearchTarget(undefined);
      setPage("review");
    };

    if (typeof chrome !== "undefined" && chrome.storage && chrome.storage.local) {
      chrome.storage.local.get(
        ["isCapturing", "isPaused", "activeLectureId"],
        (result: Record<string, any>) => {
          if (result.isCapturing) {
            openActiveSession(Boolean(result.isPaused), result.activeLectureId);
          }
        },
      );

      const handleChange = (changes: Record<string, { newValue?: any }>, area: string) => {
        if (area !== "local") return;
        const discardedId = changes.lastDiscardedLectureId?.newValue;
        if (typeof discardedId === "string") {
          setLectures((current) => current.filter(({ id }) => id !== discardedId));
          setBookmarks((current) => current.filter(({ lectureId }) => lectureId !== discardedId));
          if (reviewLectureId.current === discardedId) {
            setLectureId(null);
            setSlideId(undefined);
            setReviewSearchTarget(undefined);
            setPage("library");
          }
        }
        if (changes.isCapturing) {
          if (changes.isCapturing.newValue) {
            openActiveSession(
              Boolean(changes.isPaused?.newValue),
              changes.activeLectureId?.newValue,
            );
          } else {
            setIsLiveCapturing(false);
            setIsLivePaused(false);
            setLiveLectureId(null);
          }
          refreshTriggerRef.current?.();
        } else if (changes.activeLectureId?.newValue) {
          setLiveLectureId(changes.activeLectureId.newValue);
          setLectureId(changes.activeLectureId.newValue);
          refreshTriggerRef.current?.();
        } else if (changes.isPaused) {
          setIsLivePaused(Boolean(changes.isPaused.newValue));
        }

        // Reliable MV3 real-time sync channel: whenever background.js writes a slide or caption,
        // chrome.storage.onChanged fires immediately even if BroadcastChannel was dropped.
        if (
          changes.lastSyncAt ||
          changes.slideCount ||
          changes.wordCount ||
          changes.activeSlideId
        ) {
          refreshTriggerRef.current?.();
        }
      };

      chrome.storage.onChanged?.addListener(handleChange);
      return () => chrome.storage.onChanged?.removeListener(handleChange);
    }

    try {
      const raw = localStorage.getItem("jotdown-extension-state");
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed.isCapturing) {
          openActiveSession(Boolean(parsed.isPaused), parsed.activeLectureId);
        }
      }
    } catch {
      // ignore
    }
  }, [rememberWorkspaceScroll]);

  // Persist each store independently to IndexedDB once hydrated
  useEffect(() => {
    if (!hydratedRef.current || lectures === lastSyncedLectures.current) return;
    lastSyncedLectures.current = lectures;
    // Never overwrite the active live-capturing lecture from the Dashboard (background.js owns its writes)
    const toPersist =
      isLiveCapturingRef.current && liveLectureIdRef.current
        ? lectures.filter((l) => l.id !== liveLectureIdRef.current)
        : lectures;
    if (toPersist.length === 0) return;
    jotdownApp.library
      .syncLectures(toPersist)
      .then(() => jotdownApp.library.broadcastSync("lectures"))
      .catch(() => {});
  }, [lectures]);

  useEffect(() => {
    if (!hydratedRef.current || folders === lastSyncedFolders.current) return;
    lastSyncedFolders.current = folders;
    jotdownApp.library
      .syncFolders(folders)
      .then(() => jotdownApp.library.broadcastSync("folders"))
      .catch(() => {});
  }, [folders]);

  useEffect(() => {
    if (!hydratedRef.current || appearance === lastSyncedAppearance.current) return;
    lastSyncedAppearance.current = appearance;
    jotdownApp.library
      .setDefaultAppearance(appearance)
      .then(() => jotdownApp.library.broadcastSync("appearance"))
      .catch(() => {});
  }, [appearance]);

  useEffect(() => {
    if (!hydratedRef.current || aiModel === lastSyncedAiModel.current) return;
    lastSyncedAiModel.current = aiModel;
    jotdownApp.library
      .setAiModel(aiModel)
      .then(() => jotdownApp.library.broadcastSync("aiModel"))
      .catch(() => {});
    if (typeof chrome !== "undefined" && chrome.runtime?.sendMessage) {
      chrome.runtime.sendMessage({ action: "SET_AI_MODEL", aiModel }, () => {
        void chrome.runtime.lastError;
      });
    }
  }, [aiModel]);

  const activeLectures = useMemo(() => lectures.filter((lecture) => !lecture.deleted), [lectures]);
  const activeBookmarks = useMemo(() => {
    const activeLectureIds = new Set(activeLectures.map(({ id }) => id));
    return bookmarks.filter((bookmark) => activeLectureIds.has(bookmark.lectureId));
  }, [activeLectures, bookmarks]);
  const savedItems = useMemo(() => savedNotesAndBookmarks(activeLectures, activeBookmarks), [activeLectures, activeBookmarks]);
  const lecture = activeLectures.find((item) => item.id === lectureId) || activeLectures[0];
  const reviewLecture = useMemo(() => {
    if (!lecture || studyNoteDrafts.size === 0) return lecture;
    const slides = lecture.slides.map((slide) => {
      const draft = studyNoteDrafts.get(studyNoteKey(lecture.id, slide.id));
      return draft && draft.html !== slide.personal ? { ...slide, personal: draft.html } : slide;
    });
    return slides.some((slide, index) => slide !== lecture.slides[index]) ? { ...lecture, slides } : lecture;
  }, [lecture, studyNoteDrafts]);
  const savedLecture = lectureSavedNotice?.lecture;

  const navigate = (target: Page) => {
    rememberWorkspaceScroll();
    if (target === "library" && page === "library") setLibraryFolderId(null);
    if (target === "bookmarks") refreshTriggerRef.current?.(true);
    setPage(target);
    setSidebarOpen(false);
    setReviewSearchTarget(undefined);
  };

  const changeLibraryFolder = (nextId: string | null) => {
    rememberWorkspaceScroll();
    setLibraryFolderId(nextId);
  };

  const openReview = (nextLecture: Lecture, nextSlideId?: string, searchTarget?: ReviewTarget) => {
    rememberWorkspaceScroll();
    const from = workspaceView.current;
    if (from) setReviewParent(from.page);
    setLectureId(nextLecture.id);
    setSlideId(nextSlideId || nextLecture.slides[0]?.id);
    setReviewSearchTarget(searchTarget && { ...searchTarget });
    setPage("review");
  };
  const openLecture = (nextLectureId: string, nextSlideId?: string, searchTarget?: ReviewTarget) => {
    const nextLecture = lectures.find((item) => item.id === nextLectureId);
    if (nextLecture) openReview(nextLecture, nextSlideId, searchTarget);
  };
  const changeReviewSlide = useCallback((id: string, target?: ReviewTarget) => {
    setSlideId(id);
    setReviewSearchTarget(target);
  }, []);

  const updateSlide = (slideId: string, fields: SlideEdits) => {
    setLectures((current) =>
      current.map((item) =>
        item.id === lecture.id
          ? {
              ...item,
              slides: item.slides.map((slide) =>
                slide.id === slideId
                  ? { ...slide, ...fields }
                  : slide,
              ),
            }
          : item,
      ),
    );
    // If editing the active live lecture, route user field edits through background.js's atomic write queue
    // so live transcript/slide writes are never clobbered.
    if (
      isLiveCapturing &&
      liveLectureId &&
      lecture.id === liveLectureId &&
      typeof chrome !== "undefined" &&
      chrome.runtime?.sendMessage
    ) {
      chrome.runtime.sendMessage(
        {
          action: "UPDATE_SLIDE_FIELDS",
          lectureId: lecture.id,
          slideId,
          fields,
        },
        () => {
          void chrome.runtime.lastError;
        },
      );
    }
  };

  const saveStudyNote = (lectureId: string, slideId: string, html: string, showAfterSave = false): Promise<boolean> => {
    const key = studyNoteKey(lectureId, slideId);
    const previous = studyNoteWrites.current.get(key);
    if (previous?.html === html) return previous.done;

    const showDraft = () => setStudyNoteDrafts((drafts) => new Map(drafts).set(key, { lectureId, slideId, html }));
    if (!showAfterSave) showDraft();
    const done = (previous?.done ?? Promise.resolve())
      .then(() => jotdownApp.library.saveSlideStudyNote(lectureId, slideId, html))
      .catch(() => false)
      .then((saved) => {
        if (studyNoteWrites.current.get(key)?.done === done) {
          studyNoteWrites.current.delete(key);
          if (saved) {
            if (showAfterSave) showDraft();
            refreshTriggerRef.current?.(workspaceView.current?.page === "bookmarks");
          } else if (!showAfterSave) {
            setToast({ message: "Could not save the study note. Try Save note again." });
          }
        }
        return saved;
      });
    studyNoteWrites.current.set(key, { html, done });
    return done;
  };

  const updateQuickNote = async (lectureId: string, slideId: string, noteId: string, text: string | null) => {
    if (text !== null && !text.trim()) {
      setToast({ message: "Write a quick note before saving." });
      return false;
    }
    const remove = text === null;
    const success = remove ? "Quick note deleted." : "Quick note saved.";
    const failure = remove ? "Could not delete the quick note." : "Could not save the quick note.";
    if (typeof chrome !== "undefined" && chrome.runtime?.sendMessage) {
      try {
        const result = await chrome.runtime.sendMessage({
          action: "UPDATE_SLIDE_QUICK_NOTE",
          lectureId,
          slideId,
          noteId,
          text,
          remove,
        });
        if (result?.status !== (remove ? "deleted" : "saved")) throw new Error(failure);
        refreshTriggerRef.current?.(true);
      } catch {
        setToast({ message: failure });
        return false;
      }
      setToast({ tone: "success", message: success });
      return true;
    }
    const targetSlide = lectures.find(({ id, deleted }) => id === lectureId && !deleted)?.slides.find(({ id }) => id === slideId);
    if (!targetSlide || !getSlideQuickNotes(targetSlide).some(({ id }) => id === noteId)) {
      setToast({ message: failure });
      return false;
    }
    setLectures((current) =>
      current.map((item) =>
        item.id === lectureId && !item.deleted
          ? {
              ...item,
              slides: item.slides.map((entry) => entry.id === slideId
                ? {
                    ...entry,
                    quickNote: undefined,
                    quickNotes: getSlideQuickNotes(entry).flatMap((note) =>
                      note.id === noteId ? (text === null ? [] : [{ ...note, text }]) : [note]
                    ),
                  }
                : entry),
            }
          : item,
      ),
    );
    setToast({ tone: "success", message: success });
    return true;
  };

  const notifyBookmarksChanged = () => {
    jotdownApp.library.broadcastSync("bookmarks");
    if (typeof chrome !== "undefined" && chrome.storage?.local) {
      const now = Date.now();
      void chrome.storage.local.set({ lastSyncAt: now, lastEntrySyncAt: now }).catch(() => {});
    }
  };

  const saveBookmark = async (bookmark: BookmarkType) => {
    await jotdownApp.library.saveBookmark(bookmark);
    setBookmarks((items) => items.some((item) => item.id === bookmark.id) ? items : [...items, bookmark]);
    notifyBookmarksChanged();
  };

  const saveHighlightedAnnotation = async (
    slide: Slide, kind: AnnotationKind, selection: HighlightSelection, text: string, id: string,
  ) => {
    const { highlight, timestamp, transcriptId, elapsedMs } = selection;
    const moment = { id, highlight, transcriptId, elapsedMs, createdAt: Date.now() };
    if (kind === "note") {
      if (!text.trim() || !await jotdownApp.library.saveSlideQuickNote(lecture.id, slide.id, { ...moment, text, time: timestamp })) return false;
      refreshTriggerRef.current?.(true);
    } else {
      await saveBookmark({
        ...moment,
        lectureId: lecture.id,
        slideId: slide.id,
        slideNumber: slide.number,
        title: slide.title,
        timestamp,
        source: "review",
        excerpt: highlight.text,
        note: text,
      });
    }
    setToast({ tone: "success", message: kind === "note" ? "Quick note saved." : "Bookmark saved." });
    return true;
  };

  const removeBookmark = async (bookmark: BookmarkType) => {
    try {
      await jotdownApp.library.removeBookmark(bookmark.id);
      setBookmarks((items) => items.filter((item) => item.id !== bookmark.id));
      notifyBookmarksChanged();
      setToast({
        tone: "success",
        message: "Bookmark removed.",
        action: "Undo",
        onAction: () => {
          void saveBookmark(bookmark).catch(() => setToast({ message: "Could not restore the bookmark." }));
        },
      });
    } catch {
      setToast({ message: "Could not remove the bookmark." });
    }
  };

  const saveBookmarkNote = async (id: string, note: string) => {
    const saved = await jotdownApp.library.updateBookmarkNote(id, note);
    if (saved) {
      setBookmarks((items) => items.map((item) => item.id === id ? { ...item, note } : item));
      notifyBookmarksChanged();
      setToast({ tone: "success", message: "Bookmark note saved." });
    }
    return saved;
  };

  const requestAnnotationEdit = (lectureId: string, annotation: SavedAnnotation) =>
    setEditingAnnotation({ lectureId, annotation });
  const requestAnnotationDelete = (lectureId: string, annotation: SavedAnnotation) => {
    if (annotation.kind === "bookmark") setBookmarkToDelete(annotation.bookmark);
    else setNoteToDelete({ kind: "quick", lectureId, slideId: annotation.slideId, noteId: annotation.noteId });
  };
  const requestStudyNoteDelete = (lectureId: string, slideId: string) =>
    setNoteToDelete({ kind: "study", lectureId, slideId });

  const counts = {
    review: 0,
    library: activeLectures.length,
    bookmarks: savedItems.length,
    shared: sharedIncomingCount,
    settings: 0,
  };

  const activeNav = page === "review" ? reviewParent : page;

  return (
    <div className={cx("app-shell", page === "settings" && "settings-shell")}>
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
              {group.items.map((item) => (
                <button
                  className={cx("nav-item", activeNav === item.id && "nav-item-active")}
                  key={item.id}
                  aria-current={page === item.id ? "page" : activeNav === item.id ? "location" : undefined}
                  onClick={() => navigate(item.id)}
                >
                  <item.icon size={18} />
                  <span>{item.label}</span>
                  {counts[item.id] > 0 && <span className="nav-count">{counts[item.id]}</span>}
                </button>
              ))}
            </div>
          ))}
        </nav>
      </aside>

      <main className={cx("main-shell", page === "shared" && "shared-shell",
        (page === "library" || page === "bookmarks") && "results-shell",
        page === "review" && Boolean(lecture?.slides.length) && "review-shell")}>
        <header className="topbar">
          <button
            className="icon-btn"
            onClick={() => setSidebarOpen(true)}
            aria-label="Open navigation"
          >
            <Menu size={19} />
          </button>
        </header>

        <div className={page === "shared" ? "page-wrap shared-page-wrap" : "page-wrap"}>
          <div className="review-route" hidden={page !== "review"}>
            {reviewLecture ? (
              <ReviewPage
                key={reviewLecture.id}
                lecture={reviewLecture}
                visible={page === "review"}
                backDestination={backDestinations[reviewParent]}
                onBack={() => navigate(reviewParent)}
                initialSlideId={slideId}
                searchTarget={reviewSearchTarget}
                bookmarks={activeBookmarks}
                appearance={Object.prototype.hasOwnProperty.call(lectureAppearances, reviewLecture.id)
                  ? lectureAppearances[reviewLecture.id]
                  : defaultAppearance}
                liveStatus={
                  isLiveCapturing && lecture.id === liveLectureId
                    ? isLivePaused
                      ? "paused"
                      : "active"
                    : null
                }
                aiModel={aiModel}
                autoFinish={autoFinishLectureId === lecture.id}
                onAutoFinishConsumed={() => setAutoFinishLectureId((current) => current === lecture.id ? null : current)}
                onSlideChange={changeReviewSlide}
                onUpdateSlide={updateSlide}
                onSaveStudyNote={(id, html) => saveStudyNote(lecture.id, id, html)}
                annotationDialogOpen={Boolean(editingAnnotation || noteToDelete || bookmarkToDelete)}
                onEditAnnotation={(annotation) => requestAnnotationEdit(lecture.id, annotation)}
                onDeleteAnnotation={(annotation) => requestAnnotationDelete(lecture.id, annotation)}
                onDeleteStudyNote={(id) => requestStudyNoteDelete(lecture.id, id)}
                onSaveHighlight={saveHighlightedAnnotation}
                onApplyAppearance={async (next) => {
                  await jotdownApp.library.saveLectureAppearance(reviewLecture.id, next);
                  setLectureAppearances((current) => ({ ...current, [reviewLecture.id]: next }));
                  refreshTriggerRef.current?.(true);
                }}
                toast={setToast}
              />
            ) : (
              <EmptyState
                icon={BookOpen}
                title="No lectures available to review"
                text="Capture a lecture using the JotDown extension or restore lectures from My Library."
                action={
                  <Button variant="secondary" onClick={() => navigate("library")}>
                    Open My Library
                  </Button>
                }
              />
            )}
          </div>
          <div className="results-route" hidden={page !== "library"}>
            <LibraryPage
              visible={page === "library"}
              resultsScrollRef={resultsScrollRef}
              lectures={lectures}
              bookmarks={activeBookmarks}
              folders={folders}
              openFolderId={openFolderId}
              onFolderChange={changeLibraryFolder}
              activeCaptureId={isLiveCapturing ? liveLectureId : null}
              onOpenLecture={openLecture}
              onCapture={() =>
                setToast({
                  message:
                    "Click the JotDown extension icon in your browser toolbar to start capturing a lecture.",
                })
              }
              onChange={setLectures}
              onFoldersChange={setFolders}
              toast={setToast}
            />
          </div>
          <div className="results-route" hidden={page !== "bookmarks"}>
            <NotesBookmarksPage
              visible={page === "bookmarks"}
              resultsScrollRef={resultsScrollRef}
              lectures={activeLectures}
              folders={folders}
              items={savedItems}
              onOpen={openLecture}
              onEditAnnotation={requestAnnotationEdit}
              onDeleteAnnotation={requestAnnotationDelete}
              onDeleteStudyNote={requestStudyNoteDelete}
            />
          </div>
          <div hidden={page !== "shared"} className={page === "shared" ? "flex min-h-0 flex-1" : undefined}>
            <SharedSpace
              lectures={activeLectures}
              folders={folders}
              toast={setToast}
              onLibrary={() => navigate("library")}
              onOpenLecture={(nextId) => openLecture(nextId)}
              onReceiveLecture={(receivedLecture, fromName) => {
                setLectures((prev) => [receivedLecture, ...prev]);
                setToast({
                  tone: "success",
                  message: `Received "${receivedLecture.title}" from ${fromName} — saved in My Library.`,
                  action: "Open",
                  onAction: () => openReview(receivedLecture),
                });
              }}
              onIncomingCountChange={setSharedIncomingCount}
            />
          </div>
          <div hidden={page !== "settings"}>
            <SettingsPage
              visible={page === "settings"}
              lectures={lectures}
              bookmarks={bookmarks}
              folders={folders}
              appearance={appearance}
              aiModel={aiModel}
              onAiModelChange={(nextModel) => {
                setAiModel(nextModel);
                setToast({ tone: "success", message: `Local AI model set to ${nextModel}.` });
              }}
              onRestore={(data) => {
                return jotdownApp.library
                  .restoreBackup({
                    lectures: data.lectures,
                    bookmarks: data.bookmarks,
                    folders: data.folders,
                    appearance: data.appearance,
                    lectureAppearances: data.lectureAppearances,
                    aiModel: data.aiModel,
                    whisperMode: data.whisperMode,
                  })
                  .then((snapshot) => {
                    lastSyncedLectures.current = snapshot.lectures;
                    lastSyncedFolders.current = snapshot.folders;
                    lastSyncedAppearance.current = snapshot.appearance;
                    lastSyncedAiModel.current = snapshot.aiModel;
                    setLectures(snapshot.lectures);
                    setStudyNoteDrafts(new Map());
                    setBookmarks(snapshot.bookmarks);
                    setFolders(snapshot.folders);
                    setAppearance(snapshot.appearance);
                    setLectureAppearances(snapshot.lectureAppearances);
                    setAiModel(snapshot.aiModel);
                    setToast({ tone: "success", message: "Backup restored to IndexedDB successfully." });
                  })
                  .catch(() => {
                    setToast({ message: "Failed to restore backup to IndexedDB." });
                  });
              }}
              onChange={setLectures}
              toast={setToast}
            />
          </div>
        </div>
      </main>

      {lectureSavedNotice && (
        <ConfirmationDialog
          key={savedLecture?.id ?? "lecture-saved"}
          title="Lecture saved!"
          summary={savedLecture && {
            title: savedLecture.title,
            detail: `${savedLecture.duration} recorded · ${savedLecture.slideCount} ${savedLecture.slideCount === 1 ? "slide" : "slides"}`,
          }}
          description="You can find this recording in My Library."
          mascotMood="success"
          acknowledgeOnly
          confirmLabel="Done"
          onClose={() => setLectureSavedNotice(null)}
        />
      )}
      {bookmarkToDelete && (
        <DeleteConfirmation
          title="Delete this bookmark?"
          description="This will remove the saved bookmark from your list."
          onConfirm={() => removeBookmark(bookmarkToDelete)}
          onClose={() => setBookmarkToDelete(null)}
        />
      )}
      {noteToDelete && (
        <DeleteConfirmation
          title={noteToDelete.kind === "quick" ? "Delete this quick note?" : "Clear this study note?"}
          description={noteToDelete.kind === "quick" ? "This note will be removed from the slide." : "This will remove your study note from this slide."}
          onConfirm={async () => {
            const { kind, lectureId, slideId } = noteToDelete;
            const deleted = kind === "quick"
              ? await updateQuickNote(lectureId, slideId, noteToDelete.noteId, null)
              : await saveStudyNote(lectureId, slideId, "", true);
            if (!deleted) throw new Error("Could not delete the note.");
            if (kind === "study") setToast({ tone: "success", message: "Study note cleared." });
          }}
          onClose={() => setNoteToDelete(null)}
        />
      )}
      {editingAnnotation && (
        <AnnotationEditor
          key={editingAnnotation.annotation.key}
          kind={editingAnnotation.annotation.kind}
          text={editingAnnotation.annotation.text}
          passage={editingAnnotation.annotation.highlight?.text}
          onClose={() => setEditingAnnotation(null)}
          onSave={(text) => {
            const { annotation, lectureId } = editingAnnotation;
            return annotation.kind === "bookmark"
              ? saveBookmarkNote(annotation.bookmark.id, text)
              : updateQuickNote(lectureId, annotation.slideId, annotation.noteId, text);
          }}
        />
      )}
    </div>
  );
}

export default App;
