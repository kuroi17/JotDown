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

type PolishRequest =
  | {
      type: "POLISH_SLIDE";
      requestId: string;
      modelId: LocalAiModelId;
      slideNumber: number;
      slideTitle: string;
      rawTranscript: string;
      previousSummary?: string;
    }
  | {
      type: "PREWARM_MODEL";
      modelId: LocalAiModelId;
    };

let loadedModelId: LocalAiModelId | null = null;
let loadedDevice: "webgpu" | "wasm" = "wasm";
let generatorPromise: Promise<any> | null = null;

async function isModelCached(repoId: string): Promise<boolean> {
  try {
    if (typeof caches === "undefined") return false;
    const cache = await caches.open("transformers-cache");
    const keys = await cache.keys();
    return keys.some((req) => req.url.includes(repoId) && req.url.includes(".onnx"));
  } catch {
    return false;
  }
}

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
  const cachedLocally = await isModelCached(repoId);

  const loadWith = async (device: "webgpu" | "wasm", dtype: "q4" | "q8") => {
    loadedDevice = device;
    if (requestId !== "prewarm") {
      self.postMessage({
        type: "PROGRESS",
        requestId,
        stage: "loading",
        modelId,
        device,
        progress: 0,
        message: cachedLocally
          ? `Loading cached ${modelId} (${device.toUpperCase()})…`
          : `Downloading ${modelId} (${device.toUpperCase()})…`,
      });
    }

    return pipeline("text-generation", repoId, {
      device,
      dtype,
      progress_callback: (info: any) => {
        if (requestId === "prewarm") return;
        if (info?.status === "progress" && typeof info.progress === "number") {
          const pct = Math.round(info.progress);
          self.postMessage({
            type: "PROGRESS",
            requestId,
            stage: "loading",
            modelId,
            device,
            progress: pct,
            file: info.file || "",
            message: cachedLocally
              ? `Loading cached ${modelId} (${device.toUpperCase()}) — ${pct}%`
              : `Downloading ${modelId} (${device.toUpperCase()}) — ${pct}%`,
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

function stripTimestamps(raw: string): string {
  return raw.replace(/\(\d{1,2}:\d{2}(?::\d{2})?\)\s*/g, "").replace(/\s+/g, " ").trim();
}

function buildMessages(req: Extract<PolishRequest, { type: "POLISH_SLIDE" }>) {
  const cleanTranscript = stripTimestamps(req.rawTranscript).slice(0, 1800);

  return [
    {
      role: "system",
      content:
        "You are a strict lecture note cleaner. Rewrite ONLY the ideas stated in the transcript below into concise study notes. Fix obvious speech-to-text typos using context, but NEVER add outside facts, history, or references. Do NOT write Conclusion, Next Steps, or References. Output EXACTLY:\n### <Short 3-7 word topic title>\n<One short summary sentence.>\n- <Key point 1>\n- <Key point 2>\n- <Key point 3>",
    },
    {
      role: "user",
      content: `Transcript:\n${cleanTranscript}\n\nClean study notes:`,
    },
  ];
}

function trimIncompleteTail(markdown: string): string {
  const lines = markdown.trim().split("\n");
  if (lines.length <= 1) return markdown.trim();
  const last = lines[lines.length - 1].trim();
  // If the last line was cut off mid-word/phrase (no terminal punctuation and not a short heading)
  if (last && !/^#{1,4}\s/.test(last) && !/[.!?)"']$/.test(last)) {
    const lastPunct = Math.max(last.lastIndexOf("."), last.lastIndexOf("!"), last.lastIndexOf("?"));
    if (lastPunct > 15) {
      lines[lines.length - 1] = last.slice(0, lastPunct + 1);
    } else {
      lines.pop();
    }
  }
  return lines.join("\n").trim();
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
  if (!req) return;

  if (req.type === "PREWARM_MODEL") {
    const repoId = MODEL_REPOS[req.modelId] || MODEL_REPOS["Qwen2.5-0.5B-Instruct"];
    if (await isModelCached(repoId)) {
      getGenerator(req.modelId, "prewarm").catch(() => {});
    }
    return;
  }

  if (req.type !== "POLISH_SLIDE") return;

  try {
    // Skip LLM on tiny transcripts (< 6 words) so tiny models never hallucinate essays out of 1-5 words
    const plainWords = stripTimestamps(req.rawTranscript).split(/\s+/).filter(Boolean);
    if (plainWords.length < 6) {
      const cleanLine = stripTimestamps(req.rawTranscript);
      self.postMessage({
        type: "RESULT",
        requestId: req.requestId,
        markdown: `### ${req.slideTitle || `Slide ${req.slideNumber}`}\n${cleanLine}`,
        device: loadedDevice,
        modelId: req.modelId,
      });
      return;
    }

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
      max_new_tokens: 140,
      do_sample: false,
      return_full_text: false,
    });

    const rawMarkdown = extractGeneratedText(output);
    const markdown = trimIncompleteTail(rawMarkdown);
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
