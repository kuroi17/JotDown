import {
  ArchiveIcon,
  ArrowLeftIcon,
  ArrowRightIcon,
  BackpackIcon,
  BellIcon,
  BlendingModeIcon,
  BookmarkFilledIcon,
  BookmarkIcon,
  CalendarIcon,
  ChatBubbleIcon,
  CheckCircledIcon,
  CheckIcon,
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ClockIcon,
  CodeIcon,
  CopyIcon,
  Cross2Icon,
  DashboardIcon,
  DesktopIcon,
  DotsHorizontalIcon,
  DownloadIcon,
  ExclamationTriangleIcon,
  ExternalLinkIcon,
  EyeOpenIcon,
  FileTextIcon,
  FontBoldIcon,
  FontItalicIcon,
  GearIcon,
  HamburgerMenuIcon,
  HomeIcon,
  InfoCircledIcon,
  LayersIcon,
  Link2Icon,
  ListBulletIcon,
  LockClosedIcon,
  MagicWandIcon,
  MagnifyingGlassIcon,
  MixerHorizontalIcon,
  PauseIcon,
  Pencil1Icon,
  Pencil2Icon,
  PersonIcon,
  PlayIcon,
  PlusIcon,
  QuestionMarkCircledIcon,
  ReaderIcon,
  ResetIcon,
  SquareIcon,
  TrashIcon,
  UploadIcon,
} from "@radix-ui/react-icons";
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ComponentType, type ReactNode } from "react";
import JotMascot from "./components/JotMascot";

type IconProps = { className?: string; size?: number; fill?: string; color?: string; "aria-hidden"?: boolean | "true" | "false" };

function rIcon(Component: ComponentType<{ className?: string; width?: number; height?: number }>) {
  return function WrappedIcon({ className, size = 15, ...props }: IconProps) {
    return <Component width={size} height={size} className={className} {...props} />;
  };
}

function FolderIconSvg({ className, size = 15 }: { className?: string; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 15 15"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d="M1.5 3.5A1 1 0 0 1 2.5 2.5h3l1.5 2h5.5a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1h-10a1 1 0 0 1-1-1v-8Z" />
    </svg>
  );
}

const Search = rIcon(MagnifyingGlassIcon);
const Bookmark = rIcon(BookmarkIcon);
const BookmarkCheck = rIcon(BookmarkFilledIcon);
const Clock3 = rIcon(ClockIcon);
const DotsHorizontal = rIcon(DotsHorizontalIcon);
const MoreHorizontal = rIcon(DotsHorizontalIcon);
const X = rIcon(Cross2Icon);
const ChevronDown = rIcon(ChevronDownIcon);
const ChevronLeft = rIcon(ChevronLeftIcon);
const ChevronRight = rIcon(ChevronRightIcon);
const CircleHelp = rIcon(QuestionMarkCircledIcon);
const FileText = rIcon(FileTextIcon);
const FileDown = rIcon(DownloadIcon);
const FileJson = rIcon(CodeIcon);
const Download = rIcon(DownloadIcon);
const Upload = rIcon(UploadIcon);
const Trash2 = rIcon(TrashIcon);

function getSpeakerInitials(name: string): string {
  if (!name || name === "Speaker") return "SP";
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function getSpeakerColor(name: string): { bg: string; color: string } {
  if (!name || name === "Speaker") return { bg: "#f1f5f9", color: "#475569" };
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = (hash << 5) - hash + name.charCodeAt(i);
    hash |= 0;
  }
  const palettes = [
    { bg: "#ede9fe", color: "#5b21b6" },
    { bg: "#e0e7ff", color: "#3730a3" },
    { bg: "#e0f2fe", color: "#075985" },
    { bg: "#ccfbf1", color: "#115e59" },
    { bg: "#fef3c7", color: "#92400e" },
    { bg: "#fce7f3", color: "#9d174d" },
    { bg: "#dcfce7", color: "#166534" },
  ];
  const idx = Math.abs(hash) % palettes.length;
  return palettes[idx];
}
const Edit3 = rIcon(Pencil1Icon);
const ExternalLink = rIcon(ExternalLinkIcon);
const Eye = rIcon(EyeOpenIcon);
const Check = rIcon(CheckIcon);
const CheckCircle2 = rIcon(CheckCircledIcon);
const Play = rIcon(PlayIcon);
const Pause = rIcon(PauseIcon);
const Settings2 = rIcon(GearIcon);
const SlidersHorizontal = rIcon(MixerHorizontalIcon);
const Sparkles = rIcon(MagicWandIcon);
const WandSparkles = rIcon(MagicWandIcon);
const Info = rIcon(InfoCircledIcon);
const AlertCircle = rIcon(ExclamationTriangleIcon);
const ArrowLeft = rIcon(ArrowLeftIcon);
const ArrowRight = rIcon(ArrowRightIcon);
const MoveRight = rIcon(ArrowRightIcon);
const Archive = rIcon(ArchiveIcon);
const HardDrive = rIcon(ArchiveIcon);
const Database = rIcon(LayersIcon);
const LayoutDashboard = rIcon(DashboardIcon);
const MonitorPlay = rIcon(DesktopIcon);
const Laptop = rIcon(DesktopIcon);
const GraduationCap = rIcon(BackpackIcon);
const BookOpen = rIcon(ReaderIcon);
const MessageSquareText = rIcon(ChatBubbleIcon);
const CalendarDays = rIcon(CalendarIcon);
const Plus = rIcon(PlusIcon);
const RotateCcw = rIcon(ResetIcon);
const ShieldCheck = rIcon(CheckCircledIcon);
const LockKeyhole = rIcon(LockClosedIcon);
const Menu = rIcon(HamburgerMenuIcon);
const Bell = rIcon(BellIcon);
const Palette = rIcon(BlendingModeIcon);
const UserRound = rIcon(PersonIcon);
const Square = rIcon(SquareIcon);
const Copy = rIcon(CopyIcon);
const Printer = rIcon(DownloadIcon);
const CloudOff = rIcon(Cross2Icon);
const Highlighter = rIcon(Pencil2Icon);
const Folder = rIcon(FolderIconSvg);
const FolderOpen = rIcon(FolderIconSvg);
import {
  defaultAppearance,
  getSlideQuickNotes,
  seedBookmarks,
  seedFolders,
  seedLectures,
  subjects,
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
  exportBackupJson,
  getLectureAudioSlideIds,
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
  type WhisperMode,
} from "./db/jotdownDb";
import { cancelLocalPolish, polishSlideLocally, prewarmLocalAiIfCached, type PolishProgress } from "./ai/localPolisher";
import {
  cancelLocalWhisper,
  saveWhisperComparison,
  transcribeSlideAudioLocally,
  type WhisperProgress,
} from "./ai/localWhisper";

type Page = "review" | "library" | "search" | "bookmarks" | "settings";
type Toast = { message: string; action?: string; onAction?: () => void };

const LEGACY_STORAGE_KEY = "jotdown-prototype-v2";

type StoredState = {
  lectures: Lecture[];
  bookmarks: BookmarkType[];
  appearance: Appearance;
  onboardingComplete: boolean;
  folders: LibraryFolder[];
  aiModel?: LocalAiModelId;
  whisperMode?: WhisperMode;
};

const navGroups: { label: string; items: { id: Page; label: string; icon: ComponentType<IconProps> }[] }[] =
  [
    {
      label: "Workspace",
      items: [
        { id: "library", label: "My Library", icon: FolderOpen },
        { id: "search", label: "Search Notes", icon: Search },
        { id: "bookmarks", label: "Bookmarks", icon: Bookmark },
      ],
    },
    {
      label: "Utilities",
      items: [{ id: "settings", label: "Settings", icon: Settings2 }],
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
  icon?: ComponentType<IconProps>;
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
        <img src="/logo.png" alt="JotDown" />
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
  icon?: ComponentType<IconProps>;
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
  labelledBy,
}: {
  children: ReactNode;
  onClose?: () => void;
  width?: string;
  labelledBy?: string;
}) {
  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}
    >
      <div className="modal-card" style={{ maxWidth: width }} role="dialog" aria-modal="true" aria-labelledby={labelledBy}>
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

