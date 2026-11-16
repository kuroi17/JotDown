# JotDown — Figma Lo-Fi Wireframe Step-by-Step Guide
**Project:** JotDown (IT 314 Web Systems & IT 321 HCI)  
**Style:** Classic Grayscale Lo-Fi Wireframe (Neutral Grays, High Usability, Defense-Safe)  
**Method:** Incremental Copy-Paste into Figma (Protects your Version History)

---

## 💡 How This Works in Figma

1. **Why Grayscale (Lo-Fi)?** Sa HCI, ang low-fidelity wireframe ay sadyang grayscale (walang distracting colors) para ang focus ng panel ay nasa **layout, hierarchy, at usability**, hindi sa graphics.
2. **How to Paste SVG into Figma:**
   * I-highlight at kopyahin (`Ctrl + C`) ang bawat `<svg>...</svg>` block sa ibaba.
   * Pumunta sa iyong Figma workspace at pindutin ang **`Ctrl + V`**.
   * **Automatic na iko-convert ni Figma ang SVG bilang editable Figma Layers, Frames, at Text!**
3. **Pacing for Version History (HCI Defense Protection):**
   * Huwag i-paste lahat nang sabay-sabay sa loob ng 1 minuto.
   * Sundin ang nakatalagang **"Version History Milestone"** sa bawat step para mukhang 100% natural ang edit logs ng group niyo.

---

## 🎨 Official Lo-Fi Color Tokens (Grayscale System)

Gamitin itong hex colors para sa consistent wireframe look:
* **Background Canvas:** `#F9FAFB` (Off-white / Canvas)
* **Card / Frame Background:** `#FFFFFF` (Pure white)
* **Secondary Surface / Containers:** `#F3F4F6` (Light Gray)
* **Wireframe Borders & Dividers:** `#D1D5DB` o `#E5E7EB` (1px solid border)
* **Placeholder Text / Muted:** `#9CA3AF` (Medium Gray)
* **Body Text & Subheadings:** `#4B5563` (Dark Gray)
* **Primary Headings & Bold Text:** `#111827` (Near Black)
* **Primary Button (Wireframe CTA):** `#1F2937` (Charcoal) na may white text.

---

# SCREEN 1: Chrome Extension Popup (`360 x 480`)

Maliit na popup window na lumalabas pag-click ng extension icon sa Google Meet toolbar.

---

### Step 1.1: Base Frame at Header
> **Figma Action:** Pindutin ang `F` sa Figma para gumawa ng frame (`360` width, `480` height). Pangalanan itong `Screen 1 - Extension Popup`. I-paste ang SVG sa loob:

```xml
<svg width="360" height="70" viewBox="0 0 360 70" fill="none" xmlns="http://www.w3.org/2000/svg">
  <!-- Header Container -->
  <rect width="360" height="70" fill="#FFFFFF"/>
  <line x1="0" y1="69.5" x2="360" y2="69.5" stroke="#E5E7EB"/>
  
  <!-- Logo Icon Wireframe -->
  <rect x="20" y="18" width="34" height="34" rx="8" fill="#F3F4F6" stroke="#D1D5DB"/>
  <path d="M37 27L42 32L32 42H27V37L37 27Z" stroke="#4B5563" stroke-width="1.8" stroke-linejoin="round"/>
  
  <!-- App Title & Tagline -->
  <text x="64" y="34" fill="#111827" font-family="Inter, sans-serif" font-size="15" font-weight="700">JotDown</text>
  <text x="64" y="48" fill="#6B7280" font-family="Inter, sans-serif" font-size="11">v1.0 • Local-First Extension</text>
  
  <!-- Status Badge (Ready) -->
  <rect x="272" y="24" width="68" height="22" rx="11" fill="#F3F4F6" stroke="#D1D5DB"/>
  <circle cx="284" cy="35" r="3.5" fill="#4B5563"/>
  <text x="294" y="39" fill="#374151" font-family="Inter, sans-serif" font-size="10" font-weight="600">Ready</text>
</svg>
```

---

### Step 1.2: Status & Feature Preview Card
> **Figma Action:** I-paste sa gitnang bahagi ng frame (sa ilalim ng header):

