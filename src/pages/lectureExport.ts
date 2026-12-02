import { formatDate } from "../components/DashboardPrimitives";
import { getSpeakerColor, getSpeakerInitials } from "../components/Icons";
import { getSlideQuickNotes, type Bookmark, type Lecture, type Slide } from "../data";

export type ExportMode = "both" | "raw" | "polished";

export type LectureExportOptions = {
  mode?: ExportMode;
  bookmarks?: Bookmark[];
};

function formatSlideHeading(item: Slide): string {
  const title = (item.title || "").trim();
  if (!title || /^slide\s+\d+$/i.test(title)) {
    return `Slide ${item.number}`;
  }
  return `Slide ${item.number}: ${title}`;
}

function cleanExportPolishedHtml(html: string): string {
  return (html || "")
    .replace(
      /<(?:h[1-6]|p)[^>]*>\s*(?:&lt;|<)\s*(?:short\s+topic\s+title|topic\s+title)\s*(?:&gt;|>)\s*<\/(?:h[1-6]|p)>/gi,
      "",
    )
    .replace(/\\text\{([^}]*)\}/g, "$1")
    .replace(/\\frac\{([^}]*)\}\{([^}]*)\}/g, "($1) / ($2)")
    .replace(/\\times/g, "×")
    .replace(/\\\[\s*([\s\S]*?)\s*\\\]/g, "$1")
    .replace(/\\\(\s*([\s\S]*?)\s*\\\)/g, "$1")
    .trim();
}

