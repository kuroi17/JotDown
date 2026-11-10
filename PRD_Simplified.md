# JotDown — Simplified Product Requirements Document (Team Edition)

**Project Name:** JotDown  
**Format:** Google Chrome Extension (Manifest V3)  
**Target Platform:** Google Meet (`meet.google.com`)  
**Core Rule:** 100% Local-First. Walang cloud AI, walang binabayarang server o subscription. Lahat tumatakbo sa loob ng browser ng student gamit ang Transformers.js, WebGPU/WASM, at IndexedDB.

---

## 1. Quick Summary (Ano ang binubuo natin?)

> **The Problem:** Kapag nagle-lecture si Prof sa Google Meet, sabay-sabay tayong nakikinig, nagno-notes, at nag-i-screenshot ng slides. Ang resulta: magulong camera roll, kulang-kulang na notes, at nakakapagod mag-review ng 2-hour video recordings.
> 
> **Our Solution (JotDown):** Isang tahimik na Chrome Extension. Pag-click mo ng **"Start"**, kusa nitong ini-screenshot ang slides kapag nagpalit si prof, kinokolekta ang live captions, at pinag-dudugtong ang sinabi ni prof sa tamang slide gamit ang oras (timestamp). 
> 
> Pagkatapos ng klase, may **Local AI** na tatakbo mismo sa browser mo (gamit ang Transformers.js + WebGPU/WASM) para linisin ang notes mo. **Walang lumalabas na data sa internet, zero cloud costs, at 100% private.**

---

## 2. The 7 Core Features (Original & Complete)

Lahat ng 7 original features natin sa proposal ay buo at malinaw:

---

### Feature 1: One-Click Lecture Capture
* **Ano ang nakikita ng user:** May JotDown icon sa Chrome. Pag pasok sa Google Meet, i-click lang ang popup at pindutin ang **"Start Session"**. Makikita rito kung ilang slides na ang na-capture at gaano na katagal ang lecture.
* **Paano gumagana sa code:** Isang React Popup UI na nagpapadala ng *"START"* signal sa Google Meet tab para simulan ang monitoring.

---

### Feature 2: Automatic Slide Snapshots (Auto-Screenshot)
* **Ano ang nakikita ng user:** Hindi mo na kailangang mag-manual print screen. Kusa nitong nade-detect kung kailan nagpalit ng slide si prof at kukuha ng malinaw na snapshot.
* **Paano gumagana sa code:**
  * Hahanapin ng extension ang `<video>` tag ng presentation screen ni prof.
  * Bawat 2.5 seconds, titingnan ng Canvas code kung nagbago ang screen nang higit sa 12%.
  * Kapag nagbago $\rightarrow$ agad kukunin ang high-resolution snapshot at ise-save bilang `.webp` image sa local database.

---

### Feature 3: Automatic Transcript Capture (with Speaker Attribution)
* **Ano ang nakikita ng user:** Nare-record lahat ng sinasabi habang nagtuturo nang walang bot na pumapasok sa call. Malinaw na nakikita kung sino ang nagsalita (hal. si Prof ba o kaklaseng nagtatanong) sa isang chat-like bubble format sa tabi ng bawat slide.
* **Paano gumagana sa code:**
  * Binabasa natin ang live subtitle text at ang speaker name element ng Google Meet gamit ang `MutationObserver`.
  * Zero latency at walang dagdag na lag sa laptop ng estudyante habang ongoing ang call.

---

### Feature 4: Synchronized Notes and Slides
* **Ano ang nakikita ng user:** Pag-click mo sa Slide #3, lalabas lang ang mga sinabi ni prof habang nakadisplay ang Slide #3.
* **Paano gumagana sa code:**
  * Gumagamit tayo ng timestamp ($\Delta t$).
  * Kung lumabas ang Slide #1 mula 00:00 hanggang 05:30, lahat ng caption sa pagitan ng mga oras na iyon ay kusa nating itatali sa Slide #1.

---

### Feature 5: Local Data Storage (100% Private)
* **Ano ang nakikita ng user:** Walang account, walang login, walang data na ina-upload sa internet. Lahat ay ligtas na nakatago sa mismong laptop mo.
* **Paano gumagana sa code:**
  * Ginagamit natin ang **IndexedDB** (browser database sa loob ng Chrome gamit ang `Dexie.js`).
  * Kayang mag-store ng high-res images at text transcripts nang mabilis at libre.

---

### Feature 6: AI-Assisted Note Polishing (Strictly Local AI)
* **Ano ang nakikita ng user:** May pindutan na **"Polish Notes with Local AI"** sa review dashboard. Aayusin nito ang mga typo sa Taglish at gagawing malinis na bullet points ang transcript.
* **Paano gumagana sa code:**
  * **Walang API key at walang cloud AI (No OpenAI / No Gemini API).**
  * Tumatakbo ito gamit ang **Transformers.js (v3) + WebGPU / WASM**.
  * Isang lightweight quantized AI model (hal. `SmolLM2-360M` o `Qwen2.5-0.5B` ONNX) ang tatakbo sa loob ng isang hiwalay na Web Worker sa browser.
  * Tumatakbo lang ito **pagkatapos ng lecture sa Dashboard**, kaya hindi ito makikipag-agawan ng GPU/CPU sa Google Meet habang nagka-klase.

