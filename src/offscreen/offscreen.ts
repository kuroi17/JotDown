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
const CHUNK_DURATION_SEC = 12;
const SAMPLES_PER_CHUNK = SAMPLE_RATE * CHUNK_DURATION_SEC;
const MIN_RMS_THRESHOLD = 0.009;
const MAX_SLIDE_AUDIO_SEC = 360; // Cap per-slide compressed recording at 6 mins (~1.1MB)

let transcriberPromise: Promise<any> | null = null;
let detectedDevice: "webgpu" | "wasm" | null = null;

let playbackContext: AudioContext | null = null;
let audioContext: AudioContext | null = null;
let mediaStream: MediaStream | null = null;
let processorNode: ScriptProcessorNode | null = null;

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
let sessionStartTime = 0;
let activeWhisperMode: WhisperMode = "auto";
let activeAiModel: LocalAiModelId = "Qwen2.5-0.5B-Instruct";
let liveWhisperEnabled = false;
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

// Rolling 12s PCM buffer for Selective Live Whisper Assist
let sampleBuffer: Float32Array[] = [];
let accumulatedSamples = 0;
let chunkWindowStartSec = 0;
let isTranscribing = false;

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

function formatElapsedSec(totalSec: number): string {
  const safe = Math.max(0, Math.floor(totalSec));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hrs > 0) {
    return `${String(hrs).padStart(2, "0")}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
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
  // Option A: Run sequential per-slide Taglish Whisper during Meet on ALL devices (WebGPU + CPU/WASM)
  // whenever whisperMode is "auto" or "live" (1 slide at a time; bounded queue keeps Meet smooth).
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

        // Full-slide continuous Whisper pass: preserves Taglish seamlessly without 12s mid-word chops
        const result = await transcriber(samples, {
          task: "transcribe",
          chunk_length_s: 28,
          stride_length_s: 5,
          return_timestamps: false,
        });

        const text = cleanWhisperText(result?.text || "");
        if (isWhisperHallucination(text)) continue;

        const applyRes = await sendBg({
          action: "APPLY_SLIDE_WHISPER_TRANSCRIPT",
          lectureId: job.lectureId,
          slideId: job.slideId,
          text,
        });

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

async function processAudioChunk(
  samples: Float32Array,
  slideId: string | null,
  windowStartSec: number,
  windowEndSec: number,
) {
  if (!sessionAttached || !currentLectureId || !liveWhisperEnabled) return;

  // Compute RMS energy and skip silent / ambient-noise windows immediately
  let sumSq = 0;
  for (let i = 0; i < samples.length; i++) {
    sumSq += samples[i] * samples[i];
  }
  const rms = Math.sqrt(sumSq / samples.length);
  if (rms < MIN_RMS_THRESHOLD) return;

  // Selective 12s live fallback ONLY when captions are completely missing (CC off) or gibberish while queue is idle.
  // Normal Taglish slides are automatically transcribed cleanly in one continuous pass when the slide finishes!
  if (isDrainingSlideQueue) return;

  const check = await sendBg({
    action: "CHECK_WINDOW_CAPTION_QUALITY",
    lectureId: currentLectureId,
    slideId,
    windowStartSec,
    windowEndSec,
  });

  if (!check || !check.needsWhisper) {
    return;
  }

  try {
    const transcriber = await getTranscriber();
    const result = await transcriber(samples, {
      task: "transcribe",
      return_timestamps: false,
    });

    const text = cleanWhisperText(result?.text || "");
    if (!isWhisperHallucination(text)) {
      await sendBg({
        action: "APPLY_WHISPER_TRANSCRIPT",
        lectureId: currentLectureId,
        slideId: check.resolvedSlideId || slideId,
        windowStartSec,
        windowEndSec,
        time: formatElapsedSec(windowStartSec),
        text,
        reason: check.reason || "gibberish",
      });
    }
  } catch (err) {
    console.warn("[JotDown Hybrid Whisper] Live transcription failed:", err);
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

    // Separate 16kHz mono context strictly for Whisper PCM capture (muted output via 0-gain node)
    audioContext = new AudioContext({ sampleRate: SAMPLE_RATE });
    const source = audioContext.createMediaStreamSource(mediaStream);
    const silentGain = audioContext.createGain();
    silentGain.gain.value = 0;

    processorNode = audioContext.createScriptProcessor(4096, 1, 1);
    source.connect(processorNode);
    processorNode.connect(silentGain);
    silentGain.connect(audioContext.destination);
    audioContext.resume().catch(() => {});

    processorNode.onaudioprocess = (e) => {
      if (!sessionAttached || isPaused || !liveWhisperEnabled) return;
      // Avoid unbounded RAM growth while Whisper is downloading/transcribing an earlier chunk
      if (isTranscribing) return;

      const input = e.inputBuffer.getChannelData(0);
      if (accumulatedSamples === 0) {
        chunkWindowStartSec = Math.max(0, Math.floor((Date.now() - sessionStartTime) / 1000));
      }
      sampleBuffer.push(new Float32Array(input));
      accumulatedSamples += input.length;

      if (accumulatedSamples >= SAMPLES_PER_CHUNK) {
        isTranscribing = true;
        const total = accumulatedSamples;
        const merged = new Float32Array(total);
        let offset = 0;
        for (const chunk of sampleBuffer) {
          merged.set(chunk, offset);
          offset += chunk.length;
        }
        const winStart = chunkWindowStartSec;
        const winEnd = Math.max(winStart + 1, Math.floor((Date.now() - sessionStartTime) / 1000));
        const slideSnap = currentSlideId;

        sampleBuffer = [];
        accumulatedSamples = 0;

        processAudioChunk(merged, slideSnap, winStart, winEnd).finally(() => {
          isTranscribing = false;
        });
      }
    };

    const device = await detectDevice();
    liveWhisperEnabled =
      activeWhisperMode === "live" || (activeWhisperMode === "auto" && device === "webgpu");

    console.log(
      `[JotDown Hybrid Whisper] Stream primed (mode=${activeWhisperMode}, device=${device}, liveWhisper=${liveWhisperEnabled})`,
    );

    return { ok: true, device, liveWhisperEnabled };
  } catch (err) {
    console.error("[JotDown Hybrid Whisper] Failed to prime tab audio stream:", err);
    await stopAudioCapture();
    return { ok: false, error: String(err) };
  }
}

async function attachSession(
  lectureId: string,
  activeSlideId: string | null,
  startTime?: number,
  whisperMode?: WhisperMode,
  lectureTitle?: string,
  aiModel?: LocalAiModelId,
) {
  if (!mediaStream) return { ok: false, reason: "no-primed-stream" };

  if (whisperMode) activeWhisperMode = whisperMode;
  if (aiModel) activeAiModel = aiModel;
  const device = await detectDevice();
  liveWhisperEnabled =
    activeWhisperMode === "live" || (activeWhisperMode === "auto" && device === "webgpu");

  currentLectureId = lectureId;
  currentLectureTitle = lectureTitle || "";
  currentSlideId = activeSlideId;
  sessionStartTime = startTime || Date.now();
  sessionAttached = true;
  isPaused = false;
  livePolishDisabled = false;
  slideProcessQueue = [];
  sampleBuffer = [];
  accumulatedSamples = 0;
  recordedSlideSeconds = 0;

  // Start lightweight per-slide Opus recording immediately (if we already have Slide 1 id)
  if (currentSlideId) {
    startSlideRecorder(currentSlideId);
  }

  // Only pre-warm Whisper model during live lecture if liveWhisperEnabled is true!
  // On CPU-only laptops (mode=auto -> post-lecture), keep RAM & CPU completely free during class.
  if (liveWhisperEnabled) {
    getTranscriber().catch(() => {});
  }

  await sendBg({
    action: "OFFSCREEN_STATUS_UPDATE",
    audioFallbackActive: true,
    liveWhisperActive: liveWhisperEnabled,
    whisperDevice: device,
  });

  console.log(
    `[JotDown Hybrid Whisper] Attached to lecture ${lectureId} (liveWhisper=${liveWhisperEnabled}, device=${device})`,
  );
  return { ok: true, liveWhisperEnabled, device };
}

async function stopAudioCapture() {
  sessionAttached = false;
  slideProcessQueue = [];
  cancelLocalPolish();
  await stopSlideRecorder({ autoProcess: false });

  if (processorNode) {
    try {
      processorNode.disconnect();
    } catch {}
    processorNode = null;
  }
  if (playbackContext) {
    try {
      await playbackContext.close();
    } catch {}
    playbackContext = null;
  }
  if (audioContext) {
    try {
      await audioContext.close();
    } catch {}
    audioContext = null;
  }
  if (mediaStream) {
    try {
      mediaStream.getTracks().forEach((track) => track.stop());
    } catch {}
    mediaStream = null;
  }
  sampleBuffer = [];
  accumulatedSamples = 0;
  isTranscribing = false;
  currentLectureId = null;
  currentSlideId = null;
  recordedSlideSeconds = 0;
  liveWhisperEnabled = false;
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
        message.startTime,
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
          message.startTime,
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
      stopSlideRecorder().finally(() => sendResponse({ status: "paused" }));
      return true;
    }

    if (message.action === "OFFSCREEN_RESUME") {
      isPaused = false;
      if (sessionAttached && currentSlideId) {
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