function ConfirmModal({
  title,
  description,
  confirmLabel = "Delete",
  confirmTone = "danger",
  showJot = false,
  onConfirm,
  onClose,
}: {
  title: string;
  description: ReactNode;
  confirmLabel?: string;
  confirmTone?: "danger" | "primary";
  showJot?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) {
  return (
    <Modal onClose={onClose} width="400px">
      <div className="p-6">
        {showJot && <JotMascot mood="delete" />}
        <h3 className="text-base font-semibold text-slate-900">{title}</h3>
        <div className="mt-2 text-xs text-slate-600 leading-relaxed">{description}</div>
        <div className="mt-6 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => {
              onConfirm();
              onClose();
            }}
            className={cx(
              "px-3.5 py-1.5 rounded-lg text-xs font-semibold text-white transition-all cursor-pointer shadow-xs",
              confirmTone === "danger" ? "bg-red-600 hover:bg-red-700" : "bg-slate-900 hover:bg-slate-800"
            )}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </Modal>
  );
}

function RenameModal({
  initialValue,
  title = "Rename",
  onSave,
  onClose,
}: {
  initialValue: string;
  title?: string;
  onSave: (val: string) => void;
  onClose: () => void;
}) {
  const [val, setVal] = useState(initialValue);
  return (
    <Modal onClose={onClose} width="420px">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (val.trim()) {
            onSave(val.trim());
          }
          onClose();
        }}
        className="p-6"
      >
        <h3 className="text-base font-semibold text-slate-900">{title}</h3>
        <p className="mt-1 text-xs text-slate-500">Enter a new name.</p>
        <input
          type="text"
          value={val}
          onChange={(e) => setVal(e.target.value)}
          className="mt-3.5 w-full px-3 py-2 text-xs rounded-lg border border-slate-200 bg-white text-slate-900 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 outline-none transition-all"
          autoFocus
        />
        <div className="mt-5 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={!val.trim() || val.trim() === initialValue}
            className="px-3.5 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed transition-all cursor-pointer shadow-xs"
          >
            Save
          </button>
        </div>
      </form>
    </Modal>
  );
}

function CustomSelect({
  value,
  onChange,
  options,
  className,
}: {
  value: string;
  onChange: (val: string) => void;
  options: { label: string; value: string }[];
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    if (open) {
      document.addEventListener("mousedown", handleClickOutside);
      document.addEventListener("keydown", handleKeyDown);
    }
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  const selectedOption = options.find((o) => o.value === value) || options[0];

  return (
    <div className={cx("relative inline-block text-left", className)} ref={containerRef}>
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        className={cx(
          "inline-flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg border bg-white text-xs font-medium text-slate-700 transition-all cursor-pointer shadow-2xs max-w-full",
          open
            ? "border-[#7054f0] ring-2 ring-[#7054f0]/20 text-[#5f45db]"
            : "border-slate-200/90 hover:border-[#cfc8f3] hover:bg-[#faf9ff] hover:text-[#5f45db]"
        )}
        aria-haspopup="listbox"
        aria-expanded={open}
      >
        <span className="truncate">{selectedOption?.label || "Select..."}</span>
        <ChevronDown size={13} className={cx("shrink-0 transition-transform", open ? "rotate-180 text-[#5f45db]" : "text-slate-400")} />
      </button>

      {open && (
        <div className="absolute right-0 top-full mt-1 min-w-full w-max max-w-[320px] max-h-60 overflow-auto rounded-xl border border-[#e8e4f8] bg-white py-1.5 text-xs shadow-xl shadow-[#191546]/8 ring-1 ring-black/5 z-50">
          {options.map((opt) => (
            <button
              key={opt.value}
              type="button"
              onClick={() => {
                onChange(opt.value);
                setOpen(false);
              }}
              className={cx(
                "w-full text-left px-3 py-1.5 flex items-center justify-between gap-2 text-xs transition-colors cursor-pointer",
                opt.value === value
                  ? "bg-[#f0edff] font-semibold text-[#5f45db]"
                  : "text-slate-700 hover:bg-[#faf9ff] hover:text-[#5f45db]"
              )}
            >
              <span>{opt.label}</span>
              {opt.value === value && <Check size={12} className="text-[#5f45db] shrink-0" />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function RowActionsDropdown({
  onReview,
  onRename,
  onMove,
  onExportPdf,
  onExportMarkdown,
  onDelete,
  className,
}: {
  onReview: () => void;
  onRename: () => void;
  onMove?: () => void;
  onExportPdf?: () => void;
  onExportMarkdown?: () => void;
  onDelete: () => void;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    if (open) {
      document.addEventListener("mousedown", handleClickOutside);
    }
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [open]);

  return (
    <div className={cx("relative inline-block text-left", className)} ref={containerRef}>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setOpen((prev) => !prev);
        }}
        className={cx(
          "w-8 h-8 rounded-lg inline-flex items-center justify-center transition-colors cursor-pointer",
          open
            ? "bg-[#f0edff] text-[#5f45db]"
            : "text-slate-500 hover:text-[#5f45db] hover:bg-[#f0edff]"
        )}
        aria-label="Actions"
        aria-expanded={open}
      >
        <MoreHorizontal size={16} />
      </button>

      {open && (
        <div
          className="absolute right-0 top-full mt-1 w-44 rounded-xl border border-[#e8e4f8] bg-white py-1.5 text-xs shadow-xl shadow-[#191546]/8 ring-1 ring-black/5 z-50"
          onClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            onClick={() => {
              setOpen(false);
              onReview();
            }}
            className="w-full text-left px-3 py-1.5 flex items-center gap-2.5 text-slate-700 hover:bg-[#faf9ff] hover:text-[#5f45db] transition-colors cursor-pointer group"
          >
            <ExternalLink size={14} className="text-slate-400 group-hover:text-[#5f45db] transition-colors" />
            <span className="font-medium">Review</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setOpen(false);
              onRename();
            }}
            className="w-full text-left px-3 py-1.5 flex items-center gap-2.5 text-slate-700 hover:bg-[#faf9ff] hover:text-[#5f45db] transition-colors cursor-pointer group"
          >
            <Edit3 size={14} className="text-slate-400 group-hover:text-[#5f45db] transition-colors" />
            <span className="font-medium">Rename</span>
          </button>
          {onMove && (
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                onMove();
              }}
              className="w-full text-left px-3 py-1.5 flex items-center gap-2.5 text-slate-700 hover:bg-[#faf9ff] hover:text-[#5f45db] transition-colors cursor-pointer group"
            >
              <Folder size={14} className="text-slate-400 group-hover:text-[#5f45db] transition-colors" />
              <span className="font-medium">Move to Folder</span>
            </button>
          )}
          {onExportPdf && (
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                onExportPdf();
              }}
              className="w-full text-left px-3 py-1.5 flex items-center gap-2.5 text-slate-700 hover:bg-[#faf9ff] hover:text-[#5f45db] transition-colors cursor-pointer group"
            >
              <Printer size={14} className="text-slate-400 group-hover:text-[#5f45db] transition-colors" />
              <span className="font-medium">Export as PDF</span>
            </button>
          )}
          {onExportMarkdown && (
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                onExportMarkdown();
              }}
              className="w-full text-left px-3 py-1.5 flex items-center gap-2.5 text-slate-700 hover:bg-[#faf9ff] hover:text-[#5f45db] transition-colors cursor-pointer group"
            >
              <Download size={14} className="text-slate-400 group-hover:text-[#5f45db] transition-colors" />
              <span className="font-medium">Export as Markdown</span>
            </button>
          )}
          <div className="my-1 border-t border-[#f0edff]" />
          <button
            type="button"
            onClick={() => {
              setOpen(false);
              onDelete();
            }}
            className="w-full text-left px-3 py-1.5 flex items-center gap-2.5 text-red-600 hover:bg-red-50 hover:text-red-700 transition-colors cursor-pointer group"
          >
            <Trash2 size={14} className="text-red-400 group-hover:text-red-600 transition-colors" />
            <span className="font-medium">Delete</span>
          </button>
        </div>
      )}
    </div>
  );
}

