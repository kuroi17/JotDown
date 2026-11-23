# Product Requirements Document (PRD)

## Project: JotDown
**Document Version:** 2.0.0 (Strict Local-First Architecture)  
**Target Platform:** Google Chrome (Manifest V3 Extension)  
**Target Environment:** Google Meet (`https://meet.google.com/*`)  
**Core Philosophy:** 100% Local-First, Zero Cloud Subscriptions, In-Browser AI via Transformers.js + WebGPU/WASM, Fully Private

---

## 1. Executive Summary & Problem Statement

### 1.1 Problem Statement
College and university students attending virtual lectures via Google Meet face severe cognitive overload when attempting to listen to instructors, comprehend complex concepts, take notes, and capture visual presentation slides simultaneously. 
Existing workflows lead to:
1. **Disconnected Artifacts:** Screenshots stored haphazardly in phone galleries or download folders with zero context regarding what the lecturer was explaining at that exact moment.
2. **Review Inefficiency:** Students must scrub through hours of low-resolution video recordings to find a 2-minute explanation of a single slide.
3. **Privacy Concerns & Subscription Paywalls:** Existing commercial tools (e.g., Otter.ai, Fireflies) rely on cloud servers that record student conversations, violate institutional privacy, and require monthly subscription fees.

### 1.2 The Solution
**JotDown** is a non-invasive, client-side Chrome extension (Manifest V3) that runs strictly on the student's machine. It captures presentation slide changes, streams and synchronizes Google Meet's live captions with visual slides via timestamps, and stores everything locally in the user's browser (IndexedDB). 

For note polishing and summarization, JotDown uses a **100% local, in-browser AI model** powered by **Transformers.js with WebGPU / WASM acceleration**. No third-party AI APIs, no cloud servers, and no paid subscriptions.

---

## 2. Goals & Guardrails

### 2.1 Project Goals
- **G-1 (True Synchronization):** Every captured slide is automatically mapped to the exact spoken words delivered while that slide was visible.
- **G-2 (Zero Meeting Interference):** Capture runs quietly in the background; no bots join the meeting, no audio injection, zero perceptible frame drops on Google Meet.
- **G-3 (100% Local-First & Zero Cloud):** 100% of data (images, transcripts, sessions) is stored in client-side IndexedDB.
- **G-4 (Local AI Inference):** AI note polishing is executed entirely inside the browser using **Transformers.js** + **WebGPU / WASM**, with zero data leaving the device.
- **G-5 (Adaptive Visual Capture & Discussion Segmentation):** Operates in Presentation Mode for slide decks, and automatically shifts to Discussion Mode with 5-minute intelligent chapter segmentation when no slides are shared, preventing blank slides and unorganized blocks.
- **G-6 (Speaker Attribution & Dialogue Integrity):** Extracts speaker names and profile avatars from the Meet DOM, ensuring multi-speaker discussions (professors, student questions) are preserved and distinct in the UI and PDF/MD exports.
- **G-7 (Phonetic & Tech Normalization):** Pre-processes Taglish and misheard domain terminology (e.g. Flutter, Scaffold, AppBar, BottomNavigationBar, proposal, SDG) before local SLM inference to eliminate hallucinations and preserve technical lecture accuracy.

### 2.2 Scope Guardrails
- **Execution Timing for Local AI:** The local AI model runs **post-lecture inside the Review Dashboard tab**, never during the live Google Meet call, preventing CPU/GPU competition with the video meeting.
- **Zero Third-Party APIs:** No OpenAI, no cloud Gemini API, no external servers. Model weights are downloaded once, cached in the browser's Cache Storage / IndexedDB, and executed offline.
- **Platform Constraint:** Strictly scoped to **Google Meet** for the MVP.

---

## 3. User Personas & Workflows

### 3.1 Target Persona
* **Name:** College / STEM Student.
* **Environment:** Mid-range laptop (8GB–16GB RAM, modern Chromium browser with WebGPU support).
* **Pain Point:** Professor switches slides quickly; student needs synchronized visual and textual notes with zero privacy leaks and zero paid cloud subscriptions.

### 3.2 End-to-End User Flow
```mermaid
sequenceDiagram
    autonumber
    actor User as Student
    participant Ext as JotDown Popup / UI
    participant CS as Content Script (Google Meet)
    participant IDB as IndexedDB (Dexie.js)
    participant Dash as Review Dashboard (React Tab)
    participant LocalAI as Transformers.js (WebGPU Worker)

    User->>Ext: Clicks "Start JotDown Session"
    Ext->>CS: Send START_RECORDING message
    CS->>CS: Attach MutationObserver to Captions & Canvas Monitor to Presentation Video
    Note over CS: Meeting in progress...
    CS->>CS: Slide change detected (>12% pixel delta)
    CS->>IDB: Save Slide Image Blob + Timestamp
    CS->>CS: Continuous caption text aggregated
    CS->>IDB: Save Timestamped Transcript Chunks
    User->>Ext: Clicks "Stop & Review"
    Ext->>CS: Send STOP_RECORDING
    Ext->>Dash: Open `dashboard.html?sessionId=xyz` in new tab
    Dash->>IDB: Load Session Slides & Transcript Timeline
    User->>Dash: Clicks "Polish Notes with Local AI"
    Dash->>LocalAI: Run Quantized SLM via WebGPU/WASM pipeline
    LocalAI-->>Dash: Return structured, cleaned markdown notes per slide
    Dash->>IDB: Cache polished notes to Session
    User->>Dash: Export as PDF / Markdown
```

