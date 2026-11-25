// JotDown Extension - Real Slide Detection Engine, Google Meet Live Caption Scraper,
// Draggable In-Call Indicator, Onboarding & Stop Confirmation Modals (Manifest V3)

(function () {
  if (window.__JOTDOWN_CONTENT_SCRIPT_LOADED__) return;
  window.__JOTDOWN_CONTENT_SCRIPT_LOADED__ = true;

  // --- Detection & Scraping Constants ---
  const SAMPLE_INTERVAL_MS = 700;
  const DIFF_GRID_W = 64;
  const DIFF_GRID_H = 36;
  const DIFF_PIXEL_DELTA = 14; // >=14/255 (~5.5%) local structural luminance shift (mean-normalized)
  const DIFF_MEAN_THRESHOLD = 0.035; // >3.5% mean structural delta
  const DIFF_CHANGED_RATIO = 0.045; // >4.5% of 64x36 blocks changed (catches same-template text slides, ignores tiny pointer/underline)
  const STABLE_MEAN_DELTA = 0.025; // <=2.5% self-diff for dwell stability
  const STABLE_CHANGED_RATIO = 0.02; // <=2% changed blocks for dwell stability
  const DWELL_TIME_MS = 2200; // >=2.2s persistence before committing new slide (prevents transition/shimmer spam)
  const MIN_SLIDE_INTERVAL_MS = 6000; // >=6s cooldown between automatic slides (prevents rapid micro-slides)
  const MAX_SNAPSHOT_WIDTH = 1280;
  const CAPTION_DEBOUNCE_MS = 650;
  const CAPTION_MISSING_HINT_MS = 10000;
  const CAPTION_MUTATION_THROTTLE_MS = 200;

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
    "closed_caption_off",
    "closed_caption_disabled",
    "subtitles",
    "language",
    "text_fields",
    "tune",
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
  let slideWordCount = 0;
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
  let lastSlideCommitTime = 0;
  let lastPresentationVideo = null;

  // Caption scraper state
  let captionObserver = null;
  let pipCaptionObserver = null;
  let pipEnterHandler = null;
  let captionScanInterval = null;
  let captionScanThrottleTimer = null;
  let captionHintTimeout = null;
  let captionRetryTimers = [];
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
  diffCanvas.width = DIFF_GRID_W;
  diffCanvas.height = DIFF_GRID_H;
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
      diffCtx.drawImage(source, 0, 0, sw, sh, 0, 0, DIFF_GRID_W, DIFF_GRID_H);
      const pixels = diffCtx.getImageData(0, 0, DIFF_GRID_W, DIFF_GRID_H).data;
      const count = DIFF_GRID_W * DIFF_GRID_H;
      const luma = new Uint8Array(count);
      for (let i = 0, p = 0; i < count; i++, p += 4) {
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
    // Subtract global brightness/exposure shift so WebRTC adaptive bitrate or color shifts
    // never trigger false-positive duplicate slides, while text/layout swaps stand out sharply.
    let meanDiffSum = 0;
    for (let i = 0; i < a.length; i++) {
      meanDiffSum += a[i] - b[i];
    }
    const globalShift = meanDiffSum / a.length;

    let sum = 0;
    let changed = 0;
    for (let i = 0; i < a.length; i++) {
      const diff = Math.abs(a[i] - b[i] - globalShift);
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
    // 0. Sticky lock: if we already locked onto an active presentation <video> and it is still live,
    // keep tracking it even when the Meet tab is in the background or resized (e.g. DevTools / large grid).
    if (
      lastPresentationVideo &&
      lastPresentationVideo.isConnected &&
      !lastPresentationVideo.ended &&
      lastPresentationVideo.readyState >= 2 &&
      lastPresentationVideo.videoWidth >= 320 &&
      lastPresentationVideo.videoHeight >= 180
    ) {
      const ownerDoc = lastPresentationVideo.ownerDocument || document;
      if (ownerDoc.hidden) {
        return lastPresentationVideo;
      }
      const r = lastPresentationVideo.getBoundingClientRect();
      if (r.width >= 200 && r.height >= 120) {
        return lastPresentationVideo;
      }
    }

    const docs = getActiveDocuments();
    let best = null;
    let bestScore = 0;

    for (const doc of docs) {
      const isPip = doc !== document;
      const win = doc.defaultView || window;

      // 1. Check explicit presentation / screen-share container attributes if present
      if (isMeetPage()) {
        const presContainer = doc.querySelector(
          '[data-requested-participant-id*="presentation" i], [data-is-presentation="true"], [data-participant-id*="presentation" i], [aria-label*="presentation" i], [aria-label*="presenting" i]'
        );
        if (presContainer) {
          const v = presContainer.querySelector("video");
          if (v && v.readyState >= 2 && !v.ended && v.videoWidth >= 320 && v.videoHeight >= 180) {
            lastPresentationVideo = v;
            return v;
          }
        }
      }

      const candidates = [];
      const videos = Array.from(doc.querySelectorAll("video"));
      for (const v of videos) {
        if (v.readyState < 2 || v.ended || v.videoWidth < 320 || v.videoHeight < 180) continue;

        const rect = v.getBoundingClientRect();
        const streamArea = v.videoWidth * v.videoHeight;

        if (!isPip && !doc.hidden) {
          if (isMeetPage()) {
            // In Google Meet main view, a presentation video occupies the primary stage (>=26% width, >=22% height).
            // Accepts split layouts (39-person grid + DevTools) while rejecting small participant webcam tiles.
            const minW = Math.max(260, win.innerWidth * 0.26);
            const minH = Math.max(150, win.innerHeight * 0.22);
            if (rect.width < minW || rect.height < minH) continue;
          } else {
            if (rect.width < 160 || rect.height < 90) continue;
          }
          if (rect.bottom < 0 || rect.top > win.innerHeight) continue;
        } else if (isPip) {
          if (rect.width < 80 || rect.height < 45) continue;
        } else if (doc.hidden && isMeetPage()) {
          // When Google Meet tab is hidden in background, presentation streams drop as low as 480x270
          if (v.videoWidth < 480) continue;
        }

        const displayArea = Math.max(1, rect.width * rect.height);
        const score = isPip || doc.hidden ? streamArea : Math.max(displayArea, streamArea * 0.25);
        candidates.push({ v, score, displayArea, streamArea });
      }

      if (candidates.length === 0) continue;
      candidates.sort((a, b) => b.score - a.score);

      // In Google Meet, if 2+ videos have nearly identical large display areas (e.g. 2-person equal webcam split with no presentation),
      // only accept the top video if its stream resolution is significantly larger (screen share) or it dominates the layout.
      if (isMeetPage() && candidates.length >= 2 && !isPip && !doc.hidden) {
        const top = candidates[0];
        const second = candidates[1];
        const areaRatio = top.displayArea / Math.max(1, second.displayArea);
        const streamRatio = top.streamArea / Math.max(1, second.streamArea);
        if (areaRatio < 1.35 && streamRatio < 1.35) {
          continue;
        }
      }

      if (candidates[0].score > bestScore) {
        bestScore = candidates[0].score;
        best = candidates[0].v;
      }
    }
    lastPresentationVideo = best;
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

  async function sampleCurrentFrame(options = {}) {
    const { allowFallback = false, video: providedVideo } = options;

    // Primary: direct presentation <video> frame capture
    const video = providedVideo !== undefined ? providedVideo : findPresentationVideo();
    if (video) {
      const luma = computeGrayscaleLuma(video, video.videoWidth, video.videoHeight);
      if (luma) {
        return {
          luma,
          isPresentation: true,
          getDataUrl: () => encodeCanvasSnapshot(video, video.videoWidth, video.videoHeight),
        };
      }
    }

    // In Google Meet, if no screen share or presentation is actively running,
    // do NOT fall back to screenshotting on every sample tick (prevents webcam flicker spam).
    // Only capture tab screenshot if allowFallback is true (initial Slide 1, or 5-min discussion chapter)
    if (isMeetPage() && !allowFallback) {
      return null;
    }

    // Fallback: visible tab screenshot via background.js (for meeting grid, discussion stage, or non-Meet demo tabs)
    const tabRes = await sendBgMessage({ action: "CAPTURE_VISIBLE_TAB" });
    if (tabRes && tabRes.dataUrl) {
      const img = await loadImageFromDataUrl(tabRes.dataUrl);
      if (img) {
        const luma = computeGrayscaleLuma(img, img.naturalWidth, img.naturalHeight);
        if (luma) {
          return {
            luma,
            isPresentation: false,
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

    lastSlideCommitTime = Date.now();

    // Finalize any spoken captions on the previous slide before advancing activeSlideId
    if (activeSlideId) {
      scanMeetCaptions();
      flushAllPendingCaptions();
    }

    committedLuma = luma;
    candidateLuma = null;
    candidateSince = 0;
    slideWordCount = 0;

    const res = await sendBgMessage({
      action: "CAPTURE_SLIDE",
      lectureId: activeLectureId,
      imageDataUrl,
      time: formatTime(seconds),
    });

    if (res && res.status === "saved") {
      slideCount = res.slideNumber;
      activeSlideId = res.slideId;
      advanceCaptionSlideBoundary(activeSlideId);
      renderPill();
    } else if (typeof chrome === "undefined" || !chrome.runtime?.sendMessage) {
      // Dev-browser fallback
      slideCount++;
      activeSlideId = `dev-s${slideCount}`;
      advanceCaptionSlideBoundary(activeSlideId);
      renderPill();
    }
  }

  async function captureImmediateFirstSlide() {
    if (!isCapturing || !activeLectureId) return;
    isSamplingFrame = true;
    try {
      const frame = await sampleCurrentFrame({ allowFallback: true });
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
      const now = Date.now();
      const video = findPresentationVideo();

      if (video) {
        // PRESENTATION MODE: Screen share / PPT / Google Slides actively running
        const frame = await sampleCurrentFrame({ video, allowFallback: false });
        if (!frame) return;

        if (!committedLuma) {
          await commitSlide(frame.getDataUrl(), frame.luma);
          return;
        }

        if (!isSlideChanged(frame.luma, committedLuma)) {
          // Visually back to current slide -> discard transient candidate
          candidateLuma = null;
          candidateSince = 0;
          return;
        }

        if (!candidateLuma || !isCandidateStable(frame.luma, candidateLuma)) {
          // New transition or still animating/annotating -> reset dwell timer to latest frame
          candidateLuma = frame.luma;
          candidateSince = now;
          return;
        }

        // Candidate remained stable for >= DWELL_TIME_MS -> commit the SETTLED current frame
        // (never a stale mid-transition frame) so subsequent ticks match committedLuma cleanly.
        if (now - candidateSince >= DWELL_TIME_MS) {
          if (now - lastSlideCommitTime < MIN_SLIDE_INTERVAL_MS && committedLuma) {
            return;
          }
          await commitSlide(frame.getDataUrl(), frame.luma);
        }
      } else {
        // DISCUSSION / MEETING MODE: No presentation video shared (camera grid / verbal lecture)
        // 1. Ensure Slide 1 gets an initial snapshot if not yet committed
        if (!committedLuma) {
          const frame = await sampleCurrentFrame({ video: null, allowFallback: true });
          if (frame && frame.luma) {
            await commitSlide(frame.getDataUrl(), frame.luma);
          }
          return;
        }

        // 2. Adaptive Chapter Segmentation: Every 5 mins of continuous discussion with spoken content,
        // create a fresh segment milestone with an updated call snapshot
        const DISCUSSION_CHAPTER_INTERVAL_MS = 5 * 60 * 1000;
        if (now - lastSlideCommitTime >= DISCUSSION_CHAPTER_INTERVAL_MS && slideWordCount >= 180) {
          const frame = await sampleCurrentFrame({ video: null, allowFallback: true });
          if (frame && frame.luma) {
            await commitSlide(frame.getDataUrl(), frame.luma);
          }
        }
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
    lastPresentationVideo = null;
    slideWordCount = 0;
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

    // Filter out nested containers so we never process both parent and child
    const list = Array.from(found);
    return list.filter((el) => !list.some((other) => other !== el && other.contains(el)));
  }

  const speakerAvatarCache = new Map();
  const AVATAR_MISS_TTL_MS = 30000;

  function cacheSpeakerAvatar(speaker, url) {
    if (!speaker || speaker === "Speaker") return;
    speakerAvatarCache.set(speaker.toLowerCase().trim(), { url, ts: Date.now() });
  }

  function resolveSpeakerAvatar(speaker, wrapper) {
    if (wrapper) {
      const img = wrapper.querySelector("img");
      if (img && img.src && !img.src.startsWith("data:")) {
        cacheSpeakerAvatar(speaker, img.src);
        return img.src;
      }
    }

    if (!speaker || speaker === "Speaker") return null;
    const key = speaker.toLowerCase().trim();
    const cached = speakerAvatarCache.get(key);
    if (cached) {
      if (cached.url) return cached.url;
      if (Date.now() - cached.ts < AVATAR_MISS_TTL_MS) return null;
    }

    try {
      const docs = getActiveDocuments();
      const safe = typeof CSS !== "undefined" && CSS.escape ? CSS.escape(speaker) : speaker.replace(/"/g, '\\"');
      for (const doc of docs) {
        // Look for participant cards, video tiles, or attendee lists matching the speaker
        const match = doc.querySelector(
          `img[alt*="${safe}" i], [aria-label*="${safe}" i] img, [data-self-name*="${safe}" i] img`
        );
        if (match && match.src && !match.src.startsWith("data:")) {
          cacheSpeakerAvatar(speaker, match.src);
          return match.src;
        }

        if (key === "you") {
          const selfImg = doc.querySelector(
            '[data-self-name] img, [aria-label*="(You)" i] img, button[aria-label*="Google Account" i] img, img[alt*="Google Account" i]'
          );
          if (selfImg && selfImg.src && !selfImg.src.startsWith("data:")) {
            cacheSpeakerAvatar(speaker, selfImg.src);
            return selfImg.src;
          }
        }
      }
    } catch {
      // Ignore
    }
    // Cache negative lookup for 30s so letter-avatar speakers don't trigger repeated full-DOM scans
    cacheSpeakerAvatar(speaker, null);
    return null;
  }

  let lastCaptionToggleAt = 0;

  function clearCaptionRetryTimers() {
    for (const id of captionRetryTimers) {
      window.clearTimeout(id);
    }
    captionRetryTimers = [];
  }

  function ensureMeetCaptionsEnabled() {
    if (!isMeetPage()) return;
    clearCaptionRetryTimers();

    function tryClickCaptionButton() {
      if (!isCapturing || hasDetectedCaptions) return true;
      // Never click twice within 4s (Meet may not have updated aria state yet -> would toggle captions back off)
      if (Date.now() - lastCaptionToggleAt < 4000) return true;

      try {
        const docs = getActiveDocuments();
        for (const doc of docs) {
          // Only match real clickable buttons — never generic [data-tooltip] wrappers or caption settings buttons
          const buttons = Array.from(
            doc.querySelectorAll(
              'button[jsname="r8qRAd"], button[aria-label*="caption" i], button[aria-label*="subtitle" i], [role="button"][aria-label*="caption" i]'
            )
          );
          for (const btn of buttons) {
            if (btn.closest("#jotdown-overlay-root")) continue;
            const label = (
              btn.getAttribute("aria-label") ||
              btn.getAttribute("data-tooltip") ||
              ""
            ).toLowerCase();
            // Skip caption settings / language / formatting buttons
            if (
              label.includes("setting") ||
              label.includes("language") ||
              label.includes("font") ||
              label.includes("size") ||
              label.includes("color") ||
              label.includes("translat") ||
              label.includes("option") ||
              label.includes("menu")
            ) {
              continue;
            }

            const pressed = btn.getAttribute("aria-pressed");
            // Already enabled -> done
            if (
              pressed === "true" ||
              label.includes("turn off") ||
              label.includes("i-off") ||
              label.includes("disable")
            ) {
              return true;
            }
            // Currently off -> click to enable
            if (
              pressed === "false" ||
              label.includes("turn on") ||
              label.includes("i-on") ||
              label.includes("enable") ||
              btn.getAttribute("jsname") === "r8qRAd"
            ) {
              lastCaptionToggleAt = Date.now();
              btn.click();
              return true;
            }
          }
        }
      } catch {
        // Ignore
      }
      return false;
    }

    if (!tryClickCaptionButton()) {
      for (const delay of [500, 1500, 3000, 5500, 8500]) {
        const tid = window.setTimeout(() => {
          if (tryClickCaptionButton()) {
            clearCaptionRetryTimers();
          }
        }, delay);
        captionRetryTimers.push(tid);
      }
    }
  }

  function extractCaptionEntries(container) {
    const entries = [];

    // 1. Prefer outer speaker-turn containers to avoid duplicate inner matches
    const turnBlocks = Array.from(container.querySelectorAll(".nMcdL, .TBMuR, [data-speaker-id]"));
    const rawBlocks =
      turnBlocks.length > 0
        ? turnBlocks
        : Array.from(container.querySelectorAll('[jsname="tgaKEf"], .bh44bd, .ygicle'));

    // Filter out any nested block contained inside another matched block so we never double-count
    const blocks = rawBlocks.filter(
      (b) => !rawBlocks.some((other) => other !== b && other.contains(b))
    );

    if (blocks.length > 0) {
      blocks.forEach((block) => {
        const wrapper = turnBlocks.length > 0 ? block : block.parentElement || block;
        let speaker = "Speaker";
        let avatarUrl = null;

        const imgEl = wrapper.querySelector("img");
        if (imgEl) {
          const alt = (imgEl.getAttribute("alt") || "").trim();
          if (alt && alt.toLowerCase() !== "profile photo" && alt.toLowerCase() !== "avatar") {
            speaker = alt;
          }
          if (imgEl.src && !imgEl.src.startsWith("data:")) {
            avatarUrl = imgEl.src;
          }
        }

        const nameEl = wrapper.querySelector(".NWpY1d, .zs7s8d, .KcIKyf, [data-self-name], [data-name]");
        if (nameEl) {
          const txt = (nameEl.textContent || "").trim();
          if (txt && txt.length <= 50) {
            speaker = txt;
          }
        }
        speaker = speaker.trim() || "Speaker";

        if (!avatarUrl) {
          avatarUrl = resolveSpeakerAvatar(speaker, wrapper);
        } else {
          cacheSpeakerAvatar(speaker, avatarUrl);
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
          entries.push({ node: block, speaker, avatarUrl, text });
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
      let avatarUrl = null;
      let text = "";
      const imgInChild = child.querySelector("img");
      if (imgInChild && imgInChild.src && !imgInChild.src.startsWith("data:")) {
        avatarUrl = imgInChild.src;
        const alt = (imgInChild.getAttribute("alt") || "").trim();
        if (alt && alt.toLowerCase() !== "profile photo" && alt.toLowerCase() !== "avatar") {
          speaker = alt;
        }
      }
      if (lines.length >= 2 && lines[0].length <= 42) {
        speaker = lines[0];
        text = lines.slice(1).join(" ");
      } else {
        text = lines.join(" ");
      }

      if (!avatarUrl) {
        avatarUrl = resolveSpeakerAvatar(speaker, child);
      } else {
        cacheSpeakerAvatar(speaker, avatarUrl);
      }

      if (!isIgnoredUiText(text)) {
        entries.push({ node: child, speaker, avatarUrl, text });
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

  function cleanCaptionSlice(raw) {
    return (raw || "").replace(/^[\s.,;:!?–—-]+/, "").trim();
  }

  // Collapse consecutive word or short-phrase repetition loops (e.g. "Matthew, Matthew, Matthew..." or "EA EAR EA EAR")
  function collapseStutterLoops(text) {
    const words = (text || "").trim().split(/\s+/).filter(Boolean);
    if (words.length <= 2) return (text || "").trim();

    const out = [];
    let runLen = 0;
    for (const w of words) {
      const nw = normalizeWord(w);
      if (out.length > 0 && nw && nw === normalizeWord(out[out.length - 1])) {
        runLen++;
        if (runLen >= 1 && nw.length >= 3) continue;
        if (runLen >= 2) continue;
      } else {
        runLen = 0;
      }
      out.push(w);
    }

    let current = out;
    for (const n of [2, 3, 4]) {
      if (current.length < n * 3) continue;
      const cleaned = [];
      let i = 0;
      while (i < current.length) {
        if (i + n * 3 <= current.length) {
          let repeat = true;
          for (let j = 0; j < n; j++) {
            const w0 = normalizeWord(current[i + j]);
            const w1 = normalizeWord(current[i + n + j]);
            const w2 = normalizeWord(current[i + 2 * n + j]);
            if (!w0 || w0 !== w1 || w0 !== w2) {
              repeat = false;
              break;
            }
          }
          if (repeat) {
            for (let j = 0; j < n; j++) cleaned.push(current[i + j]);
            const pattern = current.slice(i, i + n).map(normalizeWord);
            i += n;
            while (i + n <= current.length) {
              let matchNext = true;
              for (let j = 0; j < n; j++) {
                if (normalizeWord(current[i + j]) !== pattern[j]) {
                  matchNext = false;
                  break;
                }
              }
              if (matchNext) i += n;
              else break;
            }
            continue;
          }
        }
        cleaned.push(current[i]);
        i++;
      }
      current = cleaned;
    }

    return current.join(" ");
  }

  // Determine how many old words Google Meet trimmed off the very front (top) of a caption DOM node between ticks.
  // Returns:
  //   0  -> front of the DOM node did not move (cumulative node growth / tail ASR revision)
  //   k  -> Meet scrolled/trimmed exactly k words off the front of prevWords
  //  -1  -> completely disjoint new text block
  function computeFrontTrim(prevWords, nextWords) {
    if (prevWords.length === 0 || nextWords.length === 0) return 0;

    // 1. Check if the first 2-3 words at index 0 are unchanged
    const checkLen = Math.min(3, prevWords.length, nextWords.length);
    let sameStart = true;
    for (let i = 0; i < checkLen; i++) {
      if (!wordsMatch(prevWords[i], nextWords[i])) {
        sameStart = false;
        break;
      }
    }
    if (sameStart) return 0;

    // 2. If index 0 changed, find where the new front (nextWords[0..anchorLen]) sits inside prevWords
    for (const anchorLen of [4, 3, 2]) {
      if (nextWords.length < anchorLen || prevWords.length < anchorLen) continue;
      for (let k = 1; k <= prevWords.length - anchorLen; k++) {
        let ok = true;
        for (let i = 0; i < anchorLen; i++) {
          if (!wordsMatch(prevWords[k + i], nextWords[i])) {
            ok = false;
            break;
          }
        }
        if (ok) return k;
      }
    }

    // 3. If prevWords was very short (1-5 interim words rewritten by ASR), treat as in-place revision (0 trim)
    if (prevWords.length <= 5) return 0;

    // 4. If nextWords dropped dramatically in length and has no front overlap, Meet cleared the block
    if (nextWords.length < prevWords.length * 0.5) return -1;

    return 0;
  }

  // Immediately lock the word boundary on all mounted caption DOM nodes when a new slide is committed
  function advanceCaptionSlideBoundary(newSlideId) {
    if (!newSlideId) return;
    const containers = findCaptionContainers();
    for (const container of containers) {
      const entries = extractCaptionEntries(container);
      for (const { node, speaker, avatarUrl, text: fullText } of entries) {
        const words = (fullText || "").trim().split(/\s+/).filter(Boolean);
        let record = captionNodeState.get(node);
        if (!record) {
          record = {
            segmentId: null,
            slideId: newSlideId,
            speaker,
            avatarUrl: avatarUrl || null,
            slideStartWordIndex: words.length,
            committedPrefix: "",
            lastFullText: fullText,
            text: "",
            lastSentText: "",
            time: formatTime(seconds),
          };
          captionNodeState.set(node, record);
        } else if (record.slideId !== newSlideId) {
          if (record.segmentId) {
            const stale = pendingCaptionFlushes.get(record.segmentId);
            if (stale) {
              window.clearTimeout(stale.timer);
              flushCaptionRecord(stale.record);
              pendingCaptionFlushes.delete(record.segmentId);
            }
          }
          record.slideId = newSlideId;
          record.slideStartWordIndex = words.length;
          record.committedPrefix = "";
          record.lastFullText = fullText;
          record.speaker = speaker;
          record.avatarUrl = avatarUrl || record.avatarUrl || null;
          record.segmentId = null;
          record.text = "";
          record.lastSentText = "";
          record.time = formatTime(seconds);
        }
      }
    }
  }

  function flushCaptionRecord(record) {
    if (!record || !activeLectureId || !record.segmentId || !record.text) return;
    const cleanedText = collapseStutterLoops(record.text);
    if (!cleanedText || cleanedText === record.lastSentText) return;

    const prevWordsCount = record.lastSentText
      ? record.lastSentText.trim().split(/\s+/).filter(Boolean).length
      : 0;
    const nextWordsCount = cleanedText.trim().split(/\s+/).filter(Boolean).length;
    if (nextWordsCount > prevWordsCount) {
      slideWordCount += nextWordsCount - prevWordsCount;
    }

    record.lastSentText = cleanedText;
    const dedupKey = `${record.slideId || activeSlideId}:${record.speaker}:${cleanedText}`;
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
        avatarUrl: record.avatarUrl || null,
        text: cleanedText,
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
        clearCaptionRetryTimers();
        if (showCaptionsHint) {
          showCaptionsHint = false;
          renderPill();
        }
      }

      for (const { node, speaker, avatarUrl, text: fullText } of entries) {
        let record = captionNodeState.get(node);

        if (!record) {
          const initialSlice = collapseStutterLoops(cleanCaptionSlice(fullText));
          if (!initialSlice || isIgnoredUiText(initialSlice)) continue;
          captionSeq++;
          record = {
            segmentId: `cap-${Date.now()}-${captionSeq}`,
            slideId: activeSlideId,
            speaker,
            avatarUrl: avatarUrl || null,
            slideStartWordIndex: 0,
            committedPrefix: "",
            lastFullText: fullText,
            text: initialSlice,
            lastSentText: "",
            time: formatTime(seconds),
          };
          captionNodeState.set(node, record);
        } else if (record.slideId !== activeSlideId) {
          // Slide changed while this speaker's DOM node stayed mounted:
          // flush previous slide's pending segment and lock startIdx at the end of previous slide's words
          if (record.segmentId) {
            const stale = pendingCaptionFlushes.get(record.segmentId);
            if (stale) {
              window.clearTimeout(stale.timer);
              flushCaptionRecord(stale.record);
              pendingCaptionFlushes.delete(record.segmentId);
            }
          }

          const prevWords = (record.lastFullText || "").trim().split(/\s+/).filter(Boolean);
          const nextWords = (fullText || "").trim().split(/\s+/).filter(Boolean);
          const frontTrim = computeFrontTrim(prevWords, nextWords);

          let startIdx = 0;
          if (frontTrim >= 0) {
            const expectedIdx = Math.max(0, prevWords.length - frontTrim);
            startIdx = Math.min(nextWords.length, expectedIdx);
            // Fine-tune within a tight +-6 word window around expectedIdx (never jumps back into old slides)
            for (let trim = 0; trim <= Math.min(2, prevWords.length - 1); trim++) {
              const pLen = prevWords.length - trim;
              let matched = false;
              for (const aLen of [3, 2]) {
                if (pLen < aLen || nextWords.length < aLen) continue;
                const lo = Math.max(0, expectedIdx - 6);
                const hi = Math.min(nextWords.length - aLen, expectedIdx + 6);
                for (let pos = hi; pos >= lo; pos--) {
                  let ok = true;
                  for (let i = 0; i < aLen; i++) {
                    if (!wordsMatch(prevWords[pLen - aLen + i], nextWords[pos + i])) {
                      ok = false;
                      break;
                    }
                  }
                  if (ok) {
                    startIdx = pos + aLen;
                    matched = true;
                    break;
                  }
                }
                if (matched) break;
              }
              if (matched) break;
            }
          }

          record.slideId = activeSlideId;
          record.slideStartWordIndex = startIdx;
          record.committedPrefix = "";
          record.lastFullText = fullText;
          record.speaker = speaker;
          record.avatarUrl = avatarUrl || record.avatarUrl || null;
          record.segmentId = null;
          record.text = "";
          record.lastSentText = "";

          const deltaSlice = collapseStutterLoops(cleanCaptionSlice(nextWords.slice(startIdx).join(" ")));
          if (!deltaSlice || isIgnoredUiText(deltaSlice)) continue;

          captionSeq++;
          record.segmentId = `cap-${Date.now()}-${captionSeq}`;
          record.text = deltaSlice;
          record.time = formatTime(seconds);
        } else {
          if (record.lastFullText === fullText && record.speaker === speaker) continue;

          const prevWords = (record.lastFullText || "").trim().split(/\s+/).filter(Boolean);
          const nextWords = (fullText || "").trim().split(/\s+/).filter(Boolean);
          const frontTrim = computeFrontTrim(prevWords, nextWords);

          if (frontTrim === 0) {
            // Front of the DOM node did not move; clamp start index if ASR consolidated tail tokens right at slide start
            if (nextWords.length < record.slideStartWordIndex) {
              record.slideStartWordIndex = nextWords.length;
            }
          } else if (frontTrim > 0) {
            // Meet scrolled/trimmed frontTrim old words off the top of the DOM node
            if (record.slideStartWordIndex >= frontTrim) {
              record.slideStartWordIndex -= frontTrim;
            } else {
              // Preserve the exact words of the current slide that just scrolled off the top
              const scrolledOff = cleanCaptionSlice(
                prevWords.slice(record.slideStartWordIndex, frontTrim).join(" ")
              );
              if (scrolledOff) {
                record.committedPrefix = record.committedPrefix
                  ? `${record.committedPrefix} ${scrolledOff}`.trim()
                  : scrolledOff;
              }
              record.slideStartWordIndex = 0;
            }
          } else {
            // Disjoint new caption block inside the same container while staying on the same slide
            if (record.text) {
              record.committedPrefix = record.text;
            }
            record.slideStartWordIndex = 0;
          }

          record.lastFullText = fullText;
          record.speaker = speaker;
          record.avatarUrl = avatarUrl || record.avatarUrl || null;

          const visibleSlice = cleanCaptionSlice(
            nextWords.slice(record.slideStartWordIndex).join(" ")
          );
          const combined = record.committedPrefix
            ? visibleSlice
              ? `${record.committedPrefix} ${visibleSlice}`.trim()
              : record.committedPrefix
            : visibleSlice;
          const nextSlice = collapseStutterLoops(combined);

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
          scheduleCaptionScan();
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

  function scheduleCaptionScan() {
    if (captionScanThrottleTimer !== null) return;
    captionScanThrottleTimer = window.setTimeout(() => {
      captionScanThrottleTimer = null;
      if (isCapturing && !isPaused) {
        scanMeetCaptions();
      }
    }, CAPTION_MUTATION_THROTTLE_MS);
  }

  function startCaptionScraper() {
    stopCaptionScraper();
    hasDetectedCaptions = false;
    showCaptionsHint = false;

    // Automatically trigger Google Meet captions if not already active
    ensureMeetCaptionsEnabled();

    captionObserver = new MutationObserver(() => {
      if (isCapturing && !isPaused) {
        scheduleCaptionScan();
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
    clearCaptionRetryTimers();
    if (captionScanThrottleTimer !== null) {
      window.clearTimeout(captionScanThrottleTimer);
      captionScanThrottleTimer = null;
    }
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
          sendBgMessage({ action: "CANCEL_CAPTURE_PREP" });
        };
      }

      const onboardingBackdrop = shadowRoot.getElementById("onboarding-backdrop");
      if (onboardingBackdrop) {
        onboardingBackdrop.onclick = (e) => {
          if (e.target === onboardingBackdrop) {
            showOnboardingModal = false;
            renderModals();
            sendBgMessage({ action: "CANCEL_CAPTURE_PREP" });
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
          if (candidateLuma && Date.now() - candidateSince >= 1000) {
            const finalFrame = await sampleCurrentFrame({ allowFallback: false });
            if (finalFrame && finalFrame.luma) {
              await commitSlide(finalFrame.getDataUrl(), finalFrame.luma);
            }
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