function FolderActionsDropdown({
  onOpen,
  onEdit,
  onReorder,
  onDelete,
  className,
}: {
  onOpen: () => void;
  onEdit: () => void;
  onReorder: () => void;
  onDelete: () => void;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    if (open) {
      document.addEventListener("mousedown", handleClickOutside);
    }
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [open]);

  return (
    <div className={cx("relative inline-block text-left", className)} ref={containerRef}>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setOpen((prev) => !prev);
        }}
        className={cx(
          "w-8 h-8 rounded-lg inline-flex items-center justify-center transition-colors cursor-pointer",
          open
            ? "bg-[#f0edff] text-[#5f45db]"
            : "text-slate-500 hover:text-[#5f45db] hover:bg-[#f0edff]"
        )}
        aria-label="Folder actions"
        aria-expanded={open}
      >
        <MoreHorizontal size={16} />
      </button>

      {open && (
        <div
          className="absolute right-0 top-full mt-1 w-44 rounded-xl border border-[#e8e4f8] bg-white py-1.5 text-xs shadow-xl shadow-[#191546]/8 ring-1 ring-black/5 z-50"
          onClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            onClick={() => {
              setOpen(false);
              onOpen();
            }}
            className="w-full text-left px-3 py-1.5 flex items-center gap-2.5 text-slate-700 hover:bg-[#faf9ff] hover:text-[#5f45db] transition-colors cursor-pointer group"
          >
            <FolderOpen size={14} className="text-slate-400 group-hover:text-[#5f45db] transition-colors" />
            <span className="font-medium">Open Folder</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setOpen(false);
              onEdit();
            }}
            className="w-full text-left px-3 py-1.5 flex items-center gap-2.5 text-slate-700 hover:bg-[#faf9ff] hover:text-[#5f45db] transition-colors cursor-pointer group"
          >
            <Edit3 size={14} className="text-slate-400 group-hover:text-[#5f45db] transition-colors" />
            <span className="font-medium">Rename / Edit</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setOpen(false);
              onReorder();
            }}
            className="w-full text-left px-3 py-1.5 flex items-center gap-2.5 text-slate-700 hover:bg-[#faf9ff] hover:text-[#5f45db] transition-colors cursor-pointer group"
          >
            <MoveRight size={14} className="text-slate-400 group-hover:text-[#5f45db] transition-colors" />
            <span className="font-medium">Move / Reorder</span>
          </button>
          <div className="my-1 border-t border-[#f0edff]" />
          <button
            type="button"
            onClick={() => {
              setOpen(false);
              onDelete();
            }}
            className="w-full text-left px-3 py-1.5 flex items-center gap-2.5 text-red-600 hover:bg-red-50 hover:text-red-700 transition-colors cursor-pointer group"
          >
            <Trash2 size={14} className="text-red-400 group-hover:text-red-600 transition-colors" />
            <span className="font-medium">Delete</span>
          </button>
        </div>
      )}
    </div>
  );
}

function LinkModal({
  onSave,
  onClose,
}: {
  onSave: (url: string) => void;
  onClose: () => void;
}) {
  const [url, setUrl] = useState("https://");
  return (
    <Modal onClose={onClose} width="380px">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (url.trim()) onSave(url.trim());
          onClose();
        }}
        className="p-5"
      >
        <h3 className="text-sm font-semibold text-slate-900">Insert Link</h3>
        <p className="mt-1 text-xs text-slate-500">Paste or type destination address.</p>
        <input
          type="url"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder="https://..."
          className="mt-3.5 w-full px-3 py-1.5 text-xs rounded-lg border border-slate-200 bg-white text-slate-900 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 outline-none transition-all"
          autoFocus
        />
        <div className="mt-4 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={!url.trim()}
            className="px-3.5 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 disabled:opacity-40 cursor-pointer shadow-xs"
          >
            Add Link
          </button>
        </div>
      </form>
    </Modal>
  );
}

function PersonalNotesToolbar() {
  const [linkOpen, setLinkOpen] = useState(false);
  const savedSelectionRef = useRef<Range | null>(null);

  const applyFormat = (command: string, arg?: string) => {
    document.execCommand(command, false, arg);
  };

  const handleLinkClick = () => {
    const sel = window.getSelection();
    if (sel && sel.rangeCount > 0) {
      savedSelectionRef.current = sel.getRangeAt(0).cloneRange();
    }
    setLinkOpen(true);
  };

  const handleLinkSave = (url: string) => {
    if (savedSelectionRef.current) {
      const sel = window.getSelection();
      sel?.removeAllRanges();
      sel?.addRange(savedSelectionRef.current);
    }
    applyFormat("createLink", url);
  };

  return (
    <>
      <div className="flex items-center gap-1 pb-2 mb-2 border-b border-slate-100">
        <button
          type="button"
          onMouseDown={(e) => {
            e.preventDefault();
            applyFormat("bold");
          }}
          className="w-7 h-7 rounded inline-flex items-center justify-center text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition-colors cursor-pointer"
          title="Bold (Ctrl+B)"
        >
          <FontBoldIcon className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onMouseDown={(e) => {
            e.preventDefault();
            applyFormat("italic");
          }}
          className="w-7 h-7 rounded inline-flex items-center justify-center text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition-colors cursor-pointer"
          title="Italic (Ctrl+I)"
        >
          <FontItalicIcon className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onMouseDown={(e) => {
            e.preventDefault();
            applyFormat("insertUnorderedList");
          }}
          className="w-7 h-7 rounded inline-flex items-center justify-center text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition-colors cursor-pointer"
          title="Bullet List"
        >
          <ListBulletIcon className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={handleLinkClick}
          className="w-7 h-7 rounded inline-flex items-center justify-center text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition-colors cursor-pointer"
          title="Insert Link"
        >
          <Link2Icon className="w-3.5 h-3.5" />
        </button>
      </div>
      {linkOpen && (
        <LinkModal
          onSave={handleLinkSave}
          onClose={() => setLinkOpen(false)}
        />
      )}
    </>
  );
}

