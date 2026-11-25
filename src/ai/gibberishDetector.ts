// Deterministic Google Meet caption gibberish detector (zero LLM overhead, <1ms)
// Detects fragmented Taglish-into-English ASR hallucinations so local Whisper only runs when needed.

const COMMON_SHORT_WORDS = new Set([
  "a", "i", "am", "an", "as", "at", "be", "by", "do", "go", "he", "if", "in", "is", "it",
  "me", "my", "no", "of", "on", "or", "so", "to", "up", "us", "we",
  "all", "and", "any", "are", "but", "can", "did", "for", "get", "got", "had", "has", "her",
  "him", "his", "how", "its", "let", "may", "new", "not", "now", "off", "old", "one", "our",
  "out", "own", "put", "run", "say", "see", "set", "she", "ten", "the", "too", "two", "use",
  "was", "way", "who", "why", "yes", "yet", "you", "two", "per", "sum", "bar", "sub", "sdg",
  "api", "app", "css", "sql", "ui", "ux", "ai", "ml", "db", "id",
]);

// Known Google Meet English-ASR mishearings of Filipino/Taglish speech & class jargon
const KNOWN_GIBBERISH_PATTERNS: RegExp[] = [
  /\bin\s+de\b/i,
  /\bel\s+(?:cupras|papa)\b/i,
  /\b(?:dimpune|opposel|jpunited|cupras|playmason|topus|liberta|parentitas|champrenade)\b/i,
  /\b(?:voila\s+on|reindeer\s+effectiv|short\s+door|upper\s+tower|mailing\s+female)\b/i,
  /\byo\s+yino\b/i,
  /\bso\?\s*so\?/i,
  /\bpor\./i,
];

export type CaptionQualityResult = {
  isGibberish: boolean;
  score: number;
  reason: string;
};

export function evaluateCaptionQuality(text: string): CaptionQualityResult {
  const cleaned = (text || "").replace(/\s+/g, " ").trim();
  if (!cleaned) {
    return { isGibberish: true, score: 1, reason: "empty" };
  }

  const words = cleaned.split(/\s+/).filter(Boolean);
  if (words.length < 4) {
    // Very short single-word fragments like "Por." or "Ind. Topus."
    const hasKnown = KNOWN_GIBBERISH_PATTERNS.some((p) => p.test(cleaned));
    if (hasKnown) {
      return { isGibberish: true, score: 0.75, reason: "known-asr-artifact" };
    }
    const punctCount = (cleaned.match(/[.!?]/g) || []).length;
    if (words.length >= 2 && punctCount >= words.length) {
      return { isGibberish: true, score: 0.65, reason: "fragmented-short" };
    }
    return { isGibberish: false, score: 0.1, reason: "too-short-to-flag" };
  }

  let score = 0;
  const reasons: string[] = [];

  // 1. Known Taglish-into-English Meet ASR artifacts
  let patternHits = 0;
  for (const pat of KNOWN_GIBBERISH_PATTERNS) {
    if (pat.test(cleaned)) patternHits++;
  }
  if (patternHits > 0) {
    score += Math.min(0.65, patternHits * 0.45);
    reasons.push("asr-artifact");
  }

  // 2. Micro-sentence fragmentation ("The superb. And support. Ming. Instead. It don't? Other. Okay.")
  const sentences = cleaned
    .split(/[.!?]+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  if (sentences.length >= 3) {
    const avgWords = words.length / sentences.length;
    if (avgWords <= 3.6) {
      score += 0.55;
      reasons.push(`micro-sentences(${avgWords.toFixed(1)}w)`);
    } else if (avgWords <= 4.6 && sentences.length >= 5) {
      score += 0.35;
      reasons.push(`choppy-sentences(${avgWords.toFixed(1)}w)`);
    }
  }

  // 3. Excessive '?' / '!' noise (Meet inserts '?' constantly when uncertain on Tagalog)
  const uncertainMarks = (cleaned.match(/[?!]/g) || []).length;
  const uncertainRatio = uncertainMarks / words.length;
  if (words.length >= 6 && uncertainRatio >= 0.14) {
    score += 0.35;
    reasons.push("excessive-question-marks");
  } else if (words.length >= 8 && uncertainRatio >= 0.09) {
    score += 0.2;
    reasons.push("elevated-question-marks");
  }

  // 4. High ratio of non-standard short broken syllables (1-3 chars not in common English vocabulary)
  let brokenShort = 0;
  for (const rawWord of words) {
    const w = rawWord.toLowerCase().replace(/^[^a-z]+|[^a-z]+$/g, "");
    if (!w) continue;
    if (w.length <= 3 && !COMMON_SHORT_WORDS.has(w)) {
      brokenShort++;
    }
  }
  const brokenRatio = brokenShort / words.length;
  if (words.length >= 6 && brokenRatio >= 0.22) {
    score += 0.35;
    reasons.push(`broken-syllables(${Math.round(brokenRatio * 100)}%)`);
  }

  // 5. Erratic mid-sentence capitalization (random Proper Nouns injected by Meet)
  let weirdCaps = 0;
  for (let i = 1; i < words.length; i++) {
    const prev = words[i - 1];
    if (/[.!?]$/.test(prev)) continue;
    const w = words[i].replace(/^[^A-Za-z]+|[^A-Za-z]+$/g, "");
    if (w.length >= 3 && /^[A-Z][a-z]+$/.test(w) && !/^(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday|January|February|March|April|May|June|July|August|September|October|November|December|Google|Meet|Flutter|React|Python|Java|English|Filipino|Tagalog|Group|Step|Slide|Table|Data|Analysis|University|Microsoft|GitHub|Firebase|Supabase)$/i.test(w)) {
      weirdCaps++;
    }
  }
  if (weirdCaps >= 2 && words.length <= 28) {
    score += 0.25;
    reasons.push(`mid-sentence-caps(${weirdCaps})`);
  }

  const finalScore = Math.min(1, score);
  return {
    isGibberish: finalScore >= 0.5,
    score: finalScore,
    reason: reasons.join(",") || "clean",
  };
}
