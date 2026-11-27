import type { Slide } from "../data";
import { getSlideAudio } from "../db/jotdownDb";

type TranscriptSegment = Slide["transcript"][number];

export type WhisperProgress = {
  stage: "loading" | "transcribing";
  device: "webgpu" | "wasm";
  modelName: string;
  progress: number;
  message: string;
};

export type WhisperResult = {
  text: string;
  device: "webgpu" | "wasm";
  modelName: string;
};

const SILENCE_HALLUCINATION_RE =
  /^(?:you(?:\s+you)*|thank\s+you(?:\s+very\s+much|\s+so\s+much|\s+for\s+watching)?|thanks(?:\s+for\s+watching)?|please\s+subscribe|subtitles?\s+by[\s\S]*|amara\s+org[\s\S]*|bye(?:\s+bye)*|okay|ok|oh|uh|um|ah|hmm|mm|yeah|yes|no|so|the)$/i;

export function isWhisperHallucination(raw: string): boolean {
  const cleaned = (raw || "")
    .replace(/\[(?:BLANK_AUDIO|MUSIC|APPLAUSE|LAUGHTER|INAUDIBLE|SILENCE)\]/gi, " ")
    .replace(/\((?:music|applause|laughter|silence|inaudible|speaking[^)]*)\)/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned || cleaned.length < 3 || /^[.\s,?!…\-–—]+$/.test(cleaned)) return true;

  const norm = cleaned
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!norm || norm.length < 2) return true;
  if (SILENCE_HALLUCINATION_RE.test(norm)) return true;

  const words = norm.split(" ").filter(Boolean);
  if (words.length >= 4 && new Set(words).size / words.length < 0.25) return true;
  return false;
}

function normalizeWords(text: string): string[] {
  return (text || "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter(Boolean);
}

/**
 * Additive, non-destructive merge: keeps 100% of original Google Meet raw caption segments
 * untouched and appends/refreshes a Whisper audio segment only when Whisper captured valid,
 * non-hallucinated speech with additional words (or when Meet captions are absent).
 */
export function mergeWhisperIntoSlideTranscript(
  existing: TranscriptSegment[],
  whisperText: string,
  fallbackTime: string,
  fallbackInstructor?: string,
): TranscriptSegment[] | null {
  const cleaned = (whisperText || "").replace(/\s+/g, " ").trim();
  if (isWhisperHallucination(cleaned)) return null;

  const rawMeetSegs = (existing || []).filter(
    (seg) => seg.source !== "whisper-verified" && seg.source !== "whisper-fallback",
  );
  const meetCombined = rawMeetSegs.map((s) => s.text || "").join(" ");
  const meetWords = normalizeWords(meetCombined);
  const whisperWords = normalizeWords(cleaned);

  if (rawMeetSegs.length > 0) {
    if (meetWords.length >= 8 && whisperWords.length < 4) return null;
    if (meetWords.join(" ") === whisperWords.join(" ")) return null;
  }

  const existingNamed = existing.find(
    (seg) =>
      seg.speaker &&
      seg.speaker !== "Speaker" &&
      seg.speaker !== "Speaker (Audio)" &&
      seg.speaker !== "Speaker (Whisper)",
  );
  const speaker =
    existingNamed?.speaker ||
    (fallbackInstructor && fallbackInstructor !== "Google Meet" ? fallbackInstructor : "Speaker");
  const avatarUrl = existingNamed?.avatarUrl || null;
  const segTime = rawMeetSegs[0]?.time || existing[0]?.time || fallbackTime || "00:00";

  const verifiedSegment: TranscriptSegment = {
    id: `whisper-verified-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    time: segTime,
    speaker,
    avatarUrl,
    text: cleaned,
    source: "whisper-verified",
  };

  return [...rawMeetSegs, verifiedSegment];
}

let whisperWorker: Worker | null = null;
let activeReject: ((err: Error) => void) | null = null;
let reqSeq = 0;

function getWhisperWorker(): Worker {
  if (!whisperWorker) {
    whisperWorker = new Worker(new URL("./whisperWorker.ts", import.meta.url), { type: "module" });
  }
  return whisperWorker;
}

export function cancelLocalWhisper(): void {
  if (whisperWorker) {
    whisperWorker.terminate();
    whisperWorker = null;
  }
  if (activeReject) {
    activeReject(new Error("WHISPER_CANCELLED"));
    activeReject = null;
  }
}

async function decodeBlobsTo16kMono(chunks: Blob[], mimeType: string): Promise<Float32Array> {
  const combined = new Blob(chunks, { type: mimeType || "audio/webm" });
  const arrayBuf = await combined.arrayBuffer();
  if (arrayBuf.byteLength === 0) {
    throw new Error("Recorded audio clip is empty.");
  }

  // Decode using native browser AudioContext and resample to 16kHz mono Float32Array for Whisper
  const decodeCtx = new AudioContext();
  try {
    const decoded = await decodeCtx.decodeAudioData(arrayBuf.slice(0));
    const targetRate = 16000;
    const targetLength = Math.max(1, Math.ceil(decoded.duration * targetRate));
    const offline = new OfflineAudioContext(1, targetLength, targetRate);
    const src = offline.createBufferSource();
    src.buffer = decoded;
    src.connect(offline.destination);
    src.start(0);
    const rendered = await offline.startRendering();
    return rendered.getChannelData(0);
  } finally {
    decodeCtx.close().catch(() => {});
  }
}

export async function transcribeSlideAudioLocally(
  slideId: string,
  slideNumber: number,
  onProgress?: (p: WhisperProgress) => void,
): Promise<WhisperResult> {
  const record = await getSlideAudio(slideId);
  if (!record || !Array.isArray(record.chunks) || record.chunks.length === 0) {
    throw new Error("No recorded audio clip found for this slide.");
  }

  onProgress?.({
    stage: "loading",
    device: "wasm",
    modelName: "onnx-community/whisper-base",
    progress: 4,
    message: `Decoding Slide ${slideNumber} audio clip…`,
  });

  const samples = await decodeBlobsTo16kMono(record.chunks, record.mimeType);
  const w = getWhisperWorker();
  const requestId = `wh-${Date.now()}-${++reqSeq}`;

  return new Promise<WhisperResult>((resolve, reject) => {
    activeReject = reject;

    const cleanup = () => {
      w.removeEventListener("message", onMessage);
      w.removeEventListener("error", onError);
      if (activeReject === reject) activeReject = null;
    };

    const onMessage = (event: MessageEvent<any>) => {
      const msg = event.data;
      if (!msg || msg.requestId !== requestId) return;
      if (msg.type === "PROGRESS") {
        onProgress?.({
          stage: msg.stage,
          device: msg.device,
          modelName: msg.modelName,
          progress: msg.progress,
          message: msg.message,
        });
      } else if (msg.type === "RESULT") {
        cleanup();
        resolve({ text: msg.text, device: msg.device, modelName: msg.modelName });
      } else if (msg.type === "ERROR") {
        cleanup();
        reject(new Error(msg.error || "Whisper transcription failed."));
      }
    };

    const onError = (err: ErrorEvent) => {
      cleanup();
      reject(new Error(err.message || "Whisper worker error."));
    };

    w.addEventListener("message", onMessage);
    w.addEventListener("error", onError);

    // Transfer the Float32Array buffer zero-copy to the worker
    w.postMessage(
      {
        type: "TRANSCRIBE_AUDIO",
        requestId,
        samples,
        slideNumber,
      },
      [samples.buffer],
    );
  });
}
