import { useEffect, useId, useRef, useState, type CSSProperties, type ComponentType, type ReactNode } from "react";
import JotMascot from "./JotMascot";
import {
  Bookmark,
  Check,
  ChevronDown,
  Download,
  Edit3,
  ExternalLink,
  Eye,
  Folder,
  FolderOpen,
  FontBoldIcon,
  FontItalicIcon,
  Link2Icon,
  ListBulletIcon,
  MoreHorizontal,
  MoveRight,
  Printer,
  Search,
  SlidersHorizontal,
  Trash2,
  X,
  type IconProps,
} from "./Icons";
import {
  defaultAppearance,
  type Appearance,
  type Bookmark as BookmarkType,
  type Lecture,
  type LibraryFolder,
  type Slide,
} from "../data";
import type { LocalAiModelId, WhisperMode } from "../db/jotdownDb";

export type Page = "review" | "library" | "bookmarks" | "shared" | "settings";
export type { Toast } from "./feedback";

export const LEGACY_STORAGE_KEY = "jotdown-prototype-v2";

export type StoredState = {
  lectures: Lecture[];
  bookmarks: BookmarkType[];
  appearance: Appearance;
  onboardingComplete: boolean;
  folders: LibraryFolder[];
  aiModel?: LocalAiModelId;
  whisperMode?: WhisperMode;
};

export const navGroups: { label: string; items: { id: Page; label: string; icon: ComponentType<IconProps> }[] }[] =
  [
    {
      label: "Workspace",
      items: [
        { id: "library", label: "My Library", icon: FolderOpen },
        { id: "bookmarks", label: "Bookmarks", icon: Bookmark },
        { id: "shared", label: "Shared Space", icon: Folder },
      ],
    },
    {
      label: "Utilities",
      items: [{ id: "settings", label: "Settings", icon: SlidersHorizontal }],
    },
  ];