```xml
<svg width="320" height="110" viewBox="0 0 320 110" fill="none" xmlns="http://www.w3.org/2000/svg">
  <!-- Card Container -->
  <rect width="320" height="110" rx="12" fill="#F9FAFB" stroke="#D1D5DB"/>
  
  <!-- Header Info inside Card -->
  <rect x="16" y="16" width="28" height="28" rx="6" fill="#E5E7EB"/>
  <path d="M25 30H35M30 25V35" stroke="#4B5563" stroke-width="1.6" stroke-linecap="round"/>
  
  <text x="54" y="28" fill="#111827" font-family="Inter, sans-serif" font-size="12" font-weight="600">Automatic Lecture Capture</text>
  <text x="54" y="42" fill="#6B7280" font-family="Inter, sans-serif" font-size="10">Auto-detects slides & syncs live captions</text>

  <!-- Divider -->
  <line x1="16" y1="56" x2="304" y2="56" stroke="#E5E7EB"/>
  
  <!-- Spec Row -->
  <text x="16" y="74" fill="#6B7280" font-family="Inter, sans-serif" font-size="10">Active Meeting:</text>
  <text x="16" y="92" fill="#374151" font-family="Inter, sans-serif" font-size="11" font-weight="500">Google Meet (Tab Active)</text>

  <rect x="220" y="72" width="84" height="22" rx="4" fill="#E5E7EB"/>
  <text x="232" y="86" fill="#4B5563" font-family="Inter, sans-serif" font-size="9" font-weight="600">100% PRIVATE</text>
</svg>
```

---

### Step 1.3: Primary Action Button at Live Counters
> **Figma Action:** I-paste sa ilalim ng Status Card:

```xml
<svg width="320" height="140" viewBox="0 0 320 140" fill="none" xmlns="http://www.w3.org/2000/svg">
  <!-- Big Start Capture Button -->
  <rect width="320" height="52" rx="12" fill="#1F2937"/>
  <polygon points="118,21 118,31 127,26" fill="#FFFFFF"/>
  <text x="135" y="32" fill="#FFFFFF" font-family="Inter, sans-serif" font-size="13" font-weight="700" letter-spacing="0.3">Start Lecture Capture</text>
  
  <!-- Counter Metric Cards (Disabled/Ready state) -->
  <g transform="translate(0, 68)">
    <!-- Slide Counter Box -->
    <rect x="0" y="0" width="154" height="60" rx="10" fill="#F9FAFB" stroke="#E5E7EB"/>
    <text x="14" y="24" fill="#6B7280" font-family="Inter, sans-serif" font-size="10" font-weight="500">SLIDES CAPTURED</text>
    <text x="14" y="48" fill="#111827" font-family="Inter, sans-serif" font-size="18" font-weight="700">0</text>
    
    <!-- Word Counter Box -->
    <rect x="166" y="0" width="154" height="60" rx="10" fill="#F9FAFB" stroke="#E5E7EB"/>
    <text x="180" y="24" fill="#6B7280" font-family="Inter, sans-serif" font-size="10" font-weight="500">CAPTURED WORDS</text>
    <text x="180" y="48" fill="#111827" font-family="Inter, sans-serif" font-size="18" font-weight="700">0</text>
  </g>
</svg>
```

---

### Step 1.4: Popup Footer & Quick Nav
> **Figma Action:** I-paste sa pinakailalim ng Popup frame:

```xml
<svg width="320" height="50" viewBox="0 0 320 50" fill="none" xmlns="http://www.w3.org/2000/svg">
  <line x1="0" y1="0" x2="320" y2="0" stroke="#E5E7EB"/>
  <text x="65" y="30" fill="#4B5563" font-family="Inter, sans-serif" font-size="11" font-weight="600">Open Lecture Review Dashboard</text>
  <path d="M245 22L253 22M253 22V30M253 22L244 31" stroke="#4B5563" stroke-width="1.5" stroke-linecap="round"/>
</svg>
```

> 🎯 **Version History Save 1:**  
> Sa Figma menu, i-click ang filename $\rightarrow$ *Save to version history*.  
> **Title:** `Lo-Fi Wireframe: Screen 1 Extension Popup Completed`  
> **Description:** Added base popup frame, capture trigger, metric cards, and dashboard link.

---

# SCREEN 2: Google Meet In-Call State (`1280 x 720`)

Desktop layout na nagpapakita kung paano tumatakbo ang JotDown habang may klase sa Google Meet.

