import { getSlideQuickNotes, type Bookmark, type Lecture, type Slide, type Transcript } from "./data";

type AnnotationMoment = {
  key: string;
  text: string;
  timestamp: string;
  slideId: string;
  slideNumber?: number;
  transcriptId?: string;
  createdAt?: number;
};

export type SavedAnnotation = AnnotationMoment & (
  | { kind: "note"; noteId: string; slide: Slide }
  | { kind: "bookmark"; bookmark: Bookmark }
);
export type AnnotationKind = SavedAnnotation["kind"];

export const annotationLabel = { note: "Quick Note", bookmark: "Bookmark" };

export function timestampSeconds(value?: string): number | null {
  if (!value || !/^\d+(?::[0-5]?\d){1,2}$/.test(value)) return null;
  return value.split(":").reduce((seconds, part) => seconds * 60 + Number(part), 0);
}

export function findAnnotationTranscript(slide: Slide, timestamp: string, transcriptId?: string) {
  const linked = transcriptId && slide.transcript.find((line) => line.id === transcriptId);
  if (linked) return linked;

  const time = timestampSeconds(timestamp);
  if (time === null) return;
  let latest: Transcript | undefined;
  let latestTime = -1;
  for (const line of slide.transcript) {
    const lineTime = timestampSeconds(line.time);
    if (lineTime !== null && lineTime >= latestTime && lineTime <= time) {
      latest = line;
      latestTime = lineTime;
    }
  }
  return latest;
}

export function bookmarkAnnotationKey(id: string) {
  return `bookmark:${id}`;
}

export function lectureAnnotations(lecture: Lecture, bookmarks: Bookmark[]): SavedAnnotation[] {
  const slides = new Map(lecture.slides.map((slide) => [slide.id, slide]));
  const entries: SavedAnnotation[] = lecture.slides.flatMap((slide) =>
    getSlideQuickNotes(slide).map((note) => ({
      kind: "note",
      key: `note:${slide.id}:${note.id}`,
      noteId: note.id,
      text: note.text ?? "",
      timestamp: note.time,
      slideId: slide.id,
      slideNumber: slide.number,
      transcriptId: note.transcriptId,
      createdAt: note.createdAt,
      slide,
    })),
  );
  for (const bookmark of bookmarks) {
    if (bookmark.lectureId !== lecture.id) continue;
    entries.push({
      kind: "bookmark",
      key: bookmarkAnnotationKey(bookmark.id),
      text: bookmark.note ?? "",
      timestamp: bookmark.timestamp,
      slideId: bookmark.slideId,
      slideNumber: slides.get(bookmark.slideId)?.number ?? bookmark.slideNumber,
      transcriptId: bookmark.transcriptId,
      createdAt: bookmark.createdAt,
      bookmark,
    });
  }
  return entries.sort((a, b) => {
    const aTime = timestampSeconds(a.timestamp) ?? Infinity;
    const bTime = timestampSeconds(b.timestamp) ?? Infinity;
    return (aTime - bTime) || ((a.createdAt ?? 0) - (b.createdAt ?? 0));
  });
}
