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

  // Whisper / audio fallback state
  let audioFallbackActive = false;
  let whisperModePref = "auto";

  // Stop confirmation & draggable pill state
  let showConfirmModal = false;
  let pillX = null;
  let pillY = 16;
  let isDragging = false;
  let dragStartX = 0;
  let dragStartY = 0;
  let pillStartLeft = 0;
  let pillStartTop = 0;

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
  // 1. SLIDE CHANGE DETECTION LOOP
  // =========================================================================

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

    if (isMeetPage() && !allowFallback) {
      return null;
    }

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
        const frame = await sampleCurrentFrame({ video, allowFallback: false });
        if (!frame) return;

        if (!committedLuma) {
          await commitSlide(frame.getDataUrl(), frame.luma);
          return;
        }

        if (!isSlideChanged(frame.luma, committedLuma)) {
          candidateLuma = null;
          candidateSince = 0;
          return;
        }

        if (!candidateLuma || !isCandidateStable(frame.luma, candidateLuma)) {
          candidateLuma = frame.luma;
          candidateSince = now;
          return;
        }

        if (now - candidateSince >= DWELL_TIME_MS) {
          if (now - lastSlideCommitTime < MIN_SLIDE_INTERVAL_MS && committedLuma) {
            return;
          }
          await commitSlide(frame.getDataUrl(), frame.luma);
        }
      } else {
        if (!committedLuma) {
          const frame = await sampleCurrentFrame({ video: null, allowFallback: true });
          if (frame && frame.luma) {
            await commitSlide(frame.getDataUrl(), frame.luma);
          }
          return;
        }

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
    renderPill: () => renderPill(),
    sendBgMessage,
  });

  const localAudio = window.__JOTDOWN_CREATE_LOCAL_AUDIO__({
    isCapturing: () => isCapturing,
    getActiveLectureId: () => activeLectureId,
    getActiveSlideId: () => activeSlideId,
    setAudioFallbackActive: (val) => {
      audioFallbackActive = val;
    },
    renderPill: () => renderPill(),
    sendBgMessage,
  });

  // =========================================================================
  // 2. OVERLAY HOST, DRAGGABLE PILL, & STOP MODAL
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
    } else if (meetPrompt.isShowing()) {
      meetPrompt.dismissMeetJoinPrompt(true);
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
    const showAudioHint = !isPaused;
    const audioHint = audioFallbackActive
      ? "● Whisper Audio Active"
      : captionScraper.isShowingCaptionsHint()
        ? "Captions off? Enable Whisper Audio"
        : "Enable Whisper Audio";
    const audioHintTitle = audioFallbackActive
      ? "Local Whisper audio backup is active. Click to turn off."
      : "Click to enable Local Whisper audio backup for Taglish captions.";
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

        <button
          type="button"
          id="jotdown-caption-hint"
          class="caption-hint ${audioFallbackActive ? "fallback-active" : ""}"
          title="${audioHintTitle}"
          style="display: ${showAudioHint ? "inline-flex" : "none"};"
        >${audioHint}</button>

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
          await localAudio.stopLocalTabAudioCapture();
          audioFallbackActive = false;
          renderPill();
          showToast("Whisper audio turned off");
        } else {
          const res = await sendBgMessage({ action: "START_AUDIO_FALLBACK", tabId: myTabId });
          if (res?.status === "active") {
            audioFallbackActive = true;
            renderPill();
            showToast("Whisper audio active");
          } else {
            const startedLocal = await localAudio.startLocalTabAudioCapture();
            if (startedLocal) {
              showToast("Whisper audio active");
            } else {
              showToast("Allow tab audio sharing to enable Whisper audio");
            }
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

    const bookmarkBtn = shadowRoot.getElementById("btn-bookmark");
    if (bookmarkBtn) {
      bookmarkBtn.onclick = (e) => {
        e.stopPropagation();
        if (!isPaused && slideCount > 0) {
          bookmarkCurrentSlide();
        }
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
    if (!activeLectureId || slideCount === 0) return;
    const currentSlideNum = slideCount;
    const result = await sendBgMessage({
      action: "CAPTURE_BOOKMARK",
      lectureId: activeLectureId,
      slideId: activeSlideId,
      time: formatTime(seconds),
    });
    if (result?.status === "saved") showToast(`Slide ${currentSlideNum} bookmarked`);
  }

  // =========================================================================
  // 3. SESSION START, CALL-END WATCHER, & RUNTIME LISTENERS
  // =========================================================================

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
    ensureMeetCaptionsEnabled: (opts) => captionScraper.ensureMeetCaptionsEnabled(opts),
    sendBgMessage,
  });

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
      if (!audioFallbackActive && whisperModePref !== "off" && isMeetPage()) {
        void localAudio.startLocalTabAudioCapture();
      }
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

    meetLeaveClickHandler = (e) => {
      if (!isCapturing || isFinishingCapture) return;
      if (!isMeetLeaveButtonElement(e.target)) return;
      for (const delay of [200, 600, 1200, 2200, 3500]) {
        const tid = window.setTimeout(() => {
          if (checkIfCallEnded()) clearCallEndCheckTimers();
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

      if (candidateLuma && Date.now() - candidateSince >= 1000) {
        const finalFrame = await sampleCurrentFrame({ allowFallback: false }).catch(() => null);
        if (finalFrame && finalFrame.luma) {
          await commitSlide(finalFrame.getDataUrl(), finalFrame.luma).catch(() => {});
        }
      }
      try {
        captionScraper.scanMeetCaptions();
      } catch {}

      await localAudio.stopLocalTabAudioCapture();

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
    void localAudio.stopLocalTabAudioCapture();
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

  if (typeof chrome !== "undefined" && chrome.runtime && chrome.runtime.onMessage) {
    chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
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

    meetPrompt.startMeetJoinWatcher();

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
            "whisperMode",
            "capturedMeetRoomCode",
          ],
          (result) => {
            audioFallbackActive = Boolean(result.audioFallbackActive);
            whisperModePref = result.whisperMode || "auto";
            if (result.isCapturing && result.capturingTabId === myTabId && result.activeLectureId) {
              const savedRoom = result.capturedMeetRoomCode || "";
              const currentRoom = isMeetRoomUrl() ? getMeetRoomCode() : "";
              if (savedRoom && currentRoom !== savedRoom) {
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
        if (changes.whisperMode) {
          whisperModePref = changes.whisperMode.newValue || "auto";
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
        } else if (isCapturing && (changes.isPaused || changes.audioFallbackActive || changes.whisperMode || changes.wordCount)) {
          if (changes.isPaused) isPaused = Boolean(changes.isPaused.newValue);
          if (changes.wordCount) wordCount = changes.wordCount.newValue || 0;
          renderPill();
        }
      });
    }
  } else {
    window.addEventListener("jotdown-start-capture", (e) => {
      if (e.detail?.permissionConfirmed === true) void startCaptureSession(e.detail.subject);
    });
  }
})();
