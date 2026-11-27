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
  const MEET_CAPTION_REGIONS = '[role="region"][aria-label*="caption" i], [role="region"][aria-label*="subtitle" i]';
  const MEET_CAPTION_CONTAINERS = '[jsname="dsyhDe"], .a4cQT, .iOzk7, [jsname="YSxPC"]';
  const MEET_CAPTION_TURNS = ".nMcdL, .TBMuR, [data-speaker-id]";
  const MEET_CAPTION_TEXT = '[jsname="tgaKEf"], .bh44bd, .ygicle, .VbkSUe';
  const MEET_CAPTION_SPEAKER = ".NWpY1d, .zs7s8d, .KcIKyf, [data-self-name], [data-name]";
  const MEET_CAPTION_UI = [
    '#jotdown-overlay-root, .gPfPb, button, select, option, input, textarea',
    '[role="button"], [role="combobox"], [role="listbox"], [role="option"], [role="toolbar"]',
    '[role="menu"], [role="menubar"], [role^="menuitem"], [role="dialog"], [role="alertdialog"]',
    '[role="region"]:is([aria-label*="caption settings" i], [aria-label*="caption language" i])',
    '.google-symbols, .google-material-icons, .material-icons, svg',
  ].join(", ");
  const captionStyles = new Map();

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
  let audioFallbackActive = false;
  let reportedTranscriptionFailure = false;
  let captionSeq = 0;
  const captionNodeState = new WeakMap();
  const pendingCaptionFlushes = new Map();
  let lastCommittedKey = "";

  // Modal & anti-forget Meet prompt states
  let showConfirmModal = false;
  let showMeetJoinPrompt = false;
  let meetPromptStep = "invitation";
  let meetPromptConsentChecked = false;
  let meetPromptSubject = "Computer science";
  let meetPromptReturnFocus = null;
  let disposeMeetPromptMascot = null;
  let meetPromptPollTimer = null;
  let captionMountObserver = null;
  const MEET_PROMPT_NOTICE = "I’m capturing captions, shared slides, and tab audio with JotDown for personal study. Audio is transcribed on this device.";
  let lastCaptionHotkeyAt = 0;

  // Draggable pill state
  let pillX = null;
  let pillY = 16;
  let isDragging = false;
  let dragStartX = 0;
  let dragStartY = 0;
  let pillStartLeft = 0;
  let pillStartTop = 0;
  let livePreviewRequest = 0;
  let livePreviewIndex = null;
  let livePreviewSlide = null;
  let livePreviewEditor = null;
  let previewDeleteEntry = null;
  let entryWriteRequest = null;
  let recordingEntryTrigger = null;
  const previewDrafts = new Map();
  const defaultLivePreviewSize = { width: 326, height: 480 };
  let livePreviewSize;

  const recordingIcons = {
    preview: '<path d="M2 12s3.6-6 10-6 10 6 10 6-3.6 6-10 6-10-6-10-6Z"/><circle cx="12" cy="12" r="2.5"/>',
    pause: '<path d="M9 5v14M15 5v14"/>',
    resume: '<path d="m8 5 11 7-11 7z"/>',
    notes: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 8h6m-6 4h6m-6 4h3"/>',
    bookmark: '<path d="M6 5a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v15l-6-4-6 4z"/>',
    stop: '<rect x="6" y="6" width="12" height="12" rx="2"/>',
  };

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
    const panels = shadowRoot?.querySelectorAll(".live-preview:not([hidden]), .recording-entry-popup:not([hidden])") || [];
    for (const panel of panels) panel.style.visibility = "hidden";
    const tabRes = await sendBgMessage({ action: "CAPTURE_VISIBLE_TAB" });
    for (const panel of panels) panel.style.removeProperty("visibility");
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
      rotateLocalSlideAudio(activeSlideId);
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

  function captionElements(container, selector) {
    const elements = Array.from(container.querySelectorAll(selector));
    if (container.matches(selector)) elements.unshift(container);
    return elements.filter((element) => !element.closest(MEET_CAPTION_UI));
  }

  function findCaptionContainers() {
    const found = new Set();
    const docs = getActiveDocuments();

    const selector = isMeetPage()
      ? MEET_CAPTION_REGIONS + ", " + MEET_CAPTION_CONTAINERS
      : MEET_CAPTION_REGIONS;
    for (const doc of docs) {
      const containers = captionElements(doc.documentElement, selector);
      if (containers.length) {
        containers.forEach((container) => found.add(container));
        continue;
      }

      // Meet also uses polite live regions for UI announcements. Require caption markup.
      for (const region of captionElements(doc.documentElement, '[aria-live="polite"]')) {
        if (captionElements(region, ".nMcdL, .TBMuR, " + MEET_CAPTION_TEXT).length) {
          found.add(region);
        }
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
    if (captionMountObserver) {
      try {
        captionMountObserver.disconnect();
      } catch {}
      captionMountObserver = null;
    }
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
      const regions = doc.querySelectorAll(MEET_CAPTION_REGIONS + ", .a4cQT");
      for (const el of regions) {
        if (el.closest(MEET_CAPTION_UI)) continue;
        // Our visual masking keeps caption layout and DOM text available.
        const style = doc.defaultView?.getComputedStyle(el);
        if (style?.display === "none" || style?.visibility === "hidden") continue;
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
      /\btranslate_cc\b/.test(text) ||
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
    const stillAllowed = () => isCapturing && !hasDetectedCaptions;
    clearCaptionRetryTimers();

    function findMeetCaptionsToggle(doc) {
      const exact = doc.querySelector('button[aria-label="Captions and translation"]');
      if (exact && !exact.closest("#jotdown-overlay-root") && isElementVisiblyRendered(exact, doc)) {
        return exact;
      }
      const buttons = Array.from(doc.querySelectorAll('button, [role="button"]'));
      for (const btn of buttons) {
        if (btn.closest("#jotdown-overlay-root")) continue;
        if (!isElementVisiblyRendered(btn, doc)) continue;
        if (isMeetCaptionToggleButton(btn, doc)) return btn;
      }
      return null;
    }

    function findSubBarTurnOnButton(doc) {
      const exact =
        doc.querySelector('.gPfPb button[jsname="RrG0hf"]') ||
        doc.querySelector('button[jsname="RrG0hf"]') ||
        doc.querySelector('button[aria-label="Turn on captions"]');
      if (exact && !exact.closest("#jotdown-overlay-root") && isElementVisiblyRendered(exact, doc)) {
        const lbl = (exact.getAttribute("aria-label") || "").toLowerCase();
        if (!lbl.includes("turn off")) return exact;
      }
      return findExplicitTurnOnCaptionsControl(doc);
    }

    function isCaptionConfirmedOn(docs) {
      for (const doc of docs) {
        // Live-verified 2026 Google Meet ON-state signal on the bottom toolbar button
        const toggle = doc.querySelector('button[aria-label="Captions and translation"]');
        if (toggle && toggle.getAttribute("aria-pressed") === "true") {
          return true;
        }
        // Live-verified 2026 Google Meet sub-bar button ("Turn off live captions" when ON, "Turn on captions" when OFF)
        const subBtn = doc.querySelector('button[jsname="RrG0hf"]');
        if (subBtn && isElementVisiblyRendered(subBtn, doc)) {
          const lbl = (subBtn.getAttribute("aria-label") || "").toLowerCase();
          if (lbl.includes("turn off")) return true;
          if (lbl.includes("turn on")) return false;
        }
        if (findExplicitTurnOnCaptionsControl(doc)) return false;
      }
      if (isMeetCaptionsRegionVisible(docs)) return true;
      for (const doc of docs) {
        const candidates = doc.querySelectorAll('button, [role="button"], [role="menuitem"], [role="menuitemcheckbox"], [role="switch"]');
        for (const btn of candidates) {
          if (!isElementVisiblyRendered(btn, doc)) continue;
          if (isExplicitTurnOffCaptionsButton(btn, doc)) return true;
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

    function tryHotkeyFallback() {
      if (!stillAllowed()) return false;
      if (Date.now() - lastCaptionHotkeyAt < 8000) return false;
      const docs = getActiveDocuments();
      if (isCaptionConfirmedOn(docs)) return true;
      if (isEditableElementFocused()) return false;

      lastCaptionHotkeyAt = Date.now();
      try {
        // Live-verified on 2026 Google Meet: single bubbling keydown 'c' toggles captions with zero UI flash!
        const target = document.body || document.documentElement;
        target.dispatchEvent(
          new KeyboardEvent("keydown", {
            key: "c",
            code: "KeyC",
            keyCode: 67,
            which: 67,
            bubbles: true,
            cancelable: true,
          })
        );
        return true;
      } catch {
        return false;
      }
    }

    // Live-verified 2026 Google Meet 2-step UI click flow:
    // 1. Single native .click() on toggleBtn ("Captions and translation")
    // 2. Observe .gPfPb (NOT .LuoWzc which Meet replaces!) for lazy-mounted button[jsname="RrG0hf"]
    // 3. Single native .click() on button[jsname="RrG0hf"] (never followed by synthetic double-click!)
    // 4. Close floating sub-bar via toggleBtn.click() while keeping captions ON
    async function runMeetUiClickFlow() {
      if (!stillAllowed()) return true;
      const docs = getActiveDocuments();
      if (isCaptionConfirmedOn(docs)) return true;

      for (const doc of docs) {
        // Case A: Sub-bar "Turn on captions" is already visible
        let turnOnBtn = findSubBarTurnOnButton(doc);
        const toggleBtn = findMeetCaptionsToggle(doc);

        if (!turnOnBtn && toggleBtn) {
          if (toggleBtn.getAttribute("aria-pressed") === "true") return true;

          // Legacy single-step Meet CC button (no dialog/sub-bar)
          const isSubBarTrigger =
            toggleBtn.getAttribute("aria-haspopup") === "dialog" ||
            toggleBtn.hasAttribute("aria-expanded") ||
            (toggleBtn.getAttribute("aria-label") || "").toLowerCase().includes("captions and translation");

          if (toggleBtn.getAttribute("aria-expanded") !== "true") {
            lastCaptionToggleAt = Date.now();
            toggleBtn.click();
          }

          if (!isSubBarTrigger) {
            return true;
          }

          // Wait for lazy-mounted button[jsname="RrG0hf"] inside .gPfPb / Call controls (never observe .LuoWzc!)
          turnOnBtn = await new Promise((resolve) => {
            const existing = findSubBarTurnOnButton(doc);
            if (existing) {
              resolve(existing);
              return;
            }
            const container =
              doc.querySelector(".gPfPb") ||
              doc.querySelector('[aria-label="Call controls"]') ||
              doc.body ||
              doc.documentElement;
            if (!container) {
              resolve(null);
              return;
            }
            if (captionMountObserver) {
              try {
                captionMountObserver.disconnect();
              } catch {}
            }
            const obs = new MutationObserver(() => {
              const found = findSubBarTurnOnButton(doc);
              if (found) {
                obs.disconnect();
                if (captionMountObserver === obs) captionMountObserver = null;
                resolve(found);
              }
            });
            captionMountObserver = obs;
            obs.observe(container, { childList: true, subtree: true });
            const timeoutId = window.setTimeout(() => {
              obs.disconnect();
              if (captionMountObserver === obs) captionMountObserver = null;
              resolve(findSubBarTurnOnButton(doc));
            }, 1500);
            captionRetryTimers.push(timeoutId);
          });
        }

        if (!stillAllowed()) return true;
        if (turnOnBtn) {
          const label = (turnOnBtn.getAttribute("aria-label") || "").toLowerCase();
          if (!label.includes("turn off")) {
            lastCaptionToggleAt = Date.now();
            turnOnBtn.click();
          }

          // Close the floating sub-bar cleanly after captions activate while keeping captions ON
          await new Promise((r) => {
            const tid = window.setTimeout(r, 180);
            captionRetryTimers.push(tid);
          });
          if (
            isCapturing &&
            toggleBtn &&
            toggleBtn.isConnected &&
            toggleBtn.getAttribute("aria-expanded") === "true" &&
            isCaptionConfirmedOn(getActiveDocuments())
          ) {
            toggleBtn.click();
          }
          return true;
        }
      }
      return false;
    }

    const initialDocs = getActiveDocuments();
    if (isCaptionConfirmedOn(initialDocs)) return;

    // Layer 1 (t = 0ms): Instant zero-UI-flash 'c' shortcut when not typing in an input
    const firedShortcut = tryHotkeyFallback();

    // Layer 2 (t = 280ms if shortcut was attempted, else immediate): Exact live-verified 2026 Meet UI click flow
    const t1 = window.setTimeout(() => {
      if (!stillAllowed()) return;
      if (isCaptionConfirmedOn(getActiveDocuments())) {
        clearCaptionRetryTimers();
        return;
      }
      void runMeetUiClickFlow();
    }, firedShortcut ? 280 : 0);
    captionRetryTimers.push(t1);

    // Layer 3 (t = 2800ms): Single safety verification retry in case Meet toolbar finished mounting late
    const t2 = window.setTimeout(() => {
      if (!stillAllowed()) return;
      if (isCaptionConfirmedOn(getActiveDocuments())) {
        clearCaptionRetryTimers();
        return;
      }
      void runMeetUiClickFlow();
    }, 2800);
    captionRetryTimers.push(t2);
  }

  function outermostCaptionElements(elements) {
    return elements.filter((element) =>
      !elements.some((other) => other !== element && other.contains(element))
    );
  }

  function readCaptionText(root) {
    // Keep spoken text intact and skip control and speaker-label subtrees by structure.
    const walker = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, (node) => {
      if (node.nodeType === Node.TEXT_NODE || node.nodeName === "BR") return NodeFilter.FILTER_ACCEPT;
      return node.matches(MEET_CAPTION_UI + ", " + MEET_CAPTION_SPEAKER)
        ? NodeFilter.FILTER_REJECT
        : NodeFilter.FILTER_SKIP;
    });
    let text = "";
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      text += node.nodeName === "BR" ? " " : node.nodeValue;
    }
    return text;
  }

  function extractCaptionEntries(container) {
    const entries = [];
    const turns = captionElements(container, MEET_CAPTION_TURNS).filter((turn) =>
      turn.matches(".nMcdL, .TBMuR") || captionElements(turn, MEET_CAPTION_TEXT + ", " + MEET_CAPTION_SPEAKER).length
    );
    const blocks = outermostCaptionElements(turns.length ? turns : captionElements(container, MEET_CAPTION_TEXT));

    for (const block of blocks) {
      const bodies = outermostCaptionElements(captionElements(block, MEET_CAPTION_TEXT));
      const text = (bodies.length ? bodies : [block]).map(readCaptionText).join(" ").replace(/\s+/g, " ").trim();
      if (!text) continue;

      const wrapper = turns.length ? block : block.parentElement || block;
      const img = captionElements(wrapper, "img")[0];
      const alt = (img?.getAttribute("alt") || "").trim();
      const name = (captionElements(wrapper, MEET_CAPTION_SPEAKER)[0]?.textContent || "").trim();
      let speaker = alt && !/^(profile photo|avatar)$/i.test(alt) ? alt : "Speaker";
      if (name && name.length <= 50) speaker = name;
      let avatarUrl = img?.src && !img.src.startsWith("data:") ? img.src : null;
      if (avatarUrl) cacheSpeakerAvatar(speaker, avatarUrl);
      else avatarUrl = resolveSpeakerAvatar(speaker, wrapper);
      entries.push({ node: block, speaker, avatarUrl, text });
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

      hasDetectedCaptions = true;

      for (const { node, speaker, avatarUrl, text: fullText } of entries) {
        let record = captionNodeState.get(node);

        if (!record) {
          const initialSlice = collapseStutterLoops(cleanCaptionSlice(fullText));
          if (!initialSlice) continue;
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
          if (!deltaSlice) continue;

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

          if (!nextSlice) continue;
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
      maskMeetCaptions(pipDoc);
      pipCaptionObserver = new MutationObserver(() => {
        if (isCapturing) {
          maskMeetCaptions(pipDoc);
          if (!isPaused) scheduleCaptionScan();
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
          restoreCaptionVisibility(pipDoc);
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

    maskMeetCaptions(document);
    ensureMeetCaptionsEnabled();

    captionObserver = new MutationObserver(() => {
      if (isCapturing) {
        maskMeetCaptions(document);
        if (!isPaused) scheduleCaptionScan();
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
        const docs = getActiveDocuments();
        const captionsOn = docs.some((doc) => doc.querySelector('button[aria-label="Captions and translation"][aria-pressed="true"]'));
        if (isCapturing && !isPaused && !hasDetectedCaptions && !captionsOn && !isMeetCaptionsRegionVisible(docs)) {
          showToast("Meet captions did not start. Turn them on in Google Meet.");
        }
      }, CAPTION_MISSING_HINT_MS);
    }
  }

  function maskMeetCaptions(doc) {
    if (!isMeetPage()) return;
    for (const [region, properties] of captionStyles) {
      if (!region.isConnected) restoreCaptionRegion(region, properties);
    }
    for (const region of doc.querySelectorAll(MEET_CAPTION_REGIONS + ", " + MEET_CAPTION_CONTAINERS)) {
      if (!region.style || captionStyles.has(region) || region.closest(MEET_CAPTION_UI)) continue;
      if (region.querySelector('button[jsname="RrG0hf"], button[aria-label="Turn on captions"]')) continue;
      const properties = ["opacity", "pointer-events"].map((name) => [
        name, region.style.getPropertyValue(name), region.style.getPropertyPriority(name),
      ]);
      captionStyles.set(region, properties);
      region.style.setProperty("opacity", "0", "important");
      region.style.setProperty("pointer-events", "none", "important");
    }
  }

  function restoreCaptionRegion(region, properties) {
    for (const [name, value, priority] of properties) {
      region.style.setProperty(name, value, priority);
    }
    captionStyles.delete(region);
  }

  function restoreCaptionVisibility(doc) {
    for (const [region, properties] of captionStyles) {
      if (!doc || region.ownerDocument === doc) restoreCaptionRegion(region, properties);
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
    restoreCaptionVisibility();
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
    hostElement.style.caretColor = "transparent";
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
        :is(input, textarea):read-write { caret-color: auto; }

        * {
          box-sizing: border-box;
          margin: 0;
          padding: 0;
        }

        :host {
          --toolbar-ink: #2c1b60;
          --toolbar-lavender: #eee7fc;
          --toolbar-line: #e8ddf8;
        }

        .pill-container {
          position: absolute;
          pointer-events: auto;
          display: flex;
          align-items: center;
          justify-content: center;
          flex-wrap: wrap;
          gap: 5px 9px;
          width: max-content;
          max-width: calc(100vw - 16px);
          padding: 5px;
          color: var(--toolbar-ink);
          background: #fdfbff;
          border: 1px solid #f0eaf8;
          box-shadow: 0 5px 20px #29145524;
          border-radius: 999px;
          user-select: none;
          cursor: grab;
          animation: pillEnter 0.25s cubic-bezier(0.16, 1, 0.3, 1);
          z-index: 2147483646;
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

        .status-badge {
          display: inline-flex;
          align-items: center;
          gap: 7px;
          min-height: 32px;
          padding: 0 10px;
          border-radius: 999px;
          background: var(--toolbar-lavender);
          font-size: 12px;
          font-weight: 700;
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

        .meta-stat {
          font-size: 12px;
          font-weight: 650;
          white-space: nowrap;
          line-height: 18px;
          border-inline-start: 1px solid var(--toolbar-line);
          padding-inline-start: 9px;
          font-variant-numeric: tabular-nums;
        }

        .btn-group {
          display: flex;
          align-items: center;
          gap: 4px;
          border-inline-start: 1px solid var(--toolbar-line);
          padding-inline-start: 8px;
          z-index: 1;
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

        .toolbar-action {
          position: relative;
          display: flex;
        }

        .icon-button {
          display: grid;
          place-items: center;
          width: 32px;
          height: 32px;
          border-radius: 50%;
          background: var(--toolbar-lavender);
          color: var(--toolbar-ink);
          transition: background-color 0.15s ease;
        }

        .icon-button:hover:not(:disabled),
        .icon-button[aria-expanded="true"] {
          background: #e1d5fa;
        }

        .icon-button:focus-visible {
          outline: 2px solid #7448c3;
          outline-offset: 2px;
        }

        #btn-stop {
          background: #2d1767;
          color: #fff;
        }

        #btn-stop:hover {
          background: #47278b;
        }

        .toolbar-tooltip {
          position: absolute;
          top: calc(100% + 7px);
          left: 50%;
          transform: translateX(-50%);
          padding: 5px 8px;
          border-radius: 6px;
          background: #2d1767;
          color: #fff;
          font-size: 11px;
          font-weight: 600;
          white-space: nowrap;
          visibility: hidden;
          pointer-events: none;
        }

        .toolbar-action:last-child .toolbar-tooltip {
          left: auto;
          right: 0;
          transform: none;
        }

        .toolbar-action:hover .toolbar-tooltip,
        .icon-button:focus-visible + .toolbar-tooltip {
          visibility: visible;
        }

        .live-preview {
          --preview-top: 68px;
          position: fixed;
          top: var(--preview-top);
          right: 12px;
          width: var(--preview-width, 326px);
          height: var(--preview-height, 480px);
          max-width: calc(100vw - 24px);
          max-height: max(0px, calc(100dvh - var(--preview-top) - 86px));
          z-index: 2147483645;
          pointer-events: auto;
          display: flex;
          flex-direction: column;
          gap: 8px;
          padding: 10px;
          overflow: hidden;
          border: 1px solid var(--toolbar-line);
          border-radius: 16px;
          background: #fdfbff;
          color: var(--toolbar-ink);
          box-shadow: 0 5px 20px #29145524;
          user-select: text;
        }

        .live-preview[hidden],
        .live-preview [hidden] {
          display: none;
        }

        .tooltips-above .toolbar-tooltip,
        .tooltips-above .recording-entry-popup {
          top: auto;
          bottom: calc(100% + 8px);
        }

        .live-preview-header {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 6px;
        }

        .live-preview-header h2 {
          font-size: 15px;
          font-weight: 750;
        }

        .live-preview-slide {
          font-size: 11px;
          font-weight: 700;
          white-space: nowrap;
          font-variant-numeric: tabular-nums;
        }

        .live-preview-nav {
          display: grid;
          grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
          align-items: center;
          gap: 6px;
        }

        .live-preview-nav button {
          display: inline-flex;
          align-items: center;
          gap: 4px;
          justify-self: start;
        }

        #jotdown-preview-next { justify-self: end; }

        .live-preview-nav button,
        .live-preview-latest {
          padding: 5px 8px;
          border-radius: 7px;
          background: var(--toolbar-lavender);
          color: var(--toolbar-ink);
          font-size: 11px;
          font-weight: 650;
        }

        .live-preview :is(button, textarea):focus-visible {
          outline: 2px solid #7448c3;
          outline-offset: -2px;
        }

        .live-preview :is(.live-preview-nav button, .live-preview-latest):hover:not(:disabled) {
          background: #e1d5fa;
        }

        .live-preview-content {
          display: flex;
          flex-direction: column;
          gap: 8px;
          flex: 1;
          min-height: 0;
          overflow: auto;
          overscroll-behavior: contain;
        }

        .live-preview-body {
          display: grid;
          align-content: start;
          flex: 1;
          min-height: 52px;
          gap: 8px;
          overflow: auto;
          overscroll-behavior: contain;
        }

        .live-preview img {
          display: block;
          width: 100%;
          max-height: min(230px, var(--preview-slide-height, 156px));
          object-fit: contain;
          border-radius: 10px;
          background: #f3edf9;
        }

        .live-preview-notes {
          min-width: 0;
          padding: 8px;
          border: 1px solid var(--toolbar-line);
          border-radius: 10px;
          background: #fff;
        }

        .live-preview-notes h3 {
          margin-bottom: 5px;
          font-size: 12px;
          font-weight: 700;
        }

        .live-preview-notes p {
          color: #544571;
          font-size: 13px;
          line-height: 1.55;
          white-space: pre-wrap;
          overflow-wrap: anywhere;
        }

        .live-preview-editors {
          flex: none;
        }

        .live-preview-cards {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 6px;
        }

        .live-preview-cards button {
          display: flex;
          align-items: center;
          justify-content: center;
          gap: 5px;
          min-height: 32px;
          padding: 5px 8px;
          border: 1px solid var(--toolbar-line);
          border-radius: 8px;
          background: #fff;
          color: var(--toolbar-ink);
          font-size: 12px;
          font-weight: 700;
        }

        .live-preview-cards button:hover:not(:disabled),
        .live-preview-cards button[aria-pressed="true"] {
          background: var(--toolbar-lavender);
        }

        .live-preview-editor {
          display: grid;
          gap: 5px;
          margin-top: 6px;
        }

        .live-preview-editor textarea {
          width: 100%;
          min-width: 0;
          padding: 6px 8px;
          border: 1px solid var(--toolbar-line);
          border-radius: 8px;
          background: #fff;
          color: var(--toolbar-ink);
          font: inherit;
          font-size: 12px;
          line-height: 1.45;
          resize: vertical;
        }

        .live-preview-actions {
          display: flex;
          justify-content: flex-end;
          gap: 5px;
        }

        .live-preview-actions button {
          padding: 5px 8px;
          border-radius: 7px;
          background: var(--toolbar-lavender);
          color: var(--toolbar-ink);
          font-size: 11px;
          font-weight: 650;
        }

        .live-preview-actions button:hover:not(:disabled) { background: #e1d5fa; }

        .live-preview-actions button[type="submit"],
        .live-preview-actions [data-preview-confirm] {
          background: #2d1767;
          color: #fff;
        }

        .live-preview-actions button[type="submit"]:hover:not(:disabled),
        .live-preview-actions [data-preview-confirm]:hover:not(:disabled) { background: #47278b; }

        .live-preview-entries {
          display: grid;
          gap: 5px;
          margin-top: 6px;
          list-style: none;
        }

        .live-preview-entries li,
        .live-preview-delete {
          display: grid;
          gap: 5px;
          padding: 6px 8px;
          border: 1px solid var(--toolbar-line);
          border-radius: 8px;
          background: #fff;
          font-size: 12px;
        }

        .live-preview-entries p {
          white-space: pre-wrap;
          overflow-wrap: anywhere;
        }

        .live-preview-resize {
          position: absolute;
          touch-action: none;
          user-select: none;
        }

        .live-preview-resize[data-resize="left"] {
          inset: 12px auto 16px 0;
          width: 7px;
          cursor: ew-resize;
        }

        .live-preview-resize[data-resize="bottom"] {
          inset: auto 12px 0 16px;
          height: 7px;
          cursor: ns-resize;
        }

        .live-preview-resize[data-resize="corner"] {
          inset: auto auto 0 0;
          width: 16px;
          height: 16px;
          background: transparent;
          cursor: nesw-resize;
        }

        .live-preview-resize[data-resize="corner"]::after {
          content: "";
          position: absolute;
          left: 5px;
          bottom: 5px;
          width: 7px;
          height: 7px;
          border-left: 1px solid #a08ac6;
          border-bottom: 1px solid #a08ac6;
        }

        .recording-entry-popup {
          position: absolute;
          top: calc(100% + 8px);
          inset-inline-end: 0;
          z-index: 2;
          width: min(300px, calc(100vw - 16px));
          padding: 13px;
          overflow: auto;
          overscroll-behavior: contain;
          border: 1px solid var(--toolbar-line);
          border-radius: 14px;
          background: #fff;
          box-shadow: 0 5px 20px #29145524;
          cursor: auto;
          user-select: text;
        }

        .recording-entry-popup.preview-note-popup {
          inset: auto 10px 10px;
          max-height: calc(100% - 20px);
          width: auto;
        }

        .recording-entry-popup h2 {
          font-size: 14px;
          font-weight: 750;
        }

        .recording-entry-meta {
          margin: 3px 0 9px;
          color: #544571;
          font-size: 12px;
          font-variant-numeric: tabular-nums;
        }

        .recording-entry-popup textarea {
          display: block;
          width: 100%;
          resize: vertical;
          padding: 8px 9px;
          border: 1px solid var(--toolbar-line);
          border-radius: 8px;
          background: #fdfbff;
          color: var(--toolbar-ink);
          font: inherit;
          font-size: 12px;
          line-height: 1.5;
        }

        .recording-entry-popup :is(button, textarea):focus-visible {
          outline: 2px solid #7448c3;
          outline-offset: 2px;
        }

        .recording-entry-popup .modal-actions {
          margin-top: 10px;
          gap: 6px;
        }

        .recording-entry-popup .modal-btn-cancel,
        .recording-entry-save {
          padding: 6px 10px;
          border-radius: 8px;
          font-size: 12px;
          font-weight: 650;
        }

        .recording-entry-popup .modal-btn-cancel {
          color: var(--toolbar-ink);
          border-color: var(--toolbar-line);
        }

        .recording-entry-popup .modal-btn-cancel:hover:not(:disabled) {
          background: var(--toolbar-lavender);
        }

        .recording-entry-save {
          background: #2d1767;
          color: #fff;
        }

        .recording-entry-save:hover:not(:disabled) {
          background: #47278b;
        }

        .recording-entry-error {
          margin-top: 7px;
          color: #9a294a;
          font-size: 12px;
        }

        @media (max-width: 440px) {
          .pill-container { border-radius: 20px; }
          .live-preview { --preview-top: 96px; }
        }

        @media (prefers-reduced-motion: reduce) {
          .pill-container, .dot-active { animation: none; }
          .icon-button { transition: none; }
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
          display: grid;
          place-items: center;
          padding: 16px;
          background: rgba(24, 22, 42, 0.48);
          backdrop-filter: blur(5px);
          pointer-events: auto;
          z-index: 2147483647;
          animation: fadeIn 0.2s ease;
        }

        .meet-prompt-card {
          --meet-prompt-accent: #6216ca;
          --meet-prompt-text: #171633;
          --meet-prompt-muted: #505471;
          --meet-prompt-line: #d9d6eb;
          --meet-prompt-heading-size: 22px;
          --meet-prompt-subheading-size: 16px;
          --meet-prompt-description-size: 14px;
          --meet-prompt-padding: 16px;
          --meet-prompt-gap: 13px;
          --meet-prompt-mascot-height: 127px;
          --meet-prompt-mascot-size: 147px;
          --meet-prompt-button-height: 46px;
          --meet-prompt-icon-size: 44px;
          --meet-prompt-info-padding: 8px;
          --meet-prompt-info-gap: 8px;
          --meet-prompt-permission-gap: 17px;
          position: relative;
          inline-size: min(100%, 360px);
          max-block-size: calc(100dvh - 32px);
          overflow: auto;
          scrollbar-width: none;
          padding: var(--meet-prompt-padding) 18px;
          border: 1px solid #e6e0ef;
          border-radius: 20px;
          background: linear-gradient(150deg, #fdfaff, #f8f4fc);
          box-shadow: 0 20px 48px rgba(25, 18, 49, 0.28);
          color: var(--meet-prompt-text);
          color-scheme: light;
          font: var(--meet-prompt-description-size)/1.35 "Segoe UI", system-ui, sans-serif;
          -webkit-font-smoothing: antialiased;
          text-align: center;
          outline: none;
          animation: popUp 0.22s ease;
        }

        @media (max-height: 700px) {
          .meet-prompt-card {
            --meet-prompt-padding: 12px;
            --meet-prompt-gap: 8px;
            --meet-prompt-mascot-height: 91px;
            --meet-prompt-mascot-size: 111px;
            --meet-prompt-button-height: 44px;
            --meet-prompt-icon-size: 36px;
            --meet-prompt-info-padding: 5px;
            --meet-prompt-info-gap: 6px;
            --meet-prompt-permission-gap: 12px;
          }
        }

        .meet-prompt-panel { animation: meetPromptStepIn 0.18s ease; }

        @keyframes meetPromptStepIn {
          from { opacity: 0; transform: translateY(6px); }
          to { opacity: 1; transform: translateY(0); }
        }

        .meet-prompt-card button:focus-visible,
        .meet-prompt-card input:focus-visible {
          outline: 2px solid #9b6ce9;
          outline-offset: 2px;
        }

        .meet-prompt-close {
          position: absolute;
          top: 14px;
          right: 16px;
          z-index: 1;
          display: grid;
          width: 32px;
          height: 32px;
          place-items: center;
          border: 1px solid #e1deef;
          border-radius: 11px;
          background: #f3f0fa;
          color: var(--meet-prompt-muted);
        }

        .meet-prompt-close:hover { background: #eae4f7; }

        .meet-prompt-mascot {
          display: flex;
          align-items: center;
          justify-content: center;
          block-size: var(--meet-prompt-mascot-height);
          margin: 0 auto;
          contain: size layout;
        }

        .meet-prompt-card[data-step="invitation"] .meet-prompt-mascot {
          --meet-prompt-mascot-size: calc(var(--meet-prompt-mascot-height) - 8px);
          margin-bottom: var(--meet-prompt-gap);
        }

        .meet-prompt-mascot-art {
          position: relative;
          inline-size: var(--meet-prompt-mascot-size);
          block-size: var(--meet-prompt-mascot-size);
          pointer-events: none;
        }

        .meet-prompt-mascot-art img, .meet-prompt-mascot-body {
          position: absolute;
          inset: 0;
          width: 100%;
          height: 100%;
        }

        .meet-prompt-mascot-body { transform-origin: 49.4% 85%; }
        .meet-prompt-mascot-shadow { transform-origin: 49.4% 86.5%; }
        .meet-prompt-mascot-halo {
          position: absolute;
          left: 49.43%;
          top: 46.49%;
          width: 144%;
          height: 144%;
          translate: -50% -50%;
          border-radius: 50%;
          background: radial-gradient(closest-side, #fff0 50%, #ffffffd9 53.5%, #efe5ffa6 57%, #cdb8ff5c 64%, #a98af92e 73%, #a98af900 84%);
          filter: blur(calc(var(--meet-prompt-mascot-size) * 0.014));
          opacity: 0.36;
        }

        .meet-prompt-title {
          color: var(--meet-prompt-text);
          font-size: var(--meet-prompt-heading-size);
          font-weight: 760;
          line-height: 1.16;
          letter-spacing: -0.045em;
        }

        .meet-prompt-card[data-step="invitation"] .meet-prompt-title {
          max-width: 260px;
          margin-inline: auto;
        }

        .meet-prompt-desc {
          margin-top: 6px;
          color: var(--meet-prompt-muted);
          font-size: var(--meet-prompt-description-size);
        }

        .meet-prompt-card[data-step="invitation"] .meet-prompt-desc {
          max-width: 280px;
          margin-inline: auto;
        }

        .meet-prompt-info-cards {
          display: grid;
          gap: var(--meet-prompt-info-gap);
          margin-top: var(--meet-prompt-gap);
          text-align: left;
        }

        .meet-prompt-info-card {
          display: flex;
          align-items: center;
          gap: 13px;
          padding: var(--meet-prompt-info-padding) 13px;
          border-radius: 14px;
          background: #f0e9fa;
        }

        .meet-prompt-info-icon {
          display: grid;
          flex: 0 0 var(--meet-prompt-icon-size);
          block-size: var(--meet-prompt-icon-size);
          place-items: center;
          border-radius: 10px;
          background: #e8dcf8;
          color: var(--meet-prompt-accent);
        }

        .meet-prompt-info-icon svg { width: 56%; height: 56%; }

        .meet-prompt-info-card h3,
        .meet-prompt-notice strong {
          font-size: var(--meet-prompt-subheading-size);
          font-weight: 740;
          line-height: 1.2;
        }

        .meet-prompt-info-card p { margin-top: 2px; line-height: 1.33; }

        .meet-prompt-note {
          margin: var(--meet-prompt-gap) auto 0;
          max-width: 296px;
          color: var(--meet-prompt-muted);
          font-size: 13px;
        }

        .meet-prompt-field {
          display: flex;
          align-items: center;
          gap: 8px;
          margin-top: 4px;
          padding: 7px 14px;
          border: 1px solid var(--meet-prompt-line);
          border-radius: 14px;
          text-align: left;
        }

        .meet-prompt-field > div { flex: 1; min-width: 0; }
        .meet-prompt-label { display: block; color: var(--meet-prompt-muted); line-height: 1.25; }

        .meet-prompt-input {
          display: block;
          width: 100%;
          min-width: 0;
          padding: 0;
          border: 0;
          background: transparent;
          color: inherit;
          font-family: inherit;
          font-size: var(--meet-prompt-subheading-size);
          font-weight: 700;
          line-height: 1.4;
          text-overflow: ellipsis;
        }

        .meet-prompt-input:read-write { caret-color: var(--meet-prompt-accent); }
        .meet-prompt-input:read-only { cursor: default; }
        .meet-prompt-card .meet-prompt-input:focus-visible { outline: none; }

        .meet-prompt-consent {
          display: flex;
          align-items: flex-start;
          gap: 10px;
          margin-top: var(--meet-prompt-permission-gap);
          padding-inline: 7px;
          color: var(--meet-prompt-text);
          text-align: left;
          cursor: pointer;
        }

        .meet-prompt-consent input {
          flex: none;
          width: 17px;
          height: 17px;
          margin-top: 2px;
          accent-color: var(--meet-prompt-accent);
        }

        .meet-prompt-notice {
          display: grid;
          gap: 5px;
          margin-top: var(--meet-prompt-permission-gap);
          padding: 10px 14px 8px;
          border-radius: 14px;
          background: #f0e8fa;
          text-align: left;
        }

        .meet-prompt-notice p { font-style: italic; }

        .meet-prompt-text-button {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          gap: 6px;
          min-height: 29px;
          padding: 2px 5px;
          border-radius: 6px;
          background: transparent;
          color: var(--meet-prompt-accent);
          font-size: var(--meet-prompt-description-size);
          font-weight: 700;
        }

        .meet-prompt-text-button:hover:not(:disabled) { background: #e9dcfb; }
        .meet-prompt-notice .meet-prompt-text-button { justify-self: end; margin-top: 3px; }

        .meet-prompt-actions {
          display: grid;
          grid-template-columns: 1fr 1.3fr;
          gap: 10px;
          margin-top: var(--meet-prompt-gap);
        }

        .meet-prompt-card[data-step="permission"] .meet-prompt-actions {
          grid-template-columns: 1fr 1.76fr;
          margin-top: calc(var(--meet-prompt-permission-gap) + 5px);
        }

        .meet-prompt-primary,
        .meet-prompt-secondary,
        .meet-prompt-dashboard {
          display: flex;
          min-width: 0;
          min-height: var(--meet-prompt-button-height);
          align-items: center;
          justify-content: center;
          gap: 8px;
          padding: 7px 10px;
          border: 1px solid transparent;
          border-radius: 13px;
          font-size: var(--meet-prompt-subheading-size);
          font-weight: 740;
          line-height: 1.2;
        }

        .meet-prompt-primary { background: linear-gradient(155deg, #7724db, #5615bf); color: #fff; }
        .meet-prompt-primary:hover:not(:disabled) { background: #5314b7; }
        .meet-prompt-primary:disabled { background: #9b72d8; color: #fff; opacity: 1; }

        .meet-prompt-secondary { border-color: #c9c7de; background: transparent; color: #474866; }
        .meet-prompt-secondary:hover:not(:disabled) { background: #efebf8; }

        .meet-prompt-dashboard {
          width: 100%;
          margin-top: var(--meet-prompt-gap);
          border-color: #c39cf2;
          background: transparent;
          color: var(--meet-prompt-accent);
        }

        .meet-prompt-dashboard:hover { background: #f0e8fa; }
        .meet-prompt-card button svg { flex: none; }

        .meet-prompt-error {
          margin-top: 10px;
          color: #9a294a;
          font-size: 13px;
          text-align: left;
        }

        @media (prefers-reduced-motion: reduce) {
          .meet-prompt-backdrop, .meet-prompt-card, .meet-prompt-panel { animation: none; transition: none; }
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
    positionToolbarOverlays(pill);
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
    positionToolbarOverlays(pill);
  }

  function onKeyDown(e) {
    if (e.key !== "Escape") return;
    if (showConfirmModal) {
      showConfirmModal = false;
      renderStopConfirmation();
    } else if (showMeetJoinPrompt) {
      dismissMeetJoinPrompt(true);
    } else if (!closeRecordingEntryPopup() && shadowRoot?.getElementById("btn-live-preview")?.getAttribute("aria-expanded") === "true") {
      setLivePreviewOpen(false);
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

  function recordingAction(id, label, icon, attributes = "") {
    return `
      <span class="toolbar-action">
        <button type="button" id="${id}" class="icon-button" aria-label="${label}" ${attributes}>
          ${meetPromptIcon(recordingIcons[icon], 16)}
        </button>
        <span class="toolbar-tooltip" aria-hidden="true">${label}</span>
      </span>
    `;
  }

  function positionToolbarOverlays(pill) {
    const { top, bottom } = pill.getBoundingClientRect();
    const below = window.innerHeight - bottom;
    const opensAbove = below < 320 && top > below;
    pill.classList.toggle("tooltips-above", opensAbove);
    const popup = shadowRoot.getElementById("jotdown-recording-entry-popup");
    if (popup.parentElement === pill && !popup.hidden) {
      popup.style.maxHeight = `${Math.max(0, (opensAbove ? top : below) - 16)}px`;
    }
  }

  function applyLivePreviewSize(panel, size) {
    panel.style.setProperty("--preview-width", `${size.width}px`);
    panel.style.setProperty("--preview-height", `${size.height}px`);
    panel.style.setProperty("--preview-slide-height", `${Math.round(panel.offsetWidth * 0.48)}px`);
  }

  function setupLivePreviewResize(panel) {
    let drag;
    function resize(width, height) {
      const maxWidth = Math.max(0, window.innerWidth - 24);
      const maxHeight = Math.max(0, window.innerHeight - panel.getBoundingClientRect().top - 86);
      applyLivePreviewSize(panel, {
        width: Math.min(maxWidth, Math.max(245, Math.round(width))),
        height: Math.min(maxHeight, Math.max(245, Math.round(height))),
      });
    }

    function remember(initial) {
      const current = panel.getBoundingClientRect();
      if (!panel.isConnected || panel.hidden || !current.width || !current.height) return;
      const previous = livePreviewSize || defaultLivePreviewSize;
      const size = {
        width: current.width === initial.width ? previous.width : Math.round(current.width),
        height: current.height === initial.height ? previous.height : Math.round(current.height),
      };
      livePreviewSize = size;
      applyLivePreviewSize(panel, size);
      if (typeof chrome !== "undefined" && chrome.storage?.local) {
        void chrome.storage.local.set({ livePreviewSize: size }).catch(() => {});
      }
    }

    for (const handle of panel.querySelectorAll(".live-preview-resize")) {
      handle.onpointerdown = (event) => {
        if (event.button !== 0 || drag) return;
        const size = panel.getBoundingClientRect();
        drag = { size, x: event.clientX, y: event.clientY, pointerId: event.pointerId };
        handle.setPointerCapture(event.pointerId);
        event.preventDefault();
        event.stopPropagation();
      };
      handle.onpointermove = (event) => {
        if (drag?.pointerId !== event.pointerId) return;
        resize(
          drag.size.width + (handle.dataset.resize === "bottom" ? 0 : drag.x - event.clientX),
          drag.size.height + (handle.dataset.resize === "left" ? 0 : event.clientY - drag.y),
        );
      };
      handle.onlostpointercapture = (event) => {
        if (drag?.pointerId !== event.pointerId) return;
        remember(drag.size);
        drag = null;
      };
    }

    panel.querySelector('[data-resize="corner"]').onkeydown = (event) => {
      const steps = { ArrowLeft: [16, 0], ArrowRight: [-16, 0], ArrowDown: [0, 16], ArrowUp: [0, -16] };
      const step = steps[event.key];
      if (!step) return;
      const initial = panel.getBoundingClientRect();
      resize(initial.width + step[0], initial.height + step[1]);
      remember(initial);
      event.preventDefault();
      event.stopPropagation();
    };
  }

  function setLivePreviewOpen(open, restoreFocus = true) {
    const panel = shadowRoot?.getElementById("jotdown-live-preview");
    if (!panel || panel.hidden === !open) return;
    const button = shadowRoot.getElementById("btn-live-preview");
    button.setAttribute("aria-expanded", String(open));
    if (!open && restoreFocus && panel.contains(shadowRoot.activeElement)) button.focus();
    if (!open && panel.querySelector(".recording-entry-popup")) closeRecordingEntryPopup(false);
    panel.hidden = !open;
    previewDeleteEntry = null;
    if (open) {
      applyLivePreviewSize(panel, livePreviewSize || defaultLivePreviewSize);
      void refreshLivePreview();
    }
  }

  async function toggleLivePreview() {
    const panel = shadowRoot.getElementById("jotdown-live-preview");
    if (!panel.hidden) {
      setLivePreviewOpen(false);
      return;
    }
    const request = ++livePreviewRequest;
    const [popup, saved] = await Promise.all([
      sendBgMessage({ action: "IS_CAPTURE_POPUP_OPEN" }),
      typeof chrome !== "undefined" && chrome.storage?.local
        ? chrome.storage.local.get("livePreviewSize").catch(() => ({}))
        : {},
    ]);
    const size = saved.livePreviewSize;
    if (!livePreviewSize && Number.isFinite(size?.width) && size.width > 0 &&
        Number.isFinite(size.height) && size.height > 0) {
      livePreviewSize = size;
    }
    if (panel.isConnected && request === livePreviewRequest && !popup?.open) {
      setLivePreviewOpen(true);
    }
  }

  function navigateLivePreview(index) {
    livePreviewIndex = index;
    livePreviewSlide = null;
    previewDeleteEntry = null;
    renderLivePreviewEditors();
    void refreshLivePreview();
  }

  function previewEntries() {
    const slide = livePreviewSlide;
    const kind = livePreviewEditor;
    const key = slide && kind ? `${slide.id}:${kind}` : "";
    const entries = kind === "notes" ? slide?.quickNotes : slide?.bookmarks;
    return { key, entries, draft: previewDrafts.get(key) };
  }

  function pinPreviewSlide() {
    if (livePreviewIndex !== null || !livePreviewSlide) return;
    livePreviewIndex = livePreviewSlide.index;
    void refreshLivePreview();
  }

  function renderLivePreviewEditors() {
    const panel = shadowRoot?.getElementById("jotdown-live-preview");
    if (!panel) return;
    for (const button of panel.querySelectorAll("[data-preview-editor]")) {
      button.disabled = !livePreviewSlide;
      button.setAttribute("aria-pressed", String(button.dataset.previewEditor === livePreviewEditor));
    }

    const editor = shadowRoot.getElementById("jotdown-preview-editor");
    editor.hidden = !livePreviewEditor;
    if (editor.hidden) return;
    const { key, entries, draft } = previewEntries();
    const isNote = livePreviewEditor === "notes";
    const form = editor.querySelector("form");
    const textarea = form.querySelector("textarea");
    form.hidden = isNote;
    const text = draft?.text || "";
    const busy = Boolean(entryWriteRequest);
    if (textarea.value !== text) textarea.value = text;
    textarea.readOnly = busy;
    textarea.disabled = !entries;
    form.querySelector("[type=submit]").disabled = !entries || busy;
    form.querySelector("[data-preview-cancel]").disabled = !entries || busy;

    const list = editor.querySelector(".live-preview-entries");
    const listKey = JSON.stringify([key, entries]);
    if (list.dataset.entries !== listKey) {
      list.dataset.entries = listKey;
      list.replaceChildren(...(entries || []).map((entry) => {
        const row = document.createElement("li");
        row.innerHTML = '<p></p><div class="live-preview-actions"><button type="button">Edit</button><button type="button">Delete</button></div>';
        row.querySelector("p").textContent = entry.text || (isNote ? "Note" : "Bookmark");
        const [edit, remove] = row.querySelectorAll("button");
        edit.onclick = () => {
          if (entryWriteRequest) return;
          previewDeleteEntry = null;
          if (isNote) {
            renderLivePreviewEditors();
            openRecordingEntryPopup("note", edit, livePreviewSlide, entry);
            return;
          }
          previewDrafts.set(key, { id: entry.id, text: entry.text });
          renderLivePreviewEditors();
          textarea.focus();
        };
        remove.onclick = () => {
          if (entryWriteRequest) return;
          pinPreviewSlide();
          previewDeleteEntry = { key, id: entry.id, trigger: remove };
          renderLivePreviewEditors();
          editor.querySelector("[data-preview-keep]").focus();
        };
        return row;
      }));
    }
    for (const button of list.querySelectorAll("button")) button.disabled = busy;
    const confirm = editor.querySelector(".live-preview-delete");
    confirm.hidden = previewDeleteEntry?.key !== key || !entries?.some((entry) => entry.id === previewDeleteEntry.id);
    if (!confirm.hidden) {
      confirm.querySelector("p").textContent = `Delete this ${isNote ? "note" : "bookmark"}?`;
      confirm.querySelector("[data-preview-confirm]").disabled = busy;
      confirm.querySelector("[data-preview-keep]").disabled = busy;
    }
  }

  async function commitPreviewEntry(remove = false) {
    const { key, entries, draft } = previewEntries();
    const slide = livePreviewSlide;
    const isNote = livePreviewEditor === "notes";
    const label = isNote ? "Note" : "Bookmark";
    const deleting = previewDeleteEntry;
    const text = draft?.text || "";
    if (!entries || entryWriteRequest || (remove && deleting?.key !== key) || (isNote && !remove)) return;

    const create = !remove && !draft?.id;
    const id = remove ? deleting.id : draft?.id || draft?.newId || `b-${crypto.randomUUID()}`;
    if (create) previewDrafts.set(key, { text, newId: id });
    const moment = {
      lectureId: activeLectureId,
      slideId: slide.id,
      time: slide.id === activeSlideId ? formatTime(seconds) : slide.time,
    };
    const payload = isNote
      ? { action: "UPDATE_SLIDE_QUICK_NOTE", ...moment, noteId: id, remove: true }
      : remove
        ? { action: "DELETE_CAPTURE_BOOKMARK", ...moment, bookmarkId: id }
        : { action: "CAPTURE_BOOKMARK", ...moment, bookmarkId: id, createIfMissing: create, note: text };

    entryWriteRequest = sendBgMessage(payload);
    renderLivePreviewEditors();
    const result = await entryWriteRequest;
    entryWriteRequest = null;
    if (result?.status === (remove ? "deleted" : "saved")) {
      if (!remove || draft?.id === id) previewDrafts.delete(key);
      if (previewDeleteEntry === deleting) previewDeleteEntry = null;
      showToast(`${label} ${remove ? "deleted" : "saved"}`);
    } else {
      showToast(`Could not ${remove ? "delete" : "save"} ${label.toLowerCase()}`);
    }
    renderLivePreviewEditors();
    void refreshLivePreview();
  }

  async function refreshLivePreview() {
    const panel = shadowRoot?.getElementById("jotdown-live-preview");
    if (!panel || panel.hidden) return;
    const request = ++livePreviewRequest;
    const result = await sendBgMessage({
      action: "GET_CAPTURE_PREVIEW",
      lectureId: activeLectureId,
      index: livePreviewIndex,
      includeBookmarks: livePreviewEditor === "bookmarks",
    });
    if (!panel.isConnected || panel.hidden || request !== livePreviewRequest) return;

    const notes = panel.querySelector(".live-preview-notes p");
    if (result?.status !== "ok") {
      if (!livePreviewSlide) notes.textContent = "Live preview is temporarily unavailable.";
      renderLivePreviewEditors();
      return;
    }
    const slide = result?.slide;
    const slideChanged = livePreviewSlide?.id !== slide?.id;
    if (slideChanged) previewDeleteEntry = null;
    livePreviewSlide = slide && { ...slide, index: result.index };
    const title = panel.querySelector(".live-preview-slide");
    const image = panel.querySelector("img");
    const nextTitle = slide ? `Slide ${slide.number} of ${result.total}` : "No slides yet";
    if (title.textContent !== nextTitle) title.textContent = nextTitle;
    if (slideChanged) panel.querySelector(".live-preview-body").scrollTop = 0;
    shadowRoot.getElementById("jotdown-preview-previous").disabled = result.index <= 0;
    shadowRoot.getElementById("jotdown-preview-next").disabled = result.index >= result.total - 1;
    shadowRoot.getElementById("jotdown-preview-latest").disabled = !slide || livePreviewIndex === null;
    if (slide?.imageDataUrl) {
      if (image.getAttribute("src") !== slide.imageDataUrl) image.src = slide.imageDataUrl;
      image.hidden = false;
    } else {
      image.hidden = true;
      image.removeAttribute("src");
    }

    let text = slide?.captions || "";
    if (slide?.polished) {
      const template = document.createElement("template");
      template.innerHTML = slide.polished.replace(/<\/(?:h[1-6]|p|li)>|<br\s*\/?>/gi, "$&\n");
      text = template.content.textContent.trim() || text;
    }
    const nextNotes = text || (slide ? "No notes for this slide yet." : "No slide captured yet.");
    if (notes.textContent !== nextNotes) notes.textContent = nextNotes;
    renderLivePreviewEditors();
  }

  function renderPill() {
    if (!shadowRoot) return;
    const slot = shadowRoot.getElementById("pill-slot");
    if (!slot) return;

    if (!isCapturing) {
      livePreviewIndex = null;
      livePreviewSlide = null;
      livePreviewEditor = null;
      previewDeleteEntry = null;
      recordingEntryTrigger = null;
      previewDrafts.clear();
      slot.innerHTML = "";
      return;
    }

    const slideLabel = `${slideCount} ${slideCount === 1 ? "Slide" : "Slides"}`;
    const wordLabel = `${wordCount.toLocaleString()} ${wordCount === 1 ? "Word" : "Words"}`;
    const pauseLabel = isPaused ? "Resume" : "Pause";
    const existingPill = shadowRoot.getElementById("jotdown-pill");

    if (existingPill) {
      const dot = shadowRoot.getElementById("jotdown-dot");
      const label = shadowRoot.getElementById("jotdown-status-label");
      const slidesEl = shadowRoot.getElementById("jotdown-slides");
      const wordsEl = shadowRoot.getElementById("jotdown-words");
      const timerEl = shadowRoot.getElementById("jotdown-timer");
      const pauseBtn = shadowRoot.getElementById("btn-pause-toggle");
      const notesBtn = shadowRoot.getElementById("btn-quick-note");
      const bookmarkBtn = shadowRoot.getElementById("btn-bookmark");

      if (dot) dot.className = isPaused ? "dot-paused" : "dot-active";
      if (label) label.textContent = isPaused ? "JotDown Paused" : "JotDown Active";
      if (slidesEl) slidesEl.textContent = slideLabel;
      if (wordsEl) wordsEl.textContent = wordLabel;
      if (timerEl) timerEl.textContent = formatTime(seconds);
      if (pauseBtn && pauseBtn.getAttribute("aria-label") !== pauseLabel) {
        pauseBtn.setAttribute("aria-label", pauseLabel);
        pauseBtn.innerHTML = meetPromptIcon(recordingIcons[isPaused ? "resume" : "pause"], 16);
        pauseBtn.nextElementSibling.textContent = pauseLabel;
      }
      if (bookmarkBtn) bookmarkBtn.disabled = isPaused || slideCount === 0;
      if (notesBtn) notesBtn.disabled = !activeSlideId;
      onResize();
      return;
    }

    const posStyle =
      pillX === null
        ? `top: ${pillY}px; left: 50%; transform: translateX(-50%);`
        : `top: ${pillY}px; left: ${pillX}px; transform: none;`;

    slot.innerHTML = `
      <div id="jotdown-pill" class="pill-container" style="${posStyle}">
        <div class="status-badge">
          <span id="jotdown-dot" class="${isPaused ? "dot-paused" : "dot-active"}"></span>
          <span id="jotdown-status-label">${isPaused ? "JotDown Paused" : "JotDown Active"}</span>
        </div>

        <span id="jotdown-slides" class="meta-stat">${slideLabel}</span>
        <span id="jotdown-words" class="meta-stat">${wordLabel}</span>
        <span id="jotdown-timer" class="meta-stat">${formatTime(seconds)}</span>

        <div class="btn-group" role="group" aria-label="Recording controls">
          ${recordingAction("btn-live-preview", "Live Preview", "preview", 'aria-expanded="false" aria-controls="jotdown-live-preview"')}
          ${recordingAction("btn-pause-toggle", pauseLabel, isPaused ? "resume" : "pause")}
          ${recordingAction("btn-quick-note", "Notes", "notes", `aria-expanded="false" aria-haspopup="dialog" aria-controls="jotdown-recording-entry-popup" ${!activeSlideId ? "disabled" : ""}`)}
          ${recordingAction("btn-bookmark", "Bookmark", "bookmark", `aria-expanded="false" aria-haspopup="dialog" aria-controls="jotdown-recording-entry-popup" ${isPaused || slideCount === 0 ? "disabled" : ""}`)}
          ${recordingAction("btn-stop", "Stop & Review", "stop")}
        </div>

        <form id="jotdown-recording-entry-popup" class="recording-entry-popup" role="dialog" aria-labelledby="jotdown-recording-entry-title" aria-describedby="jotdown-recording-entry-meta" hidden>
          <h2 id="jotdown-recording-entry-title"></h2>
          <p id="jotdown-recording-entry-meta" class="recording-entry-meta"></p>
          <textarea rows="3"></textarea>
          <p class="recording-entry-error" role="alert" hidden></p>
          <div class="modal-actions">
            <button type="button" class="modal-btn-cancel">Cancel</button>
            <button type="submit" class="recording-entry-save"></button>
          </div>
        </form>
      </div>

      <section id="jotdown-live-preview" class="live-preview" aria-labelledby="jotdown-preview-title" hidden>
        <header class="live-preview-header">
          <h2 id="jotdown-preview-title">Live Preview</h2>
          <button type="button" id="jotdown-preview-latest" class="live-preview-latest" disabled>Latest Slide</button>
        </header>
        <nav class="live-preview-nav" aria-label="Slide navigation">
          <button type="button" id="jotdown-preview-previous" disabled>
            ${meetPromptIcon('<path d="m15 6-6 6 6 6"/>', 12)} Previous
          </button>
          <h3 class="live-preview-slide" aria-live="polite">No slides yet</h3>
          <button type="button" id="jotdown-preview-next" disabled>
            Next ${meetPromptIcon('<path d="m9 6 6 6-6 6"/>', 12)}
          </button>
        </nav>
        <div class="live-preview-content">
          <div class="live-preview-body">
            <img alt="Captured slide" hidden />
            <div class="live-preview-notes">
              <h3>Lecture notes</h3>
              <p>Loading preview…</p>
            </div>
          </div>
          <div class="live-preview-editors">
            <div class="live-preview-cards">
              <button type="button" data-preview-editor="notes" aria-pressed="false" aria-expanded="false" aria-haspopup="dialog" aria-controls="jotdown-preview-editor jotdown-recording-entry-popup" disabled>
                My Notes
              </button>
              <button type="button" data-preview-editor="bookmarks" aria-pressed="false" aria-controls="jotdown-preview-editor" disabled>
                Bookmarks
              </button>
            </div>
            <section id="jotdown-preview-editor" hidden>
              <form class="live-preview-editor">
                <textarea rows="2" aria-label="Bookmark note" placeholder="What makes this moment important?" disabled></textarea>
                <div class="live-preview-actions">
                  <button type="button" data-preview-cancel>Cancel</button>
                  <button type="submit">Save</button>
                </div>
              </form>
              <div class="live-preview-delete" role="group" aria-label="Confirm deletion" hidden>
                <p></p>
                <div class="live-preview-actions">
                  <button type="button" data-preview-keep aria-label="Cancel deletion">Cancel</button>
                  <button type="button" data-preview-confirm aria-label="Confirm deletion">Delete</button>
                </div>
              </div>
              <ul class="live-preview-entries"></ul>
            </section>
          </div>
        </div>
        <span class="live-preview-resize" data-resize="left" aria-hidden="true"></span>
        <span class="live-preview-resize" data-resize="bottom" aria-hidden="true"></span>
        <button type="button" class="live-preview-resize" data-resize="corner" aria-label="Resize Live Preview" title="Drag to resize or use the arrow keys"></button>
      </section>

      <div id="toast" class="toast" role="status">
        <span id="toast-text"></span>
      </div>
    `;

    const pill = shadowRoot.getElementById("jotdown-pill");
    if (pill) {
      pill.onmousedown = (e) => {
        if (e.button !== 0 || e.target.closest?.("button, .recording-entry-popup")) return;
        isDragging = true;
        dragStartX = e.clientX;
        dragStartY = e.clientY;
        const rect = pill.getBoundingClientRect();
        pillStartLeft = rect.left;
        pillStartTop = rect.top;
        pill.style.cursor = "grabbing";
        e.preventDefault();
      };
      onResize();
    }

    shadowRoot.getElementById("btn-live-preview").onclick = toggleLivePreview;
    shadowRoot.getElementById("jotdown-preview-previous").onclick = () => {
      if (livePreviewSlide) navigateLivePreview(livePreviewSlide.index - 1);
    };
    shadowRoot.getElementById("jotdown-preview-next").onclick = () => {
      if (livePreviewSlide) navigateLivePreview(livePreviewSlide.index + 1);
    };
    shadowRoot.getElementById("jotdown-preview-latest").onclick = () => navigateLivePreview(null);

    const previewPanel = shadowRoot.getElementById("jotdown-live-preview");
    setupLivePreviewResize(previewPanel);
    for (const button of previewPanel.querySelectorAll("[data-preview-editor]")) {
      button.onclick = () => {
        livePreviewEditor = button.dataset.previewEditor;
        previewDeleteEntry = null;
        renderLivePreviewEditors();
        if (livePreviewEditor === "notes") {
          openRecordingEntryPopup("note", button, livePreviewSlide);
        } else {
          if (previewPanel.querySelector(".recording-entry-popup")) closeRecordingEntryPopup(false);
          void refreshLivePreview();
        }
      };
    }

    const editor = shadowRoot.getElementById("jotdown-preview-editor");
    const textarea = editor.querySelector("textarea");
    textarea.onfocus = pinPreviewSlide;
    textarea.onkeydown = (event) => {
      if (event.key !== "Escape") event.stopPropagation();
    };
    textarea.oninput = () => {
      const { key, draft } = previewEntries();
      if (!key || entryWriteRequest) return;
      previewDrafts.set(key, { ...draft, text: textarea.value });
      renderLivePreviewEditors();
    };
    editor.querySelector("form").onsubmit = (event) => {
      event.preventDefault();
      void commitPreviewEntry();
    };
    editor.querySelector("[data-preview-cancel]").onclick = () => {
      previewDrafts.delete(previewEntries().key);
      renderLivePreviewEditors();
      textarea.focus();
    };
    editor.querySelector("[data-preview-keep]").onclick = () => {
      const trigger = previewDeleteEntry?.trigger;
      previewDeleteEntry = null;
      renderLivePreviewEditors();
      if (trigger?.isConnected) trigger.focus();
    };
    editor.querySelector("[data-preview-confirm]").onclick = () => void commitPreviewEntry(true);

    const pauseBtn = shadowRoot.getElementById("btn-pause-toggle");
    if (pauseBtn) {
      pauseBtn.onclick = (e) => {
        e.stopPropagation();
        isPaused = !isPaused;
        if (isPaused) {
          if (localTabMediaRecorder?.state === "recording") localTabMediaRecorder.pause();
          flushAllPendingCaptions();
          sendBgMessage({ action: "PAUSE_CAPTURE" }).catch(() => {});
        } else {
          if (localTabMediaRecorder?.state === "paused") localTabMediaRecorder.resume();
          else if (localTabAudioStream && !localTabMediaRecorder) startLocalRecorderSegment(activeSlideId);
          sendBgMessage({ action: "RESUME_CAPTURE" }).catch(() => {});
        }
        if (typeof chrome !== "undefined" && chrome.storage && chrome.storage.local) {
          chrome.storage.local.set({ isPaused });
        }
        renderPill();
      };
    }

    shadowRoot.getElementById("btn-quick-note").onclick = (event) => openRecordingEntryPopup("note", event.currentTarget);
    shadowRoot.getElementById("btn-bookmark").onclick = (event) => openRecordingEntryPopup("bookmark", event.currentTarget);

    const stopBtn = shadowRoot.getElementById("btn-stop");
    if (stopBtn) {
      stopBtn.onclick = (e) => {
        e.stopPropagation();
        openStopConfirmation(activeLectureId);
      };
    }
  }

  function openRecordingEntryPopup(kind, trigger, slide, entry) {
    const isNote = kind === "note";
    const slideId = slide?.id || activeSlideId;
    if (!isCapturing || entryWriteRequest || (isNote ? !slideId : isPaused || !slideCount)) return;
    const popup = shadowRoot.getElementById("jotdown-recording-entry-popup");
    const textarea = popup.querySelector("textarea");
    if (!popup.hidden) {
      if (recordingEntryTrigger === trigger) {
        textarea.focus();
        return;
      }
      closeRecordingEntryPopup(false);
    }

    const moment = {
      lectureId: activeLectureId,
      slideId,
      slideNumber: slide?.number || slideCount,
      time: entry?.time ?? (slide && slide.id !== activeSlideId ? slide.time : formatTime(seconds)),
    };
    const noteId = isNote ? entry?.id || `n-${crypto.randomUUID()}` : null;
    const label = isNote ? "Note" : "Bookmark";
    const preview = trigger.closest(".live-preview");
    const pill = shadowRoot.getElementById("jotdown-pill");
    (preview || pill).append(popup);
    popup.classList.toggle("preview-note-popup", Boolean(preview));
    popup.style.removeProperty("max-height");

    const cancel = popup.querySelector('[type="button"]');
    const submit = popup.querySelector('[type="submit"]');
    const error = popup.querySelector(".recording-entry-error");
    popup.querySelector("h2").textContent = isNote ? (entry ? "Edit Note" : "Quick Note") : "Bookmark moment";
    popup.querySelector(".recording-entry-meta").textContent = `Slide ${moment.slideNumber} · ${moment.time}`;
    textarea.setAttribute("aria-label", isNote ? "Quick note" : "Bookmark note");
    textarea.placeholder = isNote ? "Write something important before you forget…" : "What makes this moment important?";
    textarea.value = entry?.text || "";
    submit.textContent = `Save ${label}`;
    submit.disabled = isNote && !textarea.value.trim();
    error.hidden = true;
    popup.hidden = false;
    recordingEntryTrigger = trigger;
    if (trigger.hasAttribute("aria-expanded")) trigger.setAttribute("aria-expanded", "true");
    if (preview) pinPreviewSlide();
    else positionToolbarOverlays(pill);
    textarea.focus();

    cancel.onclick = () => closeRecordingEntryPopup();
    textarea.oninput = () => { submit.disabled = isNote && !textarea.value.trim(); };
    popup.onkeydown = (event) => {
      event.stopPropagation();
      if (event.key === "Escape") {
        event.preventDefault();
        closeRecordingEntryPopup();
      }
    };
    popup.onsubmit = async (event) => {
      event.preventDefault();
      if (submit.disabled || entryWriteRequest) return;
      popup.setAttribute("aria-busy", "true");
      cancel.disabled = submit.disabled = textarea.readOnly = true;
      error.hidden = true;
      entryWriteRequest = sendBgMessage(isNote
        ? { action: "UPDATE_SLIDE_QUICK_NOTE", ...moment, noteId, text: textarea.value, create: !entry }
        : { action: "CAPTURE_BOOKMARK", ...moment, note: textarea.value.trim() }
      );
      renderLivePreviewEditors();
      const result = await entryWriteRequest;
      entryWriteRequest = null;
      if (!popup.isConnected) return;
      popup.removeAttribute("aria-busy");
      cancel.disabled = submit.disabled = textarea.readOnly = false;
      renderLivePreviewEditors();
      if (result?.status === "saved") {
        closeRecordingEntryPopup();
        showToast(`${label} saved`);
        void refreshLivePreview();
      } else {
        error.textContent = `Could not save the ${kind}. Try again.`;
        error.hidden = false;
        textarea.focus();
      }
    };
  }

  function closeRecordingEntryPopup(restoreFocus = true) {
    const popup = shadowRoot?.getElementById("jotdown-recording-entry-popup");
    if (!popup || popup.hidden) return false;
    if (popup.hasAttribute("aria-busy")) return true;
    popup.hidden = true;
    popup.reset();
    const trigger = recordingEntryTrigger;
    recordingEntryTrigger = null;
    if (trigger?.hasAttribute("aria-expanded")) trigger.setAttribute("aria-expanded", "false");
    if (restoreFocus && trigger?.isConnected) trigger.focus();
    return true;
  }

  // Direct tab audio capture fallback (used when Chrome blocks silent tabCapture from webpage modal clicks)
  let localTabAudioStream = null;
  let localTabMediaRecorder = null;
  let localTabAudioChunks = [];
  let localTabAudioSlideId = null;
  let localTabAudioStartedAt = 0;

  function pickLocalAudioMime() {
    if (typeof MediaRecorder === "undefined") return "audio/webm";
    if (MediaRecorder.isTypeSupported("audio/webm;codecs=opus")) return "audio/webm;codecs=opus";
    if (MediaRecorder.isTypeSupported("audio/webm")) return "audio/webm";
    return "";
  }

  function flushLocalChunksToBackground(chunks, slideId, lectureId, mimeType, durationSec) {
    return new Promise((resolve) => {
      if (!chunks.length || !slideId || !lectureId) {
        resolve();
        return;
      }
      const blob = new Blob(chunks, { type: mimeType || "audio/webm" });
      if (blob.size < 400) {
        resolve();
        return;
      }
      const reader = new FileReader();
      reader.onloadend = () => {
        if (typeof reader.result !== "string") {
          resolve();
          return;
        }
        sendBgMessage({
          action: "SAVE_LOCAL_SLIDE_AUDIO",
          lectureId,
          slideId,
          dataUrl: reader.result,
          mimeType: mimeType || "audio/webm",
          durationSec,
        })
          .catch(() => {})
          .finally(() => resolve());
      };
      reader.onerror = () => resolve();
      reader.readAsDataURL(blob);
    });
  }

  function startLocalRecorderSegment(slideId) {
    if (!localTabAudioStream || !isCapturing || isPaused || !slideId) return;
    const audioTracks = localTabAudioStream.getAudioTracks();
    if (!audioTracks.length || audioTracks[0].readyState !== "live") return;
    const mimeType = pickLocalAudioMime();
    const chunks = [];
    localTabAudioChunks = chunks;
    localTabAudioSlideId = slideId || activeSlideId;
    localTabAudioStartedAt = Date.now();
    try {
      const audioOnlyStream = new MediaStream(audioTracks);
      const recorder = mimeType
        ? new MediaRecorder(audioOnlyStream, { mimeType, audioBitsPerSecond: 48000 })
        : new MediaRecorder(audioOnlyStream);
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunks.push(ev.data);
      };
      localTabMediaRecorder = recorder;
      recorder.start(2000);
    } catch {
      localTabMediaRecorder = null;
    }
  }

  function rotateLocalSlideAudio(nextSlideId) {
    if (!localTabAudioStream || !isCapturing) return;
    const prevSlideId = localTabAudioSlideId || activeSlideId;
    const lectureId = activeLectureId;
    const recorder = localTabMediaRecorder;
    if (!recorder || recorder.state === "inactive") {
      startLocalRecorderSegment(nextSlideId);
      return;
    }
    const chunksRef = localTabAudioChunks;
    const mime = recorder.mimeType || "audio/webm";
    const dur = Math.max(1, Math.round((Date.now() - localTabAudioStartedAt) / 1000));
    localTabMediaRecorder = null;
    localTabAudioChunks = [];
    recorder.onstop = () => {
      flushLocalChunksToBackground(chunksRef, prevSlideId, lectureId, mime, dur);
      if (localTabAudioStream && isCapturing) {
        startLocalRecorderSegment(nextSlideId);
      }
    };
    try {
      recorder.stop();
    } catch {
      startLocalRecorderSegment(nextSlideId);
    }
  }

  function stopLocalTabAudioCapture() {
    const recorder = localTabMediaRecorder;
    const chunksRef = localTabAudioChunks;
    const slideId = localTabAudioSlideId || activeSlideId;
    const lectureId = activeLectureId;
    const dur = Math.max(1, Math.round((Date.now() - localTabAudioStartedAt) / 1000));
    localTabMediaRecorder = null;
    localTabAudioChunks = [];
    localTabAudioSlideId = null;

    let flushPromise = Promise.resolve();
    if (recorder && recorder.state !== "inactive") {
      const mime = recorder.mimeType || "audio/webm";
      flushPromise = new Promise((resolve) => {
        recorder.onstop = () => {
          flushLocalChunksToBackground(chunksRef, slideId, lectureId, mime, dur).finally(resolve);
        };
        try {
          recorder.stop();
        } catch {
          resolve();
        }
      });
    }

    if (localTabAudioStream) {
      localTabAudioStream.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {}
      });
      localTabAudioStream = null;
    }
    sendBgMessage({ action: "SET_AUDIO_FALLBACK_STATE", active: false }).catch(() => {});
    return flushPromise;
  }

  async function startLocalTabAudioCapture() {
    if (!navigator.mediaDevices?.getDisplayMedia) return false;
    if (localTabAudioStream && localTabAudioStream.getAudioTracks().some((t) => t.readyState === "live")) {
      audioFallbackActive = true;
      renderPill();
      return true;
    }
    const lectureId = activeLectureId;
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        audio: true,
        video: true,
        preferCurrentTab: true,
        selfBrowserSurface: "include",
      });
      if (!isCapturing || activeLectureId !== lectureId || audioFallbackActive) {
        stream.getTracks().forEach((track) => track.stop());
        return audioFallbackActive;
      }
      // Immediately release unused video track so only tab audio stays active
      stream.getVideoTracks().forEach((t) => t.stop());
      const audioTracks = stream.getAudioTracks();
      if (!audioTracks.length) {
        stream.getTracks().forEach((t) => t.stop());
        return false;
      }
      localTabAudioStream = stream;
      audioTracks[0].addEventListener("ended", () => {
        stopLocalTabAudioCapture();
        audioFallbackActive = false;
        if (isCapturing) showToast("Tab audio stopped. Reopen the JotDown popup to reconnect.");
      });
      audioFallbackActive = true;
      sendBgMessage({ action: "SET_AUDIO_FALLBACK_STATE", active: true }).catch(() => {});
      if (activeSlideId) startLocalRecorderSegment(activeSlideId);
      return true;
    } catch {
      return false;
    }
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
      reportedTranscriptionFailure = false;
      audioFallbackActive = Boolean(result?.audioFallbackActive);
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
      // If tabCapture wasn't available (e.g. centered Meet modal start) and Whisper isn't disabled, prompt 1-click tab audio capture
      if (!audioFallbackActive && result?.whisperMode !== "off" && hasExtension && isMeetPage()) {
        void startLocalTabAudioCapture().then((started) => {
          if (!started && !audioFallbackActive && isCapturing && activeLectureId === result?.lectureId) {
            showToast("Tab audio is unavailable. Open the JotDown popup to reconnect.");
          }
        });
      }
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

      // Flush final slide's local audio clip into IndexedDB before stopping the session
      await stopLocalTabAudioCapture();
      setLivePreviewOpen(false, false);
      await entryWriteRequest;

      detachMeetLeaveListener();
      stopCaptionScraper();
      stopSlideDetector();
      stopTimer();

      isCapturing = false;
      isPaused = false;
      audioFallbackActive = false;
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

  function openStopConfirmation(lectureId) {
    if (!isCapturing || isFinishingCapture || !lectureId || lectureId !== activeLectureId) return false;
    showConfirmModal = true;
    renderStopConfirmation();
    return true;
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
        'button[aria-label="Captions and translation"]',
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
          /\b(?:call_end|translate_cc|closed_caption_off|closed_caption|present_to_all)\b/.test(rawText)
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
    meetPromptStep = "invitation";
    meetPromptConsentChecked = false;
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

  function meetPromptIcon(path, size = 18) {
    return `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${path}</svg>`;
  }

  function meetPromptMascot(step) {
    const idle = step === "onboarding";
    const invitation = step === "invitation";
    const asset = idle ? "01_Idle_Default" : "02_Ready_to_Record";
    const base = chrome.runtime.getURL(`jot/${asset}`);
    return `
      <div class="meet-prompt-mascot" aria-hidden="true">
        <span class="meet-prompt-mascot-art" data-mood="${idle ? "idle" : "ready"}">
          ${invitation ? "" : `<img class="meet-prompt-mascot-shadow" src="${base}.shadow.webp" alt="" />`}
          <span class="meet-prompt-mascot-body">
            <span class="meet-prompt-mascot-halo"></span>
            <img src="${base}.bubble.webp" data-mascot-bubble alt="" />
            ${idle ? `<img src="${base}.eyes.webp" data-mascot-eyes alt="" />` : ""}
          </span>
        </span>
      </div>
    `;
  }

  async function animateMeetPromptMascot(card) {
    const mascot = card.querySelector(".meet-prompt-mascot-art");
    const bubble = mascot.querySelector("[data-mascot-bubble]");
    bubble.onerror = () => {
      bubble.onerror = null;
      bubble.src = chrome.runtime.getURL("logo.png");
    };

    try {
      const { animateJot } = await import(chrome.runtime.getURL("assets/jot-motion.js"));
      if (!mascot.isConnected) return;
      const { dispose } = animateJot(mascot.dataset.mood, {
        body: mascot.querySelector(".meet-prompt-mascot-body"),
        shadow: mascot.querySelector(".meet-prompt-mascot-shadow"),
        eyes: mascot.querySelector("[data-mascot-eyes]"),
        halo: mascot.querySelector(".meet-prompt-mascot-halo"),
      });
      disposeMeetPromptMascot = dispose;
    } catch {
      // Keep the still mascot if the animation module is unavailable.
    }
  }

  function setMeetPromptStep(step) {
    meetPromptStep = step;
    meetPromptConsentChecked = false;
    renderMeetJoinPrompt();
  }

  function renderMeetJoinPrompt() {
    disposeMeetPromptMascot?.();
    disposeMeetPromptMascot = null;
    const slot = shadowRoot?.getElementById("prompt-slot");
    if (!slot) return;

    if (!showMeetJoinPrompt || isCapturing) {
      const hadFocus = slot.contains(shadowRoot.activeElement);
      slot.replaceChildren();
      if (hadFocus && meetPromptReturnFocus?.isConnected) {
        meetPromptReturnFocus.focus({ preventScroll: true });
      }
      meetPromptReturnFocus = null;
      return;
    }

    let card = shadowRoot.getElementById("jotdown-meet-prompt");
    if (!card) {
      meetPromptReturnFocus = document.activeElement;
      slot.innerHTML = `
        <div id="meet-prompt-backdrop" class="meet-prompt-backdrop">
          <div id="jotdown-meet-prompt" class="meet-prompt-card" role="dialog" aria-modal="true" tabindex="-1"></div>
        </div>
      `;
      const backdrop = shadowRoot.getElementById("meet-prompt-backdrop");
      backdrop.onclick = (event) => {
        if (event.target === backdrop) dismissMeetJoinPrompt(true);
      };
      card = shadowRoot.getElementById("jotdown-meet-prompt");
      card.onkeydown = (event) => {
        if (event.key !== "Tab") return;
        const controls = card.querySelectorAll('button:not(:disabled), input:not(:disabled):not([tabindex="-1"])');
        const first = controls[0];
        const last = controls[controls.length - 1];
        const focused = shadowRoot.activeElement;
        if (event.shiftKey && (focused === first || focused === card)) {
          event.preventDefault();
          last?.focus();
        } else if (!event.shiftKey && focused === last) {
          event.preventDefault();
          first?.focus();
        }
      };
    }

    const next = meetPromptIcon('<path d="m9 6 6 6-6 6"/>');
    card.dataset.step = meetPromptStep;
    card.removeAttribute("aria-busy");
    card.removeAttribute("aria-label");
    card.setAttribute("aria-labelledby", "meet-prompt-heading");

    if (meetPromptStep === "invitation") {
      card.innerHTML = `
        <button id="prompt-btn-close" class="meet-prompt-close" type="button" title="Dismiss for this meeting" aria-label="Dismiss">
          ${meetPromptIcon('<path d="m6 6 12 12M18 6 6 18"/>')}
        </button>
        <div class="meet-prompt-panel">
          ${meetPromptMascot(meetPromptStep)}
          <h2 id="meet-prompt-heading" class="meet-prompt-title">Capture this lecture with JotDown?</h2>
          <p class="meet-prompt-desc">Auto-enable captions and save slides and notes on your device.</p>
          <div class="meet-prompt-actions">
            <button id="prompt-btn-later" class="meet-prompt-secondary" type="button">Not now</button>
            <button id="prompt-btn-setup" class="meet-prompt-primary" type="button">Set Up Capture</button>
          </div>
        </div>
      `;
      card.querySelector("#prompt-btn-close").onclick = () => dismissMeetJoinPrompt(true);
      card.querySelector("#prompt-btn-later").onclick = () => dismissMeetJoinPrompt(true);
      card.querySelector("#prompt-btn-setup").onclick = () => setMeetPromptStep("onboarding");
    } else if (meetPromptStep === "onboarding") {
      const captions = meetPromptIcon('<path d="M6 7h12M6 11h8M6 15h4"/><path d="M21 15a2 2 0 0 1-2 2H9l-5 4v-4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h15a2 2 0 0 1 2 2z"/>');
      const videoOff = meetPromptIcon('<path d="m2 2 20 20M9 4h5a2 2 0 0 1 2 2v3l4.5-3 1.5 1v10M16 16v1a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h1"/>');
      const storage = meetPromptIcon('<ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M3 5v14c0 1.7 4 3 9 3s9-1.3 9-3V5M3 12c0 1.7 4 3 9 3s9-1.3 9-3"/>');
      card.innerHTML = `
        <div class="meet-prompt-panel">
          ${meetPromptMascot(meetPromptStep)}
          <h2 id="meet-prompt-heading" class="meet-prompt-title">Your lecture, on your device.</h2>
          <div class="meet-prompt-info-cards">
            <section class="meet-prompt-info-card">
              <span class="meet-prompt-info-icon">${captions}</span>
              <div><h3>Captured</h3><p>JotDown enables Meet captions, hides them during capture, and saves their text and shared slides. Captions become visible again when you stop.</p></div>
            </section>
            <section class="meet-prompt-info-card">
              <span class="meet-prompt-info-icon">${videoOff}</span>
              <div><h3>Not captured</h3><p>No microphone or camera recordings.</p></div>
            </section>
            <section class="meet-prompt-info-card">
              <span class="meet-prompt-info-icon">${storage}</span>
              <div><h3>Processed locally</h3><p>Allow Chrome to share the Meet tab audio. On-device Whisper compares the speech with Meet captions and preserves the original text.</p></div>
            </section>
          </div>
          <p class="meet-prompt-note">Confirm the instructor has allowed capture for personal study.</p>
          <div class="meet-prompt-actions">
            <button id="prompt-btn-back" class="meet-prompt-secondary" type="button">Back</button>
            <button id="prompt-btn-continue" class="meet-prompt-primary" type="button">Continue ${next}</button>
          </div>
        </div>
      `;
      card.querySelector("#prompt-btn-back").onclick = () => setMeetPromptStep("invitation");
      card.querySelector("#prompt-btn-continue").onclick = () => setMeetPromptStep("permission");
    } else {
      card.removeAttribute("aria-labelledby");
      card.setAttribute("aria-label", "Capture permission");
      renderMeetPromptPermission(card, next);
    }

    void animateMeetPromptMascot(card);
    card.scrollTop = 0;
    card.focus({ preventScroll: true });
  }

  function renderMeetPromptPermission(card, nextIcon) {
    const edit = meetPromptIcon('<path d="m14 6 4 4M3 21l4.5-1 13-13a1.5 1.5 0 0 0-4-4l-13 13z"/>');
    const copy = meetPromptIcon('<rect width="13" height="14" x="8" y="8" rx="2"/><path d="M16 8V4a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h4"/>');
    const copied = meetPromptIcon('<path d="m5 12 4 4L19 6"/>');
    card.innerHTML = `
      <div class="meet-prompt-panel">
        ${meetPromptMascot("permission")}
        <div class="meet-prompt-field">
          <div>
            <label class="meet-prompt-label" for="prompt-subject-input">Subject</label>
            <input id="prompt-subject-input" class="meet-prompt-input" type="text" readonly tabindex="-1" />
          </div>
          <button id="prompt-btn-edit" class="meet-prompt-text-button" type="button" aria-label="Edit subject" aria-pressed="false">${edit} Edit</button>
        </div>
        <label class="meet-prompt-consent">
          <input id="prompt-consent-check" type="checkbox" />
          <span>The instructor has allowed capture for personal study.</span>
        </label>
        <div class="meet-prompt-notice">
          <strong>Notice to share when required</strong>
          <p>“${MEET_PROMPT_NOTICE}”</p>
          <button id="prompt-btn-copy" type="button" class="meet-prompt-text-button">${copy} Copy notice</button>
        </div>
        <p class="meet-prompt-error" role="alert" hidden></p>
        <div class="meet-prompt-actions">
          <button id="prompt-btn-back" class="meet-prompt-secondary" type="button">Back</button>
          <button id="prompt-btn-start-direct" class="meet-prompt-primary" type="button" disabled>Start Capture ${nextIcon}</button>
        </div>
      </div>
    `;

    const subjectInput = card.querySelector("#prompt-subject-input");
    const editButton = card.querySelector("#prompt-btn-edit");
    const backButton = card.querySelector("#prompt-btn-back");
    const consentBox = card.querySelector("#prompt-consent-check");
    const copyButton = card.querySelector("#prompt-btn-copy");
    const startButton = card.querySelector("#prompt-btn-start-direct");
    const error = card.querySelector(".meet-prompt-error");

    function persistMeetPromptSubject(value) {
      const cleaned = (value || "").trim() || "Computer science";
      meetPromptSubject = cleaned;
      if (typeof chrome !== "undefined" && chrome.storage?.local) {
        try {
          chrome.storage.local.set({ subject: cleaned });
        } catch {}
      }
      return cleaned;
    }

    subjectInput.value = meetPromptSubject;
    let savedSubject = meetPromptSubject;
    function setSubjectEditing(editing) {
      if (editing) {
        savedSubject = meetPromptSubject;
      } else {
        subjectInput.value = persistMeetPromptSubject(subjectInput.value);
      }
      subjectInput.readOnly = !editing;
      subjectInput.tabIndex = editing ? 0 : -1;
      editButton.setAttribute("aria-pressed", String(editing));
      if (editing) subjectInput.focus();
    }
    editButton.onclick = () => setSubjectEditing(subjectInput.readOnly);
    subjectInput.onclick = () => {
      if (subjectInput.readOnly) setSubjectEditing(true);
    };
    subjectInput.oninput = () => { meetPromptSubject = subjectInput.value; };
    subjectInput.onblur = (event) => {
      if (!subjectInput.readOnly && event.relatedTarget !== editButton) setSubjectEditing(false);
    };
    subjectInput.onkeydown = (event) => {
      if (event.key === "Tab") return;
      event.stopPropagation();
      if (event.isComposing || (event.key !== "Enter" && event.key !== "Escape")) return;
      event.preventDefault();
      if (event.key === "Escape") subjectInput.value = savedSubject;
      setSubjectEditing(false);
      editButton.focus();
    };

    backButton.onclick = () => setMeetPromptStep("onboarding");
    consentBox.onchange = () => {
      meetPromptConsentChecked = consentBox.checked;
      startButton.disabled = !meetPromptConsentChecked;
    };
    copyButton.onclick = async () => {
      error.hidden = true;
      try {
        await navigator.clipboard.writeText(MEET_PROMPT_NOTICE);
        copyButton.innerHTML = `${copied} Copy notice`;
        window.setTimeout(() => {
          if (copyButton.isConnected) copyButton.innerHTML = `${copy} Copy notice`;
        }, 2000);
      } catch {
        error.textContent = "Could not copy the notice. You can select and copy the text.";
        error.hidden = false;
      }
    };
    startButton.onclick = async () => {
      if (meetPromptStep !== "permission" || !meetPromptConsentChecked || !consentBox.checked || isStartingCapture) return;
      const finalSubject = persistMeetPromptSubject(subjectInput.value || meetPromptSubject);
      subjectInput.value = finalSubject;
      const controls = [editButton, consentBox, copyButton, backButton, startButton];
      for (const control of controls) control.disabled = true;
      card.setAttribute("aria-busy", "true");
      error.hidden = true;
      const result = await startCaptureSession(finalSubject).catch(() => null);
      if (result?.status === "started" || !card.isConnected) return;
      card.removeAttribute("aria-busy");
      for (const control of controls) control.disabled = false;
      startButton.disabled = !consentBox.checked;
      error.textContent = "Could not start capture. Please try again.";
      error.hidden = false;
    };
  }

  function startMeetJoinWatcher() {
    if (!isMeetPage() || isCapturing) return;
    if (meetPromptPollTimer) return;

    const checkAndShowPrompt = () => {
      if (isCapturing) return;
      if (!isMeetRoomUrl()) return;
      if (!isInActiveMeetCall()) return;

      if (showMeetJoinPrompt || isMeetPromptDismissed()) return;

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
    stopLocalTabAudioCapture();
    detachMeetLeaveListener();
    stopCaptionScraper();
    stopSlideDetector();
    stopTimer();
    isCapturing = false;
    isPaused = false;
    audioFallbackActive = false;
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
      if (message.action === "TRANSCRIPTION_FAILURE") {
        if (isCapturing) {
          if (message.issue === "audio") {
            showToast("Tab audio stopped. Reopen the JotDown popup to reconnect.");
          } else if (!reportedTranscriptionFailure) {
            reportedTranscriptionFailure = true;
            showToast(hasDetectedCaptions
              ? "Local transcription failed. Meet captions are being saved."
              : "Local transcription failed. Check that Meet captions are enabled.");
          }
        }
        return false;
      }
      if (message.action === "CLOSE_LIVE_PREVIEW") {
        livePreviewRequest++;
        setLivePreviewOpen(false, false);
        sendResponse({ status: "closed" });
        return false;
      }
      if (message.action === "DISMISS_MEET_PROMPT") {
        if (showMeetJoinPrompt) dismissMeetJoinPrompt(false);
        sendResponse({ status: "dismissed" });
        return false;
      }
      if (message.action === "SHOW_STOP_CAPTURE_CONFIRMATION") {
        sendResponse({ status: openStopConfirmation(message.lectureId) ? "shown" : "inactive" });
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
        } else if (isCapturing && (changes.isPaused || changes.wordCount)) {
          if (changes.isPaused) isPaused = Boolean(changes.isPaused.newValue);
          if (changes.wordCount) wordCount = changes.wordCount.newValue || 0;
          renderPill();
        }
        if (isCapturing && (changes.lastSyncAt || changes.slideCount || changes.wordCount)) {
          void refreshLivePreview();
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
