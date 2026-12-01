import { useId, useState, type CSSProperties, type ReactNode } from "react";
import { Button, CustomSelect, cx, FolderActionsDropdown, formatDate, Modal } from "../components/DashboardPrimitives";
import {
  Archive,
  BookOpen,
  Check,
  Database,
  Eye,
  Folder,
  FolderOpen,
  GraduationCap,
  LayoutDashboard,
  MonitorPlay,
  Palette,
  Plus,
  RotateCcw,
  Search,
  Sparkles,
  WandSparkles,
  X,
} from "../components/Icons";
import { seedFolders, type Lecture, type LibraryFolder } from "../data";

export const folderColors = [
  { name: "JotDown Violet", value: "#6247F5" },
  { name: "Midnight Navy", value: "#22265A" },
  { name: "Teal", value: "#249B91" },
  { name: "Sky Blue", value: "#4C9BE8" },
  { name: "Warm Yellow", value: "#E3B53F" },
  { name: "Peach", value: "#E98D72" },
  { name: "Soft Gray", value: "#8D92A3" },
  { name: "Lavender", value: "#9A83E8" },
];

export const folderIcons = [
  { id: "folder", label: "Folder", icon: Folder },
  { id: "code", label: "Web", icon: MonitorPlay },
  { id: "layout", label: "Design", icon: LayoutDashboard },
  { id: "database", label: "Database", icon: Database },
  { id: "study", label: "Study", icon: GraduationCap },
  { id: "notes", label: "Notes", icon: BookOpen },
  { id: "archive", label: "Archive", icon: Archive },
  { id: "spark", label: "Important", icon: Sparkles },
];

export function FolderGlyph({ name, size = 20 }: { name: string; size?: number }) {
  const Icon = folderIcons.find((item) => item.id === name)?.icon || Folder;
  return <Icon size={size} aria-hidden="true" />;
}

export function LibraryToolbar({
  query,
  onQuery,
  sort,
  onSort,
  placeholder,
  lectureMode = false,
  actions,
}: {
  query: string;
  onQuery: (value: string) => void;
  sort?: string;
  onSort?: (value: string) => void;
  placeholder: string;
  lectureMode?: boolean;
  actions?: ReactNode;
}) {
  return (
    <div className="library-tools library-toolbar">
      <label className="search-box">
        <Search size={17} />
        <input
          value={query}
          onChange={(event) => onQuery(event.target.value)}
          placeholder={placeholder}
          aria-label={placeholder.replace(/…$/, "")}
        />
        {query && (
          <button type="button" onClick={() => onQuery("")} aria-label="Clear search">
            <X size={15} />
          </button>
        )}
      </label>
      {(sort !== undefined || actions) && (
        <div className="library-toolbar-actions">
          {sort !== undefined && onSort && (
            <CustomSelect
              value={sort}
              onChange={onSort}
              options={[
                { value: "updated", label: lectureMode ? "Newest Lecture" : "Recently Updated" },
                { value: "name", label: "Name" },
                ...(!lectureMode ? [{ value: "count", label: "Number of Lectures" }] : []),
              ]}
            />
          )}
          {actions}
        </div>
      )}
    </div>
  );
}

export function FolderCard({
  folder,
  lectures,
  onOpen,
  onEdit,
  onReorder,
  onDelete,
  system = false,
  preview = false,
}: {
  folder: LibraryFolder;
  lectures: Lecture[];
  onOpen?: () => void;
  onEdit?: () => void;
  onReorder?: () => void;
  onDelete?: () => void;
  system?: boolean;
  preview?: boolean;
}) {
  const latest =
    lectures
      .map((lecture) => lecture.date)
      .sort()
      .reverse()[0] || folder.updatedAt;
  return (
    <article
      className={cx("physical-folder", preview && "folder-preview-card")}
      style={{ "--folder-color": folder.color } as CSSProperties}
    >
      <button
        className="folder-open-area"
        onClick={onOpen}
        disabled={preview}
        aria-label={`Open ${folder.name || "folder"} folder`}
      >
        <span className="folder-tab">
          <FolderGlyph name={folder.icon} size={17} />
        </span>
        <span className="folder-papers" aria-hidden="true">
          <i />
          <i />
          <i>
            {lectures.slice(0, 3).map((lecture, index) => (
              <b key={lecture.id || index} style={{ width: `${72 - index * 8}%` }} />
            ))}
          </i>
        </span>
        <span className="folder-body">
          <span className="folder-accent">
            <FolderGlyph name={folder.icon} size={18} />
          </span>
          <span className="folder-copy">
            <strong>{folder.name || "New Folder"}</strong>
            <span>{folder.description || "Add a short description"}</span>
            <small>
              {lectures.length} recorded lecture{lectures.length === 1 ? "" : "s"}
              {latest && <> · Updated {formatDate(latest)}</>}
            </small>
          </span>
        </span>
      </button>
      {!preview && !system && (
        <FolderActionsDropdown
          className="folder-menu"
          onOpen={onOpen || (() => {})}
          onEdit={onEdit || (() => {})}
          onReorder={onReorder || (() => {})}
          onDelete={onDelete || (() => {})}
        />
      )}
    </article>
  );
}

