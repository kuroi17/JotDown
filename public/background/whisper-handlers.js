// JotDown Background Module — Whisper verification, slide audio, and playback/dashboard message handlers

function handleWhisperAndAudioMessages(message, sender, sendResponse) {
  if (message.action === "OFFSCREEN_GET_CAPTURE_STATE" && sender.url === chrome.runtime.getURL("offscreen.html")) {
    chrome.storage.local.get(["isCapturing", "isPaused", "activeLectureId", "captureEpoch"])
      .then(sendResponse)
      .catch(() => sendResponse(null));
    return { matched: true, async: true };
  }

  if (message.action === "OFFSCREEN_STATUS_UPDATE") {
    chrome.storage.local
      .set({
        audioFallbackActive: Boolean(message.audioFallbackActive),
        lastSyncAt: Date.now(),
      })
      .then(() => {
        JotDownDB.broadcastSync("whisper-status");
        sendResponse({ status: "ok" });
      })
      .catch(() => sendResponse({ status: "error" }));
    return { matched: true, async: true };
  }

  if (message.action === "TRANSCRIPTION_FAILURE") {
    chrome.storage.local.get(["isCapturing", "activeLectureId", "capturingTabId"]).then(async (state) => {
      if (!state.isCapturing || state.activeLectureId !== message.lectureId || !state.capturingTabId) return;
      if (message.issue === "audio") await chrome.storage.local.set({ audioFallbackActive: false });
      await chrome.tabs.sendMessage(state.capturingTabId, { action: "TRANSCRIPTION_FAILURE", issue: message.issue });
    }).catch(() => {});
    return { matched: true, async: false };
  }

  if (message.action === "SLIDE_AUDIO_SAVED") {
    chrome.storage.local
      .set({ lastSyncAt: Date.now() })
      .then(() => {
        JotDownDB.broadcastSync("slide-audio-saved");
        sendResponse({ status: "ok" });
      })
      .catch(() => sendResponse({ status: "error" }));
    return { matched: true, async: true };
  }

  if (message.action === "SAVE_LOCAL_SLIDE_AUDIO") {
    const { lectureId, slideId, dataUrl, mimeType, durationSec } = message;
    if (!lectureId || !slideId || typeof dataUrl !== "string" || !dataUrl.startsWith("data:")) {
      sendResponse({ status: "ignored" });
      return { matched: true, async: false };
    }
    enqueueDbWrite(async () => {
      const lecture = await JotDownDB.getLecture(lectureId);
      if (!lecture) return { status: "not-found" };
      const resp = await fetch(dataUrl);
      const blob = await resp.blob();
      if (!blob || blob.size === 0) return { status: "empty" };
      const resolvedMime = mimeType || blob.type || "audio/webm";
      const resolvedDur = Number(durationSec) || 0;
      await JotDownDB.saveSlideAudioBlob(slideId, lectureId, blob, resolvedMime, resolvedDur);
      const st = await chrome.storage.local.get([
        "isCapturing", "isPaused", "activeLectureId", "captureEpoch", "captureWhisperMode", "whisperMode", "aiModel",
      ]);
      await chrome.storage.local.set({ lastSyncAt: Date.now() });
      JotDownDB.broadcastSync("slide-audio-saved");

      // Feed Workflow 1 slide audio into the exact same real-time sequential Whisper + AI Polish queue as Workflow 2
      const whisperMode = st.captureWhisperMode ?? st.whisperMode ?? DEFAULT_STATE.whisperMode;
      if (st.isCapturing && st.activeLectureId === lectureId && !st.isPaused &&
          whisperMode !== "off" && whisperMode !== "post" && resolvedDur >= 2) {
        await ensureOffscreenDocument().catch(() => {});
        sendOffscreenMessage({
          action: "OFFSCREEN_ENQUEUE_SAVED_SLIDE",
          lectureId,
          slideId,
          captureEpoch: st.captureEpoch ?? 0,
          durationSec: resolvedDur,
          whisperMode,
          aiModel: st.aiModel || "Qwen2.5-0.5B-Instruct",
          lectureTitle: lecture.title,
        }).catch(() => {});
      }

      return { status: "saved" };
    })
      .then(sendResponse)
      .catch((err) => sendResponse({ status: "error", error: String(err) }));
    return { matched: true, async: true };
  }

  if (message.action === "SET_AUDIO_FALLBACK_STATE") {
    const active = Boolean(message.active);
    const tabId = sender.tab?.id;
    chrome.storage.local
      .set({ audioFallbackActive: active, lastSyncAt: Date.now() })
      .then(() => {
        if (active && typeof tabId === "number" && chrome.action?.setBadgeText) {
          chrome.action.setBadgeBackgroundColor({ tabId, color: "#dc2626" }).catch(() => {});
          chrome.action.setBadgeText({ tabId, text: "REC" }).catch(() => {});
        }
        JotDownDB.broadcastSync("whisper-status");
        sendResponse({ status: "ok", active });
      })
      .catch(() => sendResponse({ status: "error" }));
    return { matched: true, async: true };
  }

  if (message.action === "SET_WHISPER_MODE") {
    const mode =
      message.whisperMode === "live" ||
      message.whisperMode === "post" ||
      message.whisperMode === "off"
        ? message.whisperMode
        : "auto";
    chrome.storage.local.set({ whisperMode: mode }, () => sendResponse({ status: "ok", whisperMode: mode }));
    return { matched: true, async: true };
  }

  if (message.action === "SET_CAPTURE_WHISPER_MODE" && sender.url === chrome.runtime.getURL("popup.html")) {
    enqueueDbWrite(async () => {
      const captureWhisperMode = getCaptureWhisperOverride(message.captureWhisperMode);
      const state = await chrome.storage.local.get(["isCapturing", "activeLectureId"]);
      if (!captureWhisperMode || !message.lectureId || !state.isCapturing || state.activeLectureId !== message.lectureId) {
        return { status: "inactive" };
      }
      await chrome.storage.local.set({ captureWhisperMode });
      if (captureWhisperMode === "off") await stopOffscreenDocument();
      return { status: "ok" };
    })
      .then(sendResponse)
      .catch(() => sendResponse({ status: "error" }));
    return { matched: true, async: true };
  }

  if (message.action === "SET_AI_MODEL") {
    const model =
      message.aiModel === "SmolLM2-360M-Instruct"
        ? "SmolLM2-360M-Instruct"
        : "Qwen2.5-0.5B-Instruct";
    chrome.storage.local.set({ aiModel: model }, () => sendResponse({ status: "ok", aiModel: model }));
    return { matched: true, async: true };
  }

  if (message.action === "APPLY_SLIDE_WHISPER_TRANSCRIPT") {
    const { lectureId, slideId, text } = message;
    if (!lectureId || !slideId || !text || !text.trim()) {
      sendResponse({ status: "ignored" });
      return { matched: true, async: false };
    }

    enqueueDbWrite(async () => {
      const state = await chrome.storage.local.get(["isCapturing", "isPaused", "activeLectureId", "captureEpoch"]);
      const fromCapture = sender.url === chrome.runtime.getURL("offscreen.html");
      if ((fromCapture && !acceptsCaptureWrite(state, message)) ||
          (state.activeLectureId === lectureId && state.isPaused)) return { status: "inactive-capture-result" };
      const cleanedWhisper = text.replace(/\s+/g, " ").trim();
      if (isWhisperHallucination(cleanedWhisper)) {
        return { status: "ignored-hallucination" };
      }

      const lecture = await JotDownDB.getLecture(lectureId);
      if (!lecture || lecture.slides.length === 0) return { status: "not-found" };

      const targetSlide = lecture.slides.find((s) => s.id === slideId);
      if (!targetSlide) return { status: "slide-not-found" };

      const rawCaptions = (targetSlide.transcript || []).filter(
        (segment) => segment.source !== "whisper-verified" && segment.source !== "whisper-fallback",
      );
      if (rawCaptions.length > 0) {
        targetSlide.transcript = compareMeetCaptions(rawCaptions, cleanedWhisper);
      } else if (!evaluateCaptionQuality(cleanedWhisper).isGibberish) {
        targetSlide.transcript = [{
          id: `whisper-slide-${slideId}`,
          time: targetSlide.time || "00:00",
          speaker: "Speaker (Audio)",
          text: cleanedWhisper,
          source: "whisper-fallback",
        }];
      }
      targetSlide.whisperCompared = true;

      const wordCount = countLectureWords(lecture);
      await JotDownDB.putLecture(lecture);
      await chrome.storage.local.set({
        ...(state.isCapturing && state.activeLectureId === lectureId ? { wordCount, slideCount: lecture.slideCount } : {}),
        lastSyncAt: Date.now(),
      });
      JotDownDB.broadcastSync("whisper-slide-verified");
      return {
        status: "saved",
        wordCount,
        slideNumber: targetSlide.number,
        slideTitle: targetSlide.title,
        lectureTitle: lecture.title,
        transcript: targetSlide.transcript,
        rawTranscript: targetSlide.transcript.map((s) => `(${s.time}) ${s.correctedText || s.text}`).join("\n"),
      };
    })
      .then((res) => sendResponse(res))
      .catch((err) => sendResponse({ status: "error", error: String(err) }));
    return { matched: true, async: true };
  }

  if (message.action === "START_AUDIO_FALLBACK") {
    enqueueDbWrite(async () => {
      const st = await chrome.storage.local.get([
        "isCapturing",
        "capturingTabId",
        "activeLectureId",
        "activeSlideId",
        "isPaused",
        "captureEpoch",
        "captureWhisperMode",
        "whisperMode",
        "aiModel",
        "audioFallbackActive",
      ]);
      const targetTabId = message.tabId ?? st.capturingTabId ?? sender.tab?.id;
      if (!st.isCapturing || !st.activeLectureId || targetTabId !== st.capturingTabId ||
          (message.lectureId && message.lectureId !== st.activeLectureId)) {
        return { status: "error", error: "No active capture session or tab found" };
      }
      const resolvedMode = st.captureWhisperMode ?? message.whisperMode ?? st.whisperMode ?? DEFAULT_STATE.whisperMode;
      if (resolvedMode === "off") return { status: "disabled" };
      if (st.audioFallbackActive) return { status: "active" };

      const lecture = await JotDownDB.getLecture(st.activeLectureId).catch(() => null);
      const streamId = await prepareTabAudioStream(targetTabId);
      const result = await sendOffscreenMessage({
        action: "OFFSCREEN_START_CAPTURE",
        streamId,
        lectureId: st.activeLectureId,
        lectureTitle: lecture?.title || "",
        activeSlideId: st.activeSlideId,
        isPaused: Boolean(st.isPaused),
        captureEpoch: st.captureEpoch ?? 0,
        whisperMode: resolvedMode,
        aiModel: st.aiModel || "Qwen2.5-0.5B-Instruct",
      }, 1);
      if (!result?.ok) {
        const error = result?.error || (result?.reason === "no-primed-stream"
          ? "Chrome’s tab audio track ended before recording could start."
          : "The recorder stopped responding while opening the tab audio stream.");
        console.warn("[JotDown] Tab audio connection failed:", error);
        return { status: "error", error };
      }

      await chrome.storage.local.set({ audioFallbackActive: true, lastSyncAt: Date.now() });
      if (typeof targetTabId === "number" && chrome.action?.setBadgeText) {
        chrome.action.setBadgeBackgroundColor({ tabId: targetTabId, color: "#dc2626" }).catch(() => {});
        chrome.action.setBadgeText({ tabId: targetTabId, text: "REC" }).catch(() => {});
      }
      JotDownDB.broadcastSync("audio-fallback-started");
      return { status: "active" };
    })
      .then(sendResponse)
      .catch((error) => sendResponse({ status: "error", error: String(error) }));
    return { matched: true, async: true };
  }

  if (message.action === "STOP_AUDIO_FALLBACK") {
    stopOffscreenDocument()
      .then(() => sendResponse({ status: "stopped" }))
      .catch(() => sendResponse({ status: "error" }));
    return { matched: true, async: true };
  }

  if (message.action === "OPEN_DASHBOARD") {
    const afterCapture = Boolean(message.afterCapture);
    const getTargetLectureId = async () => {
      if (message.lectureId) return message.lectureId;
      if (!afterCapture) return null;
      const stored = await chrome.storage.local.get(["lastCompletedLectureId", "activeLectureId"]);
      return stored.lastCompletedLectureId || stored.activeLectureId || null;
    };

    getTargetLectureId()
      .then((lid) => openOrFocusDashboard(afterCapture, lid))
      .then(() => sendResponse({ status: "dashboard_opened" }))
      .catch(() => sendResponse({ status: "error" }));
    return { matched: true, async: true };
  }

  return { matched: false, async: false };
}
