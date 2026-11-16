JotDown
An AI-Assisted Google Meet Lecture Capture Chrome Extension
1. The Problem
Students attending online lectures through Google Meet often struggle to take notes while listening to their instructors and following presentation slides. Important explanations are missed, screenshots are taken manually, and lecture notes become disconnected from the slides being discussed.
As a result, reviewing recorded lectures and understanding specific topics can become time-consuming and inconvenient.
2. The Solution
JotDown is a lightweight Chrome extension designed to automatically capture and synchronize Google Meet lecture transcripts and presentation slides in real time.
Instead of manually taking notes and screenshots, students can simply start the extension before or during their lecture. After the meeting, they can revisit their captured slides alongside the corresponding lecture explanations in one organized workspace.
The product will prioritize local-first processing and storage to keep lecture data private, with no mandatory cloud AI subscription.
3. Core Features
One-Click Lecture Capture – Start and stop lecture capturing directly through the Chrome extension popup.
Automatic Transcript Capture – Collect Google Meet live captions or generate transcripts through speech-to-text.
Speaker-Aware Transcript Identification – Automatically identify and display speaker names (instructor vs. student questions) alongside speech in a chat-like format.
Automatic Slide Snapshots – Detect slide changes and automatically capture relevant presentation slides.
Synchronized Notes and Slides – Associate transcript segments with their corresponding slide snapshots using timestamps.
Lecture Review Dashboard – Open a dedicated tab to browse captured slides and their corresponding explanations.
AI-Assisted Note Polishing – Use a lightweight local AI model to clean up transcription errors and organize lecture explanations while preserving the original raw transcript.
Local Data Storage – Keep captured transcripts, screenshots, and processed notes on the user's device.
4. Target Market
College and university students attending online lectures.
Students who struggle with simultaneous note-taking and listening.
Students who frequently review lecture presentations and recorded discussions.
Initial scope: Google Meet users only, focusing on students rather than supporting multiple meeting platforms.
5. Proposed Technology Stack
Component
Technology
Browser Extension
Chrome Extension Manifest V3
Frontend
React + TypeScript
Styling
Tailwind CSS
Extension UI
Chrome Popup / Side Panel API
Backend / Processing
JavaScript / TypeScript
Local Database
IndexedDB
Slide Capture
Chrome Tab Capture / Screenshot APIs
Speech-to-Text
Local speech recognition model
Local AI
Transformers.js + WebGPU / WASM
AI Models
Lightweight, quantized language models
Build Tool
Vite

6. Project Goal
To provide students with a lightweight, accessible, and privacy-focused lecture companion that automatically connects presentation slides with their corresponding spoken explanations, making lecture review easier, faster, and more organized.

