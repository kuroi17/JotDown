// Hexagonal Architecture Verification Suite (npm run test:hexagonal)
// 1. Enforces the strict Dependency Rule on src/core/** (zero React/DOM/Chrome/IDB/PeerJS/AI imports)
// 2. Proves true Dependency Inversion by running all 5 Core Use Cases against pure in-memory fake adapters

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import {
  defaultAppearance,
  UNPOLISHED_PLACEHOLDER_HTML,
} from "../src/core/domain/lecture.ts";
import { evaluateCaptionQuality, isWhisperHallucination } from "../src/core/domain/captionQuality.ts";
import { lectureAnnotations } from "../src/core/domain/annotations.ts";
import { ExportLectureUseCases } from "../src/core/usecases/ExportLectureUseCases.ts";
import { LectureLibraryUseCases } from "../src/core/usecases/LectureLibraryUseCases.ts";
import { PolishLectureUseCases } from "../src/core/usecases/PolishLectureUseCases.ts";
import { ShareLectureUseCases } from "../src/core/usecases/ShareLectureUseCases.ts";
import { VerifyAudioUseCases } from "../src/core/usecases/VerifyAudioUseCases.ts";

const ROOT = process.cwd();
const CORE_DIR = path.join(ROOT, "src", "core");

let passed = 0;
let failed = 0;

async function test(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`  PASS  ${name}`);
  } catch (err) {
    failed++;
    console.error(`  FAIL  ${name}\n        ${err.message}`);
  }
}

function collectTsFiles(dir) {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) results.push(...collectTsFiles(full));
    else if (entry.name.endsWith(".ts") || entry.name.endsWith(".tsx")) results.push(full);
  }
  return results;
}

// ---------- Pure In-Memory Fake Adapters (zero browser, IndexedDB, Chrome, or WebGPU) ----------

