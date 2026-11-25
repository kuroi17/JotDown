// JotDown Extension - Background Service Worker (Manifest V3)
importScripts("db.js");

const DEFAULT_STATE = {
  isCapturing: false,
  isPaused: false,
  capturingTabId: null,
  activeLectureId: null,
  activeSlideId: null,
  lastCompletedLectureId: null,
  slideCount: 0,
  wordCount: 0,
  subject: "Computer science",
  audioFallbackActive: false,
};

async function hasOffscreenDocument() {
  if ("offscreen" in chrome && typeof chrome.offscreen?.hasDocument === "function") {
    return await chrome.offscreen.hasDocument();
  }
  if ("clients" in self && typeof clients.matchAll === "function") {
    const matched = await clients.matchAll();
    return matched.some((c) => c.url.includes("offscreen.html"));
  }
  return false;
}

async function ensureOffscreenDocument() {
  if (await hasOffscreenDocument()) return;
  if (!chrome.offscreen?.createDocument) return;

  await chrome.offscreen.createDocument({
    url: "offscreen.html",
    reasons: [
      chrome.offscreen.Reason?.USER_MEDIA || "USER_MEDIA",
      chrome.offscreen.Reason?.AUDIO_PLAYBACK || "AUDIO_PLAYBACK",
    ],
    justification: "Transcribe lecture tab audio locally via Whisper fallback when live captions are absent",
  });
}

async function stopOffscreenDocument() {
  try {
    chrome.runtime.sendMessage({ action: "OFFSCREEN_STOP" }).catch(() => {});
  } catch {}
  if (await hasOffscreenDocument()) {
    try {
      await chrome.offscreen.closeDocument();
    } catch {}
  }
  await chrome.storage.local.set({ audioFallbackActive: false });
  JotDownDB.broadcastSync("audio-fallback-stopped");
}

// Sequential IndexedDB write queue to prevent read-modify-write races
let writeQueue = Promise.resolve();
function enqueueDbWrite(task) {
  const next = writeQueue.then(task, task);
  writeQueue = next.catch(() => {});
  return next;
}

function cleanLectureTitle(rawTitle, subject) {
  const cleaned = (rawTitle || "")
    .replace(/^Meet\s*[-–—]\s*/i, "")
    .replace(/\s*[-–—]\s*Google Meet$/i, "")
    .replace(/\s*[-–—]\s*Google Slides$/i, "")
    .trim();
  if (cleaned && cleaned.toLowerCase() !== "google meet" && !/^[a-z]{3}-[a-z]{4}-[a-z]{3}$/i.test(cleaned)) {
    return cleaned;
  }
  const label = (subject || "").trim();
  return label ? `${label} Lecture` : "Live Lecture Capture";
}

function inferSubjectId(subject) {
  const s = (subject || "").toLowerCase();
  if (s.includes("hci") || s.includes("321") || s.includes("usability") || s.includes("human")) {
    return "it321";
  }
  if (s.includes("db") || s.includes("311") || s.includes("sql") || s.includes("database")) {
    return "cs311";
  }
  return "it314";
}

function parseTimeToSec(timeStr) {
  if (!timeStr || typeof timeStr !== "string") return 0;
  const parts = timeStr.split(":").map((n) => Number(n) || 0);
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return parts[0] || 0;
}

function splitCaptionSentences(text) {
  const cleaned = (text || "").replace(/\s+/g, " ").trim();
  if (!cleaned) return [];
  const parts = cleaned.split(/(?<=[.!?])\s+/).filter(Boolean);
  return parts.length > 1 ? parts : [cleaned];
}