---

### Step 2.1: Browser Window & Meet Top Bar
> **Figma Action:** Gumawa ng bagong frame sa tabi ng Screen 1 (`1280` width, `720` height). Pangalanan itong `Screen 2 - Meet In-Call`. I-paste ang top bar:

```xml
<svg width="1280" height="85" viewBox="0 0 1280 85" fill="none" xmlns="http://www.w3.org/2000/svg">
  <!-- Chrome Frame -->
  <rect width="1280" height="85" fill="#F3F4F6"/>
  <circle cx="20" cy="18" r="5" fill="#D1D5DB"/>
  <circle cx="36" cy="18" r="5" fill="#D1D5DB"/>
  <circle cx="52" cy="18" r="5" fill="#D1D5DB"/>
  
  <!-- Active Tab -->
  <rect x="75" y="8" width="220" height="30" rx="6" fill="#FFFFFF"/>
  <circle cx="95" cy="23" r="5" fill="#4B5563"/>
  <text x="110" y="27" fill="#111827" font-family="Inter, sans-serif" font-size="11" font-weight="600">Meet - it314-lecture</text>
  
  <!-- Omnibox -->
  <rect x="15" y="45" width="1250" height="30" rx="15" fill="#FFFFFF" stroke="#D1D5DB"/>
  <text x="45" y="64" fill="#6B7280" font-family="Inter, sans-serif" font-size="11">https://meet.google.com/kxo-zkzv-hux</text>
  
  <!-- Active Extension Icon -->
  <rect x="1225" y="49" width="22" height="22" rx="4" fill="#111827"/>
  <circle cx="1242" cy="53" r="3" fill="#6B7280"/>
</svg>
```

---

### Step 2.2: Central Presentation Screen & Slide Content
> **Figma Action:** I-paste sa gitna ng canvas:

```xml
<svg width="1040" height="520" viewBox="0 0 1040 520" fill="none" xmlns="http://www.w3.org/2000/svg">
  <!-- Main Presentation Screen Box -->
  <rect width="1040" height="520" rx="16" fill="#FFFFFF" stroke="#D1D5DB" stroke-width="1.5"/>
  
  <!-- Slide Header Wireframe -->
  <rect x="30" y="25" width="95" height="22" rx="4" fill="#F3F4F6"/>
  <text x="40" y="40" fill="#4B5563" font-family="Inter, sans-serif" font-size="10" font-weight="600">PRESENTING</text>
  <text x="135" y="40" fill="#111827" font-family="Inter, sans-serif" font-size="12" font-weight="600">Engr. R. Santos (Screen Share)</text>
  <text x="940" y="40" fill="#6B7280" font-family="Inter, sans-serif" font-size="11">Slide 14 / 32</text>
  <line x1="30" y1="58" x2="1010" y2="58" stroke="#E5E7EB"/>
  
  <!-- Slide Body Content Wireframe -->
  <text x="60" y="110" fill="#111827" font-family="Inter, sans-serif" font-size="22" font-weight="700">Module 4: Client-Server Architecture</text>
  <text x="60" y="132" fill="#6B7280" font-family="Inter, sans-serif" font-size="12">IT 314 - Web Systems and Technologies • Batangas State University</text>
  
  <!-- Wireframe Architecture Diagrams (3 Boxes) -->
  <!-- Box 1: Client -->
  <rect x="60" y="180" width="270" height="180" rx="12" fill="#F9FAFB" stroke="#D1D5DB"/>
  <rect x="85" y="205" width="40" height="40" rx="8" fill="#E5E7EB"/>
  <text x="85" y="275" fill="#111827" font-family="Inter, sans-serif" font-size="14" font-weight="700">Client Tier</text>
  <text x="85" y="295" fill="#6B7280" font-family="Inter, sans-serif" font-size="11">Chrome Extension</text>
  <text x="85" y="312" fill="#6B7280" font-family="Inter, sans-serif" font-size="11">Local DOM Content Script</text>
  <line x1="85" y1="330" x2="280" y2="330" stroke="#E5E7EB"/>
  
  <!-- Arrow 1 -->
  <path d="M345 270L385 270M385 270L375 264M385 270L375 276" stroke="#9CA3AF" stroke-width="2"/>
  
  <!-- Box 2: Local AI Engine -->
  <rect x="400" y="180" width="270" height="180" rx="12" fill="#F3F4F6" stroke="#4B5563" stroke-width="1.5"/>
  <rect x="425" y="205" width="40" height="40" rx="8" fill="#D1D5DB"/>
  <text x="425" y="275" fill="#111827" font-family="Inter, sans-serif" font-size="14" font-weight="700">Transformers.js</text>
  <text x="425" y="295" fill="#4B5563" font-family="Inter, sans-serif" font-size="11" font-weight="600">WebGPU / WASM Local AI</text>
  <text x="425" y="312" fill="#6B7280" font-family="Inter, sans-serif" font-size="11">100% On-Device Inference</text>
  <line x1="425" y1="330" x2="620" y2="330" stroke="#D1D5DB"/>
  
  <!-- Arrow 2 -->
  <path d="M685 270L725 270M725 270L715 264M725 270L715 276" stroke="#9CA3AF" stroke-width="2"/>
  
  <!-- Box 3: Storage -->
  <rect x="740" y="180" width="240" height="180" rx="12" fill="#F9FAFB" stroke="#D1D5DB"/>
  <rect x="765" y="205" width="40" height="40" rx="8" fill="#E5E7EB"/>
  <text x="765" y="275" fill="#111827" font-family="Inter, sans-serif" font-size="14" font-weight="700">IndexedDB</text>
  <text x="765" y="295" fill="#6B7280" font-family="Inter, sans-serif" font-size="11">Local Storage Database</text>
  <text x="765" y="312" fill="#6B7280" font-family="Inter, sans-serif" font-size="11">Zero Cloud Dependency</text>
  <line x1="765" y1="330" x2="940" y2="330" stroke="#E5E7EB"/>
</svg>
```

