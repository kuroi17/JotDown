import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { prewarmLocalAiIfCached } from "./ai/localPolisher";
import {
  Button,
  cx,
  EmptyState,
  LEGACY_STORAGE_KEY,
  Logo,
  navGroups,
  type Page,
} from "./components/DashboardPrimitives";
import DeleteConfirmation from "./components/DeleteConfirmation";
import { BookOpen, Menu, X } from "./components/Icons";
import { useToast } from "./components/useToast";
import SharedSpace from "./components/SharedSpace";
import {
  defaultAppearance,
  getSlideQuickNotes,
  isReviewBookmark,
  seedFolders,
  type Appearance,
  type Bookmark as BookmarkType,
  type Lecture,
  type LibraryFolder,
  type Slide,
} from "./data";
import { findAnnotationTranscript } from "./lectureAnnotations";
import {
  broadcastSync,
  deleteBookmark,
  importBackupJson,
  loadOrSeedDatabase,
  putBookmark,
  readFullSnapshot,
  setMeta,
  subscribeSync,
  syncFolders,
  syncLectures,
  updateBookmarkNote,
  type LocalAiModelId,
} from "./db/jotdownDb";
import { LibraryPage } from "./pages/LibraryPage";
import { ReviewPage, type ReviewTarget } from "./pages/ReviewPage";
import { BookmarksPage } from "./pages/BookmarksPage";
import { SettingsPage } from "./pages/SettingsPages";

type WorkspacePage = Exclude<Page, "review">;

