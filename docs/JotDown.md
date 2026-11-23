# JotDown
**An AI-Assisted Google Meet Lecture Capture Chrome Extension**

---

## Introduction
JotDown is an application designed to solve the problem faced by many students who attend online lectures via Google Meet. This Chrome extension automatically captures Google Meet lecture transcripts and presentation slides in real-time, synchronizing them into a single organized workspace for review. JotDown features a lightweight on-device AI model for polishing the transcript while preserving its original raw version. Everything remains strictly local on the user's device, eliminating the need for paid subscriptions to cloud-based AI services.

---

## Overview of the Proposed Topic
Online lectures through platforms such as Google Meet have become a regular part of college and university education. In these sessions, instructors present slides while explaining concepts verbally, and students are expected to listen, read the slides, and take notes all at once. This presents a major cognitive challenge because students often miss critical verbal explanations while trying to copy down slide details. 

As a solution, we develop **JotDown**, a Chrome extension that serves as an unobtrusive lecture companion within the browser. It captures the lecture's spoken transcripts and presented slides from the user's perspective, linking them together through timestamps.

The project is built as a Chrome Extension (**Manifest V3**) and is released under the **MIT License**. It is implemented using **React + TypeScript + Tailwind CSS + Vite**. The application stores all lecture data locally in **IndexedDB**. AI-assisted note polishing and transcription refinement run entirely on the user's device using **Transformers.js with WebGPU / WebAssembly (WASM)** acceleration.

---

## Problem Statement
Students attending online lectures through Google Meet often struggle to take notes while listening to their instructors and following presentation slides. Important explanations are missed, screenshots are taken manually, and lecture notes become disconnected from the slides being discussed. This leads to several interconnected problems:
* **Missed explanations:** Instructors move on to the next slide while students are still writing down thoughts from the previous one.
* **Manual and disruptive screenshots:** Students capture slides manually, which interrupts focus and results in cluttered, disorganized camera rolls.
* **Disconnected notes and slides:** No direct link exists between typed notes, captured screenshots, and the verbal explanation delivered during class.
* **Inefficient lecture review:** Reviewing hours of recorded lectures just to find a specific explanation is time-consuming and inconvenient.
* **Privacy and subscription costs:** Existing commercial meeting tools require invasive bots, upload private classroom audio to cloud servers, and charge recurring monthly subscriptions.

---

## Objectives
The project is guided by the following objectives:
1. **One-Click Capture:** Provide a simple, single-click start and stop mechanism via the Chrome extension popup to capture both lecture transcripts and presentation slides.
2. **Accurate Transcript Collection:** Capture live lecture speech by extracting Google Meet's real-time captions (including speaker attribution) with local speech-to-text fallback.
3. **Automated Slide Snapshots:** Automatically detect presentation slide changes and capture clean slide snapshots without requiring manual user intervention.
4. **Timestamped Synchronization:** Associate transcript segments with their corresponding slide snapshots using timestamps, displaying synchronized slide-by-slide explanations in the Lecture Review Dashboard.
5. **Privacy-Preserving Local AI Polishing:** Run an on-device AI model locally to clean up phonetic/Taglish transcription errors and structure lecture notes into clear bullet points, while always preserving the original raw transcript.
6. **Zero Cloud Dependency:** Store all data locally in IndexedDB with zero mandatory cloud subscriptions or server-side data processing.

---

## System / Topic Description

### Detailed Description
JotDown allows students to seamlessly keep track of lecture notes alongside what the lecturer said and showed. Designed specifically for students attending lectures over Google Meet, JotDown operates in three core steps: **Capture, Synchronization, and Review**.

#### 1. Capture
When the student starts a capture session from the JotDown popup before or during a lecture, JotDown monitors the meeting in real-time through an adaptive, privacy-first pipeline:
* **Hybrid Speech Transcription:** Real-time caption scraping directly from Google Meet's DOM with zero CPU/GPU overhead during the call, including complete speaker name and avatar attribution. If live captions are turned off or unavailable, JotDown gracefully falls back to an in-browser Whisper-Tiny model running in an MV3 Offscreen document.
* **Adaptive Visual Engine:** Continuously monitors the presentation `<video>` element using a 32×32 grayscale luminance differential engine (>12% delta with 3.0s dwell filter). If no presentation is shared (oral lecture or camera grid), JotDown captures the meeting stage for Slide 1 and automatically creates clean 5-minute discussion chapters to avoid monolithic unreadable blocks without webcam flicker spam.

