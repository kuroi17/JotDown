import { env, pipeline } from "@huggingface/transformers";
import ortWasmUrl from "onnxruntime-web/ort-wasm-simd-threaded.asyncify.wasm?url";
import { getSlideAudio, saveSlideAudioBlob, type LocalAiModelId, type WhisperMode } from "../db/jotdownDb";
import { cancelLocalPolish, polishSlideLocally } from "../ai/localPolisher";
import { isWhisperHallucination } from "../ai/localWhisper";

// Configure local ONNX Runtime binaries (Chrome MV3 CSP-safe)
env.allowLocalModels = false;
env.useBrowserCache = true;
env.useWasmCache = false;
if (env.backends?.onnx?.wasm) {
  const ortBase = new URL("/ort/", location.origin).href;
  env.backends.onnx.wasm.wasmPaths = {
    mjs: `${ortBase}ort-wasm-simd-threaded.asyncify.mjs`,
    wasm: new URL(ortWasmUrl, location.origin).href,
  };
  if (!crossOriginIsolated) {
    env.backends.onnx.wasm.numThreads = 1;
  }
}

const PRIMARY_MODEL = "onnx-community/whisper-base"; // Multilingual (English + Tagalog/Taglish)
const FALLBACK_MODEL = "onnx-community/whisper-tiny";
const SAMPLE_RATE = 16000;
const MIN_RMS_THRESHOLD = 0.009;
const MAX_SLIDE_AUDIO_SEC = 360; // Cap per-slide compressed recording at 6 mins (~1.1MB)

let transcriberPromise: Promise<any> | null = null;
let detectedDevice: "webgpu" | "wasm" | null = null;

let playbackContext: AudioContext | null = null;
let mediaStream: MediaStream | null = null;

// Per-slide Opus MediaRecorder (lightweight ~24kbps for Post-Lecture Whisper Verification)
let mediaRecorder: MediaRecorder | null = null;
let recorderSlideId: string | null = null;
let recorderStartedAt = 0;
let recordedSlideSeconds = 0;

// Session state
let sessionAttached = false;
let currentLectureId: string | null = null;
let currentLectureTitle = "";
let currentSlideId: string | null = null;
let isPaused = false;
let activeWhisperMode: WhisperMode = "auto";
let activeAiModel: LocalAiModelId = "Qwen2.5-0.5B-Instruct";
let livePolishDisabled = false;

type PendingSlideJob = {
  lectureId: string;
  slideId: string;
  blob: Blob;
  mimeType: string;
  durationSec: number;
};
let slideProcessQueue: PendingSlideJob[] = [];
let isDrainingSlideQueue = false;

declare const chrome: any;

async function detectDevice(): Promise<"webgpu" | "wasm"> {
  if (detectedDevice) return detectedDevice;
  try {
    const nav = navigator as Navigator & {
      gpu?: { requestAdapter: () => Promise<unknown> };
    };
    if (nav?.gpu) {
      const adapter = await nav.gpu.requestAdapter();
      if (adapter) {
        detectedDevice = "webgpu";
        return "webgpu";
      }
    }
  } catch {}
  detectedDevice = "wasm";
  return "wasm";
}

async function getTranscriber() {
  if (transcriberPromise) return transcriberPromise;
  try {
    if (navigator.storage?.persist) await navigator.storage.persist();
  } catch {}
  const device = await detectDevice();
  console.log(`[JotDown Hybrid Whisper] Loading ${PRIMARY_MODEL} (${device.toUpperCase()})…`);

  transcriberPromise = (async () => {
    try {
      return await pipeline("automatic-speech-recognition", PRIMARY_MODEL, {
        device,
        dtype: device === "webgpu" ? { encoder_model: "fp32", decoder_model_merged: "q4" } : "q8",
      });
    } catch (err) {
      console.warn("[JotDown Hybrid Whisper] Primary load failed, falling back to WASM:", err);
      try {
        return await pipeline("automatic-speech-recognition", PRIMARY_MODEL, {
          device: "wasm",
          dtype: "q8",
        });
      } catch {
        return await pipeline("automatic-speech-recognition", FALLBACK_MODEL, {
          device: "wasm",
          dtype: "q8",
        });
      }
    }
  })();

  try {
    return await transcriberPromise;
  } catch (err) {
    transcriberPromise = null;
    throw err;
  }
}

