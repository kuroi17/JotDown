// JotDown Extension - In-Call Draggable Indicator, Onboarding & Stop Capture Modals
// Manifest V3 Content Script

(function () {
  if (window.__JOTDOWN_CONTENT_SCRIPT_LOADED__) return;
  window.__JOTDOWN_CONTENT_SCRIPT_LOADED__ = true;

  let hostElement = null;
  let shadowRoot = null;
  let myTabId = null;

  let isCapturing = false;
  let isPaused = false;
  let seconds = 2535; // 42:15 demo baseline
  let slideCount = 14;
  let pendingSubject = "Computer science";
  let timerInterval = null;
  let toastTimeout = null;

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

  function formatTime(totalSec) {
    const hrs = Math.floor(totalSec / 3600);
    const mins = Math.floor((totalSec % 3600) / 60);
    const secs = totalSec % 60;
    if (hrs > 0) {
      return `${String(hrs).padStart(2, "0")}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
    }
    return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }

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

    // Remove any orphaned overlay left behind after an extension reload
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

        /* Draggable Pill Container */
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

        /* Toast feedback */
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

        /* Modal Overlay - Dead Center */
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

        /* S1: Onboarding & Privacy Modal */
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

        /* Stop & Review Confirm Modal */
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
      if (pill) {
        pill.style.cursor = "grab";
      }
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

  function renderPill() {
    if (!shadowRoot) return;
    const slot = shadowRoot.getElementById("pill-slot");
    if (!slot) return;

    if (!isCapturing) {
      slot.innerHTML = "";
      return;
    }

    const existingPill = shadowRoot.getElementById("jotdown-pill");
    if (existingPill) {
      // Update in-place so the pill never flickers or replays entrance animation
      const dot = shadowRoot.getElementById("jotdown-dot");
      const label = shadowRoot.getElementById("jotdown-status-label");
      const slidesEl = shadowRoot.getElementById("jotdown-slides");
      const timerEl = shadowRoot.getElementById("jotdown-timer");
      const pauseBtn = shadowRoot.getElementById("btn-pause-toggle");
      const bookmarkBtn = shadowRoot.getElementById("btn-bookmark");

      if (dot) dot.className = isPaused ? "dot-paused" : "dot-active";
      if (label) label.textContent = isPaused ? "JotDown Paused" : "JotDown Active";
      if (slidesEl) slidesEl.textContent = `${slideCount} Slides`;
      if (timerEl) timerEl.textContent = formatTime(seconds);
      if (pauseBtn) pauseBtn.textContent = isPaused ? "Resume" : "Pause";
      if (bookmarkBtn) bookmarkBtn.disabled = isPaused;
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

        <div class="divider"></div>

        <span id="jotdown-slides" class="meta-stat">${slideCount} Slides</span>

        <div class="divider"></div>

        <span id="jotdown-timer" class="meta-stat" style="font-variant-numeric: tabular-nums;">
          ${formatTime(seconds)}
        </span>

        <div class="btn-group">
          <button id="btn-pause-toggle" class="btn-secondary">
            ${isPaused ? "Resume" : "Pause"}
          </button>
          <button id="btn-bookmark" class="btn-secondary" ${isPaused ? "disabled" : ""}>
            Bookmark
          </button>
          <button id="btn-stop" class="btn-primary">
            Stop & Review
          </button>
        </div>
      </div>

      <div id="toast" class="toast">
        <span id="toast-text">Slide ${slideCount} bookmarked</span>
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

    const pauseBtn = shadowRoot.getElementById("btn-pause-toggle");
    if (pauseBtn) {
      pauseBtn.onclick = (e) => {
        e.stopPropagation();
        isPaused = !isPaused;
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
        if (isPaused) return;
        const toast = shadowRoot.getElementById("toast");
        const toastText = shadowRoot.getElementById("toast-text");
        if (toastText) toastText.textContent = `Slide ${slideCount} bookmarked`;
        if (toast) {
          toast.classList.add("show");
          if (toastTimeout) window.clearTimeout(toastTimeout);
          toastTimeout = window.setTimeout(() => {
            toast.classList.remove("show");
            toastTimeout = null;
          }, 1800);
        }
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
            <div class="onboarding-header">
              <div class="onboarding-brand">
                <span>●</span>
                <span>JotDown</span>
              </div>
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
        continueBtn.onclick = () => {
          showOnboardingModal = false;
          isCapturing = true;
          isPaused = false;
          seconds = 2535;
          startTimer();

          if (typeof chrome !== "undefined" && chrome.runtime && chrome.runtime.sendMessage) {
            chrome.runtime.sendMessage({
              action: "START_CAPTURE_SESSION",
              slideCount,
              wordCount: 1248,
              subject: pendingSubject,
            });
          } else {
            localStorage.setItem(
              "jotdown-extension-state",
              JSON.stringify({
                isCapturing: true,
                isPaused: false,
                slideCount,
                wordCount: 1248,
                subject: pendingSubject,
              })
            );
          }

          renderModals();
          renderPill();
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
        confirmBtn.onclick = () => {
          isCapturing = false;
          isPaused = false;
          showConfirmModal = false;
          showOnboardingModal = false;
          stopTimer();

          if (typeof chrome !== "undefined" && chrome.runtime && chrome.runtime.sendMessage) {
            chrome.runtime.sendMessage({ action: "STOP_CAPTURE_SESSION" });
            chrome.runtime.sendMessage({ action: "OPEN_DASHBOARD", afterCapture: true });
          } else {
            localStorage.removeItem("jotdown-extension-state");
            window.open("/index.html?captured=1", "_blank");
          }

          renderModals();
          renderPill();
        };
      }
    }
  }

  function handleStartCaptureRequest(state) {
    createHost();
    if (state && state.slideCount) slideCount = state.slideCount;
    if (state && state.subject) pendingSubject = state.subject;

    // Show S1 Onboarding and privacy modal first (double confirmation flow)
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
    isCapturing = false;
    isPaused = false;
    showConfirmModal = false;
    stopTimer();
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

    // Fetch this tab's ID first so we only show the pill on the tab actually capturing
    chrome.runtime.sendMessage({ action: "GET_TAB_ID" }, (res) => {
      if (chrome.runtime.lastError) return;
      myTabId = res?.tabId ?? null;

      if (chrome.storage && chrome.storage.local && myTabId !== null) {
        chrome.storage.local.get(
          ["isCapturing", "isPaused", "capturingTabId", "slideCount"],
          (result) => {
            if (result.isCapturing && result.capturingTabId === myTabId) {
              isCapturing = true;
              isPaused = result.isPaused || false;
              if (result.slideCount) slideCount = result.slideCount;
              createHost();
              startTimer();
              renderPill();
            }
          }
        );
      }
    });

    // Keep tab synced if capture stops externally or another tab starts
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
        }
      });
    }
  }

  // Listen for local browser testing events
  window.addEventListener("jotdown-start-capture", (e) => {
    handleStartCaptureRequest(e.detail);
  });
})();
