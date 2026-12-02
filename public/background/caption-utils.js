// JotDown Background Module — State defaults, caption quality, and shared utilities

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
  subject: "",
  whisperMode: "auto",
  captureWhisperMode: null,
  audioFallbackActive: false,
};

function getCaptureWhisperOverride(mode) {
  return mode === "auto" || mode === "off" ? mode : null;
}

const CONTENT_SCRIPT_FILES = [
  "content/overlay-styles.js",
  "content/slide-math.js",
  "content/caption-dom.js",
  "content/caption-scraper.js",
  "content/local-audio.js",
  "content/meet-prompt.js",
  "content.js",
];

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

// Sequential IndexedDB write queue to prevent read-modify-write races
let writeQueue = Promise.resolve();
function enqueueDbWrite(task) {
  const next = writeQueue.then(task, task);
  writeQueue = next.catch(() => {});
  return next;
}

function acceptsCaptureWrite(state, { lectureId, captureEpoch }) {
  return state.isCapturing && !state.isPaused && state.activeLectureId === lectureId &&
    (state.captureEpoch ?? 0) === captureEpoch;
}

function cleanLectureTitle(rawTitle, subject) {
  const label = (subject || "").trim();
  if (label) return label;

  const cleaned = (rawTitle || "")
    .replace(/^Meet\s*[-–—]\s*/i, "")
    .replace(/\s*[-–—]\s*Google Meet$/i, "")
    .replace(/\s*[-–—]\s*Google Slides$/i, "")
    .trim();
  if (cleaned && cleaned.toLowerCase() !== "google meet" && !/^[a-z]{3}-[a-z]{4}-[a-z]{3}$/i.test(cleaned)) {
    return cleaned;
  }
  return "Live Lecture Capture";
}

async function findCaptureTitleConflict(title, confirmedTitle, lectureId) {
  if (!title || confirmedTitle === title || !(await JotDownDB.hasLectureTitle(title, lectureId))) return null;
  return { status: "duplicate", title };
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

function findAnnotationTranscript(slide, timestamp, transcriptId) {
  const transcript = slide.transcript || [];
  const linked = transcriptId && transcript.find((line) => line.id === transcriptId);
  if (linked) return linked;
  const validTimestamp = (value) => typeof value === "string" && /^\d+(?::[0-5]?\d){1,2}$/.test(value);
  if (!validTimestamp(timestamp)) return;
  const time = parseTimeToSec(timestamp);
  let latest;
  let latestTime = -1;
  for (const line of transcript) {
    if (!validTimestamp(line.time)) continue;
    const lineTime = parseTimeToSec(line.time);
    if (lineTime >= latestTime && lineTime <= time) {
      latest = line;
      latestTime = lineTime;
    }
  }
  return latest;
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
    const captionCorrections = [];
    for (let i = tokens.length - 3; i >= 2; i--) {
      const original = tokens[i];
      const context = captionContext(tokens, i);
      const candidate = whisperContexts.get(context);
      if (!candidate || meetContexts.get(context) !== 1 || !isSupportedCaptionCorrection(original.key, candidate.key)) continue;
      // Leave capitalized names and acronyms as captured.
      if (original.word !== original.key || candidate.word !== candidate.key) continue;
      corrected = corrected.slice(0, original.offset) + candidate.word + corrected.slice(original.offset + original.word.length);
      if (caption.captionEvents?.length) {
        captionCorrections.push({
          offset: original.offset,
          originalLength: original.word.length,
          correctedLength: candidate.word.length,
        });
      }
    }
    const { correctedText: _oldCorrection, captionCorrections: _oldOffsets, ...raw } = caption;
    if (corrected === raw.text) return raw;
    return captionCorrections.length
      ? { ...raw, correctedText: corrected, captionCorrections }
      : { ...raw, correctedText: corrected };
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

function formatDurationFromStart(startTime, now = Date.now()) {
  const totalSec = startTime ? Math.max(0, Math.floor((now - startTime) / 1000)) : 0;
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (hrs > 0) {
    return `${String(hrs).padStart(2, "0")}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}
