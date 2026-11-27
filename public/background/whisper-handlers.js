// JotDown Background Module — Whisper verification, slide audio, and playback/dashboard message handlers

function handleWhisperAndAudioMessages(message, sender, sendResponse) {
  if (message.action === "OFFSCREEN_STATUS_UPDATE") {
    chrome.storage.local
      .set({
        audioFallbackActive: Boolean(message.audioFallbackActive),
        liveWhisperActive: Boolean(message.liveWhisperActive),
        whisperDevice: message.whisperDevice || "wasm",
        lastSyncAt: Date.now(),
      })
      .then(() => {
        JotDownDB.broadcastSync("whisper-status");
        sendResponse({ status: "ok" });
      })
      .catch(() => sendResponse({ status: "error" }));
    return { matched: true, async: true };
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
      const resp = await fetch(dataUrl);
      const blob = await resp.blob();
      if (!blob || blob.size === 0) return { status: "empty" };
      const resolvedMime = mimeType || blob.type || "audio/webm";
      const resolvedDur = Number(durationSec) || 0;
      await JotDownDB.saveSlideAudioBlob(slideId, lectureId, blob, resolvedMime, resolvedDur);
      const st = await chrome.storage.local.get(["whisperMode", "aiModel", "isCapturing", "activeLectureId"]);
      await chrome.storage.local.set({ lastSyncAt: Date.now() });
      JotDownDB.broadcastSync("slide-audio-saved");

      // Feed Workflow 1 slide audio into the exact same real-time sequential Whisper + AI Polish queue as Workflow 2
      const whisperMode = st.whisperMode || "auto";
      if (whisperMode !== "off" && whisperMode !== "post" && resolvedDur >= 2) {
        const lecture = await JotDownDB.getLecture(lectureId).catch(() => null);
        await ensureOffscreenDocument().catch(() => {});
        sendOffscreenMessage({
          action: "OFFSCREEN_ENQUEUE_SAVED_SLIDE",
          lectureId,
          slideId,
          durationSec: resolvedDur,
          whisperMode,
          aiModel: st.aiModel || "Qwen2.5-0.5B-Instruct",
          lectureTitle: lecture?.title || "",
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
      const cleanedWhisper = text.replace(/\s+/g, " ").trim();
      if (isWhisperHallucination(cleanedWhisper)) {
        return { status: "ignored-hallucination" };
      }

      const lecture = await JotDownDB.getLecture(lectureId);
      if (!lecture || lecture.slides.length === 0) return { status: "not-found" };

      const targetSlide = lecture.slides.find((s) => s.id === slideId);
      if (!targetSlide) return { status: "slide-not-found" };

      const existingSegs = Array.isArray(targetSlide.transcript) ? targetSlide.transcript : [];
      // Additive, non-destructive merge: NEVER delete or replace raw Google Meet caption segments!
      const rawMeetSegs = existingSegs.filter(
        (s) => s.source !== "whisper-verified" && s.source !== "whisper-fallback",
      );
      const meetWords = normalizeCaptionWords(rawMeetSegs.map((s) => s.text || "").join(" "));
      const whisperWords = normalizeCaptionWords(cleanedWhisper);

      if (rawMeetSegs.length > 0) {
        if (meetWords.length >= 8 && whisperWords.length < 4) {
          return { status: "ignored-too-short" };
        }
        if (meetWords.join(" ") === whisperWords.join(" ")) {
          return { status: "unchanged" };
        }
      }

      const namedSeg = existingSegs.find(
        (s) =>
          s.speaker &&
          s.speaker !== "Speaker" &&
          s.speaker !== "Speaker (Audio)" &&
          s.speaker !== "Speaker (Whisper)",
      );
      const speaker =
        namedSeg?.speaker ||
        (lecture.instructor && lecture.instructor !== "Google Meet" ? lecture.instructor : "Speaker");
      const avatarUrl = namedSeg?.avatarUrl || null;
      const segTime = rawMeetSegs[0]?.time || existingSegs[0]?.time || targetSlide.time || "00:00";

      const whisperSeg = {
        id: `whisper-slide-${slideId}-${Date.now()}`,
        time: segTime,
        speaker,
        avatarUrl,
        text: cleanedWhisper,
        source: "whisper-verified",
      };

      targetSlide.transcript = [...rawMeetSegs, whisperSeg];

      const wordCount = countLectureWords(lecture);
      await JotDownDB.putLecture(lecture);
      await chrome.storage.local.set({
        wordCount,
        slideCount: lecture.slideCount,
        lastSyncAt: Date.now(),
      });
      JotDownDB.broadcastSync("whisper-slide-verified");
      return {
        status: "saved",
        wordCount,
        slideNumber: targetSlide.number,
        slideTitle: targetSlide.title,
        lectureTitle: lecture.title,
        rawTranscript: targetSlide.transcript.map((s) => `(${s.time}) ${s.text}`).join("\n"),
      };
    })
      .then((res) => sendResponse(res))
      .catch((err) => sendResponse({ status: "error", error: String(err) }));
    return { matched: true, async: true };
  }

  if (message.action === "CHECK_WINDOW_CAPTION_QUALITY") {
    const { lectureId, slideId, windowStartSec, windowEndSec } = message;
    if (!lectureId) {
      sendResponse({ needsWhisper: false });
      return { matched: true, async: false };
    }

    JotDownDB.getLecture(lectureId)
      .then((lecture) => {
        if (!lecture || !Array.isArray(lecture.slides) || lecture.slides.length === 0) {
          sendResponse({ needsWhisper: false });
          return;
        }
        const targetSlide =
          (slideId && lecture.slides.find((s) => s.id === slideId)) ||
          lecture.slides[lecture.slides.length - 1];
        if (!targetSlide) {
          sendResponse({ needsWhisper: false });
          return;
        }

        const segs = Array.isArray(targetSlide.transcript) ? targetSlide.transcript : [];
        const windowSegs = segs.filter((seg) => {
          if (seg.source === "whisper-verified" || seg.source === "whisper-fallback") return false;
          const t = parseTimeToSec(seg.time);
          return t >= windowStartSec - 5 && t <= windowEndSec + 5;
        });

        // Also inspect the tail of the latest active Meet segment if it spans across this window
        let windowText = windowSegs.map((s) => s.text).join(" ").trim();
        if (!windowText && segs.length > 0) {
          const latest = segs[segs.length - 1];
          const latestT = parseTimeToSec(latest.time);
          if (
            latest.source !== "whisper-verified" &&
            latest.source !== "whisper-fallback" &&
            latestT <= windowEndSec + 4 &&
            (latest.text || "").length >= 25
          ) {
            const tailWords = (latest.text || "").trim().split(/\s+/).slice(-30);
            windowText = tailWords.join(" ");
          }
        }

        if (!windowText || windowText.split(/\s+/).filter(Boolean).length < 2) {
          sendResponse({
            needsWhisper: true,
            reason: "captions-missing",
            resolvedSlideId: targetSlide.id,
          });
          return;
        }

        const quality = evaluateCaptionQuality(windowText);
        sendResponse({
          needsWhisper: quality.isGibberish,
          reason: quality.reason,
          score: quality.score,
          resolvedSlideId: targetSlide.id,
        });
      })
      .catch(() => sendResponse({ needsWhisper: false }));
    return { matched: true, async: true };
  }

  if (message.action === "APPLY_WHISPER_TRANSCRIPT") {
    const { lectureId, slideId, windowStartSec, windowEndSec, time, text, reason } = message;
    if (!lectureId || !text || !text.trim()) {
      sendResponse({ status: "ignored" });
      return { matched: true, async: false };
    }

    enqueueDbWrite(async () => {
      const cleanedWhisper = text.replace(/\s+/g, " ").trim();
      if (isWhisperHallucination(cleanedWhisper)) {
        return { status: "ignored-hallucination" };
      }

      const lecture = await JotDownDB.getLecture(lectureId);
      if (!lecture || lecture.slides.length === 0) return { status: "not-found" };

      const targetSlide =
        (slideId && lecture.slides.find((s) => s.id === slideId)) ||
        lecture.slides[lecture.slides.length - 1];
      if (!targetSlide) return { status: "slide-not-found" };

      const segs = targetSlide.transcript || [];
      const whisperNorm = normalizeCaptionWords(cleanedWhisper).join(" ");
      if (segs.some((s) => normalizeCaptionWords(s.text || "").join(" ") === whisperNorm)) {
        return { status: "unchanged" };
      }

      // Find Meet segment(s) inside this audio window ONLY to inherit speaker name & avatar — NEVER overwrite Meet captions!
      const matchingIndices = [];
      for (let i = 0; i < segs.length; i++) {
        const s = segs[i];
        if (s.source === "whisper-verified" || s.source === "whisper-fallback") continue;
        const t = parseTimeToSec(s.time);
        if (t >= windowStartSec - 5 && t <= windowEndSec + 5) {
          matchingIndices.push(i);
        }
      }

      if (matchingIndices.length > 0 && reason !== "captions-missing") {
        const primary = segs[matchingIndices[matchingIndices.length - 1]];
        segs.push({
          id: `whisper-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
          time: time || primary.time || targetSlide.time || "00:00",
          speaker: primary.speaker || "Speaker",
          avatarUrl: primary.avatarUrl || null,
          text: cleanedWhisper,
          source: "whisper-verified",
        });
      } else {
        const lastKnown = [...segs].reverse().find((s) => s.speaker && s.speaker !== "Speaker");
        const segTime =
          parseTimeToSec(time) >= parseTimeToSec(targetSlide.time)
            ? time || targetSlide.time || "00:00"
            : targetSlide.time || time || "00:00";
        segs.push({
          id: `whisper-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
          time: segTime,
          speaker: lastKnown?.speaker || "Speaker (Audio)",
          avatarUrl: lastKnown?.avatarUrl || null,
          text: cleanedWhisper,
          source: reason === "captions-missing" ? "whisper-fallback" : "whisper-verified",
        });
      }

      targetSlide.transcript = segs;
      const wordCount = countLectureWords(lecture);
      await JotDownDB.putLecture(lecture);
      await chrome.storage.local.set({
        wordCount,
        slideCount: lecture.slideCount,
        lastSyncAt: Date.now(),
      });
      JotDownDB.broadcastSync("whisper-verified");
      return { status: "saved", wordCount };
    })
      .then((res) => sendResponse(res))
      .catch((err) => sendResponse({ status: "error", error: String(err) }));
    return { matched: true, async: true };
  }

  if (message.action === "START_AUDIO_FALLBACK") {
    chrome.storage.local.get(
      [
        "isCapturing",
        "capturingTabId",
        "activeLectureId",
        "activeSlideId",
        "startTime",
        "whisperMode",
        "aiModel",
        "audioFallbackActive",
      ],
      async (st) => {
        const targetTabId = message.tabId || st.capturingTabId || sender.tab?.id;
        if (!targetTabId || !st.activeLectureId) {
          sendResponse({ status: "error", error: "No active capture session or tab found" });
          return;
        }
        if (st.audioFallbackActive && (await hasOffscreenDocument())) {
          sendResponse({ status: "active" });
          return;
        }

        const resolvedMode = message.whisperMode || st.whisperMode || "auto";
        const lecture = await JotDownDB.getLecture(st.activeLectureId).catch(() => null);

        try {
          chrome.tabCapture.getMediaStreamId({ targetTabId }, async (streamId) => {
            if (chrome.runtime.lastError || !streamId) {
              const err = chrome.runtime.lastError?.message || "Failed to acquire media stream ID";
              console.warn("[Background] tabCapture.getMediaStreamId error:", err);
              sendResponse({ status: "error", error: err });
              return;
            }

            await ensureOffscreenDocument();
            const res = await sendOffscreenMessage(
              {
                action: "OFFSCREEN_START_CAPTURE",
                streamId,
                lectureId: st.activeLectureId,
                lectureTitle: lecture?.title || "",
                activeSlideId: st.activeSlideId,
                startTime: st.startTime,
                whisperMode: resolvedMode,
                aiModel: st.aiModel || "Qwen2.5-0.5B-Instruct",
              },
              5,
            );

            await chrome.storage.local.set({
              audioFallbackActive: true,
              liveWhisperActive: Boolean(res?.liveWhisperEnabled),
              whisperDevice: res?.device || "wasm",
              lastSyncAt: Date.now(),
            });
            if (typeof targetTabId === "number" && chrome.action?.setBadgeText) {
              chrome.action.setBadgeBackgroundColor({ tabId: targetTabId, color: "#dc2626" }).catch(() => {});
              chrome.action.setBadgeText({ tabId: targetTabId, text: "REC" }).catch(() => {});
            }
            JotDownDB.broadcastSync("audio-fallback-started");
            sendResponse({ status: "active" });
          });
        } catch (err) {
          console.error("[Background] startAudioFallback failed:", err);
          sendResponse({ status: "error", error: String(err) });
        }
      },
    );
    return { matched: true, async: true };
  }

  if (message.action === "STOP_AUDIO_FALLBACK") {
    stopOffscreenDocument().then(() => sendResponse({ status: "stopped" }));
    return { matched: true, async: true };
  }

  if (message.action === "PAUSE_CAPTURE") {
    chrome.runtime.sendMessage({ action: "OFFSCREEN_PAUSE" }).catch(() => {});
    sendResponse({ status: "paused" });
    return { matched: true, async: false };
  }

  if (message.action === "RESUME_CAPTURE") {
    chrome.runtime.sendMessage({ action: "OFFSCREEN_RESUME" }).catch(() => {});
    sendResponse({ status: "resumed" });
    return { matched: true, async: false };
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
