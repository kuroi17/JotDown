// Fast headless verification suite for JotDown core engines (npm test)
// Zero external test framework needed — runs via Node's built-in assert in <2s.

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { execSync } from "node:child_process";

const ROOT = process.cwd();
const readJoin = (files) =>
  files.map((f) => fs.readFileSync(path.join(ROOT, f), "utf8")).join("\n");

const BG_SCRIPT_FILES = [
  "public/background/caption-utils.js",
  "public/background/offscreen-audio.js",
  "public/background/whisper-handlers.js",
  "public/background.js",
];
const CONTENT_SCRIPT_FILES = [
  "public/content/overlay-styles.js",
  "public/content/slide-math.js",
  "public/content/caption-dom.js",
  "public/content/caption-scraper.js",
  "public/content/local-audio.js",
  "public/content/meet-prompt.js",
  "public/content.js",
];

const bgSrc = readJoin(BG_SCRIPT_FILES);
const contentSrc = readJoin(CONTENT_SCRIPT_FILES);

let passed = 0;
let failed = 0;

function test(name, fn) {
  try {
    fn();
    passed++;
    console.log(`  PASS  ${name}`);
  } catch (err) {
    failed++;
    console.error(`  FAIL  ${name}\n        ${err.message}`);
  }
}

console.log(
  "\nJotDown Core Verification Suite\n-------------------------------",
);

// 1. Gibberish detector extracted directly from public/background.js
const gibMatch = bgSrc.match(
  /const COMMON_SHORT_WORDS[\s\S]*?function evaluateCaptionQuality\(text\) \{[\s\S]*?\n\}/,
);
assert(
  gibMatch,
  "Could not locate evaluateCaptionQuality in public/background.js",
);
const evaluateCaptionQuality = new Function(
  gibMatch[0] + "; return evaluateCaptionQuality;",
)();

test("Gibberish detector flags real Google Meet Taglish hallucinations", () => {
  const gibberishSamples = [
    "Temperature mismo. El cupras. So, enjoy Bayan! Reindeer effectiven. Uh, Par. Super! Young.",
    "The superb. And support. Ming. Instead. It don't? Other. Okay.",
    "In de potato.",
    "For the St jpunited, so the apartment? Any sdg? Yo yino pina final project, I know. If nabalita and the dimpune then? Opposel, or if Pakistan?",
    "So? So? Uh, parametric test. Yeah, rather so. Ah, parameters. The parametric test download.",
    "Bautista. Buena Vista. Bueno. Voila on! Casem. Catap on Kirsten.",
    "I know. I said about BSS. Summation of x sub 1 + x sub 2 + x sub 3. 0. - CF. Summation of x sub 1. Divided by. 19 / 5. 3.5. Divided by 5. Okay. 9.07. Okay. Then, So within groups Naman. Within groups. So we have? Was. Was is the within sum of squares. That is the difference between the TSS minus bss so. Difference. Now, the TSS and BSS? 9.07. Then ctsa Naman.",
  ];
  for (const s of gibberishSamples) {
    const res = evaluateCaptionQuality(s);
    assert.equal(
      res.isGibberish,
      true,
      `Expected gibberish=true for "${s.slice(0, 45)}..." (score=${res.score})`,
    );
  }
});

test("Gibberish detector passes clean English lecture sentences without false triggers", () => {
  const cleanSamples = [
    "At the end of this lesson, students are expected to explain inferential statistics, differentiate test types, and interpret results.",
    "Why use parametric test? First, parametric tests require data to follow a normal distribution and apply to interval or ratio data.",
    "A t-test is a statistical tool used to compare means and determines whether a difference between groups is significant.",
    "It allows researchers to generate results from a sample to a population and uses probability to support decision making.",
  ];
  for (const s of cleanSamples) {
    const res = evaluateCaptionQuality(s);
    assert.equal(
      res.isGibberish,
      false,
      `Expected clean for "${s.slice(0, 45)}..." (score=${res.score}, reason=${res.reason})`,
    );
  }
});