export const presets: Record<string, Appearance> = {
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

export function cx(...values: (string | false | undefined | null)[]) {
  return values.filter(Boolean).join(" ");
}

export function formatDate(value: string) {
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(new Date(`${value}T12:00:00`));
}

export function stripHtml(value: string) {
  return value.replace(/<[^>]*>/g, " ");
}

export function highlight(text: string, terms: string[]) {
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

export function appearanceStyle(appearance: Appearance): CSSProperties {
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

export function Button({
  children,
  variant = "primary",
  icon: Icon,
  className,
  ...props
}: React.ComponentPropsWithRef<"button"> & {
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

export function Badge({
  children,
  tone = "neutral",
}: {
  children: ReactNode;
  tone?: "neutral" | "violet" | "teal" | "yellow" | "red" | "blue";
}) {
  return <span className={cx("badge", `badge-${tone}`)}>{children}</span>;
}

export function Logo({ compact = false }: { compact?: boolean }) {
  return (
    <div className="logo">
      <span className="logo-mark">
        <img src="/logo.png" alt="JotDown" />
      </span>
      {!compact && <span>JotDown</span>}
    </div>
  );
}

export function EmptyState({
  icon: Icon = Search,
  title,
  text,
  action,
  showJot = false,
}: {
  icon?: ComponentType<IconProps>;
  title: string;
  text: string;
  action?: ReactNode;
  showJot?: boolean;
}) {
  return (
    <div className={cx("empty-state", showJot && "empty-state-illustrated")}>
      {showJot ? (
        <JotMascot mood="idle" decorative />
      ) : (
        <span className="empty-icon">
          <Icon size={24} />
        </span>
      )}
      <h3>{title}</h3>
      <p>{text}</p>
      {action}
    </div>
  );
}

export function Modal({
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

export function RenameModal({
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
        className="dialog-content"
      >
        <h3 className="dialog-title">{title}</h3>
        <p className="dialog-description">Enter a new name.</p>
        <input
          type="text"
          value={val}
          onChange={(e) => setVal(e.target.value)}
          className="dialog-field"
          autoFocus
        />
        <div className="modal-actions">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={!val.trim() || val.trim() === initialValue}>
            Save
          </Button>
        </div>
      </form>
    </Modal>
  );
}

export function CustomSelect({
  value,
  onChange,
  options,
  className,
  triggerLabel,
  disabled,
}: {
  value: string;
  onChange: (val: string) => void;
  options: { label: string; value: string }[];
  className?: string;
  triggerLabel?: string;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const list = listRef.current;
    const option = list?.querySelector<HTMLButtonElement>('[aria-selected="true"]') ??
      list?.querySelector<HTMLButtonElement>('[role="option"]');
    option?.focus();

    function handleClickOutside(event: MouseEvent) {
      if (containerRef.current && !event.composedPath().includes(containerRef.current)) {
        setOpen(false);
      }
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        setOpen(false);
        triggerRef.current?.focus();
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  const selectedOption = options.find((o) => o.value === value) || options[0];

  return (
    <div
      className={cx("custom-select relative inline-block text-left", className)}
      ref={containerRef}
      onBlur={(event) => {
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
    >
      <button
        ref={triggerRef}
        id={`${id}-trigger`}
        type="button"
        disabled={disabled}
        onClick={() => setOpen((prev) => !prev)}
        className={cx(
          "custom-select-trigger inline-flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg border bg-white text-xs font-medium text-slate-700 transition-all cursor-pointer shadow-2xs max-w-full",
          open
            ? "border-[#7054f0] ring-2 ring-[#7054f0]/20 text-[#5f45db]"
            : "border-slate-200/90 hover:border-[#cfc8f3] hover:bg-[#faf9ff] hover:text-[#5f45db]",
        )}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
      >
        <span className="truncate">{triggerLabel ?? (selectedOption?.label || "Select...")}</span>
        <ChevronDown size={13} className={cx("shrink-0 transition-transform", open ? "rotate-180 text-[#5f45db]" : "text-slate-400")} />
      </button>

      {open && !disabled && (
        <div
          id={id}
          ref={listRef}
          role="listbox"
          aria-labelledby={`${id}-trigger`}
          className="custom-select-list absolute right-0 top-full mt-1 min-w-full w-max max-w-[320px] max-h-60 overflow-auto rounded-xl border border-[#e8e4f8] bg-white py-1.5 text-xs shadow-xl shadow-[#191546]/8 ring-1 ring-black/5 z-50"
          onKeyDown={(event) => {
            const items = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="option"]'));
            const root = event.currentTarget.getRootNode() as Document | ShadowRoot;
            const current = items.indexOf(root.activeElement as HTMLButtonElement);
            let next: number;
            switch (event.key) {
              case "ArrowUp": next = Math.max(0, current - 1); break;
              case "ArrowDown": next = Math.min(items.length - 1, current + 1); break;
              case "Home": next = 0; break;
              case "End": next = items.length - 1; break;
              default: return;
            }
            event.preventDefault();
            items[next]?.focus();
          }}
        >
          {options.map((opt) => (
            <button
              key={opt.value}
              type="button"
              role="option"
              aria-selected={opt.value === value}
              tabIndex={-1}
              onClick={() => {
                setOpen(false);
                triggerRef.current?.focus();
                onChange(opt.value);
              }}
              className={cx(
                "custom-select-option w-full text-left px-3 py-1.5 flex items-center justify-between gap-2 text-xs transition-colors cursor-pointer",
                opt.value === value
                  ? "bg-[#f0edff] font-semibold text-[#5f45db]"
                  : "text-slate-700 hover:bg-[#faf9ff] hover:text-[#5f45db]",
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

export function RowActionsDropdown({
  onReview,
  onEdit,
  editLabel = "Rename",
  onMove,
  onExportPdf,
  onExportMarkdown,
  onDelete,
  className,
  label = "Actions",
}: {
  onReview?: () => void;
  onEdit: () => void;
  editLabel?: string;
  onMove?: () => void;
  onExportPdf?: () => void;
  onExportMarkdown?: () => void;
  onDelete: () => void;
  className?: string;
  label?: string;
}) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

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
    <div
      className={cx("relative inline-block text-left", className)}
      ref={containerRef}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
      onKeyDown={(event) => {
        if (open && event.key === "Escape") {
          event.stopPropagation();
          setOpen(false);
          triggerRef.current?.focus();
        }
      }}
    >
      <button
        type="button"
        ref={triggerRef}
        onClick={(e) => {
          e.stopPropagation();
          setOpen((prev) => !prev);
        }}
        className={cx(
          "w-8 h-8 rounded-lg inline-flex items-center justify-center transition-colors cursor-pointer",
          open
            ? "bg-[#f0edff] text-[#5f45db]"
            : "text-slate-500 hover:text-[#5f45db] hover:bg-[#f0edff]",
        )}
        aria-label={label}
        aria-expanded={open}
      >
        <MoreHorizontal size={16} />
      </button>

      {open && (
        <div
          className="absolute right-0 top-full mt-1 w-44 rounded-xl border border-[#e8e4f8] bg-white py-1.5 text-xs shadow-xl shadow-[#191546]/8 ring-1 ring-black/5 z-50"
          onClick={(e) => e.stopPropagation()}
        >
          {onReview && (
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
          )}
          <button
            type="button"
            onClick={() => {
              setOpen(false);
              onEdit();
            }}
            className="w-full text-left px-3 py-1.5 flex items-center gap-2.5 text-slate-700 hover:bg-[#faf9ff] hover:text-[#5f45db] transition-colors cursor-pointer group"
          >
            <Edit3 size={14} className="text-slate-400 group-hover:text-[#5f45db] transition-colors" />
            <span className="font-medium">{editLabel}</span>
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

export function FolderActionsDropdown({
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
            : "text-slate-500 hover:text-[#5f45db] hover:bg-[#f0edff]",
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

export function LinkModal({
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
        className="dialog-content"
      >
        <h3 className="dialog-title">Insert Link</h3>
        <p className="dialog-description">Paste or type destination address.</p>
        <input
          type="url"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder="https://..."
          className="dialog-field"
          autoFocus
        />
        <div className="modal-actions">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={!url.trim()}>
            Add Link
          </Button>
        </div>
      </form>
    </Modal>
  );
}

export function PersonalNotesToolbar() {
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
      {linkOpen && <LinkModal onSave={handleLinkSave} onClose={() => setLinkOpen(false)} />}
    </>
  );
}

export function SlideArtwork({ slide, compact = false }: { slide: Slide; compact?: boolean }) {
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

export function SunContrast() {
  return <Eye />;
}

export function ControlGroup({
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

export function Swatches({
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