---

### Feature 7: Lecture Review Dashboard
* **Ano ang nakikita ng user:** Isang web page tab na bubukas pag-click ng "Stop & Review".
  * **Kaliwa:** Slides viewer (puwedeng i-browse at i-zoom).
  * **Kanan:** AI-polished notes at synchronized raw transcripts na may malinaw na pangalan kung sino ang nagsalita.
  * **Export:** One-click download bilang PDF o Markdown file.
* **Paano gumagana sa code:**
  * Isang React + Tailwind CSS dashboard page (`dashboard.html`) na kumukuha ng data mula sa local IndexedDB.

---

## 3. Paano Gumagana ang Sistema (Architecture Flowchart)

```mermaid
flowchart TD
    subgraph Google Meet Tab ["1. Sa Loob ng Google Meet (Live Capture)"]
        A["Prof's Screen & Live Subtitles"] --> B["Content Script (Nanonood at Nagbabasa)"]
    end

    subgraph Extension Storage ["2. Local Database (Nasa Laptop Lang)"]
        B -->|"Pinapadala ang WebP Slides at Timestamped Text"| C["IndexedDB (Dexie.js)"]
    end

    subgraph Dashboard UI ["3. Review Dashboard (Post-Lecture)"]
        C --> D["React Dashboard Tab"]
        D <-->|"In-Browser AI Processing (WebGPU / WASM)"| E["Transformers.js Local Model"]
        D --> F["Export as PDF / Markdown Notes"]
    end
```

---

## 4. Technology Stack (Ayon sa Original Proposal)

| Component | Technology | Bakit Ito ang Gamit Natin? |
| :--- | :--- | :--- |
| **Browser Extension** | Chrome Manifest V3 | Modernong standard para sa extensions. |
| **Frontend** | React + TypeScript | Matibay at organized na UI components para sa Popup at Dashboard. |
| **Styling** | Tailwind CSS | Mabilis at malinis na pag-style ng buttons, viewer, at layout. |
| **Build Tool** | Vite | Mabilis mag-compile ng TypeScript at React. |
| **Local Database** | IndexedDB (`Dexie.js`) | Libreng storage sa loob ng Chrome para sa WebP images at transcripts. |
| **Slide Capture** | HTML5 Canvas 2D API | Mabilis na pixel comparison para malaman kung nagpalit ng slide nang walang lag. |
| **Local AI Engine** | **Transformers.js + WebGPU / WASM** | Patatakbuhin ang AI model diretso sa GPU/CPU ng browser nang walang cloud server. |
| **AI Model** | **Lightweight Quantized SLM (ONNX)** | Maliit na model (sub-500MB) na kayang mag-ayos ng Taglish at mag-bullet point nang 100% offline. |

---

## 5. Team Task Allocation (Sino ang gagawa ng ano?)

* **Frontend Team (UI / UX):**
  * Buuin ang Popup UI (Start/Stop controls, status indicator).
  * Buuin ang Review Dashboard (slides sa kaliwa, notes sa kanan, export modal).
* **Capture & DOM Team (Core Logic):**
  * Gawin ang content script na kumukuha ng Google Meet captions gamit ang `MutationObserver`.
  * Gawin ang Canvas logic na nagko-compare ng slide frames bawat 2.5 seconds.
* **Storage Team (IndexedDB):**
  * I-setup ang `Dexie.js` tables (`sessions`, `slides`, `transcripts`).
  * Siguraduhing naise-save ang WebP images at timestamped chunks nang walang memory leak.
* **Local AI Team (Transformers.js):**
  * I-setup ang Web Worker para sa Transformers.js pipeline (WebGPU / WASM fallback).
  * I-load ang quantized model para sa note polishing at Taglish correction.
* **QA & Defense Team:**
  * I-test sa totoong Google Meet call.
  * Ihanda ang slides at demo para sa panel defense.

---

## 6. Panel Defense Cheat Sheet (Bakit Panalo ang Architecture Natin?)

* **Tanong 1: *"Bakit hindi cloud AI (like OpenAI or Gemini Cloud API) ang ginamit niyo?"***
  * **Sagot:** *"Sir/Ma'am, layunin po ng JotDown ang 100% Privacy at Zero Cost para sa mga estudyante. Sa Transformers.js at WebGPU, tumatakbo ang AI mismo sa laptop ng student nang offline. Walang bayad na API tokens at hindi lumalabas ang lecture notes sa internet."*
* **Tanong 2: *"Hindi ba babagal ang Google Meet call kapag may AI?"***
  * **Sagot:** *"Hindi po, dahil ang Local AI model ay tumatakbo lamang sa Review Dashboard pagkatapos ng meeting (post-lecture), hindi habang ongoing ang video call."*
* **Tanong 3: *"Paano nade-detect ang slide change nang walang mabigat na Computer Vision?"***
  * **Sagot:** *"Gumagamit po kami ng $32 \times 32$ Canvas pixel sampling. Kinukumpara lang po ang visual difference ng frames bawat 2.5 seconds. Mababa po ito sa 2% CPU usage kaya napaka-lightweight."*