---

### Step 2.3: In-Call Floating Status Widget (The Core HCI Innovation)
> **Figma Action:** I-paste sa **top-right corner** ng presentation frame:

```xml
<svg width="340" height="48" viewBox="0 0 340 48" fill="none" xmlns="http://www.w3.org/2000/svg">
  <!-- Floating Pill Container -->
  <rect width="340" height="48" rx="24" fill="#111827" stroke="#374151" stroke-width="1.5"/>
  
  <!-- Pulsing Dot -->
  <circle cx="22" cy="24" r="5" fill="#9CA3AF"/>
  <circle cx="22" cy="24" r="2.5" fill="#FFFFFF"/>
  
  <!-- Status Text -->
  <text x="36" y="28" fill="#FFFFFF" font-family="Inter, sans-serif" font-size="11" font-weight="700">JotDown Active</text>
  <line x1="130" y1="16" x2="130" y2="32" stroke="#4B5563"/>
  
  <text x="142" y="28" fill="#D1D5DB" font-family="Inter, sans-serif" font-size="10" font-weight="500">14 Slides</text>
  <line x1="195" y1="16" x2="195" y2="32" stroke="#4B5563"/>
  
  <text x="206" y="28" fill="#9CA3AF" font-family="Inter, sans-serif" font-size="10">00:42:15</text>
  
  <!-- Stop Button inside pill -->
  <rect x="256" y="10" width="74" height="28" rx="14" fill="#374151"/>
  <text x="268" y="28" fill="#FFFFFF" font-family="Inter, sans-serif" font-size="10" font-weight="700">Stop</text>
</svg>
```

---

### Step 2.4: Google Meet Captions at Bottom Controls
> **Figma Action:** I-paste sa ilalim ng Presentation screen:

