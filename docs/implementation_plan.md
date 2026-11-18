# JotDown Core Feature Integration Plan

This plan transitions JotDown from a static UI prototype into a fully dynamic, local-first Chrome Extension (Manifest V3) across four incremental, independently testable phases.

## Scope & Guardrails

**In Scope**
- **Phase 1:** IndexedDB storage layer (`jotdown-db`) replacing `localStorage` for dynamic lectures, real slide images, transcripts, bookmarks, and folders.
- **Phase 2:** Real slide change detection engine (`2.5s` interval, `32×32` grayscale luminance diff `>12%`, `≥3.0s` dwell time) + Google Meet live caption DOM scraper (`MutationObserver`) streaming into IndexedDB in real time.
- **Phase 3:** On-device AI note polishing via `@huggingface/transformers` v3 (WebGPU with WASM fallback) running inside a Dashboard Web Worker using slide-by-slide chunking (`Qwen2.5-0.5B-Instruct` default for Taglish accuracy, with `SmolLM2-360M-Instruct` as a lightweight option).
- **Phase 4:** Local Speech-to-Text (STT) fallback using `Whisper-Tiny` (ONNX quantized via WebGPU/WASM) inside a Chrome MV3 Offscreen Document when Google Meet live captions are unavailable or disabled.

**Explicitly Out of Scope (Avoid Overengineering)**
- No cloud backend, no external LLM APIs, no user accounts or login system.
- No multi-platform Zoom/Teams scrapers (Google Meet primary + visible-tab screenshot fallback for demo tabs).
- No heavy external state libraries (Redux/Zustand) or database ORMs (use native IndexedDB with a small typed wrapper).
- No microphone or camera recording (tab presentation/audio stream only when explicitly triggered).

---

## Architecture Overview (Chrome Manifest V3 Data Flow)

```mermaid
flowchart LR
    Meet["Google Meet Tab (content.js)"] -->|"Slide frame + Live caption (runtime.sendMessage)"| BG["Service Worker (background.js)"]
    Offscreen["Offscreen Document (Whisper-Tiny Fallback)"] -->|"Fallback audio transcript (when Meet captions off)"| BG
    BG -->|"Save WebP + Transcript + Session"| IDB[("IndexedDB (jotdown-db)")]
    IDB <-->|"Live sync + CRUD"| Dash["Dashboard (index.html / App.tsx)"]
    Dash <-->|"Slide-by-slide chunk"| Worker["AI Web Worker (Qwen2.5-0.5B / SmolLM2-360M)"]
    Popup["Toolbar Popup (popup.html)"] <-->|"Session controls + live stats"| BG
```

> **Why `content.js` messages `background.js` instead of writing to IndexedDB directly:**
> `content.js` runs in Google Meet's page origin (`https://meet.google.com`), whereas `background.js`, `popup.html`, `offscreen.html`, and `index.html` all share the extension origin (`chrome-extension://<id>`). Routing captured frames and captions through `background.js` ensures all data lands in one shared extension IndexedDB database.

---

## Phase 1: IndexedDB Persistence & Dynamic Dashboard

**Goal:** Remove the 5MB `localStorage` bottleneck and make the Dashboard 100% backed by IndexedDB, ready to store real slide screenshots and dynamic sessions.

### Steps
1. **Extend `Slide` data model** — `src/data.ts`
   - Add optional `imageDataUrl?: string` to `Slide` (compressed WebP/JPEG snapshot).
   - Keep `SlideArtwork` backwards-compatible: render `<img src={slide.imageDataUrl} />` for real captured slides, and fall back to the existing illustrative card for sample lectures.
2. **Create lightweight IndexedDB wrapper** — `src/db/jotdownDb.ts` (and matching JS helper for `public/background.js`)
   - Database name: `jotdown-db` (version 1).
   - Object stores:
     - `lectures` (keyPath: `id`) — stores lecture metadata, slides (with `imageDataUrl`), and slide-linked transcripts.
     - `bookmarks` (keyPath: `id`)
     - `folders` (keyPath: `id`)
     - `meta` (keyPath: `key`) — stores reading `appearance` preferences, selected local AI model option, and `seeded` flag.
   - Core operations only: `getAllLectures`, `getLecture`, `putLecture`, `deleteLecture`, `getAllBookmarks`, `putBookmark`, `deleteBookmark`, `getAllFolders`, `putFolder`, `deleteFolder`, `getMeta`, `setMeta`, `exportBackupJson`, `importBackupJson`.