---

## 4. Technical Architecture

### 4.1 Architecture Diagram
```mermaid
graph TD
    subgraph Browser Context - Google Meet Tab
        DOM[Google Meet DOM]
        VidElem["Presentation &lt;video&gt; Element"]
        CapElem["Captions Container"]
        
        CS[Content Script: captureController.ts]
        Obs[MutationObserver: Caption Stream]
        Canv[Offscreen Canvas: Slide Hash & Diff]
        
        DOM --> CapElem --> Obs --> CS
        DOM --> VidElem --> Canv --> CS
    end

    subgraph Chrome Extension Core
        SW[Background Service Worker]
        Popup[Extension Popup: React UI]
    end

    subgraph Storage & Local Inference Layer
        IDB[(IndexedDB: Dexie.js)]
        Dash[Review Dashboard SPA: React + Vite + Tailwind]
        Worker[Web Worker: Transformers.js Engine]
        ModelCache[(Browser Cache: Quantized ONNX Model)]
    end

    CS -->|Chrome Message Passing| SW
    SW -->|Persist Blobs & Text| IDB
    Popup -->|Start/Stop/Status| SW
    IDB -->|Hydrate Session| Dash
    Dash <-->|PostMessage| Worker
    Worker <-->|Load & Run Tensor Weights| ModelCache
```

### 4.2 Technology Stack Justification
| Layer | Choice | Justification |
| :--- | :--- | :--- |
| **Extension Standard** | Manifest V3 | Standard for modern Chrome extensions. |
| **Frontend Framework** | React 18 + TypeScript + Vite | Type-safe, modular, reactive component tree for Popup and Dashboard. |
| **Styling** | Tailwind CSS | Utility-first CSS, fast development, minimal bundle size. |
| **Local Database** | IndexedDB via `Dexie.js` | Fast indexed queries for timestamps, native storage for high-res WebP images and transcripts. |
| **Slide Capture** | HTML5 Canvas 2D API | Native browser capability. Compares luminance delta in <2ms with zero extra libraries. |
| **Transcript Stream** | DOM `MutationObserver` | Native, zero-latency, reads Meet's built-in live subtitles directly from the DOM tree. |
| **Local AI Engine** | **Transformers.js (v3) + WebGPU / WASM** | Hugging Face's in-browser inference runtime. Executes ONNX models natively using the user's GPU/CPU. |
| **Local Model** | **Quantized SLM (e.g., SmolLM2-360M / Qwen2.5-0.5B-Instruct ONNX)** | Compact (under 300MB–500MB), 4-bit/8-bit quantized, capable of fast summarization and Taglish typo correction without a cloud server. |

---

## 5. Functional Requirements & Feature Specifications

### FR-1: Extension Shell & State Management
- **FR-1.1:** Extension popup indicates real-time state:
  - Inactive / Not on Google Meet.
  - Active meeting detected.
  - Recording in progress (displaying elapsed time, captured slides count, and live word count).
- **FR-1.2:** Single-click "Start Capture" and "Stop & Open Review" actions.

### FR-2: Google Meet Presentation Video Interception
- **FR-2.1:** The Content Script scans the Meet DOM for active presentation tiles (matching `div[data-requested-participant-id] video` or presentation aria containers).
- **FR-2.2:** Automatically binds to the high-resolution presentation screen share rather than webcam tiles.
- **FR-2.3:** If no screen share is currently active, the extension enters audio-only transcript sync mode until slides appear.

### FR-3: Automatic Slide Snapshots (Canvas Diff Engine)
- **FR-3.1 (Interval Polling):** Samples the presentation `<video>` element once every **2.5 seconds** into an in-memory `<canvas>`.
- **FR-3.2 (Visual Hash / Pixel Delta):**
  - Scales frame to $32 \times 32$ grayscale thumbnail.
  - Calculates pixel difference against the previous slide.
  - **Threshold:** If delta exceeds **12%**, triggers a slide change event.
- **FR-3.3 (Debouncing):** Minimum 3-second lockout between slide captures to ignore slide transition animations or video playback.
- **FR-3.4 (Image Encoding):** Converts confirmed new slides into high-resolution `image/webp` (quality: 0.82) blobs and saves directly to IndexedDB.

### FR-4: Automatic Transcript Capture
- **FR-4.1:** Automatically verifies if Google Meet captions are enabled; clicks the caption button if disabled.
- **FR-4.2:** Attaches a `MutationObserver` to the live caption container to capture text in real-time.
- **FR-4.3:** Debounces streaming speech updates and aggregates completed sentences into `TranscriptChunk` objects with timestamps.
- **FR-4.4 (Speaker Identification & Attribution):** Reads the active speaker name tag attached to Google Meet captions (e.g., `.zs7s8d` or speaker span) to attribute speech to specific participants (distinguishing instructor lectures from student questions).

