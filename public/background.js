// JotDown Extension - Background Service Worker (Manifest V3)
importScripts("db.js");

const DEFAULT_STATE = {
  isCapturing: false,
  isPaused: false,
  capturingTabId: null,
  capturedMeetRoomCode: "",
  activeLectureId: null,
  activeSlideId: null,
  lastCompletedLectureId: null,
  slideCount: 0,
  wordCount: 0,
  subject: "Computer science",
  whisperMode: "auto",
  audioFallbackActive: false,
};

const COMMON_SHORT_WORDS = new Set([
  "a", "i", "am", "an", "as", "at", "be", "by", "do", "go", "he", "if", "in", "is", "it",
  "me", "my", "no", "of", "on", "or", "so", "to", "up", "us", "we",
  "all", "and", "any", "are", "but", "can", "did", "for", "get", "got", "had", "has", "her",
  "him", "his", "how", "its", "let", "may", "new", "not", "now", "off", "old", "one", "our",
  "out", "own", "put", "run", "say", "see", "set", "she", "ten", "the", "too", "two", "use",
  "was", "way", "who", "why", "yes", "yet", "you", "per", "sum", "bar", "sub", "sdg",
  "api", "app", "css", "sql", "ui", "ux", "ai", "ml", "db", "id",
]);

const KNOWN_GIBBERISH_PATTERNS = [
  /\bin\s+de\b/i,
  /\bel\s+(?:cupras|papa)\b/i,
  /\b(?:dimpune|opposel|jpunited|cupras|playmason|topus|liberta|parentitas|champrenade)\b/i,
  /\b(?:voila\s+on|reindeer\s+effectiv|short\s+door|upper\s+tower|mailing\s+female)\b/i,
  /\byo\s+yino\b/i,
  /\bso\?\s*so\?/i,
  /\bpor\./i,
];

