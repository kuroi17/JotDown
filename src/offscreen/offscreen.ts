import { env, pipeline } from "@huggingface/transformers";
import ortWasmUrl from "onnxruntime-web/ort-wasm-simd-threaded.asyncify.wasm?url";

// Configure local ONNX Runtime binaries (MV3 CSP-safe)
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

const MODEL_NAME = "onnx-community/whisper-tiny";
const SAMPLE_RATE = 16000;
const CHUNK_DURATION_SEC = 15;
const SAMPLES_PER_CHUNK = SAMPLE_RATE * CHUNK_DURATION_SEC;
const MIN_RMS_THRESHOLD = 0.008;

let transcriberPromise: Promise<any> | null = null;
let audioContext: AudioContext | null = null;
let mediaStream: MediaStream | null = null;
let processorNode: ScriptProcessorNode | null = null;

let currentLectureId: string | null = null;
let currentSlideId: string | null = null;
let isPaused = false;
let sessionStartTime = 0;

let sampleBuffer: Float32Array[] = [];
let accumulatedSamples = 0;
let isTranscribing = false;

async function detectDevice(): Promise<"webgpu" | "wasm"> {
  try {
    const nav = navigator as Navigator & {
      gpu?: { requestAdapter: () => Promise<unknown> };
    };
    if (nav?.gpu) {
      const adapter = await nav.gpu.requestAdapter();
      if (adapter) return "webgpu";
    }
  } catch {}
  return "wasm";
}

async function getTranscriber() {
  if (transcriberPromise) return transcriberPromise;
  const device = await detectDevice();
  console.log(`[JotDown Audio Fallback] Loading ${MODEL_NAME} (${device.toUpperCase()})…`);

  transcriberPromise = (async () => {
    try {
      return await pipeline("automatic-speech-recognition", MODEL_NAME, {
        device,
        dtype: device === "webgpu" ? { encoder_model: "fp32", decoder_model_merged: "q4" } : "q8",
      });
    } catch (err) {
      console.warn("[JotDown Audio Fallback] WebGPU init failed, using WASM CPU fallback:", err);
      return await pipeline("automatic-speech-recognition", MODEL_NAME, {
        device: "wasm",
        dtype: "q8",
      });
    }
  })();

  return transcriberPromise;
}

function formatElapsed(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const minutes = Math.floor(totalSeconds / 60)
    .toString()
    .padStart(2, "0");
  const seconds = (totalSeconds % 60).toString().padStart(2, "0");
  return `${minutes}:${seconds}`;
}

async function processAudioChunk(samples: Float32Array, timestamp: string) {
  // Check RMS energy to skip silent sections (saves CPU & power)
  let sumSq = 0;
  for (let i = 0; i < samples.length; i++) {
    sumSq += samples[i] * samples[i];
  }
  const rms = Math.sqrt(sumSq / samples.length);

  if (rms < MIN_RMS_THRESHOLD) {
    return;
  }

  try {
    const transcriber = await getTranscriber();
    const result = await transcriber(samples, {
      task: "transcribe",
      return_timestamps: false,
    });

    const text = (result?.text || "").trim();
    // Skip empty or hallucinated noise artifacts
    if (text && text.length > 1 && !/^[.\s,?!…]+$/.test(text)) {
      chrome.runtime.sendMessage({
        action: "CAPTURE_CAPTION",
        lectureId: currentLectureId,
        slideId: currentSlideId,
        segment: {
          id: `whisper-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
          time: timestamp,
          speaker: "Audio Fallback",
          text,
        },
      });
    }
  } catch (err) {
    console.warn("[JotDown Audio Fallback] Whisper transcription failed:", err);
  }
}

async function startAudioCapture(streamId: string, lectureId: string, activeSlideId: string | null, startTime?: number) {
  stopAudioCapture();

  currentLectureId = lectureId;
  currentSlideId = activeSlideId;
  sessionStartTime = startTime || Date.now();
  isPaused = false;
  sampleBuffer = [];
  accumulatedSamples = 0;
  isTranscribing = false;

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

    audioContext = new AudioContext({ sampleRate: SAMPLE_RATE });
    const source = audioContext.createMediaStreamSource(mediaStream);

    // CRITICAL: Connect directly to audioContext.destination so the student can still hear the lecture!
    source.connect(audioContext.destination);

    // Audio processor node for 16kHz Float32 PCM capturing
    processorNode = audioContext.createScriptProcessor(4096, 1, 1);
    source.connect(processorNode);
    processorNode.connect(audioContext.destination);

    processorNode.onaudioprocess = (e) => {
      if (isPaused) return;
      const input = e.inputBuffer.getChannelData(0);
      sampleBuffer.push(new Float32Array(input));
      accumulatedSamples += input.length;

      if (accumulatedSamples >= SAMPLES_PER_CHUNK && !isTranscribing) {
        isTranscribing = true;
        const total = accumulatedSamples;
        const merged = new Float32Array(total);
        let offset = 0;
        for (const chunk of sampleBuffer) {
          merged.set(chunk, offset);
          offset += chunk.length;
        }
        sampleBuffer = [];
        accumulatedSamples = 0;

        const timestamp = formatElapsed(Date.now() - sessionStartTime);
        processAudioChunk(merged, timestamp).finally(() => {
          isTranscribing = false;
        });
      }
    };

    console.log("[JotDown Audio Fallback] Tab audio capturing started for lecture:", lectureId);
    // Pre-warm model in background
    getTranscriber().catch(() => {});
  } catch (err) {
    console.error("[JotDown Audio Fallback] Failed to start mediaStream:", err);
  }
}

function stopAudioCapture() {
  if (processorNode) {
    try {
      processorNode.disconnect();
    } catch {}
    processorNode = null;
  }
  if (audioContext) {
    try {
      audioContext.close();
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
  console.log("[JotDown Audio Fallback] Audio capture stopped and freed.");
}

declare const chrome: any;

chrome.runtime.onMessage.addListener(
  (message: any, _sender: any, sendResponse: (res?: any) => void) => {
  if (message.action === "OFFSCREEN_START_CAPTURE") {
    startAudioCapture(
      message.streamId,
      message.lectureId,
      message.activeSlideId,
      message.startTime,
    );
    sendResponse({ status: "started" });
    return false;
  }

  if (message.action === "OFFSCREEN_UPDATE_SLIDE") {
    currentSlideId = message.slideId;
    sendResponse({ status: "updated" });
    return false;
  }

  if (message.action === "OFFSCREEN_PAUSE") {
    isPaused = true;
    sendResponse({ status: "paused" });
    return false;
  }

  if (message.action === "OFFSCREEN_RESUME") {
    isPaused = false;
    sendResponse({ status: "resumed" });
    return false;
  }

  if (message.action === "OFFSCREEN_STOP") {
    stopAudioCapture();
    sendResponse({ status: "stopped" });
    return false;
  }
});

console.log("[JotDown Audio Fallback] Offscreen document ready.");