3. **Wire Dashboard to IndexedDB** — `src/App.tsx`
   - On mount: load from `jotdown-db`; if empty on first run, seed initial sample lectures/folders/bookmarks once so the workspace isn't empty.
   - Persist all CRUD actions (edit notes, rename/move/delete lecture, bookmarks, folders, appearance, backup/restore) directly to IndexedDB.
   - Subscribe to `BroadcastChannel("jotdown-sync")` (plus `chrome.storage.onChanged`) so any live capture written by `background.js` appears in the Dashboard immediately without refreshing.

### Phase 1 Verification
- Create/edit a personal note, rename a lecture, add a bookmark, reload `index.html` -> all changes persist in Chrome DevTools -> Application -> IndexedDB -> `jotdown-db`.
- Verify `Settings -> Export JSON / Restore Backup` works cleanly with IndexedDB data.
- `npx tsc --noEmit` and `npm run build` pass with zero errors.

---

## Phase 2: Real Slide Screenshot Engine & Google Meet Live Caption Scraper

**Goal:** Make starting a capture in Google Meet (or any demo tab) record a **real new lecture** with real detected slide screenshots, real scraped live captions, real bookmarks, and real slide/word counts.

### Steps
1. **Update Manifest permissions** — `public/manifest.json`
   - Add `"host_permissions": ["<all_urls>"]` so `chrome.tabs.captureVisibleTab` fallback works cleanly on active tabs even after the popup closes.
2. **Build Real Slide Change Detection Engine** — `public/content.js`
   - **Video stream target:** Detect the active presentation `<video>` element in Google Meet (largest visible `<video>` with `readyState >= 2` and `videoWidth >= 640`).
   - **Sampling loop (`2.5s`):** Draw frame onto a `32×32` offscreen `<canvas>`, convert to grayscale luminance array (`1024` pixels), and compute mean absolute pixel delta against the last committed slide.
   - **Dwell time filter (`≥3.0s`):** When delta exceeds `12%`, hold as a pending candidate. Only commit once the candidate remains visually stable (low diff against itself) for `≥3.0s`. Discard transient animations/cursor sweeps.
   - **Snapshot compression:** Capture committed slide onto a scaled canvas (max width `1280px`), export as `image/webp` (quality `0.78`, ~50–100KB per slide).
   - **Visible-tab fallback:** If no presentation `<video>` exists (e.g., testing on a regular webpage or slides tab), request a visible-tab JPEG snapshot from `background.js` via `chrome.tabs.captureVisibleTab` and run the exact same `32×32` luminance diff + dwell-time check.
   - **Immediate first slide:** Capture Slide 1 immediately upon clicking **Continue** so every session starts with at least 1 real slide.
3. **Build Google Meet Live Caption Scraper (Primary STT Source)** — `public/content.js`
   - Attach a `MutationObserver` to Google Meet's live caption region using resilient semantic selectors (`[role="region"][aria-label*="Caption" i]`, `[aria-live="polite"]`) rather than fragile obfuscated class names alone.
   - **Streaming deduplication:** Track each active caption node's speaker + text buffer. Because Meet edits the current caption line word-by-word, update the in-flight segment in place and commit finalized text once a speaker changes or text stabilizes for `1.5s`.
   - Attach every committed `{ id, speaker, time, text }` segment directly to the **currently active slide** (`activeSlideId`).
   - Detect caption unavailability: if no Meet caption nodes appear after 10 seconds, display a non-blocking status prompt on the pill (`"Meet captions off — Enable captions or use Audio Fallback"`).
4. **Live Session Management & Persistence** — `public/background.js`
   - On `START_CAPTURE_SESSION`: create a new real `Lecture` record in IndexedDB (`folderId: null` so it lands in `My Library > Recordings`), store `activeLectureId` in `chrome.storage.local`, and broadcast update.
   - On `CAPTURE_SLIDE`: append real `Slide` (with `imageDataUrl`, elapsed timestamp, slide number) to the active lecture in IndexedDB, update real `slideCount` in `chrome.storage.local`, and notify Dashboard.
   - On `CAPTURE_CAPTION`: append/update real `TranscriptSegment` on the active lecture's latest slide, update real `wordCount` in `chrome.storage.local`, and notify Dashboard.
   - On `CAPTURE_BOOKMARK`: save a real `Bookmark` entry in IndexedDB linked to `(activeLectureId, activeSlideId, currentTime)`.
   - On `STOP_CAPTURE_SESSION`: finalize lecture `duration` (real elapsed time) and `slideCount`, clear active flags, and open Dashboard directly to `activeLectureId`.