// 2. Mean-centered 64x36 structural slide diff extracted from public/content.js
const diffMatch = contentSrc.match(
  /const DIFF_GRID_W[\s\S]*?const STABLE_CHANGED_RATIO[^;\n]+;[\s\S]*?function compareLumaFrames[\s\S]*?function isCandidateStable[\s\S]*?\n  \}/,
);
const constantsMatch = contentSrc.match(
  /const DIFF_GRID_W = \d+;[\s\S]*?const STABLE_CHANGED_RATIO = [0-9.]+;/,
);
const funcsMatch = contentSrc.match(
  /function compareLumaFrames\(a, b\) \{[\s\S]*?function isCandidateStable\(a, b\) \{[\s\S]*?\n  \}/,
);
assert(
  constantsMatch && funcsMatch,
  "Could not locate slide diff functions in public/content.js",
);
const diffApi = new Function(
  constantsMatch[0] +
    "\n" +
    funcsMatch[0] +
    "\nreturn { DIFF_GRID_W, DIFF_GRID_H, compareLumaFrames, isSlideChanged, isCandidateStable };",
)();

test("64x36 mean-centered diff ignores uniform WebRTC brightness/exposure shifts", () => {
  const size = diffApi.DIFF_GRID_W * diffApi.DIFF_GRID_H;
  const base = new Uint8Array(size).fill(210);
  for (let i = 200; i < 400; i++) base[i] = 70; // slide title block
  const brighter = new Uint8Array(size);
  for (let i = 0; i < size; i++) brighter[i] = Math.min(255, base[i] + 22);
  assert.equal(diffApi.isSlideChanged(base, brighter), false);
});

test("64x36 mean-centered diff ignores small laser pointer / red underline (<2% pixels)", () => {
  const size = diffApi.DIFF_GRID_W * diffApi.DIFF_GRID_H;
  const base = new Uint8Array(size).fill(220);
  const annotated = new Uint8Array(base);
  for (let i = 600; i < 625; i++) annotated[i] = 110; // ~1.1% red underline
  assert.equal(diffApi.isSlideChanged(base, annotated), false);
});

test("64x36 mean-centered diff detects same-template text slide transition (~12% text change)", () => {
  const size = diffApi.DIFF_GRID_W * diffApi.DIFF_GRID_H;
  const slideA = new Uint8Array(size).fill(225);
  for (let i = 200; i < 420; i++) slideA[i] = 85;
  const slideB = new Uint8Array(size).fill(225);
  for (let i = 700; i < 920; i++) slideB[i] = 85;
  assert.equal(diffApi.isSlideChanged(slideA, slideB), true);
});

// 3. UI noise filtering in public/content.js
const ignoredMatch = contentSrc.match(
  /const IGNORED_CAPTION_STRINGS = new Set\(\[[\s\S]*?\]\);/,
);
const isIgnoredFnMatch = contentSrc.match(
  /function isIgnoredUiText\(text\) \{[\s\S]*?\n  \}/,
);
assert(
  ignoredMatch && isIgnoredFnMatch,
  "Could not locate isIgnoredUiText in public/content.js",
);
const isIgnoredUiText = new Function(
  ignoredMatch[0] + "\n" + isIgnoredFnMatch[0] + "\nreturn isIgnoredUiText;",
)();

test("UI caption noise filter blocks Meet icon strings ('language', 'closed_caption', 'Jump to bottom')", () => {
  for (const noise of [
    "language",
    "closed_caption",
    "Jump to bottom",
    "arrow_downward",
    "Turn off captions",
  ]) {
    assert.equal(
      isIgnoredUiText(noise),
      true,
      `Expected "${noise}" to be ignored`,
    );
  }
  assert.equal(
    isIgnoredUiText("A t-test compares the means of two groups."),
    false,
  );
});

// 4. Syntax & dist artifact integrity check
test("Extension scripts pass Node syntax check & dist/ build contains all MV3 bundles", () => {
  for (const f of [
    ...CONTENT_SCRIPT_FILES,
    ...BG_SCRIPT_FILES,
    "public/db.js",
  ]) {
    execSync(`node --check "${path.join(ROOT, f)}"`, { stdio: "pipe" });
  }
  const distDir = path.join(ROOT, "dist");
  assert(fs.existsSync(distDir), "dist/ folder missing — run npm run build");
  for (const req of [
    "manifest.json",
    "background.js",
    "background/caption-utils.js",
    "background/offscreen-audio.js",
    "background/whisper-handlers.js",
    "content.js",
    "content/overlay-styles.js",
    "content/slide-math.js",
    "content/caption-dom.js",
    "content/caption-scraper.js",
    "content/local-audio.js",
    "content/meet-prompt.js",
    "db.js",
    "index.html",
    "popup.html",
    "offscreen.html",
  ]) {
    assert(fs.existsSync(path.join(distDir, req)), `Missing dist/${req}`);
  }
  const assets = fs.readdirSync(path.join(distDir, "assets"));
  assert(
    assets.some((f) => f.startsWith("whisperWorker-") && f.endsWith(".js")),
    "Missing whisperWorker bundle in dist/assets",
  );
  assert(
    assets.some((f) => f.startsWith("polishWorker-") && f.endsWith(".js")),
    "Missing polishWorker bundle in dist/assets",
  );
  assert(
    assets.some((f) => f.startsWith("offscreen-") && f.endsWith(".js")),
    "Missing offscreen bundle in dist/assets",
  );
});

// 5. Regression checks for persistent model cache, popup start await, and zero snowball hallucination
test("Manifest grants unlimitedStorage & Popup awaits START_CAPTURE_FROM_POPUP before closing", () => {
  const manifest = JSON.parse(
    fs.readFileSync(path.join(ROOT, "public/manifest.json"), "utf8"),
  );
  assert(
    manifest.permissions.includes("unlimitedStorage"),
    "manifest.json missing unlimitedStorage permission",
  );

  const popupSrc = fs.readFileSync(
    path.join(ROOT, "src/popup/Popup.tsx"),
    "utf8",
  );
  assert(
    /async function startCapture\(\)[\s\S]*?await chrome\.runtime\.sendMessage\(\{[\s\S]*?START_CAPTURE_FROM_POPUP[\s\S]*?window\.close\(\)/.test(
      popupSrc,
    ),
    "Popup startCapture() must await START_CAPTURE_FROM_POPUP before calling window.close()",
  );
  assert(
    popupSrc.includes("const showingOnboarding = !isActive"),
    "Popup must skip onboarding automatically when capture is already active",
  );
  assert(
    !popupSrc.includes("hasSeenOnboarding"),
    "Popup must restart onboarding on every idle open",
  );
});

test("Local AI polisher drops previousSummary bleed & blocks invented HCI acronym expansions", () => {
  const workerSrc = fs.readFileSync(
    path.join(ROOT, "src/ai/polishWorker.ts"),
    "utf8",
  );
  assert(
    !workerSrc.includes('req.previousSummary || ""'),
    "polishWorker sourceCorpus must NOT include previousSummary (causes snowball hallucinations)",
  );
  assert(
    !workerSrc.includes("Previous Slide Context:"),
    "polishWorker prompt must NOT inject Previous Slide Context",
  );
  assert(
    workerSrc.includes("high-capacity intelligent") &&
      workerSrc.includes("acronymExpansion") &&
      workerSrc.includes("isWebGpuRuntimeError") &&
      !workerSrc.includes("### <Short Topic Title>"),
    "polishWorker missing invented acronym expansion guard, WebGPU recovery, or clean prompt without <Short Topic Title>",
  );
  const polisherSrc = fs.readFileSync(
    path.join(ROOT, "src/ai/localPolisher.ts"),
    "utf8",
  );
  assert(
    polisherSrc.includes("isWebGpuCrash") &&
      polisherSrc.includes("preferWasmAfterGpuLoss"),
    "localPolisher.ts must reset worker and fall back to wasm after WebGPU device loss",
  );
  assert(
    bgSrc.includes("APPLY_SLIDE_WHISPER_TRANSCRIPT") &&
      bgSrc.includes("OFFSCREEN_ENQUEUE_SAVED_SLIDE") &&
      bgSrc.includes("isWhisperHallucination"),
    "background.js missing APPLY_SLIDE_WHISPER_TRANSCRIPT, OFFSCREEN_ENQUEUE_SAVED_SLIDE, or isWhisperHallucination",
  );
  const hallMatch = bgSrc.match(
    /const WHISPER_SILENCE_HALLUCINATION_RE[\s\S]*?function isWhisperHallucination\(raw\) \{[\s\S]*?\n\}/,
  );
  assert(hallMatch, "Could not extract isWhisperHallucination from public/background.js");
  const isWhisperHallucination = new Function(
    hallMatch[0] + "; return isWhisperHallucination;",
  )();
  for (const bad of ["you", "You.", "you you", "Thank you.", "Thanks for watching!", "[BLANK_AUDIO]", "uh", "you you you you"]) {
    assert.equal(isWhisperHallucination(bad), true, `Expected "${bad}" to be rejected as Whisper silence hallucination`);
  }
  for (const good of [
    "Dito sa DOM tree makikita natin kung paano binabasa ng browser ang HTML.",
    "Explain inferential statistics and differentiate test types.",
  ]) {
    assert.equal(isWhisperHallucination(good), false, `Expected real lecture sentence "${good}" to pass`);
  }

  const whisperWorkerSrc = fs.readFileSync(path.join(ROOT, "src/ai/whisperWorker.ts"), "utf8");
  assert(
    whisperWorkerSrc.includes("computeRms(req.samples) < MIN_SPEECH_RMS") &&
      whisperWorkerSrc.includes("isSilenceHallucination"),
    "whisperWorker.ts must guard against silent audio RMS and silence hallucinations",
  );
  const offscreenSrc = fs.readFileSync(path.join(ROOT, "src/offscreen/offscreen.ts"), "utf8");
  assert(
    !offscreenSrc.includes('check.reason !== "captions-missing"') &&
      offscreenSrc.includes("OFFSCREEN_ENQUEUE_SAVED_SLIDE") &&
      offscreenSrc.includes("isWhisperHallucination"),
    "offscreen.ts must upgrade gibberish captions, process Workflow 1 saved slides sequentially, and block silence hallucinations",
  );
  assert(
    /function enqueueSlideAutoProcess[\s\S]*?activeWhisperMode === "off" \|\| activeWhisperMode === "post"/.test(
      offscreenSrc,
    ),
    "offscreen.ts must enqueue sequential per-slide Whisper in auto mode on both CPU and WebGPU (Option A)",
  );
  const appSrc = readJoin([
    "src/App.tsx",
    "src/pages/ReviewPage.tsx",
    "src/pages/lectureExport.ts",
    "src/pages/LibraryPage.tsx",
  ]);
  assert(
    /autoFinishedRef\.current\.add\(lecture\.id\);\s*let cancelled = false;/.test(appSrc) &&
      appSrc.includes("if (!cancelled) onAutoFinishConsumed();") &&
      appSrc.includes("mergeWhisperIntoSlideTranscript") &&
      appSrc.includes("Verify Audio with Whisper") &&
      !appSrc.includes('style={tab === "raw" ? undefined : noteStyle}') &&
      appSrc.includes("document.title = safePdfTitle") &&
      appSrc.includes("formatSlideHeading"),
    "Dashboard must use additive mergeWhisperIntoSlideTranscript, preserve Verify Audio with Whisper, apply Appearance on Raw Transcript, and use unified lectureExport with lecture title PDF naming",
  );
  const popupSrc = fs.readFileSync(path.join(ROOT, "src/popup/Popup.tsx"), "utf8");
  assert(
    popupSrc.includes("START_AUDIO_FALLBACK"),
    "Popup.tsx must auto-attach Whisper tab audio when opened during an active Workflow 1 recording",
  );
});

test("3-layer auto-captions & Anti-Forgot Meet activation prompt wired across manifest, background, and content", () => {
  const manifest = JSON.parse(
    fs.readFileSync(path.join(ROOT, "public/manifest.json"), "utf8"),
  );
  const war = manifest.web_accessible_resources?.[0]?.resources || [];
  assert(
    war.includes("jot/*") && war.includes("logo.png"),
    "manifest web_accessible_resources must expose jot/* and logo.png",
  );
  assert(
    contentSrc.includes("getCaptionIconToken") &&
      contentSrc.includes("tryHotkeyFallback"),
    "content.js missing 3-layer auto-caption engine",
  );
  assert(
    contentSrc.includes("isMeetCaptionToggleButton") &&
      contentSrc.includes("isExplicitTurnOnCaptionsButton") &&
      contentSrc.includes("findExplicitTurnOnCaptionsControl") &&
      contentSrc.includes('jsname="RrG0hf"') &&
      contentSrc.includes(".gPfPb"),
    "content.js missing live-verified 2026 Meet sub-bar auto-caption engine",
  );
  assert(
    contentSrc.includes("startCallEndWatcher") &&
      contentSrc.includes("finishCaptureAndOpenDashboard") &&
      contentSrc.includes("isMeetCallEndedScreen"),
    "content.js missing auto-stop & Dashboard redirect on Meet call end",
  );
  assert(
    contentSrc.includes("startMeetJoinWatcher") &&
      contentSrc.includes("jotdown-meet-prompt") &&
      contentSrc.includes("DISMISS_MEET_PROMPT") &&
      contentSrc.includes("autoCaptionTriggeredRoom") &&
      contentSrc.includes("ensureMeetCaptionsEnabled({ allowIdle: true })") &&
      contentSrc.includes("persistMeetPromptSubject") &&
      !contentSrc.includes("prompt-btn-dashboard") &&
      /<button[^>]*id="jotdown-caption-hint"/.test(contentSrc) &&
      contentSrc.includes("startLocalTabAudioCapture"),
    "content.js missing single-modal Workflow 1 & 2, idle auto-caption, clickable Whisper button, or direct tab audio capture",
  );
  assert(
    bgSrc.includes("MEET_CALL_STATUS") &&
      bgSrc.includes("extractMeetRoomCodeFromUrl") &&
      bgSrc.includes("SAVE_LOCAL_SLIDE_AUDIO") &&
      /UPDATE_ACTIVE_CAPTURE_SUBJECT[\s\S]*?lecture\.title = cleanLectureTitle\("", subject\);/.test(bgSrc),
    "background.js missing Meet badge, room-exit redirect, local slide audio save, or unconditional lecture.title subject rename",
  );
});

test("Shared Space WebRTC P2P engine enforces privacy-first scope and real pairing/transfer wiring", () => {
  const peerSrc = fs.readFileSync(
    path.join(ROOT, "src/p2p/sharedSpacePeer.ts"),
    "utf8",
  );
  const sharedUiSrc = fs.readFileSync(
    path.join(ROOT, "src/components/SharedSpace.tsx"),
    "utf8",
  );
  assert(
    peerSrc.includes("SharedSpacePeerManager") &&
      peerSrc.includes("LECTURE_CHUNK_START") &&
      peerSrc.includes("LECTURE_CHUNK_END") &&
      peerSrc.includes('personal: scope === "full" ? slide.personal || "" : ""') &&
      peerSrc.includes("UNPOLISHED_PLACEHOLDER_HTML"),
    "sharedSpacePeer.ts must implement chunked WebRTC transfer and strip personal/polished notes in raw scope",
  );
  assert(
    sharedUiSrc.includes("SharedSpacePeerManager") &&
      sharedUiSrc.includes("connectToCode") &&
      sharedUiSrc.includes("onReceiveLecture") &&
      !sharedUiSrc.includes("BIO 4826"),
    "SharedSpace.tsx must use live WebRTC peer manager with no hardcoded BIO 4826 mock",
  );
});

console.log(`\nSummary: ${passed} passed, ${failed} failed.\n`);
if (failed > 0) process.exit(1);