export function FolderEditorModal({
  mode,
  folder,
  onChange,
  onClose,
  onSave,
}: {
  mode: "create" | "edit";
  folder: LibraryFolder;
  onChange: (folder: LibraryFolder) => void;
  onClose: () => void;
  onSave: (folder: LibraryFolder) => void;
}) {
  const defaults = seedFolders.find((item) => item.id === folder.id);
  return (
    <Modal onClose={onClose} width="800px">
      <div className="folder-editor">
        <div className="folder-editor-head">
          <span className="modal-icon">
            {mode === "create" ? <Plus size={23} /> : <WandSparkles size={23} />}
          </span>
          <div>
            <h2>{mode === "create" ? "Create New Folder" : "Customize Appearance"}</h2>
            <p>
              {mode === "create"
                ? "Create a flexible collection for any subject, exam, or research topic."
                : "Make this folder easy to recognize without changing its lecture contents."}
            </p>
          </div>
        </div>
        <div className="folder-editor-grid">
          <div className="folder-form">
            <label>
              <span>Folder Name *</span>
              <input
                value={folder.name}
                onChange={(e) => onChange({ ...folder, name: e.target.value })}
                placeholder="e.g. Midterm Review"
                autoFocus
              />
            </label>
            <label>
              <span>
                Short Description <i>Optional</i>
              </span>
              <textarea
                value={folder.description}
                onChange={(e) => onChange({ ...folder, description: e.target.value })}
                placeholder="What will you keep in this folder?"
                maxLength={80}
              />
            </label>
            <fieldset>
              <legend>Folder Color</legend>
              <div className="folder-swatches">
                {folderColors.map((color) => (
                  <button
                    key={color.name}
                    className={folder.color === color.value ? "active" : ""}
                    style={{ "--swatch": color.value } as CSSProperties}
                    onClick={() => onChange({ ...folder, color: color.value })}
                    title={color.name}
                    aria-label={color.name}
                  >
                    {folder.color === color.value && <Check size={14} />}
                  </button>
                ))}
                <label className="custom-color" title="Custom color">
                  <Palette size={15} />
                  <input
                    type="color"
                    value={folder.color}
                    onChange={(e) => onChange({ ...folder, color: e.target.value })}
                  />
                </label>
              </div>
            </fieldset>
            <fieldset>
              <legend>Folder Icon</legend>
              <div className="folder-icon-picker">
                {folderIcons.map((option) => (
                  <button
                    key={option.id}
                    className={folder.icon === option.id ? "active" : ""}
                    onClick={() => onChange({ ...folder, icon: option.id })}
                    title={option.label}
                    aria-label={option.label}
                  >
                    <option.icon size={18} />
                  </button>
                ))}
              </div>
            </fieldset>
          </div>
          <div className="folder-live-preview">
            <p className="preview-label">Live folder preview</p>
            <FolderCard
              folder={folder}
              lectures={[{ id: "p1" } as Lecture, { id: "p2" } as Lecture, { id: "p3" } as Lecture]}
              preview
            />
            <p>
              <Eye size={14} /> Colors are softened automatically to keep folder titles readable.
            </p>
          </div>
        </div>
        <div className="folder-editor-actions">
          {mode === "edit" && (
            <Button
              variant="ghost"
              icon={RotateCcw}
              onClick={() =>
                onChange(
                  defaults
                    ? { ...folder, ...defaults }
                    : { ...folder, color: folderColors[0].value, icon: "folder", description: "" },
                )
              }
            >
              Restore Default Appearance
            </Button>
          )}
          <span />
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={!folder.name.trim()} onClick={() => onSave(folder)}>
            {mode === "create" ? "Create Folder" : "Save Changes"}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

export function MoveLectureModal({
  lectures,
  folders,
  onClose,
  onMove,
}: {
  lectures: Lecture[];
  folders: LibraryFolder[];
  onClose: () => void;
  onMove: (folderId: string | null) => void;
}) {
  const titleId = useId();
  const multiple = lectures.length > 1;
  const sourceFolder = !multiple && folders.find((folder) => folder.id === lectures[0]?.folderId);
  const options = folders.map((folder) => ({ value: folder.id, label: folder.name }));
  if (lectures.some((lecture) => lecture.folderId && folders.some((folder) => folder.id === lecture.folderId))) {
    options.push({ value: "recordings", label: "Recordings" });
  }
  const [destination, setDestination] = useState(sourceFolder ? sourceFolder.id : options[0]?.value);
  const selectedDestination = options.find((option) => option.value === destination);
  return (
    <Modal onClose={onClose} width="440px" labelledBy={titleId}>
      <div className="move-lecture-modal" onKeyDown={(event) => {
        if (event.key === "Escape") onClose();
      }}>
        <span className="modal-icon">
          <FolderOpen size={23} />
        </span>
        <h2 id={titleId}>Move to Folder</h2>
        <p>
          {multiple
            ? `Choose a destination for ${lectures.length} recordings.`
            : <>Move “{lectures[0]?.title}” without changing its transcript, slides, notes, or bookmarks.</>}
        </p>
        {options.length ? (
          <div className="mt-3 text-left">
            <span className="text-xs font-medium text-slate-700 block mb-1.5">Destination</span>
            <CustomSelect
              value={destination ?? ""}
              onChange={setDestination}
              options={options}
              className="w-full"
            />
          </div>
        ) : (
          <div className="move-empty-note">
            <Folder size={17} />
            <span>Create a folder to move recordings into.</span>
          </div>
        )}
        <div className="modal-actions">
          <Button variant="secondary" onClick={onClose} autoFocus>
            Cancel
          </Button>
          <Button
            disabled={!selectedDestination}
            onClick={() => {
              if (selectedDestination) onMove(selectedDestination.value === "recordings" ? null : selectedDestination.value);
            }}
          >
            {multiple ? "Move Lectures" : "Move Lecture"}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