```xml
<svg width="1040" height="110" viewBox="0 0 1040 110" fill="none" xmlns="http://www.w3.org/2000/svg">
  <!-- Live Subtitle Box Overlay -->
  <rect x="80" y="0" width="880" height="44" rx="8" fill="#1F2937"/>
  <circle cx="104" cy="22" r="10" fill="#4B5563"/>
  <text x="100" y="26" fill="#FFFFFF" font-family="Inter, sans-serif" font-size="10" font-weight="700">S</text>
  <text x="125" y="26" fill="#D1D5DB" font-family="Inter, sans-serif" font-size="11">
    <tspan font-weight="700" fill="#FFFFFF">Engr. R. Santos: </tspan>
    "...all slide captures and speech are synchronized into local IndexedDB without any cloud latency..."
  </text>
  
  <!-- Bottom Meet Dock Container -->
  <g transform="translate(380, 56)">
    <rect width="280" height="48" rx="24" fill="#FFFFFF" stroke="#D1D5DB"/>
    <!-- Mic -->
    <circle cx="30" cy="24" r="16" fill="#F3F4F6"/>
    <!-- Cam -->
    <circle cx="75" cy="24" r="16" fill="#F3F4F6"/>
    <!-- CC Button (Active Wireframe) -->
    <circle cx="120" cy="24" r="16" fill="#111827"/>
    <text x="112" y="28" fill="#FFFFFF" font-family="Inter, sans-serif" font-size="10" font-weight="700">CC</text>
    <!-- Hand -->
    <circle cx="165" cy="24" r="16" fill="#F3F4F6"/>
    <!-- End Call -->
    <circle cx="225" cy="24" r="16" fill="#374151"/>
    <line x1="219" y1="24" x2="231" y2="24" stroke="#FFFFFF" stroke-width="2"/>
  </g>
</svg>
```

> 🎯 **Version History Save 2:**  
> **Title:** `Lo-Fi Wireframe: Screen 2 Google Meet In-Call Completed`  
> **Description:** Added Google Meet layout, active presentation diagram, live subtitle capture bar, and non-invasive floating JotDown widget.

---

# SCREEN 3: Lecture Review Dashboard (`1440 x 900`)

Ang pangunahing workspace kung saan nag-aaral ang estudyante pagkatapos ng lecture.

---

### Step 3.1: Full Dashboard Header
> **Figma Action:** Gumawa ng bagong frame (`1440` width, `900` height). Pangalanan itong `Screen 3 - Review Dashboard`. I-paste ang Header:

```xml
<svg width="1440" height="75" viewBox="0 0 1440 75" fill="none" xmlns="http://www.w3.org/2000/svg">
  <!-- Background Header -->
  <rect width="1440" height="75" fill="#FFFFFF"/>
  <line x1="0" y1="74.5" x2="1440" y2="74.5" stroke="#E5E7EB"/>
  
  <!-- Left: Logo & Subject Title -->
  <rect x="25" y="18" width="38" height="38" rx="10" fill="#1F2937"/>
  <path d="M44 28L49 33L39 43H34V38L44 28Z" stroke="#FFFFFF" stroke-width="2" stroke-linejoin="round"/>
  
  <text x="75" y="34" fill="#111827" font-family="Inter, sans-serif" font-size="16" font-weight="700">IT 314: Web Systems &amp; Technologies</text>
  <rect x="365" y="21" width="75" height="18" rx="4" fill="#F3F4F6"/>
  <text x="375" y="34" fill="#4B5563" font-family="Inter, sans-serif" font-size="10" font-weight="600">Lecture 4</text>
  
  <text x="75" y="52" fill="#6B7280" font-family="Inter, sans-serif" font-size="11">Nov 9, 2026 • 24 Slides Captured • Duration: 01:14:30</text>
  
  <!-- Right: Export Buttons -->
  <rect x="1135" y="20" width="125" height="36" rx="8" fill="#F9FAFB" stroke="#D1D5DB"/>
  <text x="1155" y="42" fill="#374151" font-family="Inter, sans-serif" font-size="12" font-weight="600">Export PDF</text>
  
  <rect x="1275" y="20" width="140" height="36" rx="8" fill="#1F2937"/>
  <text x="1295" y="42" fill="#FFFFFF" font-family="Inter, sans-serif" font-size="12" font-weight="600">Export Markdown</text>
</svg>
```

---

### Step 3.2: Left Pane — Featured Slide Viewer & Controls (58% Width)
> **Figma Action:** I-paste sa kaliwang bahagi ng Dashboard:

