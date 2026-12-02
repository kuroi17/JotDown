import { RowActionsDropdown } from "../components/DashboardPrimitives";
import { annotationLabel, type AnnotationKind, type SavedAnnotation } from "../lectureAnnotations";
import type { TranscriptAnnotation } from "./transcriptTiming";

function AnnotationMetadata({ annotation, detail = "type" }: {
  annotation: TranscriptAnnotation & { slideNumber?: number };
  detail?: "type" | "slide";
}) {
  return (
    <div className="annotation-meta">
      {detail === "type" && <span className={`annotation-type annotation-type-${annotation.kind}`}>{annotationLabel[annotation.kind]}</span>}
      {annotation.timestamp ? <time>{annotation.timestamp}</time> : <span>Timestamp unavailable</span>}
      {detail === "slide" && <span>{annotation.slideNumber == null ? "Slide unavailable" : `Slide ${annotation.slideNumber}`}</span>}
    </div>
  );
}

export function SavedLectureAnnotations({
  annotations,
  kind,
  availableSlides,
  targetKey,
  onGo,
  onEdit,
  onDelete,
}: {
  annotations: SavedAnnotation[];
  kind: AnnotationKind;
  availableSlides: ReadonlySet<string>;
  targetKey?: string;
  onGo: (annotation: SavedAnnotation) => void;
  onEdit: (annotation: SavedAnnotation) => void;
  onDelete: (annotation: SavedAnnotation) => void;
}) {
  const entries = annotations.filter((annotation) => annotation.kind === kind);
  return (
    <>
      {entries.length ? (
        <ul className="saved-annotation-list" role="list" aria-label={kind === "note" ? "Quick Notes" : "Bookmarks"}>
          {entries.map((annotation) => (
            <li className="saved-annotation" key={annotation.key} data-search-match={targetKey === annotation.key || undefined}>
              <div className="annotation-copy">
                {annotation.text.trim() && <p>{annotation.text}</p>}
                <AnnotationMetadata annotation={annotation} detail="slide" />
              </div>
              <div className="annotation-actions">
                <button
                  type="button"
                  className="annotation-jump"
                  disabled={!availableSlides.has(annotation.slideId)}
                  onClick={() => onGo(annotation)}
                >
                  Go to Moment
                </button>
                <RowActionsDropdown
                  label={`${annotationLabel[annotation.kind]} actions`}
                  editLabel="Edit"
                  onEdit={() => onEdit(annotation)}
                  onDelete={() => onDelete(annotation)}
                />
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="annotations-empty">{kind === "note" ? "No quick notes for this lecture yet." : "No bookmarks for this lecture yet."}</p>
      )}
    </>
  );
}

export function AnnotationPreviews({ annotations, targetKey }: {
  annotations: TranscriptAnnotation[];
  targetKey?: string;
}) {
  return (
    <ul className="annotation-previews" role="list">
      {annotations.map((annotation) => (
        <li key={annotation.key} data-annotation-target={targetKey === annotation.key || undefined}>
          <AnnotationMetadata annotation={annotation} />
          {annotation.text.trim() && <p>{annotation.text}</p>}
        </li>
      ))}
    </ul>
  );
}
