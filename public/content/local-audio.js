// JotDown Content Module — Direct Tab Audio Capture Fallback (Workflow 1 & Floating Pill)
(function () {
  if (window.__JOTDOWN_CREATE_LOCAL_AUDIO__) return;

  window.__JOTDOWN_CREATE_LOCAL_AUDIO__ = function createLocalAudio(deps) {
    let localTabAudioStream = null;
    let localTabMediaRecorder = null;
    let localTabAudioChunks = [];
    let localTabAudioSlideId = null;
    let localTabAudioStartedAt = 0;

    function pickLocalAudioMime() {
      if (typeof MediaRecorder === "undefined") return "audio/webm";
      if (MediaRecorder.isTypeSupported("audio/webm;codecs=opus")) return "audio/webm;codecs=opus";
      if (MediaRecorder.isTypeSupported("audio/webm")) return "audio/webm";
      return "";
    }

    function flushLocalChunksToBackground(chunks, slideId, lectureId, mimeType, durationSec) {
      return new Promise((resolve) => {
        if (!chunks.length || !slideId || !lectureId) {
          resolve();
          return;
        }
        const blob = new Blob(chunks, { type: mimeType || "audio/webm" });
        if (blob.size < 400) {
          resolve();
          return;
        }
        const reader = new FileReader();
        reader.onloadend = () => {
          if (typeof reader.result !== "string") {
            resolve();
            return;
          }
          deps
            .sendBgMessage({
              action: "SAVE_LOCAL_SLIDE_AUDIO",
              lectureId,
              slideId,
              dataUrl: reader.result,
              mimeType: mimeType || "audio/webm",
              durationSec,
            })
            .catch(() => {})
            .finally(() => resolve());
        };
        reader.onerror = () => resolve();
        reader.readAsDataURL(blob);
      });
    }

    function startLocalRecorderSegment(slideId) {
      if (!localTabAudioStream || !deps.isCapturing()) return;
      const audioTracks = localTabAudioStream.getAudioTracks();
      if (!audioTracks.length || audioTracks[0].readyState !== "live") return;
      const mimeType = pickLocalAudioMime();
      localTabAudioChunks = [];
      localTabAudioSlideId = slideId || deps.getActiveSlideId();
      localTabAudioStartedAt = Date.now();
      try {
        const audioOnlyStream = new MediaStream(audioTracks);
        const recorder = mimeType
          ? new MediaRecorder(audioOnlyStream, { mimeType, audioBitsPerSecond: 48000 })
          : new MediaRecorder(audioOnlyStream);
        recorder.ondataavailable = (ev) => {
          if (ev.data && ev.data.size > 0) localTabAudioChunks.push(ev.data);
        };
        localTabMediaRecorder = recorder;
        recorder.start(2000);
      } catch {
        localTabMediaRecorder = null;
      }
    }

    function rotateLocalSlideAudio(nextSlideId) {
      if (!localTabAudioStream || !deps.isCapturing()) return;
      const prevSlideId = localTabAudioSlideId || deps.getActiveSlideId();
      const lectureId = deps.getActiveLectureId();
      const recorder = localTabMediaRecorder;
      if (!recorder || recorder.state === "inactive") {
        startLocalRecorderSegment(nextSlideId);
        return;
      }
      const chunksRef = localTabAudioChunks;
      const mime = recorder.mimeType || "audio/webm";
      const dur = Math.max(1, Math.round((Date.now() - localTabAudioStartedAt) / 1000));
      localTabMediaRecorder = null;
      localTabAudioChunks = [];
      recorder.onstop = () => {
        flushLocalChunksToBackground(chunksRef, prevSlideId, lectureId, mime, dur);
        if (localTabAudioStream && deps.isCapturing()) {
          startLocalRecorderSegment(nextSlideId);
        }
      };
      try {
        recorder.stop();
      } catch {
        startLocalRecorderSegment(nextSlideId);
      }
    }

    function stopLocalTabAudioCapture() {
      const recorder = localTabMediaRecorder;
      const chunksRef = localTabAudioChunks;
      const slideId = localTabAudioSlideId || deps.getActiveSlideId();
      const lectureId = deps.getActiveLectureId();
      const dur = Math.max(1, Math.round((Date.now() - localTabAudioStartedAt) / 1000));
      localTabMediaRecorder = null;
      localTabAudioChunks = [];
      localTabAudioSlideId = null;

      let flushPromise = Promise.resolve();
      if (recorder && recorder.state !== "inactive") {
        const mime = recorder.mimeType || "audio/webm";
        flushPromise = new Promise((resolve) => {
          recorder.onstop = () => {
            flushLocalChunksToBackground(chunksRef, slideId, lectureId, mime, dur).finally(resolve);
          };
          try {
            recorder.stop();
          } catch {
            resolve();
          }
        });
      }

      if (localTabAudioStream) {
        localTabAudioStream.getTracks().forEach((t) => {
          try {
            t.stop();
          } catch {}
        });
        localTabAudioStream = null;
      }
      deps.sendBgMessage({ action: "SET_AUDIO_FALLBACK_STATE", active: false }).catch(() => {});
      return flushPromise;
    }

    async function startLocalTabAudioCapture() {
      if (!navigator.mediaDevices?.getDisplayMedia) return false;
      if (
        localTabAudioStream &&
        localTabAudioStream.getAudioTracks().some((t) => t.readyState === "live")
      ) {
        deps.setAudioFallbackActive(true);
        deps.renderPill();
        return true;
      }
      try {
        const stream = await navigator.mediaDevices.getDisplayMedia({
          audio: true,
          video: true,
          preferCurrentTab: true,
          selfBrowserSurface: "include",
        });
        stream.getVideoTracks().forEach((t) => t.stop());
        const audioTracks = stream.getAudioTracks();
        if (!audioTracks.length) {
          stream.getTracks().forEach((t) => t.stop());
          return false;
        }
        localTabAudioStream = stream;
        audioTracks[0].addEventListener("ended", () => {
          void stopLocalTabAudioCapture();
          deps.setAudioFallbackActive(false);
          deps.renderPill();
        });
        deps.setAudioFallbackActive(true);
        deps.sendBgMessage({ action: "SET_AUDIO_FALLBACK_STATE", active: true }).catch(() => {});
        const activeSlideId = deps.getActiveSlideId();
        if (activeSlideId) startLocalRecorderSegment(activeSlideId);
        deps.renderPill();
        return true;
      } catch {
        return false;
      }
    }

    return {
      rotateLocalSlideAudio,
      stopLocalTabAudioCapture,
      startLocalTabAudioCapture,
    };
  };
})();