5. **Connect Real Live Counts to Pill, Popup, and Dashboard** — `public/content.js`, `src/popup/Popup.tsx`, `src/App.tsx`
   - Replace hardcoded demo baseline (`42:15`, `14 Slides`, `1,248 Words`) with real elapsed timer (`00:00` counting up), real `slideCount`, and real `wordCount`.
   - When JotDown is active (`isCapturing: true`), Dashboard automatically opens `activeLectureId` and updates slides + live captions in real time.

### Phase 2 Verification
- Join a real Google Meet call, turn on Live Captions, share a slide deck, and click **Start Lecture Capture**.
- Verify Slide 1 captures immediately, flipping slides commits new slides only after holding `≥3s`, and rapid flipping (`<3s`) is ignored.
- Speak into the mic -> verify live captions appear under the active slide's **Raw Transcript** tab with speaker name and timestamp.
- Click **Bookmark** -> verify bookmark appears in **Bookmarks** page linked to the exact slide.
- Click **Stop & review** -> verify real captured lecture persists in **My Library > Recordings** across browser restarts and exports cleanly to `.md` and `.pdf`.

---

## Phase 3: On-Device AI Note Polishing (`Transformers.js` v3 — WebGPU / WASM)

**Goal:** Wire real, 100% on-device AI note polishing (zero cloud calls) with slide-by-slide chunking and graceful hardware fallback.

### Model Strategy
- **Default Model (Primary Test Target):** `onnx-community/Qwen2.5-0.5B-Instruct` (`dtype: "q4"`, ~350MB) — stronger instruction-following and Taglish phrasing cleanup.
- **Lightweight Option (Settings Toggle):** `HuggingFaceTB/SmolLM2-360M-Instruct` (`dtype: "q4"`, ~220MB) — faster and lighter option for lower-RAM / CPU-only student laptops.

### Steps
1. **Install `@huggingface/transformers` & Configure MV3 CSP/WASM** — `package.json`, `public/manifest.json`, `vite.config.ts`
   - Install `@huggingface/transformers` (v3).
   - Add MV3 WASM CSP to `public/manifest.json`:
     ```json
     "content_security_policy": {
       "extension_pages": "script-src 'self' 'wasm-unsafe-eval'; object-src 'self'"
     }
     ```
   - Copy ONNX Runtime `.wasm` binaries locally into `dist/ort/` during Vite build and configure `env.backends.onnx.wasm.wasmPaths` to `chrome.runtime.getURL("ort/")` so Chrome MV3 never blocks remote WASM execution.
2. **Create Dedicated AI Polishing Web Worker** — `src/ai/polishWorker.ts`
   - Runs off the main UI thread so the Dashboard stays 100% responsive during inference.
   - Auto-detects WebGPU (`navigator.gpu`); falls back cleanly to WASM CPU when WebGPU is unavailable.
   - Loads the selected quantized model (`Qwen2.5-0.5B-Instruct` by default, or `SmolLM2-360M-Instruct` if selected in Settings), caches weights natively in browser Cache Storage after first download, and emits progress events (`0%–100%`).
   - **Slide-by-Slide Chunking Prompt:**
     - Input per slide: `{ slideTitle, rawTranscriptChunk, previousSlideSummary }` (~300–500 words -> fits easily within the context window with zero long-context hallucination).
     - Strict system prompt: preserve technical terms, fix Taglish/speech-to-text typos, output concise structured HTML (`<h3>`, `<p>`, `<ul><li>`), and never invent facts absent from the raw transcript.
     - Returns cleaned note HTML + 1-sentence carry-over summary for the next slide.
3. **Wire Worker to Lecture Review & Settings UI** — `src/App.tsx`
   - Add a clean model selector in **Settings** (`Qwen2.5-0.5B-Instruct (Default)` / `SmolLM2-360M-Instruct (Lightweight)`) saved in IndexedDB `meta`.
   - Clicking **Re-polish with Local AI** on a slide runs real on-device inference on that slide's raw transcript chunk (with previous slide context) and persists the polished result to IndexedDB.
   - For newly captured lectures with unpolished slides, show a clean inline progress indicator (`"Loading local model (48%)..."` -> `"Polishing Slide 2 of 6..."`) with a **Cancel** option, processing sequentially slide-by-slide.
   - **Safety net:** Raw transcript (`slide.transcript`) is never overwritten. If a slide has no transcript text or inference fails on a low-RAM device, display a clear inline fallback message while keeping raw captions intact.

