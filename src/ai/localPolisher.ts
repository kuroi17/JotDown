import type { LocalAiModelId } from "../db/jotdownDb";

export type PolishProgress = {
  stage: "loading" | "ready" | "generating";
  modelId: LocalAiModelId;
  device: "webgpu" | "wasm";
  progress: number;
  message: string;
};

export type PolishResult = {
  html: string;
  summary: string;
  device: "webgpu" | "wasm";
  modelId: LocalAiModelId;
};

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function formatInline(text: string): string {
  return escapeHtml(text)
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/\*(.+?)\*/g, "<em>$1</em>")
    .replace(/`(.+?)`/g, "<code>$1</code>");
}

export function markdownToSafeHtml(markdown: string, fallbackHeading: string): string {
  const lines = markdown
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((l) => l.trim());

  const parts: string[] = [];
  let inList = false;

  const closeList = () => {
    if (inList) {
      parts.push("</ul>");
      inList = false;
    }
  };

  for (const line of lines) {
    if (!line || line === "---") {
      closeList();
      continue;
    }

    const headingMatch = line.match(/^#{1,4}\s+(.+)$/);
    if (headingMatch) {
      closeList();
      const headingText = headingMatch[1].trim();
      // Only render concise titles as <h3>; prevent full paragraphs prefixed with ### from turning into giant bold text
      if (headingText.length <= 75) {
        parts.push(`<h3>${formatInline(headingText)}</h3>`);
      } else {
        parts.push(`<p>${formatInline(headingText)}</p>`);
      }
      continue;
    }

    const bulletMatch = line.match(/^(?:[-*•]|\d+\.)\s+(.+)$/);
    if (bulletMatch) {
      if (!inList) {
        parts.push("<ul>");
        inList = true;
      }
      parts.push(`<li>${formatInline(bulletMatch[1])}</li>`);
      continue;
    }

    closeList();
    parts.push(`<p>${formatInline(line)}</p>`);
  }

  closeList();

  if (parts.length === 0) {
    return `<h3>${escapeHtml(fallbackHeading)}</h3><p>${formatInline(markdown)}</p>`;
  }

  return parts.join("");
}

export function extractCarryOverSummary(markdown: string): string {
  const plain = markdown
    .replace(/^#{1,4}\s+/gm, "")
    .replace(/^[-*•]\s+/gm, "")
    .replace(/\*\*/g, "")
    .replace(/\s+/g, " ")
    .trim();
  const sentenceMatch = plain.match(/^.{15,180}?[.!?](?:\s|$)/);
  return (sentenceMatch ? sentenceMatch[0] : plain.slice(0, 160)).trim();
}

let worker: Worker | null = null;
let activeReject: ((err: Error) => void) | null = null;
let reqCounter = 0;
let preferWasmAfterGpuLoss = false;

function isWebGpuCrash(message: string): boolean {
  return /webgpu|wgpu|mapasync|device was lost|gpubuffer|onrun|out of memory|destroy/i.test(message);
}

function resetWorker(): void {
  if (worker) {
    worker.terminate();
    worker = null;
  }
}

function getWorker(): Worker {
  if (!worker) {
    worker = new Worker(new URL("./polishWorker.ts", import.meta.url), { type: "module" });
  }
  return worker;
}

export function prewarmLocalAiIfCached(modelId: LocalAiModelId): void {
  try {
    const w = getWorker();
    w.postMessage({ type: "PREWARM_MODEL", modelId });
  } catch {
    // Ignore if worker unavailable
  }
}

export function cancelLocalPolish(): void {
  resetWorker();
  if (activeReject) {
    const reject = activeReject;
    activeReject = null;
    reject(new Error("POLISH_CANCELLED"));
  }
}

function runPolishOnce(
  params: {
    modelId: LocalAiModelId;
    slideNumber: number;
    slideTitle: string;
    lectureTitle?: string;
    rawTranscript: string;
    previousSummary?: string;
  },
  forceDevice: "wasm" | undefined,
  onProgress?: (progress: PolishProgress) => void,
): Promise<PolishResult> {
  return new Promise((resolve, reject) => {
    const w = getWorker();
    const requestId = `polish-${Date.now()}-${++reqCounter}`;
    activeReject = reject;

    const cleanup = () => {
      w.removeEventListener("message", handleMessage);
      w.removeEventListener("error", handleError);
      if (activeReject === reject) activeReject = null;
    };

    const handleMessage = (event: MessageEvent<any>) => {
      const msg = event.data;
      if (!msg || msg.requestId !== requestId) return;

      if (msg.type === "PROGRESS") {
        onProgress?.({
          stage: msg.stage,
          modelId: msg.modelId,
          device: msg.device,
          progress: msg.progress,
          message: msg.message,
        });
      } else if (msg.type === "RESULT") {
        cleanup();
        resolve({
          html: markdownToSafeHtml(msg.markdown, params.slideTitle),
          summary: extractCarryOverSummary(msg.markdown),
          device: msg.device,
          modelId: msg.modelId,
        });
      } else if (msg.type === "ERROR") {
        cleanup();
        reject(new Error(msg.error || "Local AI polishing failed."));
      }
    };

    const handleError = (err: ErrorEvent) => {
      cleanup();
      resetWorker();
      reject(new Error(err.message || "Local AI worker error."));
    };

    w.addEventListener("message", handleMessage);
    w.addEventListener("error", handleError);

    w.postMessage({
      type: "POLISH_SLIDE",
      requestId,
      modelId: params.modelId,
      slideNumber: params.slideNumber,
      slideTitle: params.slideTitle,
      lectureTitle: params.lectureTitle,
      rawTranscript: params.rawTranscript,
      previousSummary: params.previousSummary,
      forceDevice,
    });
  });
}

export async function polishSlideLocally(
  params: {
    modelId: LocalAiModelId;
    slideNumber: number;
    slideTitle: string;
    lectureTitle?: string;
    rawTranscript: string;
    previousSummary?: string;
  },
  onProgress?: (progress: PolishProgress) => void,
): Promise<PolishResult> {
  try {
    return await runPolishOnce(
      params,
      preferWasmAfterGpuLoss ? "wasm" : undefined,
      onProgress,
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg === "POLISH_CANCELLED") throw err;
    if (!preferWasmAfterGpuLoss && isWebGpuCrash(msg)) {
      preferWasmAfterGpuLoss = true;
      resetWorker();
      return runPolishOnce(params, "wasm", onProgress);
    }
    throw err;
  }
}