function evaluateCaptionQuality(text) {
  const cleaned = (text || "").replace(/\s+/g, " ").trim();
  if (!cleaned) return { isGibberish: true, score: 1, reason: "empty" };

  const words = cleaned.split(/\s+/).filter(Boolean);
  if (words.length < 4) {
    if (KNOWN_GIBBERISH_PATTERNS.some((p) => p.test(cleaned))) {
      return { isGibberish: true, score: 0.75, reason: "asr-artifact" };
    }
    const punctCount = (cleaned.match(/[.!?]/g) || []).length;
    if (words.length >= 2 && punctCount >= words.length) {
      return { isGibberish: true, score: 0.65, reason: "fragmented-short" };
    }
    return { isGibberish: false, score: 0.1, reason: "short" };
  }

  let score = 0;
  const reasons = [];

  let patternHits = 0;
  for (const pat of KNOWN_GIBBERISH_PATTERNS) {
    if (pat.test(cleaned)) patternHits++;
  }
  if (patternHits > 0) {
    score += Math.min(0.65, patternHits * 0.45);
    reasons.push("asr-artifact");
  }

  const sentences = cleaned
    .split(/[.!?]+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  if (sentences.length >= 3) {
    const avgWords = words.length / sentences.length;
    if (avgWords <= 3.6) {
      score += 0.55;
      reasons.push("micro-sentences");
    } else if (avgWords <= 4.6 && sentences.length >= 5) {
      score += 0.35;
      reasons.push("choppy-sentences");
    }
  }

  const uncertainMarks = (cleaned.match(/[?!]/g) || []).length;
  const uncertainRatio = uncertainMarks / words.length;
  if (words.length >= 6 && uncertainRatio >= 0.14) {
    score += 0.35;
    reasons.push("excessive-question-marks");
  } else if (words.length >= 8 && uncertainRatio >= 0.09) {
    score += 0.2;
    reasons.push("elevated-question-marks");
  }

  let brokenShort = 0;
  for (const rawWord of words) {
    const w = rawWord.toLowerCase().replace(/^[^a-z]+|[^a-z]+$/g, "");
    if (w && w.length <= 3 && !COMMON_SHORT_WORDS.has(w)) brokenShort++;
  }
  if (words.length >= 6 && brokenShort / words.length >= 0.22) {
    score += 0.35;
    reasons.push("broken-syllables");
  }

  let weirdCaps = 0;
  for (let i = 1; i < words.length; i++) {
    if (/[.!?]$/.test(words[i - 1])) continue;
    const w = words[i].replace(/^[^A-Za-z]+|[^A-Za-z]+$/g, "");
    if (
      w.length >= 3 &&
      /^[A-Z][a-z]+$/.test(w) &&
      !/^(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday|January|February|March|April|May|June|July|August|September|October|November|December|Google|Meet|Flutter|React|Python|Java|English|Filipino|Tagalog|Group|Step|Slide|Table|Data|Analysis|University|Microsoft|GitHub|Firebase|Supabase)$/i.test(
        w,
      )
    ) {
      weirdCaps++;
    }
  }
  if (weirdCaps >= 2 && words.length <= 28) {
    score += 0.25;
    reasons.push("mid-sentence-caps");
  }

  const finalScore = Math.min(1, score);
  return {
    isGibberish: finalScore >= 0.5,
    score: finalScore,
    reason: reasons.join(",") || "clean",
  };
}

async function sendOffscreenMessage(payload, retries = 3) {
  for (let i = 0; i < retries; i++) {
    try {
      const res = await chrome.runtime.sendMessage(payload);
      if (res) return res;
    } catch {
      // Offscreen document may still be booting
    }
    if (i < retries - 1) {
      await new Promise((r) => setTimeout(r, 180));
    }
  }
  return null;
}

async function hasOffscreenDocument() {
  if ("offscreen" in chrome && typeof chrome.offscreen?.hasDocument === "function") {
    return await chrome.offscreen.hasDocument();
  }
  if ("clients" in self && typeof clients.matchAll === "function") {
    const matched = await clients.matchAll();
    return matched.some((c) => c.url.includes("offscreen.html"));
  }
  return false;
}

async function ensureOffscreenDocument() {
  if (await hasOffscreenDocument()) return;
  if (!chrome.offscreen?.createDocument) return;

  await chrome.offscreen.createDocument({
    url: "offscreen.html",
    reasons: [
      chrome.offscreen.Reason?.USER_MEDIA || "USER_MEDIA",
      chrome.offscreen.Reason?.AUDIO_PLAYBACK || "AUDIO_PLAYBACK",
    ],
    justification: "Record per-slide lecture audio and verify gibberish captions locally with Whisper",
  });
}

async function stopOffscreenDocument() {
  if (await hasOffscreenDocument()) {
    // Wait up to 1.5s for MediaRecorder to flush the final slide's Opus audio clip to IndexedDB
    await Promise.race([
      chrome.runtime.sendMessage({ action: "OFFSCREEN_STOP" }).catch(() => null),
      new Promise((r) => setTimeout(r, 1500)),
    ]);
    try {
      await chrome.offscreen.closeDocument();
    } catch {}
  }
  await chrome.storage.local.set({
    audioFallbackActive: false,
  });
  JotDownDB.broadcastSync("audio-fallback-stopped");
}

async function primeCaptureAudio(tabId, whisperMode) {
  const streamId = await chrome.tabCapture.getMediaStreamId({ targetTabId: tabId });
  if (!streamId) return;

  await ensureOffscreenDocument();
  const result = await sendOffscreenMessage({
    action: "OFFSCREEN_PRIME_STREAM",
    streamId,
    whisperMode,
  }, 5);
  if (result?.ok) {
    await chrome.storage.local.set({
      audioFallbackActive: true,
    });
  }
  return Boolean(result?.ok);
}

async function sendConfirmedCapture(tabId, subject) {
  const message = { action: "START_CONFIRMED_CAPTURE", subject, permissionConfirmed: true };
  try {
    const result = await chrome.tabs.sendMessage(tabId, message);
    if (result) return result;
  } catch {
    // A Meet tab opened before the extension loaded may need the content script.
  }
  await chrome.scripting.executeScript({ target: { tabId }, files: ["content.js"] });
  return chrome.tabs.sendMessage(tabId, message);
}

let captureStartPending = false;

async function startCaptureFromPopup(tabId, subject) {
  try {
    const { isCapturing, whisperMode = "auto" } = await chrome.storage.local.get(["isCapturing", "whisperMode"]);
    if (isCapturing) return { status: "busy" };

    const tab = await chrome.tabs.get(tabId);
    if (!tab.url || new URL(tab.url).hostname !== "meet.google.com") {
      throw new Error("The capture tab is no longer in Google Meet");
    }

    await chrome.storage.session.remove("failedCaptureTabId").catch(() => {});
    if (whisperMode !== "off") {
      // Captions still work when Chrome cannot provide a tab audio stream.
      await primeCaptureAudio(tabId, whisperMode).catch(() => {});
    }

    const result = await sendConfirmedCapture(tabId, subject);
    if (result?.status !== "started") throw new Error(result?.error || "Capture did not start");
    return result;
  } catch (error) {
    const { isCapturing } = await chrome.storage.local.get("isCapturing").catch(() => ({}));
    if (!isCapturing) {
      await stopOffscreenDocument().catch(() => {});
      await chrome.storage.session.set({ failedCaptureTabId: tabId }).catch(() => {});
    }
    return { status: "error", error: String(error) };
  }
}

// Sequential IndexedDB write queue to prevent read-modify-write races
let writeQueue = Promise.resolve();
function enqueueDbWrite(task) {
  const next = writeQueue.then(task, task);
  writeQueue = next.catch(() => {});
  return next;
}

function cleanLectureTitle(rawTitle, subject) {
  const cleaned = (rawTitle || "")
    .replace(/^Meet\s*[-–—]\s*/i, "")
    .replace(/\s*[-–—]\s*Google Meet$/i, "")
    .replace(/\s*[-–—]\s*Google Slides$/i, "")
    .trim();
  if (cleaned && cleaned.toLowerCase() !== "google meet" && !/^[a-z]{3}-[a-z]{4}-[a-z]{3}$/i.test(cleaned)) {
    return cleaned;
  }
  const label = (subject || "").trim();
  return label ? `${label} Lecture` : "Live Lecture Capture";
}

function inferSubjectId(subject) {
  const s = (subject || "").toLowerCase();
  if (s.includes("hci") || s.includes("321") || s.includes("usability") || s.includes("human")) {
    return "it321";
  }
  if (s.includes("db") || s.includes("311") || s.includes("sql") || s.includes("database")) {
    return "cs311";
  }
  return "it314";
}

function getSlideQuickNotes(slide) {
  return slide.quickNotes ?? (slide.quickNote ? [{ ...slide.quickNote, id: "legacy-quick-note" }] : []);
}

function parseTimeToSec(timeStr) {
  if (!timeStr || typeof timeStr !== "string") return 0;
  const parts = timeStr.split(":").map((n) => Number(n) || 0);
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return parts[0] || 0;
}

function splitCaptionSentences(text) {
  const cleaned = (text || "").replace(/\s+/g, " ").trim();
  if (!cleaned) return [];
  const parts = cleaned.split(/(?<=[.!?])\s+/).filter(Boolean);
  return parts.length > 1 ? parts : [cleaned];
}

const WHISPER_SILENCE_HALLUCINATION_RE =
  /^(?:you(?:\s+you)*|thank\s+you(?:\s+very\s+much|\s+so\s+much|\s+for\s+watching)?|thanks(?:\s+for\s+watching)?|please\s+subscribe|subtitles?\s+by[\s\S]*|amara\s+org[\s\S]*|bye(?:\s+bye)*|okay|ok|oh|uh|um|ah|hmm|mm|yeah|yes|no|so|the)$/i;

function normalizeCaptionWords(text) {
  return (text || "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter(Boolean);
}

function isWhisperHallucination(raw) {
  const cleaned = (raw || "")
    .replace(/\[(?:BLANK_AUDIO|MUSIC|APPLAUSE|LAUGHTER|INAUDIBLE|SILENCE)\]/gi, " ")
    .replace(/\((?:music|applause|laughter|silence|inaudible|speaking[^)]*)\)/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned || cleaned.length < 3 || /^[.\s,?!…\-–—]+$/.test(cleaned)) return true;
  const norm = normalizeCaptionWords(cleaned).join(" ");
  if (!norm || norm.length < 2) return true;
  if (WHISPER_SILENCE_HALLUCINATION_RE.test(norm)) return true;
  const words = norm.split(" ").filter(Boolean);
  if (words.length >= 4 && new Set(words).size / words.length < 0.25) return true;
  return false;
}

function captionTokens(text) {
  return Array.from(text.matchAll(/[\p{L}\p{M}\p{N}]+(?:['’][\p{L}\p{M}]+)*/gu), (match) => ({
    word: match[0],
    key: match[0].normalize("NFC").toLowerCase().replace(/’/g, "'"),
    offset: match.index,
  }));
}

function captionContext(tokens, index) {
  return [tokens[index - 2].key, tokens[index - 1].key, tokens[index + 1].key, tokens[index + 2].key].join(" ");
}

function isSupportedCaptionCorrection(original, candidate) {
  if (original === candidate || Math.min(original.length, candidate.length) < 4) return false;
  if (!/^\p{L}+$/u.test(original) || !/^\p{L}+$/u.test(candidate)) return false;

  const [shorter, longer] = original.length <= candidate.length ? [original, candidate] : [candidate, original];
  if (longer.length - shorter.length > 1) return false;
  let firstDifference = 0;
  while (firstDifference < shorter.length && shorter[firstDifference] === longer[firstDifference]) {
    firstDifference++;
  }
  if (shorter.length === longer.length) {
    return shorter.slice(firstDifference + 1) === longer.slice(firstDifference + 1);
  }
  return shorter.slice(firstDifference) === longer.slice(firstDifference + 1);
}

function compareMeetCaptions(rawCaptions, whisperText) {
  const whisperTokens = captionTokens(whisperText);
  const whisperContexts = new Map();
  for (let i = 2; i < whisperTokens.length - 2; i++) {
    const context = captionContext(whisperTokens, i);
    whisperContexts.set(context, whisperContexts.has(context) ? null : whisperTokens[i]);
  }
  const captionRows = rawCaptions.map((caption) => captionTokens(caption.text));
  const meetContexts = new Map();
  for (const tokens of captionRows) {
    for (let i = 2; i < tokens.length - 2; i++) {
      const context = captionContext(tokens, i);
      meetContexts.set(context, (meetContexts.get(context) || 0) + 1);
    }
  }

  return rawCaptions.map((caption, row) => {
    const tokens = captionRows[row];
    let corrected = caption.text;
    for (let i = tokens.length - 3; i >= 2; i--) {
      const original = tokens[i];
      const context = captionContext(tokens, i);
      const candidate = whisperContexts.get(context);
      if (!candidate || meetContexts.get(context) !== 1 || !isSupportedCaptionCorrection(original.key, candidate.key)) continue;
      // Leave capitalized names and acronyms as captured.
      if (original.word !== original.key || candidate.word !== candidate.key) continue;
      corrected = corrected.slice(0, original.offset) + candidate.word + corrected.slice(original.offset + original.word.length);
    }
    const { correctedText: _oldCorrection, ...raw } = caption;
    return corrected === raw.text ? raw : { ...raw, correctedText: corrected };
  });
}

function toggleMeetBackgroundKeepAlive(tabId, enabled) {
  if (!tabId || !chrome.scripting?.executeScript) return;
  chrome.scripting
    .executeScript({
      target: { tabId },
      world: "MAIN",
      args: [Boolean(enabled)],
      func: (isActive) => {
        window.__JOTDOWN_KEEPALIVE__ = isActive;
        if (window.__JOTDOWN_RAF_PATCHED__) return;
        window.__JOTDOWN_RAF_PATCHED__ = true;
        const origRAF = window.requestAnimationFrame.bind(window);
        const origCAF = window.cancelAnimationFrame.bind(window);
        const timerIds = new Map();
        let fakeId = 900000000;

        window.requestAnimationFrame = function (cb) {
          if (window.__JOTDOWN_KEEPALIVE__ && document.hidden) {
            const id = ++fakeId;
            const tid = window.setTimeout(() => {
              timerIds.delete(id);
              try {
                cb(performance.now());
              } catch {}
            }, 60);
            timerIds.set(id, tid);
            return id;
          }
          return origRAF(cb);
        };

        window.cancelAnimationFrame = function (id) {
          if (timerIds.has(id)) {
            window.clearTimeout(timerIds.get(id));
            timerIds.delete(id);
            return;
          }
          return origCAF(id);
        };
      },
    })
    .catch(() => {});
}

function countLectureWords(lecture) {
  if (!lecture || !Array.isArray(lecture.slides)) return 0;
  let total = 0;
  for (const slide of lecture.slides) {
    if (!Array.isArray(slide.transcript)) continue;
    for (const seg of slide.transcript) {
      const words = (seg.text || "").trim().split(/\s+/).filter(Boolean);
      total += words.length;
    }
  }
  return total;
}

function extractMeetRoomCodeFromUrl(urlStr) {
  try {
    const u = new URL(urlStr || "");
    if (u.hostname !== "meet.google.com") return "";
    const seg = (u.pathname || "").replace(/^\/+/, "").split("/")[0] || "";
    return /^[a-z]{3}-[a-z]{4}-[a-z]{3}$/i.test(seg) || /^jot-test/i.test(seg) ? seg.toLowerCase() : "";
  } catch {
    return "";
  }
}

function formatDurationFromStart(startTime) {
  const totalSec = startTime ? Math.max(0, Math.floor((Date.now() - startTime) / 1000)) : 0;
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (hrs > 0) {
    return `${String(hrs).padStart(2, "0")}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

chrome.runtime.onInstalled.addListener(() => {
  chrome.storage.local.get(Object.keys(DEFAULT_STATE), (existing) => {
    chrome.storage.local.set({
      ...DEFAULT_STATE,
      ...existing,
      whisperMode: "auto",
      isCapturing: false,
      isPaused: false,
      capturingTabId: null,
      capturedMeetRoomCode: "",
      activeLectureId: null,
      activeSlideId: null,
    });
  });
});

async function openOrFocusDashboard(afterCapture = false, lectureId = null) {
  const baseUrl = chrome.runtime.getURL("index.html");
  let targetUrl = baseUrl;
  if (afterCapture) {
    const params = new URLSearchParams({ captured: "1" });
    if (lectureId) params.set("lectureId", lectureId);
    targetUrl = `${baseUrl}?${params.toString()}`;
  }

  const tabs = await chrome.tabs.query({});
  const existing = tabs.find((tab) => tab.url && tab.url.startsWith(baseUrl));

  if (existing && existing.id !== undefined) {
    // Keep existing dashboard tab alive (no URL reload!) so the Local AI Web Worker stays hot in GPU memory
    await chrome.tabs.update(existing.id, { active: true });
    if (existing.windowId !== undefined) {
      await chrome.windows.update(existing.windowId, { focused: true });
    }
    if (afterCapture) {
      chrome.tabs
        .sendMessage(existing.id, { action: "OPEN_CAPTURED_LECTURE", lectureId })
        .catch(() => {});
    }
    return;
  }

  await chrome.tabs.create({ url: targetUrl });
}

async function showCaptureStopConfirmation(lectureId) {
  const state = await chrome.storage.local.get(["isCapturing", "activeLectureId", "capturingTabId"]);
  if (!state.isCapturing || !lectureId || lectureId !== state.activeLectureId || typeof state.capturingTabId !== "number") {
    return { status: "inactive" };
  }
  const tabId = state.capturingTabId;
  const result = await chrome.tabs.sendMessage(tabId, { action: "SHOW_STOP_CAPTURE_CONFIRMATION", lectureId });
  if (result?.status !== "shown") return { status: "inactive" };
  const tab = await chrome.tabs.update(tabId, { active: true });
  if (typeof tab?.windowId === "number") await chrome.windows.update(tab.windowId, { focused: true });
  return result;
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.action === "START_CAPTURE_FROM_POPUP") {
    const popupUrl = chrome.runtime.getURL("popup.html");
    if (
      !sender.url ||
      !sender.url.startsWith(popupUrl) ||
      message.permissionConfirmed !== true ||
      !Number.isInteger(message.tabId)
    ) {
      sendResponse({ status: "permission_required" });
      return false;
    }
    if (captureStartPending) {
      sendResponse({ status: "busy" });
      return false;
    }
    captureStartPending = true;
    startCaptureFromPopup(message.tabId, message.subject)
      .then(sendResponse)
      .finally(() => { captureStartPending = false; });
    return true;
  }

  if (message.action === "REQUEST_STOP_CAPTURE" && sender.url === chrome.runtime.getURL("popup.html")) {
    showCaptureStopConfirmation(message.lectureId)
      .then(sendResponse)
      .catch(() => sendResponse({ status: "error" }));
    return true;
  }

  if (message.action === "UPDATE_ACTIVE_CAPTURE_SUBJECT" && sender.url === chrome.runtime.getURL("popup.html")) {
    const { lectureId } = message;
    const subject = typeof message.subject === "string" ? message.subject.trim() : "";
    enqueueDbWrite(async () => {
      const state = await chrome.storage.local.get(["isCapturing", "activeLectureId", "subject"]);
      if (!subject || !lectureId || !state.isCapturing || lectureId !== state.activeLectureId) return { status: "ignored" };
      const lecture = await JotDownDB.getLecture(lectureId);
      if (!lecture) return { status: "not-found" };

      lecture.title = cleanLectureTitle("", subject);
      lecture.subjectId = inferSubjectId(subject);
      await JotDownDB.putLecture(lecture);
      await chrome.storage.local.set({ subject });
      JotDownDB.broadcastSync("lecture-subject-updated");
      return { status: "saved" };
    })
      .then(sendResponse)
      .catch(() => sendResponse({ status: "error" }));
    return true;
  }

  if (message.action === "OPEN_POPUP_FROM_MEET") {
    const targetTabId = sender.tab?.id;
    (async () => {
      try {
        if (chrome.action?.openPopup) {
          const opts = sender.tab?.windowId ? { windowId: sender.tab.windowId } : undefined;
          await chrome.action.openPopup(opts);
          sendResponse({ opened: true });
          return;
        }
      } catch {
        // Chrome may reject openPopup if window lacks focus or policy restricts it
      }
      if (typeof targetTabId === "number" && chrome.action?.setBadgeText) {
        chrome.action.setBadgeBackgroundColor({ tabId: targetTabId, color: "#6d28d9" }).catch(() => {});
        chrome.action.setBadgeText({ tabId: targetTabId, text: "!" }).catch(() => {});
      }
      sendResponse({ opened: false });
    })();
    return true;
  }

  if (message.action === "MEET_CALL_STATUS") {
    const tabId = sender.tab?.id;
    if (typeof tabId === "number" && chrome.action?.setBadgeText) {
      if (message.state === "prompt") {
        chrome.action.setBadgeBackgroundColor({ tabId, color: "#6d28d9" }).catch(() => {});
        chrome.action.setBadgeText({ tabId, text: "!" }).catch(() => {});
        chrome.action.setTitle({ tabId, title: "JotDown — Click to capture this Google Meet lecture" }).catch(() => {});
      } else if (message.state === "capturing") {
        chrome.action.setBadgeBackgroundColor({ tabId, color: "#dc2626" }).catch(() => {});
        chrome.action.setBadgeText({ tabId, text: "REC" }).catch(() => {});
        chrome.action.setTitle({ tabId, title: "JotDown — Recording lecture" }).catch(() => {});
      } else {
        chrome.action.setBadgeText({ tabId, text: "" }).catch(() => {});
        chrome.action.setTitle({ tabId, title: "JotDown Lecture Capture" }).catch(() => {});
      }
    }
    sendResponse({ status: "ok" });
    return false;
  }

  if (message.action === "GET_TAB_ID") {
    sendResponse({ tabId: sender.tab?.id ?? null });
    return false;
  }

  if (message.action === "START_CAPTURE_SESSION") {
    const tabId = sender.tab?.id ?? null;
    const subject = (message.subject || "Computer science").trim() || "Computer science";
    const lectureId = `lecture-live-${Date.now()}`;
    const today = new Date().toISOString().slice(0, 10);
    const title = cleanLectureTitle(message.tabTitle || sender.tab?.title, subject);

    const newLecture = {
      id: lectureId,
      subjectId: inferSubjectId(subject),
      folderId: null, // Unfiled -> My Library > Recordings
      title,
      instructor: "Google Meet",
      date: today,
      duration: "00:00",
      slideCount: 0,
      slides: [],
    };

    enqueueDbWrite(async () => {
      const startTime = Date.now();
      const storedPrefs = await chrome.storage.local.get(["whisperMode", "aiModel", "isCapturing"]);
      if (storedPrefs.isCapturing) return { status: "busy" };
      const whisperMode = storedPrefs.whisperMode || "auto";
      const aiModel = storedPrefs.aiModel || "Qwen2.5-0.5B-Instruct";

      await JotDownDB.putLecture(newLecture);
      toggleMeetBackgroundKeepAlive(tabId, true);
      if (typeof tabId === "number" && chrome.action?.setBadgeText) {
        chrome.action.setBadgeBackgroundColor({ tabId, color: "#dc2626" }).catch(() => {});
        chrome.action.setBadgeText({ tabId, text: "REC" }).catch(() => {});
        chrome.action.setTitle({ tabId, title: "JotDown — Recording lecture" }).catch(() => {});
      }
      await chrome.storage.local.set({
        isCapturing: true,
        isPaused: false,
        capturingTabId: tabId,
        capturedMeetRoomCode: message.meetRoomCode || extractMeetRoomCodeFromUrl(sender.tab?.url) || "",
        activeLectureId: lectureId,
        activeSlideId: null,
        slideCount: 0,
        wordCount: 0,
        subject,
        startTime,
      });

      // Attach primed audio stream, or attempt to prime cleanly when capture started from the centered Meet modal
      let audioAttached = false;
      if (whisperMode !== "off") {
        let primed = (await hasOffscreenDocument()) && (await chrome.storage.local.get("audioFallbackActive")).audioFallbackActive;
        if (!primed && typeof tabId === "number") {
          primed = await primeCaptureAudio(tabId, whisperMode).catch(() => false);
        }
        if (primed) {
          const attached = await sendOffscreenMessage({
            action: "OFFSCREEN_ATTACH_SESSION",
            lectureId,
            lectureTitle: title,
            activeSlideId: null,
            whisperMode,
            aiModel,
          }).catch(() => null);
          audioAttached = Boolean(attached?.ok);
        }
      }

      JotDownDB.broadcastSync("session-started");
      return { status: "started", tabId, lectureId, whisperMode, audioFallbackActive: audioAttached };
    })
      .then((res) => sendResponse(res))
      .catch((err) => sendResponse({ status: "error", error: String(err) }));
    return true;
  }

  if (message.action === "CAPTURE_VISIBLE_TAB") {
    const tab = sender.tab;
    if (!tab || !tab.active || tab.windowId === undefined) {
      sendResponse({ dataUrl: null, reason: "tab-not-active" });
      return false;
    }
    chrome.tabs.captureVisibleTab(tab.windowId, { format: "jpeg", quality: 75 }, (dataUrl) => {
      if (chrome.runtime.lastError || !dataUrl) {
        sendResponse({ dataUrl: null, reason: chrome.runtime.lastError?.message || "failed" });
        return;
      }
      sendResponse({ dataUrl });
    });
    return true;
  }

  if (message.action === "IS_CAPTURE_POPUP_OPEN") {
    if (!chrome.runtime.getContexts) {
      sendResponse({ open: false });
      return false;
    }
    chrome.runtime.getContexts({
      contextTypes: ["POPUP"],
      documentUrls: [chrome.runtime.getURL("popup.html")],
    })
      .then((contexts) => sendResponse({ open: contexts.length > 0 }))
      .catch(() => sendResponse({ open: false }));
    return true;
  }

  if (message.action === "GET_CAPTURE_PREVIEW") {
    const tabId = sender.tab?.id;
    const { lectureId, index, includeBookmarks } = message;
    (async () => {
      const state = await chrome.storage.local.get(["isCapturing", "activeLectureId", "capturingTabId"]);
      if (tabId == null || !state.isCapturing || tabId !== state.capturingTabId || lectureId !== state.activeLectureId) {
        return { status: "inactive" };
      }

      const lecture = await JotDownDB.getLecture(lectureId);
      const slides = lecture?.slides || [];
      const total = slides.length;
      const selected = Number.isInteger(index) ? Math.min(Math.max(index, 0), total - 1) : total - 1;
      const slide = slides[selected];
      const bookmarks = slide && includeBookmarks
        ? (await JotDownDB.getSlideBookmarks(lectureId, slide.id))
            .sort((a, b) => parseTimeToSec(b.timestamp) - parseTimeToSec(a.timestamp))
            .map(({ id, note }) => ({ id, text: note || "" }))
        : undefined;
      return {
        status: "ok",
        total,
        index: selected,
        slide: slide && {
          id: slide.id,
          number: slide.number,
          time: slide.time,
          imageDataUrl: slide.imageDataUrl,
          captions: (slide.transcript || []).map((segment) => segment.correctedText || segment.text).filter(Boolean).join("\n\n"),
          polished: slide.polished !== slide.originalPolished ? slide.polished : "",
          quickNotes: getSlideQuickNotes(slide),
          bookmarks,
        },
      };
    })()
      .then(sendResponse)
      .catch(() => sendResponse({ status: "error" }));
    return true;
  }

  if (message.action === "CAPTURE_SLIDE") {
    const { lectureId, imageDataUrl, time, title } = message;
    if (!lectureId) {
      sendResponse({ status: "ignored" });
      return false;
    }

    enqueueDbWrite(async () => {
      const lecture = await JotDownDB.getLecture(lectureId);
      if (!lecture) return { status: "not-found" };

      // If an early caption created a placeholder Slide 1 without an image, OR if a second 00:00 snapshot
      // races right after initial Slide 1 (before any captions arrived), update Slide 1 in place.
      const firstSlide = lecture.slides[0];
      const isInitialDuplicateRace =
        lecture.slides.length === 1 &&
        firstSlide &&
        imageDataUrl &&
        (!firstSlide.imageDataUrl ||
          (parseTimeToSec(firstSlide.time) <= 2 &&
            parseTimeToSec(time) <= 2 &&
            (!firstSlide.transcript || firstSlide.transcript.length === 0)));

      if (isInitialDuplicateRace) {
        firstSlide.imageDataUrl = imageDataUrl;
        if (time) firstSlide.time = time;
        if (title) firstSlide.title = title;
        await JotDownDB.putLecture(lecture);
        await chrome.storage.local.set({
          slideCount: lecture.slides.length,
          activeSlideId: firstSlide.id,
          lastSyncAt: Date.now(),
        });
        JotDownDB.broadcastSync("slide-captured");
        chrome.runtime
          .sendMessage({ action: "OFFSCREEN_UPDATE_SLIDE", slideId: firstSlide.id })
          .catch(() => {});
        return { status: "saved", slideId: firstSlide.id, slideNumber: 1 };
      }

      const slideNumber = lecture.slides.length + 1;
      const slideId = `${lectureId}-s${slideNumber}`;
      const placeholderPolished = `<p>Raw captions captured for Slide ${slideNumber}. Click <strong>Re-polish with Local AI</strong> to organize into structured notes.</p>`;

      const newSlide = {
        id: slideId,
        number: slideNumber,
        title: title || `Slide ${slideNumber}`,
        time: time || "00:00",
        kicker: "Live capture",
        points: [],
        transcript: [],
        polished: placeholderPolished,
        originalPolished: placeholderPolished,
        personal: "",
        theme: "violet",
        imageDataUrl: imageDataUrl || undefined,
      };

      lecture.slides.push(newSlide);
      lecture.slideCount = lecture.slides.length;
      if (time) lecture.duration = time;

      await JotDownDB.putLecture(lecture);
      await chrome.storage.local.set({
        slideCount: lecture.slideCount,
        activeSlideId: slideId,
        lastSyncAt: Date.now(),
      });
      JotDownDB.broadcastSync("slide-captured");
      chrome.runtime.sendMessage({ action: "OFFSCREEN_UPDATE_SLIDE", slideId }).catch(() => {});
      return { status: "saved", slideId, slideNumber };
    })
      .then((res) => sendResponse(res))
      .catch((err) => sendResponse({ status: "error", error: String(err) }));
    return true;
  }

  if (message.action === "CAPTURE_CAPTION") {
    const { lectureId, slideId, segment } = message;
    if (!lectureId || !segment || !segment.text) {
      sendResponse({ status: "ignored" });
      return false;
    }

    enqueueDbWrite(async () => {
      const lecture = await JotDownDB.getLecture(lectureId);
      if (!lecture) return { status: "not-found" };

      // Ensure at least Slide 1 exists so no caption is ever dropped
      if (lecture.slides.length === 0) {
        const firstSlideId = `${lectureId}-s1`;
        const placeholder = `<p>Raw captions captured for Slide 1. Click <strong>Re-polish with Local AI</strong> to organize into structured notes.</p>`;
        lecture.slides.push({
          id: firstSlideId,
          number: 1,
          title: "Slide 1",
          time: segment.time || "00:00",
          kicker: "Live capture",
          points: [],
          transcript: [],
          polished: placeholder,
          originalPolished: placeholder,
          personal: "",
          theme: "violet",
        });
        lecture.slideCount = 1;
      }

      const targetIdx =
        slideId
          ? lecture.slides.findIndex((s) => s.id === slideId)
          : lecture.slides.length - 1;
      const resolvedIdx = targetIdx >= 0 ? targetIdx : lecture.slides.length - 1;
      const targetSlide = lecture.slides[resolvedIdx];

      const existingIdx = targetSlide.transcript.findIndex((t) => t.id === segment.id);
      if (existingIdx >= 0) {
        const existing = targetSlide.transcript[existingIdx];
        let nextText =
          typeof existing._splitOffset === "number" && segment.text.length > existing._splitOffset
            ? segment.text.slice(existing._splitOffset).replace(/^[\s.,;:!?–—-]+/, "").trim() || existing.text
            : segment.text;
        // Protect against catastrophic overwrite while allowing normal Meet interim->final word refinements
        if (nextText.length < (existing.text || "").length * 0.5 && !existing.text.endsWith(nextText)) {
          nextText = existing.text;
        }
        targetSlide.transcript[existingIdx] = {
          ...existing,
          speaker: segment.speaker || existing.speaker,
          avatarUrl: segment.avatarUrl || existing.avatarUrl || null,
          text: nextText,
          correctedText: nextText === existing.text ? existing.correctedText : undefined,
        };
        if (nextText !== existing.text) targetSlide.whisperCompared = false;
      } else {
        targetSlide.whisperCompared = false;
        // Safety fallback: if a delayed multi-sentence caption batch arrived after intermediate slides
        // had 0 captions (e.g., browser background throttling), distribute sentences proportionally
        // across the empty slides + targetSlide using each slide's active duration.
        let firstEmptyIdx = resolvedIdx;
        while (
          firstEmptyIdx > 0 &&
          Array.isArray(lecture.slides[firstEmptyIdx - 1].transcript) &&
          lecture.slides[firstEmptyIdx - 1].transcript.length === 0
        ) {
          firstEmptyIdx--;
        }

        const sentences = splitCaptionSentences(segment.text);
        const spanSlides = lecture.slides.slice(firstEmptyIdx, resolvedIdx + 1);
        const shouldDistribute =
          spanSlides.length >= 2 &&
          sentences.length >= 2 &&
          segment.text.length >= 120 &&
          targetSlide.transcript.length === 0;

        if (shouldDistribute) {
          const endSec = Math.max(
            parseTimeToSec(segment.time),
            parseTimeToSec(targetSlide.time) + 5,
          );
          const weights = spanSlides.map((s, idx) => {
            const startS = parseTimeToSec(s.time);
            const nextS =
              idx < spanSlides.length - 1
                ? parseTimeToSec(spanSlides[idx + 1].time)
                : endSec;
            return Math.max(4, nextS - startS);
          });
          const totalWeight = weights.reduce((a, b) => a + b, 0) || spanSlides.length;

          let cursor = 0;
          let distributedCharLen = 0;
          spanSlides.forEach((s, idx) => {
            const isLast = idx === spanSlides.length - 1;
            const remainingSlides = spanSlides.length - idx;
            const remainingSentences = sentences.length - cursor;
            if (remainingSentences <= 0) return;

            let take = isLast
              ? remainingSentences
              : Math.max(1, Math.round((weights[idx] / totalWeight) * sentences.length));
            if (remainingSentences > remainingSlides) {
              take = Math.min(take, remainingSentences - (remainingSlides - 1));
            } else {
              take = 1;
            }

            const chunkText = sentences.slice(cursor, cursor + take).join(" ").trim();
            cursor += take;
            if (chunkText) {
              if (isLast) {
                s.transcript.push({
                  id: segment.id,
                  time: s.time || segment.time || "00:00",
                  speaker: segment.speaker || "Speaker",
                  avatarUrl: segment.avatarUrl || null,
                  text: chunkText,
                  _splitOffset: distributedCharLen,
                });
              } else {
                s.transcript.push({
                  id: `${segment.id}-p${idx + 1}`,
                  time: s.time || segment.time || "00:00",
                  speaker: segment.speaker || "Speaker",
                  avatarUrl: segment.avatarUrl || null,
                  text: chunkText,
                });
                distributedCharLen += chunkText.length + 1;
              }
            }
          });
        } else {
          // Deduplicate against recent segment if identical or extending text
          const lastSeg = targetSlide.transcript[targetSlide.transcript.length - 1];
          if (
            lastSeg &&
            lastSeg.speaker === (segment.speaker || "Speaker") &&
            (lastSeg.text === segment.text ||
              lastSeg.text.endsWith(segment.text) ||
              segment.text.startsWith(lastSeg.text))
          ) {
            if (segment.text.length > lastSeg.text.length) {
              lastSeg.text = segment.text;
              delete lastSeg.correctedText;
            }
            if (segment.avatarUrl && !lastSeg.avatarUrl) {
              lastSeg.avatarUrl = segment.avatarUrl;
            }
          } else {
            const segTime =
              parseTimeToSec(segment.time) >= parseTimeToSec(targetSlide.time)
                ? segment.time || targetSlide.time || "00:00"
                : targetSlide.time || segment.time || "00:00";
            targetSlide.transcript.push({
              id: segment.id,
              time: segTime,
              speaker: segment.speaker || "Speaker",
              avatarUrl: segment.avatarUrl || null,
              text: segment.text,
            });
          }
        }
      }

      if (
        lecture.instructor === "Google Meet" &&
        segment.speaker &&
        segment.speaker !== "Speaker" &&
        segment.speaker.toLowerCase() !== "you"
      ) {
        lecture.instructor = segment.speaker;
      }

      if (segment.time && parseTimeToSec(segment.time) >= parseTimeToSec(lecture.duration)) {
        lecture.duration = segment.time;
      }
      const wordCount = countLectureWords(lecture);

      await JotDownDB.putLecture(lecture);
      await chrome.storage.local.set({
        wordCount,
        slideCount: lecture.slideCount,
        lastSyncAt: Date.now(),
      });
      JotDownDB.broadcastSync("caption-captured");
      return { status: "saved", wordCount };
    })
      .then((res) => sendResponse(res))
      .catch((err) => sendResponse({ status: "error", error: String(err) }));
    return true;
  }

  if (message.action === "UPDATE_SLIDE_FIELDS") {
    const { lectureId, slideId, fields } = message;
    if (!lectureId || !slideId || !fields) {
      sendResponse({ status: "ignored" });
      return false;
    }

    enqueueDbWrite(async () => {
      const lecture = await JotDownDB.getLecture(lectureId);
      if (!lecture) return { status: "not-found" };
      const target = lecture.slides.find((s) => s.id === slideId);
      if (!target) return { status: "slide-not-found" };

      if (typeof fields.polished === "string") target.polished = fields.polished;
      if (typeof fields.personal === "string") target.personal = fields.personal;
      if (typeof fields.title === "string") target.title = fields.title;
      if (Array.isArray(fields.transcript)) target.transcript = fields.transcript;

      await JotDownDB.putLecture(lecture);
      await chrome.storage.local.set({ lastSyncAt: Date.now() });
      JotDownDB.broadcastSync("slide-fields-updated");
      return { status: "saved" };
    })
      .then((res) => sendResponse(res))
      .catch((err) => sendResponse({ status: "error", error: String(err) }));
    return true;
  }

  if (message.action === "UPDATE_SLIDE_QUICK_NOTE") {
    const { lectureId, slideId, noteId, text, time, create, remove } = message;
    if (!lectureId || !slideId || !noteId || (!remove && (typeof text !== "string" || !text.trim()))) {
      sendResponse({ status: "ignored" });
      return false;
    }

    enqueueDbWrite(async () => {
      const lecture = await JotDownDB.getLecture(lectureId);
      const slide = lecture?.slides.find((item) => item.id === slideId);
      if (!slide) return { status: "not-found" };

      const notes = [...getSlideQuickNotes(slide)];
      const index = notes.findIndex((note) => note.id === noteId);
      if (index < 0 && (!create || remove)) return { status: "not-found" };
      if (remove) notes.splice(index, 1);
      else if (index >= 0) notes[index] = { ...notes[index], text };
      else notes.unshift({ id: noteId, text, time: time || slide.time || "00:00" });
      slide.quickNotes = notes;
      delete slide.quickNote;

      await JotDownDB.putLecture(lecture);
      await chrome.storage.local.set({ lastSyncAt: Date.now() });
      JotDownDB.broadcastSync("slide-quick-notes-updated");
      return { status: remove ? "deleted" : "saved" };
    })
      .then(sendResponse)
      .catch(() => sendResponse({ status: "error" }));
    return true;
  }

  if (message.action === "DELETE_CAPTURE_BOOKMARK") {
    const { lectureId, slideId, bookmarkId } = message;
    enqueueDbWrite(async () => {
      if (!lectureId || !slideId || !bookmarkId ||
          !await JotDownDB.deleteSlideBookmark(lectureId, slideId, bookmarkId)) return { status: "not-found" };
      await chrome.storage.local.set({ lastSyncAt: Date.now() });
      JotDownDB.broadcastSync("bookmark-deleted");
      return { status: "deleted" };
    })
      .then(sendResponse)
      .catch(() => sendResponse({ status: "error" }));
    return true;
  }

  if (message.action === "CAPTURE_BOOKMARK") {
    const { lectureId, slideId, slideNumber, time, note, bookmarkId, createIfMissing } = message;
    if (!lectureId) {
      sendResponse({ status: "ignored" });
      return false;
    }

    enqueueDbWrite(async () => {
      const lecture = await JotDownDB.getLecture(lectureId);
      if (!lecture || lecture.slides.length === 0) return { status: "not-found" };

      const targetSlide = slideId
        ? lecture.slides.find((slide) => slide.id === slideId)
        : slideNumber
          ? lecture.slides.find((slide) => slide.number === slideNumber)
          : lecture.slides.at(-1);
      if (!targetSlide) return { status: "not-found" };

      const lastSeg = (targetSlide.transcript || []).findLast(
        (segment) => !time || parseTimeToSec(segment.time) <= parseTimeToSec(time),
      );
      const timestamp = time || targetSlide.time || "00:00";
      const noteText = typeof note === "string" ? note : "";
      const bookmark = {
        id: bookmarkId || `b-${crypto.randomUUID()}`,
        lectureId: lecture.id,
        slideId: targetSlide.id,
        title: `${targetSlide.title} (${timestamp})`,
        category: "Questions",
        timestamp,
        excerpt: lastSeg?.text || "Bookmarked during live lecture capture.",
        note: bookmarkId ? noteText : noteText.trim(),
      };

      const saved = await JotDownDB.saveBookmarkNote(bookmark, !bookmarkId || createIfMissing === true);
      if (!saved) return { status: "not-found" };
      await chrome.storage.local.set({ lastSyncAt: Date.now() });
      JotDownDB.broadcastSync("bookmark-captured");
      return { status: "saved", bookmarkId: saved.id, bookmark: saved };
    })
      .then((res) => sendResponse(res))
      .catch((err) => sendResponse({ status: "error", error: String(err) }));
    return true;
  }

  if (message.action === "STOP_CAPTURE_SESSION") {
    const { lectureId, duration } = message;
    enqueueDbWrite(async () => {
      await stopOffscreenDocument();
      const stored = await chrome.storage.local.get(["activeLectureId", "capturingTabId"]);
      if (stored.capturingTabId) {
        toggleMeetBackgroundKeepAlive(stored.capturingTabId, false);
      if (typeof stored.capturingTabId === "number" && chrome.action?.setBadgeText) {
        chrome.action.setBadgeText({ tabId: stored.capturingTabId, text: "" }).catch(() => {});
        chrome.action.setTitle({ tabId: stored.capturingTabId, title: "JotDown Lecture Capture" }).catch(() => {});
      }
      }
      const finalId = lectureId || stored.activeLectureId || null;

      if (finalId) {
        const lecture = await JotDownDB.getLecture(finalId);
        if (lecture) {
          if (duration) lecture.duration = duration;
          lecture.slideCount = lecture.slides.length;
          await JotDownDB.putLecture(lecture);
        }
      }

      await chrome.storage.local.set({
        isCapturing: false,
        isPaused: false,
        capturingTabId: null,
        capturedMeetRoomCode: "",
        activeLectureId: null,
        activeSlideId: null,
        lastCompletedLectureId: finalId,
      });
      JotDownDB.broadcastSync("session-stopped");
      return { status: "stopped", lectureId: finalId };
    })
      .then((res) => sendResponse(res))
      .catch((err) => sendResponse({ status: "error", error: String(err) }));
    return true;
  }

  if (message.action === "OFFSCREEN_STATUS_UPDATE") {
    chrome.storage.local
      .set({
        audioFallbackActive: Boolean(message.audioFallbackActive),
        lastSyncAt: Date.now(),
      })
      .then(() => {
        JotDownDB.broadcastSync("whisper-status");
        sendResponse({ status: "ok" });
      })
      .catch(() => sendResponse({ status: "error" }));
    return true;
  }

  if (message.action === "TRANSCRIPTION_FAILURE") {
    chrome.storage.local.get(["isCapturing", "activeLectureId", "capturingTabId"]).then(async (state) => {
      if (!state.isCapturing || state.activeLectureId !== message.lectureId || !state.capturingTabId) return;
      if (message.issue === "audio") await chrome.storage.local.set({ audioFallbackActive: false });
      await chrome.tabs.sendMessage(state.capturingTabId, { action: "TRANSCRIPTION_FAILURE", issue: message.issue });
    }).catch(() => {});
    return false;
  }

  if (message.action === "SLIDE_AUDIO_SAVED") {
    chrome.storage.local
      .set({ lastSyncAt: Date.now() })
      .then(() => {
        JotDownDB.broadcastSync("slide-audio-saved");
        sendResponse({ status: "ok" });
      })
      .catch(() => sendResponse({ status: "error" }));
    return true;
  }

  if (message.action === "SAVE_LOCAL_SLIDE_AUDIO") {
    const { lectureId, slideId, dataUrl, mimeType, durationSec } = message;
    if (!lectureId || !slideId || typeof dataUrl !== "string" || !dataUrl.startsWith("data:")) {
      sendResponse({ status: "ignored" });
      return false;
    }
    enqueueDbWrite(async () => {
      const resp = await fetch(dataUrl);
      const blob = await resp.blob();
      if (!blob || blob.size === 0) return { status: "empty" };
      const resolvedMime = mimeType || blob.type || "audio/webm";
      const resolvedDur = Number(durationSec) || 0;
      await JotDownDB.saveSlideAudioBlob(slideId, lectureId, blob, resolvedMime, resolvedDur);
      const st = await chrome.storage.local.get(["whisperMode", "aiModel", "isCapturing", "activeLectureId"]);
      await chrome.storage.local.set({ lastSyncAt: Date.now() });
      JotDownDB.broadcastSync("slide-audio-saved");

      // Feed Workflow 1 slide audio into the exact same real-time sequential Whisper + AI Polish queue as Workflow 2
      const whisperMode = st.whisperMode || "auto";
      if (whisperMode !== "off" && whisperMode !== "post" && resolvedDur >= 2) {
        const lecture = await JotDownDB.getLecture(lectureId).catch(() => null);
        await ensureOffscreenDocument().catch(() => {});
        sendOffscreenMessage({
          action: "OFFSCREEN_ENQUEUE_SAVED_SLIDE",
          lectureId,
          slideId,
          durationSec: resolvedDur,
          whisperMode,
          aiModel: st.aiModel || "Qwen2.5-0.5B-Instruct",
          lectureTitle: lecture?.title || "",
        }).catch(() => {});
      }

      return { status: "saved" };
    })
      .then(sendResponse)
      .catch((err) => sendResponse({ status: "error", error: String(err) }));
    return true;
  }

  if (message.action === "SET_AUDIO_FALLBACK_STATE") {
    const active = Boolean(message.active);
    const tabId = sender.tab?.id;
    chrome.storage.local
      .set({ audioFallbackActive: active, lastSyncAt: Date.now() })
      .then(() => {
        if (active && typeof tabId === "number" && chrome.action?.setBadgeText) {
          chrome.action.setBadgeBackgroundColor({ tabId, color: "#dc2626" }).catch(() => {});
          chrome.action.setBadgeText({ tabId, text: "REC" }).catch(() => {});
        }
        JotDownDB.broadcastSync("whisper-status");
        sendResponse({ status: "ok", active });
      })
      .catch(() => sendResponse({ status: "error" }));
    return true;
  }

  if (message.action === "SET_WHISPER_MODE") {
    const mode =
      message.whisperMode === "live" ||
      message.whisperMode === "post" ||
      message.whisperMode === "off"
        ? message.whisperMode
        : "auto";
    chrome.storage.local.set({ whisperMode: mode }, () => sendResponse({ status: "ok", whisperMode: mode }));
    return true;
  }

  if (message.action === "SET_AI_MODEL") {
    const model =
      message.aiModel === "SmolLM2-360M-Instruct"
        ? "SmolLM2-360M-Instruct"
        : "Qwen2.5-0.5B-Instruct";
    chrome.storage.local.set({ aiModel: model }, () => sendResponse({ status: "ok", aiModel: model }));
    return true;
  }

  if (message.action === "APPLY_SLIDE_WHISPER_TRANSCRIPT") {
    const { lectureId, slideId, text } = message;
    if (!lectureId || !slideId || !text || !text.trim()) {
      sendResponse({ status: "ignored" });
      return false;
    }

    enqueueDbWrite(async () => {
      const cleanedWhisper = text.replace(/\s+/g, " ").trim();
      if (isWhisperHallucination(cleanedWhisper)) {
        return { status: "ignored-hallucination" };
      }

      const lecture = await JotDownDB.getLecture(lectureId);
      if (!lecture || lecture.slides.length === 0) return { status: "not-found" };

      const targetSlide = lecture.slides.find((s) => s.id === slideId);
      if (!targetSlide) return { status: "slide-not-found" };

      const rawCaptions = (targetSlide.transcript || []).filter(
        (segment) => segment.source !== "whisper-verified" && segment.source !== "whisper-fallback",
      );
      if (rawCaptions.length > 0) {
        targetSlide.transcript = compareMeetCaptions(rawCaptions, cleanedWhisper);
      } else if (!evaluateCaptionQuality(cleanedWhisper).isGibberish) {
        targetSlide.transcript = [{
          id: `whisper-slide-${slideId}`,
          time: targetSlide.time || "00:00",
          speaker: "Speaker (Audio)",
          text: cleanedWhisper,
          source: "whisper-fallback",
        }];
      }
      targetSlide.whisperCompared = true;

      const wordCount = countLectureWords(lecture);
      await JotDownDB.putLecture(lecture);
      await chrome.storage.local.set({
        wordCount,
        slideCount: lecture.slideCount,
        lastSyncAt: Date.now(),
      });
      JotDownDB.broadcastSync("whisper-slide-verified");
      return {
        status: "saved",
        wordCount,
        slideNumber: targetSlide.number,
        slideTitle: targetSlide.title,
        lectureTitle: lecture.title,
        transcript: targetSlide.transcript,
        rawTranscript: targetSlide.transcript.map((s) => `(${s.time}) ${s.correctedText || s.text}`).join("\n"),
      };
    })
      .then((res) => sendResponse(res))
      .catch((err) => sendResponse({ status: "error", error: String(err) }));
    return true;
  }

  if (message.action === "START_AUDIO_FALLBACK") {
    chrome.storage.local.get(
      [
        "isCapturing",
        "capturingTabId",
        "activeLectureId",
        "activeSlideId",
        "whisperMode",
        "aiModel",
        "audioFallbackActive",
      ],
      async (st) => {
        const targetTabId = message.tabId || st.capturingTabId || sender.tab?.id;
        if (!st.isCapturing || targetTabId !== st.capturingTabId || !st.activeLectureId) {
          sendResponse({ status: "error", error: "No active capture session or tab found" });
          return;
        }
        if (st.audioFallbackActive) {
          sendResponse({ status: "active" });
          return;
        }

        const resolvedMode = message.whisperMode || st.whisperMode || "auto";
        const lecture = await JotDownDB.getLecture(st.activeLectureId).catch(() => null);

        try {
          chrome.tabCapture.getMediaStreamId({ targetTabId }, async (streamId) => {
            if (chrome.runtime.lastError || !streamId) {
              const err = chrome.runtime.lastError?.message || "Failed to acquire media stream ID";
              console.warn("[Background] tabCapture.getMediaStreamId error:", err);
              sendResponse({ status: "error", error: err });
              return;
            }

            await ensureOffscreenDocument();
            const res = await sendOffscreenMessage(
              {
                action: "OFFSCREEN_START_CAPTURE",
                streamId,
                lectureId: st.activeLectureId,
                lectureTitle: lecture?.title || "",
                activeSlideId: st.activeSlideId,
                whisperMode: resolvedMode,
                aiModel: st.aiModel || "Qwen2.5-0.5B-Instruct",
              },
              5,
            );

            if (!res?.ok) {
              sendResponse({ status: "error" });
              return;
            }
            await chrome.storage.local.set({
              audioFallbackActive: true,
              lastSyncAt: Date.now(),
            });
            if (typeof targetTabId === "number" && chrome.action?.setBadgeText) {
              chrome.action.setBadgeBackgroundColor({ tabId: targetTabId, color: "#dc2626" }).catch(() => {});
              chrome.action.setBadgeText({ tabId: targetTabId, text: "REC" }).catch(() => {});
            }
            JotDownDB.broadcastSync("audio-fallback-started");
            sendResponse({ status: "active" });
          });
        } catch (err) {
          console.error("[Background] startAudioFallback failed:", err);
          sendResponse({ status: "error", error: String(err) });
        }
      }
    );
    return true;
  }

  if (message.action === "PAUSE_CAPTURE") {
    chrome.runtime.sendMessage({ action: "OFFSCREEN_PAUSE" }).catch(() => {});
    sendResponse({ status: "paused" });
    return false;
  }

  if (message.action === "RESUME_CAPTURE") {
    chrome.runtime.sendMessage({ action: "OFFSCREEN_RESUME" }).catch(() => {});
    sendResponse({ status: "resumed" });
    return false;
  }

  if (message.action === "OPEN_DASHBOARD") {
    const afterCapture = Boolean(message.afterCapture);
    const getTargetLectureId = async () => {
      if (message.lectureId) return message.lectureId;
      if (!afterCapture) return null;
      const stored = await chrome.storage.local.get(["lastCompletedLectureId", "activeLectureId"]);
      return stored.lastCompletedLectureId || stored.activeLectureId || null;
    };

    getTargetLectureId()
      .then((lid) => openOrFocusDashboard(afterCapture, lid))
      .then(() => sendResponse({ status: "dashboard_opened" }))
      .catch(() => sendResponse({ status: "error" }));
    return true;
  }
});

// Auto-stop & open Review Dashboard if the capturing Meet tab navigates away from the meeting room (e.g. meet.google.com/home)
chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (!changeInfo.url) return;
  chrome.storage.local.get(
    ["isCapturing", "capturingTabId", "capturedMeetRoomCode", "activeLectureId", "startTime"],
    (result) => {
      if (!result.isCapturing || result.capturingTabId !== tabId || !result.capturedMeetRoomCode) return;
      const nextRoom = extractMeetRoomCodeFromUrl(changeInfo.url);
      if (nextRoom === result.capturedMeetRoomCode) return;

      enqueueDbWrite(async () => {
        const fresh = await chrome.storage.local.get(["isCapturing", "capturingTabId", "activeLectureId", "startTime"]);
        if (!fresh.isCapturing || fresh.capturingTabId !== tabId) return;
        const finalId = fresh.activeLectureId || result.activeLectureId || null;
        await stopOffscreenDocument().catch(() => {});
        toggleMeetBackgroundKeepAlive(tabId, false);
        if (chrome.action?.setBadgeText) {
          chrome.action.setBadgeText({ tabId, text: "" }).catch(() => {});
          chrome.action.setTitle({ tabId, title: "JotDown Lecture Capture" }).catch(() => {});
        }
        if (finalId) {
          const lecture = await JotDownDB.getLecture(finalId);
          if (lecture) {
            lecture.duration = formatDurationFromStart(fresh.startTime || result.startTime);
            lecture.slideCount = lecture.slides.length;
            await JotDownDB.putLecture(lecture);
          }
        }
        await chrome.storage.local.set({
          isCapturing: false,
          isPaused: false,
          capturingTabId: null,
          capturedMeetRoomCode: "",
          activeLectureId: null,
          activeSlideId: null,
          lastCompletedLectureId: finalId,
        });
        JotDownDB.broadcastSync("meet-left-redirect");
        await openOrFocusDashboard(true, finalId).catch(() => {});
      });
    },
  );
});

// Auto-cleanup capture session if the user closes the capturing tab directly
chrome.tabs.onRemoved.addListener((closedTabId) => {
  chrome.storage.local.get(["isCapturing", "capturingTabId", "activeLectureId", "startTime"], (result) => {
    if (result.isCapturing && result.capturingTabId === closedTabId) {
      enqueueDbWrite(async () => {
        const finalId = result.activeLectureId || null;
        await stopOffscreenDocument().catch(() => {});
        if (finalId) {
          const lecture = await JotDownDB.getLecture(finalId);
          if (lecture) {
            lecture.duration = formatDurationFromStart(result.startTime);
            lecture.slideCount = lecture.slides.length;
            await JotDownDB.putLecture(lecture);
          }
        }
        await chrome.storage.local.set({
          isCapturing: false,
          isPaused: false,
          capturingTabId: null,
          capturedMeetRoomCode: "",
          activeLectureId: null,
          activeSlideId: null,
          lastCompletedLectureId: finalId,
        });
        JotDownDB.broadcastSync("tab-closed-cleanup");
      });
    }
  });
});
