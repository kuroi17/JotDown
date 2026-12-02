import { useState } from "react";
import {
  Button,
  EmptyState,
  formatDate,
  RowActionsDropdown,
} from "../components/DashboardPrimitives";
import AnnotationEditor from "../components/AnnotationEditor";
import { ArrowRight, Bookmark, Search, X } from "../components/Icons";
import type { Bookmark as BookmarkType, Lecture } from "../data";
import { annotationReviewTarget, bookmarkAnnotationKey, timestampSeconds } from "../lectureAnnotations";
import type { ReviewTarget } from "./ReviewPage";

function bookmarkDate(bookmark: BookmarkType, lecture: Lecture) {
  if (typeof bookmark.createdAt === "number" && Number.isFinite(bookmark.createdAt)) {
    return bookmark.createdAt;
  }

  const savedAt = /^b-(\d{13})$/.exec(bookmark.id)?.[1];
  if (savedAt) return Number(savedAt);

  const captureStart = /^lecture-live-(\d{13})$/.exec(lecture.id)?.[1];
  const lectureStart = captureStart ? Number(captureStart) : Date.parse(lecture.date);
  return (lectureStart || 0) + (timestampSeconds(bookmark.timestamp) ?? 0) * 1000;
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
  onOpen: (lectureId: string, slideId?: string, target?: ReviewTarget) => void;
  onSaveNote: (id: string, note: string) => Promise<boolean>;
  onRemove: (bookmark: BookmarkType) => void;
}) {
  const [query, setQuery] = useState("");
  const [lectureFilter, setLectureFilter] = useState("");
  const [sort, setSort] = useState("newest");
  const [editingBookmark, setEditingBookmark] = useState<BookmarkType | null>(null);
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const lecturesById = new Map(lectures.map((lecture) => [lecture.id, lecture]));
  const selectedLecture = lecturesById.has(lectureFilter) ? lectureFilter : "";
  const bookmarkedLectures = new Set(bookmarks.map((bookmark) => bookmark.lectureId));
  const lectureOptions = lectures
    .filter(({ id }) => id === selectedLecture || bookmarkedLectures.has(id))
    .sort((a, b) => a.title.localeCompare(b.title) || b.date.localeCompare(a.date));
  const lectureTitleCounts = new Map<string, number>();
  for (const { title } of lectureOptions) {
    lectureTitleCounts.set(title, (lectureTitleCounts.get(title) ?? 0) + 1);
  }
  const displayed = bookmarks.flatMap((bookmark) => {
    if (selectedLecture && bookmark.lectureId !== selectedLecture) return [];
    const lecture = lecturesById.get(bookmark.lectureId);
    if (!lecture) return [];

    const searchableText = [bookmark.note, bookmark.title, bookmark.excerpt, lecture.title]
      .join(" ").toLowerCase();
    if (!terms.every((term) => searchableText.includes(term))) return [];

    const slide = lecture.slides.find((item) => item.id === bookmark.slideId);
    return [{ bookmark, lecture, slide, date: bookmarkDate(bookmark, lecture) }];
  }).sort((a, b) => sort === "newest" ? b.date - a.date : a.date - b.date);

  return (
    <div>
      <h1 className="sr-only">Bookmarks</h1>
      <div className="library-tools library-toolbar bookmarks-toolbar">
        <div className="search-box">
          <Search size={17} aria-hidden="true" />
          <input
            aria-label="Search bookmarks"
            placeholder="Search bookmarks…"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          {query && (
            <button type="button" onClick={() => setQuery("")} aria-label="Clear search">
              <X size={15} />
            </button>
          )}
        </div>
        <select
          className="bookmark-lecture-filter"
          aria-label="Filter bookmarks by lecture"
          value={selectedLecture}
          onChange={(event) => setLectureFilter(event.target.value)}
        >
          <option value="">All Lectures</option>
          {lectureOptions.map((lecture) => (
            <option key={lecture.id} value={lecture.id}>
              {(lectureTitleCounts.get(lecture.title) ?? 0) > 1
                ? `${lecture.title} · ${formatDate(lecture.date)}`
                : lecture.title}
            </option>
          ))}
        </select>
        <select aria-label="Sort bookmarks" value={sort} onChange={(event) => setSort(event.target.value)}>
          <option value="newest">Newest</option>
          <option value="oldest">Oldest</option>
        </select>
      </div>
      {displayed.length > 0 ? (
        <ul className="bookmark-list card" aria-label="Saved bookmarks" role="list">
          {displayed.map(({ bookmark, lecture, slide }) => (
            <li className="bookmark-card" key={bookmark.id}>
              <button
                type="button"
                className="bookmark-open"
                onClick={() => onOpen(
                  lecture.id,
                  slide?.id,
                  slide && annotationReviewTarget(bookmarkAnnotationKey(bookmark.id), bookmark.highlight),
                )}
              >
                <span className="bookmark-mark" aria-hidden="true"><Bookmark size={17} /></span>
                <span className="bookmark-copy">
                  <span className="sr-only">Open bookmark </span>
                  {bookmark.note?.trim() ? (
                    <>
                      <span className="bookmark-note">{bookmark.note}</span>
                      {bookmark.highlight && <span className="bookmark-excerpt">{bookmark.highlight.text}</span>}
                    </>
                  ) : (
                    <>
                      <span className="bookmark-title">{bookmark.title}</span>
                      {bookmark.excerpt && <span className="bookmark-excerpt">{bookmark.excerpt}</span>}
                    </>
                  )}
                  <span className="bookmark-meta">
                    <span className="bookmark-lecture">{lecture.title}</span>
                    <span>{bookmark.timestamp || "Timestamp unavailable"}</span>
                    {(slide?.number ?? bookmark.slideNumber) != null && <span>Slide {slide?.number ?? bookmark.slideNumber}</span>}
                  </span>
                </span>
                <ArrowRight className="bookmark-arrow" size={16} aria-hidden="true" />
              </button>
              <RowActionsDropdown
                label="Bookmark actions"
                editLabel="Edit"
                onEdit={() => setEditingBookmark(bookmark)}
                onDelete={() => onRemove(bookmark)}
              />
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState
          showJot
          title={bookmarks.length ? "No matching bookmarks" : "No bookmarks yet"}
          text={
            bookmarks.length
              ? "Try a different keyword or lecture filter."
              : "Bookmark a moment during capture or review to find it here later."
          }
          action={
            bookmarks.length > 0 && (
              <Button variant="secondary" onClick={() => {
                setQuery("");
                setLectureFilter("");
              }}>
                Clear filters
              </Button>
            )
          }
        />
      )}
      {editingBookmark && (
        <AnnotationEditor
          kind="bookmark"
          text={editingBookmark.note ?? ""}
          passage={editingBookmark.highlight?.text}
          onSave={(text) => onSaveNote(editingBookmark.id, text)}
          onClose={() => setEditingBookmark(null)}
        />
      )}
    </div>
  );
}