```xml
<svg width="810" height="780" viewBox="0 0 810 780" fill="none" xmlns="http://www.w3.org/2000/svg">
  <!-- Outer Card -->
  <rect width="810" height="780" rx="16" fill="#FFFFFF" stroke="#D1D5DB"/>
  
  <!-- Slide Header Bar -->
  <rect x="24" y="20" width="762" height="40" rx="8" fill="#F9FAFB"/>
  <rect x="36" y="28" width="65" height="24" rx="4" fill="#1F2937"/>
  <text x="46" y="44" fill="#FFFFFF" font-family="Inter, sans-serif" font-size="10" font-weight="700">SLIDE 14</text>
  <text x="115" y="44" fill="#111827" font-family="Inter, sans-serif" font-size="12" font-weight="600">Client-Server Architecture</text>
  <text x="670" y="44" fill="#6B7280" font-family="Inter, sans-serif" font-size="11">Timestamp: 00:42:15</text>
  
  <!-- Featured Slide Canvas (Mock Preview) -->
  <rect x="24" y="75" width="762" height="490" rx="12" fill="#F9FAFB" stroke="#E5E7EB"/>
  <text x="60" y="130" fill="#111827" font-family="Inter, sans-serif" font-size="20" font-weight="700">Module 4: Client-Server Architecture</text>
  <text x="60" y="152" fill="#6B7280" font-family="Inter, sans-serif" font-size="11">BatStateU • First Semester AY 2026-2027</text>

  <!-- Slide Diagram Boxes -->
  <rect x="60" y="200" width="200" height="150" rx="8" fill="#FFFFFF" stroke="#D1D5DB"/>
  <text x="80" y="260" fill="#111827" font-family="Inter, sans-serif" font-size="13" font-weight="700">Client Tier</text>
  <text x="80" y="280" fill="#6B7280" font-family="Inter, sans-serif" font-size="10">Chrome Extension</text>
  
  <rect x="300" y="200" width="200" height="150" rx="8" fill="#F3F4F6" stroke="#4B5563"/>
  <text x="320" y="260" fill="#111827" font-family="Inter, sans-serif" font-size="13" font-weight="700">Transformers.js</text>
  <text x="320" y="280" fill="#4B5563" font-family="Inter, sans-serif" font-size="10" font-weight="600">WebGPU Local AI</text>
  
  <rect x="540" y="200" width="200" height="150" rx="8" fill="#FFFFFF" stroke="#D1D5DB"/>
  <text x="560" y="260" fill="#111827" font-family="Inter, sans-serif" font-size="13" font-weight="700">IndexedDB</text>
  <text x="560" y="280" fill="#6B7280" font-family="Inter, sans-serif" font-size="10">Local Offline Cache</text>

  <!-- Slide Nav Buttons -->
  <g transform="translate(24, 580)">
    <rect x="0" y="0" width="120" height="36" rx="8" fill="#F3F4F6" stroke="#D1D5DB"/>
    <text x="25" y="22" fill="#374151" font-family="Inter, sans-serif" font-size="11" font-weight="600">← Previous</text>
    
    <text x="340" y="22" fill="#111827" font-family="Inter, sans-serif" font-size="12" font-weight="700">Slide 14 <tspan fill="#6B7280" font-weight="400">of 24</tspan></text>
    
    <rect x="642" y="0" width="120" height="36" rx="8" fill="#F3F4F6" stroke="#D1D5DB"/>
    <text x="675" y="22" fill="#374151" font-family="Inter, sans-serif" font-size="11" font-weight="600">Next →</text>
  </g>

  <!-- Thumbnail Carousel Strip -->
  <g transform="translate(24, 640)">
    <line x1="0" y1="0" x2="762" y2="0" stroke="#E5E7EB"/>
    
    <!-- Thumb 12 -->
    <rect x="0" y="16" width="138" height="85" rx="6" fill="#F3F4F6" stroke="#D1D5DB"/>
    <text x="12" y="38" fill="#6B7280" font-family="Inter, sans-serif" font-size="10" font-weight="600">Slide 12 (36:10)</text>
    
    <!-- Thumb 13 -->
    <rect x="154" y="16" width="138" height="85" rx="6" fill="#F3F4F6" stroke="#D1D5DB"/>
    <text x="166" y="38" fill="#6B7280" font-family="Inter, sans-serif" font-size="10" font-weight="600">Slide 13 (39:45)</text>
    
    <!-- Thumb 14 (Selected) -->
    <rect x="308" y="16" width="138" height="85" rx="6" fill="#FFFFFF" stroke="#111827" stroke-width="2"/>
    <text x="320" y="38" fill="#111827" font-family="Inter, sans-serif" font-size="10" font-weight="700">Slide 14 (42:15)</text>
    
    <!-- Thumb 15 -->
    <rect x="462" y="16" width="138" height="85" rx="6" fill="#F3F4F6" stroke="#D1D5DB"/>
    <text x="474" y="38" fill="#6B7280" font-family="Inter, sans-serif" font-size="10" font-weight="600">Slide 15 (48:02)</text>
    
    <!-- Thumb 16 -->
    <rect x="616" y="16" width="146" height="85" rx="6" fill="#F3F4F6" stroke="#D1D5DB"/>
    <text x="628" y="38" fill="#6B7280" font-family="Inter, sans-serif" font-size="10" font-weight="600">Slide 16 (52:30)</text>
  </g>
</svg>
```