function cleanWhisperText(raw: string): string {
  return (raw || "")
    .replace(/\[(?:BLANK_AUDIO|MUSIC|APPLAUSE|LAUGHTER|INAUDIBLE|SILENCE)\]/gi, " ")
    .replace(/\((?:music|applause|laughter|silence|inaudible|speaking[^)]*)\)/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function sendBg(payload: Record<string, unknown>): Promise<any> {
  return new Promise((resolve) => {
    try {
      chrome.runtime.sendMessage(payload, (res: any) => {
        if (chrome.runtime.lastError) {
          resolve(null);
          return;
        }
        resolve(res || null);
      });
    } catch {
      resolve(null);
    }
  });
}

function pickAudioMimeType(): string {
  if (typeof MediaRecorder === "undefined") return "audio/webm";
  const candidates = ["audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus"];
  for (const type of candidates) {
    if (MediaRecorder.isTypeSupported(type)) return type;
  }
  return "";
}

async function decodeBlobTo16kMono(blob: Blob): Promise<Float32Array | null> {
  const arrayBuf = await blob.arrayBuffer();
  if (arrayBuf.byteLength < 512) return null;

  const decodeCtx = new AudioContext();
  try {
    const decoded = await decodeCtx.decodeAudioData(arrayBuf.slice(0));
    if (decoded.duration < 1.2) return null;
    const targetLength = Math.max(1, Math.ceil(decoded.duration * SAMPLE_RATE));
    const offline = new OfflineAudioContext(1, targetLength, SAMPLE_RATE);
    const src = offline.createBufferSource();
    src.buffer = decoded;
    src.connect(offline.destination);
    src.start(0);
    const rendered = await offline.startRendering();
    return rendered.getChannelData(0);
  } catch {
    return null;
  } finally {
    decodeCtx.close().catch(() => {});
  }
}

function computeRms(samples: Float32Array): number {
  if (samples.length === 0) return 0;
  let sumSq = 0;
  for (let i = 0; i < samples.length; i++) {
    sumSq += samples[i] * samples[i];
  }
  return Math.sqrt(sumSq / samples.length);
}

function enqueueSlideAutoProcess(job: PendingSlideJob) {
  // Process completed slides sequentially while Meet captions continue on the active slide.
  if (!sessionAttached || activeWhisperMode === "off" || activeWhisperMode === "post") return;
  if (job.durationSec < 2) return;
  if (slideProcessQueue.length >= 30) return;
  if (slideProcessQueue.some((existing) => existing.slideId === job.slideId)) return;
  slideProcessQueue.push(job);
  void drainSlideQueue();
}

async function drainSlideQueue() {
  if (isDrainingSlideQueue) return;
  isDrainingSlideQueue = true;

  try {
    while (slideProcessQueue.length > 0 && sessionAttached) {
      const job = slideProcessQueue.shift()!;
      if (job.lectureId !== currentLectureId) continue;

      try {
        const samples = await decodeBlobTo16kMono(job.blob);
        if (!samples || computeRms(samples) < MIN_RMS_THRESHOLD) continue;

        const transcriber = await getTranscriber();
        if (!sessionAttached || job.lectureId !== currentLectureId) break;

        // Transcribe the complete slide audio once.
        const result = await transcriber(samples, {
          task: "transcribe",
          chunk_length_s: 28,
          stride_length_s: 5,
          return_timestamps: false,
        });

        if (!sessionAttached || job.lectureId !== currentLectureId) break;
        const text = cleanWhisperText(result?.text || "");
        if (isWhisperHallucination(text)) continue;

        const applyRes = await sendBg({
          action: "APPLY_SLIDE_WHISPER_TRANSCRIPT",
          lectureId: job.lectureId,
          slideId: job.slideId,
          text,
        });
        if (applyRes?.status !== "saved" && applyRes?.status !== "ignored-hallucination") {
          throw new Error("Could not save the transcription comparison.");
        }

        // Option A: On WebGPU, immediately polish the completed slide in the background using lean Local LLM
        // so almost all slides are already Taglish-verified AND AI-polished when the student clicks Stop & Review!
        const device = await detectDevice();
        if (
          applyRes?.status === "saved" &&
          device === "webgpu" &&
          !livePolishDisabled &&
          sessionAttached &&
          slideProcessQueue.length <= 3
        ) {
          try {
            const polished = await polishSlideLocally({
              modelId: activeAiModel,
              slideNumber: applyRes.slideNumber || 1,
              slideTitle: applyRes.slideTitle || "Slide",
              lectureTitle: applyRes.lectureTitle || currentLectureTitle,
              rawTranscript: applyRes.rawTranscript || text,
            });
            if (polished?.html) {
              await sendBg({
                action: "UPDATE_SLIDE_FIELDS",
                lectureId: job.lectureId,
                slideId: job.slideId,
                fields: { polished: polished.html },
              });
            }
          } catch (polishErr) {
            console.warn(
              "[JotDown Auto-Polish] Deferring remaining polish to Stop & Review:",
              polishErr,
            );
            livePolishDisabled = true;
          }
        }
      } catch (err) {
        console.warn("[JotDown Auto-Whisper] Per-slide processing failed:", err);
        if (sessionAttached && job.lectureId === currentLectureId) {
          void sendBg({ action: "TRANSCRIPTION_FAILURE", lectureId: job.lectureId, issue: "processing" });
        }
      }
    }
  } finally {
    isDrainingSlideQueue = false;
  }
}

function stopSlideRecorder(options: { autoProcess?: boolean } = {}): Promise<void> {
  return new Promise((resolve) => {
    if (!mediaRecorder) {
      resolve();
      return;
    }
    const rec = mediaRecorder;
    const targetSlideId = recorderSlideId;
    const targetLectureId = currentLectureId;
    const startedAt = recorderStartedAt;
    mediaRecorder = null;
    recorderSlideId = null;

    if (rec.state === "inactive") {
      resolve();
      return;
    }

    const parts: Blob[] = [];
    const mime = rec.mimeType || "audio/webm";

    rec.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) parts.push(ev.data);
    };
    rec.onstop = async () => {
      try {
        if (parts.length > 0 && targetSlideId && targetLectureId) {
          const fullBlob = new Blob(parts, { type: mime });
          const dur = Math.max(1, Math.round((Date.now() - startedAt) / 1000));
          recordedSlideSeconds += dur;
          await saveSlideAudioBlob(targetSlideId, targetLectureId, fullBlob, mime, dur);
          await sendBg({ action: "SLIDE_AUDIO_SAVED", lectureId: targetLectureId, slideId: targetSlideId });
          if (options.autoProcess) {
            enqueueSlideAutoProcess({
              lectureId: targetLectureId,
              slideId: targetSlideId,
              blob: fullBlob,
              mimeType: mime,
              durationSec: dur,
            });
          }
        }
      } catch (err) {
        console.warn("[JotDown Hybrid Whisper] Failed to save slide audio blob:", err);
      }
      resolve();
    };
    try {
      rec.stop();
    } catch {
      resolve();
    }
  });
}

