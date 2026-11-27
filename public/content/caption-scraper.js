// JotDown Content Module — Google Meet Auto-Caption Engine & Live Caption Scraper
(function () {
  if (window.__JOTDOWN_CREATE_CAPTION_SCRAPER__) return;

  const {
    isMeetPage,
    getActiveDocuments,
    isIgnoredUiText,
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

  const CAPTION_DEBOUNCE_MS = 650;
  const CAPTION_MISSING_HINT_MS = 10000;
  const CAPTION_MUTATION_THROTTLE_MS = 200;

  window.__JOTDOWN_CREATE_CAPTION_SCRAPER__ = function createCaptionScraper(deps) {
    let captionObserver = null;
    let pipCaptionObserver = null;
    let pipEnterHandler = null;
    let captionScanInterval = null;
    let captionScanThrottleTimer = null;
    let captionHintTimeout = null;
    let captionRetryTimers = [];
    let captionMountObserver = null;
    let hasDetectedCaptions = false;
    let showCaptionsHint = false;
    let captionSeq = 0;
    const captionNodeState = new WeakMap();
    const pendingCaptionFlushes = new Map();
    let lastCommittedKey = "";
    let lastCaptionHotkeyAt = 0;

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

    function ensureMeetCaptionsEnabled({ allowIdle = false } = {}) {
      if (!isMeetPage()) return;
      const stillAllowed = () => (allowIdle || deps.isCapturing()) && !hasDetectedCaptions;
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
          const toggle = doc.querySelector('button[aria-label="Captions and translation"]');
          if (toggle && toggle.getAttribute("aria-pressed") === "true") {
            return true;
          }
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
            'button, [role="button"], [role="menuitem"], [role="menuitemcheckbox"], [role="switch"]'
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
        const docs = getActiveDocuments();
        if (isCaptionConfirmedOn(docs)) return true;
        if (isEditableElementFocused()) return false;

        lastCaptionHotkeyAt = Date.now();
        try {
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

      async function runMeetUiClickFlow() {
        if (!stillAllowed()) return true;
        const docs = getActiveDocuments();
        if (isCaptionConfirmedOn(docs)) return true;

        for (const doc of docs) {
          let turnOnBtn = findSubBarTurnOnButton(doc);
          const toggleBtn = findMeetCaptionsToggle(doc);

          if (!turnOnBtn && toggleBtn) {
            if (toggleBtn.getAttribute("aria-pressed") === "true") return true;

            const isSubBarTrigger =
              toggleBtn.getAttribute("aria-haspopup") === "dialog" ||
              toggleBtn.hasAttribute("aria-expanded") ||
              (toggleBtn.getAttribute("aria-label") || "").toLowerCase().includes("captions and translation");

            if (toggleBtn.getAttribute("aria-expanded") !== "true") {
              toggleBtn.click();
            }

            if (!isSubBarTrigger) {
              return true;
            }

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
              turnOnBtn.click();
            }

            await new Promise((r) => {
              const tid = window.setTimeout(r, 180);
              captionRetryTimers.push(tid);
            });
            if (
              (allowIdle || deps.isCapturing()) &&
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

      const firedShortcut = tryHotkeyFallback();

      const t1 = window.setTimeout(() => {
        if (!stillAllowed()) return;
        if (isCaptionConfirmedOn(getActiveDocuments())) {
          clearCaptionRetryTimers();
          return;
        }
        void runMeetUiClickFlow();
      }, firedShortcut ? 280 : 0);
      captionRetryTimers.push(t1);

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
      const activeLectureId = deps.getActiveLectureId();
      const activeSlideId = deps.getActiveSlideId();
      if (!record || !activeLectureId || !record.segmentId || !record.text) return;
      const cleanedText = collapseStutterLoops(record.text);
      if (!cleanedText || cleanedText === record.lastSentText) return;

      const prevWordsCount = record.lastSentText
        ? record.lastSentText.trim().split(/\s+/).filter(Boolean).length
        : 0;
      const nextWordsCount = cleanedText.trim().split(/\s+/).filter(Boolean).length;
      if (nextWordsCount > prevWordsCount) {
        deps.addSlideWords(nextWordsCount - prevWordsCount);
      }

      record.lastSentText = cleanedText;
      const dedupKey = `${record.slideId || activeSlideId}:${record.speaker}:${cleanedText}`;
      if (dedupKey === lastCommittedKey) return;
      lastCommittedKey = dedupKey;

      deps.sendBgMessage({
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
      const activeLectureId = deps.getActiveLectureId();
      const activeSlideId = deps.getActiveSlideId();
      if (!deps.isCapturing() || deps.isPaused() || !activeLectureId) return;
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
            deps.renderPill();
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
              time: deps.getTimeStr(),
            };
            captionNodeState.set(node, record);
          } else if (record.slideId !== activeSlideId) {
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

            const deltaSlice = collapseStutterLoops(
              cleanCaptionSlice(nextWords.slice(startIdx).join(" "))
            );
            if (!deltaSlice || isIgnoredUiText(deltaSlice)) continue;

            captionSeq++;
            record.segmentId = `cap-${Date.now()}-${captionSeq}`;
            record.text = deltaSlice;
            record.time = deps.getTimeStr();
          } else {
            if (record.lastFullText === fullText && record.speaker === speaker) continue;

            const prevWords = (record.lastFullText || "").trim().split(/\s+/).filter(Boolean);
            const nextWords = (fullText || "").trim().split(/\s+/).filter(Boolean);
            const frontTrim = computeFrontTrim(prevWords, nextWords);

            if (frontTrim === 0) {
              if (nextWords.length < record.slideStartWordIndex) {
                record.slideStartWordIndex = nextWords.length;
              }
            } else if (frontTrim > 0) {
              if (record.slideStartWordIndex >= frontTrim) {
                record.slideStartWordIndex -= frontTrim;
              } else {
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
              record.time = deps.getTimeStr();
            }
            record.text = nextSlice;
          }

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
          if (deps.isCapturing() && !deps.isPaused()) {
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
        if (deps.isCapturing() && !deps.isPaused()) {
          scanMeetCaptions();
        }
      }, CAPTION_MUTATION_THROTTLE_MS);
    }

    function startCaptionScraper() {
      stopCaptionScraper();
      hasDetectedCaptions = false;
      showCaptionsHint = false;

      ensureMeetCaptionsEnabled();

      captionObserver = new MutationObserver(() => {
        if (deps.isCapturing() && !deps.isPaused()) {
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

      if (window.documentPictureInPicture) {
        if (window.documentPictureInPicture.window) {
          attachPipCaptionObserver(window.documentPictureInPicture.window);
        }
        pipEnterHandler = (event) => {
          const pipWin = event?.window || window.documentPictureInPicture?.window;
          if (pipWin && deps.isCapturing()) {
            attachPipCaptionObserver(pipWin);
          }
        };
        try {
          window.documentPictureInPicture.addEventListener("enter", pipEnterHandler);
        } catch {
          // Covered by captionScanInterval
        }
      }

      captionScanInterval = window.setInterval(scanMeetCaptions, 1500);

      if (isMeetPage()) {
        captionHintTimeout = window.setTimeout(() => {
          if (deps.isCapturing() && !deps.isPaused() && !hasDetectedCaptions) {
            showCaptionsHint = true;
            deps.renderPill();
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

    return {
      ensureMeetCaptionsEnabled,
      advanceCaptionSlideBoundary,
      flushAllPendingCaptions,
      scanMeetCaptions,
      startCaptionScraper,
      stopCaptionScraper,
      isShowingCaptionsHint: () => showCaptionsHint,
    };
  };
})();