const backDestinations: Record<WorkspacePage, string> = {
  library: "Library",
  bookmarks: "Bookmarks",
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
  const [bookmarks, setBookmarks] = useState<BookmarkType[]>([]);
  const [bookmarkToDelete, setBookmarkToDelete] = useState<BookmarkType | null>(null);
  const [appearance, setAppearance] = useState<Appearance>(defaultAppearance);
  const [folders, setFolders] = useState<LibraryFolder[]>(seedFolders);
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
  const setToast = useToast(
    arrivedFromCapture ? { tone: "success", message: "Lecture saved!" } : null,
  );
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [libraryFolderId, setLibraryFolderId] = useState<string | null>(null);
  const [sharedIncomingCount, setSharedIncomingCount] = useState(0);
  const openFolderId = folders.some(({ id }) => id === libraryFolderId) ? libraryFolderId : null;
  const workspaceKey = page === "library" && openFolderId ? `folder:${openFolderId}` : page;
  const workspaceView = useRef<{ page: WorkspacePage; key: string } | null>(null);
  const workspaceScroll = useRef(new Map<string, number>());

  const rememberWorkspaceScroll = useCallback(() => {
    const view = workspaceView.current;
    if (view) workspaceScroll.current.set(view.key, window.scrollY);
  }, []);

  useLayoutEffect(() => {
    workspaceView.current = page === "review" ? null : { page, key: workspaceKey };
    window.scrollTo({ top: workspaceScroll.current.get(workspaceKey) ?? 0, behavior: "instant" });
  }, [page, workspaceKey]);

  const hydratedRef = useRef(false);
  const liveLectureIdRef = useRef<string | null>(null);
  const isLiveCapturingRef = useRef(false);
  const lastSyncedLectures = useRef(lectures);
  const lastSyncedFolders = useRef<LibraryFolder[]>(seedFolders);
  const lastSyncedAppearance = useRef<Appearance>(defaultAppearance);
  const lastSyncedAiModel = useRef<LocalAiModelId>("Qwen2.5-0.5B-Instruct");
  const refreshTriggerRef = useRef<(() => void) | null>(null);
  const pendingSlideBookmarks = useRef(new Set<string>());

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
      aiModel: LocalAiModelId;
    }) => {
      if (cancelled) return;
      lastSyncedLectures.current = snapshot.lectures;
      lastSyncedFolders.current = snapshot.folders;
      lastSyncedAppearance.current = snapshot.appearance;
      lastSyncedAiModel.current = snapshot.aiModel;
      setLectures(snapshot.lectures);
      setBookmarks(snapshot.bookmarks);
      setFolders(snapshot.folders);
      setAppearance(snapshot.appearance);
      setAiModel(snapshot.aiModel);
    };

    const runSnapshotRefresh = () => {
      const seq = ++refreshSeq;
      readFullSnapshot({
        skipWriteBackLectureId: isLiveCapturingRef.current ? liveLectureIdRef.current : null,
      })
        .then((snapshot) => {
          // Drop stale out-of-order reads so an older read can never overwrite a newer one
          if (cancelled || seq !== refreshSeq) return;
          applySnapshot(snapshot);
        })
        .catch(() => {});
    };

    const scheduleRefresh = () => {
      if (refreshTimer !== null) window.clearTimeout(refreshTimer);
      refreshTimer = window.setTimeout(() => {
        refreshTimer = null;
        runSnapshotRefresh();
      }, 100);
    };
    refreshTriggerRef.current = scheduleRefresh;

    loadOrSeedDatabase(LEGACY_STORAGE_KEY)
      .then((snapshot) => {
        if (cancelled) return;
        applySnapshot(snapshot);
        hydratedRef.current = true;
      })
      .catch(() => {
        if (cancelled) return;
        hydratedRef.current = true;
      });

    const unsubscribe = subscribeSync(() => {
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
  }, []);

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
    prewarmLocalAiIfCached(aiModel);
  }, [aiModel]);

  // Open newly captured lecture without reloading the tab (keeps Local AI Web Worker hot in GPU memory)
  useEffect(() => {
    if (typeof chrome === "undefined" || !chrome.runtime?.onMessage) return;
    const onMsg = (msg: any) => {
      if (msg?.action === "OPEN_CAPTURED_LECTURE") {
        readFullSnapshot()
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
              setToast({ tone: "success", message: "Lecture saved!" });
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
    syncLectures(toPersist)
      .then(() => broadcastSync("lectures"))
      .catch(() => {});
  }, [lectures]);

  useEffect(() => {
    if (!hydratedRef.current || folders === lastSyncedFolders.current) return;
    lastSyncedFolders.current = folders;
    syncFolders(folders)
      .then(() => broadcastSync("folders"))
      .catch(() => {});
  }, [folders]);

  useEffect(() => {
    if (!hydratedRef.current || appearance === lastSyncedAppearance.current) return;
    lastSyncedAppearance.current = appearance;
    setMeta("appearance", appearance)
      .then(() => broadcastSync("appearance"))
      .catch(() => {});
  }, [appearance]);

  useEffect(() => {
    if (!hydratedRef.current || aiModel === lastSyncedAiModel.current) return;
    lastSyncedAiModel.current = aiModel;
    setMeta("aiModel", aiModel)
      .then(() => broadcastSync("aiModel"))
      .catch(() => {});
    if (typeof chrome !== "undefined" && chrome.runtime?.sendMessage) {
      chrome.runtime.sendMessage({ action: "SET_AI_MODEL", aiModel }, () => {
        void chrome.runtime.lastError;
      });
    }
  }, [aiModel]);

  const activeLectures = lectures.filter((lecture) => !lecture.deleted);
  const activeLectureIds = new Set(activeLectures.map(({ id }) => id));
  const activeBookmarks = bookmarks.filter((bookmark) => activeLectureIds.has(bookmark.lectureId));
  const lecture = activeLectures.find((item) => item.id === lectureId) || activeLectures[0];

  const navigate = (target: Page) => {
    rememberWorkspaceScroll();
    if (target === "library" && page === "library") setLibraryFolderId(null);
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

  const updateSlide = (nextSlide: Slide) => {
    setLectures((current) =>
      current.map((item) =>
        item.id === lecture.id
          ? {
              ...item,
              slides: item.slides.map((slide) =>
                slide.id === nextSlide.id
                  ? { ...nextSlide, quickNote: slide.quickNote, quickNotes: slide.quickNotes }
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
          slideId: nextSlide.id,
          fields: {
            polished: nextSlide.polished,
            personal: nextSlide.personal,
            title: nextSlide.title,
            transcript: nextSlide.transcript,
          },
        },
        () => {
          void chrome.runtime.lastError;
        },
      );
    }
  };

  const updateQuickNote = async (slide: Slide, noteId: string, text: string | null) => {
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
          lectureId: lecture.id,
          slideId: slide.id,
          noteId,
          text,
          remove,
        });
        if (result?.status !== (remove ? "deleted" : "saved")) throw new Error(failure);
        refreshTriggerRef.current?.();
      } catch {
        setToast({ message: failure });
        return false;
      }
      setToast({ tone: "success", message: success });
      return true;
    }
    setLectures((current) =>
      current.map((item) =>
        item.id === lecture.id
          ? {
              ...item,
              slides: item.slides.map((entry) => entry.id === slide.id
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
    broadcastSync("bookmarks");
    if (typeof chrome !== "undefined" && chrome.storage?.local) {
      const now = Date.now();
      void chrome.storage.local.set({ lastSyncAt: now, lastEntrySyncAt: now }).catch(() => {});
    }
  };

  const saveBookmark = async (bookmark: BookmarkType) => {
    await putBookmark(bookmark);
    setBookmarks((items) => items.some((item) => item.id === bookmark.id) ? items : [...items, bookmark]);
    notifyBookmarksChanged();
  };

  const removeBookmark = async (bookmark: BookmarkType) => {
    try {
      await deleteBookmark(bookmark.id);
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
    const saved = await updateBookmarkNote(id, note);
    if (saved) {
      setBookmarks((items) => items.map((item) => item.id === id ? { ...item, note } : item));
      notifyBookmarksChanged();
      setToast({ tone: "success", message: "Bookmark note saved." });
    }
    return saved;
  };

  const addBookmark = async (currentLecture: Lecture, slide: Slide) => {
    const existing = bookmarks.find(
      (item) => item.lectureId === currentLecture.id && item.slideId === slide.id && isReviewBookmark(item),
    );
    if (existing) {
      setBookmarkToDelete(existing);
      return;
    }
    const key = `${currentLecture.id}:${slide.id}`;
    if (pendingSlideBookmarks.current.has(key)) return;
    pendingSlideBookmarks.current.add(key);
    try {
      const createdAt = Date.now();
      await saveBookmark({
        id: `b-${crypto.randomUUID()}`,
        lectureId: currentLecture.id,
        slideId: slide.id,
        title: slide.title,
        timestamp: slide.time,
        transcriptId: findAnnotationTranscript(slide, slide.time)?.id,
        slideNumber: slide.number,
        source: "review",
        excerpt: slide.transcript[0]?.text || "Saved lecture moment",
        createdAt,
      });
      setToast({ tone: "success", message: "Moment added to bookmarks." });
    } catch {
      setToast({ message: "Could not save the bookmark." });
    } finally {
      pendingSlideBookmarks.current.delete(key);
    }
  };

  const counts = {
    review: 0,
    library: activeLectures.length,
    bookmarks: activeBookmarks.length,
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
        <div className="sidebar-workspace">
          <span className="sidebar-workspace-avatar" aria-hidden="true">JD</span>
          <div>
            <strong>Student Workspace</strong>
            <small>Student profile</small>
          </div>
        </div>
      </aside>

      <main className={page === "shared" ? "main-shell shared-shell" : "main-shell"}>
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
          <div hidden={page !== "review"}>
            {lecture ? (
              <ReviewPage
                lecture={lecture}
                backDestination={backDestinations[reviewParent]}
                onBack={() => navigate(reviewParent)}
                initialSlideId={slideId}
                searchTarget={reviewSearchTarget}
                bookmarks={activeBookmarks}
                appearance={appearance}
                liveStatus={
                  isLiveCapturing && lecture.id === liveLectureId
                    ? isLivePaused
                      ? "paused"
                      : "active"
                    : null
                }
                aiModel={aiModel}
                autoFinish={autoFinishLectureId === lecture.id}
                onAutoFinishConsumed={() => setAutoFinishLectureId(null)}
                onSlideChange={changeReviewSlide}
                onUpdateSlide={updateSlide}
                onUpdateQuickNote={updateQuickNote}
                onBookmark={(slide) => addBookmark(lecture, slide)}
                onSaveBookmarkNote={saveBookmarkNote}
                onRemoveBookmark={setBookmarkToDelete}
                onApplyAppearance={(next) => {
                  setAppearance(next);
                  setToast({ tone: "success", message: "Note appearance saved locally." });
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
          <div hidden={page !== "library"}>
            <LibraryPage
              visible={page === "library"}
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
          <div hidden={page !== "bookmarks"}>
            <BookmarksPage
              lectures={activeLectures}
              bookmarks={activeBookmarks}
              onOpen={openLecture}
              onSaveNote={saveBookmarkNote}
              onRemove={setBookmarkToDelete}
            />
          </div>
          <div hidden={page !== "shared"} className={page === "shared" ? "flex flex-1" : undefined}>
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
                return importBackupJson({
                  lectures: data.lectures,
                  bookmarks: data.bookmarks,
                  folders: data.folders,
                  appearance: data.appearance,
                  aiModel: data.aiModel,
                  whisperMode: data.whisperMode,
                })
                  .then((snapshot) => {
                    lastSyncedLectures.current = snapshot.lectures;
                    lastSyncedFolders.current = snapshot.folders;
                    lastSyncedAppearance.current = snapshot.appearance;
                    lastSyncedAiModel.current = snapshot.aiModel;
                    setLectures(snapshot.lectures);
                    setBookmarks(snapshot.bookmarks);
                    setFolders(snapshot.folders);
                    setAppearance(snapshot.appearance);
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

      {bookmarkToDelete && (
        <DeleteConfirmation
          title="Delete this bookmark?"
          description="This will remove the saved bookmark from your list."
          onConfirm={() => removeBookmark(bookmarkToDelete)}
          onClose={() => setBookmarkToDelete(null)}
        />
      )}
    </div>
  );
}

export default App;