function startSlideRecorder(slideId: string | null) {
  if (!mediaStream || !sessionAttached || !currentLectureId || !slideId || isPaused) return;
  if (recordedSlideSeconds >= MAX_SLIDE_AUDIO_SEC) return;
  if (typeof MediaRecorder === "undefined") return;

  try {
    const mimeType = pickAudioMimeType();
    const opts: MediaRecorderOptions = { audioBitsPerSecond: 24000 };
    if (mimeType) opts.mimeType = mimeType;

    const rec = new MediaRecorder(mediaStream, opts);
    mediaRecorder = rec;
    recorderSlideId = slideId;
    recorderStartedAt = Date.now();
    rec.start(); // Single standalone WebM container per slide (valid EBML header for decodeAudioData)
  } catch (err) {
    console.warn("[JotDown Hybrid Whisper] MediaRecorder start failed:", err);
    mediaRecorder = null;
  }
}

async function primeAudioStream(streamId: string, whisperMode: WhisperMode = "auto") {
  await stopAudioCapture();
  activeWhisperMode = whisperMode || "auto";

  try {
    mediaStream = await navigator.mediaDevices.getUserMedia({
      audio: {
        mandatory: {
          chromeMediaSource: "tab",
          chromeMediaSourceId: streamId,
        },
      } as any,
      video: false,
    });

    // CRITICAL: Play back the Meet tab audio at native 48kHz stereo so the student hears crisp,
    // full-quality audio (never downsampled to Whisper's 16kHz mono rate!).
    playbackContext = new AudioContext();
    const playbackSource = playbackContext.createMediaStreamSource(mediaStream);
    playbackSource.connect(playbackContext.destination);
    playbackContext.resume().catch(() => {});

    mediaStream.getAudioTracks()[0]?.addEventListener("ended", () => {
      if (sessionAttached && currentLectureId) {
        void sendBg({ action: "TRANSCRIPTION_FAILURE", lectureId: currentLectureId, issue: "audio" });
      }
    });
    return { ok: true };
  } catch (err) {
    console.error("[JotDown Hybrid Whisper] Failed to prime tab audio stream:", err);
    await stopAudioCapture();
    return { ok: false, error: String(err) };
  }
}

