// JotDown Extension - Session Coordinator, Slide/Caption Loops, In-Call Pill & Audio Fallback (MV3)

(function () {
  if (window.__JOTDOWN_CONTENT_SCRIPT_LOADED__) return;
  window.__JOTDOWN_CONTENT_SCRIPT_LOADED__ = true;

  const {
    SAMPLE_INTERVAL_MS,
    DWELL_TIME_MS,
    MIN_SLIDE_INTERVAL_MS,
    computeGrayscaleLuma,
    isSlideChanged,
    isCandidateStable,
    isNearBlackFrame,
    encodeCanvasSnapshot,
    loadImageFromDataUrl,
    locatePresentationVideo,
  } = window.__JOTDOWN_SLIDE_MATH__;

  const {
    isMeetPage,
    getActiveDocuments,
    getMeetRoomCode,
    isMeetRoomUrl,
    isInActiveMeetCall,
    isMeetCallEndedScreen,
    isMeetLeaveButtonElement,
  } = window.__JOTDOWN_CAPTION_DOM__;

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

  // Slide diff state
  let committedLuma = null;
  let candidateLuma = null;
  let candidateSince = 0;
  let lastSlideCommitTime = 0;
  let lastPresentationVideo = null;

  let audioFallbackActive = false;
  let reportedTranscriptionFailure = false;
  let disposeStopConfirmation = null;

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
  let entryWriteRequest = null;
  let recordingEntryPopup = null;
  const defaultLivePreviewSize = { width: 326, height: 480 };
  let livePreviewSize;

  const recordingIcons = {
    preview: '<path d="M2 12s3.6-6 10-6 10 6 10 6-3.6 6-10 6-10-6-10-6Z"/><circle cx="12" cy="12" r="2.5"/>',
    captionsHidden: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M7 15h4M13 15h4M7 11h2M13 11h4"/><path d="M3 3l18 18"/>',
    captionsVisible: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M7 15h4M13 15h4M7 11h2M13 11h4"/>',
    pause: '<path d="M9 5v14M15 5v14"/>',
    resume: '<path d="m8 5 11 7-11 7z"/>',
    notes: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 8h6m-6 4h6m-6 4h3"/>',
    bookmark: '<path d="M6 5a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v15l-6-4-6 4z"/>',
    stop: '<rect x="6" y="6" width="12" height="12" rx="2"/>',
  };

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

  function findPresentationVideo() {
    lastPresentationVideo = locatePresentationVideo(
      isMeetPage,
      getActiveDocuments,
      lastPresentationVideo
    );
    return lastPresentationVideo;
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
    const panels = shadowRoot?.querySelectorAll(".live-preview:not([hidden]), .recording-entry-popup:not([hidden]), #toast-slot") || [];
    for (const panel of panels) panel.classList.add("capture-hidden");
    const tabRes = await sendBgMessage({ action: "CAPTURE_VISIBLE_TAB" });
    for (const panel of panels) panel.classList.remove("capture-hidden");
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

  async function commitSlide(imageDataUrl, luma, meta = {}) {
    const lectureId = activeLectureId;
    if (!lectureId) return;

    lastSlideCommitTime = Date.now();

    // Finalize any pre-transition captions on the previous slide before advancing activeSlideId
    if (activeSlideId) {
      captionScraper.flushAllPendingCaptions();
    }

    committedLuma = luma;
    candidateLuma = null;
    candidateSince = 0;
    slideWordCount = 0;

    const res = await sendBgMessage({
      action: "CAPTURE_SLIDE",
      lectureId,
      imageDataUrl,
      time: formatTime(seconds),
      isPresentation: Boolean(meta.isPresentation),
      isSetupPlaceholder: Boolean(meta.isSetupPlaceholder),
    });

    if (activeLectureId !== lectureId) return;
    if (res && res.status === "saved") {
      slideCount = res.slideNumber;
      activeSlideId = res.slideId;
      captionScraper.setSlideTransitionHold(false);
      captionScraper.advanceCaptionSlideBoundary(activeSlideId);
      localAudio.rotateLocalSlideAudio(activeSlideId);
      renderPill();
    } else if (typeof chrome === "undefined" || !chrome.runtime?.sendMessage) {
      // Dev-browser fallback
      slideCount++;
      activeSlideId = `dev-s${slideCount}`;
      captionScraper.setSlideTransitionHold(false);
      captionScraper.advanceCaptionSlideBoundary(activeSlideId);
      renderPill();
    } else {
      captionScraper.setSlideTransitionHold(false);
    }
  }

  async function captureImmediateFirstSlide() {
    if (!isCapturing || !activeLectureId) return;
    isSamplingFrame = true;
    try {
      const frame = await sampleCurrentFrame({ allowFallback: true });
      if (frame && frame.luma) {
        if (frame.isPresentation && isNearBlackFrame(frame.luma)) {
          return;
        }
        await commitSlide(frame.getDataUrl(), frame.luma, {
          isPresentation: frame.isPresentation,
          isSetupPlaceholder: isMeetPage() && !frame.isPresentation,
        });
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

        // Skip pure-black loading/pre-play video frames so they never clutter the slide deck
        if (isNearBlackFrame(frame.luma)) {
          candidateLuma = null;
          candidateSince = 0;
          captionScraper.setSlideTransitionHold(false);
          return;
        }

        if (!committedLuma) {
          await commitSlide(frame.getDataUrl(), frame.luma, {
            isPresentation: true,
            isSetupPlaceholder: false,
          });
          return;
        }

        if (!isSlideChanged(frame.luma, committedLuma)) {
          // Visually back to current slide -> discard transient candidate
          candidateLuma = null;
          candidateSince = 0;
          captionScraper.setSlideTransitionHold(false);
          return;
        }

        if (!candidateLuma || !isCandidateStable(frame.luma, candidateLuma)) {
          // New transition or still animating/annotating -> reset dwell timer to latest frame
          candidateLuma = frame.luma;
          candidateSince = now;
          captionScraper.setSlideTransitionHold(true);
          return;
        }

        // Candidate remained stable for >= DWELL_TIME_MS -> commit the SETTLED current frame
        // (never a stale mid-transition frame) so subsequent ticks match committedLuma cleanly.
        if (now - candidateSince >= DWELL_TIME_MS) {
          if (now - lastSlideCommitTime < MIN_SLIDE_INTERVAL_MS && committedLuma) {
            return;
          }
          await commitSlide(frame.getDataUrl(), frame.luma, {
            isPresentation: true,
            isSetupPlaceholder: false,
          });
        }
      } else {
        // DISCUSSION / MEETING MODE: No presentation video shared (camera grid / verbal lecture)
        // 1. Ensure Slide 1 gets an initial snapshot if not yet committed
        if (!committedLuma) {
          const frame = await sampleCurrentFrame({ video: null, allowFallback: true });
          if (frame && frame.luma) {
            await commitSlide(frame.getDataUrl(), frame.luma, {
              isPresentation: false,
              isSetupPlaceholder: isMeetPage(),
            });
          }
          return;
        }

        // 2. Adaptive Chapter Segmentation: Every 5 mins of continuous discussion with spoken content,
        // create a fresh segment milestone with an updated call snapshot
        const DISCUSSION_CHAPTER_INTERVAL_MS = 5 * 60 * 1000;
        if (now - lastSlideCommitTime >= DISCUSSION_CHAPTER_INTERVAL_MS && slideWordCount >= 180) {
          const frame = await sampleCurrentFrame({ video: null, allowFallback: true });
          if (frame && frame.luma) {
            await commitSlide(frame.getDataUrl(), frame.luma, {
              isPresentation: false,
              isSetupPlaceholder: false,
            });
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

  const captionScraper = window.__JOTDOWN_CREATE_CAPTION_SCRAPER__({
    isCapturing: () => isCapturing,
    isPaused: () => isPaused,
    getActiveLectureId: () => activeLectureId,
    getActiveSlideId: () => activeSlideId,
    getTimeStr: () => formatTime(seconds),
    addSlideWords: (delta) => {
      slideWordCount += delta;
    },
    showToast,
    sendBgMessage,
  });

  const localAudio = window.__JOTDOWN_CREATE_LOCAL_AUDIO__({
    isCapturing: () => isCapturing,
    getActiveLectureId: () => activeLectureId,
    getActiveSlideId: () => activeSlideId,
    isPaused: () => isPaused,
    isAudioFallbackActive: () => audioFallbackActive,
    showToast,
    setAudioFallbackActive: (val) => {
      audioFallbackActive = val;
    },
    renderPill: () => renderPill(),
    sendBgMessage,
  });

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
    shadowRoot.innerHTML = window.__JOTDOWN_OVERLAY_TEMPLATE__;

    document.body.appendChild(hostElement);

    const toastSlot = shadowRoot.getElementById("toast-slot");
    void loadFeedback().then(({ installFeedbackStyles }) => {
      if (toastSlot?.isConnected) installFeedbackStyles(toastSlot);
    }).catch(() => {});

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
    if (e.key !== "Escape" || disposeStopConfirmation) return;
    if (meetPrompt.isShowing()) {
      meetPrompt.dismissMeetJoinPrompt(true);
    } else if (!closeRecordingEntryPopup() && shadowRoot?.getElementById("btn-live-preview")?.getAttribute("aria-expanded") === "true") {
      setLivePreviewOpen(false);
    }
  }

  async function loadFeedback() {
    return import(chrome.runtime.getURL("assets/feedback.js"));
  }

  function resolveFeedbackAsset(path) {
    return chrome.runtime.getURL(path);
  }

  function showToast(message, tone) {
    const slot = shadowRoot?.getElementById("toast-slot");
    if (!slot) return;
    void loadFeedback().then((feedback) => {
      feedback.showToast(slot, { message, tone, resolveAsset: resolveFeedbackAsset });
    }).catch(() => {});
  }

  async function openOverlayConfirmation(container, options, destructive = false) {
    const { showConfirmation } = await loadFeedback();
    if (!container.isConnected || container.hidden) return;
    return showConfirmation(container, {
      ...options,
      resolveAsset: resolveFeedbackAsset,
    }, destructive);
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
    panel.hidden = !open;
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
    });
    if (!panel.isConnected || panel.hidden || request !== livePreviewRequest) return;

    const notes = panel.querySelector(".live-preview-notes p");
    if (result?.status !== "ok") {
      if (!livePreviewSlide) notes.textContent = "Live preview is temporarily unavailable.";
      return;
    }
    const slide = result?.slide;
    const slideChanged = livePreviewSlide?.id !== slide?.id;
    livePreviewSlide = slide && { ...slide, index: result.index };
    const title = panel.querySelector(".live-preview-slide");
    const image = panel.querySelector("img");
    const nextTitle = slide ? `Slide ${slide.number} of ${result.total}` : "No slides yet";
    if (title.textContent !== nextTitle) title.textContent = nextTitle;
    if (slideChanged) panel.querySelector(".live-preview-body").scrollTop = 0;
    shadowRoot.getElementById("jotdown-preview-previous").disabled = result.index <= 0;
    const atLatestSlide = result.index >= result.total - 1;
    shadowRoot.getElementById("jotdown-preview-next").disabled = atLatestSlide;
    shadowRoot.getElementById("jotdown-preview-latest").disabled = !slide || atLatestSlide;
    if (slide?.imageDataUrl) {
      if (image.getAttribute("src") !== slide.imageDataUrl) image.src = slide.imageDataUrl;
      image.hidden = false;
    } else {
      image.hidden = true;
      image.removeAttribute("src");
    }

    const segments = Array.isArray(slide?.segments) ? slide.segments : [];
    if (segments.length > 0) {
      const sig = segments.map((s) => `${s.id}:${s.time}:${s.speaker}:${s.text}`).join("|");
      if (notes.dataset.segSig !== sig) {
        notes.dataset.segSig = sig;
        const frag = document.createDocumentFragment();
        let lastSpeaker = "";
        for (const seg of segments) {
          const speaker = (seg.speaker && seg.speaker.trim()) || "Speaker";
          if (speaker !== lastSpeaker) {
            lastSpeaker = speaker;
            const badge = document.createElement("span");
            badge.className = "lp-speaker";
            badge.textContent = speaker;
            frag.appendChild(badge);
          }
          const row = document.createElement("span");
          row.className = "lp-seg-row";
          const timeEl = document.createElement("time");
          timeEl.className = "lp-seg-time";
          timeEl.textContent = seg.time || "00:00";
          const textEl = document.createElement("span");
          textEl.className = "lp-seg-text";
          textEl.textContent = seg.text;
          row.append(timeEl, textEl);
          frag.appendChild(row);
        }
        notes.replaceChildren(frag);
      }
    } else {
      delete notes.dataset.segSig;
      let text = slide?.captions || "";
      if (slide?.polished) {
        const template = document.createElement("template");
        template.innerHTML = slide.polished.replace(/<\/(?:h[1-6]|p|li)>|<br\s*\/?>/gi, "$&\n");
        text = template.content.textContent.trim() || text;
      }
      const nextNotes = text || (slide ? "No notes for this slide yet." : "No slide captured yet.");
      if (notes.textContent !== nextNotes) notes.textContent = nextNotes;
    }
  }

  function renderPill() {
    if (!shadowRoot) return;
    const slot = shadowRoot.getElementById("pill-slot");
    if (!slot) return;

    if (!isCapturing) {
      livePreviewIndex = null;
      livePreviewSlide = null;
      recordingEntryPopup?.disposeConfirmation?.();
      recordingEntryPopup = null;
      slot.innerHTML = "";
      return;
    }

    const slideLabel = `${slideCount} ${slideCount === 1 ? "Slide" : "Slides"}`;
    const wordLabel = `${wordCount.toLocaleString()} ${wordCount === 1 ? "Word" : "Words"}`;
    const pauseLabel = isPaused ? "Resume" : "Pause";
    const captionsHidden = captionScraper.areCaptionsHidden();
    const captionsLabel = captionsHidden ? "Show Meet Captions" : "Hide Meet Captions";
    const existingPill = shadowRoot.getElementById("jotdown-pill");

    if (existingPill) {
      const dot = shadowRoot.getElementById("jotdown-dot");
      const label = shadowRoot.getElementById("jotdown-status-label");
      const slidesEl = shadowRoot.getElementById("jotdown-slides");
      const wordsEl = shadowRoot.getElementById("jotdown-words");
      const timerEl = shadowRoot.getElementById("jotdown-timer");
      const captionsBtn = shadowRoot.getElementById("btn-captions-toggle");
      const pauseBtn = shadowRoot.getElementById("btn-pause-toggle");
      const notesBtn = shadowRoot.getElementById("btn-quick-note");
      const bookmarkBtn = shadowRoot.getElementById("btn-bookmark");

      if (dot) dot.className = isPaused ? "dot-paused" : "dot-active";
      if (label) label.textContent = isPaused ? "JotDown Paused" : "JotDown Active";
      if (slidesEl) slidesEl.textContent = slideLabel;
      if (wordsEl) wordsEl.textContent = wordLabel;
      if (timerEl) timerEl.textContent = formatTime(seconds);
      if (captionsBtn && captionsBtn.getAttribute("aria-label") !== captionsLabel) {
        captionsBtn.setAttribute("aria-label", captionsLabel);
        captionsBtn.setAttribute("aria-pressed", String(!captionsHidden));
        captionsBtn.innerHTML = meetPromptIcon(
          recordingIcons[captionsHidden ? "captionsHidden" : "captionsVisible"],
          16,
        );
        captionsBtn.nextElementSibling.textContent = captionsLabel;
      }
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
          ${recordingAction("btn-quick-note", "Notes", "notes", `aria-expanded="false" aria-haspopup="dialog" aria-controls="jotdown-recording-entry-popup" ${!activeSlideId ? "disabled" : ""}`)}
          ${recordingAction("btn-bookmark", "Bookmark", "bookmark", `aria-expanded="false" aria-haspopup="dialog" aria-controls="jotdown-recording-entry-popup" ${isPaused || slideCount === 0 ? "disabled" : ""}`)}
          ${isMeetPage() ? recordingAction("btn-captions-toggle", captionsLabel, captionsHidden ? "captionsHidden" : "captionsVisible", `aria-pressed="${String(!captionsHidden)}"`) : ""}
          ${recordingAction("btn-pause-toggle", pauseLabel, isPaused ? "resume" : "pause")}
          ${recordingAction("btn-stop", "Save & Review", "stop")}
        </div>

        <div id="jotdown-recording-entry-popup" class="recording-entry-popup" role="dialog" aria-labelledby="jotdown-recording-entry-title" hidden>
          <header class="recording-entry-header">
            <h2 id="jotdown-recording-entry-title"></h2>
            <button type="button" data-entry-view aria-controls="jotdown-entry-list" aria-expanded="false">View Saved (0)</button>
          </header>
          <button type="button" data-entry-new hidden></button>
          <p id="jotdown-recording-entry-meta" class="recording-entry-meta"></p>
          <form data-entry-page="editor">
            <textarea rows="3"></textarea>
            <p class="recording-entry-error" role="alert" hidden></p>
            <div class="modal-actions">
              <button type="button" class="modal-btn-cancel">Cancel</button>
              <button type="submit" class="recording-entry-save"></button>
            </div>
          </form>
          <div id="jotdown-entry-list" data-entry-page="list" hidden>
            <p class="recording-entry-empty"></p>
            <ul class="recording-entry-list"></ul>
          </div>
          <section data-entry-page="details" hidden>
            <p class="recording-entry-text"></p>
            <div class="modal-actions">
              <button type="button" class="modal-btn-cancel" data-entry-edit>Edit</button>
              <button type="button" class="modal-btn-cancel" data-entry-delete>Delete</button>
            </div>
          </section>
        </div>
      </div>

      <section id="jotdown-live-preview" class="live-preview" aria-labelledby="jotdown-preview-title" hidden>
        <header class="live-preview-header">
          <h2 id="jotdown-preview-title">Live Preview</h2>
          <button type="button" id="jotdown-preview-close" class="live-preview-close" aria-label="Close Live Preview">
            ${meetPromptIcon('<path d="m6 6 12 12M6 18 18 6"/>', 14)}
          </button>
        </header>
        <nav class="live-preview-nav" aria-label="Slide navigation">
          <button type="button" id="jotdown-preview-previous" disabled>
            ${meetPromptIcon('<path d="m15 6-6 6 6 6"/>', 12)} Previous
          </button>
          <h3 class="live-preview-slide" aria-live="polite">No slides yet</h3>
          <div class="live-preview-nav-end">
            <button type="button" id="jotdown-preview-next" disabled>
              Next ${meetPromptIcon('<path d="m9 6 6 6-6 6"/>', 12)}
            </button>
            <span class="toolbar-action">
              <button type="button" id="jotdown-preview-latest" class="live-preview-latest" aria-label="Jump to Latest Slide" disabled>
                ${meetPromptIcon('<path d="m7 6 9 6-9 6zM19 5v14"/>', 14)}
              </button>
              <span class="toolbar-tooltip" aria-hidden="true">Jump to Latest Slide</span>
            </span>
          </div>
        </nav>
        <div class="live-preview-content">
          <div class="live-preview-body">
            <img alt="Captured slide" hidden />
            <div class="live-preview-notes">
              <h3>Lecture notes</h3>
              <p>Loading preview…</p>
            </div>
          </div>
        </div>
        <span class="live-preview-resize" data-resize="left" aria-hidden="true"></span>
        <span class="live-preview-resize" data-resize="bottom" aria-hidden="true"></span>
        <button type="button" class="live-preview-resize" data-resize="corner" aria-label="Resize Live Preview" title="Drag to resize or use the arrow keys"></button>
      </section>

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
    const captionsToggleBtn = shadowRoot.getElementById("btn-captions-toggle");
    if (captionsToggleBtn) {
      captionsToggleBtn.onclick = (e) => {
        e.stopPropagation();
        const nextHidden = !captionScraper.areCaptionsHidden();
        captionScraper.setCaptionsHidden(nextHidden);
        renderPill();
      };
    }
    shadowRoot.getElementById("jotdown-preview-previous").onclick = () => {
      if (livePreviewSlide) navigateLivePreview(livePreviewSlide.index - 1);
    };
    shadowRoot.getElementById("jotdown-preview-next").onclick = () => {
      if (livePreviewSlide) navigateLivePreview(livePreviewSlide.index + 1);
    };
    shadowRoot.getElementById("jotdown-preview-latest").onclick = () => navigateLivePreview(null);
    shadowRoot.getElementById("jotdown-preview-close").onclick = () => setLivePreviewOpen(false);

    const previewPanel = shadowRoot.getElementById("jotdown-live-preview");
    setupLivePreviewResize(previewPanel);
    const pauseBtn = shadowRoot.getElementById("btn-pause-toggle");
    if (pauseBtn) {
      pauseBtn.onclick = (e) => {
        e.stopPropagation();
        isPaused = !isPaused;
        localAudio.setPaused(isPaused);
        if (isPaused) {
          captionScraper.flushAllPendingCaptions();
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

    shadowRoot.getElementById("btn-quick-note").onclick = (event) => openRecordingEntryPopup("note", event.currentTarget);
    shadowRoot.getElementById("btn-bookmark").onclick = (event) => openRecordingEntryPopup("bookmark", event.currentTarget);

    const stopBtn = shadowRoot.getElementById("btn-stop");
    if (stopBtn) {
      stopBtn.onclick = (e) => {
        e.stopPropagation();
        void openStopConfirmation(activeLectureId);
      };
    }
  }

  function openRecordingEntryPopup(kind, trigger) {
    const isNote = kind === "note";
    if (!isCapturing || entryWriteRequest || (isNote ? !activeSlideId : isPaused || !slideCount)) return;
    if (recordingEntryPopup?.trigger === trigger) return;
    closeRecordingEntryPopup(false);

    const popup = shadowRoot.getElementById("jotdown-recording-entry-popup");
    const title = popup.querySelector("h2");
    const meta = popup.querySelector(".recording-entry-meta");
    const viewButton = popup.querySelector("[data-entry-view]");
    const newButton = popup.querySelector("[data-entry-new]");
    const editor = popup.querySelector('[data-entry-page="editor"]');
    const textarea = editor.querySelector("textarea");
    const [cancel, submit] = editor.querySelectorAll("button");
    const editorError = editor.querySelector("[role=alert]");
    const list = popup.querySelector(".recording-entry-list");
    const empty = popup.querySelector(".recording-entry-empty");
    const details = popup.querySelector(".recording-entry-text");
    const editButton = popup.querySelector("[data-entry-edit]");
    const deleteButton = popup.querySelector("[data-entry-delete]");
    const label = isNote ? "Note" : "Bookmark";
    const heading = isNote ? "Quick Note" : "Bookmark moment";
    const lectureId = activeLectureId;
    let entries = null;
    let loadFailed = false;
    let selected = null;
    let page;
    let request = 0;
    const session = { trigger, refresh: refreshEntries, disposeConfirmation: null };
    recordingEntryPopup = session;

    function sameEntry(a, b) {
      return a.id === b.id && a.slideId === b.slideId;
    }

    function showPage(next, nextTitle, moment) {
      page = next;
      title.textContent = nextTitle;
      for (const section of popup.querySelectorAll("[data-entry-page]")) {
        section.hidden = section.dataset.entryPage !== next;
      }
      meta.hidden = !moment;
      meta.textContent = moment ? `Slide ${moment.slideNumber} \u00b7 ${moment.time}` : "";
      if (moment) popup.setAttribute("aria-describedby", meta.id);
      else popup.removeAttribute("aria-describedby");
      viewButton.setAttribute("aria-expanded", String(next === "list"));
      newButton.hidden = next === "editor";
      popup.scrollTop = 0;
    }

    function renderList() {
      viewButton.textContent = `View Saved (${entries?.length ?? 0})`;
      if (page !== "list") return;
      empty.textContent = entries?.length ? "" : loadFailed
        ? `Could not load saved ${kind}s.`
        : entries ? `No saved ${kind}s yet.` : "Loading saved entries\u2026";
      const listKey = JSON.stringify(entries);
      if (list.dataset.entries === listKey) return;
      list.dataset.entries = listKey;
      list.replaceChildren(...(entries || []).map((entry) => {
        const row = document.createElement("li");
        const button = document.createElement("button");
        const time = document.createElement("time");
        const snippet = document.createElement("span");
        button.type = "button";
        time.textContent = entry.time;
        snippet.textContent = entry.text.trim().replace(/\s+/g, " ") || label;
        button.append(time, snippet);
        button.onclick = () => showDetails(entry);
        row.append(button);
        return row;
      }));
    }

    async function refreshEntries() {
      const latest = ++request;
      const result = await sendBgMessage({ action: "GET_CAPTURE_SAVED_ENTRIES", lectureId, kind });
      if (recordingEntryPopup !== session || latest !== request) return;
      loadFailed = result?.status !== "ok";
      if (!loadFailed) entries = result.entries;
      renderList();
      if (page === "details" && !loadFailed) {
        const updated = entries.find((entry) => sameEntry(entry, selected));
        if (updated) {
          selected = updated;
          details.textContent = updated.text || "No note added.";
        } else if (!popup.querySelector(".delete-confirmation[open]")) {
          showList();
        }
      }
    }

    function showList() {
      selected = null;
      showPage("list", `Saved ${label}s`);
      renderList();
      newButton.focus();
    }

    function showDetails(entry) {
      selected = entry;
      showPage("details", `Saved ${label}`, entry);
      details.textContent = entry.text || "No note added.";
      editButton.focus();
    }

    function showEditor(entry) {
      const moment = {
        lectureId,
        slideId: entry?.slideId || activeSlideId,
        slideNumber: entry?.slideNumber || slideCount,
        time: entry?.time ?? formatTime(seconds),
      };
      const id = entry?.id || `${isNote ? "n" : "b"}-${crypto.randomUUID()}`;
      showPage("editor", entry ? `Edit ${label}` : heading, moment);
      editorError.hidden = true;
      textarea.value = entry?.text || "";
      submit.disabled = isNote && !textarea.value.trim();
      cancel.onclick = () => entry ? showDetails(selected || entry) : closeRecordingEntryPopup();
      textarea.focus();

      editor.onsubmit = async (event) => {
        event.preventDefault();
        if (submit.disabled || entryWriteRequest) return;
        const text = textarea.value;
        popup.setAttribute("aria-busy", "true");
        cancel.disabled = submit.disabled = viewButton.disabled = textarea.readOnly = true;
        editorError.hidden = true;
        entryWriteRequest = sendBgMessage(isNote
          ? { action: "UPDATE_SLIDE_QUICK_NOTE", ...moment, noteId: id, text, create: !entry }
          : { action: "CAPTURE_BOOKMARK", ...moment, bookmarkId: id, note: text, createIfMissing: !entry }
        );
        const result = await entryWriteRequest;
        entryWriteRequest = null;
        if (recordingEntryPopup !== session) return;
        popup.removeAttribute("aria-busy");
        cancel.disabled = submit.disabled = viewButton.disabled = textarea.readOnly = false;
        if (result?.status === "saved") {
          showToast(`${label} saved`, "success");
          if (entry) {
            showDetails({ ...entry, text });
            void refreshEntries();
          } else {
            closeRecordingEntryPopup();
          }
        } else {
          editorError.textContent = `Could not save the ${kind}. Try again.`;
          editorError.hidden = false;
          textarea.focus();
        }
      };
    }

    viewButton.onclick = () => {
      if (page !== "list") showList();
      void refreshEntries();
    };
    newButton.onclick = () => showEditor();
    editButton.onclick = () => showEditor(selected);
    deleteButton.onclick = async () => {
      if (!selected || entryWriteRequest || deleteButton.disabled) return;
      const entry = selected;
      const target = { lectureId, slideId: entry.slideId };
      const payload = isNote
        ? { action: "UPDATE_SLIDE_QUICK_NOTE", ...target, noteId: entry.id, remove: true }
        : { action: "DELETE_CAPTURE_BOOKMARK", ...target, bookmarkId: entry.id };
      deleteButton.disabled = true;
      try {
        session.disposeConfirmation = await openOverlayConfirmation(popup, {
          title: `Delete this ${kind}?`,
          description: isNote
            ? "This will remove the saved note from this slide."
            : "This will remove the saved bookmark from your list.",
          errorMessage: `Could not delete the ${kind}. Try again.`,
          onConfirm: async () => {
            if (entryWriteRequest || recordingEntryPopup !== session) throw new Error("Entry unavailable");
            entryWriteRequest = sendBgMessage(payload);
            try {
              if ((await entryWriteRequest)?.status !== "deleted") throw new Error("Entry deletion failed");
            } finally {
              entryWriteRequest = null;
            }
          },
          onClose: (confirmed) => {
            session.disposeConfirmation = null;
            if (recordingEntryPopup !== session) return;
            if (!confirmed) {
              deleteButton.focus({ preventScroll: true });
              return;
            }
            entries = entries?.filter((item) => !sameEntry(item, entry)) ?? null;
            showList();
            showToast(`${label} deleted`, "success");
            void refreshEntries();
          },
        }, true);
      } catch {
        showToast("Could not open the delete confirmation.");
      } finally {
        deleteButton.disabled = false;
      }
    };
    textarea.oninput = () => { submit.disabled = isNote && !textarea.value.trim(); };
    popup.onkeydown = (event) => {
      event.stopPropagation();
      if (event.key === "Escape" && !popup.querySelector(".delete-confirmation[open]")) {
        event.preventDefault();
        closeRecordingEntryPopup();
      }
    };

    textarea.setAttribute("aria-label", isNote ? "Quick note" : "Bookmark note");
    textarea.placeholder = isNote ? "Write something important before you forget\u2026" : "What makes this moment important?";
    submit.textContent = `Save ${label}`;
    newButton.textContent = `New ${label}`;
    popup.hidden = false;
    trigger.setAttribute("aria-expanded", "true");
    positionToolbarOverlays(shadowRoot.getElementById("jotdown-pill"));
    showEditor();
    renderList();
    void refreshEntries();
  }

  function closeRecordingEntryPopup(restoreFocus = true) {
    const popup = shadowRoot?.getElementById("jotdown-recording-entry-popup");
    if (!popup || popup.hidden) return false;
    if (entryWriteRequest) return true;
    recordingEntryPopup?.disposeConfirmation?.();
    popup.hidden = true;
    const trigger = recordingEntryPopup?.trigger;
    recordingEntryPopup = null;
    trigger?.setAttribute("aria-expanded", "false");
    if (restoreFocus && trigger?.isConnected) trigger.focus();
    return true;
  }

  const meetPrompt = window.__JOTDOWN_CREATE_MEET_PROMPT__({
    isMeetPage,
    isMeetRoomUrl,
    getMeetRoomCode,
    isInActiveMeetCall,
    getShadowRoot: () => shadowRoot,
    createHost,
    isCapturing: () => isCapturing,
    isStartingCapture: () => isStartingCapture,
    startCaptureSession,
    sendBgMessage,
    openOverlayConfirmation,
    showToast,
  });

  const { icon: meetPromptIcon } = meetPrompt;

  async function startCaptureSession(subject, confirmedTitle) {
    if (isCapturing || isStartingCapture) return { status: "busy" };
    isStartingCapture = true;
    try {
      const captureSubject = typeof subject === "string" ? subject.trim() : "";
      const hasExtension = typeof chrome !== "undefined" && chrome.runtime?.sendMessage;
      const roomCode = isMeetRoomUrl() ? getMeetRoomCode() : "";
      const result = await sendBgMessage({
        action: "START_CAPTURE_SESSION",
        subject: captureSubject,
        confirmedTitle,
        tabTitle: document.title,
        meetRoomCode: roomCode,
      });
      if (hasExtension && result?.status !== "started") return result ?? { status: "error" };

      isCapturing = true;
      isPaused = false;
      reportedTranscriptionFailure = false;
      audioFallbackActive = Boolean(result?.audioFallbackActive);
      capturedMeetRoomCode = roomCode;
      meetPrompt.dismissMeetJoinPrompt(false);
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
      // Centered Meet modal avoids calling getDisplayMedia() so Chrome never shows the
      // "Allow meet.google.com to see this tab" dialog or "Sharing this tab..." banner.
      // Starting from (or opening) the JotDown toolbar icon attaches silent chrome.tabCapture Whisper audio automatically.
      // Start the live detectors after the first slide attempt, even if that frame was unavailable.
      const lectureId = activeLectureId;
      captureImmediateFirstSlide().catch(() => {}).then(() => {
        if (!isCapturing || activeLectureId !== lectureId) return;
        startSlideDetector();
        captionScraper.startCaptionScraper();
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

  function warnBeforeLeavingCapture(event) {
    if (!isCapturing || isFinishingCapture) return;
    event.preventDefault();
    event.returnValue = true;
  }

  function flushCaptureCaptions() {
    if (!isCapturing) return;
    try {
      captionScraper.scanMeetCaptions();
    } catch {}
    captionScraper.flushAllPendingCaptions();
  }

  function onCaptureVisibilityChange() {
    if (document.hidden) flushCaptureCaptions();
  }

  function detachMeetLeaveListener() {
    clearCallEndCheckTimers();
    window.removeEventListener("beforeunload", warnBeforeLeavingCapture);
    window.removeEventListener("pagehide", flushCaptureCaptions);
    document.removeEventListener("visibilitychange", onCaptureVisibilityChange);
    if (callEndWatchTimer !== null) {
      window.clearInterval(callEndWatchTimer);
      callEndWatchTimer = null;
    }
    if (meetLeaveClickHandler) {
      document.removeEventListener("click", meetLeaveClickHandler, true);
      meetLeaveClickHandler = null;
    }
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
          if (!checkIfCallEnded() && !isInActiveMeetCall()) {
            void finishCaptureAndOpenDashboard();
          }
        }, delay);
        callEndCheckTimers.push(tid);
      }
    };

    window.addEventListener("beforeunload", warnBeforeLeavingCapture);
    window.addEventListener("pagehide", flushCaptureCaptions);
    document.addEventListener("visibilitychange", onCaptureVisibilityChange);
    document.addEventListener("click", meetLeaveClickHandler, true);
    callEndWatchTimer = window.setInterval(checkIfCallEnded, 1000);
  }

  async function saveCaptureAndOpenReview(lectureId, duration) {
    const saved = await sendBgMessage({ action: "STOP_CAPTURE_SESSION", lectureId, duration });
    if (saved?.status === "inactive") return;
    if (saved?.status !== "stopped" || !saved.lectureId) {
      showToast("Could not save the lecture.");
      return;
    }
    if (saved.reviewOpened === false) {
      showToast("Lecture saved. Open the dashboard to review it.", "success");
    }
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
      flushCaptureCaptions();

      // Flush final slide's local audio clip into IndexedDB before stopping the session
      await localAudio.stopLocalTabAudioCapture();
      setLivePreviewOpen(false, false);
      await entryWriteRequest;

      detachMeetLeaveListener();
      captionScraper.stopCaptionScraper();
      stopSlideDetector();
      stopTimer();

      isCapturing = false;
      isPaused = false;
      audioFallbackActive = false;
      activeLectureId = null;
      activeSlideId = null;
      capturedMeetRoomCode = "";

      closeStopConfirmation();
      renderPill();

      if (typeof chrome !== "undefined" && chrome.runtime && chrome.runtime.sendMessage) {
        await saveCaptureAndOpenReview(finalLectureId, finalDuration);
      } else {
        localStorage.removeItem("jotdown-extension-state");
        window.open("/index.html?captured=1", "_blank");
      }
    } finally {
      isFinishingCapture = false;
    }
  }

  function closeStopConfirmation() {
    disposeStopConfirmation?.();
    disposeStopConfirmation = null;
  }

  async function openStopConfirmation(lectureId) {
    const canConfirm = () => isCapturing && !isFinishingCapture && lectureId && lectureId === activeLectureId;
    if (!canConfirm()) return false;
    try {
      const { showConfirmation } = await loadFeedback();
      const slot = shadowRoot?.getElementById("modal-slot");
      if (!canConfirm() || !slot) return false;
      if (!disposeStopConfirmation) {
        const dispose = showConfirmation(slot, {
          title: "Leave this lecture?",
          description: "Leaving will end capture. Your saved lecture will remain available for review.",
          cancelLabel: "Keep Capturing",
          confirmLabel: "Leave & Save",
          onConfirm: finishCaptureAndOpenDashboard,
          onClose: () => {
            if (disposeStopConfirmation === dispose) disposeStopConfirmation = null;
          },
        });
        disposeStopConfirmation = dispose;
      }
      return Boolean(disposeStopConfirmation);
    } catch {
      showToast("Could not open the save confirmation. Try again.");
      return false;
    }
  }

  function cleanupSession() {
    localAudio.stopLocalTabAudioCapture();
    detachMeetLeaveListener();
    captionScraper.stopCaptionScraper();
    stopSlideDetector();
    stopTimer();
    isCapturing = false;
    isPaused = false;
    audioFallbackActive = false;
    activeLectureId = null;
    activeSlideId = null;
    capturedMeetRoomCode = "";
    closeStopConfirmation();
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
            showToast(captionScraper.hasDetectedCaptions()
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
        if (meetPrompt.isShowing()) meetPrompt.dismissMeetJoinPrompt(false);
        sendResponse({ status: "dismissed" });
        return false;
      }
      if (message.action === "SHOW_STOP_CAPTURE_CONFIRMATION") {
        void openStopConfirmation(message.lectureId).then((shown) => {
          sendResponse({ status: shown ? "shown" : "inactive" });
        });
        return true;
      }
      if (message.action !== "START_CONFIRMED_CAPTURE") return;
      if (message.permissionConfirmed !== true) {
        sendResponse({ status: "permission_required" });
        return;
      }
      startCaptureSession(message.subject, message.confirmedTitle)
        .then(sendResponse)
        .catch(() => sendResponse({ status: "error" }));
      return true;
    });

    // Always start the Anti-Forgot Meet call watcher independently (never blocked if GET_TAB_ID wakes service worker late)
    meetPrompt.startMeetJoinWatcher();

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
                void saveCaptureAndOpenReview(result.activeLectureId, formatTime(elapsed));
                return;
              }
              isCapturing = true;
              isPaused = Boolean(result.isPaused);
              capturedMeetRoomCode = savedRoom || currentRoom;
              meetPrompt.dismissMeetJoinPrompt(false);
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
              captionScraper.startCaptionScraper();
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
        if (changes.isCapturing && changes.isCapturing.newValue === true && meetPrompt.isShowing()) {
          meetPrompt.dismissMeetJoinPrompt(false);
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
        if (changes.lastEntrySyncAt) void recordingEntryPopup?.refresh();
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
