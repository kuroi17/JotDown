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
  let toastTimeout = null;

  // Slide diff state
  let committedLuma = null;
  let candidateLuma = null;
  let candidateSince = 0;
  let lastSlideCommitTime = 0;
  let lastPresentationVideo = null;

  let audioFallbackActive = false;
  let reportedTranscriptionFailure = false;
  let showConfirmModal = false;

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
      captionScraper.scanMeetCaptions();
      captionScraper.flushAllPendingCaptions();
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
      captionScraper.advanceCaptionSlideBoundary(activeSlideId);
      localAudio.rotateLocalSlideAudio(activeSlideId);
      renderPill();
    } else if (typeof chrome === "undefined" || !chrome.runtime?.sendMessage) {
      // Dev-browser fallback
      slideCount++;
      activeSlideId = `dev-s${slideCount}`;
      captionScraper.advanceCaptionSlideBoundary(activeSlideId);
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
    } else if (meetPrompt.isShowing()) {
      meetPrompt.dismissMeetJoinPrompt(true);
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

  const meetPrompt = window.__JOTDOWN_CREATE_MEET_PROMPT__({
    isMeetPage,
    isMeetRoomUrl,
    getMeetRoomCode,
    isInActiveMeetCall,
    getShadowRoot: () => shadowRoot,
    createHost,
    isCapturing: () => isCapturing,
    isStartingCapture: () => isStartingCapture,
    startCaptureSession: (subj) => startCaptureSession(subj),
    sendBgMessage,
  });

  const { icon: meetPromptIcon } = meetPrompt;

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
      // If tabCapture wasn't available (e.g. centered Meet modal start) and Whisper isn't disabled, prompt 1-click tab audio capture
      if (!audioFallbackActive && result?.whisperMode !== "off" && hasExtension && isMeetPage()) {
        void localAudio.startLocalTabAudioCapture().then((started) => {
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
        captionScraper.scanMeetCaptions();
      } catch {}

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

  function cleanupSession() {
    localAudio.stopLocalTabAudioCapture();
    detachMeetLeaveListener();
    captionScraper.stopCaptionScraper();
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
