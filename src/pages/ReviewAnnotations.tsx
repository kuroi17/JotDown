import { RowActionsDropdown } from "../components/DashboardPrimitives";
import { Bookmark, FileText } from "../components/Icons";
import { annotationLabel, type AnnotationKind, type SavedAnnotation } from "../lectureAnnotations";

function AnnotationMetadata({ annotation, showSlide = false }: { annotation: SavedAnnotation; showSlide?: boolean }) {
  return (
    <div className="annotation-meta">
      <span className={`annotation-type annotation-type-${annotation.kind}`}>{annotationLabel[annotation.kind]}</span>
      {annotation.timestamp ? <time>{annotation.timestamp}</time> : <span>Timestamp unavailable</span>}
      {showSlide && <span>{annotation.slideNumber == null ? "Slide unavailable" : `Slide ${annotation.slideNumber}`}</span>}
    </div>
  );
}

export function SavedLectureAnnotations({
  annotations,
  availableSlides,
  targetKey,
  onGo,
  onEdit,
  onDelete,
}: {
  annotations: SavedAnnotation[];
  availableSlides: ReadonlySet<string>;
  targetKey?: string;
  onGo: (annotation: SavedAnnotation) => void;
  onEdit: (annotation: SavedAnnotation) => void;
  onDelete: (annotation: SavedAnnotation) => void;
}) {
  return (
    <section className="review-annotations" aria-label="Saved During Lecture">
      <h3>Saved During Lecture</h3>
      {annotations.length ? (
        <ul className="saved-annotation-list" role="list">
          {annotations.map((annotation) => (
            <li className="saved-annotation" key={annotation.key} data-search-match={targetKey === annotation.key || undefined}>
              <div className="annotation-copy">
                <AnnotationMetadata annotation={annotation} showSlide />
                {annotation.text.trim() && <p>{annotation.text}</p>}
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
        <p className="annotations-empty">No saved Quick Notes or Bookmarks for this lecture.</p>
      )}
    </section>
  );
}

export function TranscriptAnnotationIndicators({
  annotations,
  expanded,
  onToggle,
}: {
  annotations: SavedAnnotation[];
  expanded?: AnnotationKind;
  onToggle: (kind: AnnotationKind) => void;
}) {
  const notes = annotations.filter(({ kind }) => kind === "note").length;
  return (
    <div className="transcript-annotation-indicators">
      {([
        { kind: "note", count: notes, icon: FileText },
        { kind: "bookmark", count: annotations.length - notes, icon: Bookmark },
      ] as const).map(({ kind, count, icon: Icon }) => {
        if (!count) return null;
        const open = expanded === kind;
        const label = `${open ? "Hide" : "Show"} ${count > 1 ? `${count} ` : ""}${annotationLabel[kind]}${count > 1 ? "s" : ""}`;
        return (
          <button
            key={kind}
            type="button"
            className="transcript-annotation-toggle"
            aria-label={label}
            title={label}
            aria-expanded={open}
            onClick={() => onToggle(kind)}
          >
            <Icon size={13} aria-hidden="true" />
            {count > 1 && <span>{count}</span>}
          </button>
        );
      })}
    </div>
  );
}

export function AnnotationPreviews({ annotations, targetKey }: {
  annotations: SavedAnnotation[];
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