async function attachSession(
  lectureId: string,
  activeSlideId: string | null,
  whisperMode?: WhisperMode,
  lectureTitle?: string,
  aiModel?: LocalAiModelId,
) {
  if (!mediaStream?.getAudioTracks().some((track) => track.readyState === "live")) {
    return { ok: false, reason: "no-primed-stream" };
  }

  if (whisperMode) activeWhisperMode = whisperMode;
  if (aiModel) activeAiModel = aiModel;
  currentLectureId = lectureId;
  currentLectureTitle = lectureTitle || "";
  currentSlideId = activeSlideId;
  sessionAttached = true;
  isPaused = false;
  livePolishDisabled = false;
  slideProcessQueue = [];
  recordedSlideSeconds = 0;

  // Start lightweight per-slide Opus recording immediately (if we already have Slide 1 id)
  if (currentSlideId) {
    startSlideRecorder(currentSlideId);
  }

  await sendBg({ action: "OFFSCREEN_STATUS_UPDATE", audioFallbackActive: true });
  return { ok: true };
}

async function stopAudioCapture() {
  sessionAttached = false;
  slideProcessQueue = [];
  cancelLocalPolish();
  await stopSlideRecorder({ autoProcess: false });

  if (playbackContext) {
    try {
      await playbackContext.close();
    } catch {}
    playbackContext = null;
  }
  if (mediaStream) {
    try {
      mediaStream.getTracks().forEach((track) => track.stop());
    } catch {}
    mediaStream = null;
  }
  currentLectureId = null;
  currentSlideId = null;
  recordedSlideSeconds = 0;
  console.log("[JotDown Hybrid Whisper] Audio capture stopped and freed.");
}