function SlideArtwork({ slide, compact = false }: { slide: Slide; compact?: boolean }) {
  if (slide.imageDataUrl) {
    return (
      <div className={cx("slide-art", "slide-art-image", compact && "slide-art-compact")}>
        <img src={slide.imageDataUrl} alt={slide.title || `Slide ${slide.number}`} />
      </div>
    );
  }
  return (
    <div className={cx("slide-art", `slide-${slide.theme}`, compact && "slide-art-compact")}>
      <div className="slide-topline">
        <span>Slide {slide.number}</span>
        <span>{slide.time}</span>
      </div>
      <div className="slide-art-body">
        <div>
          <h3>{slide.title || `Slide ${slide.number}`}</h3>
          {!compact && slide.points.length > 0 && (
            <ul>
              {slide.points.slice(0, 3).map((point) => (
                <li key={point}>{point}</li>
              ))}
            </ul>
          )}
        </div>
      </div>
      {!compact && (
        <div className="slide-footer">
          <span>Lecture snapshot</span>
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

const ACTIVE_RECORDING_ID = "sample-client-server-architecture";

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
      void chrome.storage.local.set({ lastSyncAt: Date.now() }).catch(() => {});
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

function ReviewPage({
  lecture,
  initialSlideId,
  bookmarks,
  appearance,
  locationLabel,
  liveStatus,
  aiModel,
  autoFinish,
  onAutoFinishConsumed,
  onBack,
  onSlideChange,
  onUpdateSlide,
  onUpdateQuickNote,
  onBookmark,
  onApplyAppearance,
  toast,
}: {
  lecture: Lecture;
  initialSlideId: string;
  bookmarks: BookmarkType[];
  appearance: Appearance;
  locationLabel: string;
  liveStatus: "active" | "paused" | null;
  aiModel: LocalAiModelId;
  autoFinish: boolean;
  onAutoFinishConsumed: () => void;
  onBack: () => void;
  onSlideChange: (id: string) => void;
  onUpdateSlide: (slide: Slide) => void;
  onUpdateQuickNote: (slide: Slide, noteId: string, text: string | null) => Promise<void>;
  onBookmark: (slide: Slide) => void;
  onApplyAppearance: (appearance: Appearance) => void;
  toast: (toast: Toast) => void;
}) {
  const startIndex = Math.max(
    0,
    lecture.slides.findIndex((slide) => slide.id === initialSlideId),
  );
  const [index, setIndex] = useState(startIndex);
  const [tab, setTab] = useState<"raw" | "polished" | "personal">("raw");
  const [saved, setSaved] = useState(true);
  const [appearanceOpen, setAppearanceOpen] = useState(false);
  const [appearanceDraft, setAppearanceDraft] = useState(appearance);
  const [exportOpen, setExportOpen] = useState(false);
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
  const [clearPersonalConfirm, setClearPersonalConfirm] = useState(false);
  const [quickNoteToDelete, setQuickNoteToDelete] = useState<{ slide: Slide; noteId: string } | null>(null);
  const slide = lecture.slides[index] || lecture.slides[0];
  const quickNotes = slide ? getSlideQuickNotes(slide) : [];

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
      if (appearanceOpen || clearPersonalConfirm || quickNoteToDelete) return;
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
  }, [index, lecture.slides, onSlideChange, appearanceOpen, clearPersonalConfirm, quickNoteToDelete]);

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

  const htmlToMarkdown = (html: string) =>
    html
      .replace(/<h3[^>]*>(.*?)<\/h3>/gi, "### $1\n\n")
      .replace(/<strong[^>]*>(.*?)<\/strong>/gi, "**$1**")
      .replace(/<em[^>]*>(.*?)<\/em>/gi, "*$1*")
      .replace(/<li[^>]*>(.*?)<\/li>/gi, "- $1\n")
      .replace(/<\/(p|ul|ol|aside|div)>/gi, "\n\n")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<[^>]+>/g, "")
      .replace(/\n{3,}/g, "\n\n")
      .trim();

  const isPlaceholderPolished = (html: string) => {
    const plain = html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
    if (!plain) return true;
    return /Click\s+Re-polish with Local AI\s+to organize into structured notes/i.test(plain);
  };

  const handleExportMarkdown = () => {
    setExportOpen(false);
    const mdBody = lecture.slides
      .map((item) => {
        const sections = [`## Slide ${item.number}: ${item.title} (${item.time})`];
        if (item.imageDataUrl) {
          sections.push(`![Slide ${item.number}: ${item.title}](${item.imageDataUrl})`);
        }
        const hasPolished = !isPlaceholderPolished(item.polished);
        if (hasPolished) {
          sections.push(`### Summary & Key Points\n\n${htmlToMarkdown(item.polished)}`);
        }
        if (item.transcript && item.transcript.length > 0) {
          const rawLines = item.transcript
            .map((seg) => {
              const spk = seg.speaker && seg.speaker.trim() && seg.speaker !== "Speaker" ? ` **${seg.speaker.trim()}**: ` : " ";
              return `- (${seg.time})${spk}${seg.text}`;
            })
            .join("\n");
          sections.push(`### Raw Transcript\n\n${rawLines}`);
        }
        const personalText = item.personal ? htmlToMarkdown(item.personal) : "";
        if (personalText) {
          sections.push(`### My Notes\n\n${personalText}`);
        }
        if (!hasPolished && (!item.transcript || item.transcript.length === 0) && !personalText) {
          sections.push("_No notes or captions recorded for this slide._");
        }
        return sections.join("\n\n");
      })
      .join("\n\n---\n\n");
    const content = `# ${lecture.title}\n${formatDate(lecture.date)}\n\n${mdBody}\n`;
    const slug = lecture.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/(^-|-$)/g, "");
    const url = URL.createObjectURL(new Blob([content], { type: "text/markdown;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `${slug || "jotdown-notes"}.md`;
    link.click();
    URL.revokeObjectURL(url);
    toast({ message: "Exported lecture notes as Markdown (.md)." });
  };

  const handleExportPdf = () => {
    setExportOpen(false);
    const escapeHtml = (value: string) =>
      value
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");

    const slidesHtml = lecture.slides
      .map((item) => {
        const shotHtml = item.imageDataUrl
          ? `<img class="slide-shot" src="${item.imageDataUrl}" alt="Slide ${item.number}: ${escapeHtml(item.title)}" />`
          : "";
        const hasPolished = !isPlaceholderPolished(item.polished);
        const polishedHtml = hasPolished
          ? `<div class="notes"><h3>Summary & Key Points</h3>${item.polished}</div>`
          : "";
        const transcriptHtml =
          item.transcript && item.transcript.length > 0
            ? `<div class="notes raw-block"><h3>Raw Transcript</h3>${item.transcript
                .map((seg, sIdx, arr) => {
                  const speaker = (seg.speaker && seg.speaker.trim()) || "Speaker";
                  const isNewSpeaker = sIdx === 0 || arr[sIdx - 1].speaker !== seg.speaker;
                  const palette = getSpeakerColor(speaker);
                  const initials = getSpeakerInitials(speaker);
                  const avatarHtml = seg.avatarUrl
                    ? `<img class="raw-speaker-avatar" src="${escapeHtml(seg.avatarUrl)}" alt="${escapeHtml(speaker)}" onerror="this.style.display='none';if(this.nextElementSibling)this.nextElementSibling.style.display='inline-flex'" /><span class="raw-speaker-initials" style="background:${palette.bg};color:${palette.color};display:none">${initials}</span>`
                    : `<span class="raw-speaker-initials" style="background:${palette.bg};color:${palette.color}">${initials}</span>`;
                  const whisperTag =
                    seg.source === "whisper-verified" || seg.source === "whisper-fallback"
                      ? `<span class="whisper-pill">✓ Whisper</span>`
                      : "";
                  const headerHtml = isNewSpeaker
                    ? `<div class="raw-speaker-header">${avatarHtml}<span class="speaker-pill">${escapeHtml(speaker)}</span>${whisperTag}</div>`
                    : "";
                  return `
                    <div class="raw-turn">
                      ${headerHtml}
                      <p class="raw-line"><span class="raw-time">${escapeHtml(seg.time)}</span> — ${escapeHtml(seg.text)}</p>
                    </div>
                  `;
                })
                .join("")}</div>`
            : "";
        const personalHtml = item.personal
          ? `<div class="personal"><h3>My Notes</h3><div>${item.personal}</div></div>`
          : "";
        const emptyHtml =
          !hasPolished && (!item.transcript || item.transcript.length === 0) && !item.personal
            ? `<p class="empty-note">No notes or captions recorded for this slide.</p>`
            : "";

        return `
          <section class="slide">
            <div class="slide-head">
              <h2>Slide ${item.number}: ${escapeHtml(item.title)}</h2>
              <span>${escapeHtml(item.time)}</span>
            </div>
            ${shotHtml}
            ${polishedHtml}
            ${transcriptHtml}
            ${personalHtml}
            ${emptyHtml}
          </section>
        `;
      })
      .join("");

    const docHtml = `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(lecture.title)}</title>
  <style>
    @page { margin: 16mm; }
    body {
      font-family: "DM Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      color: #14153f;
      line-height: 1.55;
      margin: 0;
      padding: 0;
    }
    header {
      border-bottom: 1px solid #e2e8f0;
      padding-bottom: 8px;
      margin-bottom: 14px;
    }
    h1 {
      font-size: 22px;
      margin: 0 0 4px;
      letter-spacing: -0.3px;
    }
    .date {
      font-size: 13px;
      color: #64748b;
    }
    .slide {
      margin-bottom: 20px;
      padding-bottom: 16px;
      border-bottom: 1px solid #e2e8f0;
    }
    .slide-head {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      margin-bottom: 8px;
      break-after: avoid;
      page-break-after: avoid;
    }
    .slide-head, .slide-shot {
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .slide-head h2 {
      font-size: 15px;
      margin: 0;
    }
    .slide-head span {
      font-size: 12px;
      color: #64748b;
    }
    .slide-shot {
      display: block;
      width: 100%;
      max-height: 280px;
      object-fit: contain;
      border-radius: 8px;
      border: 1px solid #e2e8f0;
      margin: 6px 0 10px;
      background: #0f172a;
    }
    .notes { font-size: 13px; }
    .notes h3 { font-size: 13.5px; margin: 6px 0 4px; }
    .notes p, .notes ul { margin: 0 0 6px; }
    .notes ul { padding-left: 18px; }
    .raw-turn { margin-bottom: 5px; }
    .raw-speaker-header {
      display: flex;
      align-items: center;
      gap: 6px;
      margin-top: 7px;
      margin-bottom: 2px;
    }
    .raw-speaker-avatar {
      width: 18px;
      height: 18px;
      border-radius: 50%;
      object-fit: cover;
      display: inline-block;
      vertical-align: middle;
      border: 1px solid rgba(0, 0, 0, 0.08);
      flex-shrink: 0;
    }
    .raw-speaker-initials {
      width: 18px;
      height: 18px;
      border-radius: 50%;
      font-size: 9px;
      font-weight: 700;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      vertical-align: middle;
      flex-shrink: 0;
    }
    .speaker-pill {
      display: inline-block;
      font-size: 11px;
      font-weight: 700;
      color: #3730a3;
      background: #eef2ff;
      padding: 1.5px 7px;
      border-radius: 9999px;
      border: 1px solid #c7d2fe;
    }
    .whisper-pill {
      display: inline-block;
      font-size: 9.5px;
      font-weight: 600;
      color: #047857;
      background: #ecfdf5;
      padding: 1px 6px;
      border-radius: 9999px;
      border: 1px solid #a7f3d0;
    }
    .raw-line { font-size: 12.5px; margin: 0 0 2px; }
    .raw-time { color: #64748b; font-size: 11.5px; }
    .empty-note { font-size: 12.5px; color: #64748b; font-style: italic; margin: 4px 0; }
    .personal {
      margin-top: 8px;
      padding: 8px 10px;
      background: #f8fafc;
      border-left: 2px solid #6247f5;
      font-size: 12.5px;
    }
  </style>
</head>
<body>
  <header>
    <h1>${escapeHtml(lecture.title)}</h1>
    <div class="date">${escapeHtml(formatDate(lecture.date))}</div>
  </header>
  ${slidesHtml}
</body>
</html>`;

    const iframe = document.createElement("iframe");
    iframe.style.position = "fixed";
    iframe.style.right = "0";
    iframe.style.bottom = "0";
    iframe.style.width = "0";
    iframe.style.height = "0";
    iframe.style.border = "0";
    document.body.appendChild(iframe);

    const frameDoc = iframe.contentWindow?.document;
    if (frameDoc) {
      frameDoc.open();
      frameDoc.write(docHtml);
      frameDoc.close();
      const images = Array.from(frameDoc.querySelectorAll("img"));
      const waitImages = Promise.all(
        images.map((img) =>
          img.complete
            ? img.decode?.().catch(() => {})
            : new Promise<void>((resolve) => {
                img.onload = () => resolve();
                img.onerror = () => resolve();
              }),
        ),
      );
      Promise.race([waitImages, new Promise<void>((resolve) => window.setTimeout(resolve, 1200))]).then(
        () => {
          iframe.contentWindow?.focus();
          iframe.contentWindow?.print();
          window.setTimeout(() => iframe.remove(), 1200);
        },
      );
    } else {
      iframe.remove();
    }
  };

  const liveAppearance = appearanceOpen ? appearanceDraft : appearance;
  const noteStyle = appearanceStyle(liveAppearance);
  const bookmarked = Boolean(
    slide && bookmarks.some((item) => item.lectureId === lecture.id && item.slideId === slide.id),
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
      toast({ message: `Polished ${completed} slides locally with ${aiModel}.` });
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

  if (!slide) {
    return (
      <div className="review-page">
        <div className="review-context-bar">
          <button onClick={onBack}>
            <ArrowLeft size={15} /> Back
          </button>
          <span>
            My Library <ChevronRight size={12} /> {locationLabel} <ChevronRight size={12} />{" "}
            <strong>{shortLectureTitle(lecture.title)}</strong>
          </span>
        </div>
        <EmptyState
          icon={MonitorPlay}
          title="Capturing first slide…"
          text="JotDown is listening to your active lecture tab. Captured slides and live captions will appear here automatically."
        />
      </div>
    );
  }

  return (
    <div className="review-page">
      <div className="review-context-bar">
        <button onClick={onBack}>
          <ArrowLeft size={15} /> Back
        </button>
        <span>
          My Library <ChevronRight size={12} /> {locationLabel} <ChevronRight size={12} />{" "}
          <strong>{shortLectureTitle(lecture.title)}</strong>
        </span>
      </div>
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
              <div className="export-dropdown" role="menu">
                <button role="menuitem" onClick={handleExportPdf}>
                  <FileDown size={15} />
                  <span>PDF (.pdf)</span>
                </button>
                <button role="menuitem" onClick={handleExportMarkdown}>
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
          <div className="tabs" role="tablist">
            <button className={tab === "raw" ? "active" : ""} onClick={() => setTab("raw")}>
              <MessageSquareText size={15} /> Raw Transcript
            </button>
            <button
              className={tab === "polished" ? "active" : ""}
              onClick={() => setTab("polished")}
            >
              <Sparkles size={15} /> AI Polished
            </button>
            <button
              className={tab === "personal" ? "active" : ""}
              onClick={() => setTab("personal")}
            >
              <Edit3 size={15} /> My Notes
            </button>
          </div>
          {tab === "personal" && quickNotes.length > 0 && (
            <div className="review-quick-note">
              <strong>My Quick Notes</strong>
              {quickNotes.map((note, index) => (
                <form key={`${slide.id}:${note.id}`} onSubmit={(event) => {
                  event.preventDefault();
                  const text = new FormData(event.currentTarget).get("note");
                  if (typeof text === "string") void onUpdateQuickNote(slide, note.id, text);
                }}>
                  <textarea key={note.text} name="note" rows={2} aria-label={`Quick note ${index + 1}`} defaultValue={note.text} />
                  <div className="review-quick-note-actions">
                    <Button variant="ghost" type="button" onClick={() => setQuickNoteToDelete({ slide, noteId: note.id })}>
                      Delete quick note
                    </Button>
                    <Button variant="secondary" type="submit">Save quick note</Button>
                  </div>
                </form>
              ))}
            </div>
          )}
          {tab === "personal" && <PersonalNotesToolbar />}
          <div
            className={cx(
              "note-surface",
              liveAppearance.compact && "compact-notes",
              !liveAppearance.examTips && "deemphasize-exam",
            )}
            style={tab === "raw" ? undefined : noteStyle}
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

                    return (
                      <article className="transcript-segment" key={segment.id}>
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
                          {liveAppearance.timestamps && <time>{segment.time}</time>}
                          <div>
                            <p>{segment.correctedText || segment.text}</p>
                            {segment.correctedText && (
                              <details className="transcript-original">
                                <summary>Original Meet caption</summary>
                                <p>{segment.text}</p>
                              </details>
                            )}
                          </div>
                        </div>
                      </article>
                    );
                  })
                )}
              </div>
            ) : (
              <EditableNote
                syncKey={`${slide.id}:${tab}`}
                html={tab === "polished" ? slide.polished : slide.personal}
                placeholder="Add your own explanation, mnemonic, or question…"
                ariaLabel={
                  tab === "polished" ? "Editable polished notes" : "Editable personal notes"
                }
                onChange={(value) =>
                  editHtml(tab === "polished" ? "polished" : "personal", value)
                }
              />
            )}
          </div>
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
                onClick={() => setClearPersonalConfirm(true)}
              >
                Clear
              </Button>
            </div>
          )}
        </section>
      </div>
      {quickNoteToDelete && (
        <ConfirmModal
          title="Delete this quick note?"
          description="This note will be removed from the slide."
          onClose={() => setQuickNoteToDelete(null)}
          onConfirm={() => void onUpdateQuickNote(quickNoteToDelete.slide, quickNoteToDelete.noteId, null)}
        />
      )}
      {clearPersonalConfirm && (
        <ConfirmModal
          title="Clear Personal Note"
          description="Are you sure you want to clear your personal note for this slide?"
          confirmLabel="Clear Note"
          onConfirm={() => {
            onUpdateSlide({ ...slide, personal: "" });
            toast({ message: "Personal note cleared." });
          }}
          onClose={() => setClearPersonalConfirm(false)}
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
            if (unsaved && !window.confirm("Discard unsaved appearance changes?")) return;
            setAppearanceOpen(false);
            setAppearanceDraft(appearance);
            window.setTimeout(
              () => document.querySelector<HTMLButtonElement>(".appearance-trigger")?.focus(),
              0,
            );
          }}
        />
      )}
    </div>
  );
}

