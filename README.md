# JotDown

**A Local-First AI Lecture Note Taker Chrome Extension**

JotDown is an AI-assisted Chrome extension designed for students attending online lectures on Google Meet. It automatically pairs presentation slides with live lecture transcripts, generating synchronized, slide-linked study notes entirely on the student's device without requiring a meeting bot or cloud subscriptions.

---

## 1. Problem Statement

Students attending virtual classes often struggle to divide attention between active listening, slide transitions, and note-taking. Existing meeting assistant tools typically require invasive third-party bots to join the call, send audio to remote servers, or lock features behind recurring subscriptions. 

JotDown solves this by operating as a local-first browser extension:
- No bot joins the meeting.
- Captures live presentation slides and meeting captions directly within the browser tab.
- Processes and stores all lecture content locally on the student's device.

---

## 2. Key Capabilities

### Chrome Extension (Manifest V3)
- **Toolbar Action Popup:** Quick-access interface displaying active tab detection, subject suggestions, value badges (No Bot, On-Device, Free), slide counters, and capture controls.
- **Session Permission Confirmation:** Enforces ethical capture reminders ensuring students confirm personal-study usage and provides a pre-formatted permission request notice to share with instructors.
- **Onboarding and Privacy Review:** Double confirmation modal summarizing captured streams, non-captured streams (no microphone/camera recording), and local device boundaries.

### In-Call Capture Overlay
- **Draggable Floating Indicator:** Lightweight, unobtrusive in-call status pill indicating active/paused state, slide count, and elapsed duration. Students can drag and reposition the pill anywhere on the screen during a lecture.
- **In-Call Actions:** Quick pause/resume toggling, single-click slide bookmarking with instant feedback toast, and safe stop controls.
- **Confirmation Guardrails:** Stop and review confirmation dialog preventing accidental session terminations and confirming data retention.

### Lecture Review Dashboard
- **Slide Carousel & Timeline:** Interactive slide viewer mapping each lecture slide to its corresponding timestamp and discussion segment.
- **Slide-Linked Content Tabs:** Seamless switching between AI-polished lecture notes, raw verbatim transcripts, and personal student notes.
- **Rich Editor Controls:** Inline formatting toolbar (bold, italic, underline, highlight, lists) and local editing with change persistence.
- **Reading Appearance Customizer:** Dedicated typography and accessibility controls including font family, size, line height, contrast mode, and paper tint.
- **Student Library & Search:** Searchable repository of past lectures with keyword filtering, tag management, and local backup/restore capabilities.

---

## 3. Technology Stack

| Layer | Technology |
|---|---|
| Browser Extension | Chrome Extension Manifest V3 |
| Web Application | React 19, TypeScript |
| Build Tool | Vite 8 with Multi-Page Rollup Bundling |
| Styling | Tailwind CSS v4, Custom Design Tokens |
| Icons | Lucide React |
| DOM Encapsulation | Shadow DOM for Host-Page Isolation |
| Storage | Browser Local Storage / IndexedDB |

---

## 4. Architecture Overview

JotDown consists of three integrated components:

1. **Toolbar Popup (`popup.html` / `src/popup/`):** React-based entry point for configuring subject metadata and initiating capture.
2. **In-Call Content Script (`public/content.js`):** Injected into active meeting tabs via isolated Shadow DOM, preventing interference from host website styles and scripts.
3. **Review Dashboard (`index.html` / `src/App.tsx`):** Comprehensive standalone workspace for reviewing, editing, searching, and exporting synchronized lecture notes.

---

## 5. Development and Installation

### Prerequisites
- Node.js (version 20 or higher recommended)
- npm or pnpm
- Google Chrome (or any Chromium-based browser)

### Setup Instructions

1. **Clone the repository:**
   ```bash
   git clone https://github.com/kuroi17/JotDown.git
   cd JotDown
   ```

2. **Install dependencies:**
   ```bash
   npm install
   ```

3. **Start the local development server:**
   ```bash
   npm run dev
   ```
   Open `http://localhost:8443` in your browser to inspect the standalone review dashboard.

4. **Build the Chrome Extension:**
   ```bash
   npm run build
   ```
   The production-ready extension assets and web dashboard will be compiled into the `dist/` directory.

### Loading the Extension in Google Chrome

1. Open Google Chrome and navigate to `chrome://extensions/`.
2. Enable **Developer mode** using the toggle switch in the upper right corner.
3. Click the **Load unpacked** button in the top left.
4. Select the `dist` folder located inside the project directory.
5. The JotDown icon will appear in your Chrome toolbar. Pin it for quick access during lectures.

---

## 6. Project Structure

```
JotDown/
├── dist/                      # Compiled production extension build
├── docs/                      # PRD, HCI guidelines, and project specifications
├── public/
│   ├── background.js          # Manifest V3 service worker
│   ├── content.js             # In-call draggable pill and modal overlay
│   ├── manifest.json          # Chrome extension manifest
│   ├── favicon.png
│   └── icons/                 # Extension toolbar icons (16px, 48px, 128px)
├── src/
│   ├── popup/                 # Toolbar action popup React components
│   │   ├── Popup.tsx
│   │   └── main.tsx
│   ├── App.tsx                # Lecture review dashboard application
│   ├── data.ts                # Lecture dataset and mock state
│   ├── index.css              # Global styles and design system variables
│   └── main.tsx               # Dashboard root entry point
├── index.html                 # Dashboard web application HTML
├── popup.html                 # Extension toolbar popup HTML
├── package.json
├── tsconfig.json
└── vite.config.ts             # Multi-page build configuration
```

---

## 7. License and Academic Context

Developed for academic demonstration and research purposes under the Human-Computer Interaction (HCI) and Web Systems curriculum. All captured data remains strictly on the student device.
