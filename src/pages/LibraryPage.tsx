import { useState, type CSSProperties } from "react";
import {
  Button,
  ConfirmModal,
  EmptyState,
  formatDate,
  RenameModal,
  RowActionsDropdown,
  SlideArtwork,
  type Toast,
} from "../components/DashboardPrimitives";
import {
  ArrowLeft,
  Bookmark,
  CalendarDays,
  ChevronRight,
  Clock3,
  FileText,
  FolderOpen,
  Palette,
  Plus,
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

export function LibraryPage({
  lectures,
  bookmarks,
  folders,
  onOpenLecture,
  onCapture,
  onChange,
  onFoldersChange,
  toast,
}: {
  lectures: Lecture[];
  bookmarks: BookmarkType[];
  folders: LibraryFolder[];
  onOpenLecture: (lectureId: string) => void;
  onCapture: () => void;
  onChange: (lectures: Lecture[]) => void;
  onFoldersChange: (folders: LibraryFolder[]) => void;
  toast: (toast: Toast) => void;
}) {
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState("updated");
  const [libraryView, setLibraryView] = useState<"folders" | "recordings">("folders");
  const [openFolderId, setOpenFolderId] = useState<string | null>(null);
  const [editor, setEditor] = useState<"create" | "edit" | null>(null);
  const [editingFolder, setEditingFolder] = useState<LibraryFolder | null>(null);
  const [moveLecture, setMoveLecture] = useState<Lecture | null>(null);
  const [deleteLectureTarget, setDeleteLectureTarget] = useState<Lecture | null>(null);
  const [renameLectureTarget, setRenameLectureTarget] = useState<Lecture | null>(null);
  const [deleteFolderTarget, setDeleteFolderTarget] = useState<LibraryFolder | null>(null);
  const active = lectures.filter((lecture) => !lecture.deleted);
  const orderedFolders = [...folders].sort((a, b) => a.order - b.order);
  const currentFolder = folders.find((folder) => folder.id === openFolderId);
  const unassignedRecordings = active.filter(
    (lecture) => !lecture.folderId || !folders.some((folder) => folder.id === lecture.folderId),
  );
  const visibleRecordings = unassignedRecordings
    .filter((lecture) =>
      lecture.title.toLowerCase().includes(query.toLowerCase()),
    )
    .sort((a, b) =>
      sort === "name"
        ? a.title.localeCompare(b.title)
        : b.date.localeCompare(a.date) || b.id.localeCompare(a.id),
    );

  const folderLectures = (folderId: string) =>
    active.filter((lecture) =>
      folderId === "recordings"
        ? !lecture.folderId || !folders.some((folder) => folder.id === lecture.folderId)
        : lecture.folderId === folderId,
    );

  const visibleFolders = orderedFolders
    .filter((folder) => {
      const needle = query.toLowerCase();
      return (
        `${folder.name} ${folder.description}`.toLowerCase().includes(needle) ||
        folderLectures(folder.id).some((lecture) => lecture.title.toLowerCase().includes(needle))
      );
    })
    .sort((a, b) => {
      if (sort === "name") return a.name.localeCompare(b.name);
      if (sort === "count") return folderLectures(b.id).length - folderLectures(a.id).length;
      return b.updatedAt.localeCompare(a.updatedAt);
    });

  const visibleLectures = folderLectures(openFolderId || "")
    .filter((lecture) =>
      lecture.title.toLowerCase().includes(query.toLowerCase()),
    )
    .sort((a, b) =>
      sort === "name"
        ? a.title.localeCompare(b.title)
        : b.date.localeCompare(a.date) || b.id.localeCompare(a.id),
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
      toast({ message: `“${folder.name.trim()}” created and saved locally.` });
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
      toast({ message: "Folder appearance updated." });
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
    if (openFolderId === folder.id) setOpenFolderId(null);
    toast({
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
    toast({ message: "Lecture renamed." });
  };

  const confirmDeleteLecture = (lecture: Lecture) => {
    void deleteLectureAudio(lecture.id);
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

  const exportLectureMarkdown = (lecture: Lecture) => {
    downloadLectureMarkdown(lecture);
    toast({ message: "Lecture exported as Markdown (.md)." });
  };

  const exportLecturePdf = (lecture: Lecture) => {
    printLecturePdf(lecture);
  };

  if (openFolderId) {
    const detailName = currentFolder?.name || "Folder";
    const detailDescription = currentFolder?.description || "Your saved lecture collection.";
    const detailColor = currentFolder?.color || "#8D92A3";
    return (
      <div className="library-page">
        <button
          className="library-breadcrumb"
          onClick={() => {
            setOpenFolderId(null);
            setQuery("");
          }}
        >
          <ArrowLeft size={15} /> My Library <ChevronRight size={13} /> <span>{detailName}</span>
        </button>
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
                {folderLectures(openFolderId).length} recorded lecture
                {folderLectures(openFolderId).length === 1 ? "" : "s"}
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
          onQuery={setQuery}
          sort={sort}
          onSort={setSort}
          placeholder="Search within this folder…"
          lectureMode
        />
        {visibleLectures.length ? (
          <div className="document-collection">
            {visibleLectures.map((lecture) => (
              <article className="document-card" key={lecture.id}>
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
                  onRename={() => setRenameLectureTarget(lecture)}
                  onMove={() => setMoveLecture(lecture)}
                  onExportPdf={() => exportLecturePdf(lecture)}
                  onExportMarkdown={() => exportLectureMarkdown(lecture)}
                  onDelete={() => setDeleteLectureTarget(lecture)}
                />
              </article>
            ))}
          </div>
        ) : (
          <EmptyState
            icon={FileText}
            title={query ? "No lectures match your search" : "This folder is empty"}
            text={
              query
                ? "Try a different lecture title."
                : "Move a saved lecture here or capture a new one."
            }
            action={
              query ? (
                <Button variant="secondary" onClick={() => setQuery("")}>
                  Clear search
                </Button>
              ) : (
                <Button onClick={onCapture}>Capture Lecture</Button>
              )
            }
          />
        )}
        {moveLecture && (
          <MoveLectureModal
            lecture={moveLecture}
            folders={orderedFolders}
            onClose={() => setMoveLecture(null)}
            onMove={(folderId) => {
              onChange(
                lectures.map((item) => (item.id === moveLecture.id ? { ...item, folderId } : item)),
              );
              const target = folders.find((folder) => folder.id === folderId);
              toast({ message: `Lecture moved to ${target?.name || "Recordings"}.` });
              setMoveLecture(null);
            }}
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
        {deleteLectureTarget && (
          <ConfirmModal
            title="Delete Lecture"
            showJot
            description={`Are you sure you want to delete “${deleteLectureTarget.title}”? You can undo this action.`}
            confirmLabel="Delete"
            confirmTone="danger"
            onClose={() => setDeleteLectureTarget(null)}
            onConfirm={() => confirmDeleteLecture(deleteLectureTarget)}
          />
        )}
        {renameLectureTarget && (
          <RenameModal
            title="Rename Lecture"
            initialValue={renameLectureTarget.title}
            onClose={() => setRenameLectureTarget(null)}
            onSave={(newTitle) => saveRenameLecture(renameLectureTarget, newTitle)}
          />
        )}
        {deleteFolderTarget && (
          <ConfirmModal
            title="Delete Folder"
            description={
              folderLectures(deleteFolderTarget.id).length
                ? `“${deleteFolderTarget.name}” contains ${folderLectures(deleteFolderTarget.id).length} saved lecture(s). Delete the folder and safely return its contents to Recordings?`
                : `Delete empty folder “${deleteFolderTarget.name}”?`
            }
            confirmLabel="Delete"
            confirmTone="danger"
            onClose={() => setDeleteFolderTarget(null)}
            onConfirm={() => confirmDeleteFolder(deleteFolderTarget)}
          />
        )}
      </div>
    );
  }

  return (
    <div className="library-page">
      <section className="page-heading library-heading">
        <div>
          <h1>My Library</h1>
          <p>Organize and personalize your recorded lectures.</p>
        </div>
      </section>
      <div className="library-view-switch" role="tablist" aria-label="Library view">
        <button
          className={libraryView === "folders" ? "active" : ""}
          onClick={() => {
            setLibraryView("folders");
            setQuery("");
          }}
          role="tab"
          aria-selected={libraryView === "folders"}
        >
          <FolderOpen size={16} />
          Folders
          <span>{folders.length}</span>
        </button>
        <button
          className={libraryView === "recordings" ? "active" : ""}
          onClick={() => {
            setLibraryView("recordings");
            setQuery("");
          }}
          role="tab"
          aria-selected={libraryView === "recordings"}
        >
          <FileText size={16} />
          Recordings
          <span>{unassignedRecordings.length}</span>
        </button>
      </div>
      <LibraryToolbar
        query={query}
        onQuery={setQuery}
        sort={sort}
        onSort={setSort}
        placeholder={
          libraryView === "recordings"
            ? "Search unfiled recordings…"
            : "Search folders or assigned lectures…"
        }
        lectureMode={libraryView === "recordings"}
      />
      {libraryView === "folders" ? (
        <section role="tabpanel">
          <div className="collection-heading">
            <div>
              <h2>Folder Collection</h2>
              <p>
                {folders.length} personalized folders · {active.length} lectures saved locally
              </p>
            </div>
          </div>
          <div className="folder-grid">
            {visibleFolders.map((folder) => (
              <FolderCard
                key={folder.id}
                folder={folder}
                lectures={folderLectures(folder.id)}
                onOpen={() => {
                  setOpenFolderId(folder.id);
                  setQuery("");
                }}
                onEdit={() => startEdit(folder)}
                onReorder={() => reorderFolder(folder)}
                onDelete={() => setDeleteFolderTarget(folder)}
              />
            ))}
            <button className="new-folder-tile" onClick={startCreate}>
              <span>
                <Plus size={22} />
              </span>
              <strong>New Folder</strong>
              <small>Create a custom lecture collection</small>
            </button>
          </div>
          {!visibleFolders.length && query && (
            <EmptyState
              icon={FolderOpen}
              title="No folders or assigned lectures found"
              text="Try a shorter name or clear your search."
              action={
                <Button variant="secondary" onClick={() => setQuery("")}>
                  Clear search
                </Button>
              }
            />
          )}
        </section>
      ) : (
        <section className="recordings-view" role="tabpanel">
          {visibleRecordings.length ? (
            <div className="unorganized-list">
              {visibleRecordings.map((lecture) => (
                <article className="unorganized-recording" key={lecture.id}>
                  <button className="unorganized-main" onClick={() => onOpenLecture(lecture.id)}>
                    <span className="recording-icon">
                      <FileText size={19} />
                    </span>
                    <span className="recording-copy">
                      <strong>{lecture.title}</strong>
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
                    onRename={() => setRenameLectureTarget(lecture)}
                    onMove={() => setMoveLecture(lecture)}
                    onExportPdf={() => exportLecturePdf(lecture)}
                    onExportMarkdown={() => exportLectureMarkdown(lecture)}
                    onDelete={() => setDeleteLectureTarget(lecture)}
                  />
                </article>
              ))}
            </div>
          ) : (
            <EmptyState
              icon={FileText}
              title={query ? "No unfiled recordings match" : "No unfiled recordings"}
              text={
                query
                  ? "Try another title or clear the recordings search."
                  : "New lecture captures will appear here automatically."
              }
              action={
                query ? (
                  <Button variant="secondary" onClick={() => setQuery("")}>
                    Clear search
                  </Button>
                ) : (
                  <Button onClick={onCapture}>Capture Lecture</Button>
                )
              }
            />
          )}
        </section>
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
      {moveLecture && (
        <MoveLectureModal
          lecture={moveLecture}
          folders={orderedFolders}
          onClose={() => setMoveLecture(null)}
          onMove={(folderId) => {
            onChange(
              lectures.map((item) => (item.id === moveLecture.id ? { ...item, folderId } : item)),
            );
            const target = folders.find((folder) => folder.id === folderId);
            toast({ message: `Recording moved to ${target?.name || "Recordings"}.` });
            setMoveLecture(null);
          }}
        />
      )}
      {deleteLectureTarget && (
        <ConfirmModal
          title="Delete Lecture"
          showJot
          description={`Are you sure you want to delete “${deleteLectureTarget.title}”? You can undo this action.`}
          confirmLabel="Delete"
          confirmTone="danger"
          onClose={() => setDeleteLectureTarget(null)}
          onConfirm={() => confirmDeleteLecture(deleteLectureTarget)}
        />
      )}
      {renameLectureTarget && (
        <RenameModal
          title="Rename Lecture"
          initialValue={renameLectureTarget.title}
          onClose={() => setRenameLectureTarget(null)}
          onSave={(newTitle) => saveRenameLecture(renameLectureTarget, newTitle)}
        />
      )}
      {deleteFolderTarget && (
        <ConfirmModal
          title="Delete Folder"
          description={
            folderLectures(deleteFolderTarget.id).length
              ? `“${deleteFolderTarget.name}” contains ${folderLectures(deleteFolderTarget.id).length} saved lecture(s). Delete the folder and safely return its contents to Recordings?`
              : `Delete empty folder “${deleteFolderTarget.name}”?`
          }
          confirmLabel="Delete"
          confirmTone="danger"
          onClose={() => setDeleteFolderTarget(null)}
          onConfirm={() => confirmDeleteFolder(deleteFolderTarget)}
        />
      )}
    </div>
  );
}