function shortLectureTitle(title: string) {
  return title.match(/^Lecture \d+/)?.[0] || title.replace(/^New Recording:\s*/, "");
}

function EditableNote({
  syncKey,
  html,
  placeholder,
  ariaLabel,
  onChange,
}: {
  syncKey: string;
  html: string;
  placeholder: string;
  ariaLabel: string;
  onChange: (value: string) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const lastInternalHtml = useRef<string | null>(null);
  const lastSyncKey = useRef<string>("");

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const keyChanged = lastSyncKey.current !== syncKey;
    const externalUpdate = html !== lastInternalHtml.current;
    if (keyChanged || externalUpdate) {
      if (el.innerHTML !== html) {
        el.innerHTML = html;
      }
      lastInternalHtml.current = html;
      lastSyncKey.current = syncKey;
    }
  }, [html, syncKey]);

  return (
    <div
      ref={ref}
      className="editable-note"
      contentEditable
      suppressContentEditableWarning
      data-placeholder={placeholder}
      aria-label={ariaLabel}
      onInput={(event) => {
        const raw = event.currentTarget.innerHTML;
        const normalized = raw === "<br>" || raw === "<p><br></p>" ? "" : raw;
        if (normalized === "" && raw !== "") {
          event.currentTarget.innerHTML = "";
        }
        lastInternalHtml.current = normalized;
        onChange(normalized);
      }}
    />
  );
}