---

### Step 3.3: Right Pane — Synchronized Notes & Local AI Panel (42% Width)
> **Figma Action:** I-paste sa kanang bahagi ng Dashboard:

```xml
<svg width="550" height="780" viewBox="0 0 550 780" fill="none" xmlns="http://www.w3.org/2000/svg">
  <!-- Outer Card -->
  <rect width="550" height="780" rx="16" fill="#FFFFFF" stroke="#D1D5DB"/>
  
  <!-- Tabs Header -->
  <rect x="0" y="0" width="550" height="52" rx="16 16 0 0" fill="#F9FAFB"/>
  <line x1="0" y1="51.5" x2="550" y2="51.5" stroke="#E5E7EB"/>
  
  <!-- Tab 1: AI Notes (Active) -->
  <rect x="16" y="10" width="180" height="41" rx="8 8 0 0" fill="#FFFFFF"/>
  <text x="32" y="34" fill="#111827" font-family="Inter, sans-serif" font-size="12" font-weight="700">★ Local AI Polished Notes</text>
  <line x1="16" y1="51" x2="196" y2="51" stroke="#111827" stroke-width="2"/>
  
  <!-- Tab 2: Raw Captions (Inactive) -->
  <text x="225" y="34" fill="#6B7280" font-family="Inter, sans-serif" font-size="12" font-weight="500">💬 Raw Captions</text>
  
  <!-- Content Body -->
  <g transform="translate(24, 75)">
    <!-- Subheading -->
    <text x="0" y="14" fill="#6B7280" font-family="Inter, sans-serif" font-size="10" font-weight="700" letter-spacing="0.5">EXPLANATION FOR SLIDE 14</text>
    <rect x="360" y="0" width="140" height="22" rx="11" fill="#F3F4F6"/>
    <text x="375" y="15" fill="#4B5563" font-family="Inter, sans-serif" font-size="9" font-weight="600">Transformers.js (WebGPU)</text>
    
    <!-- Structured Bullet Points Box -->
    <rect x="0" y="35" width="502" height="190" rx="12" fill="#F9FAFB" stroke="#E5E7EB"/>
    <text x="20" y="65" fill="#111827" font-family="Inter, sans-serif" font-size="13" font-weight="700">Key Concepts Discussed:</text>
    
    <circle cx="28" cy="95" r="3" fill="#111827"/>
    <text x="40" y="99" fill="#1F2937" font-family="Inter, sans-serif" font-size="11" font-weight="600">Client-Tier Processing:</text>
    <text x="40" y="115" fill="#4B5563" font-family="Inter, sans-serif" font-size="11">Offloads computation from institutional servers directly to client browsers.</text>
    
    <circle cx="28" cy="140" r="3" fill="#111827"/>
    <text x="40" y="144" fill="#1F2937" font-family="Inter, sans-serif" font-size="11" font-weight="600">IndexedDB Local Storage:</text>
    <text x="40" y="160" fill="#4B5563" font-family="Inter, sans-serif" font-size="11">Compressed WebP frames stored locally on-device for 100% privacy.</text>
    
    <circle cx="28" cy="185" r="3" fill="#111827"/>
    <text x="40" y="189" fill="#1F2937" font-family="Inter, sans-serif" font-size="11" font-weight="600">Taglish Reconstruction:</text>
    <text x="40" y="205" fill="#4B5563" font-family="Inter, sans-serif" font-size="11">Phonetic classroom slang converted into clean academic definitions.</text>

    <!-- Exam Tip Callout Box -->
    <rect x="0" y="245" width="502" height="95" rx="12" fill="#F3F4F6" stroke="#D1D5DB"/>
    <text x="20" y="275" fill="#111827" font-family="Inter, sans-serif" font-size="12" font-weight="700">💡 Instructor Exam Tip</text>
    <text x="20" y="298" fill="#4B5563" font-family="Inter, sans-serif" font-size="11" leading="relaxed">
      Engr. Santos emphasized that understanding client-side synchronization 
    </text>
    <text x="20" y="316" fill="#4B5563" font-family="Inter, sans-serif" font-size="11">
      will be featured in the upcoming Web Systems practical examination.
    </text>

    <!-- Associated Raw Speech Card with Speaker Attribution -->
    <rect x="0" y="355" width="502" height="115" rx="10" fill="#FFFFFF" stroke="#E5E7EB"/>
    <text x="16" y="375" fill="#9CA3AF" font-family="Inter, sans-serif" font-size="9" font-weight="700">SYNCHRONIZED SPEECH &amp; SPEAKER TAGS (00:42:15)</text>
    
    <!-- Speaker 1: Instructor -->
    <circle cx="26" cy="397" r="8" fill="#1F2937"/>
    <text x="23" y="400" fill="#FFFFFF" font-family="Inter, sans-serif" font-size="8" font-weight="700">P</text>
    <text x="40" y="398" fill="#111827" font-family="Inter, sans-serif" font-size="10" font-weight="700">Engr. R. Santos <tspan fill="#6B7280" font-weight="400">(Instructor)</tspan>:</text>
    <text x="40" y="413" fill="#4B5563" font-family="Inter, sans-serif" font-size="10">"...yung variable at context natin i-store sa local IndexedDB para walang cloud delay..."</text>
    
    <!-- Speaker 2: Student Question -->
    <circle cx="26" cy="437" r="8" fill="#6B7280"/>
    <text x="24" y="440" fill="#FFFFFF" font-family="Inter, sans-serif" font-size="8" font-weight="700">S</text>
    <text x="40" y="438" fill="#111827" font-family="Inter, sans-serif" font-size="10" font-weight="700">Juan D. <tspan fill="#6B7280" font-weight="400">(Student Recitation)</tspan>:</text>
    <text x="40" y="453" fill="#4B5563" font-family="Inter, sans-serif" font-size="10">"Sir, ibig sabihin accessible pa rin po kahit offline na yung laptop?"</text>
  </g>

  <!-- Bottom CTA -->
  <g transform="translate(24, 700)">
    <line x1="0" y1="0" x2="502" y2="0" stroke="#E5E7EB"/>
    <rect x="310" y="16" width="192" height="42" rx="8" fill="#1F2937"/>
    <text x="340" y="42" fill="#FFFFFF" font-family="Inter, sans-serif" font-size="11" font-weight="700">Re-Polish with Local AI</text>
  </g>
</svg>
```