function htmlToMarkdown(html: string) {
  return html
    .replace(/<h3[^>]*>(.*?)<\/h3>/gi, "### $1\n\n")
    .replace(/<strong[^>]*>(.*?)<\/strong>/gi, "**$1**")
    .replace(/<em[^>]*>(.*?)<\/em>/gi, "*$1*")
    .replace(/<li[^>]*>(.*?)<\/li>/gi, "- $1\n")
    .replace(/<\/(p|ul|ol|aside|div)>/gi, "\n\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function isPlaceholderPolished(html: string) {
  const plain = html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  if (!plain) return true;
  return /Click\s+Re-polish with Local AI\s+to organize into structured notes/i.test(plain);
}

function modeSuffix(mode: ExportMode): string {
  if (mode === "raw") return " - Raw Transcript";
  if (mode === "polished") return " - AI Polished";
  return "";
}

function getSlideBookmarks(lectureId: string, slideId: string, bookmarks?: Bookmark[]): Bookmark[] {
  if (!bookmarks || bookmarks.length === 0) return [];
  return bookmarks.filter((b) => b.lectureId === lectureId && b.slideId === slideId);
}

export function downloadLectureMarkdown(lecture: Lecture, options: LectureExportOptions = {}) {
  const mode: ExportMode = options.mode || "both";
  const includePolished = mode === "both" || mode === "polished";
  const includeRaw = mode === "both" || mode === "raw";

  const mdBody = lecture.slides
    .map((item) => {
      const slideBookmarks = getSlideBookmarks(lecture.id, item.id, options.bookmarks);
      const isBookmarked = slideBookmarks.length > 0;
      const heading = formatSlideHeading(item);
      const bookmarkBadge = isBookmarked ? " ★ Bookmarked" : "";
      const sections = [`## ${heading}${bookmarkBadge} (${item.time})`];

      if (item.imageDataUrl) {
        sections.push(`![${heading}](${item.imageDataUrl})`);
      }

      if (isBookmarked) {
        const bmLines = slideBookmarks
          .map((b) => `- ★ **Bookmarked (${b.timestamp})**${b.note ? `: ${b.note}` : ""}`)
          .join("\n");
        sections.push(bmLines);
      }

      const cleanedPolished = cleanExportPolishedHtml(item.polished);
      const hasPolished = includePolished && !isPlaceholderPolished(cleanedPolished);
      if (hasPolished) {
        sections.push(`### AI Polished Summary & Key Points\n\n${htmlToMarkdown(cleanedPolished)}`);
      }

      const hasRaw = includeRaw && Boolean(item.transcript && item.transcript.length > 0);
      if (hasRaw) {
        const rawLines = item.transcript
          .map((seg) => {
            const spk =
              seg.speaker && seg.speaker.trim() && seg.speaker !== "Speaker"
                ? ` **${seg.speaker.trim()}**: `
                : " ";
            return `- (${seg.time})${spk}${seg.correctedText || seg.text}`;
          })
          .join("\n");
        sections.push(`### Raw Transcript\n\n${rawLines}`);
      }

      const quickNotes = getSlideQuickNotes(item);
      const personalText = item.personal ? htmlToMarkdown(item.personal) : "";
      if (personalText || quickNotes.length > 0) {
        const noteParts: string[] = [];
        if (personalText) noteParts.push(personalText);
        if (quickNotes.length > 0) {
          noteParts.push(quickNotes.map((q) => `- (${q.time}) ${q.text}`).join("\n"));
        }
        sections.push(`### My Notes\n\n${noteParts.join("\n\n")}`);
      }

      if (!hasPolished && !hasRaw && !personalText && quickNotes.length === 0) {
        sections.push("_No notes or captions recorded for this slide._");
      }
      return sections.join("\n\n");
    })
    .join("\n\n---\n\n");

  const modeLabel =
    mode === "raw"
      ? "Raw Transcript"
      : mode === "polished"
        ? "AI Polished Notes"
        : "AI Polished + Raw Transcript";
  const content = `# ${lecture.title}\n${formatDate(lecture.date)} · ${modeLabel}\n\n${mdBody}\n`;
  const slug = `${lecture.title}${modeSuffix(mode)}`
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");
  const url = URL.createObjectURL(new Blob([content], { type: "text/markdown;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `${slug || "jotdown-notes"}.md`;
  link.click();
  URL.revokeObjectURL(url);
}

export function printLecturePdf(lecture: Lecture, options: LectureExportOptions = {}) {
  const mode: ExportMode = options.mode || "both";
  const includePolished = mode === "both" || mode === "polished";
  const includeRaw = mode === "both" || mode === "raw";

  const escapeHtml = (value: string) =>
    value
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");

  const slidesHtml = lecture.slides
    .map((item) => {
      const slideBookmarks = getSlideBookmarks(lecture.id, item.id, options.bookmarks);
      const isBookmarked = slideBookmarks.length > 0;
      const heading = formatSlideHeading(item);
      const bookmarkBadgeHtml = isBookmarked
        ? `<span class="bookmark-pill">★ Bookmarked</span>`
        : "";
      const bookmarkNotesHtml = slideBookmarks.some((b) => b.note)
        ? `<div class="bookmark-callout"><strong>★ Bookmarked Moments</strong><ul>${slideBookmarks
            .map(
              (b) =>
                `<li><span class="raw-time">${escapeHtml(b.timestamp)}</span>${
                  b.note ? ` — ${escapeHtml(b.note)}` : ""
                }</li>`,
            )
            .join("")}</ul></div>`
        : "";

      const shotHtml = item.imageDataUrl
        ? `<img class="slide-shot" src="${item.imageDataUrl}" alt="${escapeHtml(heading)}" />`
        : "";
      const cleanedPolished = cleanExportPolishedHtml(item.polished);
      const hasPolished = includePolished && !isPlaceholderPolished(cleanedPolished);
      const polishedHtml = hasPolished
        ? `<div class="notes"><h3>AI Polished Summary & Key Points</h3>${cleanedPolished}</div>`
        : "";
      const hasRaw = includeRaw && Boolean(item.transcript && item.transcript.length > 0);
      const transcriptHtml = hasRaw
        ? `<div class="notes raw-block"><h3>Raw Transcript</h3>${item.transcript
            .map((seg, sIdx, arr) => {
              const speaker = (seg.speaker && seg.speaker.trim()) || "Speaker";
              const isNewSpeaker = sIdx === 0 || arr[sIdx - 1].speaker !== seg.speaker;
              const palette = getSpeakerColor(speaker);
              const initials = getSpeakerInitials(speaker);
              const avatarHtml = seg.avatarUrl
                ? `<img class="raw-speaker-avatar" src="${escapeHtml(seg.avatarUrl)}" alt="${escapeHtml(speaker)}" onerror="this.style.display='none';if(this.nextElementSibling)this.nextElementSibling.style.display='inline-flex'" /><span class="raw-speaker-initials" style="background:${palette.bg};color:${palette.color};display:none">${initials}</span>`
                : `<span class="raw-speaker-initials" style="background:${palette.bg};color:${palette.color}">${initials}</span>`;
              const whisperTag =
                seg.source === "whisper-verified" || seg.source === "whisper-fallback"
                  ? `<span class="whisper-pill">✓ Whisper</span>`
                  : "";
              const headerHtml = isNewSpeaker
                ? `<div class="raw-speaker-header">${avatarHtml}<span class="speaker-pill">${escapeHtml(speaker)}</span>${whisperTag}</div>`
                : "";
              return `
                <div class="raw-turn">
                  ${headerHtml}
                  <p class="raw-line"><span class="raw-time">${escapeHtml(seg.time)}</span> — ${escapeHtml(seg.correctedText || seg.text)}</p>
                </div>
              `;
            })
            .join("")}</div>`
        : "";

      const quickNotes = getSlideQuickNotes(item);
      const quickNotesHtml =
        quickNotes.length > 0
          ? `<ul class="quick-notes-list">${quickNotes
              .map(
                (q) =>
                  `<li><span class="raw-time">${escapeHtml(q.time)}</span> — ${escapeHtml(q.text)}</li>`,
              )
              .join("")}</ul>`
          : "";
      const personalHtml =
        item.personal || quickNotes.length > 0
          ? `<div class="personal"><h3>My Notes</h3>${item.personal ? `<div>${item.personal}</div>` : ""}${quickNotesHtml}</div>`
          : "";
      const emptyHtml =
        !hasPolished && !hasRaw && !item.personal && quickNotes.length === 0
          ? `<p class="empty-note">No notes or captions recorded for this slide.</p>`
          : "";

      return `
        <section class="slide${isBookmarked ? " slide-bookmarked" : ""}">
          <div class="slide-head">
            <div class="slide-head-left">
              <h2>${escapeHtml(heading)}</h2>
              ${bookmarkBadgeHtml}
            </div>
            <span>${escapeHtml(item.time)}</span>
          </div>
          ${shotHtml}
          ${bookmarkNotesHtml}
          ${polishedHtml}
          ${transcriptHtml}
          ${personalHtml}
          ${emptyHtml}
        </section>
      `;
    })
    .join("");

  const modeLabel =
    mode === "raw"
      ? "Raw Transcript"
      : mode === "polished"
        ? "AI Polished Notes"
        : "AI Polished + Raw Transcript";

  const docHtml = `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(`${lecture.title}${modeSuffix(mode)}`)}</title>
  <style>
    @page { margin: 16mm; }
    body {
      font-family: "DM Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      color: #14153f;
      line-height: 1.55;
      margin: 0;
      padding: 0;
    }
    header {
      border-bottom: 1px solid #e2e8f0;
      padding-bottom: 8px;
      margin-bottom: 14px;
    }
    h1 {
      font-size: 22px;
      margin: 0 0 4px;
      letter-spacing: -0.3px;
    }
    .date {
      font-size: 13px;
      color: #64748b;
    }
    .slide {
      margin-bottom: 20px;
      padding-bottom: 16px;
      border-bottom: 1px solid #e2e8f0;
    }
    .slide-bookmarked {
      border-left: 3px solid #f59e0b;
      padding-left: 12px;
    }
    .slide-head {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      margin-bottom: 8px;
      break-after: avoid;
      page-break-after: avoid;
    }
    .slide-head-left {
      display: flex;
      align-items: center;
      gap: 8px;
    }
    .slide-head, .slide-shot {
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .slide-head h2 {
      font-size: 15px;
      margin: 0;
    }
    .slide-head > span {
      font-size: 12px;
      color: #64748b;
    }
    .bookmark-pill {
      display: inline-block;
      font-size: 10.5px;
      font-weight: 700;
      color: #92400e;
      background: #fef3c7;
      border: 1px solid #fcd34d;
      border-radius: 9999px;
      padding: 1px 8px;
    }
    .bookmark-callout {
      margin: 6px 0 8px;
      padding: 7px 10px;
      background: #fffbeb;
      border-left: 2px solid #f59e0b;
      font-size: 12px;
      color: #78350f;
    }
    .bookmark-callout ul {
      margin: 4px 0 0;
      padding-left: 16px;
    }
    .slide-shot {
      display: block;
      width: 100%;
      max-height: 280px;
      object-fit: contain;
      border-radius: 8px;
      border: 1px solid #e2e8f0;
      margin: 6px 0 10px;
      background: #0f172a;
    }
    .notes { font-size: 13px; }
    .notes h3 { font-size: 13.5px; margin: 6px 0 4px; }
    .notes p, .notes ul { margin: 0 0 6px; }
    .notes ul { padding-left: 18px; }
    .raw-turn { margin-bottom: 6px; }
    .raw-speaker-header {
      display: flex;
      align-items: center;
      gap: 6px;
      margin-top: 7px;
      margin-bottom: 2px;
    }
    .raw-speaker-avatar {
      width: 18px;
      height: 18px;
      border-radius: 50%;
      object-fit: cover;
      display: inline-block;
      vertical-align: middle;
      border: 1px solid rgba(0, 0, 0, 0.08);
      flex-shrink: 0;
    }
    .raw-speaker-initials {
      width: 18px;
      height: 18px;
      border-radius: 50%;
      font-size: 9px;
      font-weight: 700;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      vertical-align: middle;
      flex-shrink: 0;
    }
    .speaker-pill {
      display: inline-block;
      font-size: 11px;
      font-weight: 700;
      color: #3730a3;
      background: #eef2ff;
      padding: 1.5px 7px;
      border-radius: 9999px;
      border: 1px solid #c7d2fe;
    }
    .whisper-pill {
      display: inline-block;
      font-size: 9.5px;
      font-weight: 600;
      color: #047857;
      background: #ecfdf5;
      padding: 1px 6px;
      border-radius: 9999px;
      border: 1px solid #a7f3d0;
    }
    .raw-line { font-size: 12.5px; margin: 0 0 2px; }
    .raw-time { color: #64748b; font-size: 11.5px; }
    .empty-note { font-size: 12.5px; color: #64748b; font-style: italic; margin: 4px 0; }
    .personal {
      margin-top: 8px;
      padding: 8px 10px;
      background: #f8fafc;
      border-left: 2px solid #6247f5;
      font-size: 12.5px;
    }
    .personal h3 { font-size: 13px; margin: 0 0 4px; }
    .quick-notes-list { margin: 4px 0 0; padding-left: 16px; }
  </style>
</head>
<body>
  <header>
    <h1>${escapeHtml(lecture.title)}</h1>
    <div class="date">${escapeHtml(formatDate(lecture.date))} · ${escapeHtml(modeLabel)}</div>
  </header>
  ${slidesHtml}
</body>
</html>`;

  const iframe = document.createElement("iframe");
  iframe.style.position = "fixed";
  iframe.style.right = "0";
  iframe.style.bottom = "0";
  iframe.style.width = "0";
  iframe.style.height = "0";
  iframe.style.border = "0";
  document.body.appendChild(iframe);

  const frameDoc = iframe.contentWindow?.document;
  if (frameDoc) {
    frameDoc.open();
    frameDoc.write(docHtml);
    frameDoc.close();
    const images = Array.from(frameDoc.querySelectorAll("img"));
    const waitImages = Promise.all(
      images.map((img) =>
        img.complete
          ? img.decode?.().catch(() => {})
          : new Promise<void>((resolve) => {
              img.onload = () => resolve();
              img.onerror = () => resolve();
            }),
      ),
    );
    Promise.race([waitImages, new Promise<void>((resolve) => window.setTimeout(resolve, 1200))]).then(
      () => {
        const previousTitle = document.title;
        const safePdfTitle =
          `${(lecture.title || "JotDown Lecture").trim() || "JotDown Lecture"}${modeSuffix(mode)}`;
        let cleaned = false;
        const cleanupPrint = () => {
          if (cleaned) return;
          cleaned = true;
          document.title = previousTitle;
          iframe.remove();
        };
        document.title = safePdfTitle;
        iframe.contentWindow?.addEventListener("afterprint", cleanupPrint, { once: true });
        window.addEventListener("afterprint", cleanupPrint, { once: true });
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
        window.setTimeout(cleanupPrint, 60000);
      },
    );
  } else {
    iframe.remove();
  }
}
