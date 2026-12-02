// JotDown Content Module — Google Meet Auto-Caption Engine & Live Caption Scraper
(function () {
  if (window.__JOTDOWN_CREATE_CAPTION_SCRAPER__) return;

  const {
    isMeetPage,
    getActiveDocuments,
    MEET_CAPTION_REGIONS,
    MEET_CAPTION_CONTAINERS,
    MEET_CAPTION_UI,
    findCaptionContainers,
    isElementVisiblyRendered,
    isMeetCaptionsRegionVisible,
    isExplicitTurnOffCaptionsButton,
    findExplicitTurnOnCaptionsControl,
    isMeetCaptionToggleButton,
    isEditableElementFocused,
    extractCaptionEntries,
    wordsMatch,
    cleanCaptionSlice,
    collapseStutterLoops,
    computeFrontTrim,
  } = window.__JOTDOWN_CAPTION_DOM__;

  const CAPTION_FLUSH_MS = 650;
  const CAPTION_MISSING_HINT_MS = 10000;
  const CAPTION_MUTATION_THROTTLE_MS = 200;
  const CAPTION_SEGMENT_ROTATE_MS = 60000;

  window.__JOTDOWN_CREATE_CAPTION_SCRAPER__ = function createCaptionScraper(
    deps,
  ) {
    let captionObserver = null;
    let pipCaptionObserver = null;
    let pipEnterHandler = null;
    let captionScanInterval = null;
    let captionScanThrottleTimer = null;
    let captionHintTimeout = null;
    let captionToastTimeout = null;
    let captionRetryTimers = [];
    let captionLanguageTimers = [];
    let captionMountObserver = null;
    let hasDetectedCaptions = false;
    let hasAutoSelectedLanguage = false;
    let captionsHidden = true;
    const captionStyles = new Map();
    let captionSeq = 0;
    const captionNodeState = new WeakMap();
    const pendingCaptionFlushes = new Map();
    let lastCommittedKey = "";
    let lastCaptionHotkeyAt = 0;
    let pendingSlideHold = false;

    function clearCaptionLanguageTimers() {
      for (const id of captionLanguageTimers) {
        window.clearTimeout(id);
      }
      captionLanguageTimers = [];
    }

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

    function findFilipinoOption(doc) {
      const options = doc.querySelectorAll(
        '[role="option"], [role="menuitemradio"], [role="menuitem"], li',
      );
      let fallback = null;
      for (const opt of options) {
        if (opt.closest("#jotdown-overlay-root")) continue;
        const style = doc.defaultView?.getComputedStyle?.(opt);
        if (style && (style.display === "none" || style.visibility === "hidden")) continue;
        const txt = (opt.textContent || "").replace(/\s+/g, " ").trim().toLowerCase();
        if (!txt || txt.length > 48) continue;
        if (txt === "filipino (philippines)" || txt.startsWith("filipino (philippines)")) {
          return opt;
        }
        if (!fallback && (txt === "filipino" || txt.startsWith("filipino ("))) {
          fallback = opt;
        }
      }
      return fallback;
    }

    function findCaptionLanguageTrigger(doc) {
      const scopes = Array.from(
        doc.querySelectorAll(
          MEET_CAPTION_REGIONS + ", " + MEET_CAPTION_CONTAINERS + ", .gPfPb",
        ),
      );
      const seen = new Set();
      const candidates = [];
      for (const scope of scopes) {
        if (scope.closest("#jotdown-overlay-root")) continue;
        for (const el of scope.querySelectorAll(
          'select, [role="combobox"], button[aria-haspopup="listbox"], button[aria-haspopup="menu"], button[aria-label*="language" i], [role="button"][aria-label*="language" i]',
        )) {
          if (el.closest("#jotdown-overlay-root") || seen.has(el)) continue;
          seen.add(el);
          candidates.push(el);
        }
      }
      for (const el of doc.querySelectorAll(
        'select[aria-label*="language" i], [role="combobox"][aria-label*="language" i], button[aria-label*="caption language" i], button[aria-label*="spoken language" i]',
      )) {
        if (el.closest("#jotdown-overlay-root") || seen.has(el)) continue;
        seen.add(el);
        candidates.push(el);
      }

      for (const el of candidates) {
        const style = doc.defaultView?.getComputedStyle?.(el);
        if (style && style.display === "none") continue;
        const label = (
          (el.getAttribute("aria-label") || "") +
          " " +
          (el.textContent || "")
        )
          .replace(/\s+/g, " ")
          .trim()
          .toLowerCase();
        if (label.includes("translate") && !label.includes("spoken")) continue;
        return el;
      }
      return null;
    }

    async function ensureFilipinoCaptionLanguage() {
      if (!isMeetPage() || !deps.isCapturing() || hasAutoSelectedLanguage) return false;
      const docs = getActiveDocuments();

      for (const doc of docs) {
        // Case 1: Language option already rendered in an open listbox
        const existingOpt = findFilipinoOption(doc);
        if (existingOpt) {
          if (existingOpt.getAttribute("aria-selected") !== "true") {
            existingOpt.click();
          }
          hasAutoSelectedLanguage = true;
          return true;
        }

        const trigger = findCaptionLanguageTrigger(doc);
        if (!trigger) continue;

        if (trigger.tagName === "SELECT") {
          const opts = Array.from(trigger.options || []);
          const current = opts[trigger.selectedIndex];
          if (current && /\bfilipino\b/i.test(current.text || "")) {
            hasAutoSelectedLanguage = true;
            return true;
          }
          const target =
            opts.find((o) => /filipino\s*\(philippines\)/i.test(o.text || "")) ||
            opts.find((o) => /\bfilipino\b/i.test(o.text || ""));
          if (target) {
            trigger.value = target.value;
            trigger.dispatchEvent(new Event("change", { bubbles: true }));
            hasAutoSelectedLanguage = true;
            return true;
          }
          continue;
        }

        const currentText = (
          (trigger.textContent || "") +
          " " +
          (trigger.getAttribute("aria-label") || "")
        ).toLowerCase();
        if (/\bfilipino\b|\btagalog\b/.test(currentText)) {
          hasAutoSelectedLanguage = true;
          return true;
        }

        // Open the language picker combobox and select Filipino (Philippines)
        try {
          trigger.click();
        } catch {
          continue;
        }

        const selected = await new Promise((resolve) => {
          let attempts = 0;
          const poll = () => {
            if (!deps.isCapturing()) {
              resolve(false);
              return;
            }
            const opt = findFilipinoOption(doc);
            if (opt) {
              opt.click();
              resolve(true);
              return;
            }
            attempts++;
            if (attempts >= 8) {
              resolve(false);
              return;
            }
            const tid = window.setTimeout(poll, 70);
            captionLanguageTimers.push(tid);
          };
          const tid = window.setTimeout(poll, 70);
          captionLanguageTimers.push(tid);
        });

        if (selected) {
          hasAutoSelectedLanguage = true;
          return true;
        }

        // Close the menu cleanly if Filipino wasn't found so no stray popup remains
        try {
          (doc.activeElement || doc.body || doc.documentElement).dispatchEvent(
            new KeyboardEvent("keydown", {
              key: "Escape",
              code: "Escape",
              keyCode: 27,
              bubbles: true,
              cancelable: true,
            }),
          );
        } catch {}
      }
      return false;
    }

    function scheduleFilipinoLanguageSelect() {
      if (!isMeetPage() || !deps.isCapturing() || hasAutoSelectedLanguage) return;
      clearCaptionLanguageTimers();
      for (const delay of [650, 2400]) {
        const tid = window.setTimeout(() => {
          if (!deps.isCapturing() || hasAutoSelectedLanguage) return;
          void ensureFilipinoCaptionLanguage();
        }, delay);
        captionLanguageTimers.push(tid);
      }
    }

    function ensureMeetCaptionsEnabled() {
      if (!isMeetPage()) return;
      const stillAllowed = () => deps.isCapturing() && !hasDetectedCaptions;
      clearCaptionRetryTimers();

      function findMeetCaptionsToggle(doc) {
        const exact = doc.querySelector(
          'button[aria-label="Captions and translation"]',
        );
        if (
          exact &&
          !exact.closest("#jotdown-overlay-root") &&
          isElementVisiblyRendered(exact, doc)
        ) {
          return exact;
        }
        const buttons = Array.from(
          doc.querySelectorAll('button, [role="button"]'),
        );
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
        if (
          exact &&
          !exact.closest("#jotdown-overlay-root") &&
          isElementVisiblyRendered(exact, doc)
        ) {
          const lbl = (exact.getAttribute("aria-label") || "").toLowerCase();
          if (!lbl.includes("turn off")) return exact;
        }
        return findExplicitTurnOnCaptionsControl(doc);
      }

      function isCaptionConfirmedOn(docs) {
        for (const doc of docs) {
          // Live-verified 2026 Google Meet ON-state signal on the bottom toolbar button
          const toggle = doc.querySelector(
            'button[aria-label="Captions and translation"]',
          );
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
          const candidates = doc.querySelectorAll(
            'button, [role="button"], [role="menuitem"], [role="menuitemcheckbox"], [role="switch"]',
          );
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
        if (typeof document.hasFocus === "function" && !document.hasFocus()) return false;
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
            }),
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
              (toggleBtn.getAttribute("aria-label") || "")
                .toLowerCase()
                .includes("captions and translation");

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
            const label = (
              turnOnBtn.getAttribute("aria-label") || ""
            ).toLowerCase();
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
              deps.isCapturing() &&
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
      if (isCaptionConfirmedOn(initialDocs)) {
        scheduleFilipinoLanguageSelect();
        return;
      }

      // Layer 1 (t = 0ms): Instant zero-UI-flash 'c' shortcut when Meet has focus and user isn't typing
      const firedShortcut = tryHotkeyFallback();

      // Layer 2 (t = 280ms if shortcut was attempted, else immediate): Exact live-verified 2026 Meet UI click flow
      const t1 = window.setTimeout(
        () => {
          if (!stillAllowed()) return;
          if (isCaptionConfirmedOn(getActiveDocuments())) {
            clearCaptionRetryTimers();
            scheduleFilipinoLanguageSelect();
            return;
          }
          void runMeetUiClickFlow().then((ok) => {
            if (ok) scheduleFilipinoLanguageSelect();
          });
        },
        firedShortcut ? 280 : 0,
      );
      captionRetryTimers.push(t1);

      // Layer 3 (t = 2800ms): Single safety verification retry in case Meet toolbar finished mounting late
      const t2 = window.setTimeout(() => {
        if (!stillAllowed()) return;
        if (isCaptionConfirmedOn(getActiveDocuments())) {
          clearCaptionRetryTimers();
          scheduleFilipinoLanguageSelect();
          return;
        }
        void runMeetUiClickFlow().then((ok) => {
          if (ok) scheduleFilipinoLanguageSelect();
        });
      }, 2800);
      captionRetryTimers.push(t2);
    }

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
              time: deps.getTimeStr(),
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
            record.time = deps.getTimeStr();
          }
        }
      }
    }

    function flushCaptionRecord(record) {
      if (
        !record ||
        !deps.getActiveLectureId() ||
        !record.segmentId ||
        !record.text
      )
        return;
      const cleanedText = collapseStutterLoops(record.text);
      if (!cleanedText || cleanedText === record.lastSentText) return;

      const prevWordsCount = record.lastSentText
        ? record.lastSentText.trim().split(/\s+/).filter(Boolean).length
        : 0;
      const nextWordsCount = cleanedText
        .trim()
        .split(/\s+/)
        .filter(Boolean).length;
      if (nextWordsCount > prevWordsCount) {
        deps.addSlideWords(nextWordsCount - prevWordsCount);
      }

      record.lastSentText = cleanedText;
      const dedupKey = `${record.slideId || deps.getActiveSlideId()}:${record.speaker}:${cleanedText}`;
      if (dedupKey === lastCommittedKey) return;
      lastCommittedKey = dedupKey;

      deps.sendBgMessage({
        action: "CAPTURE_CAPTION",
        lectureId: deps.getActiveLectureId(),
        slideId: record.slideId || deps.getActiveSlideId(),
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
      if (
        !deps.isCapturing() ||
        deps.isPaused() ||
        !deps.getActiveLectureId() ||
        pendingSlideHold
      )
        return;
      const containers = findCaptionContainers();
      if (containers.length === 0) return;

      for (const container of containers) {
        const entries = extractCaptionEntries(container);
        if (entries.length === 0) continue;

        hasDetectedCaptions = true;

        for (const { node, speaker, avatarUrl, text: fullText } of entries) {
          let record = captionNodeState.get(node);

          if (!record) {
            const initialSlice = collapseStutterLoops(
              cleanCaptionSlice(fullText),
            );
            if (!initialSlice) continue;
            captionSeq++;
            record = {
              segmentId: `cap-${Date.now()}-${captionSeq}`,
              slideId: deps.getActiveSlideId(),
              speaker,
              avatarUrl: avatarUrl || null,
              slideStartWordIndex: 0,
              committedPrefix: "",
              lastFullText: fullText,
              text: initialSlice,
              lastSentText: "",
              time: deps.getTimeStr(),
              segmentStartedAt: Date.now(),
            };
            captionNodeState.set(node, record);
          } else if (record.slideId !== deps.getActiveSlideId()) {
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

            const prevWords = (record.lastFullText || "")
              .trim()
              .split(/\s+/)
              .filter(Boolean);
            const nextWords = (fullText || "")
              .trim()
              .split(/\s+/)
              .filter(Boolean);
            const frontTrim = computeFrontTrim(prevWords, nextWords);

            let startIdx = 0;
            if (frontTrim >= 0) {
              const expectedIdx = Math.max(0, prevWords.length - frontTrim);
              startIdx = Math.min(nextWords.length, expectedIdx);
              // Fine-tune within a tight +-6 word window around expectedIdx (never jumps back into old slides)
              for (
                let trim = 0;
                trim <= Math.min(2, prevWords.length - 1);
                trim++
              ) {
                const pLen = prevWords.length - trim;
                let matched = false;
                for (const aLen of [3, 2]) {
                  if (pLen < aLen || nextWords.length < aLen) continue;
                  const lo = Math.max(0, expectedIdx - 6);
                  const hi = Math.min(nextWords.length - aLen, expectedIdx + 6);
                  for (let pos = hi; pos >= lo; pos--) {
                    let ok = true;
                    for (let i = 0; i < aLen; i++) {
                      if (
                        !wordsMatch(
                          prevWords[pLen - aLen + i],
                          nextWords[pos + i],
                        )
                      ) {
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

            record.slideId = deps.getActiveSlideId();
            record.slideStartWordIndex = startIdx;
            record.committedPrefix = "";
            record.lastFullText = fullText;
            record.speaker = speaker;
            record.avatarUrl = avatarUrl || record.avatarUrl || null;
            record.segmentId = null;
            record.text = "";
            record.lastSentText = "";

            const deltaSlice = collapseStutterLoops(
              cleanCaptionSlice(nextWords.slice(startIdx).join(" ")),
            );
            if (!deltaSlice) continue;

            captionSeq++;
            record.segmentId = `cap-${Date.now()}-${captionSeq}`;
            record.text = deltaSlice;
            record.time = deps.getTimeStr();
            record.segmentStartedAt = Date.now();
          } else {
            if (record.lastFullText === fullText && record.speaker === speaker)
              continue;

            const prevWords = (record.lastFullText || "")
              .trim()
              .split(/\s+/)
              .filter(Boolean);
            const nextWords = (fullText || "")
              .trim()
              .split(/\s+/)
              .filter(Boolean);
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
                  prevWords
                    .slice(record.slideStartWordIndex, frontTrim)
                    .join(" "),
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
              nextWords.slice(record.slideStartWordIndex).join(" "),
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
              record.time = deps.getTimeStr();
              record.segmentStartedAt = Date.now();
            }
            record.text = nextSlice;

            // Rotate long continuous speech into ~1-minute timestamped segments for readability
            const segAgeMs = Date.now() - (record.segmentStartedAt || 0);
            if (segAgeMs >= CAPTION_SEGMENT_ROTATE_MS && nextSlice.split(/\s+/).length >= 12) {
              const stalePending = pendingCaptionFlushes.get(record.segmentId);
              if (stalePending) window.clearTimeout(stalePending.timer);
              pendingCaptionFlushes.delete(record.segmentId);
              flushCaptionRecord(record);
              record.slideStartWordIndex = nextWords.length;
              record.committedPrefix = "";
              record.segmentId = null;
              record.text = "";
              record.lastSentText = "";
              record.segmentStartedAt = Date.now();
              continue;
            }
          }

          // Keep the first flush deadline while captions continue updating.
          const existingPending = pendingCaptionFlushes.get(record.segmentId);
          if (record.text.length - record.lastSentText.length >= 45) {
            if (existingPending) window.clearTimeout(existingPending.timer);
            pendingCaptionFlushes.delete(record.segmentId);
            flushCaptionRecord(record);
          } else if (!existingPending) {
            const timer = window.setTimeout(() => {
              pendingCaptionFlushes.delete(record.segmentId);
              flushCaptionRecord(record);
            }, CAPTION_FLUSH_MS);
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
          if (deps.isCapturing()) {
            maskMeetCaptions(pipDoc);
            if (!deps.isPaused()) scheduleCaptionScan();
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
          { once: true },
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
        if (deps.isCapturing() && !deps.isPaused()) {
          scanMeetCaptions();
        }
      }, CAPTION_MUTATION_THROTTLE_MS);
    }

    function startCaptionScraper() {
      stopCaptionScraper();
      hasDetectedCaptions = false;
      hasAutoSelectedLanguage = false;
      captionsHidden = true;

      maskMeetCaptions(document);
      ensureMeetCaptionsEnabled();
      if (isMeetPage()) {
        captionToastTimeout = window.setTimeout(() => {
          captionToastTimeout = null;
          if (deps.isCapturing() && captionsHidden) {
            deps.showToast(
              "Meet captions are hidden by JotDown. Click CC on the pill to show or hide.",
            );
          }
        }, 450);
      }

      captionObserver = new MutationObserver(() => {
        if (deps.isCapturing()) {
          maskMeetCaptions(document);
          if (!deps.isPaused()) scheduleCaptionScan();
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
          const pipWin =
            event?.window || window.documentPictureInPicture?.window;
          if (pipWin && deps.isCapturing()) {
            attachPipCaptionObserver(pipWin);
          }
        };
        try {
          window.documentPictureInPicture.addEventListener(
            "enter",
            pipEnterHandler,
          );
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
          const captionsOn = docs.some((doc) =>
            doc.querySelector(
              'button[aria-label="Captions and translation"][aria-pressed="true"]',
            ),
          );
          if (
            deps.isCapturing() &&
            !deps.isPaused() &&
            !hasDetectedCaptions &&
            !captionsOn &&
            !isMeetCaptionsRegionVisible(docs)
          ) {
            deps.showToast(
              "Meet captions did not start. Turn them on in Google Meet.",
            );
          }
        }, CAPTION_MISSING_HINT_MS);
      }
    }

    function maskMeetCaptions(doc) {
      if (!isMeetPage() || !captionsHidden) return;
      for (const [region, properties] of captionStyles) {
        if (!region.isConnected) restoreCaptionRegion(region, properties);
      }
      for (const region of doc.querySelectorAll(
        MEET_CAPTION_REGIONS + ", " + MEET_CAPTION_CONTAINERS,
      )) {
        if (
          !region.style ||
          captionStyles.has(region) ||
          region.closest(MEET_CAPTION_UI)
        )
          continue;
        if (
          region.querySelector(
            'button[jsname="RrG0hf"], button[aria-label="Turn on captions"]',
          )
        )
          continue;
        const properties = ["opacity", "pointer-events"].map((name) => [
          name,
          region.style.getPropertyValue(name),
          region.style.getPropertyPriority(name),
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
        if (!doc || region.ownerDocument === doc)
          restoreCaptionRegion(region, properties);
      }
    }

    function setCaptionsHidden(nextHidden) {
      captionsHidden = Boolean(nextHidden);
      if (captionsHidden) {
        for (const doc of getActiveDocuments()) {
          maskMeetCaptions(doc);
        }
      } else {
        restoreCaptionVisibility();
      }
      return captionsHidden;
    }

    function stopCaptionScraper() {
      flushAllPendingCaptions();
      clearCaptionRetryTimers();
      clearCaptionLanguageTimers();
      if (captionToastTimeout !== null) {
        window.clearTimeout(captionToastTimeout);
        captionToastTimeout = null;
      }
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
          window.documentPictureInPicture.removeEventListener(
            "enter",
            pipEnterHandler,
          );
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

    function setSlideTransitionHold(hold) {
      const next = Boolean(hold);
      if (pendingSlideHold === next) return;
      if (next) {
        flushAllPendingCaptions();
      }
      pendingSlideHold = next;
      if (!next) {
        scanMeetCaptions();
      }
    }

    return {
      ensureMeetCaptionsEnabled,
      ensureFilipinoCaptionLanguage,
      setCaptionsHidden,
      areCaptionsHidden: () => captionsHidden,
      advanceCaptionSlideBoundary,
      flushAllPendingCaptions,
      setSlideTransitionHold,
      scanMeetCaptions,
      startCaptionScraper,
      stopCaptionScraper,
      hasDetectedCaptions: () => hasDetectedCaptions,
    };
  };
})();