chrome.runtime.onMessage.addListener(
  (message: any, _sender: any, sendResponse: (res?: any) => void) => {
    if (message.action === "OFFSCREEN_PRIME_STREAM") {
      primeAudioStream(message.streamId, message.whisperMode)
        .then((res) => sendResponse(res))
        .catch((err) => sendResponse({ ok: false, error: String(err) }));
      return true;
    }

    if (message.action === "OFFSCREEN_ATTACH_SESSION") {
      attachSession(
        message.lectureId,
        message.activeSlideId,
        message.whisperMode,
        message.lectureTitle,
        message.aiModel,
      )
        .then((res) => sendResponse(res))
        .catch((err) => sendResponse({ ok: false, error: String(err) }));
      return true;
    }

    if (message.action === "OFFSCREEN_START_CAPTURE") {
      (async () => {
        const mode = message.whisperMode || "auto";
        const primeRes = await primeAudioStream(message.streamId, mode);
        if (!primeRes.ok) return primeRes;
        return await attachSession(
          message.lectureId,
          message.activeSlideId,
          mode,
          message.lectureTitle,
          message.aiModel,
        );
      })()
        .then((res) => sendResponse(res))
        .catch((err) => sendResponse({ ok: false, error: String(err) }));
      return true;
    }

    if (message.action === "OFFSCREEN_ENQUEUE_SAVED_SLIDE") {
      (async () => {
        const { lectureId, slideId, durationSec, whisperMode, aiModel, lectureTitle } = message;
        if (!lectureId || !slideId) return { status: "ignored" };
        if (whisperMode) activeWhisperMode = whisperMode;
        if (aiModel) activeAiModel = aiModel;
        if (lectureTitle) currentLectureTitle = lectureTitle;
        if (!sessionAttached || currentLectureId !== lectureId) {
          currentLectureId = lectureId;
          sessionAttached = true;
          livePolishDisabled = false;
        }
        const rec = await getSlideAudio(slideId);
        if (!rec || !Array.isArray(rec.chunks) || rec.chunks.length === 0) {
          return { status: "missing-audio" };
        }
        const mimeType = rec.mimeType || "audio/webm";
        const fullBlob = new Blob(rec.chunks, { type: mimeType });
        enqueueSlideAutoProcess({
          lectureId,
          slideId,
          blob: fullBlob,
          mimeType,
          durationSec: rec.durationSec || durationSec || 3,
        });
        return { status: "enqueued" };
      })()
        .then((res) => sendResponse(res))
        .catch((err) => sendResponse({ status: "error", error: String(err) }));
      return true;
    }

    if (message.action === "OFFSCREEN_UPDATE_SLIDE") {
      const nextSlideId = message.slideId || null;
      if (nextSlideId && nextSlideId !== currentSlideId) {
        currentSlideId = nextSlideId;
        recordedSlideSeconds = 0;
        // Flush previous slide's audio clip -> save to IndexedDB + auto-run Taglish Whisper & Local AI Polish
        stopSlideRecorder({ autoProcess: true })
          .then(() => {
            if (sessionAttached && !isPaused && currentSlideId === nextSlideId) {
              startSlideRecorder(nextSlideId);
            }
            sendResponse({ status: "updated" });
          })
          .catch(() => sendResponse({ status: "updated" }));
        return true;
      }
      sendResponse({ status: "unchanged" });
      return false;
    }

    if (message.action === "OFFSCREEN_PAUSE") {
      isPaused = true;
      if (mediaRecorder?.state === "recording") mediaRecorder.pause();
      sendResponse({ status: "paused" });
      return false;
    }

    if (message.action === "OFFSCREEN_RESUME") {
      isPaused = false;
      if (mediaRecorder?.state === "paused") {
        mediaRecorder.resume();
      } else if (sessionAttached && currentSlideId && !mediaRecorder) {
        startSlideRecorder(currentSlideId);
      }
      sendResponse({ status: "resumed" });
      return false;
    }

    if (message.action === "OFFSCREEN_STOP") {
      stopAudioCapture().finally(() => sendResponse({ status: "stopped" }));
      return true;
    }
  },
);

console.log("[JotDown Hybrid Whisper] Offscreen document ready.");