### Phase 3 Verification
- Disconnect internet after initial model cache -> click **Re-polish with Local AI** -> confirm polishing succeeds 100% offline with zero network calls in DevTools Network tab.
- Benchmark `Qwen2.5-0.5B-Instruct` vs `SmolLM2-360M-Instruct` on a real Taglish lecture transcript -> confirm structured, faithful output persisted in IndexedDB.
- Test **Cancel** mid-polish and empty-transcript slide edge case -> verify graceful handling with no crashes or UI freeze.

---

## Phase 4: Local Whisper-Tiny Audio Fallback (When Meet Captions Are Unavailable)

**Goal:** Provide a strictly on-device speech-to-text fallback when Google Meet live captions are disabled or unavailable, without touching the student's microphone.

### Why a Chrome MV3 Offscreen Document Is Required
Chrome Manifest V3 service workers (`background.js`) do not have access to `AudioContext` or `navigator.mediaDevices.getUserMedia`. The official MV3 pattern for capturing tab audio is an **Offscreen Document** (`offscreen.html` + `offscreen.js`).

### Steps
1. **Add MV3 Audio Capture Permissions** — `public/manifest.json`
   - Add `"tabCapture"` and `"offscreen"` to `permissions`.
2. **Create Offscreen Audio + Whisper Worker** — `offscreen.html`, `src/offscreen/offscreen.ts`
   - Receives `streamId` from `background.js` via `chrome.tabCapture.getMediaStreamId({ targetTabId })`.
   - Captures the tab's audio stream (`chromeMediaSource: "tab"`) and immediately pipes it through `audioContext.destination` so the student continues hearing the lecture normally (prevents Chrome from muting the captured tab).
   - Buffers 16kHz mono PCM audio in short `15–20s` chunks (skipping silent windows via simple RMS energy check to save CPU/battery).
   - Runs `onnx-community/whisper-tiny` (quantized ONNX via `Transformers.js` WebGPU/WASM) on each non-silent audio chunk and posts `{ speaker: "Audio Fallback", time, text }` back to `background.js`.
3. **Trigger & Guardrails** — `public/background.js`, `public/content.js`, `src/popup/Popup.tsx`
   - **Primary-first rule:** Google Meet live captions always take priority (zero extra CPU/RAM).
   - **Fallback activation:** Only activates when Meet captions are unavailable AND the student clicks **"Use Audio Fallback"** on the pill/popup warning banner (transparent consent & clear indicator `"Audio fallback active"`).
   - **Automatic cleanup:** On Pause, Stop, or tab close (`chrome.tabs.onRemoved`), immediately stop all `MediaStream` tracks and close the Offscreen Document (`chrome.offscreen.closeDocument()`) so zero memory or audio locks remain.

### Phase 4 Verification
- Join a Google Meet call with **Live Captions turned OFF** -> verify JotDown detects missing captions and offers the **"Use Audio Fallback"** option.
- Enable Audio Fallback -> confirm meeting audio stays audible to the student while `Whisper-Tiny` transcribes spoken chunks locally into the active slide's **Raw Transcript** tab.
- Click **Pause** and **Stop & review** -> verify the Offscreen Document closes cleanly and CPU usage returns to idle.

---

## Execution Order Summary

| Phase | Core Deliverable | Primary Files | Independent Milestone Value |
|---|---|---|---|
| **Phase 1** | IndexedDB (`jotdown-db`) + Real slide image rendering | `src/db/jotdownDb.ts`, `src/data.ts`, `src/App.tsx` | Dynamic persistence ready for real images |
| **Phase 2** | Slide detection (`2.5s`/`12%`/`3s`) + Meet Caption Scraper | `public/content.js`, `public/background.js`, `public/manifest.json` | Real-world Google Meet capture end-to-end |
| **Phase 3** | Local AI Polishing (`Qwen2.5-0.5B` default + `SmolLM2-360M` option) | `src/ai/polishWorker.ts`, `src/App.tsx`, `vite.config.ts` | Offline slide-by-slide AI polishing |
| **Phase 4** | Local `Whisper-Tiny` Audio Fallback (MV3 Offscreen Document) | `offscreen.html`, `src/offscreen/offscreen.ts`, `public/background.js` | Resilience when Meet captions are unavailable |
