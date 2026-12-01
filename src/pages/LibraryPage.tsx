import { useEffect, useMemo, useRef, useState, type CSSProperties, type Dispatch, type SetStateAction } from "react";
import {
  Button,
  cx,
  EmptyState,
  formatDate,
  RenameModal,
  RowActionsDropdown,
  SlideArtwork,
  type Toast,
} from "../components/DashboardPrimitives";
import DeleteConfirmation from "../components/DeleteConfirmation";
import BackButton from "../components/BackButton";
import {
  Bookmark,
  CalendarDays,
  Clock3,
  FileText,
  FolderOpen,
  Palette,
  Plus,
  Trash2,
  X,
} from "../components/Icons";
import type { Bookmark as BookmarkType, Lecture, LibraryFolder } from "../data";
import { deleteLectureAudio } from "../db/jotdownDb";
import { downloadLectureMarkdown, printLecturePdf } from "./lectureExport";
import {
  FolderCard,
  folderColors,
  FolderEditorModal,
  FolderGlyph,
  LibraryToolbar,
  MoveLectureModal,
} from "./LibraryModals";
import { defaultNotesSearchFilters, NotesSearch, useNotesSearch } from "./LibraryNotesSearch";
import type { ReviewTarget } from "./ReviewPage";

const recordingMonthFormatter = new Intl.DateTimeFormat("en-US", {
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

type LectureAction = { kind: "move" | "delete"; ids: string[]; bulk?: boolean };

const defaultSearch = { query: "", sort: "updated", notesFilters: defaultNotesSearchFilters };

export function LibraryPage({
  visible,
  lectures,
  bookmarks,
  folders,
  openFolderId,
  onFolderChange,
  activeCaptureId,
  onOpenLecture,
  onCapture,
  onChange,
  onFoldersChange,
  toast,
}: {
  visible: boolean;
  lectures: Lecture[];
  bookmarks: BookmarkType[];
  folders: LibraryFolder[];
  openFolderId: string | null;
  onFolderChange: (id: string | null) => void;
  activeCaptureId: string | null;
  onOpenLecture: (lectureId: string, slideId?: string, target?: ReviewTarget) => void;
  onCapture: () => void;
  onChange: Dispatch<SetStateAction<Lecture[]>>;
  onFoldersChange: (folders: LibraryFolder[]) => void;
  toast: (toast: Toast) => void;
}) {
  const [searchByFolder, setSearchByFolder] = useState(() => new Map<string | null, typeof defaultSearch>());
  const [folderSort, setFolderSort] = useState("updated");
  const [libraryView, setLibraryView] = useState<"recordings" | "folders">("recordings");
  const [editor, setEditor] = useState<"create" | "edit" | null>(null);
  const [editingFolder, setEditingFolder] = useState<LibraryFolder | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[] | null>(null);
  const selectionToggleRef = useRef<HTMLButtonElement>(null);
  const [lectureAction, setLectureAction] = useState<LectureAction | null>(null);
  const [renameLectureTarget, setRenameLectureTarget] = useState<Lecture | null>(null);
  const [deleteFolderTarget, setDeleteFolderTarget] = useState<LibraryFolder | null>(null);
  const { query, sort, notesFilters } = searchByFolder.get(openFolderId) ?? defaultSearch;

  const updateSearch = (changes: Partial<typeof defaultSearch>) => {
    setSearchByFolder((current) => {
      const next = new Map(current);
      next.set(openFolderId, { ...(current.get(openFolderId) ?? defaultSearch), ...changes });
      return next;
    });
  };
  const changeRecordingSort = (sort: string) => updateSearch({ sort });

  useEffect(() => {
    setSelectedIds(null);
  }, [openFolderId]);

  useEffect(() => {
    if (!visible) setSelectedIds(null);
  }, [visible]);

  const active = useMemo(() => lectures.filter((lecture) => !lecture.deleted), [lectures]);
  const titleQuery = query.trim().toLowerCase();
  const searching = Boolean(titleQuery);
  const orderedFolders = [...folders].sort((a, b) => a.order - b.order);
  const currentFolder = folders.find((folder) => folder.id === openFolderId);
  const folderRecordings = useMemo(
    () => active.filter((lecture) => lecture.folderId === openFolderId),
    [active, openFolderId],
  );
  const unassignedRecordings = active.filter(
    (lecture) => !lecture.folderId || !folders.some((folder) => folder.id === lecture.folderId),
  );
  const searchScope = openFolderId ? folderRecordings : active;
  const notesSearch = useNotesSearch(searchScope, bookmarks, query, notesFilters);
  const showNotes = searching && (notesSearch.results.length > 0 || notesSearch.hasFilters);
  const visibleRecordings = (searching || openFolderId ? searchScope : unassignedRecordings)
    .filter((lecture) => lecture.title.toLowerCase().includes(titleQuery))
    .sort((a, b) =>
      sort === "name"
        ? a.title.localeCompare(b.title)
        : b.date.localeCompare(a.date) || b.id.localeCompare(a.id),
    );
  const recordingsByMonth = new Map<string, Lecture[]>();
  if (!openFolderId && !searching) {
    for (const lecture of visibleRecordings) {
      const month = lecture.date.slice(0, 7);
      const recordings = recordingsByMonth.get(month);
      if (recordings) {
        recordings.push(lecture);
      } else {
        recordingsByMonth.set(month, [lecture]);
      }
    }
  }
  const recordingMonths = [...recordingsByMonth].sort(([a], [b]) => b.localeCompare(a));

  const folderLectures = (folderId: string) =>
    active.filter((lecture) =>
      folderId === "recordings"
        ? !lecture.folderId || !folders.some((folder) => folder.id === lecture.folderId)
        : lecture.folderId === folderId,
    );

  const visibleFolders = orderedFolders
    .filter((folder) => `${folder.name} ${folder.description}`.toLowerCase().includes(titleQuery))
    .sort((a, b) => {
      if (folderSort === "name") return a.name.localeCompare(b.name);
      if (folderSort === "count") return folderLectures(b.id).length - folderLectures(a.id).length;
      return b.updatedAt.localeCompare(a.updatedAt);
    });
  const browsingFolders = !openFolderId && libraryView === "folders" && !searching;
  const showFolders = !openFolderId && libraryView === "folders" && (!searching || visibleFolders.length > 0);
  const showRecordings = searching ? visibleRecordings.length > 0 : !browsingFolders;
  const canSort = browsingFolders ? visibleFolders.length > 1 : showRecordings && visibleRecordings.length > 1;
  const canSelect = showRecordings && visibleRecordings.filter(({ id }) => id !== activeCaptureId).length > 1;
  const selecting = canSelect && selectedIds !== null;
  const isSelected = (id: string) => selecting && id !== activeCaptureId && selectedIds.includes(id);
  const selected = visibleRecordings.filter(({ id }) => isSelected(id));

  useEffect(() => {
    if (!canSelect) setSelectedIds(null);
  }, [canSelect]);

  const exitSelection = () => setSelectedIds(null);
  const changeQuery = (value: string) => {
    updateSearch({ query: value });
    setSelectedIds((ids) => ids === null ? null : []);
  };
  const closeLectureAction = () => {
    setLectureAction(null);
    exitSelection();
  };
  const lectureCheckbox = (lecture: Lecture) => (
    <label className="library-recording-select">
      <input
        type="checkbox"
        aria-label={`Select ${lecture.title}`}
        title={lecture.id === activeCaptureId ? "Finish recording to select this lecture" : undefined}
        disabled={lecture.id === activeCaptureId}
        checked={isSelected(lecture.id)}
        onChange={(event) => {
          const { checked } = event.target;
          setSelectedIds((ids) => ids && (checked ? [...ids, lecture.id] : ids.filter((id) => id !== lecture.id)));
        }}
      />
    </label>
  );
  const selectionToggle = canSelect && (
    <Button
      ref={selectionToggleRef}
      type="button"
      variant="secondary"
      className="library-selection-toggle"
      aria-expanded={selecting}
      onClick={() => setSelectedIds((ids) => ids === null ? [] : null)}
    >
      {selecting ? "Cancel" : "Select"}
    </Button>
  );
  const selectionBar = selecting && (
    <div className="library-selection-bar" role="group" aria-label="Selected recordings">
      <span role="status">{selected.length} selected</span>
      <Button
        variant="secondary"
        icon={FolderOpen}
        disabled={selected.length === 0}
        onClick={() => setLectureAction({ kind: "move", ids: selected.map(({ id }) => id), bulk: true })}
      >
        Move to Folder
      </Button>
      <Button
        variant="secondary"
        icon={Trash2}
        disabled={selected.length === 0}
        onClick={() => setLectureAction({ kind: "delete", ids: selected.map(({ id }) => id), bulk: true })}
      >
        Delete
      </Button>
      <button
        type="button"
        className="icon-btn"
        aria-label="Exit selection mode"
        title="Exit selection mode"
        onClick={() => {
          exitSelection();
          selectionToggleRef.current?.focus();
        }}
      >
        <X size={16} />
      </button>
    </div>
  );

  const startCreate = () => {
    const now = new Date().toISOString().slice(0, 10);
    setEditingFolder({
      id: `folder-${Date.now()}`,
      name: "",
      description: "",
      color: folderColors[0].value,
      icon: "folder",
      createdAt: now,
      updatedAt: now,
      order: folders.length,
    });
    setEditor("create");
  };

  const startEdit = (folder: LibraryFolder) => {
    setEditingFolder({ ...folder });
    setEditor("edit");
  };

  const saveFolder = (folder: LibraryFolder) => {
    if (!folder.name.trim()) return;
    if (editor === "create") {
      onFoldersChange([...folders, { ...folder, name: folder.name.trim() }]);
      toast({ tone: "success", message: `“${folder.name.trim()}” created and saved locally.` });
    } else {
      onFoldersChange(
        folders.map((item) =>
          item.id === folder.id
            ? {
                ...folder,
                name: folder.name.trim(),
                updatedAt: new Date().toISOString().slice(0, 10),
              }
            : item,
        ),
      );
      toast({ tone: "success", message: "Folder appearance updated." });
    }
    setEditor(null);
    setEditingFolder(null);
  };

  const reorderFolder = (folder: LibraryFolder) => {
    const list = [...orderedFolders];
    const index = list.findIndex((item) => item.id === folder.id);
    const nextIndex = index === list.length - 1 ? 0 : index + 1;
    const [moved] = list.splice(index, 1);
    list.splice(nextIndex, 0, moved);
    onFoldersChange(list.map((item, order) => ({ ...item, order })));
    toast({
      tone: "success",
      message: `${folder.name} moved ${nextIndex === 0 ? "to the beginning" : "one position"}.`,
    });
  };

  const confirmDeleteFolder = (folder: LibraryFolder) => {
    const contents = folderLectures(folder.id);
    const previousLectures = lectures;
    onFoldersChange(folders.filter((item) => item.id !== folder.id));
    if (contents.length) {
      onChange(
        lectures.map((lecture) =>
          lecture.folderId === folder.id ? { ...lecture, folderId: null } : lecture,
        ),
      );
    }
    if (openFolderId === folder.id) onFolderChange(null);
    toast({
      tone: "success",
      message: contents.length
        ? "Folder deleted. Lectures returned to Recordings."
        : "Folder deleted.",
      action: "Undo",
      onAction: () => {
        onFoldersChange(folders);
        onChange(previousLectures);
      },
    });
  };

  const saveRenameLecture = (lecture: Lecture, newTitle: string) => {
    onChange(
      lectures.map((item) => (item.id === lecture.id ? { ...item, title: newTitle.trim() } : item)),
    );
    toast({ tone: "success", message: "Lecture renamed." });
  };

  const actionLectures = lectureAction
    ? active.filter((lecture) => lectureAction.ids.includes(lecture.id) &&
        (!lectureAction.bulk || lecture.id !== activeCaptureId))
    : [];
  const actionIds = new Set(actionLectures.map(({ id }) => id));

  const confirmMoveLectures = (folderId: string | null) => {
    onChange((current) => current.map((lecture) =>
      actionIds.has(lecture.id) && !lecture.deleted ? { ...lecture, folderId } : lecture,
    ));
    const destination = folders.find((folder) => folder.id === folderId)?.name || "Recordings";
    toast({
      tone: "success",
      message: actionLectures.length === 1
        ? `${openFolderId ? "Lecture" : "Recording"} moved to ${destination}.`
        : `${actionLectures.length} recordings moved to ${destination}.`,
    });
    closeLectureAction();
  };

  const confirmDeleteLectures = () => {
    for (const id of actionIds) void deleteLectureAudio(id);
    onChange((current) => current.map((lecture) =>
      actionIds.has(lecture.id) ? { ...lecture, deleted: true } : lecture,
    ));
    toast({
      tone: "success",
      message: actionIds.size === 1 ? "Lecture deleted." : `${actionIds.size} lectures deleted.`,
      action: "Undo",
      onAction: () =>
        onChange((current) => current.map((lecture) =>
          actionIds.has(lecture.id) ? { ...lecture, deleted: false } : lecture,
        )),
    });
  };

  const exportLectureMarkdown = (lecture: Lecture) => {
    downloadLectureMarkdown(lecture, { mode: "both", bookmarks });
    toast({ tone: "success", message: "Lecture exported as Markdown (.md)." });
  };

  const exportLecturePdf = (lecture: Lecture) => {
    printLecturePdf(lecture, { mode: "both", bookmarks });
  };

  const lectureActionModal = actionLectures.length > 0 && (
    lectureAction?.kind === "delete" ? (
      <DeleteConfirmation
        title={actionLectures.length > 1 ? `Delete ${actionLectures.length} recordings?` : "Delete this recording?"}
        description={actionLectures.length > 1
          ? "This will delete the selected recordings and their notes and slides."
          : `This will delete “${actionLectures[0].title}” and its notes and slides.`}
        onClose={closeLectureAction}
        onConfirm={confirmDeleteLectures}
      />
    ) : (
      <MoveLectureModal
        lectures={actionLectures}
        folders={orderedFolders}
        onClose={closeLectureAction}
        onMove={confirmMoveLectures}
      />
    )
  );
  const deleteFolderModal = deleteFolderTarget && (
    <DeleteConfirmation
      title="Delete this folder?"
      description={folderLectures(deleteFolderTarget.id).length
        ? `“${deleteFolderTarget.name}” will be deleted. Its recordings will move back to Recordings.`
        : `This will delete the empty folder “${deleteFolderTarget.name}”.`}
      onClose={() => setDeleteFolderTarget(null)}
      onConfirm={() => confirmDeleteFolder(deleteFolderTarget)}
    />
  );

  const notesResults = showNotes && (
    <NotesSearch
      search={notesSearch}
      filters={notesFilters}
      onFilters={(notesFilters) => updateSearch({ notesFilters })}
      onOpen={onOpenLecture}
    />
  );
  const searchEmpty = searching && !showRecordings && !showNotes && !showFolders && (
    <EmptyState
      showJot
      title="No results found"
      text="Try a different keyword."
      action={<Button variant="secondary" onClick={() => changeQuery("")}>Clear search</Button>}
    />
  );

  if (openFolderId) {
    const detailName = currentFolder?.name || "Folder";
    const detailDescription = currentFolder?.description || "Your saved lecture collection.";
    const detailColor = currentFolder?.color || "#8D92A3";
    return (
      <div className="library-page">
        <BackButton destination="Library" onBack={() => onFolderChange(null)} />
        <section className="folder-detail-heading">
          <div className="folder-detail-identity">
            <span
              className="folder-detail-icon"
              style={{ "--folder-color": detailColor } as CSSProperties}
            >
              <FolderGlyph name={currentFolder?.icon || "archive"} size={24} />
            </span>
            <div>
              <h1>{detailName}</h1>
              <p>{detailDescription}</p>
              <span className="folder-detail-count">
                {folderRecordings.length} recorded lecture
                {folderRecordings.length === 1 ? "" : "s"}
              </span>
            </div>
          </div>
          {currentFolder && (
            <Button variant="secondary" icon={Palette} onClick={() => startEdit(currentFolder)}>
              Edit Folder
            </Button>
          )}
        </section>
        <LibraryToolbar
          query={query}
          onQuery={changeQuery}
          sort={canSort ? sort : undefined}
          onSort={changeRecordingSort}
          placeholder="Search lectures and notes in this folder…"
          lectureMode
          actions={selectionToggle}
        />
        {visibleRecordings.length > 0 && (
          <section className="library-result-group" aria-label="Lectures">
            {searching && <h2>Lectures</h2>}
            {selectionBar}
            <div className="document-collection">
              {visibleRecordings.map((lecture) => (
                <article className={cx("document-card", isSelected(lecture.id) && "library-recording-selected")} key={lecture.id}>
                  {selecting && lectureCheckbox(lecture)}
                  <button className="document-open" onClick={() => onOpenLecture(lecture.id)}>
                    <span className="document-thumb">
                      {lecture.slides[0] ? (
                        <SlideArtwork slide={lecture.slides[0]} compact />
                      ) : (
                        <FileText size={24} />
                      )}
                      <i>{lecture.slideCount} slides</i>
                    </span>
                    <span className="document-copy">
                      <strong>{lecture.title}</strong>
                      <span>{formatDate(lecture.date)}</span>
                      <small>
                        <Clock3 size={12} /> {lecture.duration}
                      </small>
                      {bookmarks.some((item) => item.lectureId === lecture.id) && (
                        <em>
                          <Bookmark size={11} />
                          {bookmarks.filter((item) => item.lectureId === lecture.id).length} bookmarks
                        </em>
                      )}
                    </span>
                  </button>
                  <RowActionsDropdown
                    className="document-menu"
                    onReview={() => onOpenLecture(lecture.id)}
                    onEdit={() => setRenameLectureTarget(lecture)}
                    onMove={() => setLectureAction({ kind: "move", ids: [lecture.id] })}
                    onExportPdf={() => exportLecturePdf(lecture)}
                    onExportMarkdown={() => exportLectureMarkdown(lecture)}
                    onDelete={() => setLectureAction({ kind: "delete", ids: [lecture.id] })}
                  />
                </article>
              ))}
            </div>
          </section>
        )}
        {notesResults}
        {searchEmpty}
        {!searching && !visibleRecordings.length && (
          <EmptyState
            showJot
            title="This folder is empty"
            text="Move a saved lecture here or capture a new one."
            action={<Button onClick={onCapture}>Capture Lecture</Button>}
          />
        )}
        {editor && editingFolder && (
          <FolderEditorModal
            mode={editor}
            folder={editingFolder}
            onChange={setEditingFolder}
            onClose={() => setEditor(null)}
            onSave={saveFolder}
          />
        )}
        {lectureActionModal}
        {renameLectureTarget && (
          <RenameModal
            title="Rename Lecture"
            initialValue={renameLectureTarget.title}
            onClose={() => setRenameLectureTarget(null)}
            onSave={(newTitle) => saveRenameLecture(renameLectureTarget, newTitle)}
          />
        )}
        {deleteFolderModal}
      </div>
    );
  }

  const renderRecordingList = (recordings: Lecture[]) => (
    <div className="unorganized-list">
      {recordings.map((lecture) => (
        <article className={cx("unorganized-recording", isSelected(lecture.id) && "library-recording-selected")} key={lecture.id}>
          {selecting && lectureCheckbox(lecture)}
          <button className="unorganized-main" onClick={() => onOpenLecture(lecture.id)}>
            <span className="recording-icon">
              <FileText size={19} />
            </span>
            <span className="recording-copy">
              <strong>{lecture.title}</strong>
              {searching && <small>{folders.find((folder) => folder.id === lecture.folderId)?.name ?? "Recordings"}</small>}
            </span>
            <span className="recording-date">
              <CalendarDays size={13} /> {formatDate(lecture.date)}
            </span>
            <span className="recording-duration">
              <Clock3 size={13} /> {lecture.duration}
            </span>
          </button>
          <RowActionsDropdown
            className="unorganized-menu"
            onReview={() => onOpenLecture(lecture.id)}
            onEdit={() => setRenameLectureTarget(lecture)}
            onMove={() => setLectureAction({ kind: "move", ids: [lecture.id] })}
            onExportPdf={() => exportLecturePdf(lecture)}
            onExportMarkdown={() => exportLectureMarkdown(lecture)}
            onDelete={() => setLectureAction({ kind: "delete", ids: [lecture.id] })}
          />
        </article>
      ))}
    </div>
  );

  return (
    <div className="library-page">
      <h1 className="sr-only">My Library</h1>
      <div className="library-view-switch" role="tablist" aria-label="Library view">
        <button
          className={libraryView === "recordings" ? "active" : ""}
          onClick={() => {
            setLibraryView("recordings");
            changeQuery("");
            exitSelection();
          }}
          role="tab"
          aria-selected={libraryView === "recordings"}
        >
          <FileText size={16} />
          Recordings
          <span>{unassignedRecordings.length}</span>
        </button>
        <button
          className={libraryView === "folders" ? "active" : ""}
          onClick={() => {
            setLibraryView("folders");
            changeQuery("");
            exitSelection();
          }}
          role="tab"
          aria-selected={libraryView === "folders"}
        >
          <FolderOpen size={16} />
          Folders
          <span>{folders.length}</span>
        </button>
      </div>
      <LibraryToolbar
        query={query}
        onQuery={changeQuery}
        sort={canSort ? (browsingFolders ? folderSort : sort) : undefined}
        onSort={browsingFolders ? setFolderSort : changeRecordingSort}
        placeholder={libraryView === "folders" ? "Search lectures, notes, and folders…" : "Search lectures and notes…"}
        lectureMode={!browsingFolders}
        actions={selectionToggle}
      />
      <section role="tabpanel" className="library-results">
        {showRecordings && (
          <section className={searching ? "library-result-group" : "recordings-view"} aria-label={searching ? "Lectures" : "Recordings"}>
            {searching && <h2>Lectures</h2>}
            {selectionBar}
            {searching ? renderRecordingList(visibleRecordings) : recordingMonths.length ? (
              recordingMonths.map(([month, recordings]) => (
                <section className="recording-month" key={month}>
                  <h2>{recordingMonthFormatter.format(new Date(`${month}-01T00:00:00Z`))}</h2>
                  {renderRecordingList(recordings)}
                </section>
              ))
            ) : (
              <EmptyState
                showJot
                title={active.length ? "No recordings here yet" : "No recordings yet"}
                text={
                  active.length
                    ? "Find your saved recordings in the Folders tab."
                    : "Capture your first lecture with JotDown to see its slides and notes here."
                }
              />
            )}
          </section>
        )}
        {notesResults}
        {searchEmpty}
        {showFolders && (
          <section className="library-folder-results">
            <div className="collection-heading">
              <div>
                <h2>{searching ? "Matching folders" : "Folder Collection"}</h2>
                {!searching && (
                  <p>{folders.length} personalized folders · {active.length} lectures saved locally</p>
                )}
              </div>
            </div>
            <div className="folder-grid">
              {visibleFolders.map((folder) => (
                <FolderCard
                  key={folder.id}
                  folder={folder}
                  lectures={folderLectures(folder.id)}
                  onOpen={() => onFolderChange(folder.id)}
                  onEdit={() => startEdit(folder)}
                  onReorder={() => reorderFolder(folder)}
                  onDelete={() => setDeleteFolderTarget(folder)}
                />
              ))}
              {!searching && (
                <button className="new-folder-tile" onClick={startCreate}>
                  <span><Plus size={22} /></span>
                  <strong>New Folder</strong>
                  <small>Create a custom lecture collection</small>
                </button>
              )}
            </div>
          </section>
        )}
      </section>
      {editor && editingFolder && (
        <FolderEditorModal
          mode={editor}
          folder={editingFolder}
          onChange={setEditingFolder}
          onClose={() => setEditor(null)}
          onSave={saveFolder}
        />
      )}
      {lectureActionModal}
      {renameLectureTarget && (
        <RenameModal
          title="Rename Lecture"
          initialValue={renameLectureTarget.title}
          onClose={() => setRenameLectureTarget(null)}
          onSave={(newTitle) => saveRenameLecture(renameLectureTarget, newTitle)}
        />
      )}
      {deleteFolderModal}
    </div>
  );
}
