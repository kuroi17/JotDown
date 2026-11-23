# Republic of the Philippines
# BATANGAS STATE UNIVERSITY
### The National Engineering University - Alangilan Campus
**College of Informatics and Computing Sciences**

---

### **ACTIVITY 2: HIGH-FIDELITY PROTOTYPING**
**IT 321 – HUMAN-COMPUTER INTERACTION**

| **Field** | **Details** |
| :--- | :--- |
| **Student Name:** | [Insert Your Full Name Here] |
| **Course & Section:** | BS Computer Science / BS Information Technology – [Insert Section] |
| **Final Project Title:** | **JotDown: Local-First AI Lecture Note Taker & Synchronized Slide Capture** |
| **Figma Prototype Link:** | `https://www.figma.com/file/YOUR_PROTOTYPE_ID/JotDown-HiFi-Prototype` *(Ensure permissions: "Anyone with the link can view")* |

---

## 1. Executive Summary & System Overview

**JotDown** is a privacy-first, local-first web application and browser companion designed for university students and educators. During live online video lectures (e.g., Google Meet), students frequently experience cognitive overload when forced to divide their attention between listening to the instructor, understanding complex slide graphics, and rapidly typing notes. JotDown streamlines this into an intelligent, distraction-free dual-pane workspace that synchronizes automatic slide capture, verbatim speech captions, and on-device local AI summarization (via WebGPU)—keeping 100% of academic data private on the user's machine.

---

## 2. Interactive Prototype Deliverable

**Interactive Figma Prototype Link:**  
`https://www.figma.com/file/YOUR_PROTOTYPE_ID/JotDown-HiFi-Prototype`  
*(Permissions: Anyone with the link can view / interact. Recommended view mode: 100% or Scale to Fit at 1920×1080).*

---

## 3. Screen-by-Screen UI/UX Design Analysis & Justification (Core Flow)

