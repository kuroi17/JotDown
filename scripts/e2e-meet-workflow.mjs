// JotDown End-to-End Automated Chrome Extension Test Workflow
//
// Mode 1 (default — 100% automated, zero login, ~25s):
//   npm run test:e2e
//   Loads the REAL dist/ extension in Chromium, routes https://meet.google.com/jot-test-sim
//   to a realistic Google Meet lecture simulator (live Canvas <video> 4-slide presentation +
//   red pen annotation + real CC toggle button + multi-speaker captions with avatars & Taglish
//   gibberish), starts confirmed capture and clicks through Stop & Review, and
//   verifies live Dashboard sync, auto-CC, slide accuracy, zero duplicates, and zero JS errors.
//
// Mode 2 (real Google Meet + real YouTube Taglish lecture tab):
//   npm run test:live
//   Optional flags:
//     --url="https://www.youtube.com/watch?v=..."   (YouTube lecture to present with audio)
//     --duration=90                                  (seconds to record before Stop & Review)
//     --subject="Data Analysis"                      (subject label in JotDown popup)
//
// Uses persistent Chromium profile (.e2e-profile/) so Google sign-in persists across runs.

import assert from "node:assert/strict";
import { execSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { chromium } from "playwright-core";

const ROOT = process.cwd();
const DIST_DIR = path.join(ROOT, "dist");
const PROFILE_DIR = path.join(ROOT, ".e2e-profile");

const args = process.argv.slice(2);
const isLiveMode = args.includes("--live");
const argValue = (prefix, fallback) => {
  const hit = args.find((a) => a.startsWith(prefix));
  return hit ? hit.slice(prefix.length) : fallback;
};

const YOUTUBE_URL = argValue(
  "--url=",
  "https://www.youtube.com/results?search_query=taglish+data+analysis+t-test+lecture+philippines",
);
const LIVE_DURATION_SEC = Math.max(15, Number(argValue("--duration=", "75")) || 75);
const SUBJECT_LABEL = argValue("--subject=", "Data Analysis");

function ensureDistBuilt() {
  if (!fs.existsSync(path.join(DIST_DIR, "manifest.json"))) {
    console.log("[Setup] dist/ not found — running npm run build once...");
    execSync("npm run build", { cwd: ROOT, stdio: "inherit" });
  }
}

function findChromiumExecutable() {
  // 1. Prefer Playwright's exact matched Chromium binary if already installed
  try {
    const defaultExe = chromium.executablePath();
    if (defaultExe && fs.existsSync(defaultExe)) return defaultExe;
  } catch {
    // fall through to cached ms-playwright scan
  }

  // 2. Reuse any cached ms-playwright Chromium across Windows, macOS, and Linux
  const cacheRoots = [
    process.env.PLAYWRIGHT_BROWSERS_PATH,
    process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, "ms-playwright"),
    path.join(os.homedir(), "AppData", "Local", "ms-playwright"),
    path.join(os.homedir(), "Library", "Caches", "ms-playwright"),
    path.join(os.homedir(), ".cache", "ms-playwright"),
  ].filter(Boolean);

  for (const msPlaywright of [...new Set(cacheRoots)]) {
    if (!fs.existsSync(msPlaywright)) continue;
    const dirs = fs
      .readdirSync(msPlaywright)
      .filter((d) => /^chromium-\d+$/.test(d))
      .sort()
      .reverse();
    for (const dir of dirs) {
      const candidates = [
        path.join(msPlaywright, dir, "chrome-win64", "chrome.exe"),
        path.join(msPlaywright, dir, "chrome-win", "chrome.exe"),
        path.join(msPlaywright, dir, "chrome-mac-arm64", "Google Chrome for Testing.app", "Contents", "MacOS", "Google Chrome for Testing"),
        path.join(msPlaywright, dir, "chrome-mac-x64", "Google Chrome for Testing.app", "Contents", "MacOS", "Google Chrome for Testing"),
        path.join(msPlaywright, dir, "chrome-mac", "Chromium.app", "Contents", "MacOS", "Chromium"),
        path.join(msPlaywright, dir, "chrome-linux64", "chrome"),
        path.join(msPlaywright, dir, "chrome-linux", "chrome"),
      ];
      for (const exe of candidates) {
        if (fs.existsSync(exe)) return exe;
      }
    }
  }
  return undefined;
}

function ensureChromiumExecutable() {
  const existing = findChromiumExecutable();
  if (existing) return existing;

  console.log("[Setup] Playwright Chromium not found — downloading once (~150MB)...");
  execSync("npx playwright-core install chromium", { cwd: ROOT, stdio: "inherit" });
  const installed = findChromiumExecutable();
  assert(installed, "Failed to install Playwright Chromium. Run: npx playwright-core install chromium");
  return installed;
}

