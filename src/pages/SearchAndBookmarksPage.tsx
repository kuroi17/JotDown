import { useState } from "react";
import {
  Badge,
  Button,
  CustomSelect,
  Modal,
  EmptyState,
  formatDate,
  highlight,
  SlideArtwork,
  stripHtml,
} from "../components/DashboardPrimitives";
import { ArrowRight, Bookmark, Edit3, Play, Search, Trash2, X } from "../components/Icons";
import { subjects, type Bookmark as BookmarkType, type Lecture } from "../data";

export function SearchPage({
  lectures,
  bookmarks,
  onOpen,
}: {
  lectures: Lecture[];
  bookmarks: BookmarkType[];
  onOpen: (lectureId: string, slideId?: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [mode] = useState<"keyword" | "smart">("keyword");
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
                  <p className="result-lecture">{lecture.title}</p>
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

export function BookmarksPage({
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
        className="dialog-content"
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
        <h2 id="bookmark-note-editor-title" className="dialog-title">Edit bookmark note</h2>
        <textarea
          className="dialog-field"
          aria-label="Bookmark note"
          placeholder="What makes this moment important?"
          rows={3}
          value={note}
          onChange={(event) => setNote(event.target.value)}
          readOnly={saving}
          autoFocus
        />
        {error && <p className="bookmark-note-error" role="alert">{error}</p>}
        <div className="modal-actions">
          <Button type="button" variant="secondary" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button type="submit" disabled={saving}>Save Note</Button>
        </div>
      </form>
    </Modal>
  );
}
