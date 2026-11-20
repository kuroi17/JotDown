// JotDown Extension - Real Slide Detection Engine, Google Meet Live Caption Scraper,
// Draggable In-Call Indicator, Onboarding & Stop Confirmation Modals (Manifest V3)

(function () {
  if (window.__JOTDOWN_CONTENT_SCRIPT_LOADED__) return;
  window.__JOTDOWN_CONTENT_SCRIPT_LOADED__ = true;

  // --- Detection & Scraping Constants ---
  const SAMPLE_INTERVAL_MS = 600;
  const DIFF_MEAN_THRESHOLD = 0.06; // >6% mean grayscale delta
  const DIFF_PIXEL_DELTA = 18; // >=18/255 (~7%) per-block luminance shift (ignores video noise)
  const DIFF_CHANGED_RATIO = 0.16; // >16% of 32x32 blocks changed (ignores cursor/progress bar jitter)
  const STABLE_MEAN_DELTA = 0.04; // <=4% self-diff for dwell stability
  const STABLE_CHANGED_RATIO = 0.1; // <=10% changed blocks for dwell stability
  const DWELL_TIME_MS = 800; // >=0.8s persistence before committing new slide (~1s total sync)
  const MAX_SNAPSHOT_WIDTH = 1280;
  const CAPTION_DEBOUNCE_MS = 650;
  const CAPTION_MISSING_HINT_MS = 10000;

  const IGNORED_CAPTION_STRINGS = new Set([
    "jump to bottom",
    "arrow_downwardjump to bottom",
    "arrow_downward jump to bottom",
    "turn off captions",
    "turn on captions",
    "caption settings",
    "open caption settings",
    "settings",
    "english",
    "english (us)",
    "english (uk)",
    "font size",
    "font color",
    "format_size",
    "arrow_downward",
    "closed_caption",
    "circle",
    "more_vert",
  ]);

  // --- Runtime State ---
  let hostElement = null;
  let shadowRoot = null;
  let myTabId = null;

  let isCapturing = false;
  let isPaused = false;
  let seconds = 0;
  let slideCount = 0;
  let activeLectureId = null;
  let activeSlideId = null;
  let pendingSubject = "Computer science";

  let timerInterval = null;
  let sampleInterval = null;
  let isSamplingFrame = false;
  let toastTimeout = null;

  // Slide diff state
  let committedLuma = null;
  let candidateLuma = null;
  let candidateSince = 0;
  let candidateDataUrl = null;

  // Caption scraper state
  let captionObserver = null;
  let pipCaptionObserver = null;
  let pipEnterHandler = null;
  let captionScanInterval = null;
  let captionHintTimeout = null;
  let hasDetectedCaptions = false;
  let showCaptionsHint = false;
  let audioFallbackActive = false;
  let captionSeq = 0;
  const captionNodeState = new WeakMap();
  const pendingCaptionFlushes = new Map();
  let lastCommittedKey = "";

  // Modal states
  let showOnboardingModal = false;
  let showConfirmModal = false;

  // Draggable pill state
  let pillX = null;
  let pillY = 16;
  let isDragging = false;
  let dragStartX = 0;
  let dragStartY = 0;
  let pillStartLeft = 0;
  let pillStartTop = 0;

  // Offscreen canvases reused across samples to minimize GC overhead
  const diffCanvas = document.createElement("canvas");
  diffCanvas.width = 32;
  diffCanvas.height = 32;
  const diffCtx = diffCanvas.getContext("2d", { willReadFrequently: true });

  const snapCanvas = document.createElement("canvas");
  const snapCtx = snapCanvas.getContext("2d");

  function isMeetPage() {
    return window.location.hostname.includes("meet.google.com");
  }

  function getPipDocument() {
    try {
      const pipWin = window.documentPictureInPicture && window.documentPictureInPicture.window;
      if (pipWin && !pipWin.closed && pipWin.document && pipWin.document.body) {
        return pipWin.document;
      }
    } catch {
      // Ignore if PiP window is closing or inaccessible
    }
    return null;
  }

  function getActiveDocuments() {
    const docs = [];
    const seen = new Set();
    const collect = (doc) => {
      if (!doc || seen.has(doc)) return;
      seen.add(doc);
      docs.push(doc);
      try {
        doc.querySelectorAll("iframe").forEach((frame) => {
          try {
            if (frame.contentDocument && frame.contentDocument.body) {
              collect(frame.contentDocument);
            }
          } catch {
            // Cross-origin iframe
          }
        });
      } catch {
        // Ignore
      }
    };
    collect(document);
    const pipDoc = getPipDocument();
    if (pipDoc) collect(pipDoc);
    return docs;
  }

  function formatTime(totalSec) {
    const hrs = Math.floor(totalSec / 3600);
    const mins = Math.floor((totalSec % 3600) / 60);
    const secs = totalSec % 60;
    if (hrs > 0) {
      return `${String(hrs).padStart(2, "0")}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
    }
    return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }

  function sendBgMessage(payload) {
    return new Promise((resolve) => {
      if (typeof chrome === "undefined" || !chrome.runtime || !chrome.runtime.sendMessage) {
        resolve(null);
        return;
      }
      try {
        chrome.runtime.sendMessage(payload, (response) => {
          if (chrome.runtime.lastError) {
            resolve(null);
            return;
          }
          resolve(response || null);
        });
      } catch {
        resolve(null);
      }
    });
  }

  // =========================================================================
  // 1. SLIDE CHANGE DETECTION ENGINE (2.5s / 32x32 Grayscale / >12% / >=3.0s)
  // =========================================================================

  function computeGrayscaleLuma(source, sw, sh) {
    if (!diffCtx || !sw || !sh) return null;
    try {
      diffCtx.drawImage(source, 0, 0, sw, sh, 0, 0, 32, 32);
      const pixels = diffCtx.getImageData(0, 0, 32, 32).data;
      const luma = new Uint8Array(1024);
      for (let i = 0, p = 0; i < 1024; i++, p += 4) {
        // Rec. 601 perceptual luminance
        luma[i] = Math.round(0.299 * pixels[p] + 0.587 * pixels[p + 1] + 0.114 * pixels[p + 2]);
      }
      return luma;
    } catch {
      return null;
    }
  }

  function compareLumaFrames(a, b) {
    if (!a || !b || a.length !== b.length) {
      return { meanDelta: 1, changedRatio: 1 };
    }
    let sum = 0;
    let changed = 0;
    for (let i = 0; i < a.length; i++) {
      const diff = Math.abs(a[i] - b[i]);
      sum += diff;
      if (diff >= DIFF_PIXEL_DELTA) changed++;
    }
    return {
      meanDelta: sum / (a.length * 255),
      changedRatio: changed / a.length,
    };
  }

  function isSlideChanged(a, b) {
    const { meanDelta, changedRatio } = compareLumaFrames(a, b);
    return meanDelta > DIFF_MEAN_THRESHOLD || changedRatio > DIFF_CHANGED_RATIO;
  }

  function isCandidateStable(a, b) {
    const { meanDelta, changedRatio } = compareLumaFrames(a, b);
    return meanDelta <= STABLE_MEAN_DELTA && changedRatio <= STABLE_CHANGED_RATIO;
  }

  function findPresentationVideo() {
    const docs = getActiveDocuments();
    let best = null;
    let bestScore = 0;

    for (const doc of docs) {
      const isPip = doc !== document;
      const win = doc.defaultView || window;
      const videos = Array.from(doc.querySelectorAll("video"));

      for (const v of videos) {
        if (v.readyState < 2 || v.ended || v.videoWidth < 400 || v.videoHeight < 225) continue;
        const rect = v.getBoundingClientRect();
        const streamArea = v.videoWidth * v.videoHeight;

        if (!isPip && !doc.hidden) {
          if (rect.width < 160 || rect.height < 90) continue;
          if (rect.bottom < 0 || rect.top > win.innerHeight) continue;
        } else if (isPip) {
          if (rect.width < 80 || rect.height < 45) continue;
        }

        const displayArea = rect.width * rect.height;
        const score = isPip || doc.hidden ? streamArea : Math.max(displayArea, streamArea * 0.25);
        if (score > bestScore) {
          bestScore = score;
          best = v;
        }
      }
    }
    return best;
  }

  function encodeCanvasSnapshot(source, sw, sh) {
    if (!snapCtx || !sw || !sh) return null;
    try {
      const scale = sw > MAX_SNAPSHOT_WIDTH ? MAX_SNAPSHOT_WIDTH / sw : 1;
      const dw = Math.max(1, Math.round(sw * scale));
      const dh = Math.max(1, Math.round(sh * scale));
      snapCanvas.width = dw;
      snapCanvas.height = dh;
      snapCtx.drawImage(source, 0, 0, sw, sh, 0, 0, dw, dh);
      const webp = snapCanvas.toDataURL("image/webp", 0.78);
      if (webp && webp.startsWith("data:image/webp")) return webp;
      return snapCanvas.toDataURL("image/jpeg", 0.78);
    } catch {
      return null;
    }
  }

  function loadImageFromDataUrl(dataUrl) {
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = dataUrl;
    });
  }

  async function sampleCurrentFrame() {
    // Primary: direct presentation <video> frame capture
    const video = findPresentationVideo();
    if (video) {
      const luma = computeGrayscaleLuma(video, video.videoWidth, video.videoHeight);
      if (luma) {
        return {
          luma,
          getDataUrl: () => encodeCanvasSnapshot(video, video.videoWidth, video.videoHeight),
        };
      }
    }

    // Fallback: visible tab screenshot via background.js (for non-Meet demo tabs or when no <video> is shared)
    const tabRes = await sendBgMessage({ action: "CAPTURE_VISIBLE_TAB" });
    if (tabRes && tabRes.dataUrl) {
      const img = await loadImageFromDataUrl(tabRes.dataUrl);
      if (img) {
        const luma = computeGrayscaleLuma(img, img.naturalWidth, img.naturalHeight);
        if (luma) {
          return {
            luma,
            getDataUrl: () =>
              encodeCanvasSnapshot(img, img.naturalWidth, img.naturalHeight) || tabRes.dataUrl,
          };
        }
      }
    }

    return null;
  }

  async function commitSlide(imageDataUrl, luma) {
    if (!activeLectureId) return;

    // Finalize any spoken captions on the previous slide before advancing activeSlideId
    if (activeSlideId) {
      scanMeetCaptions();
      flushAllPendingCaptions();
    }

    committedLuma = luma;
    candidateLuma = null;
    candidateSince = 0;
    candidateDataUrl = null;

    const res = await sendBgMessage({
      action: "CAPTURE_SLIDE",
      lectureId: activeLectureId,
      imageDataUrl,
      time: formatTime(seconds),
    });

    if (res && res.status === "saved") {
      slideCount = res.slideNumber;
      activeSlideId = res.slideId;
      renderPill();
    } else if (typeof chrome === "undefined" || !chrome.runtime?.sendMessage) {
      // Dev-browser fallback
      slideCount++;
      activeSlideId = `dev-s${slideCount}`;
      renderPill();
    }
  }

  async function captureImmediateFirstSlide() {
    if (!isCapturing || !activeLectureId) return;
    isSamplingFrame = true;
    try {
      const frame = await sampleCurrentFrame();
      if (frame && frame.luma) {
        await commitSlide(frame.getDataUrl(), frame.luma);
      }
    } finally {
      isSamplingFrame = false;
    }
  }

  async function runSlideSampleTick() {
    if (!isCapturing || isPaused || isSamplingFrame || !activeLectureId) return;
    isSamplingFrame = true;
    try {
      const frame = await sampleCurrentFrame();
      if (!frame) return;

      if (!committedLuma) {
        await commitSlide(frame.getDataUrl(), frame.luma);
        return;
      }

      if (!isSlideChanged(frame.luma, committedLuma)) {
        // Visually back to current slide -> discard transient candidate
        candidateLuma = null;
        candidateSince = 0;
        candidateDataUrl = null;
        return;
      }

      const now = Date.now();
      if (!candidateLuma || !isCandidateStable(frame.luma, candidateLuma)) {
        // New transition or still animating -> start dwell timer
        candidateLuma = frame.luma;
        candidateSince = now;
        candidateDataUrl = frame.getDataUrl();
        return;
      }

      // Candidate remained stable -> check >=2.5s dwell time threshold
      if (now - candidateSince >= DWELL_TIME_MS) {
        const snapshot = candidateDataUrl || frame.getDataUrl();
        await commitSlide(snapshot, candidateLuma);
      }
    } finally {
      isSamplingFrame = false;
    }
  }

  function startSlideDetector() {
    stopSlideDetector();
    sampleInterval = window.setInterval(runSlideSampleTick, SAMPLE_INTERVAL_MS);
  }

  function stopSlideDetector() {
    if (sampleInterval !== null) {
      window.clearInterval(sampleInterval);
      sampleInterval = null;
    }
    committedLuma = null;
    candidateLuma = null;
    candidateSince = 0;
    candidateDataUrl = null;
  }

  // =========================================================================
  // 2. GOOGLE MEET LIVE CAPTION SCRAPER (MutationObserver + Deduplication)
  // =========================================================================

  function isIgnoredUiText(text) {
    const clean = (text || "").trim().toLowerCase().replace(/\s+/g, " ");
    if (!clean || clean.length < 2) return true;
    if (IGNORED_CAPTION_STRINGS.has(clean)) return true;
    if (clean.includes("arrow_downward") || clean.includes("jump to bottom")) return true;
    return false;
  }

  function findCaptionContainers() {
    const found = new Set();
    const docs = getActiveDocuments();

    for (const doc of docs) {
      const isPip = doc !== document;
      const isHidden = Boolean(doc.hidden);
      const winHeight = doc.defaultView?.innerHeight || window.innerHeight;
      let docMatches = 0;

      // Primary: semantic ARIA caption region
      doc.querySelectorAll('[role="region"][aria-label*="Caption" i]').forEach((el) => {
        if (!el.closest("#jotdown-overlay-root")) {
          found.add(el);
          docMatches++;
        }
      });

      // Always include known Meet caption structural containers (main window, background tab, & PiP)
      if (isMeetPage()) {
        doc.querySelectorAll('[jsname="dsyhDe"], .a4cQT, .iOzk7, [jsname="YSxPC"]').forEach((el) => {
          if (!el.closest("#jotdown-overlay-root")) {
            found.add(el);
            docMatches++;
          }
        });
      }

      // Secondary: polite aria-live regions with caption blocks (bypass rect bounds when hidden or in PiP)
      if (docMatches === 0) {
        doc.querySelectorAll('[aria-live="polite"]').forEach((el) => {
          if (el.closest("#jotdown-overlay-root")) return;
          if (isHidden || isPip) {
            if ((el.textContent || "").trim().length >= 2) {
              found.add(el);
              docMatches++;
            }
            return;
          }
          const rect = el.getBoundingClientRect();
          if (rect.width >= 180 && rect.height >= 20 && rect.bottom > winHeight * 0.4) {
            found.add(el);
            docMatches++;
          }
        });
      }
    }

    return Array.from(found);
  }

  function extractCaptionEntries(container) {
    const entries = [];

    // 1. Prefer outer speaker-turn containers to avoid duplicate inner matches
    const turnBlocks = container.querySelectorAll(".nMcdL, .TBMuR, [data-speaker-id]");
    const blocks =
      turnBlocks.length > 0
        ? turnBlocks
        : container.querySelectorAll('[jsname="tgaKEf"], .bh44bd, .ygicle');

    if (blocks.length > 0) {
      blocks.forEach((block) => {
        const wrapper = turnBlocks.length > 0 ? block : block.parentElement || block;
        const speakerEl =
          wrapper.querySelector(".NWpY1d, .zs7s8d, .KcIKyf, [data-self-name]") ||
          wrapper.querySelector("img[alt]");
        let speaker = "Speaker";
        if (speakerEl) {
          speaker =
            (speakerEl.tagName === "IMG"
              ? speakerEl.getAttribute("alt")
              : speakerEl.textContent) || "Speaker";
          speaker = speaker.trim() || "Speaker";
        }

        const textEl =
          turnBlocks.length > 0
            ? block.querySelector('.ygicle, .VbkSUe, [jsname="tgaKEf"], .bh44bd')
            : null;
        const rawText = ((textEl ? textEl.textContent : block.textContent) || "")
          .replace(/\s+/g, " ")
          .trim();
        const text =
          !textEl && speaker !== "Speaker" && rawText.startsWith(speaker)
            ? rawText.slice(speaker.length).trim()
            : rawText;

        if (!isIgnoredUiText(text)) {
          entries.push({ node: block, speaker, text });
        }
      });
      return entries;
    }

    // 2. Generic semantic fallback inside ARIA caption region
    const directChildren = Array.from(container.children).filter(
      (child) => child.tagName !== "BUTTON" && (child.textContent || "").trim().length > 0
    );

    for (const child of directChildren) {
      const lines = (child.innerText || child.textContent || "")
        .split("\n")
        .map((l) => l.trim())
        .filter((l) => l && !isIgnoredUiText(l));

      if (lines.length === 0) continue;
      let speaker = "Speaker";
      let text = "";
      if (lines.length >= 2 && lines[0].length <= 42) {
        speaker = lines[0];
        text = lines.slice(1).join(" ");
      } else {
        text = lines.join(" ");
      }

      if (!isIgnoredUiText(text)) {
        entries.push({ node: child, speaker, text });
      }
    }

    return entries;
  }

  function normalizeWord(w) {
    return (w || "").toLowerCase().replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, "");
  }

  function wordsMatch(a, b) {
    const na = normalizeWord(a);
    const nb = normalizeWord(b);
    return Boolean(na && nb && na === nb);
  }

  // Find the word index in nextWords where prevWords ended (for clean slide boundaries)
  function findSlideStartWordIndex(prevWords, nextWords) {
    if (prevWords.length === 0 || nextWords.length === 0) return 0;

    // 1. Check if the tail anchor (4 -> 2 words) of prevWords appears inside nextWords
    for (let trim = 0; trim <= Math.min(2, prevWords.length - 1); trim++) {
      const pLen = prevWords.length - trim;
      for (const anchorLen of [4, 3, 2]) {
        if (pLen < anchorLen || nextWords.length < anchorLen) continue;
        for (let pos = nextWords.length - anchorLen; pos >= 0; pos--) {
          let ok = true;
          for (let i = 0; i < anchorLen; i++) {
            if (!wordsMatch(prevWords[pLen - anchorLen + i], nextWords[pos + i])) {
              ok = false;
              break;
            }
          }
          if (ok) return pos + anchorLen;
        }
      }
    }

    // 2. Common prefix fallback
    let lcp = 0;
    const minLen = Math.min(prevWords.length, nextWords.length);
    while (lcp < minLen && wordsMatch(prevWords[lcp], nextWords[lcp])) lcp++;
    if (lcp > 0) return lcp;

    // 3. Brand new caption block (no overlap)
    return 0;
  }

  // Locate a previously saved 2-4 word boundary anchor inside nextWords (in case Meet trimmed the front)
  function locateAnchorEnd(anchorWords, nextWords) {
    if (!anchorWords || anchorWords.length < 2 || nextWords.length < anchorWords.length) return -1;
    for (let pos = nextWords.length - anchorWords.length; pos >= 0; pos--) {
      let ok = true;
      for (let i = 0; i < anchorWords.length; i++) {
        if (!wordsMatch(anchorWords[i], nextWords[pos + i])) {
          ok = false;
          break;
        }
      }
      if (ok) return pos + anchorWords.length;
    }
    return -1;
  }

  function cleanCaptionSlice(raw) {
    return (raw || "").replace(/^[\s.,;:!?–—-]+/, "").trim();
  }

  // Extract ONLY newly spoken whole words between prevFull and nextFull (never cuts mid-word)
  function extractWordDelta(prevFull, nextFull) {
    const nextWords = (nextFull || "").trim().split(/\s+/).filter(Boolean);
    if (nextWords.length === 0) return "";
    const prevWords = (prevFull || "").trim().split(/\s+/).filter(Boolean);
    if (prevWords.length === 0) return cleanCaptionSlice(nextWords.join(" "));

    // 1. Check longest suffix of prevWords matching a prefix of nextWords (tolerating up to 2 tail ASR edits)
    for (let trim = 0; trim <= Math.min(2, prevWords.length - 1); trim++) {
      const pLen = prevWords.length - trim;
      const maxK = Math.min(pLen, nextWords.length);
      for (let k = maxK; k >= 2; k--) {
        let ok = true;
        for (let i = 0; i < k; i++) {
          if (!wordsMatch(prevWords[pLen - k + i], nextWords[i])) {
            ok = false;
            break;
          }
        }
        if (ok) {
          return cleanCaptionSlice(nextWords.slice(k).join(" "));
        }
      }
    }

    // 2. Check if the tail anchor (4 -> 2 words) of prevWords appears anywhere inside nextWords
    for (let trim = 0; trim <= Math.min(2, prevWords.length - 1); trim++) {
      const pLen = prevWords.length - trim;
      for (const anchorLen of [4, 3, 2]) {
        if (pLen < anchorLen || nextWords.length < anchorLen) continue;
        for (let pos = nextWords.length - anchorLen; pos >= 0; pos--) {
          let ok = true;
          for (let i = 0; i < anchorLen; i++) {
            if (!wordsMatch(prevWords[pLen - anchorLen + i], nextWords[pos + i])) {
              ok = false;
              break;
            }
          }
          if (ok) {
            return cleanCaptionSlice(nextWords.slice(pos + anchorLen).join(" "));
          }
        }
      }
    }

    // 3. Common prefix check (in case prevWords was very short, e.g. 1 word)
    let lcp = 0;
    const minLen = Math.min(prevWords.length, nextWords.length);
    while (lcp < minLen && wordsMatch(prevWords[lcp], nextWords[lcp])) lcp++;
    if (lcp > 0) {
      return cleanCaptionSlice(nextWords.slice(lcp).join(" "));
    }

    // 4. Completely fresh text block -> keep all of nextWords
    return cleanCaptionSlice(nextWords.join(" "));
  }

  // Append-only rolling caption merger for the same slide: never erases earlier sentences when Meet scrolls
  function mergeRollingCaption(accumulated, prevFull, nextFull) {
    const cleanNext = cleanCaptionSlice(nextFull);
    if (!cleanNext) return accumulated || "";
    if (!accumulated) return cleanNext;

    const accWords = accumulated.trim().split(/\s+/).filter(Boolean);
    const nextWords = cleanNext.split(/\s+/).filter(Boolean);
    if (nextWords.length === 0) return accumulated;

    // 1. If nextWords is a direct continuation of accWords (allowing up to 2 live tail word revisions)
    let lcp = 0;
    const minLen = Math.min(accWords.length, nextWords.length);
    while (lcp < minLen && wordsMatch(accWords[lcp], nextWords[lcp])) lcp++;
    if (lcp >= Math.max(1, accWords.length - 2) && nextWords.length >= accWords.length - 1) {
      return cleanCaptionSlice(nextWords.join(" "));
    }

    // 2. Suffix-prefix overlap: Meet rolled old words off the front while adding new words at the end
    for (let trim = 0; trim <= Math.min(2, accWords.length - 1); trim++) {
      const aLen = accWords.length - trim;
      const maxK = Math.min(aLen, nextWords.length);
      const minK = nextWords.length <= 3 ? 1 : 2;
      for (let k = maxK; k >= minK; k--) {
        let ok = true;
        for (let i = 0; i < k; i++) {
          if (!wordsMatch(accWords[aLen - k + i], nextWords[i])) {
            ok = false;
            break;
          }
        }
        if (ok) {
          const merged = [...accWords.slice(0, aLen - k), ...nextWords];
          return cleanCaptionSlice(merged.join(" "));
        }
      }
    }

    // 3. Fallback: extract only new delta relative to prevFull and append safely
    const delta = extractWordDelta(prevFull, nextFull);
    if (!delta) return accumulated;
    if (accumulated.toLowerCase().endsWith(delta.toLowerCase())) return accumulated;
    return `${accumulated} ${delta}`.trim();
  }

  function flushCaptionRecord(record) {
    if (!record || !activeLectureId || !record.segmentId || !record.text) return;
    if (record.text === record.lastSentText) return;

    record.lastSentText = record.text;
    const dedupKey = `${record.slideId || activeSlideId}:${record.speaker}:${record.text}`;
    if (dedupKey === lastCommittedKey) return;
    lastCommittedKey = dedupKey;

    sendBgMessage({
      action: "CAPTURE_CAPTION",
      lectureId: activeLectureId,
      slideId: record.slideId || activeSlideId,
      segment: {
        id: record.segmentId,
        time: record.time,
        speaker: record.speaker,
        text: record.text,
      },
    });
  }

  function flushAllPendingCaptions() {
    for (const [id, item] of pendingCaptionFlushes.entries()) {
      window.clearTimeout(item.timer);
      flushCaptionRecord(item.record);
      pendingCaptionFlushes.delete(id);
    }
  }

  function scanMeetCaptions() {
    if (!isCapturing || isPaused || !activeLectureId) return;
    const containers = findCaptionContainers();
    if (containers.length === 0) return;

    for (const container of containers) {
      const entries = extractCaptionEntries(container);
      if (entries.length === 0) continue;

      if (!hasDetectedCaptions) {
        hasDetectedCaptions = true;
        if (showCaptionsHint) {
          showCaptionsHint = false;
          renderPill();
        }
      }

      for (const { node, speaker, text: fullText } of entries) {
        let record = captionNodeState.get(node);

        if (!record) {
          const initialSlice = cleanCaptionSlice(fullText);
          if (!initialSlice || isIgnoredUiText(initialSlice)) continue;
          captionSeq++;
          record = {
            segmentId: `cap-${Date.now()}-${captionSeq}`,
            slideId: activeSlideId,
            speaker,
            slideStartWordIndex: 0,
            slideAnchorWords: [],
            lastFullText: fullText,
            text: initialSlice,
            lastSentText: "",
            time: formatTime(seconds),
          };
          captionNodeState.set(node, record);
        } else if (record.slideId !== activeSlideId) {
          // Slide changed while this speaker's DOM node stayed mounted:
          // anchor the exact word boundary in Meet's full text so this slide gets ONLY new speech
          if (record.segmentId) {
            const stale = pendingCaptionFlushes.get(record.segmentId);
            if (stale) {
              window.clearTimeout(stale.timer);
              pendingCaptionFlushes.delete(record.segmentId);
            }
          }

          const prevWords = (record.lastFullText || "").trim().split(/\s+/).filter(Boolean);
          const nextWords = (fullText || "").trim().split(/\s+/).filter(Boolean);
          const startIdx = findSlideStartWordIndex(prevWords, nextWords);
          const anchorWords = nextWords.slice(Math.max(0, startIdx - 4), startIdx);

          record.slideId = activeSlideId;
          record.slideStartWordIndex = startIdx;
          record.slideAnchorWords = anchorWords;
          record.lastFullText = fullText;
          record.speaker = speaker;
          record.segmentId = null;
          record.text = "";
          record.lastSentText = "";

          const deltaSlice = cleanCaptionSlice(nextWords.slice(startIdx).join(" "));
          if (!deltaSlice || isIgnoredUiText(deltaSlice)) continue;

          captionSeq++;
          record.segmentId = `cap-${Date.now()}-${captionSeq}`;
          record.text = deltaSlice;
          record.time = formatTime(seconds);
        } else {
          if (record.lastFullText === fullText && record.speaker === speaker) continue;

          const prevFull = record.lastFullText;
          const prevWords = (prevFull || "").trim().split(/\s+/).filter(Boolean);
          const nextWords = (fullText || "").trim().split(/\s+/).filter(Boolean);
          record.lastFullText = fullText;
          record.speaker = speaker;

          // Prefer slicing directly from Meet's latest finalized fullText at this slide's start anchor
          // so interim guesses ("commun.") are cleanly replaced by Meet's final word ("communication") with zero stutters.
          let nextSlice = "";
          if (record.slideStartWordIndex === 0) {
            // Check if Meet kept the full text intact (same start or grew) vs rolled off the front
            const keptStart =
              nextWords.length >= Math.max(1, prevWords.length - 2) &&
              (prevWords.length === 0 || wordsMatch(prevWords[0], nextWords[0]));
            nextSlice = keptStart
              ? cleanCaptionSlice(nextWords.join(" "))
              : mergeRollingCaption(record.text, prevFull, fullText);
          } else {
            const relocated = locateAnchorEnd(record.slideAnchorWords, nextWords);
            if (relocated !== -1) {
              record.slideStartWordIndex = relocated;
              nextSlice = cleanCaptionSlice(nextWords.slice(relocated).join(" "));
            } else if (nextWords.length >= record.slideStartWordIndex) {
              nextSlice = cleanCaptionSlice(nextWords.slice(record.slideStartWordIndex).join(" "));
            } else {
              // Meet trimmed past this slide's start anchor -> fall back to append-only merge
              nextSlice = mergeRollingCaption(record.text, prevFull, fullText);
            }
          }

          if (!nextSlice || isIgnoredUiText(nextSlice)) continue;
          if (nextSlice === record.text) continue;

          if (!record.segmentId) {
            captionSeq++;
            record.segmentId = `cap-${Date.now()}-${captionSeq}`;
            record.time = formatTime(seconds);
          }
          record.text = nextSlice;
        }

        // Schedule debounced flush (or flush immediately if text grew substantially)
        const existingPending = pendingCaptionFlushes.get(record.segmentId);
        if (existingPending) window.clearTimeout(existingPending.timer);

        if (record.text.length - record.lastSentText.length >= 45) {
          pendingCaptionFlushes.delete(record.segmentId);
          flushCaptionRecord(record);
        } else {
          const timer = window.setTimeout(() => {
            pendingCaptionFlushes.delete(record.segmentId);
            flushCaptionRecord(record);
          }, CAPTION_DEBOUNCE_MS);
          pendingCaptionFlushes.set(record.segmentId, { timer, record });
        }
      }
    }
  }

  function attachPipCaptionObserver(pipWin) {
    if (pipCaptionObserver) {
      pipCaptionObserver.disconnect();
      pipCaptionObserver = null;
    }
    try {
      const pipDoc = pipWin && !pipWin.closed ? pipWin.document : null;
      if (!pipDoc || !pipDoc.body) return;
      pipCaptionObserver = new MutationObserver(() => {
        if (isCapturing && !isPaused) {
          scanMeetCaptions();
        }
      });
      pipCaptionObserver.observe(pipDoc.body, {
        childList: true,
        subtree: true,
        characterData: true,
      });
      pipWin.addEventListener(
        "pagehide",
        () => {
          if (pipCaptionObserver) {
            pipCaptionObserver.disconnect();
            pipCaptionObserver = null;
          }
        },
        { once: true }
      );
      scanMeetCaptions();
    } catch {
      // Ignore if PiP document cannot be observed
    }
  }

  function startCaptionScraper() {
    stopCaptionScraper();
    hasDetectedCaptions = false;
    showCaptionsHint = false;

    captionObserver = new MutationObserver(() => {
      if (isCapturing && !isPaused) {
        scanMeetCaptions();
      }
    });

    if (document.body) {
      captionObserver.observe(document.body, {
        childList: true,
        subtree: true,
        characterData: true,
      });
    }

    // Observe Google Meet Document Picture-in-Picture window when user switches tabs
    if (window.documentPictureInPicture) {
      if (window.documentPictureInPicture.window) {
        attachPipCaptionObserver(window.documentPictureInPicture.window);
      }
      pipEnterHandler = (event) => {
        const pipWin = event?.window || window.documentPictureInPicture?.window;
        if (pipWin && isCapturing) {
          attachPipCaptionObserver(pipWin);
        }
      };
      try {
        window.documentPictureInPicture.addEventListener("enter", pipEnterHandler);
      } catch {
        // Older browsers without enter event still covered by captionScanInterval
      }
    }

    // Periodic fallback check in case captions region or PiP mounts lazily
    captionScanInterval = window.setInterval(scanMeetCaptions, 1500);

    // Non-blocking hint on Google Meet if captions remain off after 10s
    if (isMeetPage()) {
      captionHintTimeout = window.setTimeout(() => {
        if (isCapturing && !isPaused && !hasDetectedCaptions) {
          showCaptionsHint = true;
          renderPill();
        }
      }, CAPTION_MISSING_HINT_MS);
    }
  }

  function stopCaptionScraper() {
    flushAllPendingCaptions();
    if (captionObserver) {
      captionObserver.disconnect();
      captionObserver = null;
    }
    if (pipCaptionObserver) {
      pipCaptionObserver.disconnect();
      pipCaptionObserver = null;
    }
    if (pipEnterHandler && window.documentPictureInPicture) {
      try {
        window.documentPictureInPicture.removeEventListener("enter", pipEnterHandler);
      } catch {
        // ignore
      }
      pipEnterHandler = null;
    }
    if (captionScanInterval !== null) {
      window.clearInterval(captionScanInterval);
      captionScanInterval = null;
    }
    if (captionHintTimeout !== null) {
      window.clearTimeout(captionHintTimeout);
      captionHintTimeout = null;
    }
    showCaptionsHint = false;
  }

  // =========================================================================
  // 3. TIMER & UI OVERLAY (Shadow DOM Draggable Pill + S1 & Stop Modals)
  // =========================================================================

  function startTimer() {
    if (timerInterval !== null) return;
    timerInterval = window.setInterval(() => {
      if (!isPaused && isCapturing) {
        seconds++;
        const timeEl = shadowRoot?.getElementById("jotdown-timer");
        if (timeEl) {
          timeEl.textContent = formatTime(seconds);
        }
      }
    }, 1000);
  }

  function stopTimer() {
    if (timerInterval !== null) {
      window.clearInterval(timerInterval);
      timerInterval = null;
    }
  }

  function createHost() {
    if (hostElement && document.body.contains(hostElement)) return;

    const existing = document.getElementById("jotdown-overlay-root");
    if (existing) existing.remove();

    hostElement = document.createElement("div");
    hostElement.id = "jotdown-overlay-root";
    hostElement.style.all = "initial";
    hostElement.style.position = "fixed";
    hostElement.style.zIndex = "2147483647";
    hostElement.style.top = "0";
    hostElement.style.left = "0";
    hostElement.style.width = "100vw";
    hostElement.style.height = "100vh";
    hostElement.style.pointerEvents = "none";
    hostElement.style.fontFamily =
      '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';

    shadowRoot = hostElement.attachShadow({ mode: "open" });
    shadowRoot.innerHTML = `
      <style>
        * {
          box-sizing: border-box;
          margin: 0;
          padding: 0;
        }

        .pill-container {
          position: absolute;
          pointer-events: auto;
          display: flex;
          align-items: center;
          gap: 12px;
          background: #ffffff;
          border: 1px solid #cbd5e1;
          box-shadow: 0 10px 25px -5px rgba(15, 23, 42, 0.15), 0 8px 10px -6px rgba(15, 23, 42, 0.1);
          border-radius: 9999px;
          padding: 6px 14px 6px 12px;
          user-select: none;
          cursor: grab;
          animation: pillEnter 0.25s cubic-bezier(0.16, 1, 0.3, 1);
          z-index: 2147483647;
        }

        .pill-container:active {
          cursor: grabbing;
        }

        @keyframes pillEnter {
          from {
            opacity: 0;
            margin-top: -10px;
          }
          to {
            opacity: 1;
            margin-top: 0;
          }
        }

        .drag-grip {
          display: flex;
          align-items: center;
          gap: 2px;
          color: #94a3b8;
          margin-right: 2px;
        }

        .drag-grip span {
          width: 3px;
          height: 12px;
          border-radius: 1px;
          background-color: #cbd5e1;
        }

        .status-badge {
          display: flex;
          align-items: center;
          gap: 6px;
          font-size: 13px;
          font-weight: 600;
          color: #0f172a;
          white-space: nowrap;
        }

        .dot-active {
          width: 8px;
          height: 8px;
          border-radius: 50%;
          background-color: #ef4444;
          box-shadow: 0 0 0 2px rgba(239, 68, 68, 0.2);
          animation: pulse 1.5s infinite;
        }

        .dot-paused {
          width: 8px;
          height: 8px;
          border-radius: 50%;
          background-color: #f59e0b;
        }

        @keyframes pulse {
          0%, 100% { opacity: 1; transform: scale(1); }
          50% { opacity: 0.5; transform: scale(1.15); }
        }

        .caption-hint {
          background: #fef3c7;
          color: #92400e;
          border: 1px solid #fde68a;
          border-radius: 9999px;
          padding: 3px 8px;
          font-size: 11px;
          font-weight: 600;
          white-space: nowrap;
          cursor: pointer;
          transition: all 0.15s ease;
        }

        .caption-hint:hover {
          background: #fde68a;
        }

        .caption-hint.fallback-active {
          background: #ecfdf5;
          color: #065f46;
          border-color: #a7f3d0;
        }

        .divider {
          width: 1px;
          height: 16px;
          background-color: #e2e8f0;
        }

        .meta-stat {
          font-size: 12px;
          color: #475569;
          font-weight: 500;
          white-space: nowrap;
        }

        .btn-group {
          display: flex;
          align-items: center;
          gap: 6px;
          margin-left: 4px;
        }

        button {
          font-family: inherit;
          cursor: pointer;
          border: none;
          outline: none;
          transition: all 0.15s ease;
        }

        button:disabled {
          opacity: 0.45;
          cursor: not-allowed;
        }

        .btn-secondary {
          background: #f1f5f9;
          color: #334155;
          border: 1px solid #e2e8f0;
          padding: 5px 11px;
          border-radius: 9999px;
          font-size: 11px;
          font-weight: 600;
          white-space: nowrap;
        }

        .btn-secondary:hover:not(:disabled) {
          background: #e2e8f0;
          color: #0f172a;
        }

        .btn-primary {
          background: #1e293b;
          color: #ffffff;
          padding: 5px 12px;
          border-radius: 9999px;
          font-size: 11px;
          font-weight: 600;
          box-shadow: 0 1px 2px rgba(0,0,0,0.05);
          white-space: nowrap;
        }

        .btn-primary:hover {
          background: #0f172a;
        }

        .toast {
          position: fixed;
          top: 70px;
          left: 50%;
          transform: translateX(-50%);
          background: #0f172a;
          color: #ffffff;
          padding: 6px 14px;
          border-radius: 8px;
          font-size: 12px;
          font-weight: 500;
          box-shadow: 0 4px 12px rgba(0,0,0,0.15);
          display: flex;
          align-items: center;
          gap: 6px;
          opacity: 0;
          transition: opacity 0.2s ease;
          pointer-events: none;
          z-index: 2147483647;
        }

        .toast.show {
          opacity: 1;
        }

        .modal-backdrop {
          position: fixed;
          top: 0;
          left: 0;
          width: 100vw;
          height: 100vh;
          background: rgba(15, 23, 42, 0.45);
          backdrop-filter: blur(2px);
          display: flex;
          align-items: center;
          justify-content: center;
          pointer-events: auto;
          z-index: 2147483648;
          animation: fadeIn 0.2s ease;
        }

        @keyframes fadeIn {
          from { opacity: 0; }
          to { opacity: 1; }
        }

        .onboarding-card {
          background: #ffffff;
          border-radius: 16px;
          width: 410px;
          max-width: 90vw;
          padding: 24px;
          box-shadow: 0 25px 50px -12px rgba(0, 0, 0, 0.25);
          animation: popUp 0.25s cubic-bezier(0.16, 1, 0.3, 1);
          color: #0f172a;
          position: relative;
        }

        .onboarding-header {
          display: flex;
          align-items: center;
          justify-content: space-between;
          margin-bottom: 8px;
        }

        .btn-close-modal {
          background: #f1f5f9;
          color: #64748b;
          border: 1px solid #e2e8f0;
          font-size: 13px;
          font-weight: 700;
          line-height: 1;
          padding: 0;
          border-radius: 6px;
          cursor: pointer;
          display: flex;
          align-items: center;
          justify-content: center;
          width: 26px;
          height: 26px;
          transition: all 0.15s ease;
        }

        .btn-close-modal:hover {
          background: #e2e8f0;
          color: #0f172a;
        }

        .onboarding-brand {
          font-size: 12px;
          font-weight: 700;
          color: #64748b;
          display: flex;
          align-items: center;
          gap: 6px;
        }

        .onboarding-title {
          font-size: 20px;
          font-weight: 700;
          color: #0f172a;
          line-height: 1.25;
          margin-bottom: 8px;
        }

        .onboarding-subtitle {
          font-size: 13px;
          color: #475569;
          line-height: 1.45;
          margin-bottom: 18px;
        }

        .onboarding-section-title {
          font-size: 12px;
          font-weight: 700;
          color: #1e293b;
          margin-bottom: 4px;
        }

        .onboarding-section-desc {
          font-size: 12px;
          color: #64748b;
          line-height: 1.4;
          margin-bottom: 14px;
        }

        .stays-device-box {
          background: #f1f5f9;
          border: 1px solid #e2e8f0;
          border-radius: 10px;
          padding: 12px 14px;
          margin-bottom: 16px;
        }

        .stays-device-title {
          font-size: 12px;
          font-weight: 700;
          color: #0f172a;
          margin-bottom: 3px;
        }

        .stays-device-desc {
          font-size: 11px;
          color: #475569;
          line-height: 1.4;
        }

        .onboarding-footer-note {
          font-size: 11px;
          color: #64748b;
          line-height: 1.4;
          margin-bottom: 18px;
        }

        .btn-continue {
          width: 100%;
          background: #1e293b;
          color: #ffffff;
          padding: 11px 18px;
          border-radius: 10px;
          font-size: 13px;
          font-weight: 600;
          text-align: center;
        }

        .btn-continue:hover {
          background: #0f172a;
        }

        .confirm-modal {
          background: #ffffff;
          border-radius: 14px;
          width: 380px;
          max-width: 90vw;
          padding: 22px;
          box-shadow: 0 20px 25px -5px rgba(0, 0, 0, 0.15), 0 10px 10px -5px rgba(0, 0, 0, 0.04);
          animation: popUp 0.25s cubic-bezier(0.16, 1, 0.3, 1);
        }

        @keyframes popUp {
          from {
            opacity: 0;
            transform: scale(0.95) translateY(8px);
          }
          to {
            opacity: 1;
            transform: scale(1) translateY(0);
          }
        }

        .modal-title {
          font-size: 17px;
          font-weight: 700;
          color: #0f172a;
          margin-bottom: 8px;
        }

        .modal-body {
          font-size: 13px;
          line-height: 1.5;
          color: #475569;
          margin-bottom: 20px;
        }

        .modal-actions {
          display: flex;
          align-items: center;
          justify-content: flex-end;
          gap: 10px;
        }

        .modal-btn-cancel {
          background: #ffffff;
          color: #334155;
          border: 1px solid #cbd5e1;
          padding: 8px 14px;
          border-radius: 8px;
          font-size: 13px;
          font-weight: 600;
        }

        .modal-btn-cancel:hover {
          background: #f1f5f9;
        }

        .modal-btn-stop {
          background: #0f172a;
          color: #ffffff;
          border: 1px solid #0f172a;
          padding: 8px 16px;
          border-radius: 8px;
          font-size: 13px;
          font-weight: 600;
        }

        .modal-btn-stop:hover {
          background: #1e293b;
        }
      </style>
      <div id="pill-slot"></div>
      <div id="modal-slot"></div>
    `;

    document.body.appendChild(hostElement);

    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mouseup", onMouseUp);
    window.addEventListener("resize", onResize);
    window.addEventListener("keydown", onKeyDown);
  }

  function onMouseMove(e) {
    if (!isDragging || !shadowRoot) return;
    const pill = shadowRoot.getElementById("jotdown-pill");
    if (!pill) return;

    const dx = e.clientX - dragStartX;
    const dy = e.clientY - dragStartY;

    let newLeft = pillStartLeft + dx;
    let newTop = pillStartTop + dy;

    const pillWidth = pill.offsetWidth || 380;
    const pillHeight = pill.offsetHeight || 44;
    const maxLeft = Math.max(8, window.innerWidth - pillWidth - 8);
    const maxTop = Math.max(8, window.innerHeight - pillHeight - 8);

    newLeft = Math.max(8, Math.min(newLeft, maxLeft));
    newTop = Math.max(8, Math.min(newTop, maxTop));

    pillX = newLeft;
    pillY = newTop;

    pill.style.left = `${newLeft}px`;
    pill.style.top = `${newTop}px`;
    pill.style.transform = "none";
  }

  function onMouseUp() {
    if (isDragging) {
      isDragging = false;
      const pill = shadowRoot?.getElementById("jotdown-pill");
      if (pill) pill.style.cursor = "grab";
    }
  }

  function onResize() {
    if (!shadowRoot) return;
    const pill = shadowRoot.getElementById("jotdown-pill");
    if (!pill) return;

    const pillWidth = pill.offsetWidth || 380;
    const pillHeight = pill.offsetHeight || 44;
    const maxLeft = Math.max(8, window.innerWidth - pillWidth - 8);
    const maxTop = Math.max(8, window.innerHeight - pillHeight - 8);

    if (pillX !== null && pillX > maxLeft) {
      pillX = maxLeft;
      pill.style.left = `${pillX}px`;
    }
    if (pillY > maxTop) {
      pillY = maxTop;
      pill.style.top = `${pillY}px`;
    }
  }

  function onKeyDown(e) {
    if (e.key !== "Escape") return;
    if (showConfirmModal) {
      showConfirmModal = false;
      renderModals();
    } else if (showOnboardingModal) {
      showOnboardingModal = false;
      renderModals();
    }
  }

  function showToast(message) {
    const toast = shadowRoot?.getElementById("toast");
    const toastText = shadowRoot?.getElementById("toast-text");
    if (toastText) toastText.textContent = message;
    if (toast) {
      toast.classList.add("show");
      if (toastTimeout) window.clearTimeout(toastTimeout);
      toastTimeout = window.setTimeout(() => {
        toast.classList.remove("show");
        toastTimeout = null;
      }, 1800);
    }
  }

  function renderPill() {
    if (!shadowRoot) return;
    const slot = shadowRoot.getElementById("pill-slot");
    if (!slot) return;

    if (!isCapturing) {
      slot.innerHTML = "";
      return;
    }

    const slideLabel = `${slideCount} ${slideCount === 1 ? "Slide" : "Slides"}`;
    const existingPill = shadowRoot.getElementById("jotdown-pill");

    if (existingPill) {
      const dot = shadowRoot.getElementById("jotdown-dot");
      const label = shadowRoot.getElementById("jotdown-status-label");
      const hintEl = shadowRoot.getElementById("jotdown-caption-hint");
      const slidesEl = shadowRoot.getElementById("jotdown-slides");
      const timerEl = shadowRoot.getElementById("jotdown-timer");
      const pauseBtn = shadowRoot.getElementById("btn-pause-toggle");
      const bookmarkBtn = shadowRoot.getElementById("btn-bookmark");

      if (dot) dot.className = isPaused ? "dot-paused" : "dot-active";
      if (label) label.textContent = isPaused ? "JotDown Paused" : "JotDown Active";
      if (hintEl) hintEl.style.display = showCaptionsHint && !isPaused ? "inline-flex" : "none";
      if (slidesEl) slidesEl.textContent = slideLabel;
      if (timerEl) timerEl.textContent = formatTime(seconds);
      if (pauseBtn) pauseBtn.textContent = isPaused ? "Resume" : "Pause";
      if (bookmarkBtn) bookmarkBtn.disabled = isPaused || slideCount === 0;
      return;
    }

    const posStyle =
      pillX === null
        ? `top: ${pillY}px; left: 50%; transform: translateX(-50%);`
        : `top: ${pillY}px; left: ${pillX}px; transform: none;`;

    slot.innerHTML = `
      <div id="jotdown-pill" class="pill-container" style="${posStyle}">
        <div class="drag-grip" title="Drag to reposition">
          <span></span>
          <span></span>
        </div>

        <div class="status-badge">
          <span id="jotdown-dot" class="${isPaused ? "dot-paused" : "dot-active"}"></span>
          <span id="jotdown-status-label">${isPaused ? "JotDown Paused" : "JotDown Active"}</span>
        </div>

        <span
          id="jotdown-caption-hint"
          class="caption-hint ${audioFallbackActive ? "fallback-active" : ""}"
          title="${audioFallbackActive ? "Local Whisper audio fallback active. Click to stop." : "Google Meet captions off? Click to start Whisper audio fallback."}"
          style="display: ${(showCaptionsHint || audioFallbackActive) && !isPaused ? "inline-flex" : "none"};"
        >${audioFallbackActive ? "● Audio Fallback Active" : "Captions off? Use Audio Fallback"}</span>

        <div class="divider"></div>

        <span id="jotdown-slides" class="meta-stat">${slideLabel}</span>

        <div class="divider"></div>

        <span id="jotdown-timer" class="meta-stat" style="font-variant-numeric: tabular-nums;">
          ${formatTime(seconds)}
        </span>

        <div class="btn-group">
          <button id="btn-pause-toggle" class="btn-secondary">
            ${isPaused ? "Resume" : "Pause"}
          </button>
          <button id="btn-bookmark" class="btn-secondary" ${isPaused || slideCount === 0 ? "disabled" : ""}>
            Bookmark
          </button>
          <button id="btn-stop" class="btn-primary">
            Stop & Review
          </button>
        </div>
      </div>

      <div id="toast" class="toast">
        <span id="toast-text">Slide bookmarked</span>
      </div>
    `;

    const pill = shadowRoot.getElementById("jotdown-pill");
    if (pill) {
      pill.onmousedown = (e) => {
        if (e.target.closest && e.target.closest("button")) return;
        isDragging = true;
        dragStartX = e.clientX;
        dragStartY = e.clientY;
        const rect = pill.getBoundingClientRect();
        pillStartLeft = rect.left;
        pillStartTop = rect.top;
        pill.style.cursor = "grabbing";
        e.preventDefault();
      };
    }

    const hintEl = shadowRoot.getElementById("jotdown-caption-hint");
    if (hintEl) {
      hintEl.onclick = async (e) => {
        e.stopPropagation();
        if (audioFallbackActive) {
          await sendBgMessage({ action: "STOP_AUDIO_FALLBACK" });
          audioFallbackActive = false;
          renderPill();
        } else {
          const res = await sendBgMessage({ action: "START_AUDIO_FALLBACK", tabId: myTabId });
          if (res?.status === "active") {
            audioFallbackActive = true;
            renderPill();
          }
        }
      };
    }

    const pauseBtn = shadowRoot.getElementById("btn-pause-toggle");
    if (pauseBtn) {
      pauseBtn.onclick = (e) => {
        e.stopPropagation();
        isPaused = !isPaused;
        if (isPaused) {
          flushAllPendingCaptions();
          sendBgMessage({ action: "PAUSE_CAPTURE" }).catch(() => {});
        } else {
          sendBgMessage({ action: "RESUME_CAPTURE" }).catch(() => {});
        }
        if (typeof chrome !== "undefined" && chrome.storage && chrome.storage.local) {
          chrome.storage.local.set({ isPaused });
        }
        renderPill();
      };
    }

    const bookmarkBtn = shadowRoot.getElementById("btn-bookmark");
    if (bookmarkBtn) {
      bookmarkBtn.onclick = async (e) => {
        e.stopPropagation();
        if (isPaused || slideCount === 0) return;
        const currentSlideNum = slideCount;
        await sendBgMessage({
          action: "CAPTURE_BOOKMARK",
          lectureId: activeLectureId,
          slideId: activeSlideId,
          time: formatTime(seconds),
        });
        showToast(`Slide ${currentSlideNum} bookmarked`);
      };
    }

    const stopBtn = shadowRoot.getElementById("btn-stop");
    if (stopBtn) {
      stopBtn.onclick = (e) => {
        e.stopPropagation();
        showConfirmModal = true;
        renderModals();
      };
    }
  }

  function renderModals() {
    if (!shadowRoot) return;
    const slot = shadowRoot.getElementById("modal-slot");
    if (!slot) return;

    if (!showOnboardingModal && !showConfirmModal) {
      slot.innerHTML = "";
      return;
    }

    if (showOnboardingModal) {
      slot.innerHTML = `
        <div id="onboarding-backdrop" class="modal-backdrop">
          <div class="onboarding-card">
            <div class="onboarding-header" style="justify-content: flex-end;">
              <button id="btn-onboarding-close" class="btn-close-modal" title="Cancel & Close">
                ✕
              </button>
            </div>
            <h2 class="onboarding-title">Your lecture, on your device</h2>
            <p class="onboarding-subtitle">
              Create slide-by-slide study notes without a meeting bot or a paid plan.
            </p>

            <div class="onboarding-section-title">What is captured</div>
            <p class="onboarding-section-desc">
              Available live captions and shared slides from the meeting you choose.
            </p>

            <div class="onboarding-section-title">What is not captured</div>
            <p class="onboarding-section-desc">
              No microphone or camera recording.<br/>
              No unrelated tabs or private messages.
            </p>

            <div class="stays-device-box">
              <div class="stays-device-title">Stays on this device</div>
              <p class="stays-device-desc">
                Captures and AI notes are stored and processed locally. You control export and deletion.
              </p>
            </div>

            <p class="onboarding-footer-note">
              Before each session, confirm that the instructor has allowed capture for personal study.
            </p>

            <button id="btn-onboarding-continue" class="btn-continue">
              Continue
            </button>
          </div>
        </div>
      `;

      const closeOnboardingBtn = shadowRoot.getElementById("btn-onboarding-close");
      if (closeOnboardingBtn) {
        closeOnboardingBtn.onclick = () => {
          showOnboardingModal = false;
          renderModals();
        };
      }

      const onboardingBackdrop = shadowRoot.getElementById("onboarding-backdrop");
      if (onboardingBackdrop) {
        onboardingBackdrop.onclick = (e) => {
          if (e.target === onboardingBackdrop) {
            showOnboardingModal = false;
            renderModals();
          }
        };
      }

      const continueBtn = shadowRoot.getElementById("btn-onboarding-continue");
      if (continueBtn) {
        continueBtn.onclick = async () => {
          showOnboardingModal = false;
          renderModals();

          isCapturing = true;
          isPaused = false;
          seconds = 0;
          slideCount = 0;
          activeSlideId = null;

          const startRes = await sendBgMessage({
            action: "START_CAPTURE_SESSION",
            subject: pendingSubject,
            tabTitle: document.title,
          });

          activeLectureId = startRes?.lectureId || `lecture-dev-${Date.now()}`;

          if (typeof chrome === "undefined" || !chrome.runtime?.sendMessage) {
            localStorage.setItem(
              "jotdown-extension-state",
              JSON.stringify({
                isCapturing: true,
                isPaused: false,
                activeLectureId,
                slideCount: 0,
                wordCount: 0,
                subject: pendingSubject,
              })
            );
          }

          startTimer();
          renderPill();

          // Immediately capture Slide 1, then begin 2.5s slide change detection + live caption scraping
          await captureImmediateFirstSlide();
          startSlideDetector();
          startCaptionScraper();
        };
      }
      return;
    }

    if (showConfirmModal) {
      slot.innerHTML = `
        <div id="confirm-backdrop" class="modal-backdrop">
          <div class="confirm-modal">
            <h3 class="modal-title">Stop capture?</h3>
            <p class="modal-body">
              No more captions or slides will be captured. What you've captured stays on this device for review.
            </p>
            <div class="modal-actions">
              <button id="modal-btn-keep" class="modal-btn-cancel">Keep capturing</button>
              <button id="modal-btn-confirm" class="modal-btn-stop">Stop & review</button>
            </div>
          </div>
        </div>
      `;

      const keepBtn = shadowRoot.getElementById("modal-btn-keep");
      if (keepBtn) {
        keepBtn.onclick = () => {
          showConfirmModal = false;
          renderModals();
        };
      }

      const confirmBackdrop = shadowRoot.getElementById("confirm-backdrop");
      if (confirmBackdrop) {
        confirmBackdrop.onclick = (e) => {
          if (e.target === confirmBackdrop) {
            showConfirmModal = false;
            renderModals();
          }
        };
      }

      const confirmBtn = shadowRoot.getElementById("modal-btn-confirm");
      if (confirmBtn) {
        confirmBtn.onclick = async () => {
          const finalLectureId = activeLectureId;
          const finalDuration = formatTime(seconds);

          // Flush a recently stabilized final slide (e.g. last slide before clicking Stop)
          if (candidateDataUrl && candidateLuma && Date.now() - candidateSince >= 1000) {
            await commitSlide(candidateDataUrl, candidateLuma);
          }
          scanMeetCaptions();

          stopCaptionScraper();
          stopSlideDetector();
          stopTimer();

          isCapturing = false;
          isPaused = false;
          showConfirmModal = false;
          showOnboardingModal = false;
          activeLectureId = null;
          activeSlideId = null;

          renderModals();
          renderPill();

          if (typeof chrome !== "undefined" && chrome.runtime && chrome.runtime.sendMessage) {
            await sendBgMessage({
              action: "STOP_CAPTURE_SESSION",
              lectureId: finalLectureId,
              duration: finalDuration,
            });
            await sendBgMessage({
              action: "OPEN_DASHBOARD",
              afterCapture: true,
              lectureId: finalLectureId,
            });
          } else {
            localStorage.removeItem("jotdown-extension-state");
            window.open("/index.html?captured=1", "_blank");
          }
        };
      }
    }
  }

  function handleStartCaptureRequest(state) {
    createHost();
    if (state && state.subject) pendingSubject = state.subject;

    showOnboardingModal = true;
    showConfirmModal = false;
    renderModals();
  }

  function handleStopCaptureRequest() {
    createHost();
    showConfirmModal = true;
    showOnboardingModal = false;
    renderModals();
  }

  function cleanupSession() {
    stopCaptionScraper();
    stopSlideDetector();
    stopTimer();
    isCapturing = false;
    isPaused = false;
    showConfirmModal = false;
    activeLectureId = null;
    activeSlideId = null;
    renderModals();
    renderPill();
  }

  // Extension runtime wiring
  if (typeof chrome !== "undefined" && chrome.runtime && chrome.runtime.onMessage) {
    chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
      if (message.action === "START_CAPTURE") {
        handleStartCaptureRequest(message.state);
        sendResponse({ status: "onboarding_modal_shown" });
      } else if (message.action === "STOP_CAPTURE") {
        handleStopCaptureRequest();
        sendResponse({ status: "modal_shown" });
      }
    });

    // Restore active capture if this tab was reloaded mid-session
    chrome.runtime.sendMessage({ action: "GET_TAB_ID" }, (res) => {
      if (chrome.runtime.lastError) return;
      myTabId = res?.tabId ?? null;

      if (chrome.storage && chrome.storage.local && myTabId !== null) {
        chrome.storage.local.get(
          [
            "isCapturing",
            "isPaused",
            "capturingTabId",
            "activeLectureId",
            "activeSlideId",
            "slideCount",
            "startTime",
            "audioFallbackActive",
          ],
          (result) => {
            if (result.isCapturing && result.capturingTabId === myTabId && result.activeLectureId) {
              isCapturing = true;
              isPaused = Boolean(result.isPaused);
              audioFallbackActive = Boolean(result.audioFallbackActive);
              activeLectureId = result.activeLectureId;
              activeSlideId = result.activeSlideId || null;
              slideCount = result.slideCount || 0;
              seconds = result.startTime
                ? Math.max(0, Math.floor((Date.now() - result.startTime) / 1000))
                : 0;
              createHost();
              startTimer();
              renderPill();
              startSlideDetector();
              startCaptionScraper();
            }
          }
        );
      }
    });

    if (chrome.storage && chrome.storage.onChanged) {
      chrome.storage.onChanged.addListener((changes, areaName) => {
        if (areaName !== "local") return;
        if (changes.isCapturing && changes.isCapturing.newValue === false) {
          cleanupSession();
        } else if (
          changes.capturingTabId &&
          myTabId !== null &&
          changes.capturingTabId.newValue !== myTabId &&
          isCapturing
        ) {
          cleanupSession();
        } else if (changes.isPaused && isCapturing) {
          isPaused = Boolean(changes.isPaused.newValue);
          renderPill();
        } else if (changes.audioFallbackActive && isCapturing) {
          audioFallbackActive = Boolean(changes.audioFallbackActive.newValue);
          renderPill();
        }
      });
    }
  }

  // Local dev test hook
  window.addEventListener("jotdown-start-capture", (e) => {
    handleStartCaptureRequest(e.detail);
  });
})();
