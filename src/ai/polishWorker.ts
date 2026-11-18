import { env, pipeline } from "@huggingface/transformers";
import ortWasmUrl from "onnxruntime-web/ort-wasm-simd-threaded.asyncify.wasm?url";
import type { LocalAiModelId } from "../db/jotdownDb";

const MODEL_REPOS: Record<LocalAiModelId, string> = {
  "Qwen2.5-0.5B-Instruct": "onnx-community/Qwen2.5-0.5B-Instruct",
  "SmolLM2-360M-Instruct": "HuggingFaceTB/SmolLM2-360M-Instruct",
};

// Configure local ONNX Runtime WASM binaries (Chrome MV3 CSP-safe, zero CDN or blob: script imports)
env.allowLocalModels = false;
env.useBrowserCache = true;
env.useWasmCache = false;
if (env.backends?.onnx?.wasm) {
  const ortBase = new URL("/ort/", self.location.origin).href;
  env.backends.onnx.wasm.wasmPaths = {
    mjs: `${ortBase}ort-wasm-simd-threaded.asyncify.mjs`,
    wasm: new URL(ortWasmUrl, self.location.origin).href,
  };
  if (!self.crossOriginIsolated) {
    env.backends.onnx.wasm.numThreads = 1;
  }
}

type PolishRequest = {
  type: "POLISH_SLIDE";
  requestId: string;
  modelId: LocalAiModelId;
  slideNumber: number;
  slideTitle: string;
  rawTranscript: string;
  previousSummary?: string;
};

let loadedModelId: LocalAiModelId | null = null;
let loadedDevice: "webgpu" | "wasm" = "wasm";
let generatorPromise: Promise<any> | null = null;

async function detectDevice(): Promise<"webgpu" | "wasm"> {
  try {
    const nav = self.navigator as Navigator & {
      gpu?: { requestAdapter: () => Promise<unknown> };
    };
    if (nav?.gpu) {
      const adapter = await nav.gpu.requestAdapter();
      if (adapter) return "webgpu";
    }
  } catch {
    // WebGPU unavailable -> use WASM
  }
  return "wasm";
}

async function getGenerator(modelId: LocalAiModelId, requestId: string) {
  if (generatorPromise && loadedModelId === modelId) {
    return generatorPromise;
  }

  loadedModelId = modelId;
  const repoId = MODEL_REPOS[modelId] || MODEL_REPOS["Qwen2.5-0.5B-Instruct"];
  const preferredDevice = await detectDevice();

  const loadWith = async (device: "webgpu" | "wasm", dtype: "q4" | "q8") => {
    loadedDevice = device;
    self.postMessage({
      type: "PROGRESS",
      requestId,
      stage: "loading",
      modelId,
      device,
      progress: 0,
      message: `Loading ${modelId} (${device.toUpperCase()})…`,
    });

    return pipeline("text-generation", repoId, {
      device,
      dtype,
      progress_callback: (info: any) => {
        if (info?.status === "progress" && typeof info.progress === "number") {
          self.postMessage({
            type: "PROGRESS",
            requestId,
            stage: "loading",
            modelId,
            device,
            progress: Math.round(info.progress),
            file: info.file || "",
            message: `Downloading ${modelId} (${device.toUpperCase()}) — ${Math.round(info.progress)}%`,
          });
        } else if (info?.status === "ready") {
          self.postMessage({
            type: "PROGRESS",
            requestId,
            stage: "ready",
            modelId,
            device,
            progress: 100,
            message: `${modelId} ready (${device.toUpperCase()})`,
          });
        }
      },
    });
  };

  generatorPromise = (async () => {
    try {
      return await loadWith(preferredDevice, "q4");
    } catch {
      // Fallback: if WebGPU failed, retry cleanly on WASM CPU
      if (preferredDevice === "webgpu") {
        try {
          return await loadWith("wasm", "q4");
        } catch {
          return await loadWith("wasm", "q8");
        }
      }
      return await loadWith("wasm", "q8");
    }
  })().catch((err) => {
    generatorPromise = null;
    loadedModelId = null;
    throw err;
  });

  return generatorPromise;
}

function buildMessages(req: PolishRequest) {
  const trimmedTranscript = req.rawTranscript.trim().slice(0, 2200);
  const contextLine = req.previousSummary
    ? `Previous slide context (for continuity only, do not repeat): ${req.previousSummary}\n\n`
    : "";

  return [
    {
      role: "system",
      content:
        "You are a concise lecture note assistant for college students. Clean up the raw lecture transcript for this single slide into structured study notes. Fix speech-to-text typos and smooth Taglish phrasing into clear English while preserving technical terms exactly. Never invent facts that are not in the transcript. Format using a short '### Heading', one concise summary sentence, and 2-4 bullet points ('- ').",
    },
    {
      role: "user",
      content: `${contextLine}Slide ${req.slideNumber}: ${req.slideTitle}\nRaw transcript:\n${trimmedTranscript}\n\nWrite clean, concise study notes:`,
    },
  ];
}

function extractGeneratedText(output: any): string {
  const first = Array.isArray(output) ? output[0] : output;
  const gen = first?.generated_text;
  if (typeof gen === "string") return gen.trim();
  if (Array.isArray(gen) && gen.length > 0) {
    const last = gen[gen.length - 1];
    if (typeof last?.content === "string") return last.content.trim();
  }
  return "";
}

self.onmessage = async (event: MessageEvent<PolishRequest>) => {
  const req = event.data;
  if (!req || req.type !== "POLISH_SLIDE") return;

  try {
    const generator = await getGenerator(req.modelId, req.requestId);

    self.postMessage({
      type: "PROGRESS",
      requestId: req.requestId,
      stage: "generating",
      modelId: req.modelId,
      device: loadedDevice,
      progress: 100,
      message: `Polishing Slide ${req.slideNumber} with ${req.modelId} (${loadedDevice.toUpperCase()})…`,
    });

    const messages = buildMessages(req);
    const output = await generator(messages, {
      max_new_tokens: 220,
      do_sample: false,
      return_full_text: false,
    });

    const markdown = extractGeneratedText(output);
    if (!markdown) {
      throw new Error("Model returned an empty response.");
    }

    self.postMessage({
      type: "RESULT",
      requestId: req.requestId,
      markdown,
      device: loadedDevice,
      modelId: req.modelId,
    });
  } catch (err) {
    const errorMessage = err instanceof Error ? err.message : String(err);
    self.postMessage({
      type: "ERROR",
      requestId: req.requestId,
      error: errorMessage,
    });
  }
};
