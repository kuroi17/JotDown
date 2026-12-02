import { createRoot } from "react-dom/client";
import type { Transcript } from "../data";
import { ReviewTranscript } from "./ReviewTranscript";
import type { TranscriptAnnotation } from "./transcriptTiming";
import layoutStyles from "./transcript-layout.css?inline";
import { CustomSelect } from "../components/DashboardPrimitives";

export function mountLiveTranscript(container: HTMLElement) {
  const scope = container.getRootNode();
  if (scope instanceof ShadowRoot && !scope.querySelector("[data-transcript-layout]")) {
    const style = document.createElement("style");
    style.setAttribute("data-transcript-layout", "");
    style.textContent = layoutStyles;
    scope.append(style);
  }
  const root = createRoot(container);
  return {
    render(transcript: Transcript[], annotations: TranscriptAnnotation[], emptyContent: string) {
      root.render(<ReviewTranscript transcript={transcript} annotations={annotations} emptyContent={emptyContent} showTimestamps preview />);
    },
    dispose: () => root.unmount(),
  };
}

export function mountLiveSlideJump(container: HTMLElement) {
  const root = createRoot(container);
  return {
    render(slideNumbers: number[], index: number, onSelect: (index: number) => void) {
      root.render(
        <CustomSelect
          triggerLabel="Jump to Slide"
          disabled={!slideNumbers.length}
          value={String(index)}
          options={slideNumbers.map((number, index) => ({ label: `Slide ${number}`, value: String(index) }))}
          onChange={(value) => onSelect(Number(value))}
        />,
      );
    },
    dispose: () => root.unmount(),
  };
}