#### 2. Synchronization
Every piece of content captured by JotDown (transcript segments, speaker labels, and slide snapshots) is tagged with a relative session timestamp ($\Delta t$). Using these timestamps, JotDown correlates transcript segments with the active slide or discussion chapter on screen. Instead of a long, unorganized wall of text, students receive an organized, slide-by-slide breakdown where every slide is paired with its specific verbal explanation and identified speaker.

#### 3. Review
The Lecture Review Dashboard displays all captured slides alongside their corresponding explanations in a dedicated workspace tab. On-demand, JotDown runs a lightweight, quantized language model powered by **Transformers.js (using WebGPU where available, with WebAssembly fallback)**. 
* **Taglish & Tech Normalizer:** Before summarization, a specialized phonetic normalizer in `polishWorker.ts` maps common ASR errors (e.g., *upper Tower* $\rightarrow$ `AppBar`, *opposel* $\rightarrow$ `proposal`, *platter* $\rightarrow$ `Flutter`, `Scaffold`, `BottomNavigationBar`, `SDG`) so the local AI produces strictly grounded, hallucination-free study notes.
* **Speaker-Attributed View:** The raw transcript tab and exported PDF/Markdown reports clearly isolate speaker dialogue with colored initials badges and names.
* **Data Integrity:** The original raw transcript is always preserved in parallel for verification. All transcripts, screenshots, and processed notes are stored securely on the student's device using **IndexedDB**.

---

### Purpose
JotDown's goal is to provide an accessible, lightweight, and privacy-focused lecture companion that bridges the gap between spoken explanations and visual presentation slides.

The project aims to:
* **Reduce Cognitive Overload:** Free students from the burden of simultaneously writing notes, screenshotting slides, and listening, allowing them to focus entirely on learning.
* **Streamline Lecture Review:** Make studying faster, simpler, and more organized by keeping slides and accompanying explanations strictly unified.
* **Protect Student Privacy:** Store and process all lecture artifacts locally on the user's device rather than uploading classroom discussions to external servers.
* **Ensure Financial Accessibility:** Eliminate mandatory AI subscriptions or cloud fees, making the tool freely accessible to all students regardless of financial background.

**Primary Users:**
* College and university students attending virtual lectures via Google Meet.
* Students who struggle with simultaneous listening and note-taking.
* Students who frequently review lecture slides and discussions for exams and assignments.

---

### Main Concept
The core concept of the project is **Slide-Anchored Lecture Notes**. JotDown treats each presentation slide as an anchor point and binds all spoken explanations delivered during that slide's duration directly to it using timestamps.

This concept is supported by three guiding principles:
1. **Automation over Manual Effort:** Capture runs silently in the background so students never have to manually take screenshots or rush their notes.
2. **Local-First Privacy:** All storage, processing, and AI note polishing run on the student's machine.
3. **Data Integrity:** AI polishing enhances and structures the notes without overwriting the original raw transcript, ensuring students can always cross-reference original wording.

---

### Intended Functionality

| Feature | Description |
| :--- | :--- |
| **One-Click Lecture Capture** | Start and stop capturing directly from the Chrome extension popup before or during a lecture. |
| **Automatic Transcript Capture** | Collect Google Meet live captions (with speaker attribution) and speech transcripts in real-time. |
| **Automatic Slide Snapshots** | Detect slide transitions automatically and capture clean presentation snapshots. |
| **Synchronized Notes and Slides** | Temporally associate spoken transcript segments with their corresponding slide snapshots using timestamps. |
| **Lecture Review Dashboard** | Open a dedicated workspace tab to browse captured slides alongside their matched explanations. |
| **AI-Assisted Note Polishing** | Utilize a lightweight local AI model (Transformers.js with WebGPU/WASM) to clean up transcription typos and summarize notes, while preserving the raw transcript. |
| **Local Data Storage** | Persist all captured transcripts, slide images, and processed notes on the user's device via IndexedDB. |

---

### Typical User Flow
1. **Join & Activate:** The student joins a Google Meet lecture and clicks the JotDown extension icon in the Chrome toolbar.
2. **Start Session:** The student clicks **"Start Capture"**. JotDown begins collecting captions and watching the shared presentation for slide changes.
3. **Automatic Recording:** As the instructor teaches, slide transitions trigger automatic snapshots, and spoken words are timestamped and linked to the active slide.
4. **End Session:** When the lecture concludes, the student clicks **"Stop & Review"**. All session data is safely committed to local IndexedDB.
5. **Review & Polish:** The student opens the Lecture Review Dashboard, browses through slides with synchronized notes, and can click **"Polish with Local AI"** to generate clean, structured study points.
6. **Study & Search:** When preparing for quizzes or exams, the student returns to the dashboard to quickly locate any specific slide and review its exact explanation.