function toggleMeetBackgroundKeepAlive(tabId, enabled) {
  if (!tabId || !chrome.scripting?.executeScript) return;
  chrome.scripting
    .executeScript({
      target: { tabId },
      world: "MAIN",
      args: [Boolean(enabled)],
      func: (isActive) => {
        window.__JOTDOWN_KEEPALIVE__ = isActive;
        if (window.__JOTDOWN_RAF_PATCHED__) return;
        window.__JOTDOWN_RAF_PATCHED__ = true;
        const origRAF = window.requestAnimationFrame.bind(window);
        const origCAF = window.cancelAnimationFrame.bind(window);
        const timerIds = new Map();
        let fakeId = 900000000;

        window.requestAnimationFrame = function (cb) {
          if (window.__JOTDOWN_KEEPALIVE__ && document.hidden) {
            const id = ++fakeId;
            const tid = window.setTimeout(() => {
              timerIds.delete(id);
              try {
                cb(performance.now());
              } catch {}
            }, 60);
            timerIds.set(id, tid);
            return id;
          }
          return origRAF(cb);
        };

        window.cancelAnimationFrame = function (id) {
          if (timerIds.has(id)) {
            window.clearTimeout(timerIds.get(id));
            timerIds.delete(id);
            return;
          }
          return origCAF(id);
        };
      },
    })
    .catch(() => {});
}

function countLectureWords(lecture) {
  if (!lecture || !Array.isArray(lecture.slides)) return 0;
  let total = 0;
  for (const slide of lecture.slides) {
    if (!Array.isArray(slide.transcript)) continue;
    for (const seg of slide.transcript) {
      const words = (seg.text || "").trim().split(/\s+/).filter(Boolean);
      total += words.length;
    }
  }
  return total;
}

chrome.runtime.onInstalled.addListener(() => {
  chrome.storage.local.get(Object.keys(DEFAULT_STATE), (existing) => {
    chrome.storage.local.set({
      ...DEFAULT_STATE,
      ...existing,
      isCapturing: false,
      isPaused: false,
      capturingTabId: null,
      activeLectureId: null,
      activeSlideId: null,
    });
  });
});