function createInMemoryRepo(seedLectures = []) {
  const lectures = new Map(seedLectures.map((l) => [l.id, structuredClone(l)]));
  const bookmarks = new Map();
  const folders = new Map();
  const meta = new Map([
    ["appearance", { ...defaultAppearance }],
    ["aiModel", "Qwen2.5-0.5B-Instruct"],
    ["whisperMode", "auto"],
  ]);
  const audioByLecture = new Map();
  const listeners = new Set();

  return {
    audioByLecture,
    lectures,
    bookmarks,
    async loadOrSeed() {
      return this.readSnapshot();
    },
    async readSnapshot() {
      return {
        lectures: Array.from(lectures.values()),
        bookmarks: Array.from(bookmarks.values()),
        folders: Array.from(folders.values()),
        appearance: meta.get("appearance"),
        lectureAppearances: {},
        aiModel: meta.get("aiModel"),
        whisperMode: meta.get("whisperMode"),
      };
    },
    async syncLectures(items) {
      for (const item of items) lectures.set(item.id, structuredClone(item));
    },
    async saveSlidePolish(lectureId, slideId, polished) {
      const lec = lectures.get(lectureId);
      const slide = lec?.slides.find((s) => s.id === slideId);
      if (!slide) throw new Error("Slide not found");
      slide.polished = polished;
    },
    async saveSlideStudyNote(lectureId, slideId, personal) {
      const lec = lectures.get(lectureId);
      const slide = lec?.slides.find((s) => s.id === slideId);
      if (!slide) return false;
      slide.personal = personal;
      return true;
    },
    async saveSlideQuickNote(lectureId, slideId, note) {
      const lec = lectures.get(lectureId);
      const slide = lec?.slides.find((s) => s.id === slideId);
      if (!slide) return false;
      slide.quickNotes = [...(slide.quickNotes || []), note];
      return true;
    },
    async putBookmark(bm) {
      bookmarks.set(bm.id, structuredClone(bm));
    },
    async deleteBookmark(id) {
      bookmarks.delete(id);
    },
    async updateBookmarkNote(id, note) {
      const bm = bookmarks.get(id);
      if (!bm) return false;
      bm.note = note;
      return true;
    },
    async syncFolders(items) {
      folders.clear();
      for (const f of items) folders.set(f.id, structuredClone(f));
    },
    async saveLectureAppearance() {},
    async setMeta(key, value) {
      meta.set(key, value);
    },
    async getLectureAudioSlideIds(lectureId) {
      return audioByLecture.get(lectureId) ?? [];
    },
    async exportBackupJson() {
      return JSON.stringify(await this.readSnapshot());
    },
    async importBackupJson(data) {
      lectures.clear();
      for (const l of data.lectures || []) lectures.set(l.id, structuredClone(l));
      bookmarks.clear();
      for (const b of data.bookmarks || []) bookmarks.set(b.id, structuredClone(b));
      return this.readSnapshot();
    },
    broadcastSync(reason = "db-updated") {
      for (const fn of listeners) fn(reason);
    },
    subscribeSync(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
}

function createInMemoryCaptureSettings(initial = "auto") {
  let mode = initial;
  const subs = new Set();
  return {
    async getWhisperMode() {
      return mode;
    },
    async setWhisperMode(next) {
      mode = next;
      for (const fn of subs) fn(mode);
    },
    subscribeWhisperMode(fn) {
      subs.add(fn);
      return () => subs.delete(fn);
    },
  };
}

const sampleLecture = {
  id: "lec-hex-1",
  subjectId: "it314",
  folderId: null,
  title: "Hexagonal Architecture Demo",
  instructor: "Prof. Santos",
  date: "2026-12-05",
  duration: "05:30",
  slideCount: 2,
  slides: [
    {
      id: "lec-hex-1-s1",
      number: 1,
      title: "Ports and Adapters",
      time: "00:10",
      kicker: "Live capture",
      points: [],
      transcript: [
        {
          id: "seg-1",
          time: "00:12",
          speaker: "Prof. Santos",
          text: "Hexagonal architecture isolates the domain core behind port interfaces.",
        },
      ],
      polished: UNPOLISHED_PLACEHOLDER_HTML,
      originalPolished: UNPOLISHED_PLACEHOLDER_HTML,
      personal: "<p>My private exam reminder</p>",
      quickNotes: [{ id: "qn-1", time: "00:20", text: "Key definition for finals" }],
      theme: "violet",
    },
    {
      id: "lec-hex-1-s2",
      number: 2,
      title: "Dependency Inversion",
      time: "02:45",
      kicker: "Live capture",
      points: [],
      transcript: [
        {
          id: "seg-2",
          time: "02:50",
          speaker: "Prof. Santos",
          text: "Adapters depend on core ports, never the other way around.",
        },
      ],
      polished: "<h3>Dependency Inversion</h3><p>Adapters implement core ports.</p>",
      originalPolished: UNPOLISHED_PLACEHOLDER_HTML,
      personal: "",
      theme: "teal",
    },
  ],
};

console.log("\nJotDown Hexagonal Architecture Verification Suite\n-------------------------------------------------");

await test("Dependency Rule: src/core/** has zero React, DOM, Chrome, IndexedDB, PeerJS, or AI runtime imports", () => {
  const coreFiles = collectTsFiles(CORE_DIR);
  assert(coreFiles.length >= 10, `Expected >= 10 core modules, found ${coreFiles.length}`);

  const forbiddenImportPatterns = [
    /from\s+["']react(?:\/|["'])/,
    /from\s+["']react-dom/,
    /from\s+["']peerjs["']/,
    /from\s+["']@huggingface\/transformers["']/,
    /from\s+["']lucide-react["']/,
    /from\s+["'](?:\.\.\/)+(?:db|ai|p2p|adapters|composition|pages|components|popup)\//,
  ];
  const forbiddenGlobals = [
    /\bwindow\./,
    /\bdocument\./,
    /\bchrome\./,
    /\bindexedDB\b/,
    /\blocalStorage\b/,
    /\bnavigator\./,
  ];

  for (const file of coreFiles) {
    const src = fs.readFileSync(file, "utf8");
    const rel = path.relative(ROOT, file);
    for (const pattern of forbiddenImportPatterns) {
      assert(!pattern.test(src), `Core boundary violation in ${rel}: matched ${pattern}`);
    }
    for (const pattern of forbiddenGlobals) {
      assert(!pattern.test(src), `Browser/extension global leaked into core ${rel}: matched ${pattern}`);
    }
  }
});

await test("LectureLibraryUseCases works end-to-end with in-memory repository and settings adapters", async () => {
  const repo = createInMemoryRepo([sampleLecture]);
  const settings = createInMemoryCaptureSettings("auto");
  const library = new LectureLibraryUseCases(repo, settings);

  const snapshot = await library.loadWorkspace("legacy");
  assert.equal(snapshot.lectures.length, 1);

  assert.equal(await library.saveSlideStudyNote("lec-hex-1", "lec-hex-1-s1", "<p>Updated note</p>"), true);
  assert.equal(repo.lectures.get("lec-hex-1").slides[0].personal, "<p>Updated note</p>");

  let observedMode = null;
  const unsub = library.subscribeWhisperMode((mode) => {
    observedMode = mode;
  });
  await library.setWhisperMode("off");
  assert.equal(observedMode, "off");
  assert.equal(await library.getWhisperMode(), "off");
  unsub();

  const backupJson = await library.exportBackup();
  assert(backupJson.includes("Hexagonal Architecture Demo"));
});

await test("PolishLectureUseCases polishes unpolished slides via fake AiPolisherPort and persists via repo", async () => {
  const repo = createInMemoryRepo([sampleLecture]);
  const prewarmed = [];
  const fakePolisher = {
    prewarmIfCached(modelId) {
      prewarmed.push(modelId);
    },
    async polishSlide(input) {
      return {
        html: `<h3>${input.slideTitle}</h3><p>Clean notes from ${input.modelId}.</p>`,
        summary: "Clean notes.",
        device: "wasm",
        modelId: input.modelId,
      };
    },
    cancel() {},
  };

  const polishUseCases = new PolishLectureUseCases(fakePolisher, repo);
  polishUseCases.prewarmModel("Qwen2.5-0.5B-Instruct");
  assert.deepEqual(prewarmed, ["Qwen2.5-0.5B-Instruct"]);

  const pending = polishUseCases.getUnpolishedSlideIds(sampleLecture);
  assert.deepEqual(pending, ["lec-hex-1-s1"]);

  const out = await polishUseCases.polishAndPersistSlide({
    lectureId: "lec-hex-1",
    lectureTitle: sampleLecture.title,
    slide: sampleLecture.slides[0],
    modelId: "Qwen2.5-0.5B-Instruct",
  });
  assert.equal(out.device, "wasm");
  assert(repo.lectures.get("lec-hex-1").slides[0].polished.includes("Clean notes from Qwen2.5-0.5B-Instruct"));
});

await test("VerifyAudioUseCases blocks Whisper silence hallucinations before saving and persists real speech", async () => {
  const repo = createInMemoryRepo([sampleLecture]);
  repo.audioByLecture.set("lec-hex-1", ["lec-hex-1-s1", "lec-hex-1-s2"]);

  const savedCalls = [];
  let nextText = "Thank you.";
  const fakeTranscriber = {
    async transcribeSlideAudio() {
      return { text: nextText, device: "wasm", modelName: "whisper-base" };
    },
    async saveWhisperComparison(lectureId, slideId, spokenText) {
      savedCalls.push({ lectureId, slideId, spokenText });
      return [{ id: "seg-1", time: "00:12", speaker: "Prof. Santos", text: spokenText, source: "whisper-verified" }];
    },
  };

  const audioUseCases = new VerifyAudioUseCases(fakeTranscriber, repo);
  const pending = await audioUseCases.getSlidesPendingVerification(sampleLecture);
  assert.deepEqual(pending, ["lec-hex-1-s1", "lec-hex-1-s2"]);

  // Silence hallucination must be ignored without calling saveWhisperComparison
  const badRes = await audioUseCases.verifySlideAudio({
    lectureId: "lec-hex-1",
    slide: sampleLecture.slides[0],
  });
  assert.equal(badRes.ignoredHallucination, true);
  assert.equal(savedCalls.length, 0);

  // Real spoken text must be persisted
  nextText = "Hexagonal architecture separates core domain logic from adapters.";
  const goodRes = await audioUseCases.verifySlideAudio({
    lectureId: "lec-hex-1",
    slide: sampleLecture.slides[0],
  });
  assert.equal(goodRes.ignoredHallucination, false);
  assert.equal(savedCalls.length, 1);
  assert.equal(isWhisperHallucination(nextText), false);
  assert.equal(evaluateCaptionQuality(nextText).isGibberish, false);
});

await test("ExportLectureUseCases builds clean Markdown with bookmarks & notes via fake ExportPort", async () => {
  const repo = createInMemoryRepo([sampleLecture]);
  const downloads = [];
  const fakeExporter = {
    downloadFile(filename, mimeType, content) {
      downloads.push({ filename, mimeType, content });
    },
    printLecture() {},
    printLibrary() {},
  };

  const bookmarks = [
    {
      id: "bm-1",
      lectureId: "lec-hex-1",
      slideId: "lec-hex-1-s1",
      title: "Ports and Adapters",
      timestamp: "00:15",
      excerpt: "Hexagonal architecture isolates the domain core.",
      note: "Important for exemption demo",
    },
  ];
  assert.equal(lectureAnnotations(sampleLecture, bookmarks).length, 2);

  const exportUseCases = new ExportLectureUseCases(fakeExporter, repo);
  exportUseCases.exportLectureMarkdown(sampleLecture, { mode: "both", bookmarks });
  assert.equal(downloads.length, 1);
  assert.equal(downloads[0].filename, "hexagonal-architecture-demo.md");
  assert(downloads[0].content.includes("★ Bookmarked"));
  assert(downloads[0].content.includes("Important for exemption demo"));
  assert(downloads[0].content.includes("Key definition for finals"));

  await exportUseCases.downloadJsonBackup();
  assert.equal(downloads[1].filename, "jotdown-backup.json");
});

await test("ShareLectureUseCases enforces privacy-first raw scope vs full scope through PeerTransferPort", async () => {
  const sentTransfers = [];
  const fakePeer = {
    async sendScopedLecture(payload) {
      sentTransfers.push(payload);
      return { ok: true, totalBytes: 1024, durationMs: 12 };
    },
  };

  const shareUseCases = new ShareLectureUseCases(fakePeer);
  const rawRes = await shareUseCases.sendLectureToPeer({
    peerId: "jotdown-space-JOT1234",
    lecture: sampleLecture,
    scope: "raw",
  });
  assert.equal(rawRes.scopedLecture.slides[0].personal, "");
  assert.equal(rawRes.scopedLecture.slides[0].quickNotes, undefined);
  assert.equal(rawRes.scopedLecture.slides[1].polished, UNPOLISHED_PLACEHOLDER_HTML);

  const fullRes = await shareUseCases.sendLectureToPeer({
    peerId: "jotdown-space-JOT1234",
    lecture: sampleLecture,
    scope: "full",
  });
  assert.equal(fullRes.scopedLecture.slides[0].personal, "<p>My private exam reminder</p>");
  assert.equal(fullRes.scopedLecture.slides[0].quickNotes.length, 1);
  assert(fullRes.scopedLecture.slides[1].polished.includes("Dependency Inversion"));
  assert.equal(sentTransfers.length, 2);
});

console.log(`\nHexagonal Summary: ${passed} passed, ${failed} failed.\n`);
if (failed > 0) process.exit(1);