### **Screen 1: Recording Consent & Privacy Permissions Modal**
* **Primary Function:** Requests explicit user authorization before initiating tab capture of Google Meet audio captions and slide video frames.
* **Layout & Hierarchy:** Centered high-elevation modal card over a blurred backdrop scrim. The visual focal point is the high-contrast brand violet button (*"Allow & Start Capturing"*), paired with an accessible secondary action (*"Cancel"*).
* **HCI Justification (Error Prevention & User Freedom — Nielsen #5 & #3):** In compliance with ethical data standards, automated recording must never start without explicit opt-in. This modal prevents unintended recording of private browser tabs and guarantees user control before any session begins.

---

### **Screen 2: Dashboard / "My Library" (Lecture Hub)**
* **Primary Function:** Acts as the central home repository where students manage recorded lectures, organize by course, and view durations, timestamps, and slide counts.
* **Layout & Hierarchy:** Fixed 240px dark navy navigation sidebar on the left. The main workspace features a top search bar, *"Folders"* vs *"Recordings"* segmented toggle, sort dropdown (*"Newest Lecture"*), and clean horizontal lecture cards.
* **HCI Justification (Recognition Rather than Recall & Consistency — Nielsen #6 & #4):** Displays complete lecture metadata (date, slide count, exact runtime like `42:19`), eliminating the need for students to guess or recall past class dates. Follows standardized desktop dashboard design patterns.

---

### **Screen 3: Lecture Review Workspace (Dual-Pane: Synchronized Slides + Notes & Captions)**
* **Primary Function:** The core interactive study environment pairing visual slide milestones with synchronized speech captions and AI-assisted notes.
* **Layout & Hierarchy:** A balanced 50/50 split layout. The Left Pane contains the high-resolution slide view, slide navigation steppers (`< Previous`, `Next >`), bookmark toggle, and bottom filmstrip thumbnails. The Right Pane houses a 3-tab segmented control (*"Raw Transcript"*, *"AI Polished"*, *"My Notes"*) with real-time WebGPU status indicators.
* **HCI Justification (Visibility of System Status & Cognitive Load Reduction — Nielsen #1 & #8):** Solving the cognitive friction of vertical scrolling, students can view visual slides simultaneously with verbatim spoken captions or structured bullet summaries. The highlighted filmstrip thumbnail and active timer badge (`00:12`) maintain continuous visibility of system status.

---

### **Screen 4: Global Search & Filter Workspace**
* **Primary Function:** Enables instant cross-lecture keyword searching across all slide OCR text, speech transcripts, and personal notes.
* **Layout & Hierarchy:** Prominent search input field with instant query clearance (`X`), category filter pills (*"All"*, *"Slides"*, *"Transcripts"*, *"Notes"*), and a clean list of search results featuring highlighted keyword snippets and slide thumbnails.
* **HCI Justification (Flexibility and Efficiency of Use — Nielsen #7):** Enables students preparing for exams to locate specific instructor explanations or definitions in seconds across weeks of material without manual seeking.

---

### **Screen 5: Bookmarks & Key Highlights Workspace**
* **Primary Function:** A curated repository consolidating all slides flagged during live lectures as high-priority or exam-critical.
* **Layout & Hierarchy:** Responsive grid of bookmarked slide cards displaying lecture titles, slide numbers, user tags, and direct jump-to-lecture links.
* **HCI Justification (Recognition Rather than Recall — Nielsen #6):** Eliminates the need to re-watch entire multi-hour lectures by giving instant direct access to key review concepts highlighted during class.

---

### **Screen 6: Settings & Local Storage Management**
* **Primary Function:** Manages client-side storage (IndexedDB), on-device AI model caching, and data export/deletion.
* **Layout Hierarchy:** Clean card-based preferences layout divided into *"Data & Storage"*, *"AI & Hardware Acceleration"*, and *"Privacy"*. Destructive actions (*"Clear All Local Data"*) are visually isolated in warning red.
* **HCI Justification (Error Prevention & Robustness — Nielsen #5):** Guarded by a mandatory two-step confirmation dialog with explicit explanatory text before deleting any cached lectures, preventing accidental catastrophic data loss.

---

## 4. Comprehensive Answers to Guide Questions

### **Guide Question A: What specific improvements did you make when transitioning from your Activity 1 low-fidelity wireframe to this high-fidelity prototype?**

The transition from the Activity 1 low-fidelity wireframe to this high-fidelity prototype represents a strategic leap from rough conceptual boxes to an intuitive, human-centered design system:

1. **Elimination of Cognitive Overload via Dual-Pane Architecture:**
   * *In Activity 1:* The wireframe organized slides, raw transcript, and personal notes into a single long vertical column. Usability testing revealed that vertical stacking forces continuous scrolling and breaks visual-auditory alignment.
   * *In Activity 2:* A 50/50 split-screen dual-pane workspace was implemented: the left pane persistently anchors the visual slide and thumbnail filmstrip, while the right pane houses a 3-tab segmented control (*Raw Transcript*, *AI Polished*, *My Notes*). Both visual context and textual notes remain visible simultaneously without vertical disorientation.

2. **Dynamic Feedback & Deterministic Status Indicators (Nielsen Heuristic #1):**
   * *In Activity 1:* System processing (such as local AI inference) was depicted as a blank placeholder box.
   * *In Activity 2:* Deterministic system status was built directly into the UI: a live progress bar displays the exact WebGPU model download percentage (`Downloading Qwen2.5-0.5B-Instruct (WEBGPU) - 10%`), accompanied by an immediate Cancel action and slide duration badges (`00:12`).

3. **Production Component Standardization & Spatial Rhythm:**
   * While the LoFi wireframe utilized unstandardized boxes and arbitrary margins, the HiFi prototype strictly applies an **8-pixel spatial design system** with standardized 40px touch targets, rounded corners (8px radius for cards and buttons), elevated drop shadows for modal focus, and cohesive interactive states (default, hover, active, disabled).

4. **Explicit User Safeguards & Error Prevention (Nielsen Heuristic #5):**
   * The LoFi wireframe assumed immediate automatic capture upon opening. The HiFi prototype introduces a mandatory **Recording Consent & Privacy Modal** prior to meeting capture and a two-stage confirmation modal for destructive data deletion in Settings.

---

### **Guide Question B: How do your chosen color scheme and typography support usability, readability, and your system’s target users?**

The visual aesthetics of JotDown are specifically tailored to the physiological and cognitive needs of university students and researchers who endure long hours of computer-assisted learning:

1. **Color Psychology & Usability:**
   * **Primary Brand Violet (`#5F45DB` / `#7054F0`):** Color psychology associates deep violet/indigo with mental focus, intellectual clarity, and cognitive calm. Unlike urgent reds or overly vibrant yellows that induce anxiety and eye fatigue, violet maintains a professional, distraction-free environment.
   * **Background & Surface Contrast:** Rather than stark pure white (`#FFFFFF`) across the entire canvas, the workspace utilizes Light Cool Slate (`#F8FAFC`) for the canvas and pure white for elevated content cards. This subtle contrast softens screen glare during extended late-night study sessions.
   * **Text Contrast (WCAG AAA Compliance):** Primary text is set to Deep Charcoal Slate (`#0F172A`), yielding a contrast ratio exceeding 13:1 against white cards. Secondary timestamps and metadata use Muted Slate (`#64748B`), establishing an intuitive visual hierarchy that prevents non-essential data from competing with lecture content.
   * **Functional Semantic Accents:** Emerald Green (`#10B981`) confirms completed AI processing, Amber (`#F59E0B`) highlights bookmarks, and Crimson Red (`#EF4444`) is strictly reserved for destructive deletion.

2. **Typography & Readability:**
   * **Humanist Sans-Serif (Inter / DM Sans):** Selected for its tall x-height, open apertures, and distinct character shapes (easily distinguishing between capital "I", lowercase "l", and digit "1"), ensuring effortless scanning at small font sizes (12px–14px).
   * **Tabular Monospace Numerics:** Applied to all timestamps (`00:12`, `42:19`). Uniform character width eliminates visual jitter when numbers increment during active lecture recording.
   * **Generous Line Height (150% – 160%):** Prevents visual fatigue and "line-skipping" when reading dense, multi-paragraph AI lecture summaries.
   * **Universal Accessibility Drawer:** Allows students with low vision or dyslexia to adjust font sizes and select high-legibility or dyslexia-friendly fonts on demand.

---

### **Guide Question C: Which HCI principles (e.g., Nielsen’s Usability Heuristics, consistency, feedback, error prevention) are most evident in your core feature screens, and how did you apply them?**

JotDown rigorously applies Jakob Nielsen’s 10 Usability Heuristics and Universal Design principles across its core features:

1. **Visibility of System Status (Heuristic #1):**
   * The system continuously informs users of background states. When loading on-device AI models, a deterministic progress bar displays the exact percentage (`Downloading Qwen2.5-0.5B-Instruct - 10%`) and model name instead of an ambiguous spinner. The active slide is visibly outlined in vibrant violet on the filmstrip, with clear slide number and elapsed duration counters.

2. **Match Between System and the Real World (Heuristic #2):**
   * The "My Library" interface employs the real-world conceptual metaphor of student course binders/folders, allowing users to categorize lectures by university subject code (e.g., CS 321). The filmstrip carousel mirrors presentation slide sorters and video timeline scrubbers.

3. **User Control and Freedom (Heuristic #3):**
   * Users maintain full autonomy over playback and processing. The model download bar features an immediate "Cancel" button. Students can freely step through slides sequentially, jump via thumbnails, switch between raw captions and AI summaries with one click, and edit their notes non-destructively.

4. **Consistency and Standards (Heuristic #4):**
   * Global navigation follows established desktop web conventions (persistent left sidebar, standardized top search bar, kebab action menus). UI components adhere to identical 8px corner radii, unified button padding, and cohesive color tokens across all core screens.

5. **Error Prevention (Heuristic #5):**
   * Screen recording is guarded by an explicit permission modal before initiation, preventing accidental recording of personal tabs. Destructive actions like "Clear All Local Data" require explicit confirmation via a warning dialog.

6. **Recognition Rather than Recall (Heuristic #6):**
   * The bottom filmstrip displays high-resolution visual thumbnails of every slide. Students locate topics by recognizing visual diagrams and headings rather than memorizing minutes and seconds on a timeline.

7. **Flexibility and Efficiency of Use (Heuristic #7):**
   * Caters to both casual review and high-speed exam preparation through power features such as "Polish all slides" batch processing, slide bookmarking, and multi-attribute global search across transcripts and OCR slide text.

8. **Aesthetic and Minimalist Design (Heuristic #8):**
   * The dual-pane workspace displays only information directly relevant to the current slide. Complex settings and customization controls are neatly housed inside an on-demand Appearance Drawer, keeping cognitive clutter to a minimum.