function buildSimulatedMeetHtml() {
  // Realistic Google Meet DOM + 16:9 Canvas->MediaStream <video> presentation + CC button + multi-speaker captions
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Meet - jot-test-sim</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; font-family: system-ui, sans-serif; }
    body { background: #202124; color: #fff; height: 100vh; display: flex; flex-direction: column; overflow: hidden; }
    .stage { flex: 1; display: flex; gap: 16px; padding: 18px 20px 10px; align-items: center; }
    .pres-wrap { flex: 1.7; background: #111; border-radius: 10px; overflow: hidden; height: 68vh; display: flex; align-items: center; justify-content: center; }
    .pres-wrap video { width: 100%; height: 100%; object-fit: contain; }
    .grid { flex: 1; display: grid; grid-template-columns: repeat(2, 1fr); gap: 10px; height: 68vh; }
    .tile { background: #3c4043; border-radius: 10px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; }
    .tile img { width: 56px; height: 56px; border-radius: 50%; object-fit: cover; }
    .tile span { font-size: 12px; color: #e8eaed; }
    .captions-bar { min-height: 92px; padding: 8px 24px; background: rgba(0,0,0,0.55); display: flex; flex-direction: column; gap: 6px; }
    .nMcdL { display: flex; align-items: flex-start; gap: 10px; }
    .nMcdL img { width: 26px; height: 26px; border-radius: 50%; }
    .NWpY1d { font-size: 12px; font-weight: 700; color: #aecbfa; }
    .ygicle { font-size: 14px; color: #fff; }
    .toolbar { height: 64px; display: flex; align-items: center; justify-content: center; gap: 14px; background: #202124; border-top: 1px solid #3c4043; }
    .toolbar button { padding: 10px 16px; border-radius: 999px; border: 0; background: #3c4043; color: #fff; font-weight: 600; cursor: pointer; }
    .toolbar button[aria-pressed="true"] { background: #8ab4f8; color: #202124; }
  </style>
</head>
<body>
  <div class="stage">
    <div class="pres-wrap" data-is-presentation="true" aria-label="Jhudilyn Mae Macalalad presentation">
      <video id="pres-video" autoplay muted playsinline></video>
    </div>
    <div class="grid">
      <div class="tile" data-self-name="Jhudilyn Mae Macalalad" aria-label="Jhudilyn Mae Macalalad">
        <img alt="Jhudilyn Mae Macalalad" src="https://lh3.googleusercontent.com/a/default-user=s96-c" />
        <span>Jhudilyn Mae Macalalad</span>
      </div>
      <div class="tile" data-self-name="Aaron Rovic De Castro" aria-label="Aaron Rovic De Castro">
        <img alt="Aaron Rovic De Castro" src="https://lh3.googleusercontent.com/a/default-user=s96-c" />
        <span>Aaron Rovic De Castro</span>
      </div>
    </div>
  </div>

  <div id="captions-region" role="region" aria-label="Captions" class="captions-bar" style="display:none">
    <div class="nMcdL"><div class="NWpY1d">Speaker</div><div class="ygicle">language</div></div>
  </div>

  <div class="toolbar" id="meet-toolbar" role="region" aria-label="Call controls">
    <div class="gPfPb" jsname="TUXR0d" style="position:fixed; bottom:72px; left:50%; transform:translateX(-50%);">
      <div class="LuoWzc"></div>
    </div>
    <button aria-label="Caption settings" data-tooltip="Caption settings">Settings</button>
    <button id="cc-btn" aria-label="Captions and translation" role="button" aria-haspopup="dialog" aria-pressed="false" aria-expanded="false"><i class="google-symbols" aria-hidden="true">translate_cc</i></button>
    <button id="leave-call-btn" aria-label="Leave call"><span class="google-material-icons">call_end</span></button>
  </div>

  <div id="call-ended-screen" style="display:none; flex:1; align-items:center; justify-content:center; flex-direction:column; gap:16px;">
    <h1>You left the meeting</h1>
    <div style="display:flex; gap:12px;">
      <button type="button">Rejoin</button>
      <button type="button">Return to home screen</button>
    </div>
  </div>

  <canvas id="slide-canvas" width="960" height="540" style="display:none"></canvas>

  <script>
    const canvas = document.getElementById("slide-canvas");
    const ctx = canvas.getContext("2d");
    const video = document.getElementById("pres-video");
    const ccBtn = document.getElementById("cc-btn");
    const capRegion = document.getElementById("captions-region");

    function drawSlide(title, bullets, redInk) {
      // Same beige template as real Data Analysis class!
      ctx.fillStyle = "#e6ddd2";
      ctx.fillRect(0, 0, 960, 540);
      ctx.fillStyle = "#4b382a";
      ctx.font = "bold 46px Georgia, serif";
      ctx.fillText(title, 64, 110);
      ctx.font = "28px Georgia, serif";
      bullets.forEach((b, i) => {
        ctx.fillText(b, 72, 195 + i * 56);
      });
      if (redInk) {
        ctx.strokeStyle = "#dc2626";
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(72, 206);
        ctx.lineTo(290, 206);
        ctx.stroke();
      }
    }

    const SLIDES = [
      { title: "Learning Outcomes", bullets: ["1. Explain inferential statistics", "2. Differentiate test types", "3. Identify statistical tools", "4. Apply appropriate tests", "5. Interpret results"] },
      { title: "Why use Parametric Test?", bullets: ["• Require data to follow a normal distribution.", "• Applied to interval or ratio data.", "• Considered more powerful than non-parametric tests."] },
      { title: "T-Test Overview", bullets: ["A t-test is a statistical tool used to compare means.", "It determines whether a difference between groups", "is statistically significant for quantitative data."] },
      { title: "Problem Statement", bullets: ["Male students: 2, 5, 2, 3, 5, 7, 2, 4, 3, 1", "Female students: 6, 9, 8, 7, 9, 6, 8, 9, 10, 8", "Two-tailed hypothesis test at 0.05 significance."] },
    ];

    drawSlide(SLIDES[0].title, SLIDES[0].bullets, false);
    const stream = canvas.captureStream(15);
    video.srcObject = stream;
    video.play().catch(() => {});

    window.__simState = { ccEnabled: false, slideIdx: 0 };

    // Exact 2026 Google Meet 2-step UI (live-verified on meet.google.com):
    // - Clicking "Captions and translation" (#cc-btn) asynchronously (~25ms) replaces .LuoWzc inside .gPfPb
    //   and mounts <button jsname="RrG0hf" aria-label="Turn on captions">
    // - Clicking button[jsname="RrG0hf"] turns captions ON, switches label to "Turn off live captions",
    //   and keeps the sub-bar open until #cc-btn is clicked again to close it!
    const gPfPb = document.querySelector(".gPfPb");
    const leaveCallBtn = document.getElementById("leave-call-btn");

    function renderSubBar(open) {
      const nextLuo = document.createElement("div");
      nextLuo.className = "LuoWzc";
      if (open) {
        const isOn = window.__simState.ccEnabled;
        nextLuo.innerHTML =
          '<div class="AU8rGd WYbxac" style="display:flex;gap:10px;padding:8px 14px;background:#292a2d;border-radius:24px;">' +
            '<button id="cc-turn-on-btn" jsname="RrG0hf" aria-label="' + (isOn ? "Turn off live captions" : "Turn on captions") + '" style="display:inline-flex;align-items:center;gap:6px;padding:6px 14px;border-radius:20px;border:0;background:#3c4043;color:#fff;cursor:pointer;">' +
              '<i class="google-symbols" aria-hidden="true">' + (isOn ? "check" : "closed_caption_off") + '</i>' +
              '<span jsname="V67aGc" aria-hidden="true">' + (isOn ? "Live captions" : "Turn on captions") + '</span>' +
            '</button>' +
            '<button jsname="YpX94b" aria-label="Turn on speech translation" style="padding:6px 14px;border-radius:20px;border:0;background:#3c4043;color:#fff;">Translate speech</button>' +
          '</div>';
      }
      gPfPb.innerHTML = "";
      gPfPb.appendChild(nextLuo);
      gPfPb.setAttribute("role", open ? "dialog" : "");
      const turnOnBtn = nextLuo.querySelector('button[jsname="RrG0hf"]');
      if (turnOnBtn) {
        turnOnBtn.addEventListener("click", () => {
          const next = !window.__simState.ccEnabled;
          window.__simState.ccEnabled = next;
          ccBtn.setAttribute("aria-pressed", String(next));
          capRegion.style.display = next ? "flex" : "none";
          turnOnBtn.setAttribute("aria-label", next ? "Turn off live captions" : "Turn on captions");
          const lblSpan = turnOnBtn.querySelector('span[jsname="V67aGc"]');
          if (lblSpan) lblSpan.textContent = next ? "Live captions" : "Turn on captions";
        });
      }
    }

    ccBtn.addEventListener("click", () => {
      const open = ccBtn.getAttribute("aria-expanded") !== "true";
      setTimeout(() => {
        ccBtn.setAttribute("aria-expanded", String(open));
        renderSubBar(open);
      }, 25);
    });

    leaveCallBtn.addEventListener("click", () => {
      document.querySelector(".stage").style.display = "none";
      document.getElementById("meet-toolbar").style.display = "none";
      gPfPb.innerHTML = "";
      capRegion.style.display = "none";
      document.getElementById("call-ended-screen").style.display = "flex";
      // Mimic Google Meet SPA navigation from /room-code -> /home after leaving call
      setTimeout(() => {
        try {
          window.history.pushState({}, "", "/home");
        } catch {}
      }, 250);
    });

    window.__setSimSlide = (idx, redInk = false) => {
      const s = SLIDES[idx];
      if (!s) return;
      window.__simState.slideIdx = idx;
      drawSlide(s.title, s.bullets, redInk);
    };

    window.__pushCaption = (speaker, text) => {
      if (!window.__simState.ccEnabled) return;
      const block = document.createElement("div");
      block.className = "nMcdL";
      block.innerHTML =
        '<img alt="' + speaker + '" src="https://lh3.googleusercontent.com/a/default-user=s96-c" />' +
        '<div><div class="NWpY1d">' + speaker + '</div><div class="ygicle">' + text + "</div></div>";
      capRegion.appendChild(block);
      while (capRegion.children.length > 4) capRegion.removeChild(capRegion.firstChild);
    };
  </script>
</body>
</html>`;
}

async function getExtensionId(context) {
  let [sw] = context.serviceWorkers();
  if (!sw) {
    sw = await context.waitForEvent("serviceworker", { timeout: 15000 });
  }
  const match = sw.url().match(/^chrome-extension:\/\/([a-z]{32})\//);
  assert(match, `Could not resolve extension ID from ${sw.url()}`);
  return match[1];
}

async function startFromMeetPrompt(meetPage, subject) {
  const prompt = meetPage.locator("#jotdown-meet-prompt");
  await prompt.getByRole("button", { name: "Set Up Capture" }).click();
  await prompt.getByRole("heading", { name: "Your lecture, on your device." }).waitFor();
  await prompt.getByRole("button", { name: "Continue" }).click();

  const start = prompt.getByRole("button", { name: "Start Capture" });
  await start.waitFor();
  assert(await start.isDisabled(), "Meet capture should require instructor consent");
  await prompt.getByRole("button", { name: "Edit subject" }).click();
  const input = prompt.locator("#prompt-subject-input");
  await input.fill(subject);
  await input.press("Enter");
  await prompt.getByRole("checkbox").check();
  await start.click();
}

async function runSimulatedE2E() {
  console.log("\n=== JotDown Automated E2E Workflow (Simulated Real-Meet Chromium) ===\n");
  ensureDistBuilt();

  const executablePath = ensureChromiumExecutable();
  const tempProfile = fs.mkdtempSync(path.join(os.tmpdir(), "jotdown-e2e-"));
  const consoleErrors = [];

  const context = await chromium.launchPersistentContext(tempProfile, {
    headless: false,
    executablePath,
    viewport: { width: 1280, height: 800 },
    args: [
      `--disable-extensions-except=${DIST_DIR}`,
      `--load-extension=${DIST_DIR}`,
      "--use-fake-ui-for-media-stream",
      "--autoplay-policy=no-user-gesture-required",
    ],
  });

  try {
    const extId = await getExtensionId(context);
    console.log(`[1/6] Extension loaded in Chromium (id=${extId})`);

    const meetPage = context.pages()[0] || (await context.newPage());
    meetPage.on("pageerror", (err) => consoleErrors.push(String(err)));
    meetPage.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });

    // Serve realistic Google Meet DOM at https://meet.google.com/jot-test-sim
    await context.route("https://meet.google.com/jot-test-sim", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "text/html; charset=utf-8",
        body: buildSimulatedMeetHtml(),
      });
    });

    await meetPage.goto("https://meet.google.com/jot-test-sim", { waitUntil: "domcontentloaded" });
    await meetPage.waitForTimeout(1800);
    console.log("[2/6] Opened simulated Google Meet lecture tab (4-slide beige deck + Material icon CC off)");

    // Verify Workflow 1: Centered Anti-Forgot JotDown modal appears & captions auto-enable on Meet room arrival BEFORE accepting!
    await meetPage.locator("#jotdown-meet-prompt").waitFor({ timeout: 6000 });
    const promptTitle = await meetPage.locator("#jotdown-meet-prompt .meet-prompt-title").textContent();
    assert(promptTitle?.includes("Capture this lecture with JotDown"), `Unexpected prompt title: ${promptTitle}`);
    await meetPage.waitForFunction(
      () => window.__simState?.ccEnabled === true && document.getElementById("cc-btn")?.getAttribute("aria-expanded") === "false",
      { timeout: 6000 },
    );
    console.log("      PASS: Centered Anti-Forgot modal appeared & Meet captions auto-enabled on arrival (before accepting modal)!");

    // Set whisperMode=off in extension storage (so E2E doesn't download 150MB Whisper model in temp profile),
    // then complete Workflow 1 DIRECTLY inside the centered Meet modal (edit subject, check consent, click Start Capture)!
    const prepPage = await context.newPage();
    await prepPage.goto(`chrome-extension://${extId}/index.html`, { waitUntil: "domcontentloaded" });
    await prepPage.evaluate(async (subject) => {
      await chrome.storage.local.set({ subject, whisperMode: "off" });
    }, SUBJECT_LABEL);
    await prepPage.close();
    await meetPage.bringToFront();

    await startFromMeetPrompt(meetPage, SUBJECT_LABEL);

    await meetPage.locator("#jotdown-pill").waitFor({ timeout: 8000 });
    assert.equal(await meetPage.locator("#modal-slot > *").count(), 0);
    assert.equal(await meetPage.locator("#jotdown-meet-prompt").count(), 0, "Meet prompt should auto-hide once capture starts");
    console.log("[3/6] Completed the three-step Meet prompt and started capture");

    // Verify opening the popup during capture shows the recording view.
    const activePopup = await context.newPage();
    await activePopup.goto(`chrome-extension://${extId}/popup.html`, { waitUntil: "domcontentloaded" });
    await activePopup.getByRole("heading", { name: "Capturing your lecture…" }).waitFor({ timeout: 5000 });
    assert.equal(await activePopup.locator(".jot-mascot").getAttribute("data-mood"), "listening");
    await activePopup.locator(".recording-status .tab-details p").filter({ hasText: meetPage.url() }).waitFor({ timeout: 5000 });
    await meetPage.bringToFront();
    console.log("      PASS: The recording popup opens directly with Jot listening.");

    // Verify auto-enable Google Meet captions clicked live 2026 sub-bar button[jsname="RrG0hf"] AND closed the sub-bar!
    await meetPage.waitForFunction(
      () => window.__simState?.ccEnabled === true && document.getElementById("cc-btn")?.getAttribute("aria-expanded") === "false",
      { timeout: 6000 },
    );
    console.log("      PASS: JotDown automatically enabled 2026 Google Meet captions & closed sub-bar cleanly!");

    // Open Dashboard in a background tab to verify real-time live sync WITHOUT hard refresh
    const dashPage = await context.newPage();
    await dashPage.goto(`chrome-extension://${extId}/index.html`, { waitUntil: "domcontentloaded" });
    await dashPage.waitForTimeout(800);
    await meetPage.bringToFront();

    // Slide 1 captions (clean English)
    await meetPage.evaluate(() => {
      window.__pushCaption(
        "Jhudilyn Mae Macalalad",
        "At the end of this lesson, students are expected to explain inferential statistics and differentiate test types.",
      );
    });
    await meetPage.waitForTimeout(1600);

    // Slide 2: Same-template transition ("Why use Parametric Test?")
    await meetPage.evaluate(() => window.__setSimSlide(1, false));
    await meetPage.waitForTimeout(7000); // > DWELL_TIME_MS (2.2s) & > MIN_SLIDE_INTERVAL_MS (6s)
    await meetPage.evaluate(() => {
      window.__pushCaption(
        "Aaron Rovic De Castro",
        "Why use parametric test? Parametric tests require data to follow a normal distribution and apply to interval or ratio data.",
      );
    });
    await meetPage.waitForTimeout(1400);

    // Slide 3: Same-template transition ("T-Test Overview")
    await meetPage.evaluate(() => window.__setSimSlide(2, false));
    await meetPage.waitForTimeout(7000);
    await meetPage.evaluate(() => {
      window.__pushCaption(
        "Jhudilyn Mae Macalalad",
        "A t-test is a statistical tool used to compare means and determines whether a difference between groups is significant.",
      );
    });
    await meetPage.waitForTimeout(1400);

    // Slide 4: Same-template transition ("Problem Statement")
    await meetPage.evaluate(() => window.__setSimSlide(3, false));
    await meetPage.waitForTimeout(7000);
    await meetPage.evaluate(() => {
      window.__pushCaption(
        "Jhudilyn Mae Macalalad",
        "In a Data Analysis class, the instructor administered a ten-item quiz to male and female students.",
      );
    });
    await meetPage.waitForTimeout(1400);

    // Push a realistic Taglish Google Meet gibberish line on Slide 4 to verify Hybrid Whisper trigger & upgrade
    await meetPage.evaluate(() => {
      window.__pushCaption(
        "Jhudilyn Mae Macalalad",
        "Temperature mismo. El cupras. So, enjoy Bayan! Reindeer effectiven. Uh, Par. Super! Young.",
      );
    });
    await meetPage.waitForTimeout(1200);

    // Red pen underline on Slide 4 — MUST NOT create a duplicate Slide 5!
    await meetPage.evaluate(() => window.__setSimSlide(3, true));
    await meetPage.waitForTimeout(7000);

    console.log("[4/6] Simulated 4 same-template slides + red pen annotation + multi-speaker + gibberish captions");

    // Check Dashboard live sync BEFORE clicking Stop (no reload!)
    await dashPage.bringToFront();
    await dashPage.waitForTimeout(1000);
    const liveDashInfo = await dashPage.evaluate(async () => {
      const thumbs = document.querySelectorAll(".slide-thumb").length;
      const head = document.querySelector(".slide-viewer .card-head h2")?.textContent || "";
      const stored = await chrome.storage.local.get(["activeLectureId", "activeSlideId"]);
      const lectureId = stored.activeLectureId;
      const slide1Check = await chrome.runtime.sendMessage({
        action: "CHECK_WINDOW_CAPTION_QUALITY",
        lectureId,
        slideId: `${lectureId}-s1`,
        windowStartSec: 0,
        windowEndSec: 12,
      });
      const slide4Check = await chrome.runtime.sendMessage({
        action: "CHECK_WINDOW_CAPTION_QUALITY",
        lectureId,
        slideId: stored.activeSlideId,
        windowStartSec: 15,
        windowEndSec: 45,
      });
      const hallucinationCheck = await chrome.runtime.sendMessage({
        action: "APPLY_SLIDE_WHISPER_TRANSCRIPT",
        lectureId,
        slideId: stored.activeSlideId,
        text: "you you",
      });
      const taglishApply = await chrome.runtime.sendMessage({
        action: "APPLY_SLIDE_WHISPER_TRANSCRIPT",
        lectureId,
        slideId: stored.activeSlideId,
        text: "Dito sa Data Analysis quiz, ikukumpara natin ang male at female scores gamit ang two-tailed t-test at 0.05 level of significance.",
      });
      return { thumbs, head, slide1Check, slide4Check, hallucinationCheck, taglishApply };
    });
    console.log(
      `[5/6] Live Dashboard (NO refresh): ${liveDashInfo.thumbs} slide thumbs visible | Auto-followed to: "${liveDashInfo.head.trim()}"`,
    );
    console.log(
      `      Hybrid Whisper gate: Slide 1 clean (needsWhisper=${liveDashInfo.slide1Check?.needsWhisper}) | Slide 4 gibberish (needsWhisper=${liveDashInfo.slide4Check?.needsWhisper}, reason=${liveDashInfo.slide4Check?.reason})`,
    );
    console.log(
      `      Per-slide Taglish Whisper upgrade: status=${liveDashInfo.taglishApply?.status} (Slide ${liveDashInfo.taglishApply?.slideNumber})`,
    );

    // Verify the open recording view received updated counts without a refresh, then stop from it.
    await activePopup.bringToFront();
    const metrics = activePopup.locator(".recording-metrics dd");
    assert.equal(await metrics.first().textContent(), "4");
    assert(Number(await metrics.nth(1).textContent()) > 0, "Recording popup did not receive the live word count");

    const editedSubject = "Database Systems";
    await activePopup.getByRole("button", { name: "Edit subject" }).click();
    const subjectInput = activePopup.getByRole("textbox", { name: "Subject" });
    await subjectInput.fill(editedSubject);
    await subjectInput.press("Enter");
    await activePopup.locator("strong.capture-subject-name").filter({ hasText: editedSubject }).waitFor();
    await activePopup.getByRole("button", { name: "Stop & Review Lecture" }).click();
    await meetPage.getByRole("button", { name: "Stop & review", exact: true }).click();
    await activePopup.close();
    await meetPage.waitForTimeout(1500);

    // Inspect persisted lecture directly from IndexedDB via Dashboard page
    const finalLecture = await dashPage.evaluate(async () => {
      const stored = await chrome.storage.local.get(["lastCompletedLectureId"]);
      const targetId = stored.lastCompletedLectureId;
      return await new Promise((resolve, reject) => {
        const req = indexedDB.open("jotdown-db", 2);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction("lectures", "readonly");
          const getReq = tx.objectStore("lectures").get(targetId);
          getReq.onsuccess = () => resolve(getReq.result || null);
          getReq.onerror = () => reject(getReq.error);
        };
        req.onerror = () => reject(req.error);
      });
    });

    console.log("[6/6] Verifying persisted IndexedDB lecture...");
    assert(finalLecture, "Final lecture was not found in IndexedDB!");
    assert.equal(finalLecture.subjectId, "cs311", "The edited subject should be saved with the recording");
    assert.equal(
      finalLecture.title,
      `${editedSubject} Lecture`,
      `Edited subject must update lecture.title for Library and PDF/MD exports (got "${finalLecture.title}")`,
    );

    const slideCount = finalLecture.slides.length;
    const allSegs = finalLecture.slides.flatMap((s) => s.transcript || []);
    const speakers = [...new Set(allSegs.map((s) => s.speaker))];
    const hasNoise = allSegs.some((s) => s.text.trim().toLowerCase() === "language");
    const hasAvatars = allSegs.some((s) => Boolean(s.avatarUrl));
    const hasAllImages = finalLecture.slides.every((s) => Boolean(s.imageDataUrl));
    const allSlidesAligned = finalLecture.slides.every((s) => (s.transcript || []).length >= 1);
    const refErrors = consoleErrors.filter((e) => /ReferenceError|TypeError|wordCount/i.test(e));

    console.log(`      Slides captured:   ${slideCount} (expected 4 — zero duplicate from red pen!)`);
    console.log(`      Live thumbs sync:  ${liveDashInfo.thumbs} (synced without Ctrl+Shift+R!)`);
    console.log(`      Per-slide aligned: ${allSlidesAligned} (${finalLecture.slides.map((s) => `S${s.number}:${s.transcript.length}`).join(", ")})`);
    console.log(`      Captions saved:    ${allSegs.length}`);
    console.log(`      Speakers detected: ${speakers.join(", ")}`);
    console.log(`      Avatars captured:  ${hasAvatars}`);
    console.log(`      UI noise leaked:   ${hasNoise}`);
    console.log(`      JS runtime errors: ${refErrors.length}`);

    assert.equal(slideCount, 4, `Expected exactly 4 slides (no red-pen duplicate), got ${slideCount}`);
    assert(liveDashInfo.thumbs >= 4, `Dashboard did not live-sync all 4 slides without refresh (got ${liveDashInfo.thumbs})`);
    assert.equal(liveDashInfo.head.trim(), "Slide 4", `Dashboard did not auto-follow to Slide 4 (got "${liveDashInfo.head}")`);
    assert.equal(liveDashInfo.slide1Check?.needsWhisper, false, "Clean Slide 1 should NOT trigger live Whisper");
    assert.equal(liveDashInfo.slide4Check?.needsWhisper, true, "Gibberish Slide 4 MUST trigger live Whisper");
    assert.equal(
      liveDashInfo.hallucinationCheck?.status,
      "ignored-hallucination",
      "Whisper silence hallucination ('you you') must be rejected without touching raw captions",
    );
    assert.equal(liveDashInfo.taglishApply?.status, "saved", "Per-slide Taglish Whisper upgrade failed");
    const slide4Segs = finalLecture.slides[3]?.transcript || [];
    assert(
      slide4Segs.some((s) => s.source !== "whisper-verified" && /administered a ten-item quiz/i.test(s.text)),
      "Additive Whisper rule violated: original Google Meet raw captions on Slide 4 were deleted/overwritten!",
    );
    assert(
      slide4Segs.some((s) => s.source === "whisper-verified" && /ikukumpara natin/i.test(s.text) && s.speaker === "Jhudilyn Mae Macalalad" && Boolean(s.avatarUrl)),
      "Slide 4 Taglish Whisper addition did not preserve speaker + avatar + Taglish text",
    );
    assert.equal(allSlidesAligned, true, "Every slide should have its synced caption(s)");
    assert(hasAllImages, "One or more slides missing imageDataUrl");
    assert(speakers.includes("Jhudilyn Mae Macalalad"), "Missing primary speaker");
    assert(speakers.includes("Aaron Rovic De Castro"), "Missing second speaker");
    assert.equal(hasAvatars, true, "Missing speaker avatar URLs");
    assert.equal(hasNoise, false, "UI noise 'language' leaked into transcript!");
    assert.equal(refErrors.length, 0, `JS errors detected: ${refErrors.join(" | ")}`);

    // Verify REAL Meeting #2: Auto-Stop & Redirect on red Leave Call button + Multi-session IndexedDB persistence!
    const lec1Id = finalLecture.id;
    await context.route("https://meet.google.com/jot-test-sim2", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "text/html; charset=utf-8",
        body: buildSimulatedMeetHtml().replace("Meet - jot-test-sim", "Meet - jot-test-sim2"),
      });
    });

    const meetPage2 = await context.newPage();
    meetPage2.on("pageerror", (err) => consoleErrors.push(String(err)));
    await meetPage2.goto("https://meet.google.com/jot-test-sim2", { waitUntil: "domcontentloaded" });
    await meetPage2.locator("#jotdown-meet-prompt").waitFor({ timeout: 6000 });
    await startFromMeetPrompt(meetPage2, "HCI Lecture 2");
    await meetPage2.locator("#jotdown-pill").waitFor({ timeout: 8000 });
    await meetPage2.waitForFunction(() => window.__simState?.ccEnabled === true, { timeout: 6000 });
    await meetPage2.evaluate(() => {
      window.__pushCaption("Prof. Reyes", "Second meeting verified for auto-stop on red Leave call button.");
    });
    await meetPage2.waitForTimeout(1400);

    // Click Google Meet's red Leave Call button (NOT JotDown's Stop button!)
    await meetPage2.locator("#leave-call-btn").click();
    await meetPage2.waitForFunction(
      () => {
        const host = document.getElementById("jotdown-overlay-root");
        return !host?.shadowRoot?.getElementById("jotdown-pill");
      },
      { timeout: 6000 },
    );
    await meetPage2.waitForTimeout(1200);

    const postLeaveState = await dashPage.evaluate(async () => {
      const stored = await chrome.storage.local.get(["isCapturing", "lastCompletedLectureId"]);
      const db = await new Promise((res, rej) => {
        const req = indexedDB.open("jotdown-db", 2);
        req.onsuccess = () => res(req.result);
        req.onerror = () => rej(req.error);
      });
      const allLectures = await new Promise((res) => {
        const g = db.transaction("lectures", "readonly").objectStore("lectures").getAll();
        g.onsuccess = () => res(g.result.filter((l) => !l.deleted));
      });
      return { stored, ids: allLectures.map((l) => l.id), count: allLectures.length };
    });

    assert.equal(postLeaveState.stored.isCapturing, false, "JotDown should auto-stop when Meet Leave call is clicked!");
    assert(
      postLeaveState.stored.lastCompletedLectureId && postLeaveState.stored.lastCompletedLectureId !== lec1Id,
      "Second lecture should be recorded as lastCompletedLectureId after Meet Leave call!",
    );
    console.log("      PASS: Red Leave Call button auto-stopped JotDown, removed pill, and redirected to Dashboard!");

    // Reload Dashboard and verify BOTH Meeting #1 and Meeting #2 stay persisted & newest-first in Recordings!
    await dashPage.reload({ waitUntil: "domcontentloaded" });
    await dashPage.waitForTimeout(1000);
    await dashPage.locator('button:has-text("Recordings")').click();
    await dashPage.waitForTimeout(500);

    const libraryCheck = await dashPage.evaluate(async () => {
      const db = await new Promise((res, rej) => {
        const req = indexedDB.open("jotdown-db", 2);
        req.onsuccess = () => res(req.result);
        req.onerror = () => rej(req.error);
      });
      const ids = await new Promise((res) => {
        const g = db.transaction("lectures", "readonly").objectStore("lectures").getAll();
        g.onsuccess = () => res(g.result.filter((l) => !l.deleted).map((l) => l.id));
      });
      const rowTitles = Array.from(document.querySelectorAll(".recording-row strong, .recording-title")).map(
        (el) => el.textContent?.trim() || "",
      );
      return { ids, rowTitles };
    });

    assert(libraryCheck.ids.includes(lec1Id), "First captured lecture vanished after second real Meet session + reload!");
    assert(
      libraryCheck.ids.includes(postLeaveState.stored.lastCompletedLectureId),
      "Second captured lecture missing after reload!",
    );
    assert(libraryCheck.ids.length >= 14, `Expected >= 14 lectures (12 seed + 2 recordings), got ${libraryCheck.ids.length}`);
    console.log(
      `      Multi-session DB:  ${libraryCheck.ids.length} active lectures persisted (Meeting #1 + Meeting #2 both intact!)`,
    );

    console.log("\nALL E2E CHECKS PASSED 100%!\n");
  } finally {
    await context.close();
    fs.rmSync(tempProfile, { recursive: true, force: true });
  }
}

async function runLiveMeetYouTubeWorkflow() {
  console.log("\n=== JotDown Live Workflow (Real Google Meet + Real YouTube Lecture) ===\n");
  ensureDistBuilt();

  const executablePath = ensureChromiumExecutable();
  fs.mkdirSync(PROFILE_DIR, { recursive: true });

  const context = await chromium.launchPersistentContext(PROFILE_DIR, {
    headless: false,
    executablePath,
    viewport: { width: 1366, height: 820 },
    args: [
      `--disable-extensions-except=${DIST_DIR}`,
      `--load-extension=${DIST_DIR}`,
      "--auto-select-tab-capture-source-by-title=YouTube",
      "--autoplay-policy=no-user-gesture-required",
      "--use-fake-ui-for-media-stream",
    ],
  });

  const extId = await getExtensionId(context);
  console.log(`[1/5] Chromium launched with JotDown (${extId}) & persistent profile (.e2e-profile/)`);

  // Tab 1: YouTube lecture tab
  const ytPage = context.pages()[0] || (await context.newPage());
  await ytPage.goto(YOUTUBE_URL, { waitUntil: "domcontentloaded" });
  console.log(`[2/5] Opened YouTube tab: ${YOUTUBE_URL}`);

  // Tab 2: Real Google Meet new meeting
  const meetPage = await context.newPage();
  await meetPage.goto("https://meet.google.com/new", { waitUntil: "domcontentloaded" });
  console.log("[3/5] Opened meet.google.com/new");
  console.log("      (If this is your first run, sign into Google once in the opened browser — your session will be saved in .e2e-profile/.)");
  console.log("      Waiting for active Google Meet call toolbar...");

  // Wait up to 3 minutes for user to sign in (first time only) & enter the Meet call
  await meetPage.waitForSelector('button[aria-label*="Leave call" i], button[aria-label*="Present now" i], button[aria-label*="Share screen" i]', {
    timeout: 180000,
  });
  console.log("[4/5] Joined real Google Meet call! Starting screen share of YouTube tab + JotDown capture...");

  // Attempt to click Present Now / Share Screen (Chrome flag auto-selects the YouTube tab!)
  try {
    const shareBtn = meetPage.locator('button[aria-label*="Present now" i], button[aria-label*="Share screen" i]').first();
    if (await shareBtn.isVisible({ timeout: 3000 })) {
      await shareBtn.click();
      await meetPage.waitForTimeout(800);
      const tabOption = meetPage.locator('[role="menuitem"]:has-text("A tab"), li:has-text("A tab")').first();
      if (await tabOption.isVisible({ timeout: 2500 })) {
        await tabOption.click();
      }
    }
  } catch {
    console.log("      (If Meet prompted a manual share option, click the YouTube tab to present it.)");
  }

  // Open JotDown Popup -> Start Capture on the real Meet tab (with inject fallback)
  const popupPage = await context.newPage();
  await popupPage.goto(`chrome-extension://${extId}/popup.html`, { waitUntil: "domcontentloaded" });
  await popupPage.waitForTimeout(500);
  await meetPage.bringToFront();
  const startResult = await popupPage.evaluate(async (subject) => {
    const tabs = await chrome.tabs.query({ url: "https://meet.google.com/*" });
    const meetTab = tabs[0];
    if (!meetTab?.id) throw new Error("Real Meet tab not found");
    await chrome.storage.local.set({ subject, whisperMode: "auto" });
    const payload = { action: "START_CONFIRMED_CAPTURE", subject, permissionConfirmed: true };
    try {
      const response = await chrome.tabs.sendMessage(meetTab.id, payload);
      if (response) return response;
    } catch {
      // The Meet tab may have opened before the extension loaded.
    }
    await chrome.scripting.executeScript({ target: { tabId: meetTab.id }, files: ["content.js"] });
    return chrome.tabs.sendMessage(meetTab.id, payload);
  }, SUBJECT_LABEL);
  assert.equal(startResult?.status, "started");
  await popupPage.close();

  await meetPage.locator("#jotdown-pill").waitFor();

  console.log(`[5/5] Recording live for ${LIVE_DURATION_SEC}s... (YouTube + real Meet + JotDown active)`);
  console.log("      Tip: To also test Hybrid Whisper tab audio recording in live mode, start via the JotDown toolbar icon once.");
  await meetPage.waitForTimeout(LIVE_DURATION_SEC * 1000);

  // Stop & open Review Dashboard (leave browser open so user can inspect the captured lecture & PDF!)
  await meetPage.evaluate(() => {
    document.getElementById("jotdown-overlay-root").shadowRoot.getElementById("btn-stop").click();
  });
  await meetPage.waitForTimeout(500);
  await meetPage.evaluate(() => {
    document.getElementById("jotdown-overlay-root").shadowRoot.getElementById("modal-btn-confirm").click();
  });

  console.log("\nLive test session completed and Review Dashboard opened! Close Chromium when done reviewing.\n");
}

if (isLiveMode) {
  runLiveMeetYouTubeWorkflow().catch((err) => {
    console.error("\nLIVE WORKFLOW ERROR:", err);
    process.exit(1);
  });
} else {
  runSimulatedE2E().catch((err) => {
    console.error("\nE2E WORKFLOW FAILED:", err);
    process.exit(1);
  });
}