async function openOrFocusDashboard(afterCapture = false, lectureId = null) {
  const baseUrl = chrome.runtime.getURL("index.html");
  let targetUrl = baseUrl;
  if (afterCapture) {
    const params = new URLSearchParams({ captured: "1" });
    if (lectureId) params.set("lectureId", lectureId);
    targetUrl = `${baseUrl}?${params.toString()}`;
  }

  const tabs = await chrome.tabs.query({});
  const existing = tabs.find((tab) => tab.url && tab.url.startsWith(baseUrl));

  if (existing && existing.id !== undefined) {
    // Keep existing dashboard tab alive (no URL reload!) so the Local AI Web Worker stays hot in GPU memory
    await chrome.tabs.update(existing.id, { active: true });
    if (existing.windowId !== undefined) {
      await chrome.windows.update(existing.windowId, { focused: true });
    }
    if (afterCapture) {
      chrome.tabs
        .sendMessage(existing.id, { action: "OPEN_CAPTURED_LECTURE", lectureId })
        .catch(() => {});
    }
    return;
  }

  await chrome.tabs.create({ url: targetUrl });
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.action === "GET_TAB_ID") {
    sendResponse({ tabId: sender.tab?.id ?? null });
    return false;
  }

  if (message.action === "START_CAPTURE_SESSION") {
    const tabId = sender.tab?.id ?? null;
    const subject = (message.subject || "Computer science").trim() || "Computer science";
    const lectureId = `lecture-live-${Date.now()}`;
    const today = new Date().toISOString().slice(0, 10);
    const title = cleanLectureTitle(message.tabTitle || sender.tab?.title, subject);

    const newLecture = {
      id: lectureId,
      subjectId: inferSubjectId(subject),
      folderId: null, // Unfiled -> My Library > Recordings
      title,
      instructor: "Google Meet",
      date: today,
      duration: "00:00",
      slideCount: 0,
      slides: [],
    };

    enqueueDbWrite(async () => {
      await JotDownDB.putLecture(newLecture);
      toggleMeetBackgroundKeepAlive(tabId, true);
      await chrome.storage.local.set({
        isCapturing: true,
        isPaused: false,
        capturingTabId: tabId,
        activeLectureId: lectureId,
        activeSlideId: null,
        slideCount: 0,
        wordCount: 0,
        subject,
        startTime: Date.now(),
      });
      JotDownDB.broadcastSync("session-started");
      return { status: "started", tabId, lectureId };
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
    chrome.tabs.captureVisibleTab(tab.windowId, { format: "jpeg", quality: 75 }, (dataUrl) => {
      if (chrome.runtime.lastError || !dataUrl) {
        sendResponse({ dataUrl: null, reason: chrome.runtime.lastError?.message || "failed" });
        return;
      }
      sendResponse({ dataUrl });
    });
    return true;
  }

  if (message.action === "CAPTURE_SLIDE") {
    const { lectureId, imageDataUrl, time, title } = message;
    if (!lectureId) {
      sendResponse({ status: "ignored" });
      return false;
    }

    enqueueDbWrite(async () => {
      const lecture = await JotDownDB.getLecture(lectureId);
      if (!lecture) return { status: "not-found" };

      // If an early caption created a placeholder Slide 1 without an image, OR if a second 00:00 snapshot
      // races right after initial Slide 1 (before any captions arrived), update Slide 1 in place.
      const firstSlide = lecture.slides[0];
      const isInitialDuplicateRace =
        lecture.slides.length === 1 &&
        firstSlide &&
        imageDataUrl &&
        (!firstSlide.imageDataUrl ||
          (parseTimeToSec(firstSlide.time) <= 2 &&
            parseTimeToSec(time) <= 2 &&
            (!firstSlide.transcript || firstSlide.transcript.length === 0)));

      if (isInitialDuplicateRace) {
        firstSlide.imageDataUrl = imageDataUrl;
        if (time) firstSlide.time = time;
        if (title) firstSlide.title = title;
        await JotDownDB.putLecture(lecture);
        await chrome.storage.local.set({
          slideCount: lecture.slides.length,
          activeSlideId: firstSlide.id,
          lastSyncAt: Date.now(),
        });
        JotDownDB.broadcastSync("slide-captured");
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
      };

      lecture.slides.push(newSlide);
      lecture.slideCount = lecture.slides.length;
      if (time) lecture.duration = time;

      await JotDownDB.putLecture(lecture);
      await chrome.storage.local.set({
        slideCount: lecture.slideCount,
        activeSlideId: slideId,
        lastSyncAt: Date.now(),
      });
      JotDownDB.broadcastSync("slide-captured");
      chrome.runtime.sendMessage({ action: "OFFSCREEN_UPDATE_SLIDE", slideId }).catch(() => {});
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

      const targetIdx =
        slideId
          ? lecture.slides.findIndex((s) => s.id === slideId)
          : lecture.slides.length - 1;
      const resolvedIdx = targetIdx >= 0 ? targetIdx : lecture.slides.length - 1;
      const targetSlide = lecture.slides[resolvedIdx];

      const existingIdx = targetSlide.transcript.findIndex((t) => t.id === segment.id);
      if (existingIdx >= 0) {
        const existing = targetSlide.transcript[existingIdx];
        let nextText =
          typeof existing._splitOffset === "number" && segment.text.length > existing._splitOffset
            ? segment.text.slice(existing._splitOffset).replace(/^[\s.,;:!?–—-]+/, "").trim() || existing.text
            : segment.text;
        // Protect against catastrophic overwrite while allowing normal Meet interim->final word refinements
        if (nextText.length < (existing.text || "").length * 0.5 && !existing.text.endsWith(nextText)) {
          nextText = existing.text;
        }
        targetSlide.transcript[existingIdx] = {
          ...existing,
          speaker: segment.speaker || existing.speaker,
          avatarUrl: segment.avatarUrl || existing.avatarUrl || null,
          text: nextText,
        };
      } else {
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
          const totalWeight = weights.reduce((a, b) => a + b, 0) || spanSlides.length;

          let cursor = 0;
          let distributedCharLen = 0;
          spanSlides.forEach((s, idx) => {
            const isLast = idx === spanSlides.length - 1;
            const remainingSlides = spanSlides.length - idx;
            const remainingSentences = sentences.length - cursor;
            if (remainingSentences <= 0) return;

            let take = isLast
              ? remainingSentences
              : Math.max(1, Math.round((weights[idx] / totalWeight) * sentences.length));
            if (remainingSentences > remainingSlides) {
              take = Math.min(take, remainingSentences - (remainingSlides - 1));
            } else {
              take = 1;
            }

            const chunkText = sentences.slice(cursor, cursor + take).join(" ").trim();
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
          const lastSeg = targetSlide.transcript[targetSlide.transcript.length - 1];
          if (
            lastSeg &&
            lastSeg.speaker === (segment.speaker || "Speaker") &&
            (lastSeg.text === segment.text ||
              lastSeg.text.endsWith(segment.text) ||
              segment.text.startsWith(lastSeg.text))
          ) {
            lastSeg.text = segment.text.length > lastSeg.text.length ? segment.text : lastSeg.text;
            if (segment.avatarUrl && !lastSeg.avatarUrl) {
              lastSeg.avatarUrl = segment.avatarUrl;
            }
          } else {
            const segTime =
              parseTimeToSec(segment.time) >= parseTimeToSec(targetSlide.time)
                ? segment.time || targetSlide.time || "00:00"
                : targetSlide.time || segment.time || "00:00";
            targetSlide.transcript.push({
              id: segment.id,
              time: segTime,
              speaker: segment.speaker || "Speaker",
              avatarUrl: segment.avatarUrl || null,
              text: segment.text,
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

      if (segment.time && parseTimeToSec(segment.time) >= parseTimeToSec(lecture.duration)) {
        lecture.duration = segment.time;
      }
      const wordCount = countLectureWords(lecture);

      await JotDownDB.putLecture(lecture);
      await chrome.storage.local.set({
        wordCount,
        slideCount: lecture.slideCount,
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
      const lecture = await JotDownDB.getLecture(lectureId);
      if (!lecture) return { status: "not-found" };
      const target = lecture.slides.find((s) => s.id === slideId);
      if (!target) return { status: "slide-not-found" };

      if (typeof fields.polished === "string") target.polished = fields.polished;
      if (typeof fields.personal === "string") target.personal = fields.personal;
      if (typeof fields.title === "string") target.title = fields.title;

      await JotDownDB.putLecture(lecture);
      await chrome.storage.local.set({ lastSyncAt: Date.now() });
      JotDownDB.broadcastSync("slide-fields-updated");
      return { status: "saved" };
    })
      .then((res) => sendResponse(res))
      .catch((err) => sendResponse({ status: "error", error: String(err) }));
    return true;
  }

  if (message.action === "CAPTURE_BOOKMARK") {
    const { lectureId, slideId, time } = message;
    if (!lectureId) {
      sendResponse({ status: "ignored" });
      return false;
    }

    enqueueDbWrite(async () => {
      const lecture = await JotDownDB.getLecture(lectureId);
      if (!lecture || lecture.slides.length === 0) return { status: "not-found" };

      const targetSlide =
        (slideId && lecture.slides.find((s) => s.id === slideId)) ||
        lecture.slides[lecture.slides.length - 1];

      const lastSeg = targetSlide.transcript[targetSlide.transcript.length - 1];
      const bookmark = {
        id: `b-${Date.now()}`,
        lectureId: lecture.id,
        slideId: targetSlide.id,
        title: `${targetSlide.title} (${time || targetSlide.time})`,
        category: "Questions",
        timestamp: time || targetSlide.time || "00:00",
        excerpt: lastSeg?.text || "Bookmarked during live lecture capture.",
      };

      await JotDownDB.putBookmark(bookmark);
      JotDownDB.broadcastSync("bookmark-captured");
      return { status: "saved", bookmarkId: bookmark.id };
    })
      .then((res) => sendResponse(res))
      .catch((err) => sendResponse({ status: "error", error: String(err) }));
    return true;
  }

  if (message.action === "STOP_CAPTURE_SESSION") {
    const { lectureId, duration } = message;
    enqueueDbWrite(async () => {
      await stopOffscreenDocument();
      const stored = await chrome.storage.local.get(["activeLectureId", "capturingTabId"]);
      if (stored.capturingTabId) {
        toggleMeetBackgroundKeepAlive(stored.capturingTabId, false);
      }
      const finalId = lectureId || stored.activeLectureId || null;

      if (finalId) {
        const lecture = await JotDownDB.getLecture(finalId);
        if (lecture) {
          if (duration) lecture.duration = duration;
          lecture.slideCount = lecture.slides.length;
          await JotDownDB.putLecture(lecture);
        }
      }

      await chrome.storage.local.set({
        isCapturing: false,
        isPaused: false,
        capturingTabId: null,
        activeLectureId: null,
        activeSlideId: null,
        lastCompletedLectureId: finalId,
      });
      JotDownDB.broadcastSync("session-stopped");
      return { status: "stopped", lectureId: finalId };
    })
      .then((res) => sendResponse(res))
      .catch((err) => sendResponse({ status: "error", error: String(err) }));
    return true;
  }

  if (message.action === "START_AUDIO_FALLBACK") {
    chrome.storage.local.get(
      ["isCapturing", "capturingTabId", "activeLectureId", "activeSlideId", "startTime"],
      async (st) => {
        const targetTabId = message.tabId || st.capturingTabId || sender.tab?.id;
        if (!targetTabId || !st.activeLectureId) {
          sendResponse({ status: "error", error: "No active capture session or tab found" });
          return;
        }

        try {
          chrome.tabCapture.getMediaStreamId({ targetTabId }, async (streamId) => {
            if (chrome.runtime.lastError || !streamId) {
              const err = chrome.runtime.lastError?.message || "Failed to acquire media stream ID";
              console.warn("[Background] tabCapture.getMediaStreamId error:", err);
              sendResponse({ status: "error", error: err });
              return;
            }

            await ensureOffscreenDocument();
            setTimeout(() => {
              chrome.runtime.sendMessage({
                action: "OFFSCREEN_START_CAPTURE",
                streamId,
                lectureId: st.activeLectureId,
                activeSlideId: st.activeSlideId,
                startTime: st.startTime,
              }).catch(() => {});
            }, 250);

            await chrome.storage.local.set({ audioFallbackActive: true });
            JotDownDB.broadcastSync("audio-fallback-started");
            sendResponse({ status: "active" });
          });
        } catch (err) {
          console.error("[Background] startAudioFallback failed:", err);
          sendResponse({ status: "error", error: String(err) });
        }
      }
    );
    return true;
  }

  if (message.action === "STOP_AUDIO_FALLBACK") {
    stopOffscreenDocument().then(() => sendResponse({ status: "stopped" }));
    return true;
  }

  if (message.action === "PAUSE_CAPTURE") {
    chrome.runtime.sendMessage({ action: "OFFSCREEN_PAUSE" }).catch(() => {});
    sendResponse({ status: "paused" });
    return false;
  }

  if (message.action === "RESUME_CAPTURE") {
    chrome.runtime.sendMessage({ action: "OFFSCREEN_RESUME" }).catch(() => {});
    sendResponse({ status: "resumed" });
    return false;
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
    return true;
  }
});

// Auto-cleanup capture session if the user closes the capturing tab directly
chrome.tabs.onRemoved.addListener((closedTabId) => {
  chrome.storage.local.get(["isCapturing", "capturingTabId", "activeLectureId"], (result) => {
    if (result.isCapturing && result.capturingTabId === closedTabId) {
      stopOffscreenDocument().catch(() => {});
      chrome.storage.local.set({
        isCapturing: false,
        isPaused: false,
        capturingTabId: null,
        activeLectureId: null,
        activeSlideId: null,
        lastCompletedLectureId: result.activeLectureId || null,
      });
      JotDownDB.broadcastSync("tab-closed-cleanup");
    }
  });
});