### FR-5: Synchronized Notes and Slides
- **FR-5.1:** Establishes monotonic session timeline:
  $$\Delta t = \text{Date.now}() - \text{sessionStartTime}$$
- **FR-5.2:** Maps each `TranscriptChunk` to its corresponding `SlideRecord` by checking:
  $$\text{slide.startTime} \le \text{chunk.timestamp} < \text{slide.endTime}$$

### FR-6: Local Data Storage (IndexedDB Schema)
Database Name: `JotDownDB` (Version 1) via `Dexie.js`:

```typescript
export interface Session {
  id: string;              // UUID v4
  title: string;           // e.g., "Lecture 3 - Operating Systems"
  meetingUrl: string;      // "https://meet.google.com/xxx-yyyy-zzz"
  createdAt: number;       // Unix timestamp (ms)
  durationMs: number;      // Total duration
  slideCount: number;
  wordCount: number;
  polishedNotes?: string;  // Full session AI summary
}

export interface SlideRecord {
  id: string;              // UUID v4
  sessionId: string;       // Foreign key -> Session.id
  slideIndex: number;      // 0, 1, 2...
  timestampMs: number;     // Offset from session start
  imageBlob: Blob;         // Stored locally as WebP
  polishedSummary?: string;// Output from local AI
}

export interface TranscriptChunk {
  id: string;              // UUID v4
  sessionId: string;       // Foreign key -> Session.id
  slideId: string;         // Associated slide
  speaker: string;         // Speaker name
  timestampMs: number;     // Absolute offset (ms)
  text: string;            // Raw transcript text
}
```

### FR-7: AI-Assisted Note Polishing (Transformers.js + WebGPU/WASM)
- **FR-7.1 (Zero Cloud Dependency):** In-browser inference using `@huggingface/transformers` (v3). Runs completely offline once the quantized model is cached in browser storage.
- **FR-7.2 (Isolated Web Worker):** The model runs inside a dedicated Web Worker to ensure the Review Dashboard UI remains smooth and responsive during inference.
- **FR-7.3 (Hardware Acceleration):**
  - Uses `device: "webgpu"` where supported by the user's hardware.
  - Automatically falls back to `device: "wasm"` with multi-threading if WebGPU is unavailable.
- **FR-7.4 (Model Selection):** Lightweight instruction-tuned ONNX model (e.g., `HuggingFaceTB/SmolLM2-360M-Instruct` or `Qwen/Qwen2.5-0.5B-Instruct` quantized to q4/q8).
- **FR-7.5 (Prompt & Polishing Task):**
  - Cleans up phonetic errors and Taglish colloquialisms from the live caption stream.
  - Summarizes the lecturer's spoken explanation into concise, structured bullet points tied to each slide.
  - Preserves the raw transcript for verification.

### FR-8: Lecture Review Dashboard
- **FR-8.1:** Full-tab React application (`dashboard.html`):
  - **Left Column:** Slide viewer with navigation controls and full-screen preview.
  - **Right Column:** Tabbed views for **AI Polished Notes** and **Synchronized Raw Transcript** (rendered in a clean, chat-like format displaying speaker names above each transcript segment).
- **FR-8.2:** Click-to-sync navigation: Selecting a slide scrolls the transcript to that exact timestamp; clicking a transcript sentence highlights its slide.
- **FR-8.3:** Local export to **Markdown (.md)** and **PDF** with embedded slide images.

---

## 6. Non-Functional Requirements (NFRs)

### 6.1 Performance
- **NFR-1.1:** Content script memory overhead on Google Meet tab must remain under **60MB**.
- **NFR-1.2:** CPU utilization during active lecture capture must remain below **3%**.
- **NFR-1.3:** Local AI inference executes only when requested by the user in the Dashboard, never competing with live video calls.

### 6.2 Privacy & Security
- **NFR-2.1:** 100% of audio transcripts, slide images, and generated notes stay on the user's local disk.
- **NFR-2.2:** Zero network traffic sent to external AI servers or analytics endpoints.

---

## 7. Implementation Roadmap

1. **Sprint 1: Extension Base & Meeting Interception**
   - Manifest V3 setup (Vite + React + TypeScript).
   - Meet Content Script: Presentation video locator and caption MutationObserver.
2. **Sprint 2: Slide Change Detection & IndexedDB**
   - Canvas pixel comparison engine (detect slide changes >12%).
   - Dexie.js setup for storing WebP slide blobs and timestamped transcript chunks.
3. **Sprint 3: Review Dashboard & Timeline Sync**
   - React Dashboard tab (`dashboard.html`).
   - Side-by-side slide browser and transcript synchronization.
   - Markdown and PDF exporter.
4. **Sprint 4: In-Browser Local AI (Transformers.js)**
   - Web Worker setup with Transformers.js + WebGPU / WASM pipeline.
   - Load quantized model, run post-lecture prompt, and save polished notes to IndexedDB.
