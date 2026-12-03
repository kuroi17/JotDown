// JotDown Extension - Background Service Worker (Manifest V3)
importScripts(
  "db.js",
  "background/caption-utils.js",
  "background/offscreen-audio.js",
  "background/whisper-handlers.js",
);

chrome.runtime.onInstalled.addListener(() => {
  chrome.storage.local.get(Object.keys(DEFAULT_STATE), (existing) => {
    chrome.storage.local.set({
      ...DEFAULT_STATE,
      ...existing,
      whisperMode: "auto",
      captureWhisperMode: null,
      isCapturing: false,
      isPaused: false,
      capturingTabId: null,
      capturedMeetRoomCode: "",
      activeLectureId: null,
      activeSlideId: null,
    });
  });
});

function isEmptySetupSlide(slide, bookmarkedSlideIds) {
  if (!slide || !slide.isSetupPlaceholder) return false;
  const hasCaptions =
    Array.isArray(slide.transcript) && slide.transcript.length > 0;
  const hasQuickNotes = getSlideQuickNotes(slide).length > 0;
  const hasPersonal = Boolean(slide.personal && slide.personal.trim());
  const hasBookmark = Boolean(
    bookmarkedSlideIds && bookmarkedSlideIds.has(slide.id),
  );
  return !hasCaptions && !hasQuickNotes && !hasPersonal && !hasBookmark;
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.action === "START_CAPTURE_FROM_POPUP") {
    const popupUrl = chrome.runtime.getURL("popup.html");
    if (
      !sender.url ||
      !sender.url.startsWith(popupUrl) ||
      message.permissionConfirmed !== true ||
      !Number.isInteger(message.tabId)
    ) {
      sendResponse({ status: "permission_required" });
      return false;
    }
    if (captureStartPending) {
      sendResponse({ status: "busy" });
      return false;
    }
    captureStartPending = true;
    startCaptureFromPopup(
      message.tabId,
      message.subject,
      message.confirmedTitle,
      getCaptureWhisperOverride(message.captureWhisperMode),
    )
      .then(sendResponse)
      .finally(() => {
        captureStartPending = false;
      });
    return true;
  }

  if (
    message.action === "REQUEST_STOP_CAPTURE" &&
    sender.url === chrome.runtime.getURL("popup.html")
  ) {
    showCaptureStopConfirmation(message.lectureId)
      .then(sendResponse)
      .catch(() => sendResponse({ status: "error" }));
    return true;
  }

  if (
    message.action === "CHECK_CAPTURE_SUBJECT" &&
    (sender.url === chrome.runtime.getURL("popup.html") ||
      extractMeetRoomCodeFromUrl(sender.url))
  ) {
    const subject =
      typeof message.subject === "string" ? message.subject.trim() : "";
    findCaptureTitleConflict(subject)
      .then((conflict) => sendResponse(conflict || { status: "available" }))
      .catch(() => sendResponse({ status: "error" }));
    return true;
  }

  if (
    message.action === "UPDATE_ACTIVE_CAPTURE_SUBJECT" &&
    sender.url === chrome.runtime.getURL("popup.html")
  ) {
    const { lectureId } = message;
    const subject =
      typeof message.subject === "string" ? message.subject.trim() : null;
    enqueueDbWrite(async () => {
      const state = await chrome.storage.local.get([
        "isCapturing",
        "activeLectureId",
        "subject",
      ]);
      if (
        subject === null ||
        !lectureId ||
        !state.isCapturing ||
        lectureId !== state.activeLectureId
      )
        return { status: "ignored" };
      const lecture = await JotDownDB.getLecture(lectureId);
      if (!lecture) return { status: "not-found" };

      const title = cleanLectureTitle("", subject);
      if (subject) {
        const conflict = await findCaptureTitleConflict(
          title,
          message.confirmedTitle,
          lectureId,
        );
        if (conflict) return conflict;
      }
      lecture.title = title;
      lecture.subjectId = inferSubjectId(subject);
      await JotDownDB.putLecture(lecture, { uniqueTitle: !subject });
      await chrome.storage.local.set({ subject });
      JotDownDB.broadcastSync("lecture-subject-updated");
      return { status: "saved" };
    })
      .then(sendResponse)
      .catch(() => sendResponse({ status: "error" }));
    return true;
  }

  if (message.action === "OPEN_POPUP_FROM_MEET") {
    const targetTabId = sender.tab?.id;
    (async () => {
      try {
        if (chrome.action?.openPopup) {
          const opts = sender.tab?.windowId
            ? { windowId: sender.tab.windowId }
            : undefined;
          await chrome.action.openPopup(opts);
          sendResponse({ opened: true });
          return;
        }
      } catch {
        // Chrome may reject openPopup if window lacks focus or policy restricts it
      }
      if (typeof targetTabId === "number" && chrome.action?.setBadgeText) {
        chrome.action
          .setBadgeBackgroundColor({ tabId: targetTabId, color: "#6d28d9" })
          .catch(() => {});
        chrome.action
          .setBadgeText({ tabId: targetTabId, text: "!" })
          .catch(() => {});
      }
      sendResponse({ opened: false });
    })();
    return true;
  }

  if (message.action === "MEET_CALL_STATUS") {
    const tabId = sender.tab?.id;
    if (typeof tabId === "number" && chrome.action?.setBadgeText) {
      if (message.state === "prompt") {
        chrome.action
          .setBadgeBackgroundColor({ tabId, color: "#6d28d9" })
          .catch(() => {});
        chrome.action.setBadgeText({ tabId, text: "!" }).catch(() => {});
        chrome.action
          .setTitle({
            tabId,
            title: "JotDown — Click to capture this Google Meet lecture",
          })
          .catch(() => {});
      } else if (message.state === "capturing") {
        chrome.action
          .setBadgeBackgroundColor({ tabId, color: "#dc2626" })
          .catch(() => {});
        chrome.action.setBadgeText({ tabId, text: "REC" }).catch(() => {});
        chrome.action
          .setTitle({ tabId, title: "JotDown — Recording lecture" })
          .catch(() => {});
      } else {
        chrome.action.setBadgeText({ tabId, text: "" }).catch(() => {});
        chrome.action
          .setTitle({ tabId, title: "JotDown Lecture Capture" })
          .catch(() => {});
      }
    }
    sendResponse({ status: "ok" });
    return false;
  }

  if (message.action === "GET_TAB_ID") {
    sendResponse({ tabId: sender.tab?.id ?? null });
    return false;
  }

  if (message.action === "START_CAPTURE_SESSION") {
    const tabId = sender.tab?.id ?? null;
    const subject =
      typeof message.subject === "string" ? message.subject.trim() : "";
    const lectureId = `lecture-live-${Date.now()}`;
    const today = new Date().toISOString().slice(0, 10);
    const newLecture = {
      id: lectureId,
      subjectId: inferSubjectId(subject),
      folderId: null, // Unfiled -> My Library > Recordings
      title: cleanLectureTitle(message.tabTitle || sender.tab?.title, subject),
      instructor: "Google Meet",
      date: today,
      duration: "00:00",
      slideCount: 0,
      slides: [],
    };

    enqueueDbWrite(async () => {
      const startTime = Date.now();
      const storedPrefs = await chrome.storage.local.get([
        "whisperMode",
        "aiModel",
        "isCapturing",
      ]);
      if (storedPrefs.isCapturing) return { status: "busy" };
      const conflict = await findCaptureTitleConflict(
        subject,
        message.confirmedTitle,
      );
      if (conflict) return conflict;
      const captureWhisperMode = getCaptureWhisperOverride(message.captureWhisperMode);
      const whisperMode = captureWhisperMode ?? storedPrefs.whisperMode ?? DEFAULT_STATE.whisperMode;
      const aiModel = storedPrefs.aiModel || "Qwen2.5-0.5B-Instruct";

      const title = await JotDownDB.putLecture(newLecture, { uniqueTitle: !subject });
      toggleMeetBackgroundKeepAlive(tabId, true);
      if (typeof tabId === "number" && chrome.action?.setBadgeText) {
        chrome.action
          .setBadgeBackgroundColor({ tabId, color: "#dc2626" })
          .catch(() => {});
        chrome.action.setBadgeText({ tabId, text: "REC" }).catch(() => {});
        chrome.action
          .setTitle({ tabId, title: "JotDown — Recording lecture" })
          .catch(() => {});
      }
      await chrome.storage.local.set({
        isCapturing: true,
        isPaused: false,
        capturingTabId: tabId,
        capturedMeetRoomCode:
          message.meetRoomCode ||
          extractMeetRoomCodeFromUrl(sender.tab?.url) ||
          "",
        activeLectureId: lectureId,
        activeSlideId: null,
        slideCount: 0,
        wordCount: 0,
        subject,
        captureWhisperMode: whisperMode,
        startTime,
        capturePausedAt: null,
        capturePausedMs: 0,
        captureEpoch: 0,
      });

      // Attach primed audio stream, or attempt to prime cleanly when capture started from the centered Meet modal
      let audioAttached = false;
      if (whisperMode !== "off") {
        let primed =
          (await hasOffscreenDocument()) &&
          (await chrome.storage.local.get("audioFallbackActive"))
            .audioFallbackActive;
        if (!primed && typeof tabId === "number") {
          primed = await primeCaptureAudio(tabId, whisperMode).catch(
            () => false,
          );
        }
        if (primed) {
          const attached = await sendOffscreenMessage({
            action: "OFFSCREEN_ATTACH_SESSION",
            lectureId,
            lectureTitle: title,
            activeSlideId: null,
            captureEpoch: 0,
            whisperMode,
            aiModel,
          }).catch(() => null);
          audioAttached = Boolean(attached?.ok);
        }
      }

      JotDownDB.broadcastSync("session-started");
      return {
        status: "started",
        tabId,
        lectureId,
        startTime,
        whisperMode,
        audioFallbackActive: audioAttached,
      };
    })
      .then((res) => sendResponse(res))
      .catch((err) => sendResponse({ status: "error", error: String(err) }));
    return true;
  }

  if (message.action === "CAPTURE_VISIBLE_TAB") {
    const tab = sender.tab;
    if (!tab || !tab.active || tab.windowId === undefined) {
      sendResponse({ dataUrl: null, reason: "tab-not-active" });
      return false;
    }
    chrome.tabs.captureVisibleTab(
      tab.windowId,
      { format: "jpeg", quality: 75 },
      (dataUrl) => {
        if (chrome.runtime.lastError || !dataUrl) {
          sendResponse({
            dataUrl: null,
            reason: chrome.runtime.lastError?.message || "failed",
          });
          return;
        }
        sendResponse({ dataUrl });
      },
    );
    return true;
  }

  if (message.action === "IS_CAPTURE_POPUP_OPEN") {
    if (!chrome.runtime.getContexts) {
      sendResponse({ open: false });
      return false;
    }
    chrome.runtime
      .getContexts({
        contextTypes: ["POPUP"],
        documentUrls: [chrome.runtime.getURL("popup.html")],
      })
      .then((contexts) => sendResponse({ open: contexts.length > 0 }))
      .catch(() => sendResponse({ open: false }));
    return true;
  }

  if (
    message.action === "GET_CAPTURE_PREVIEW" ||
    message.action === "GET_CAPTURE_SAVED_ENTRIES"
  ) {
    const tabId = sender.tab?.id;
    const { lectureId, index, kind } = message;
    (async () => {
      const state = await chrome.storage.local.get([
        "isCapturing",
        "activeLectureId",
        "capturingTabId",
      ]);
      if (
        tabId == null ||
        !state.isCapturing ||
        tabId !== state.capturingTabId ||
        lectureId !== state.activeLectureId
      ) {
        return { status: "inactive" };
      }

      const lecture = await JotDownDB.getLecture(lectureId);
      const slides = lecture?.slides || [];
      if (message.action === "GET_CAPTURE_SAVED_ENTRIES") {
        const slideNumbers = new Map(
          slides.map((slide) => [slide.id, slide.number]),
        );
        const entries =
          kind === "bookmark"
            ? (await JotDownDB.getLectureBookmarks(lectureId)).map(
                (bookmark) => ({
                  id: bookmark.id,
                  slideId: bookmark.slideId,
                  slideNumber: slideNumbers.get(bookmark.slideId),
                  time: bookmark.timestamp,
                  text: bookmark.note || "",
                }),
              )
            : slides.flatMap((slide) =>
                getSlideQuickNotes(slide).map((note) => ({
                  ...note,
                  slideId: slide.id,
                  slideNumber: slide.number,
                })),
              );
        entries.sort((a, b) => parseTimeToSec(b.time) - parseTimeToSec(a.time));
        return { status: "ok", entries };
      }
      const total = slides.length;
      const selected = Number.isInteger(index)
        ? Math.min(Math.max(index, 0), total - 1)
        : total - 1;
      const slide = slides[selected];
      const slideNumbers = slides.map(({ number }) => number);
      if (!slide) return { status: "ok", total, index: selected, slideNumbers };

      const transcript = (slide.transcript || []).filter((segment) => segment.correctedText || segment.text);
      const bookmarks = await JotDownDB.getLectureBookmarks(lectureId);
      const annotations = [
        ...getSlideQuickNotes(slide).map((note) => ({
          id: note.id,
          key: `note:${slide.id}:${note.id}`,
          kind: "note",
          timestamp: note.time,
          transcriptId: note.transcriptId,
          elapsedMs: note.elapsedMs,
          createdAt: note.createdAt,
          text: note.text || "",
          highlight: note.highlight,
        })),
        ...bookmarks
          .filter((bookmark) => bookmark.slideId === slide.id)
          .map((bookmark) => ({
            id: bookmark.id,
            key: `bookmark:${bookmark.id}`,
            kind: "bookmark",
            timestamp: bookmark.timestamp,
            transcriptId: bookmark.transcriptId,
            text: bookmark.note || "",
            elapsedMs: bookmark.elapsedMs,
            createdAt: bookmark.createdAt,
            highlight: bookmark.highlight,
          })),
      ];
      return {
        status: "ok",
        total,
        index: selected,
        slideNumbers,
        slide: {
          id: slide.id,
          number: slide.number,
          time: slide.time,
          imageDataUrl: slide.imageDataUrl,
          segments: transcript,
          annotations,
          polished:
            slide.polished !== slide.originalPolished ? slide.polished : "",
        },
      };
    })()
      .then(sendResponse)
      .catch(() => sendResponse({ status: "error" }));
    return true;
  }

  if (message.action === "SET_CAPTURE_PAUSED") {
    enqueueDbWrite(async () => {
      const state = await chrome.storage.local.get([
        "isCapturing", "isPaused", "activeLectureId", "capturingTabId",
        "captureEpoch", "capturePausedAt", "capturePausedMs", "startTime",
      ]);
      if (!state.isCapturing || state.activeLectureId !== message.lectureId ||
          sender.tab?.id !== state.capturingTabId) return { status: "inactive" };

      const update = {
        isPaused: Boolean(message.paused),
        captureEpoch: state.captureEpoch ?? 0,
        capturePausedAt: state.capturePausedAt ?? null,
        capturePausedMs: state.capturePausedMs ?? 0,
      };
      if (update.isPaused !== Boolean(state.isPaused)) {
        const at = Math.max(state.startTime ?? 0, Number.isFinite(message.at) ? message.at : Date.now());
        update.captureEpoch++;
        if (update.isPaused) update.capturePausedAt = at;
        else {
          update.capturePausedMs += Math.max(0, at - (update.capturePausedAt ?? at));
          update.capturePausedAt = null;
        }
        await chrome.storage.local.set(update);
      }
      return { status: "ok", ...update };
    }).then(async (result) => {
      if (result.status === "ok" && await hasOffscreenDocument().catch(() => false)) {
        await sendOffscreenMessage({
          action: "OFFSCREEN_SET_CAPTURE_PAUSED",
          lectureId: message.lectureId,
          isPaused: result.isPaused,
          captureEpoch: result.captureEpoch,
        });
      }
      sendResponse(result);
    }).catch(() => sendResponse({ status: "error" }));
    return true;
  }

  if (message.action === "CAPTURE_SLIDE") {
    const {
      lectureId,
      imageDataUrl,
      time,
      title,
      isPresentation = false,
      isSetupPlaceholder = false,
    } = message;
    if (!lectureId) {
      sendResponse({ status: "ignored" });
      return false;
    }

    enqueueDbWrite(async () => {
      const state = await chrome.storage.local.get(["isCapturing", "isPaused", "activeLectureId", "captureEpoch"]);
      if (!acceptsCaptureWrite(state, message)) return { status: "ignored" };
      const lecture = await JotDownDB.getLecture(lectureId);
      if (!lecture) return { status: "not-found" };
      const { activeLectureId } =
        await chrome.storage.local.get("activeLectureId");
      const isActiveLecture = activeLectureId === lectureId;

      const lectureBookmarks = await JotDownDB.getLectureBookmarks(lectureId).catch(
        () => [],
      );
      const bookmarkedSlideIds = new Set(
        lectureBookmarks.map((b) => b.slideId).filter(Boolean),
      );

      // If an early caption created a placeholder Slide 1 without an image, OR if a second 00:00 snapshot
      // races right after initial Slide 1 (before any captions arrived), OR if the first real presentation
      // slide arrives while only empty pre-presentation setup slide(s) exist, update Slide 1 in place.
      const firstSlide = lecture.slides[0];
      const onlyEmptySetupSlides =
        lecture.slides.length > 0 &&
        Boolean(isPresentation) &&
        lecture.slides.every((s) => isEmptySetupSlide(s, bookmarkedSlideIds));
      const isInitialDuplicateRace =
        lecture.slides.length === 1 &&
        firstSlide &&
        imageDataUrl &&
        (!firstSlide.imageDataUrl ||
          (parseTimeToSec(firstSlide.time) <= 2 &&
            parseTimeToSec(time) <= 2 &&
            (!firstSlide.transcript || firstSlide.transcript.length === 0)));

      if (onlyEmptySetupSlides || isInitialDuplicateRace) {
        if (onlyEmptySetupSlides && lecture.slides.length > 1) {
          lecture.slides = [firstSlide];
          lecture.slideCount = 1;
        }
        firstSlide.imageDataUrl = imageDataUrl;
        if (time) firstSlide.time = time;
        if (title) firstSlide.title = title;
        if (isPresentation) {
          delete firstSlide.isSetupPlaceholder;
        }
        await JotDownDB.putLecture(lecture);
        await chrome.storage.local.set({
          ...(isActiveLecture
            ? {
                slideCount: lecture.slides.length,
                activeSlideId: firstSlide.id,
              }
            : {}),
          lastSyncAt: Date.now(),
        });
        JotDownDB.broadcastSync("slide-captured");
        if (isActiveLecture) {
          chrome.runtime
            .sendMessage({
              action: "OFFSCREEN_UPDATE_SLIDE",
              slideId: firstSlide.id,
            })
            .catch(() => {});
        }
        return { status: "saved", slideId: firstSlide.id, slideNumber: 1 };
      }

      const slideNumber = lecture.slides.length + 1;
      const slideId = `${lectureId}-s${slideNumber}`;
      const placeholderPolished = `<p>Raw captions captured for Slide ${slideNumber}. Click <strong>Re-polish with Local AI</strong> to organize into structured notes.</p>`;

      const newSlide = {
        id: slideId,
        number: slideNumber,
        title: title || `Slide ${slideNumber}`,
        time: time || "00:00",
        kicker: "Live capture",
        points: [],
        transcript: [],
        polished: placeholderPolished,
        originalPolished: placeholderPolished,
        personal: "",
        theme: "violet",
        imageDataUrl: imageDataUrl || undefined,
        ...(isSetupPlaceholder ? { isSetupPlaceholder: true } : {}),
      };

      lecture.slides.push(newSlide);
      lecture.slideCount = lecture.slides.length;
      if (time && parseTimeToSec(time) >= parseTimeToSec(lecture.duration))
        lecture.duration = time;

      await JotDownDB.putLecture(lecture);
      await chrome.storage.local.set({
        ...(isActiveLecture
          ? { slideCount: lecture.slideCount, activeSlideId: slideId }
          : {}),
        lastSyncAt: Date.now(),
      });
      JotDownDB.broadcastSync("slide-captured");
      if (isActiveLecture)
        chrome.runtime
          .sendMessage({ action: "OFFSCREEN_UPDATE_SLIDE", slideId })
          .catch(() => {});
      return { status: "saved", slideId, slideNumber };
    })
      .then((res) => sendResponse(res))
      .catch((err) => sendResponse({ status: "error", error: String(err) }));
    return true;
  }

  if (message.action === "CAPTURE_CAPTION") {
    const { lectureId, slideId, segment } = message;
    if (!lectureId || !segment || !segment.text) {
      sendResponse({ status: "ignored" });
      return false;
    }

    enqueueDbWrite(async () => {
      const state = await chrome.storage.local.get(["isCapturing", "isPaused", "activeLectureId", "captureEpoch"]);
      if (!acceptsCaptureWrite(state, message)) return { status: "ignored" };
      const lecture = await JotDownDB.getLecture(lectureId);
      if (!lecture) return { status: "not-found" };

      // Ensure at least Slide 1 exists so no caption is ever dropped
      if (lecture.slides.length === 0) {
        const firstSlideId = `${lectureId}-s1`;
        const placeholder = `<p>Raw captions captured for Slide 1. Click <strong>Re-polish with Local AI</strong> to organize into structured notes.</p>`;
        lecture.slides.push({
          id: firstSlideId,
          number: 1,
          title: "Slide 1",
          time: segment.time || "00:00",
          kicker: "Live capture",
          points: [],
          transcript: [],
          polished: placeholder,
          originalPolished: placeholder,
          personal: "",
          theme: "violet",
        });
        lecture.slideCount = 1;
      }

      const targetIdx = slideId
        ? lecture.slides.findIndex((s) => s.id === slideId)
        : lecture.slides.length - 1;
      const resolvedIdx =
        targetIdx >= 0 ? targetIdx : lecture.slides.length - 1;
      const targetSlide = lecture.slides[resolvedIdx];
      const captionEvents = Array.isArray(segment.captionEvents) ? segment.captionEvents : undefined;

      const existingIdx = targetSlide.transcript.findIndex(
        (t) => t.id === segment.id,
      );
      if (existingIdx >= 0) {
        const existing = targetSlide.transcript[existingIdx];
        let nextText =
          typeof existing._splitOffset === "number" &&
          segment.text.length > existing._splitOffset
            ? segment.text
                .slice(existing._splitOffset)
                .replace(/^[\s.,;:!?–—-]+/, "")
                .trim() || existing.text
            : segment.text;
        // Protect against catastrophic overwrite while allowing normal Meet interim->final word refinements
        if (
          nextText.length < (existing.text || "").length * 0.5 &&
          !existing.text.endsWith(nextText)
        ) {
          nextText = existing.text;
        }
        targetSlide.transcript[existingIdx] = {
          ...existing,
          speaker: segment.speaker || existing.speaker,
          avatarUrl: segment.avatarUrl || existing.avatarUrl || null,
          text: nextText,
          captionEvents: captionEvents?.length && nextText === segment.text && existing._splitOffset === undefined
            ? captionEvents
            : nextText === existing.text ? existing.captionEvents : undefined,
          correctedText: nextText === existing.text ? existing.correctedText : undefined,
          captionCorrections: nextText === existing.text ? existing.captionCorrections : undefined,
        };
        if (nextText !== existing.text) targetSlide.whisperCompared = false;
      } else {
        targetSlide.whisperCompared = false;
        // Safety fallback: if a delayed multi-sentence caption batch arrived after intermediate slides
        // had 0 captions (e.g., browser background throttling), distribute sentences proportionally
        // across the empty slides + targetSlide using each slide's active duration.
        let firstEmptyIdx = resolvedIdx;
        while (
          firstEmptyIdx > 0 &&
          Array.isArray(lecture.slides[firstEmptyIdx - 1].transcript) &&
          lecture.slides[firstEmptyIdx - 1].transcript.length === 0
        ) {
          firstEmptyIdx--;
        }

        const sentences = splitCaptionSentences(segment.text);
        const spanSlides = lecture.slides.slice(firstEmptyIdx, resolvedIdx + 1);
        const shouldDistribute =
          !captionEvents?.length &&
          spanSlides.length >= 2 &&
          sentences.length >= 2 &&
          segment.text.length >= 120 &&
          targetSlide.transcript.length === 0;

        if (shouldDistribute) {
          const endSec = Math.max(
            parseTimeToSec(segment.time),
            parseTimeToSec(targetSlide.time) + 5,
          );
          const weights = spanSlides.map((s, idx) => {
            const startS = parseTimeToSec(s.time);
            const nextS =
              idx < spanSlides.length - 1
                ? parseTimeToSec(spanSlides[idx + 1].time)
                : endSec;
            return Math.max(4, nextS - startS);
          });
          const totalWeight =
            weights.reduce((a, b) => a + b, 0) || spanSlides.length;

          let cursor = 0;
          let distributedCharLen = 0;
          spanSlides.forEach((s, idx) => {
            const isLast = idx === spanSlides.length - 1;
            const remainingSlides = spanSlides.length - idx;
            const remainingSentences = sentences.length - cursor;
            if (remainingSentences <= 0) return;

            let take = isLast
              ? remainingSentences
              : Math.max(
                  1,
                  Math.round((weights[idx] / totalWeight) * sentences.length),
                );
            if (remainingSentences > remainingSlides) {
              take = Math.min(take, remainingSentences - (remainingSlides - 1));
            } else {
              take = 1;
            }

            const chunkText = sentences
              .slice(cursor, cursor + take)
              .join(" ")
              .trim();
            cursor += take;
            if (chunkText) {
              if (isLast) {
                s.transcript.push({
                  id: segment.id,
                  time: s.time || segment.time || "00:00",
                  speaker: segment.speaker || "Speaker",
                  avatarUrl: segment.avatarUrl || null,
                  text: chunkText,
                  _splitOffset: distributedCharLen,
                });
              } else {
                s.transcript.push({
                  id: `${segment.id}-p${idx + 1}`,
                  time: s.time || segment.time || "00:00",
                  speaker: segment.speaker || "Speaker",
                  avatarUrl: segment.avatarUrl || null,
                  text: chunkText,
                });
                distributedCharLen += chunkText.length + 1;
              }
            }
          });
        } else {
          // Deduplicate against recent segment if identical or extending text
          const lastSeg =
            targetSlide.transcript[targetSlide.transcript.length - 1];
          if (
            lastSeg &&
            (!captionEvents?.length && !lastSeg.captionEvents?.length) &&
            lastSeg.speaker === (segment.speaker || "Speaker") &&
            (lastSeg.text === segment.text ||
              lastSeg.text.endsWith(segment.text) ||
              segment.text.startsWith(lastSeg.text))
          ) {
            if (segment.text.length > lastSeg.text.length) {
              lastSeg.text = segment.text;
              delete lastSeg.correctedText;
              delete lastSeg.captionCorrections;
            }
            if (segment.avatarUrl && !lastSeg.avatarUrl) {
              lastSeg.avatarUrl = segment.avatarUrl;
            }
          } else {
            const segTime =
              captionEvents?.length || parseTimeToSec(segment.time) >= parseTimeToSec(targetSlide.time)
                ? segment.time || targetSlide.time || "00:00"
                : targetSlide.time || segment.time || "00:00";
            targetSlide.transcript.push({
              id: segment.id,
              time: segTime,
              speaker: segment.speaker || "Speaker",
              avatarUrl: segment.avatarUrl || null,
              text: segment.text,
              captionEvents,
            });
          }
        }
      }

      if (
        lecture.instructor === "Google Meet" &&
        segment.speaker &&
        segment.speaker !== "Speaker" &&
        segment.speaker.toLowerCase() !== "you"
      ) {
        lecture.instructor = segment.speaker;
      }

      if (
        segment.time &&
        parseTimeToSec(segment.time) >= parseTimeToSec(lecture.duration)
      ) {
        lecture.duration = segment.time;
      }
      const wordCount = countLectureWords(lecture);

      await JotDownDB.putLecture(lecture);
      const { activeLectureId } =
        await chrome.storage.local.get("activeLectureId");
      await chrome.storage.local.set({
        ...(activeLectureId === lectureId
          ? { wordCount, slideCount: lecture.slideCount }
          : {}),
        lastSyncAt: Date.now(),
      });
      JotDownDB.broadcastSync("caption-captured");
      return { status: "saved", wordCount };
    })
      .then((res) => sendResponse(res))
      .catch((err) => sendResponse({ status: "error", error: String(err) }));
    return true;
  }

  if (message.action === "UPDATE_SLIDE_FIELDS") {
    const { lectureId, slideId, fields } = message;
    if (!lectureId || !slideId || !fields) {
      sendResponse({ status: "ignored" });
      return false;
    }

    enqueueDbWrite(async () => {
      if (sender.url === chrome.runtime.getURL("offscreen.html")) {
        const state = await chrome.storage.local.get(["isCapturing", "isPaused", "activeLectureId", "captureEpoch"]);
        if (!acceptsCaptureWrite(state, message)) return { status: "ignored" };
      }
      const lecture = await JotDownDB.getLecture(lectureId);
      if (!lecture) return { status: "not-found" };
      const target = lecture.slides.find((s) => s.id === slideId);
      if (!target) return { status: "slide-not-found" };
      if (lecture.deleted && typeof fields.personal === "string") return { status: "not-found" };

      if (typeof fields.polished === "string")
        target.polished = fields.polished;
      if (typeof fields.personal === "string")
        target.personal = fields.personal;
      if (typeof fields.title === "string") target.title = fields.title;
      if (Array.isArray(fields.transcript))
        target.transcript = fields.transcript;

      await JotDownDB.putLecture(lecture);
      await chrome.storage.local.set({ lastSyncAt: Date.now() });
      JotDownDB.broadcastSync("slide-fields-updated");
      return { status: "saved" };
    })
      .then((res) => sendResponse(res))
      .catch((err) => sendResponse({ status: "error", error: String(err) }));
    return true;
  }

  if (message.action === "UPDATE_SLIDE_QUICK_NOTE") {
    const { lectureId, slideId, noteId, text, time, elapsedMs, create, remove, highlight, transcriptId } = message;
    if (
      !lectureId ||
      !slideId ||
      !noteId ||
      (!remove && (typeof text !== "string" || !text.trim()))
    ) {
      sendResponse({ status: "ignored" });
      return false;
    }

    enqueueDbWrite(async () => {
      const lecture = await JotDownDB.getLecture(lectureId);
      const slide = lecture?.slides.find((item) => item.id === slideId);
      if (!slide || (highlight && lecture.deleted)) return { status: "not-found" };

      const notes = [...getSlideQuickNotes(slide)];
      const index = notes.findIndex((note) => note.id === noteId);
      if (index < 0 && (!create || remove)) return { status: "not-found" };
      if (remove) notes.splice(index, 1);
      else if (index >= 0) notes[index] = { ...notes[index], text };
      else
        notes.unshift({
          id: noteId,
          text,
          time: typeof time === "string" ? time : "",
          elapsedMs: Number.isFinite(elapsedMs) && elapsedMs >= 0 ? elapsedMs : undefined,
          transcriptId: highlight ? transcriptId : findAnnotationTranscript(slide, time)?.id,
          ...(highlight ? { highlight } : {}),
          createdAt: Date.now(),
        });
      slide.quickNotes = notes;
      delete slide.quickNote;

      await JotDownDB.putLecture(lecture);
      const now = Date.now();
      await chrome.storage.local.set({ lastSyncAt: now, lastEntrySyncAt: now });
      JotDownDB.broadcastSync("slide-quick-notes-updated");
      return { status: remove ? "deleted" : "saved" };
    })
      .then(sendResponse)
      .catch(() => sendResponse({ status: "error" }));
    return true;
  }

  if (message.action === "DELETE_CAPTURE_BOOKMARK") {
    const { lectureId, slideId, bookmarkId } = message;
    enqueueDbWrite(async () => {
      if (
        !lectureId ||
        !slideId ||
        !bookmarkId ||
        !(await JotDownDB.deleteSlideBookmark(lectureId, slideId, bookmarkId))
      )
        return { status: "not-found" };
      const now = Date.now();
      await chrome.storage.local.set({ lastSyncAt: now, lastEntrySyncAt: now });
      JotDownDB.broadcastSync("bookmark-deleted");
      return { status: "deleted" };
    })
      .then(sendResponse)
      .catch(() => sendResponse({ status: "error" }));
    return true;
  }

  if (message.action === "CAPTURE_BOOKMARK") {
    const {
      lectureId,
      slideId,
      slideNumber,
      time,
      elapsedMs,
      note,
      bookmarkId,
      createIfMissing,
      highlight,
      transcriptId,
    } = message;
    if (!lectureId) {
      sendResponse({ status: "ignored" });
      return false;
    }

    enqueueDbWrite(async () => {
      const lecture = await JotDownDB.getLecture(lectureId);
      if (!lecture || lecture.deleted || lecture.slides.length === 0)
        return { status: "not-found" };

      const targetSlide = slideId
        ? lecture.slides.find((slide) => slide.id === slideId)
        : slideNumber
          ? lecture.slides.find((slide) => slide.number === slideNumber)
          : lecture.slides.at(-1);
      if (!targetSlide) return { status: "not-found" };

      const timestamp = typeof time === "string" ? time : "";
      const lastSeg = highlight ? undefined : findAnnotationTranscript(targetSlide, timestamp);
      const noteText = typeof note === "string" ? note : "";
      const bookmark = {
        id: bookmarkId || `b-${crypto.randomUUID()}`,
        lectureId: lecture.id,
        slideId: targetSlide.id,
        title: timestamp ? `${targetSlide.title} (${timestamp})` : targetSlide.title,
        timestamp,
        elapsedMs: Number.isFinite(elapsedMs) && elapsedMs >= 0 ? elapsedMs : undefined,
        excerpt: highlight?.text || lastSeg?.text || "Bookmarked during live lecture capture.",
        note: bookmarkId ? noteText : noteText.trim(),
        transcriptId: highlight ? transcriptId : lastSeg?.id,
        ...(highlight ? { highlight } : {}),
        slideNumber: targetSlide.number,
        source: "capture",
        createdAt: Date.now(),
      };

      const saved = await JotDownDB.saveBookmarkNote(
        bookmark,
        !bookmarkId || createIfMissing === true,
      );
      if (!saved) return { status: "not-found" };
      const now = Date.now();
      await chrome.storage.local.set({ lastSyncAt: now, lastEntrySyncAt: now });
      JotDownDB.broadcastSync("bookmark-captured");
      return { status: "saved", bookmarkId: saved.id, bookmark: saved };
    })
      .then((res) => sendResponse(res))
      .catch((err) => sendResponse({ status: "error", error: String(err) }));
    return true;
  }

  if (message.action === "STOP_CAPTURE_SESSION" || message.action === "DISCARD_CAPTURE_SESSION") {
    const { lectureId, duration } = message;
    if (!Number.isInteger(sender.tab?.id) || typeof lectureId !== "string" || !lectureId) {
      sendResponse({ status: "inactive" });
      return false;
    }
    finalizeCapture({
      tabId: sender.tab.id,
      lectureId,
      duration,
      discard: message.action === "DISCARD_CAPTURE_SESSION",
    })
      .then(sendResponse)
      .catch((err) => sendResponse({ status: "error", error: String(err) }));
    return true;
  }

  const delegated = handleWhisperAndAudioMessages(
    message,
    sender,
    sendResponse,
  );
  if (delegated.matched) {
    return delegated.async;
  }
});

