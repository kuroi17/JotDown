// JotDown Extension - Real Slide Detection Engine, Google Meet Live Caption Scraper,
// Draggable In-Call Indicator and Stop Confirmation (Manifest V3)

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
  let isStartingCapture = false;
  let isFinishingCapture = false;
  let isPaused = false;
  let capturedMeetRoomCode = "";
  let meetLeaveClickHandler = null;
  let callEndWatchTimer = null;
  let callEndCheckTimers = [];
  let seconds = 0;
  let slideCount = 0;
  let wordCount = 0;
  let slideWordCount = 0;
  let activeLectureId = null;
  let activeSlideId = null;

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

  // Modal & anti-forget Meet prompt states
  let showConfirmModal = false;
  let showMeetJoinPrompt = false;
  let meetPromptConsentChecked = false;
  let meetPromptSubject = "Computer science";
  let meetPromptCopied = false;
  let meetPromptPollTimer = null;
  let lastCaptionHotkeyAt = 0;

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

  function isElementVisiblyRendered(el, doc) {
    if (!el || !el.isConnected) return false;
    const style = doc.defaultView?.getComputedStyle?.(el);
    if (
      style &&
      (style.display === "none" ||
        style.visibility === "hidden" ||
        parseFloat(style.opacity || "1") < 0.05 ||
        style.pointerEvents === "none")
    ) {
      return false;
    }
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }

  function isMeetCaptionsRegionVisible(docs) {
    for (const doc of docs) {
      const regions = doc.querySelectorAll(
        '[role="region"][aria-label*="caption" i], [role="region"][aria-label*="subtitle" i], .a4cQT'
      );
      for (const el of regions) {
        if (el.closest("#jotdown-overlay-root")) continue;
        if (!isElementVisiblyRendered(el, doc)) continue;
        const rect = el.getBoundingClientRect();
        if (rect.width <= 40 || rect.height <= 16) continue;
        // Never mistake the 2026 Meet "Turn on captions | Translate speech" sub-bar for active captions!
        const rawText = (el.innerText || el.textContent || "").toLowerCase();
        if (rawText.includes("turn on captions") || rawText.includes("translate speech")) {
          continue;
        }
        // Require either a real caption block inside OR a caption region with non-empty content/height
        if (
          el.querySelector(".nMcdL, .TBMuR, .iOzk7, .ygicle, [data-speaker-id]") ||
          rawText.trim().length > 0 ||
          el.matches('[role="region"][aria-label*="caption" i], [role="region"][aria-label*="subtitle" i]')
        ) {
          return true;
        }
      }
    }
    return false;
  }

  function getAccessibleButtonLabel(btn, doc) {
    const parts = [
      btn.getAttribute("aria-label") || "",
      btn.getAttribute("data-tooltip") || "",
      btn.getAttribute("title") || "",
    ];
    const labelledBy = btn.getAttribute("aria-labelledby");
    if (labelledBy) {
      for (const id of labelledBy.split(/\s+/)) {
        const ref = id ? doc.getElementById(id) : null;
        if (ref?.textContent) parts.push(ref.textContent);
      }
    }
    return parts.join(" ").replace(/\s+/g, " ").trim().toLowerCase();
  }

  function getCaptionIconToken(btn) {
    const text = (btn.textContent || "").toLowerCase();
    if (
      /\bclosed_caption_off\b/.test(text) ||
      /\bclosed_caption_disabled\b/.test(text) ||
      /\bsubtitles_off\b/.test(text)
    ) {
      return "off";
    }
    if (
      /\bclosed_caption\b/.test(text) ||
      /\bclosed_caption_add\b/.test(text) ||
      /\bsubtitles\b/.test(text) ||
      /\bspeech_to_text\b/.test(text) ||
      /\bg_translate\b/.test(text) ||
      /\btranslate\b/.test(text)
    ) {
      return "cc";
    }
    return "";
  }

  function isExcludedCaptionControl(label) {
    return (
      label.includes("setting") ||
      label.includes("language") ||
      label.includes("font") ||
      label.includes("size") ||
      label.includes("color") ||
      label.includes("option") ||
      label.includes("menu") ||
      label.includes("format") ||
      label.includes("background") ||
      label.includes("customize")
    );
  }

  function getVisibleElementText(el) {
    let raw = "";
    try {
      const clone = el.cloneNode(true);
      clone
        .querySelectorAll(
          '[aria-hidden="true"], svg, .google-material-icons, .material-icons, [class*="material-symbols"]'
        )
        .forEach((n) => n.remove());
      raw = clone.textContent || "";
    } catch {
      raw = (typeof el.innerText === "string" && el.innerText) || el.textContent || "";
    }
    if (!raw.trim()) {
      raw = (typeof el.innerText === "string" && el.innerText) || el.textContent || "";
    }
    return raw
      .replace(/\b[a-z]+_[a-z_]+\b/gi, " ")
      .replace(/\b(?:subtitles|translate|captions?)\b(?=\s+turn\s+(?:on|off))/gi, " ")
      .replace(/\s+/g, " ")
      .trim()
      .toLowerCase();
  }

  function getButtonCombinedText(btn, doc) {
    const label = getAccessibleButtonLabel(btn, doc);
    const text = getVisibleElementText(btn);
    return `${label} ${text}`.replace(/\s+/g, " ").trim();
  }

  function isReasonableControlSize(rect) {
    return rect.width >= 20 && rect.width <= 480 && rect.height >= 18 && rect.height <= 96;
  }

  function isExplicitTurnOnCaptionsButton(btn, doc) {
    if (btn.closest("#jotdown-overlay-root")) return false;
    const text = getVisibleElementText(btn);
    const label = getAccessibleButtonLabel(btn, doc);
    if (text.includes("translate speech") || label.includes("translate speech")) return false;
    if (isExcludedCaptionControl(label)) return false;

    const exactTexts = [
      "turn on captions",
      "turn on live captions",
      "show captions",
      "enable captions",
      "i-on ang mga caption",
    ];
    if (text.length <= 64 && exactTexts.some((t) => text === t || text.includes(t))) {
      return true;
    }
    if (exactTexts.some((t) => label.includes(t)) && !label.includes("setting")) {
      return true;
    }
    return false;
  }

  function isExplicitTurnOffCaptionsButton(btn, doc) {
    if (btn.closest("#jotdown-overlay-root")) return false;
    const text = getVisibleElementText(btn);
    const label = getAccessibleButtonLabel(btn, doc);
    if (text.includes("translate speech") || label.includes("translate speech")) return false;
    if (isExcludedCaptionControl(label)) return false;

    const exactTexts = [
      "turn off captions",
      "turn off live captions",
      "hide captions",
      "disable captions",
      "i-off ang mga caption",
    ];
    if (text.length <= 64 && exactTexts.some((t) => text === t || text.includes(t))) {
      return true;
    }
    if (exactTexts.some((t) => label.includes(t)) && !label.includes("setting")) {
      return true;
    }
    return false;
  }

  function findExplicitTurnOnCaptionsControl(doc) {
    const semanticSelector =
      'button, [role="button"], [role="menuitem"], [role="menuitemcheckbox"], [role="menuitemradio"], [role="option"], [role="switch"]';

    function pickBestMatching(selector) {
      const candidates = Array.from(doc.querySelectorAll(selector));
      let best = null;
      let bestArea = Infinity;
      for (const el of candidates) {
        if (el.closest("#jotdown-overlay-root")) continue;
        if (!isElementVisiblyRendered(el, doc)) continue;
        const rect = el.getBoundingClientRect();
        if (!isReasonableControlSize(rect)) continue;
        if (!isExplicitTurnOnCaptionsButton(el, doc)) continue;
        const area = rect.width * rect.height;
        // Pick the innermost (smallest) interactive pill, never a giant toolbar wrapper
        if (area < bestArea) {
          best = el;
          bestArea = area;
        }
      }
      return best;
    }

    // Pass 1: Prefer true semantic interactive controls (<button>, [role="button"], [role="menuitem"], [role="switch"])
    const semanticBest = pickBestMatching(semanticSelector);
    if (semanticBest) return semanticBest;

    // Pass 2: Material 3 / Wiz non-button interactive containers ([jsaction], [tabindex="0"])
    const wizBest = pickBestMatching('[jsaction], [tabindex="0"]');
    if (wizBest) {
      const outerSemantic = wizBest.closest(semanticSelector);
      if (outerSemantic && isElementVisiblyRendered(outerSemantic, doc) && isReasonableControlSize(outerSemantic.getBoundingClientRect())) {
        return outerSemantic;
      }
      return wizBest;
    }

    // Pass 3 (TreeWalker fallback): locate the literal "Turn on captions" text node and walk up to its clickable pill
    try {
      const walker = doc.createTreeWalker(doc.body || doc.documentElement, NodeFilter.SHOW_TEXT);
      let node;
      while ((node = walker.nextNode())) {
        const t = (node.nodeValue || "").replace(/\s+/g, " ").trim().toLowerCase();
        if (
          t === "turn on captions" ||
          t === "turn on live captions" ||
          t === "show captions" ||
          t === "enable captions" ||
          t === "i-on ang mga caption"
        ) {
          const parent = node.parentElement;
          if (!parent || parent.closest("#jotdown-overlay-root")) continue;
          if (!isElementVisiblyRendered(parent, doc)) continue;

          // Prefer nearest semantic control first, then Wiz [jsaction]/tabindex container
          const semanticAncestor = parent.closest(semanticSelector);
          if (
            semanticAncestor &&
            !semanticAncestor.closest("#jotdown-overlay-root") &&
            isElementVisiblyRendered(semanticAncestor, doc) &&
            isReasonableControlSize(semanticAncestor.getBoundingClientRect())
          ) {
            return semanticAncestor;
          }

          let el = parent;
          while (el && el !== doc.body) {
            const rect = el.getBoundingClientRect();
            const isInteractive =
              el.tagName === "BUTTON" ||
              el.hasAttribute("role") ||
              el.hasAttribute("jsaction") ||
              el.tabIndex >= 0;
            if (isInteractive && isElementVisiblyRendered(el, doc) && isReasonableControlSize(rect)) {
              return el;
            }
            el = el.parentElement;
          }
          return parent;
        }
      }
    } catch {
      // Ignore TreeWalker errors
    }
    return null;
  }

  function isMeetCaptionToggleButton(btn, doc) {
    if (btn.closest("#jotdown-overlay-root")) return false;
    const label = getAccessibleButtonLabel(btn, doc);
    const combined = getButtonCombinedText(btn, doc);
    if (isExcludedCaptionControl(label) || combined.includes("translate speech")) return false;

    const iconTok = getCaptionIconToken(btn);
    if (btn.getAttribute("jsname") === "r8qRAd") return true;
    if (label.includes("caption") || label.includes("subtitle")) return true;

    // 2026 Google Meet bottom toolbar uses the 文A (translate/captions) button!
    // Only match translate/speech icons when located in the bottom call toolbar (never settings dialogs).
    const rect = btn.getBoundingClientRect();
    const inBottomBar = rect.top > (doc.defaultView?.innerHeight || window.innerHeight) * 0.65;
    if (inBottomBar && (iconTok === "off" || iconTok === "cc" || label.includes("translat"))) {
      return true;
    }
    return false;
  }

  function dispatchRealButtonClick(btn, options = {}) {
    const rect = btn.getBoundingClientRect();
    const cx = Math.round(rect.left + rect.width / 2);
    const cy = Math.round(rect.top + rect.height / 2);
    const win = btn.ownerDocument?.defaultView || window;
    const base = {
      bubbles: true,
      cancelable: true,
      composed: true,
      view: win,
      clientX: cx,
      clientY: cy,
      button: 0,
      buttons: 1,
    };

    if (options.mode === "key") {
      try {
        btn.focus?.();
        btn.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", keyCode: 13, which: 13, bubbles: true, cancelable: true }));
        btn.dispatchEvent(new KeyboardEvent("keyup", { key: "Enter", code: "Enter", keyCode: 13, which: 13, bubbles: true, cancelable: true }));
      } catch {}
      return;
    }

    let target = btn;
    if (options.mode === "hit") {
      try {
        const hit = btn.ownerDocument?.elementFromPoint?.(cx, cy);
        if (hit && !hit.closest("#jotdown-overlay-root") && (btn.contains(hit) || hit.contains(btn))) {
          target = hit;
        }
      } catch {}
    }

    try {
      target.dispatchEvent(new PointerEvent("pointerover", base));
      target.dispatchEvent(new MouseEvent("mouseover", base));
      target.dispatchEvent(new PointerEvent("pointerdown", base));
      target.dispatchEvent(new MouseEvent("mousedown", base));
      target.dispatchEvent(new PointerEvent("pointerup", { ...base, buttons: 0 }));
      target.dispatchEvent(new MouseEvent("mouseup", { ...base, buttons: 0 }));
    } catch {
      // Fall back directly to native click
    }
    target.click?.();
  }

  function isEditableElementFocused() {
    const active = document.activeElement;
    if (!active) return false;
    const tag = active.tagName;
    return (
      tag === "INPUT" ||
      tag === "TEXTAREA" ||
      tag === "SELECT" ||
      Boolean(active.isContentEditable)
    );
  }

  function ensureMeetCaptionsEnabled() {
    if (!isMeetPage()) return;
    clearCaptionRetryTimers();

    let hotkeyUsed = false;
    let lastSubBarClickAt = 0;
    let subBarClickAttempts = 0;

    function isCaptionConfirmedOn(docs) {
      // CRITICAL: Check explicit "Turn on captions" FIRST — if visible in 2026 Meet's sub-bar, captions are definitely OFF!
      for (const doc of docs) {
        if (findExplicitTurnOnCaptionsControl(doc)) return false;
      }
      if (isMeetCaptionsRegionVisible(docs)) return true;
      for (const doc of docs) {
        const candidates = doc.querySelectorAll('button, [role="button"], [role="menuitem"], [role="menuitemcheckbox"], [role="switch"]');
        for (const btn of candidates) {
          if (!isElementVisiblyRendered(btn, doc)) continue;
          if (isExplicitTurnOffCaptionsButton(btn, doc)) return true;
          // Legacy single-step Meet CC button (no submenu): aria-pressed="true" + caption label without aria-haspopup/expanded
          if (
            isMeetCaptionToggleButton(btn, doc) &&
            btn.getAttribute("aria-pressed") === "true" &&
            !btn.getAttribute("aria-haspopup") &&
            !btn.getAttribute("aria-expanded")
          ) {
            return true;
          }
        }
      }
      return false;
    }

    function tryClickCaptionButton() {
      if (!isCapturing || hasDetectedCaptions) return "confirmed";
      try {
        const docs = getActiveDocuments();

        // Priority 1 (2026 Google Meet 2-step sub-bar): find visible "Turn on captions" pill (button, menuitem, or Wiz div)
        if (Date.now() - lastSubBarClickAt >= 1400) {
          for (const doc of docs) {
            const turnOnEl = findExplicitTurnOnCaptionsControl(doc);
            if (turnOnEl) {
              lastSubBarClickAt = Date.now();
              lastCaptionToggleAt = Date.now();
              subBarClickAttempts++;
              const mode = subBarClickAttempts === 1 ? "click" : subBarClickAttempts === 2 ? "hit" : "key";
              dispatchRealButtonClick(turnOnEl, { mode });
              return "clicked-enable";
            }
          }
        }

        if (isCaptionConfirmedOn(docs)) {
          return "confirmed";
        }

        // Priority 2: Click the bottom-bar CC / 文A toggle button (opens the 2026 sub-bar or directly enables legacy CC)
        if (Date.now() - lastCaptionToggleAt < 3500) return "waiting";

        for (const doc of docs) {
          const buttons = Array.from(doc.querySelectorAll('button, [role="button"]'));
          for (const btn of buttons) {
            const rect = btn.getBoundingClientRect();
            if (rect.width === 0 && rect.height === 0) continue;
            if (!isMeetCaptionToggleButton(btn, doc)) continue;
            if (isExplicitTurnOffCaptionsButton(btn, doc)) return "confirmed";

            const label = getAccessibleButtonLabel(btn, doc);
            const iconTok = getCaptionIconToken(btn);
            const pressed = btn.getAttribute("aria-pressed");
            const expanded = btn.getAttribute("aria-expanded");

            // If a menu trigger button is already expanded, wait for Priority 1 to click its sub-bar item
            if (expanded === "true") return "waiting";

            if (
              pressed === "false" ||
              label.includes("turn on") ||
              label.includes("i-on") ||
              label.includes("enable") ||
              label.includes("show caption") ||
              iconTok === "off" ||
              iconTok === "cc" ||
              btn.getAttribute("jsname") === "r8qRAd"
            ) {
              lastCaptionToggleAt = Date.now();
              dispatchRealButtonClick(btn);
              return "clicked-toolbar";
            }
          }
        }
      } catch {
        // Ignore
      }
      return "not-found";
    }

    function tryHotkeyFallback() {
      if (!isCapturing || hasDetectedCaptions || hotkeyUsed) return;
      if (Date.now() - lastCaptionHotkeyAt < 10000) return;
      const docs = getActiveDocuments();
      if (isCaptionConfirmedOn(docs)) return;
      if (isEditableElementFocused()) return;

      hotkeyUsed = true;
      lastCaptionHotkeyAt = Date.now();
      try {
        const init = {
          key: "c",
          code: "KeyC",
          keyCode: 67,
          which: 67,
          bubbles: true,
          cancelable: true,
        };
        const target = document.body || document.documentElement;
        target.dispatchEvent(new KeyboardEvent("keydown", init));
        target.dispatchEvent(new KeyboardEvent("keyup", init));
      } catch {
        // Ignore
      }
    }

    const firstResult = tryClickCaptionButton();
    if (firstResult === "confirmed") return;

    // Fast 350ms follow-up for 2026 Google Meet's 2-step sub-bar ("文A" -> "Turn on captions"),
    // with keyboard Enter retry on attempt #2 + 'c' hotkey fallback if captions still aren't visible.
    for (const delay of [350, 950, 2200, 4200, 6800, 9800]) {
      const tid = window.setTimeout(() => {
        if (!isCapturing || hasDetectedCaptions) {
          clearCaptionRetryTimers();
          return;
        }
        const status = tryClickCaptionButton();
        if (status === "confirmed") {
          clearCaptionRetryTimers();
          return;
        }
        if (delay >= 4200 && status !== "clicked-enable" && status !== "clicked-toolbar") {
          tryHotkeyFallback();
        }
      }, delay);
      captionRetryTimers.push(tid);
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

        .meet-prompt-backdrop {
          position: fixed;
          inset: 0;
          background: rgba(15, 23, 42, 0.45);
          backdrop-filter: blur(3px);
          display: flex;
          align-items: center;
          justify-content: center;
          padding: 16px;
          pointer-events: auto;
          z-index: 2147483647;
          animation: fadeIn 0.2s ease;
        }

        .meet-prompt-card {
          position: relative;
          width: 430px;
          max-width: 100%;
          background: #ffffff;
          border: 1px solid #e5ddfb;
          border-radius: 20px;
          padding: 28px 26px 24px;
          box-shadow: 0 24px 56px rgba(24, 22, 60, 0.28), 0 6px 18px rgba(95, 69, 219, 0.14);
          pointer-events: auto;
          animation: popUp 0.24s cubic-bezier(0.16, 1, 0.3, 1);
          color: #18163c;
          text-align: center;
        }

        .meet-prompt-close {
          position: absolute;
          top: 14px;
          right: 14px;
          background: #f8fafc;
          color: #64748b;
          border: 1px solid #e2e8f0;
          width: 30px;
          height: 30px;
          border-radius: 9px;
          font-size: 14px;
          font-weight: 600;
          display: flex;
          align-items: center;
          justify-content: center;
        }

        .meet-prompt-close:hover {
          background: #f1f5f9;
          color: #0f172a;
        }

        .meet-prompt-avatar {
          width: 68px;
          height: 68px;
          border-radius: 18px;
          object-fit: contain;
          background: #f3ecff;
          padding: 6px;
          margin: 0 auto 14px;
          display: block;
          box-shadow: 0 4px 12px rgba(109, 40, 217, 0.12);
        }

        .meet-prompt-title {
          font-size: 19px;
          font-weight: 700;
          color: #18163c;
          line-height: 1.3;
          letter-spacing: -0.02em;
        }

        .meet-prompt-desc {
          font-size: 14px;
          color: #475569;
          line-height: 1.5;
          margin-top: 8px;
          padding: 0 6px;
        }

        .meet-prompt-field {
          margin-top: 16px;
          text-align: left;
        }

        .meet-prompt-label {
          display: block;
          font-size: 11px;
          font-weight: 700;
          text-transform: uppercase;
          letter-spacing: 0.05em;
          color: #64748b;
          margin-bottom: 6px;
        }

        .meet-prompt-input {
          width: 100%;
          padding: 10px 12px;
          border-radius: 10px;
          border: 1px solid #cbd5e1;
          background: #ffffff;
          color: #18163c;
          font-size: 14px;
          font-weight: 600;
          outline: none;
          font-family: inherit;
        }

        .meet-prompt-input:focus {
          border-color: #6d28d9;
          box-shadow: 0 0 0 3px rgba(109, 40, 217, 0.14);
        }

        .meet-prompt-consent {
          display: flex;
          align-items: flex-start;
          gap: 10px;
          margin-top: 14px;
          padding: 11px 13px;
          border-radius: 12px;
          background: #f8f5ff;
          border: 1px solid #e6dcff;
          font-size: 13px;
          color: #334155;
          line-height: 1.45;
          text-align: left;
          cursor: pointer;
        }

        .meet-prompt-consent input {
          width: 16px;
          height: 16px;
          margin-top: 2px;
          accent-color: #6d28d9;
          flex-shrink: 0;
        }

        .meet-prompt-notice-row {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 8px;
          margin-top: 10px;
          font-size: 12px;
          color: #64748b;
        }

        .meet-prompt-copy {
          background: transparent;
          border: 0;
          color: #6d28d9;
          font-size: 12px;
          font-weight: 700;
          padding: 2px 4px;
          border-radius: 6px;
        }

        .meet-prompt-copy:hover {
          background: #f3ecff;
        }

        .meet-prompt-actions {
          display: grid;
          grid-template-columns: 1fr 1.35fr;
          gap: 10px;
          margin-top: 20px;
        }

        .meet-prompt-later {
          background: #ffffff;
          color: #334155;
          border: 1px solid #cbd5e1;
          padding: 11px 16px;
          border-radius: 12px;
          font-size: 14px;
          font-weight: 600;
        }

        .meet-prompt-later:hover {
          background: #f8fafc;
          color: #0f172a;
        }

        .meet-prompt-use {
          background: linear-gradient(155deg, #742bd5, #5918bb);
          color: #ffffff;
          border: 0;
          padding: 11px 18px;
          border-radius: 12px;
          font-size: 14px;
          font-weight: 700;
          box-shadow: 0 4px 12px rgba(95, 69, 219, 0.28);
        }

        .meet-prompt-use:hover:not(:disabled) {
          background: #4517a9;
        }

        .meet-prompt-use:disabled {
          opacity: 0.5;
          cursor: not-allowed;
        }
      </style>
      <div id="pill-slot"></div>
      <div id="prompt-slot"></div>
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
      renderStopConfirmation();
    } else if (showMeetJoinPrompt) {
      dismissMeetJoinPrompt(true);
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
    const wordLabel = `${wordCount.toLocaleString()} ${wordCount === 1 ? "Word" : "Words"}`;
    const showAudioHint = (showCaptionsHint || audioFallbackActive) && !isPaused;
    const audioHint = audioFallbackActive ? "● Audio Fallback Active" : "Captions off? Use Audio Fallback";
    const audioHintTitle = audioFallbackActive
      ? "Local Whisper audio fallback active. Click to stop."
      : "Google Meet captions off? Click to start Whisper audio fallback.";
    const existingPill = shadowRoot.getElementById("jotdown-pill");

    if (existingPill) {
      const dot = shadowRoot.getElementById("jotdown-dot");
      const label = shadowRoot.getElementById("jotdown-status-label");
      const hintEl = shadowRoot.getElementById("jotdown-caption-hint");
      const slidesEl = shadowRoot.getElementById("jotdown-slides");
      const wordsEl = shadowRoot.getElementById("jotdown-words");
      const timerEl = shadowRoot.getElementById("jotdown-timer");
      const pauseBtn = shadowRoot.getElementById("btn-pause-toggle");
      const bookmarkBtn = shadowRoot.getElementById("btn-bookmark");

      if (dot) dot.className = isPaused ? "dot-paused" : "dot-active";
      if (label) label.textContent = isPaused ? "JotDown Paused" : "JotDown Active";
      if (hintEl) {
        hintEl.classList.toggle("fallback-active", audioFallbackActive);
        hintEl.textContent = audioHint;
        hintEl.title = audioHintTitle;
        hintEl.style.display = showAudioHint ? "inline-flex" : "none";
      }
      if (slidesEl) slidesEl.textContent = slideLabel;
      if (wordsEl) wordsEl.textContent = wordLabel;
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
          title="${audioHintTitle}"
          style="display: ${showAudioHint ? "inline-flex" : "none"};"
        >${audioHint}</span>

        <div class="divider"></div>

        <span id="jotdown-slides" class="meta-stat">${slideLabel}</span>
        <span id="jotdown-words" class="meta-stat">${wordLabel}</span>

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
        await bookmarkCurrentSlide();
      };
    }

    const stopBtn = shadowRoot.getElementById("btn-stop");
    if (stopBtn) {
      stopBtn.onclick = (e) => {
        e.stopPropagation();
        showConfirmModal = true;
        renderStopConfirmation();
      };
    }
  }

  async function bookmarkCurrentSlide() {
    if (!isCapturing || isPaused || slideCount === 0) return;
    const currentSlideNum = slideCount;
    const result = await sendBgMessage({
      action: "CAPTURE_BOOKMARK",
      lectureId: activeLectureId,
      slideId: activeSlideId,
      time: formatTime(seconds),
    });
    if (result?.status === "saved") showToast(`Slide ${currentSlideNum} bookmarked`);
  }

  async function startCaptureSession(subject) {
    if (isCapturing || isStartingCapture) return { status: "busy" };
    isStartingCapture = true;
    try {
      const captureSubject = (typeof subject === "string" ? subject.trim() : "") || "Computer science";
      const hasExtension = typeof chrome !== "undefined" && chrome.runtime?.sendMessage;
      const roomCode = isMeetRoomUrl() ? getMeetRoomCode() : "";
      const result = await sendBgMessage({
        action: "START_CAPTURE_SESSION",
        subject: captureSubject,
        tabTitle: document.title,
        meetRoomCode: roomCode,
      });
      if (hasExtension && result?.status !== "started") return result ?? { status: "error" };

      isCapturing = true;
      isPaused = false;
      capturedMeetRoomCode = roomCode;
      dismissMeetJoinPrompt(false);
      seconds = 0;
      slideCount = 0;
      wordCount = 0;
      activeSlideId = null;
      activeLectureId = result?.lectureId || `lecture-dev-${Date.now()}`;
      if (!hasExtension) {
        localStorage.setItem(
          "jotdown-extension-state",
          JSON.stringify({ isCapturing, isPaused, activeLectureId, slideCount, wordCount: 0, subject: captureSubject })
        );
      }

      createHost();
      startTimer();
      renderPill();
      startCallEndWatcher();
      // Start the live detectors after the first slide attempt, even if that frame was unavailable.
      const lectureId = activeLectureId;
      captureImmediateFirstSlide().catch(() => {}).then(() => {
        if (!isCapturing || activeLectureId !== lectureId) return;
        startSlideDetector();
        startCaptionScraper();
      });
      return { status: "started", lectureId };
    } finally {
      isStartingCapture = false;
    }
  }

  function clearCallEndCheckTimers() {
    for (const id of callEndCheckTimers) {
      window.clearTimeout(id);
    }
    callEndCheckTimers = [];
  }

  function detachMeetLeaveListener() {
    clearCallEndCheckTimers();
    if (callEndWatchTimer !== null) {
      window.clearInterval(callEndWatchTimer);
      callEndWatchTimer = null;
    }
    if (meetLeaveClickHandler) {
      document.removeEventListener("click", meetLeaveClickHandler, true);
      meetLeaveClickHandler = null;
    }
  }

  function isMeetCallEndedScreen() {
    if (!isMeetPage()) return false;
    if (isInActiveMeetCall()) return false;
    try {
      const buttons = document.querySelectorAll('button, [role="button"], a[role="button"]');
      for (const btn of buttons) {
        if (btn.closest("#jotdown-overlay-root")) continue;
        if (!isElementVisiblyRendered(btn, document)) continue;
        const text = getButtonCombinedText(btn, document);
        if (
          text === "rejoin" ||
          text.includes("return to home screen") ||
          text.includes("rejoin meeting") ||
          text.includes("rejoin call")
        ) {
          return true;
        }
      }
      const headings = document.querySelectorAll('h1, h2, [role="heading"], [data-call-ended="true"]');
      for (const h of headings) {
        if (h.closest("#jotdown-overlay-root")) continue;
        if (!isElementVisiblyRendered(h, document)) continue;
        if (h.getAttribute("data-call-ended") === "true") return true;
        const t = (h.textContent || "").replace(/\s+/g, " ").trim().toLowerCase();
        if (
          t.includes("you left the meeting") ||
          t.includes("you've left the meeting") ||
          t.includes("you left the call") ||
          t.includes("the meeting has ended") ||
          t.includes("call ended") ||
          t.includes("returning to home screen") ||
          t.includes("removed from the meeting")
        ) {
          return true;
        }
      }
    } catch {
      // Ignore
    }
    return false;
  }

  function isMeetLeaveButtonElement(el) {
    if (!el || el.closest("#jotdown-overlay-root")) return false;
    const btn = el.closest('button, [role="button"]') || el;
    if (!btn || btn.closest("#jotdown-overlay-root")) return false;
    const label = getAccessibleButtonLabel(btn, document);
    const combined = getButtonCombinedText(btn, document);
    const rawText = (btn.textContent || "").toLowerCase();
    return (
      btn.getAttribute("jsname") === "CQylAd" ||
      label.includes("leave call") ||
      label.includes("end call") ||
      label.includes("hang up") ||
      combined.includes("just leave the call") ||
      combined.includes("end the call for everyone") ||
      /\bcall_end\b/.test(rawText)
    );
  }

  function startCallEndWatcher() {
    detachMeetLeaveListener();
    if (!isMeetPage() || !isCapturing) return;

    const checkIfCallEnded = () => {
      if (!isCapturing || isFinishingCapture) return false;
      if (capturedMeetRoomCode && getMeetRoomCode() !== capturedMeetRoomCode) {
        void finishCaptureAndOpenDashboard();
        return true;
      }
      if (isMeetCallEndedScreen()) {
        void finishCaptureAndOpenDashboard();
        return true;
      }
      return false;
    };

    meetLeaveClickHandler = (event) => {
      if (!isCapturing || isFinishingCapture) return;
      if (!isMeetLeaveButtonElement(event.target)) return;

      const btn = event.target.closest?.('button, [role="button"]') || event.target;
      const combined = getButtonCombinedText(btn, document);
      const isFinalHostChoice =
        combined.includes("just leave the call") ||
        combined.includes("end the call for everyone");

      clearCallEndCheckTimers();
      for (const delay of isFinalHostChoice ? [350, 900] : [550, 1200, 2200]) {
        const tid = window.setTimeout(() => {
          if (!isCapturing || isFinishingCapture) return;
          if (isFinalHostChoice || !isInActiveMeetCall() || isMeetCallEndedScreen() || (capturedMeetRoomCode && getMeetRoomCode() !== capturedMeetRoomCode)) {
            void finishCaptureAndOpenDashboard();
          }
        }, delay);
        callEndCheckTimers.push(tid);
      }
    };

    document.addEventListener("click", meetLeaveClickHandler, true);
    callEndWatchTimer = window.setInterval(checkIfCallEnded, 1000);
  }

  async function finishCaptureAndOpenDashboard() {
    if (isFinishingCapture || !isCapturing) return;
    isFinishingCapture = true;
    try {
      const finalLectureId = activeLectureId;
      const finalDuration = formatTime(seconds);

      // Flush a recently stabilized final slide (e.g. last slide before stopping or hanging up)
      if (candidateLuma && Date.now() - candidateSince >= 1000) {
        const finalFrame = await sampleCurrentFrame({ allowFallback: false }).catch(() => null);
        if (finalFrame && finalFrame.luma) {
          await commitSlide(finalFrame.getDataUrl(), finalFrame.luma).catch(() => {});
        }
      }
      try {
        scanMeetCaptions();
      } catch {}

      detachMeetLeaveListener();
      stopCaptionScraper();
      stopSlideDetector();
      stopTimer();

      isCapturing = false;
      isPaused = false;
      showConfirmModal = false;
      activeLectureId = null;
      activeSlideId = null;
      capturedMeetRoomCode = "";

      renderStopConfirmation();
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
    } finally {
      isFinishingCapture = false;
    }
  }

  function renderStopConfirmation() {
    if (!shadowRoot) return;
    const slot = shadowRoot.getElementById("modal-slot");
    if (!slot) return;

    if (!showConfirmModal) {
      slot.innerHTML = "";
      return;
    }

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
        renderStopConfirmation();
      };
    }

    const confirmBackdrop = shadowRoot.getElementById("confirm-backdrop");
    if (confirmBackdrop) {
      confirmBackdrop.onclick = (e) => {
        if (e.target === confirmBackdrop) {
          showConfirmModal = false;
          renderStopConfirmation();
        }
      };
    }

    const confirmBtn = shadowRoot.getElementById("modal-btn-confirm");
    if (confirmBtn) {
      confirmBtn.onclick = () => {
        void finishCaptureAndOpenDashboard();
      };
    }
  }

  function getMeetRoomCode() {
    try {
      const seg = (window.location.pathname || "").replace(/^\/+/, "").split("/")[0] || "";
      return seg.toLowerCase();
    } catch {
      return "";
    }
  }

  function isMeetRoomUrl() {
    if (!isMeetPage()) return false;
    const code = getMeetRoomCode();
    return /^[a-z]{3}-[a-z]{4}-[a-z]{3}$/i.test(code) || /^jot-test/i.test(code);
  }

  function isInActiveMeetCall() {
    if (!isMeetRoomUrl()) return false;
    try {
      const fastSelectors = [
        'button[aria-label*="Leave call" i]',
        'button[aria-label*="End call" i]',
        'button[aria-label*="Present now" i]',
        'button[aria-label*="Share screen" i]',
        'button[aria-label*="Turn on captions" i]',
        'button[aria-label*="Turn off captions" i]',
        'button[jsname="r8qRAd"]',
        'button[jsname="CQylAd"]',
        '[data-call-ended="false"]',
      ];
      for (const sel of fastSelectors) {
        const el = document.querySelector(sel);
        if (el && !el.closest("#jotdown-overlay-root")) {
          const rect = el.getBoundingClientRect();
          if (rect.width > 0 || rect.height > 0) return true;
        }
      }
      // Also match modern Google Meet toolbar buttons using aria-labelledby tooltips or Material icon tokens
      const buttons = document.querySelectorAll('button, [role="button"]');
      for (const btn of buttons) {
        if (btn.closest("#jotdown-overlay-root")) continue;
        const rect = btn.getBoundingClientRect();
        if (rect.width === 0 && rect.height === 0) continue;
        const label = getAccessibleButtonLabel(btn, document);
        const rawText = (btn.textContent || "").toLowerCase();
        if (
          label.includes("leave call") ||
          label.includes("end call") ||
          label.includes("present now") ||
          label.includes("share screen") ||
          label.includes("turn on caption") ||
          label.includes("turn off caption") ||
          /\b(?:call_end|closed_caption_off|closed_caption|present_to_all)\b/.test(rawText)
        ) {
          return true;
        }
      }
    } catch {
      // Ignore
    }
    return false;
  }

  function getPromptDismissKey() {
    return `jotdown-meet-prompt-dismissed:${getMeetRoomCode()}`;
  }

  function isMeetPromptDismissed() {
    try {
      return sessionStorage.getItem(getPromptDismissKey()) === "1";
    } catch {
      return false;
    }
  }

  function dismissMeetJoinPrompt(persist = true) {
    showMeetJoinPrompt = false;
    meetPromptConsentChecked = false;
    meetPromptCopied = false;
    if (meetPromptPollTimer) {
      window.clearInterval(meetPromptPollTimer);
      meetPromptPollTimer = null;
    }
    if (persist) {
      try {
        sessionStorage.setItem(getPromptDismissKey(), "1");
      } catch {}
      sendBgMessage({ action: "MEET_CALL_STATUS", state: "idle" }).catch(() => {});
    }
    renderMeetJoinPrompt();
  }

  function renderMeetJoinPrompt() {
    if (!shadowRoot) return;
    const slot = shadowRoot.getElementById("prompt-slot");
    if (!slot) return;

    if (!showMeetJoinPrompt || isCapturing) {
      slot.innerHTML = "";
      return;
    }

    const mascotUrl =
      typeof chrome !== "undefined" && chrome.runtime?.getURL
        ? chrome.runtime.getURL("jot/02_Ready_to_Record.bubble.webp")
        : "";
    const logoFallback =
      typeof chrome !== "undefined" && chrome.runtime?.getURL
        ? chrome.runtime.getURL("logo.png")
        : "";
    const escapedSubject = (meetPromptSubject || "Computer science")
      .replace(/&/g, "&amp;")
      .replace(/"/g, "&quot;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");

    // Single-modal Workflow 1: complete confirmation & direct start right in the center of Meet (ZERO double popup!)
    slot.innerHTML = `
      <div id="meet-prompt-backdrop" class="meet-prompt-backdrop">
        <div id="jotdown-meet-prompt" class="meet-prompt-card" role="dialog" aria-modal="true" aria-label="Capture this lecture with JotDown">
          <button id="prompt-btn-close" class="meet-prompt-close" title="Dismiss for this meeting" aria-label="Dismiss">✕</button>
          ${mascotUrl ? `<img class="meet-prompt-avatar" src="${mascotUrl}" onerror="this.src='${logoFallback}'" alt="" />` : ""}
          <div class="meet-prompt-title">Capture this lecture with JotDown?</div>
          <div class="meet-prompt-desc">Auto-enables captions and saves slides &amp; notes privately on your device.</div>

          <div class="meet-prompt-field">
            <label class="meet-prompt-label" for="prompt-subject-input">Course / Subject</label>
            <input id="prompt-subject-input" class="meet-prompt-input" type="text" value="${escapedSubject}" placeholder="e.g. HCI, Data Analysis..." />
          </div>

          <label class="meet-prompt-consent">
            <input id="prompt-consent-check" type="checkbox" ${meetPromptConsentChecked ? "checked" : ""} />
            <span>The instructor has allowed capture for personal study.</span>
          </label>

          <div class="meet-prompt-notice-row">
            <span>Need to notify the class?</span>
            <button id="prompt-btn-copy" type="button" class="meet-prompt-copy">${meetPromptCopied ? "Copied ✓" : "Copy notice"}</button>
          </div>

          <div class="meet-prompt-actions">
            <button id="prompt-btn-later" type="button" class="meet-prompt-later">Not now</button>
            <button id="prompt-btn-start-direct" type="button" class="meet-prompt-use" ${meetPromptConsentChecked ? "" : "disabled"}>Start Capture</button>
          </div>
        </div>
      </div>
    `;

    const backdrop = shadowRoot.getElementById("meet-prompt-backdrop");
    if (backdrop) {
      backdrop.onclick = (e) => {
        if (e.target === backdrop) dismissMeetJoinPrompt(true);
      };
    }

    const closeBtn = shadowRoot.getElementById("prompt-btn-close");
    if (closeBtn) closeBtn.onclick = () => dismissMeetJoinPrompt(true);

    const laterBtn = shadowRoot.getElementById("prompt-btn-later");
    if (laterBtn) laterBtn.onclick = () => dismissMeetJoinPrompt(true);

    const subjectInput = shadowRoot.getElementById("prompt-subject-input");
    if (subjectInput) {
      subjectInput.oninput = (e) => {
        meetPromptSubject = e.target.value;
      };
      subjectInput.onkeydown = (e) => {
        e.stopPropagation();
      };
    }

    const consentBox = shadowRoot.getElementById("prompt-consent-check");
    if (consentBox) {
      consentBox.onchange = (e) => {
        meetPromptConsentChecked = Boolean(e.target.checked);
        const startDirectBtn = shadowRoot.getElementById("prompt-btn-start-direct");
        if (startDirectBtn) startDirectBtn.disabled = !meetPromptConsentChecked;
      };
    }

    const copyBtn = shadowRoot.getElementById("prompt-btn-copy");
    if (copyBtn) {
      copyBtn.onclick = async () => {
        try {
          await navigator.clipboard.writeText(
            "I'm capturing captions and shared slides with JotDown for personal study."
          );
          meetPromptCopied = true;
          copyBtn.textContent = "Copied ✓";
          window.setTimeout(() => {
            meetPromptCopied = false;
            if (copyBtn.isConnected) copyBtn.textContent = "Copy notice";
          }, 2000);
        } catch {}
      };
    }

    const startDirectBtn = shadowRoot.getElementById("prompt-btn-start-direct");
    if (startDirectBtn) {
      startDirectBtn.onclick = async () => {
        if (!meetPromptConsentChecked) return;
        startDirectBtn.disabled = true;
        startDirectBtn.textContent = "Starting…";
        const cleanedSubject = (meetPromptSubject || "").trim() || "Computer science";
        try {
          if (chrome.storage?.local) {
            await chrome.storage.local.set({ subject: cleanedSubject });
          }
        } catch {}
        const res = await startCaptureSession(cleanedSubject);
        if (res?.status !== "started") {
          startDirectBtn.disabled = false;
          startDirectBtn.textContent = "Start Capture";
          showToast("Could not start capture. Please try again.");
        }
      };
    }
  }

  function startMeetJoinWatcher() {
    if (!isMeetPage() || isCapturing) return;
    if (meetPromptPollTimer) return;

    const checkAndShowPrompt = () => {
      if (isCapturing || showMeetJoinPrompt) return;
      if (!isMeetRoomUrl() || isMeetPromptDismissed()) return;
      if (!isInActiveMeetCall()) return;

      const showNow = (savedSubject) => {
        if (isCapturing || showMeetJoinPrompt || isMeetPromptDismissed()) return;
        if (savedSubject) meetPromptSubject = savedSubject;
        createHost();
        showMeetJoinPrompt = true;
        renderMeetJoinPrompt();
        sendBgMessage({ action: "MEET_CALL_STATUS", state: "prompt" }).catch(() => {});
      };

      if (typeof chrome !== "undefined" && chrome.storage?.local) {
        chrome.storage.local.get(["isCapturing", "subject"], (st) => {
          if (!st?.isCapturing) showNow(st?.subject);
        });
      } else {
        showNow();
      }
    };

    // Short delay so Meet toolbar finishes mounting; stays lightweight to catch SPA navigation from meet.google.com/ -> /xxx-yyyy-zzz
    window.setTimeout(checkAndShowPrompt, 1200);
    meetPromptPollTimer = window.setInterval(checkAndShowPrompt, 2500);
  }

  function cleanupSession() {
    detachMeetLeaveListener();
    stopCaptionScraper();
    stopSlideDetector();
    stopTimer();
    isCapturing = false;
    isPaused = false;
    showConfirmModal = false;
    activeLectureId = null;
    activeSlideId = null;
    capturedMeetRoomCode = "";
    renderStopConfirmation();
    renderPill();
  }

  // Extension runtime wiring
  if (typeof chrome !== "undefined" && chrome.runtime && chrome.runtime.onMessage) {
    chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
      if (message.action === "DISMISS_MEET_PROMPT") {
        if (showMeetJoinPrompt) dismissMeetJoinPrompt(false);
        sendResponse({ status: "dismissed" });
        return false;
      }
      if (message.action !== "START_CONFIRMED_CAPTURE") return;
      if (message.permissionConfirmed !== true) {
        sendResponse({ status: "permission_required" });
        return;
      }
      startCaptureSession(message.subject)
        .then(sendResponse)
        .catch(() => sendResponse({ status: "error" }));
      return true;
    });

    // Always start the Anti-Forgot Meet call watcher independently (never blocked if GET_TAB_ID wakes service worker late)
    startMeetJoinWatcher();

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
            "wordCount",
            "startTime",
            "audioFallbackActive",
            "capturedMeetRoomCode",
          ],
          (result) => {
            audioFallbackActive = Boolean(result.audioFallbackActive);
            if (result.isCapturing && result.capturingTabId === myTabId && result.activeLectureId) {
              const savedRoom = result.capturedMeetRoomCode || "";
              const currentRoom = isMeetRoomUrl() ? getMeetRoomCode() : "";
              if (savedRoom && currentRoom !== savedRoom) {
                // Tab navigated out of the Meet room (e.g. meet.google.com/home) -> auto-finish & open Dashboard!
                const elapsed = result.startTime
                  ? Math.max(0, Math.floor((Date.now() - result.startTime) / 1000))
                  : 0;
                sendBgMessage({
                  action: "STOP_CAPTURE_SESSION",
                  lectureId: result.activeLectureId,
                  duration: formatTime(elapsed),
                })
                  .then(() =>
                    sendBgMessage({
                      action: "OPEN_DASHBOARD",
                      afterCapture: true,
                      lectureId: result.activeLectureId,
                    })
                  )
                  .catch(() => {});
                return;
              }
              isCapturing = true;
              isPaused = Boolean(result.isPaused);
              capturedMeetRoomCode = savedRoom || currentRoom;
              dismissMeetJoinPrompt(false);
              activeLectureId = result.activeLectureId;
              activeSlideId = result.activeSlideId || null;
              slideCount = result.slideCount || 0;
              wordCount = result.wordCount || 0;
              seconds = result.startTime
                ? Math.max(0, Math.floor((Date.now() - result.startTime) / 1000))
                : 0;
              createHost();
              startTimer();
              renderPill();
              startCallEndWatcher();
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
        if (changes.audioFallbackActive) {
          audioFallbackActive = Boolean(changes.audioFallbackActive.newValue);
        }
        if (changes.isCapturing && changes.isCapturing.newValue === true && showMeetJoinPrompt) {
          dismissMeetJoinPrompt(false);
        }
        if (changes.isCapturing && changes.isCapturing.newValue === false) {
          cleanupSession();
        } else if (
          changes.capturingTabId &&
          myTabId !== null &&
          changes.capturingTabId.newValue !== myTabId &&
          isCapturing
        ) {
          cleanupSession();
        } else if (isCapturing && (changes.isPaused || changes.audioFallbackActive || changes.wordCount)) {
          if (changes.isPaused) isPaused = Boolean(changes.isPaused.newValue);
          if (changes.wordCount) wordCount = changes.wordCount.newValue || 0;
          renderPill();
        }
      });
    }
  } else {
    // Local dev test hook
    window.addEventListener("jotdown-start-capture", (e) => {
      if (e.detail?.permissionConfirmed === true) void startCaptureSession(e.detail.subject);
    });
  }
})();