function AppearanceDrawer({
  applied,
  draft,
  onChange,
  onApply,
  onClose,
}: {
  applied: Appearance;
  draft: Appearance;
  onChange: (appearance: Appearance) => void;
  onApply: () => void;
  onClose: () => void;
}) {
  const set = <K extends keyof Appearance>(key: K, value: Appearance[K]) =>
    onChange({ ...draft, [key]: value });
  const unsaved = JSON.stringify(draft) !== JSON.stringify(applied);
  const textColors: { label: string; value: Appearance["text"]; color: string }[] = [
    { label: "Navy", value: "Navy", color: "#14153F" },
    { label: "Gray", value: "Dark Gray", color: "#454754" },
    { label: "Violet", value: "Violet", color: "#6247F5" },
    { label: "Teal", value: "Teal", color: "#0F766E" },
  ];
  const accents: { label: string; value: Appearance["accent"]; color: string }[] = [
    { label: "Violet", value: "Violet", color: "#6247F5" },
    { label: "Blue", value: "Blue", color: "#2775E7" },
    { label: "Green", value: "Green", color: "#18885E" },
    { label: "Yellow", value: "Yellow", color: "#E0B62F" },
  ];
  return (
    <div className="appearance-backdrop" role="presentation" onMouseDown={onClose}>
      <aside
        className="appearance-drawer"
        role="dialog"
        aria-modal="true"
        aria-label="Note appearance"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="appearance-drawer-head">
          <div>
            <h2>Appearance</h2>
            <p>Reading preferences and typography settings</p>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Close appearance">
            <X size={18} />
          </button>
        </div>
        <div className="appearance-scroll">
          <div className="drawer-field">
            <span>Preset</span>
            <CustomSelect
              value={
                Object.entries(presets).find(
                  ([, value]) => JSON.stringify(value) === JSON.stringify(draft),
                )?.[0] || ""
              }
              onChange={(val) => {
                const preset = presets[val];
                if (preset) onChange(preset);
              }}
              options={Object.keys(presets).map((name) => ({ value: name, label: name }))}
            />
          </div>
          <ControlGroup title="Text size">
            <div className="drawer-segmented four">
              {([12, 14, 18, 22] as const).map((value) => (
                <button
                  className={draft.size === value ? "active" : ""}
                  key={value}
                  onClick={() => set("size", value)}
                >
                  {value === 12 ? "Small" : value === 14 ? "Medium" : value === 18 ? "Large" : "XL"}
                </button>
              ))}
            </div>
          </ControlGroup>
          <div className="drawer-field-pair">
            <div className="drawer-field">
              <span>Font family</span>
              <CustomSelect
                value={draft.font}
                onChange={(val) => set("font", val as Appearance["font"])}
                options={["DM Sans", "Arial", "Georgia"].map((font) => ({ value: font, label: font }))}
              />
            </div>
            <div className="drawer-field">
              <span>Line spacing</span>
              <CustomSelect
                value={String(draft.line)}
                onChange={(val) => set("line", Number(val) as Appearance["line"])}
                options={[
                  { value: "1.2", label: "Compact (1.2)" },
                  { value: "1.6", label: "Normal (1.6)" },
                  { value: "1.8", label: "Comfortable (1.8)" },
                ]}
              />
            </div>
          </div>
          <ControlGroup title="Text color">
            <div className="drawer-color-row">
              {textColors.map((item) => (
                <button
                  key={item.value}
                  className={draft.text === item.value ? "active" : ""}
                  onClick={() => set("text", item.value)}
                  title={item.label}
                >
                  <i style={{ background: item.color }} />
                  {item.label}
                </button>
              ))}
            </div>
          </ControlGroup>
          <ControlGroup title="Highlight color">
            <div className="drawer-color-row">
              {accents.map((item) => (
                <button
                  key={item.value}
                  className={draft.accent === item.value ? "active" : ""}
                  onClick={() => set("accent", item.value)}
                  title={item.label}
                >
                  <i style={{ background: item.color }} />
                  {item.label}
                </button>
              ))}
            </div>
          </ControlGroup>
          <ControlGroup title="Reading background">
            <div className="drawer-segmented">
              {[
                ["Light", "Default Light"],
                ["Warm Paper", "Warm Paper"],
                ["Dark", "Dark Mode"],
              ].map(([label, value]) => (
                <button
                  key={value}
                  className={draft.background === value ? "active" : ""}
                  onClick={() => set("background", value as Appearance["background"])}
                >
                  {label}
                </button>
              ))}
            </div>
          </ControlGroup>
          <details className="appearance-advanced">
            <summary>
              <span>More options</span>
              <ChevronDown size={16} />
            </summary>
            <div>
              <ControlGroup title="Paragraph spacing" description={`${draft.paragraph}px`}>
                <input
                  type="range"
                  min="4"
                  max="28"
                  step="4"
                  value={draft.paragraph}
                  onChange={(event) => set("paragraph", Number(event.target.value))}
                />
              </ControlGroup>
              {[
                ["Bold key terms", "boldTerms"],
                ["Show slide timestamps", "timestamps"],
                ["Emphasize exam tips", "examTips"],
                ["Compact mode", "compact"],
              ].map(([label, key]) => (
                <label className="drawer-check" key={key}>
                  <span>{label}</span>
                  <input
                    type="checkbox"
                    checked={draft[key as keyof Appearance] as boolean}
                    onChange={(event) =>
                      set(key as keyof Appearance, event.target.checked as never)
                    }
                  />
                </label>
              ))}
            </div>
          </details>
        </div>
        <div className="appearance-actions">
          <span className={unsaved ? "unsaved" : "saved"}>
            <i /> {unsaved ? "Unsaved changes" : "Saved locally"}
          </span>
          <Button variant="ghost" icon={RotateCcw} onClick={() => onChange(defaultAppearance)}>
            Reset to Default
          </Button>
          <Button onClick={onApply} disabled={!unsaved}>
            Apply Changes
          </Button>
        </div>
      </aside>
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

const folderColors = [
  { name: "JotDown Violet", value: "#6247F5" },
  { name: "Midnight Navy", value: "#22265A" },
  { name: "Teal", value: "#249B91" },
  { name: "Sky Blue", value: "#4C9BE8" },
  { name: "Warm Yellow", value: "#E3B53F" },
  { name: "Peach", value: "#E98D72" },
  { name: "Soft Gray", value: "#8D92A3" },
  { name: "Lavender", value: "#9A83E8" },
];

const folderIcons = [
  { id: "folder", label: "Folder", icon: Folder },
  { id: "code", label: "Web", icon: MonitorPlay },
  { id: "layout", label: "Design", icon: LayoutDashboard },
  { id: "database", label: "Database", icon: Database },
  { id: "study", label: "Study", icon: GraduationCap },
  { id: "notes", label: "Notes", icon: BookOpen },
  { id: "archive", label: "Archive", icon: Archive },
  { id: "spark", label: "Important", icon: Sparkles },
];

function FolderGlyph({ name, size = 20 }: { name: string; size?: number }) {
  const Icon = folderIcons.find((item) => item.id === name)?.icon || Folder;
  return <Icon size={size} aria-hidden="true" />;
}

function LibraryPage({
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
    const mdBody = lecture.slides
      .map((item) => {
        const sections = [`## Slide ${item.number}: ${item.title} (${item.time})`];
        if (item.imageDataUrl) {
          sections.push(`![Slide ${item.number}: ${item.title}](${item.imageDataUrl})`);
        }
        const plainPolished = stripHtml(item.polished).trim();
        const isPlaceholder = /Click\s+Re-polish with Local AI\s+to organize into structured notes/i.test(plainPolished);
        if (plainPolished && !isPlaceholder) {
          sections.push(`### Summary & Key Points\n\n${plainPolished}`);
        }
        if (item.transcript && item.transcript.length > 0) {
          const rawLines = item.transcript
            .map((seg) => {
              const spk = seg.speaker && seg.speaker.trim() && seg.speaker !== "Speaker" ? ` **${seg.speaker.trim()}**: ` : " ";
              return `- (${seg.time})${spk}${seg.text}`;
            })
            .join("\n");
          sections.push(`### Raw Transcript\n\n${rawLines}`);
        }
        const personalText = item.personal ? stripHtml(item.personal).trim() : "";
        if (personalText) {
          sections.push(`### My Notes\n\n${personalText}`);
        }
        return sections.join("\n\n");
      })
      .join("\n\n---\n\n");
    const content = `# ${lecture.title}\n${formatDate(lecture.date)}\n\n${mdBody}\n`;
    const url = URL.createObjectURL(
      new Blob([content], { type: "text/markdown;charset=utf-8" }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = `${lecture.title.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}.md`;
    link.click();
    URL.revokeObjectURL(url);
    toast({ message: "Lecture exported as Markdown (.md)." });
  };

  const exportLecturePdf = (lecture: Lecture) => {
    const escapeHtml = (value: string) =>
      value
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");

    const slidesHtml = lecture.slides
      .map((item) => {
        const shotHtml = item.imageDataUrl
          ? `<img class="slide-shot" src="${item.imageDataUrl}" alt="Slide ${item.number}: ${escapeHtml(item.title)}" />`
          : "";
        const plainPolished = stripHtml(item.polished).trim();
        const hasPolished = Boolean(
          plainPolished && !/Click\s+Re-polish with Local AI\s+to organize into structured notes/i.test(plainPolished),
        );
        const polishedHtml = hasPolished
          ? `<div class="notes"><h3>Summary & Key Points</h3>${item.polished}</div>`
          : "";
        const transcriptHtml =
          item.transcript && item.transcript.length > 0
            ? `<div class="notes raw-block"><h3>Raw Transcript</h3>${item.transcript
                .map((seg) => {
                  const speaker = (seg.speaker && seg.speaker.trim()) || "Speaker";
                  return `<p class="raw-line"><strong>${escapeHtml(speaker)}</strong> <span class="raw-time">(${escapeHtml(seg.time)})</span> — ${escapeHtml(seg.text)}</p>`;
                })
                .join("")}</div>`
            : "";
        const personalHtml = item.personal
          ? `<div class="personal"><h3>My Notes</h3><div>${item.personal}</div></div>`
          : "";
        return `
          <section class="slide">
            <div class="slide-head">
              <h2>Slide ${item.number}: ${escapeHtml(item.title)}</h2>
              <span>${escapeHtml(item.time)}</span>
            </div>
            ${shotHtml}
            ${polishedHtml}
            ${transcriptHtml}
            ${personalHtml}
          </section>
        `;
      })
      .join("");

    const docHtml = `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(lecture.title)}</title>
  <style>
    @page { margin: 16mm; }
    body { font-family: "DM Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; color: #14153f; line-height: 1.55; margin: 0; padding: 0; }
    header { border-bottom: 1px solid #e2e8f0; padding-bottom: 8px; margin-bottom: 14px; }
    h1 { font-size: 22px; margin: 0 0 4px; }
    .date { font-size: 13px; color: #64748b; }
    .slide { margin-bottom: 20px; padding-bottom: 16px; border-bottom: 1px solid #e2e8f0; }
    .slide-head { display: flex; justify-content: space-between; align-items: baseline; margin-bottom: 8px; break-after: avoid; }
    .slide-head h2 { font-size: 15px; margin: 0; }
    .slide-head span { font-size: 12px; color: #64748b; }
    .slide-shot { display: block; width: 100%; max-height: 280px; object-fit: contain; border-radius: 8px; border: 1px solid #e2e8f0; margin: 6px 0 10px; background: #0f172a; }
    .notes { font-size: 13px; }
    .notes h3 { font-size: 13.5px; margin: 6px 0 4px; }
    .raw-line { font-size: 12.5px; margin: 0 0 4px; }
    .raw-time { color: #64748b; font-size: 11.5px; }
    .personal { margin-top: 8px; padding: 8px 10px; background: #f8fafc; border-left: 2px solid #6247f5; font-size: 12.5px; }
  </style>
</head>
<body>
  <header>
    <h1>${escapeHtml(lecture.title)}</h1>
    <div class="date">${escapeHtml(formatDate(lecture.date))}</div>
  </header>
  ${slidesHtml}
</body>
</html>`;

    const iframe = document.createElement("iframe");
    iframe.style.position = "fixed";
    iframe.style.right = "0";
    iframe.style.bottom = "0";
    iframe.style.width = "0";
    iframe.style.height = "0";
    iframe.style.border = "0";
    document.body.appendChild(iframe);
    const frameDoc = iframe.contentWindow?.document;
    if (frameDoc) {
      frameDoc.open();
      frameDoc.write(docHtml);
      frameDoc.close();
      const images = Array.from(frameDoc.querySelectorAll("img"));
      const waitImages = Promise.all(
        images.map((img) =>
          img.complete
            ? img.decode?.().catch(() => {})
            : new Promise<void>((resolve) => {
                img.onload = () => resolve();
                img.onerror = () => resolve();
              }),
        ),
      );
      Promise.race([waitImages, new Promise<void>((resolve) => window.setTimeout(resolve, 1200))]).then(() => {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
        window.setTimeout(() => iframe.remove(), 1200);
      });
    } else {
      iframe.remove();
    }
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

function LibraryToolbar({
  query,
  onQuery,
  sort,
  onSort,
  placeholder,
  lectureMode = false,
}: {
  query: string;
  onQuery: (value: string) => void;
  sort: string;
  onSort: (value: string) => void;
  placeholder: string;
  lectureMode?: boolean;
}) {
  return (
    <div className="library-tools library-toolbar">
      <label className="search-box">
        <Search size={17} />
        <input value={query} onChange={(e) => onQuery(e.target.value)} placeholder={placeholder} />
        {query && (
          <button onClick={() => onQuery("")} aria-label="Clear search">
            <X size={15} />
          </button>
        )}
      </label>
      <div className="flex items-center gap-1.5">
        <CustomSelect
          value={sort}
          onChange={onSort}
          options={[
            { value: "updated", label: lectureMode ? "Newest Lecture" : "Recently Updated" },
            { value: "name", label: "Name" },
            ...(!lectureMode ? [{ value: "count", label: "Number of Lectures" }] : []),
          ]}
        />
      </div>
    </div>
  );
}

function FolderCard({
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

function FolderEditorModal({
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

function MoveLectureModal({
  lecture,
  folders,
  onClose,
  onMove,
}: {
  lecture: Lecture;
  folders: LibraryFolder[];
  onClose: () => void;
  onMove: (folderId: string | null) => void;
}) {
  const isUnassigned = lecture.folderId === null;
  const [destination, setDestination] = useState(
    lecture.folderId || folders[0]?.id || "recordings",
  );
  return (
    <Modal onClose={onClose} width="440px">
      <div className="move-lecture-modal">
        <span className="modal-icon">
          <FolderOpen size={23} />
        </span>
        <h2>Move to Folder</h2>
        <p>Move “{lecture.title}” without changing its transcript, slides, notes, or bookmarks.</p>
        {folders.length ? (
          <div className="mt-3 text-left">
            <span className="text-xs font-medium text-slate-700 block mb-1.5">Destination</span>
            <CustomSelect
              value={destination}
              onChange={(val) => setDestination(val)}
              options={[
                ...folders.map((folder) => ({ value: folder.id, label: folder.name })),
                ...(!isUnassigned ? [{ value: "recordings", label: "Recordings" }] : []),
              ]}
              className="w-full"
            />
          </div>
        ) : (
          <div className="move-empty-note">
            <Folder size={17} />
            <span>Create a custom folder before moving this recording.</span>
          </div>
        )}
        <div className="modal-actions">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            disabled={!folders.length}
            onClick={() => onMove(destination === "recordings" ? null : destination)}
          >
            Move Lecture
          </Button>
        </div>
      </div>
    </Modal>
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
    setBookmarkedOnly(false);
  };

  return (
    <div>
      <section className="page-heading">
        <h1>Search Notes</h1>
        <p>
          Find source passages, not generated answers. Results open at the exact lecture moment.
        </p>
      </section>
      <div className="search-hero card">
        <label className="search-box search-box-large">
          <Search size={20} />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search transcripts, slides, or topics…"
          />
          {query && (
            <button onClick={() => setQuery("")} aria-label="Clear search">
              <X size={17} />
            </button>
          )}
        </label>
      </div>
      <div className="filter-bar">
        <CustomSelect
          value={subject}
          onChange={setSubject}
          options={[
            { value: "all", label: "All subjects" },
            ...subjects.map((item) => ({ value: item.id, label: item.code })),
          ]}
        />
        <label className="checkbox-filter">
          <input
            type="checkbox"
            checked={bookmarkedOnly}
            onChange={(e) => setBookmarkedOnly(e.target.checked)}
          />{" "}
          Bookmarked only
        </label>
        <CustomSelect
          value={sort}
          onChange={setSort}
          options={[
            { value: "relevance", label: "Most relevant" },
            { value: "date", label: "Newest lecture" },
          ]}
        />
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
                    {lecture.title}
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
  onSaveNote,
  onRemove,
}: {
  lectures: Lecture[];
  bookmarks: BookmarkType[];
  onOpen: (lectureId: string, slideId?: string) => void;
  onSaveNote: (id: string, note: string) => Promise<boolean>;
  onRemove: (bookmark: BookmarkType) => void;
}) {
  const [filter, setFilter] = useState("All");
  const [editingBookmark, setEditingBookmark] = useState<BookmarkType | null>(null);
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
          <h1>Bookmarks</h1>
          <p>{bookmarks.length} saved moments</p>
        </div>
      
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
                      {bookmark.note && (
                        <p className="bookmark-note"><strong>Note</strong> {bookmark.note}</p>
                      )}
                    </div>
                    <div className="bookmark-actions">
                      <Button variant="secondary" onClick={() => onOpen(lecture.id, slide.id)}>
                        Open Moment
                      </Button>
                      <button
                        className="icon-btn"
                        onClick={() => setEditingBookmark(bookmark)}
                        aria-label="Edit bookmark note"
                        title="Edit bookmark note"
                      >
                        <Edit3 size={17} />
                      </button>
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
      {editingBookmark && (
        <BookmarkNoteEditor
          bookmark={editingBookmark}
          onSave={onSaveNote}
          onClose={() => setEditingBookmark(null)}
        />
      )}
    </div>
  );
}

function BookmarkNoteEditor({
  bookmark,
  onSave,
  onClose,
}: {
  bookmark: BookmarkType;
  onSave: (id: string, note: string) => Promise<boolean>;
  onClose: () => void;
}) {
  const [note, setNote] = useState(bookmark.note || "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  return (
    <Modal width="360px" labelledBy="bookmark-note-editor-title" onClose={saving ? undefined : onClose}>
      <form
        className="bookmark-note-editor"
        onSubmit={async (event) => {
          event.preventDefault();
          if (saving) return;
          setSaving(true);
          setError("");
          try {
            if (await onSave(bookmark.id, note.trim())) {
              onClose();
              return;
            }
            setError("This bookmark is no longer available.");
          } catch {
            setError("Could not save the note. Try again.");
          }
          setSaving(false);
        }}
      >
        <h2 id="bookmark-note-editor-title">Edit bookmark note</h2>
        <textarea
          aria-label="Bookmark note"
          placeholder="What makes this moment important?"
          rows={3}
          value={note}
          onChange={(event) => setNote(event.target.value)}
          readOnly={saving}
          autoFocus
        />
        {error && <p className="bookmark-note-error" role="alert">{error}</p>}
        <div>
          <Button type="button" variant="secondary" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button type="submit" disabled={saving}>Save Note</Button>
        </div>
      </form>
    </Modal>
  );
}

function SettingsPage({
  lectures,
  bookmarks,
  folders,
  appearance,
  aiModel,
  onAiModelChange,
  onRestore,
  onChange,
  toast,
}: {
  lectures: Lecture[];
  bookmarks: BookmarkType[];
  folders: LibraryFolder[];
  appearance: Appearance;
  aiModel: LocalAiModelId;
  onAiModelChange: (model: LocalAiModelId) => void;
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
        </div>
      )}
    </div>
  );
}

function GettingStarted({ onStart, onComplete }: { onStart: () => void; onComplete: () => void }) {
  const [openFaq, setOpenFaq] = useState(0);
  const steps = [
    [
      "Automatic Meet captions",
      "JotDown enables and hides Meet captions during capture. Their text is saved and captions become visible again when you stop.",
      MessageSquareText,
    ],
    [
      "Open the JotDown extension",
      "Choose a subject for the lecture and allow Chrome to share the Meet tab audio.",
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
      "Shared slides, Meet caption text, timestamps, bookmarks, and Meet tab audio for on-device Whisper transcription.",
    ],
    [
      "What permission do I need?",
      "Confirm instructor consent and allow Chrome to share the Meet tab audio.",
    ],
    [
      "Where is my data stored?",
      "In this browser on the current device. Lectures do not automatically synchronize across devices.",
    ],
    [
      "What happens when captions are unavailable?",
      "When tab audio is available, on-device Whisper can transcribe clear speech alongside Meet captions.",
    ],
    [
      "Does JotDown use cloud AI?",
      "Whisper transcription and note polishing run on your device.",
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

// CaptureFlow removed from dashboard; capture is managed via the Chrome Extension popup & floating indicator.

function PrivacyPage({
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
  const fontFamilyMap: Record<string, string> = {
    "DM Sans": '"DM Sans", system-ui, -apple-system, sans-serif',
    Arial: 'Arial, "Helvetica Neue", sans-serif',
    Georgia: "Georgia, serif",
  };
  return {
    "--note-size": `${appearance.size}px`,
    "--note-line": appearance.line,
    "--paragraph-gap": `${appearance.paragraph}px`,
    "--note-text": appearance.background === "Dark Mode" ? "#F7F7FC" : text,
    "--note-accent": appearance.background === "Dark Mode" ? "#A99AFB" : accent,
    "--note-bg": background,
    "--note-weight": appearance.boldTerms ? 750 : 600,
    fontFamily: fontFamilyMap[appearance.font] || fontFamilyMap["DM Sans"],
  } as CSSProperties;
}

export default App;