async function finalizeCapture({
  tabId,
  lectureId,
  duration,
  nextRoom,
  openReview = true,
  discard = false,
}) {
  const result = await enqueueDbWrite(async () => {
    const state = await chrome.storage.local.get([
      "isCapturing",
      "capturingTabId",
      "activeLectureId",
      "capturedMeetRoomCode",
      "startTime",
      "capturePausedAt",
      "capturePausedMs",
    ]);
    // Recheck inside the write queue so only one exit can finalize the active lecture.
    if (
      !state.isCapturing ||
      state.capturingTabId !== tabId ||
      (lectureId && state.activeLectureId !== lectureId)
    )
      return { status: "inactive" };
    if (
      nextRoom !== undefined &&
      (!state.capturedMeetRoomCode || nextRoom === state.capturedMeetRoomCode)
    ) {
      return { status: "inactive" };
    }

    const finalId = state.activeLectureId;
    if (discard) await JotDownDB.discardCapture(finalId);
    await stopOffscreenDocument().catch((error) =>
      console.warn("Could not stop JotDown tab audio:", error),
    );
    toggleMeetBackgroundKeepAlive(tabId, false);
    if (chrome.action?.setBadgeText) {
      chrome.action.setBadgeText({ tabId, text: "" }).catch(() => {});
      chrome.action
        .setTitle({ tabId, title: "JotDown Lecture Capture" })
        .catch(() => {});
    }
    const lecture = !discard && finalId ? await JotDownDB.getLecture(finalId) : null;
    if (lecture) {
      // Trim only empty leading pre-presentation setup slides when real lecture slides follow.
      if (Array.isArray(lecture.slides) && lecture.slides.length > 1) {
        const lectureBookmarks = await JotDownDB.getLectureBookmarks(
          finalId,
        ).catch(() => []);
        const bookmarkedSlideIds = new Set(
          lectureBookmarks.map((b) => b.slideId).filter(Boolean),
        );
        let leadingEmptyCount = 0;
        while (
          leadingEmptyCount < lecture.slides.length - 1 &&
          isEmptySetupSlide(lecture.slides[leadingEmptyCount], bookmarkedSlideIds)
        ) {
          leadingEmptyCount++;
        }
        if (leadingEmptyCount > 0) {
          lecture.slides = lecture.slides.slice(leadingEmptyCount);
          lecture.slides.forEach((slide, idx) => {
            const nextNum = idx + 1;
            const prevDefaultTitle = `Slide ${slide.number}`;
            slide.number = nextNum;
            if (!slide.title || slide.title === prevDefaultTitle) {
              slide.title = `Slide ${nextNum}`;
            }
          });
        }
      }
      const elapsed =
        duration ||
        (state.startTime
          ? formatDurationFromStart(state.startTime + (state.capturePausedMs ?? 0), state.capturePausedAt ?? Date.now())
          : lecture.duration);
      if (parseTimeToSec(elapsed) >= parseTimeToSec(lecture.duration))
        lecture.duration = elapsed;
      lecture.slideCount = lecture.slides.length;
      await JotDownDB.putLecture(lecture);
    }

    await chrome.storage.local.set({
      isCapturing: false,
      isPaused: false,
      capturePausedAt: null,
      capturePausedMs: 0,
      captureEpoch: 0,
      capturingTabId: null,
      capturedMeetRoomCode: "",
      activeLectureId: null,
      activeSlideId: null,
      captureWhisperMode: null,
      audioFallbackActive: false,
      ...(discard ? {
        subject: "",
        startTime: null,
        slideCount: 0,
        wordCount: 0,
        lastDiscardedLectureId: finalId,
      } : {}),
      ...(lecture ? { lastCompletedLectureId: finalId } : {}),
    });
    if (discard) {
      JotDownDB.broadcastSync("session-discarded");
      return { status: "discarded" };
    }
    JotDownDB.broadcastSync("session-stopped");
    return { status: "stopped", lectureId: lecture ? finalId : null };
  });
  if (!openReview || result.status !== "stopped" || !result.lectureId) return result;
  const reviewOpened = await openOrFocusDashboard(true, result.lectureId).then(
    () => true,
    () => false,
  );
  return { ...result, reviewOpened };
}

chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (!changeInfo.url) return;
  finalizeCapture({
    tabId,
    nextRoom: extractMeetRoomCodeFromUrl(changeInfo.url),
  }).catch((error) =>
    console.warn("Could not finalize JotDown capture after navigation:", error),
  );
});

chrome.tabs.onRemoved.addListener((closedTabId) => {
  finalizeCapture({ tabId: closedTabId, openReview: false }).catch((error) =>
    console.warn(
      "Could not finalize JotDown capture after tab closure:",
      error,
    ),
  );
});