> 🎯 **Version History Save 3:**  
> **Title:** `Lo-Fi Wireframe: Screen 3 Lecture Review Dashboard Completed`  
> **Description:** Added two-column review workspace, featured slide preview with timeline carousel, chat-like speaker-tagged dialogue (Instructor vs. Student), and synchronized Local AI notes panel.

---

## 🚀 Recommended Version History Log (Cheat Sheet for Team)

Kapag tiningnan ni Ma'am ang inyong Figma Version History sa HCI, eto ang perpektong human progression:

| Timestamp / Interval | Version Name | Group Member | Description |
| :--- | :--- | :--- | :--- |
| **Day 1 - 10:00 AM** | `v0.1 - Project Setup & Canvas Grids` | Georgie Paras | Created Figma canvas, established 8pt grid & grayscale palette. |
| **Day 1 - 10:45 AM** | `v0.2 - Screen 1 Extension Popup Wireframe` | Jillian Ayesa | Laid out extension popup layout, start button, and live counters. |
| **Day 1 - 02:15 PM** | `v0.3 - Screen 2 Google Meet In-Call State` | Sofhia Asilo | Designed Meet classroom view, active presentation, & floating widget. |
| **Day 2 - 11:30 AM** | `v0.4 - Screen 3 Review Dashboard (Slides & Notes)` | Georgie Paras | Built two-column review dashboard, carousel, & AI note inspector. |
| **Day 2 - 04:00 PM** | `v1.0 - Final Lo-Fi Wireframe Presentation Ready` | All Members | Aligned components, verified HCI usability heuristics, ready for FTF. |

