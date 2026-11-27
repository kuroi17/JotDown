// JotDown Content Module — 3-Step Anti-Forgot Google Meet Prompt Controller
(function () {
  if (window.__JOTDOWN_CREATE_MEET_PROMPT__) return;

  const MEET_PROMPT_NOTICE = "I’m capturing captions and shared slides with JotDown for personal study.";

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

  window.__JOTDOWN_CREATE_MEET_PROMPT__ = function createMeetPromptController(deps) {
    const {
      isMeetPage,
      isMeetRoomUrl,
      getMeetRoomCode,
      isInActiveMeetCall,
      getShadowRoot,
      createHost,
      isCapturing,
      isStartingCapture,
      startCaptureSession,
      ensureMeetCaptionsEnabled,
      sendBgMessage,
    } = deps;

    let showMeetJoinPrompt = false;
    let meetPromptStep = "invitation";
    let meetPromptConsentChecked = false;
    let meetPromptSubject = "Computer science";
    let meetPromptReturnFocus = null;
    let disposeMeetPromptMascot = null;
    let meetPromptPollTimer = null;
    let autoCaptionTriggeredRoom = "";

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
      subjectInput.oninput = () => {
        meetPromptSubject = subjectInput.value;
      };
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
        if (meetPromptStep !== "permission" || !meetPromptConsentChecked || !consentBox.checked || isStartingCapture()) return;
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

    function renderMeetJoinPrompt() {
      disposeMeetPromptMascot?.();
      disposeMeetPromptMascot = null;
      const shadowRoot = getShadowRoot();
      const slot = shadowRoot?.getElementById("prompt-slot");
      if (!slot) return;

      if (!showMeetJoinPrompt || isCapturing()) {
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
            <p class="meet-prompt-desc">Automatic captions and smarter lecture notes.</p>
            <div class="meet-prompt-info-cards">
              <section class="meet-prompt-info-card">
                <span class="meet-prompt-info-icon">${captions}</span>
                <div><h3>Captured</h3><p>Live captions and shared slides from the meeting.</p></div>
              </section>
              <section class="meet-prompt-info-card">
                <span class="meet-prompt-info-icon">${videoOff}</span>
                <div><h3>Not captured</h3><p>No microphone or camera recordings.</p></div>
              </section>
              <section class="meet-prompt-info-card">
                <span class="meet-prompt-info-icon">${storage}</span>
                <div><h3>Stored locally</h3><p>Captures and notes are processed on this device.</p></div>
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

    function startMeetJoinWatcher() {
      if (!isMeetPage() || isCapturing()) return;
      if (meetPromptPollTimer) return;

      const checkAndShowPrompt = () => {
        if (isCapturing()) return;
        if (!isMeetRoomUrl()) return;
        if (!isInActiveMeetCall()) return;

        // Auto-enable Google Meet captions once per room arrival even if the user declines the JotDown prompt
        const roomCode = getMeetRoomCode();
        if (roomCode && autoCaptionTriggeredRoom !== roomCode) {
          autoCaptionTriggeredRoom = roomCode;
          ensureMeetCaptionsEnabled({ allowIdle: true });
        }

        if (showMeetJoinPrompt || isMeetPromptDismissed()) return;

        const showNow = (savedSubject) => {
          if (isCapturing() || showMeetJoinPrompt || isMeetPromptDismissed()) return;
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

      window.setTimeout(checkAndShowPrompt, 1200);
      meetPromptPollTimer = window.setInterval(checkAndShowPrompt, 2500);
    }

    return {
      isShowing: () => showMeetJoinPrompt,
      dismissMeetJoinPrompt,
      startMeetJoinWatcher,
    };
  };
})();
