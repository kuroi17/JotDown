import { useEffect, useMemo, useRef, useState } from "react";
import { prewarmLocalAiIfCached } from "./ai/localPolisher";
import {
  ACTIVE_RECORDING_ID,
  Button,
  cx,
  EmptyState,
  LEGACY_STORAGE_KEY,
  Logo,
  navGroups,
  type Page,
  type Toast,
} from "./components/DashboardPrimitives";
import { BookOpen, CheckCircle2, Menu, X } from "./components/Icons";
import SharedSpace from "./components/SharedSpace";
import {
  defaultAppearance,
  getSlideQuickNotes,
  seedBookmarks,
  seedFolders,
  seedLectures,
  type Appearance,
  type Bookmark as BookmarkType,
  type Lecture,
  type LibraryFolder,
  type Slide,
} from "./data";
import {
  broadcastSync,
  deleteBookmark,
  deleteLectureAudio,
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
import { ReviewPage } from "./pages/ReviewPage";
import { BookmarksPage, SearchPage } from "./pages/SearchAndBookmarksPage";
import { SettingsPage } from "./pages/SettingsPages";

function App() {
  const initialParams = useMemo(() => {
    const params = new URLSearchParams(window.location.search);
    return {
      arrivedFromCapture: params.get("captured") === "1",
      capturedLectureId: params.get("lectureId"),
    };
  }, []);
  const { arrivedFromCapture, capturedLectureId } = initialParams;
  const [lectures, setLectures] = useState<Lecture[]>(seedLectures);
  const [bookmarks, setBookmarks] = useState<BookmarkType[]>(seedBookmarks);
  const [appearance, setAppearance] = useState<Appearance>(defaultAppearance);
  const [folders, setFolders] = useState<LibraryFolder[]>(seedFolders);
  const [aiModel, setAiModel] = useState<LocalAiModelId>("Qwen2.5-0.5B-Instruct");
  const [page, setPage] = useState<Page>(arrivedFromCapture ? "review" : "library");
  const [reviewOrigin, setReviewOrigin] = useState<"library" | "search" | "bookmarks">("library");
  const [lectureId, setLectureId] = useState(capturedLectureId || ACTIVE_RECORDING_ID);
  const [liveLectureId, setLiveLectureId] = useState<string | null>(null);
  const [slideId, setSlideId] = useState(() => {
    const active = seedLectures.find((item) => item.id === (capturedLectureId || ACTIVE_RECORDING_ID));
    return active?.slides[0]?.id || "l1-s1";
  });
  const [isLiveCapturing, setIsLiveCapturing] = useState(false);
  const [isLivePaused, setIsLivePaused] = useState(false);
  const [autoFinishLectureId, setAutoFinishLectureId] = useState<string | null>(
    arrivedFromCapture && capturedLectureId ? capturedLectureId : null,
  );
  const [toast, setToast] = useState<Toast | null>(
    arrivedFromCapture ? { message: "Lecture saved locally and ready to review." } : null,
  );
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sharedIncomingCount, setSharedIncomingCount] = useState(0);

  const hydratedRef = useRef(false);
  const liveLectureIdRef = useRef<string | null>(null);
  const isLiveCapturingRef = useRef(false);
  const lastSyncedLectures = useRef<Lecture[]>(seedLectures);
  const lastSyncedFolders = useRef<LibraryFolder[]>(seedFolders);
  const lastSyncedAppearance = useRef<Appearance>(defaultAppearance);
  const lastSyncedAiModel = useRef<LocalAiModelId>("Qwen2.5-0.5B-Instruct");
  const refreshTriggerRef = useRef<(() => void) | null>(null);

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
              setLectureId(targetId);
              if (target?.slides[0]) setSlideId(target.slides[0].id);
              setAutoFinishLectureId(targetId);
              setReviewOrigin("library");
              setPage("review");
              setToast({ message: "Lecture saved locally and ready to review." });
            }
          })
          .catch(() => {});
      }
    };
    chrome.runtime.onMessage.addListener(onMsg);
    return () => chrome.runtime.onMessage.removeListener(onMsg);
  }, []);

  // Sync live capture state from Chrome Extension storage (or localStorage dev fallback)
  useEffect(() => {
    const openActiveSession = (paused: boolean, targetLectureId?: string | null) => {
      const resolvedId = targetLectureId || ACTIVE_RECORDING_ID;
      setIsLiveCapturing(true);
      setIsLivePaused(paused);
      setLiveLectureId(resolvedId);
      setLectureId(resolvedId);
      setReviewOrigin("library");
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
  }, []);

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

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 5000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const activeLectures = lectures.filter((lecture) => !lecture.deleted);
  const lecture = activeLectures.find((item) => item.id === lectureId) || activeLectures[0];

  const navigate = (target: Page) => {
    setPage(target);
    setSidebarOpen(false);
  };

  const openLecture = (nextLectureId: string, nextSlideId?: string) => {
    const nextLecture = lectures.find((item) => item.id === nextLectureId);
    if (!nextLecture) return;
    if (page === "library" || page === "search" || page === "bookmarks") setReviewOrigin(page);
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
      return;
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
        return;
      }
      setToast({ message: success });
      return;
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
    }
    return saved;
  };

  const addBookmark = async (
    currentLecture: Lecture,
    slide: Slide,
    category: BookmarkType["category"] = "Definitions",
  ) => {
    const existing = bookmarks.find(
      (item) => item.lectureId === currentLecture.id && item.slideId === slide.id,
    );
    if (existing) {
      await removeBookmark(existing);
      return;
    }
    try {
      await saveBookmark({
        id: `b-${Date.now()}`,
        lectureId: currentLecture.id,
        slideId: slide.id,
        title: slide.title,
        category,
        timestamp: slide.time,
        excerpt: slide.transcript[0]?.text || "Saved lecture moment",
      });
      setToast({ message: "Moment added to bookmarks." });
    } catch {
      setToast({ message: "Could not save the bookmark." });
    }
  };

  const counts = {
    review: 0,
    library: activeLectures.length,
    search: 0,
    bookmarks: bookmarks.length,
    shared: sharedIncomingCount,
    settings: 0,
  };

  const activeNav = page === "review" ? "library" : page;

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
                    className={cx("nav-item", activeNav === item.id && "nav-item-active")}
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
      </aside>

      <main className="main-shell">
        <header className="topbar">
          <div className="topbar-leading">
            <button
              className="icon-btn menu-btn"
              onClick={() => setSidebarOpen(true)}
              aria-label="Open navigation"
            >
              <Menu size={19} />
            </button>
          </div>
          <div className="top-actions" />
        </header>

        <div className="page-wrap">
          <div hidden={page !== "review"}>
            {lecture ? (
              <ReviewPage
                lecture={lecture}
                initialSlideId={slideId}
                bookmarks={bookmarks}
                appearance={appearance}
                locationLabel={
                  folders.find((folder) => folder.id === lecture.folderId)?.name || "Recordings"
                }
                liveStatus={
                  isLiveCapturing && lecture.id === (liveLectureId || ACTIVE_RECORDING_ID)
                    ? isLivePaused
                      ? "paused"
                      : "active"
                    : null
                }
                aiModel={aiModel}
                autoFinish={autoFinishLectureId === lecture.id}
                onAutoFinishConsumed={() => setAutoFinishLectureId(null)}
                onBack={() => setPage(reviewOrigin)}
                onSlideChange={setSlideId}
                onUpdateSlide={updateSlide}
                onUpdateQuickNote={updateQuickNote}
                onBookmark={(slide) => addBookmark(lecture, slide)}
                onApplyAppearance={(next) => {
                  setAppearance(next);
                  setToast({ message: "Note appearance saved locally." });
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
              lectures={lectures}
              bookmarks={bookmarks}
              folders={folders}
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
          <div hidden={page !== "search"}>
            <SearchPage lectures={activeLectures} bookmarks={bookmarks} onOpen={openLecture} />
          </div>
          <div hidden={page !== "bookmarks"}>
            <BookmarksPage
              lectures={activeLectures}
              bookmarks={bookmarks}
              onOpen={openLecture}
              onSaveNote={saveBookmarkNote}
              onRemove={removeBookmark}
            />
          </div>
          <div hidden={page !== "shared"}>
            <SharedSpace
              lectures={activeLectures}
              folders={folders}
              onLibrary={() => navigate("library")}
              onOpenLecture={(nextId) => openLecture(nextId)}
              onReceiveLecture={(receivedLecture, fromName) => {
                setLectures((prev) => [receivedLecture, ...prev]);
                setToast({
                  message: `Received "${receivedLecture.title}" from ${fromName} — saved in My Library.`,
                  action: "Open",
                  onAction: () => {
                    setLectureId(receivedLecture.id);
                    setSlideId(receivedLecture.slides[0]?.id || "");
                    setReviewOrigin("library");
                    setPage("review");
                  },
                });
              }}
              onIncomingCountChange={setSharedIncomingCount}
            />
          </div>
          <div hidden={page !== "settings"}>
            <SettingsPage
              lectures={lectures}
              bookmarks={bookmarks}
              folders={folders}
              appearance={appearance}
              aiModel={aiModel}
              onAiModelChange={(nextModel) => {
                setAiModel(nextModel);
                setToast({ message: `Local AI model set to ${nextModel}.` });
              }}
              onRestore={(data) => {
                importBackupJson({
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
                    setToast({ message: "Backup restored to IndexedDB successfully." });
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

export default App;
