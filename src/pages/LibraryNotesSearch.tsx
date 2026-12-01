import { useMemo } from "react";
import {
  Badge,
  Button,
  CustomSelect,
  highlight,
  SlideArtwork,
  stripHtml,
} from "../components/DashboardPrimitives";
import { ArrowRight, Play } from "../components/Icons";
import { getSlideQuickNotes, subjects, type Bookmark, type Lecture, type Slide } from "../data";
import type { ReviewTarget } from "./ReviewPage";

export type NotesSearchFilters = {
  subject: string;
  bookmarkedOnly: boolean;
  sort: string;
};

export const defaultNotesSearchFilters: NotesSearchFilters = {
  subject: "all",
  bookmarkedOnly: false,
  sort: "relevance",
};

type SearchSource = {
  text: string;
  time: string;
  label: string;
  target: ReviewTarget;
};

function slideSources(slide: Slide): SearchSource[] {
  const sources: SearchSource[] = [];
  for (const segment of slide.transcript) {
    sources.push({
      text: segment.correctedText || segment.text,
      time: segment.time || slide.time,
      label: "Transcript",
      target: { tab: "raw", transcriptId: segment.id },
    });
    if (segment.correctedText && segment.correctedText !== segment.text) {
      sources.push({
        text: segment.text,
        time: segment.time || slide.time,
        label: "Original caption",
        target: { tab: "raw", transcriptId: segment.id, showOriginal: true },
      });
    }
  }

  for (const note of getSlideQuickNotes(slide)) {
    sources.push({
      text: note.text,
      time: note.time,
      label: "Quick note",
      target: { tab: "personal", quickNoteId: note.id },
    });
  }

  sources.push(
    { text: stripHtml(slide.personal || ""), time: slide.time, label: "Personal note", target: { tab: "personal" } },
    { text: stripHtml(slide.polished || ""), time: slide.time, label: "AI polished", target: { tab: "polished" } },
    { text: [slide.title, slide.kicker, ...(slide.points ?? [])].filter(Boolean).join(" · "), time: slide.time, label: "Slide content", target: { tab: "raw" } },
  );
  return sources.map((source) => ({ ...source, text: source.text.replace(/\s+/g, " ").trim() }));
}

function excerpt(source: string, terms: string[]) {
  const lower = source.toLowerCase();
  let firstMatch = source.length;
  for (const term of terms) {
    const index = lower.indexOf(term);
    if (index !== -1) firstMatch = Math.min(firstMatch, index);
  }
  const start = firstMatch === source.length ? 0 : Math.max(0, firstMatch - 45);
  const end = Math.min(source.length, start + 180);
  return `${start ? "…" : ""}${source.slice(start, end).trim()}${end < source.length ? "…" : ""}`;
}

export function useNotesSearch(
  lectures: Lecture[],
  bookmarks: Bookmark[],
  query: string,
  filters: NotesSearchFilters,
) {
  const { subject, bookmarkedOnly, sort } = filters;
  const terms = useMemo(() => [...new Set(query.toLowerCase().trim().split(/\s+/).filter(Boolean))], [query]);
  const searching = terms.length > 0;
  const searchableSlides = useMemo(() => searching ? lectures.flatMap((lecture) =>
    lecture.slides.map((slide) => ({
      lecture,
      slide,
      sources: slideSources(slide).map((source) => ({ ...source, normalized: source.text.toLowerCase() })),
    })),
  ) : [], [lectures, searching]);
  const results = useMemo(() => searchableSlides.flatMap(({ lecture, slide, sources }) => {
    if (subject !== "all" && subject !== lecture.subjectId) return [];
    if (bookmarkedOnly && !bookmarks.some((bookmark) => bookmark.lectureId === lecture.id && bookmark.slideId === slide.id)) return [];

    let bestSource = sources.find((source) => source.text) ?? sources[sources.length - 1];
    let bestScore = 0;
    for (const source of sources) {
      const score = terms.filter((term) => source.normalized.includes(term)).length;
      if (score > bestScore) {
        bestSource = source;
        bestScore = score;
      }
    }
    if (!bestScore) return [];
    return [{ lecture, slide, source: bestSource, score: bestScore }];
  }).sort((a, b) =>
    sort === "date"
      ? b.lecture.date.localeCompare(a.lecture.date)
      : b.score - a.score || a.slide.number - b.slide.number,
  ), [searchableSlides, subject, bookmarkedOnly, bookmarks, terms, sort]);

  return { terms, results, hasFilters: subject !== "all" || bookmarkedOnly };
}

export function NotesSearch({
  search,
  filters,
  onFilters,
  onOpen,
}: {
  search: ReturnType<typeof useNotesSearch>;
  filters: NotesSearchFilters;
  onFilters: (filters: NotesSearchFilters) => void;
  onOpen: (lectureId: string, slideId: string, target: ReviewTarget) => void;
}) {
  const { subject, bookmarkedOnly, sort } = filters;
  const { terms, results } = search;
  const canSort = results.some(({ lecture }) => lecture.id !== results[0].lecture.id);

  return (
    <section className="library-result-group" aria-label="Notes">
      <h2>Notes</h2>
      <div className="filter-bar">
        <CustomSelect
          value={subject}
          onChange={(value) => onFilters({ ...filters, subject: value })}
          options={[
            { value: "all", label: "All subjects" },
            ...subjects.map((item) => ({ value: item.id, label: item.code })),
          ]}
        />
        <label className="checkbox-filter">
          <input
            type="checkbox"
            checked={bookmarkedOnly}
            onChange={(event) => onFilters({ ...filters, bookmarkedOnly: event.target.checked })}
          />
          Bookmarked only
        </label>
        {canSort && (
          <CustomSelect
            value={sort}
            onChange={(value) => onFilters({ ...filters, sort: value })}
            options={[
              { value: "relevance", label: "Most relevant" },
              { value: "date", label: "Newest lecture" },
            ]}
          />
        )}
        {search.hasFilters && !results.length && (
          <Button
            variant="secondary"
            onClick={() => onFilters({ ...filters, subject: "all", bookmarkedOnly: false })}
          >
            Clear filters
          </Button>
        )}
      </div>
      {results.length ? (
        <div className="search-results">
          {results.map(({ lecture, slide, source }) => {
            const subjectData = subjects.find((item) => item.id === lecture.subjectId);
            return (
              <article className="result-card card" key={`${lecture.id}-${slide.id}`}>
                <div className="result-thumb">
                  <SlideArtwork slide={slide} compact />
                  {source.time && <span><Play size={12} fill="currentColor" /> {source.time}</span>}
                </div>
                <div className="result-copy">
                  <div>
                    {subjectData && <Badge tone="violet">{subjectData.code}</Badge>}
                    <span className="result-slide">Slide {slide.number} · {source.label}</span>
                  </div>
                  <h3>{slide.title}</h3>
                  <p className="result-lecture">{lecture.title}</p>
                  <p>{highlight(excerpt(source.text, terms), terms)}</p>
                </div>
                <Button variant="secondary" onClick={() => onOpen(lecture.id, slide.id, source.target)}>
                  Open moment <ArrowRight size={15} />
                </Button>
              </article>
            );
          })}
        </div>
      ) : (
        <p className="library-notes-empty">No notes match your filters.</p>
      )}
    </section>
  );
}
