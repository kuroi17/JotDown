import {
  defaultAppearance,
  getSlideQuickNotes,
  subjects,
  type Appearance,
  type Bookmark,
  type Lecture,
  type LibraryFolder,
  type QuickNote,
  type Slide,
} from "../data";

export const DB_NAME = "jotdown-db";
export const DB_VERSION = 2;
export const SYNC_CHANNEL_NAME = "jotdown-sync";

export type LocalAiModelId = "Qwen2.5-0.5B-Instruct" | "SmolLM2-360M-Instruct";
export type WhisperMode = "auto" | "live" | "post" | "off";

export type SlideAudioRecord = {
  slideId: string;
  lectureId: string;
  mimeType: string;
  chunks: Blob[];
  durationSec: number;
  updatedAt: number;
};

export type JotDownSnapshot = {
  lectures: Lecture[];
  bookmarks: Bookmark[];
  folders: LibraryFolder[];
  appearance: Appearance;
  lectureAppearances: Record<string, Appearance>;
  aiModel: LocalAiModelId;
  whisperMode: WhisperMode;
};

const STORES = ["lectures", "bookmarks", "folders", "meta", "slideAudio"] as const;
type StoreName = (typeof STORES)[number];
const discardedCapturePrefix = "discardedCapture:";

const bundledLectureIds = new Set([
  "lecture-client-server",
  "lecture-local-first",
  "lecture-web-security",
  "lecture-rest",
  "lecture-heuristics",
  "lecture-accessibility",
  "lecture-research",
  "lecture-normalization",
  "sample-client-server-architecture",
  "sample-css-flexbox-grid",
  "sample-usability-testing",
  "sample-sql-joins",
]);

const bundledFolderIcons = new Map([
  ["it314", "code"],
  ["it321", "layout"],
  ["cs311", "database"],
]);

function isBundledFolder(folder: LibraryFolder): boolean {
  const icon = bundledFolderIcons.get(folder.id);
  const subject = subjects.find(({ id }) => id === folder.id);
  return Boolean(icon && subject && folder.icon === icon && folder.name === subject.code &&
    folder.description === subject.name && folder.color === subject.color);
}

function unfileMissingFolder(lecture: Lecture, folderIds: ReadonlySet<string>): Lecture {
  if (lecture.folderId === null || (lecture.folderId && folderIds.has(lecture.folderId))) return lecture;
  return { ...lecture, folderId: null };
}

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains("lectures")) {
        db.createObjectStore("lectures", { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains("bookmarks")) {
        db.createObjectStore("bookmarks", { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains("folders")) {
        db.createObjectStore("folders", { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains("meta")) {
        db.createObjectStore("meta", { keyPath: "key" });
      }
      if (!db.objectStoreNames.contains("slideAudio")) {
        const store = db.createObjectStore("slideAudio", { keyPath: "slideId" });
        store.createIndex("lectureId", "lectureId", { unique: false });
      }
    };

    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => {
        db.close();
        dbPromise = null;
      };
      db.onclose = () => {
        dbPromise = null;
      };
      resolve(db);
    };

    request.onerror = () => {
      dbPromise = null;
      reject(request.error || new Error("Failed to open IndexedDB"));
    };
  });

  return dbPromise;
}

function reqToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error("IndexedDB transaction aborted"));
  });
}

async function getAllFromStore<T>(storeName: StoreName): Promise<T[]> {
  const db = await openDb();
  const tx = db.transaction(storeName, "readonly");
  const result = await reqToPromise<T[]>(tx.objectStore(storeName).getAll());
  await txDone(tx);
  return result;
}

async function getByKey<T>(storeName: StoreName, key: IDBValidKey): Promise<T | undefined> {
  const db = await openDb();
  const tx = db.transaction(storeName, "readonly");
  const result = await reqToPromise<T | undefined>(tx.objectStore(storeName).get(key));
  await txDone(tx);
  return result;
}

async function putOne<T>(storeName: StoreName, value: T): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(storeName, "readwrite");
  tx.objectStore(storeName).put(value);
  await txDone(tx);
}

async function deleteOne(storeName: StoreName, key: IDBValidKey): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(storeName, "readwrite");
  tx.objectStore(storeName).delete(key);
  await txDone(tx);
}

async function replaceStore<T>(storeName: StoreName, items: T[]): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(storeName, "readwrite");
  const store = tx.objectStore(storeName);
  store.clear();
  for (const item of items) {
    store.put(item);
  }
  await txDone(tx);
}

export function normalizeAppearance(raw?: Partial<Appearance>): Appearance {
  const merged = { ...defaultAppearance, ...(raw || {}) };
  if (merged.font !== "DM Sans" && merged.font !== "Arial" && merged.font !== "Georgia") {
    merged.font = "DM Sans";
  }
  return merged;
}

async function getDiscardedCaptureIds(tx: IDBTransaction): Promise<Set<string>> {
  const range = IDBKeyRange.bound(discardedCapturePrefix, `${discardedCapturePrefix}\uffff`);
  const keys = await reqToPromise(tx.objectStore("meta").getAllKeys(range));
  return new Set(keys.map((key) => String(key).slice(discardedCapturePrefix.length)));
}

// Upsert without clearing recordings written by the background service worker.
export async function syncLectures(lectures: Lecture[]): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(["lectures", "meta"], "readwrite");
  const store = tx.objectStore("lectures");
  const discarded = await getDiscardedCaptureIds(tx);
  for (const lecture of lectures) {
    if (!discarded.has(lecture.id)) store.put(lecture);
  }
  await txDone(tx);
}

// --- Lectures ---
export const getAllLectures = () => getAllFromStore<Lecture>("lectures");
export const getLecture = (id: string) => getByKey<Lecture>("lectures", id);
export const putLecture = (lecture: Lecture) => syncLectures([lecture]);
export const deleteLecture = (id: string) => deleteOne("lectures", id);

async function saveSlideText(
  lectureId: string,
  slideId: string,
  fields: Partial<Pick<Slide, "polished" | "personal">>,
): Promise<boolean> {
  if (typeof chrome !== "undefined" && chrome.runtime?.id) {
    const result = await chrome.runtime.sendMessage({
      action: "UPDATE_SLIDE_FIELDS", lectureId, slideId, fields,
    });
    return result?.status === "saved";
  }
  const db = await openDb();
  const tx = db.transaction("lectures", "readwrite");
  const store = tx.objectStore("lectures");
  const lecture = await reqToPromise<Lecture | undefined>(store.get(lectureId));
  const slide = lecture?.slides.find(({ id }) => id === slideId);
  if (lecture && slide && !lecture.deleted) {
    Object.assign(slide, fields);
    store.put(lecture);
  }
  await txDone(tx);
  if (!slide || lecture?.deleted) return false;
  broadcastSync("slide-fields-updated");
  return true;
}

export async function saveSlidePolish(lectureId: string, slideId: string, polished: string): Promise<void> {
  if (!await saveSlideText(lectureId, slideId, { polished })) {
    throw new Error("Could not save the polished slide.");
  }
}

export const saveSlideStudyNote = (lectureId: string, slideId: string, personal: string) =>
  saveSlideText(lectureId, slideId, { personal });

export async function saveSlideQuickNote(lectureId: string, slideId: string, note: QuickNote): Promise<boolean> {
  if (typeof chrome !== "undefined" && chrome.runtime?.id) {
    const { id: noteId, ...fields } = note;
    const result = await chrome.runtime.sendMessage({
      action: "UPDATE_SLIDE_QUICK_NOTE", lectureId, slideId, noteId, create: true, ...fields,
    });
    return result?.status === "saved";
  }
  const db = await openDb();
  const tx = db.transaction("lectures", "readwrite");
  const store = tx.objectStore("lectures");
  const lecture = await reqToPromise<Lecture | undefined>(store.get(lectureId));
  const slide = !lecture?.deleted && lecture?.slides.find(({ id }) => id === slideId);
  if (lecture && slide) {
    const notes = getSlideQuickNotes(slide);
    if (!notes.some(({ id }) => id === note.id)) {
      slide.quickNotes = [note, ...notes];
      delete slide.quickNote;
      store.put(lecture);
    }
  }
  await txDone(tx);
  if (slide) broadcastSync("slide-quick-notes-updated");
  return Boolean(slide);
}

// --- Bookmarks ---
export const getAllBookmarks = () => getAllFromStore<Bookmark>("bookmarks");
export async function putBookmark(bookmark: Bookmark): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(["bookmarks", "meta"], "readwrite");
  const discarded = await reqToPromise(tx.objectStore("meta").getKey(`${discardedCapturePrefix}${bookmark.lectureId}`));
  if (!discarded) tx.objectStore("bookmarks").put(bookmark);
  await txDone(tx);
}
export const deleteBookmark = (id: string) => deleteOne("bookmarks", id);

export async function updateBookmarkNote(id: string, note: string): Promise<boolean> {
  const db = await openDb();
  const tx = db.transaction("bookmarks", "readwrite");
  const store = tx.objectStore("bookmarks");
  const bookmark = await reqToPromise<Bookmark | undefined>(store.get(id));
  if (bookmark) store.put({ ...bookmark, note });
  await txDone(tx);
  return Boolean(bookmark);
}

// --- Folders ---
export const getAllFolders = () => getAllFromStore<LibraryFolder>("folders");
export const putFolder = (folder: LibraryFolder) => putOne("folders", folder);
export const deleteFolder = (id: string) => deleteOne("folders", id);
export const syncFolders = (folders: LibraryFolder[]) => replaceStore("folders", folders);

// --- Meta ---
export async function getMeta<T>(key: string): Promise<T | undefined> {
  const record = await getByKey<{ key: string; value: T }>("meta", key);
  return record?.value;
}

export async function setMeta<T>(key: string, value: T): Promise<void> {
  await putOne("meta", { key, value });
}

export async function saveLectureAppearance(lectureId: string, appearance: Appearance): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(["lectures", "meta"], "readwrite");
  const lecture = await reqToPromise<Lecture | undefined>(tx.objectStore("lectures").get(lectureId));
  if (!lecture || lecture.deleted) {
    await txDone(tx);
    throw new Error("The lecture is no longer available.");
  }
  const meta = tx.objectStore("meta");
  const record = await reqToPromise<{ value: Record<string, Appearance> } | undefined>(
    meta.get("lectureAppearances"),
  );
  meta.put({
    key: "lectureAppearances",
    value: { ...record?.value, [lectureId]: appearance },
  });
  await txDone(tx);
  broadcastSync("lecture-appearance-updated");
}

// --- Per-Slide Recorded Audio (for Post-Lecture Whisper Verification) ---
export async function getSlideAudio(slideId: string): Promise<SlideAudioRecord | undefined> {
  return getByKey<SlideAudioRecord>("slideAudio", slideId);
}

export async function saveSlideAudioBlob(
  slideId: string,
  lectureId: string,
  blob: Blob,
  mimeType: string,
  durationSec: number,
): Promise<void> {
  if (!slideId || !lectureId || !blob || blob.size === 0) return;
  const db = await openDb();
  const tx = db.transaction(["slideAudio", "meta"], "readwrite");
  const discarded = await reqToPromise(tx.objectStore("meta").getKey(`${discardedCapturePrefix}${lectureId}`));
  if (discarded) {
    await txDone(tx);
    return;
  }
  const store = tx.objectStore("slideAudio");
  const existing = (await reqToPromise(store.get(slideId))) as SlideAudioRecord | undefined;
  const chunks = existing ? [...existing.chunks, blob] : [blob];
  const next: SlideAudioRecord = {
    slideId,
    lectureId,
    mimeType: mimeType || existing?.mimeType || "audio/webm",
    chunks,
    durationSec: (existing?.durationSec || 0) + durationSec,
    updatedAt: Date.now(),
  };
  store.put(next);
  await txDone(tx);
}

export async function getLectureAudioSlideIds(lectureId: string): Promise<string[]> {
  if (!lectureId) return [];
  try {
    const db = await openDb();
    const tx = db.transaction("slideAudio", "readonly");
    const store = tx.objectStore("slideAudio");
    const idx = store.index("lectureId");
    const rows = (await reqToPromise(idx.getAll(lectureId))) as SlideAudioRecord[];
    await txDone(tx);
    return rows.filter((r) => r.chunks && r.chunks.length > 0).map((r) => r.slideId);
  } catch {
    return [];
  }
}

export async function deleteLectureAudio(lectureId: string): Promise<void> {
  if (!lectureId) return;
  try {
    const db = await openDb();
    const tx = db.transaction("slideAudio", "readwrite");
    const store = tx.objectStore("slideAudio");
    const idx = store.index("lectureId");
    const keys = (await reqToPromise(idx.getAllKeys(lectureId))) as IDBValidKey[];
    for (const k of keys) store.delete(k);
    await txDone(tx);
  } catch {
    // ignore
  }
}

// --- Cross-context sync ---
let sharedBroadcastChannel: BroadcastChannel | null = null;

export function broadcastSync(reason = "db-updated"): void {
  if (typeof BroadcastChannel === "undefined") return;
  try {
    if (!sharedBroadcastChannel) {
      sharedBroadcastChannel = new BroadcastChannel(SYNC_CHANNEL_NAME);
    }
    sharedBroadcastChannel.postMessage({ type: "DB_UPDATED", reason, ts: Date.now() });
  } catch {
    sharedBroadcastChannel = null;
  }
}

export function subscribeSync(onUpdate: (reason: string) => void): () => void {
  if (typeof BroadcastChannel === "undefined") return () => {};
  try {
    const channel = new BroadcastChannel(SYNC_CHANNEL_NAME);
    channel.onmessage = (event) => {
      if (event.data?.type === "DB_UPDATED") {
        onUpdate(event.data.reason || "db-updated");
      }
    };
    return () => channel.close();
  } catch {
    return () => {};
  }
}

// --- Transcript Sanitizer & Loop Repair (Heals existing & incoming recordings) ---
function normToken(w: string): string {
  return (w || "").toLowerCase().replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, "");
}

export function collapseTranscriptStutterLoops(text: string): string {
  const words = (text || "").trim().split(/\s+/).filter(Boolean);
  if (words.length <= 2) return (text || "").trim();

  const out: string[] = [];
  let runLen = 0;
  for (const w of words) {
    const nw = normToken(w);
    if (out.length > 0 && nw && nw === normToken(out[out.length - 1])) {
      runLen++;
      if (runLen >= 1 && nw.length >= 3) continue;
      if (runLen >= 2) continue;
    } else {
      runLen = 0;
    }
    out.push(w);
  }

  let current = out;
  for (const n of [2, 3, 4]) {
    if (current.length < n * 3) continue;
    const cleaned: string[] = [];
    let i = 0;
    while (i < current.length) {
      if (i + n * 3 <= current.length) {
        let repeat = true;
        for (let j = 0; j < n; j++) {
          const w0 = normToken(current[i + j]);
          const w1 = normToken(current[i + n + j]);
          const w2 = normToken(current[i + 2 * n + j]);
          if (!w0 || w0 !== w1 || w0 !== w2) {
            repeat = false;
            break;
          }
        }
        if (repeat) {
          for (let j = 0; j < n; j++) cleaned.push(current[i + j]);
          const pattern = current.slice(i, i + n).map(normToken);
          i += n;
          while (i + n <= current.length) {
            let matchNext = true;
            for (let j = 0; j < n; j++) {
              if (normToken(current[i + j]) !== pattern[j]) {
                matchNext = false;
                break;
              }
            }
            if (matchNext) i += n;
            else break;
          }
          continue;
        }
      }
      cleaned.push(current[i]);
      i++;
    }
    current = cleaned;
  }

  return current.join(" ");
}

function sanitizeSlideWords(
  words: string[],
  priorNgrams: Set<string>,
  ngramSize = 6,
): string[] {
  if (words.length < ngramSize) return words;
  const normed = words.map(normToken);

  // 1. Excised spans that match 6-grams already spoken on earlier slides
  const keep = new Array<boolean>(words.length).fill(true);
  if (priorNgrams.size > 0) {
    for (let i = 0; i <= words.length - ngramSize; i++) {
      let valid = true;
      const parts: string[] = [];
      for (let j = 0; j < ngramSize; j++) {
        if (!normed[i + j]) {
          valid = false;
          break;
        }
        parts.push(normed[i + j]);
      }
      if (valid && priorNgrams.has(parts.join(" "))) {
        for (let j = i; j < i + ngramSize; j++) keep[j] = false;
      }
    }
  }

  // Bridge tiny 1-5 word islands of keep=true surrounded by keep=false (minor ASR edits inside leaked blocks)
  let idx = 0;
  while (idx < keep.length) {
    if (keep[idx]) {
      let end = idx;
      while (end < keep.length && keep[end]) end++;
      const islandLen = end - idx;
      const leftFalse = idx > 0 && !keep[idx - 1];
      const rightFalse = end < keep.length && !keep[end];
      if (leftFalse && rightFalse && islandLen <= 5) {
        for (let k = idx; k < end; k++) keep[k] = false;
      }
      idx = end;
    } else {
      idx++;
    }
  }

  // Group remaining words into contiguous pass chunks
  const chunks: string[][] = [];
  let cur: string[] = [];
  for (let i = 0; i < words.length; i++) {
    if (keep[i]) {
      cur.push(words[i]);
    } else if (cur.length > 0) {
      chunks.push(cur);
      cur = [];
    }
  }
  if (cur.length > 0) chunks.push(cur);
  if (chunks.length === 0) return [];

  // 2. Drop earlier partial snapshot chunks that are superseded by a later chunk sharing a 5-gram
  const chunkNgrams: Set<string>[] = chunks.map((c) => {
    const cn = c.map(normToken);
    const set = new Set<string>();
    for (let i = 0; i <= cn.length - 5; i++) {
      const slice = cn.slice(i, i + 5);
      if (slice.every(Boolean)) set.add(slice.join(" "));
    }
    return set;
  });

  const finalChunks: string[][] = [];
  for (let i = 0; i < chunks.length; i++) {
    const ngs = chunkNgrams[i];
    if (ngs.size === 0) {
      if (chunks.slice(i + 1).some((later) => later.length >= 8)) continue;
      finalChunks.push(chunks[i]);
      continue;
    }
    let superseded = false;
    for (let later = i + 1; later < chunks.length; later++) {
      const laterSet = chunkNgrams[later];
      for (const g of ngs) {
        if (laterSet.has(g)) {
          superseded = true;
          break;
        }
      }
      if (superseded) break;
    }
    if (!superseded) finalChunks.push(chunks[i]);
  }

  const merged = finalChunks.flat();

  // 3. Collapse any remaining large within-chunk backward-splice restart loop (10-word exact repeat >= 35 words apart)
  const mNorm = merged.map(normToken);
  const result: string[] = [];
  let p = 0;
  const anchorLen = 10;
  while (p < merged.length) {
    if (p + anchorLen <= merged.length) {
      const anchorSlice = mNorm.slice(p, p + anchorLen);
      if (anchorSlice.every(Boolean)) {
        const anchorKey = anchorSlice.join(" ");
        let lastPos = -1;
        for (let j = merged.length - anchorLen; j >= p + 35; j--) {
          if (mNorm.slice(j, j + anchorLen).join(" ") === anchorKey) {
            lastPos = j;
            break;
          }
        }
        if (lastPos !== -1) {
          p = lastPos;
        }
      }
    }
    result.push(merged[p]);
    p++;
  }

  return result;
}

export function sanitizeLectureTranscripts(lecture: Lecture): {
  lecture: Lecture;
  changed: boolean;
} {
  if (!lecture || !Array.isArray(lecture.slides) || lecture.slides.length === 0) {
    return { lecture, changed: false };
  }

  let changed = false;
  const priorNgrams = new Set<string>();
  const ngramSize = 6;

  const nextSlides = lecture.slides.map((slide) => {
    if (!Array.isArray(slide.transcript) || slide.transcript.length === 0) {
      return slide;
    }

    let slideChanged = false;
    const nextTranscript: typeof slide.transcript = [];
    for (const seg of slide.transcript) {
      // Caption events are edits against the stored text. Capture already cleans these
      // revisions before timing them, so legacy cleanup must leave their text intact.
      const hasCaptionEvents = Boolean(seg.captionEvents?.length);
      const collapsed = hasCaptionEvents ? seg.text : collapseTranscriptStutterLoops(seg.text || "");
      const rawWords = collapsed.split(/\s+/).filter(Boolean);
      const cleanWords =
        !hasCaptionEvents && rawWords.length >= 30
          ? sanitizeSlideWords(rawWords, priorNgrams, ngramSize)
          : rawWords;
      const cleanText = hasCaptionEvents ? seg.text : cleanWords
        .join(" ")
        .replace(/^[\s.,;:!?–—-]+/, "")
        .trim();

      if (cleanText !== (seg.text || "").trim()) {
        slideChanged = true;
      }

      if (cleanText) {
        const prevSeg = nextTranscript[nextTranscript.length - 1];
        if (
          prevSeg &&
          !hasCaptionEvents &&
          !prevSeg.captionEvents?.length &&
          prevSeg.speaker === seg.speaker &&
          (prevSeg.text === cleanText ||
            prevSeg.text.endsWith(cleanText) ||
            cleanText.startsWith(prevSeg.text))
        ) {
          prevSeg.text = cleanText.length > prevSeg.text.length ? cleanText : prevSeg.text;
          slideChanged = true;
        } else {
          nextTranscript.push({ ...seg, text: cleanText });
        }
      } else {
        slideChanged = true;
      }

      // Register this slide's finalized 6-grams so subsequent slides cannot re-emit them
      const normed = cleanWords.map(normToken);
      for (let i = 0; i <= normed.length - ngramSize; i++) {
        const slice = normed.slice(i, i + ngramSize);
        if (slice.every(Boolean)) {
          priorNgrams.add(slice.join(" "));
        }
      }
    }

    if (slideChanged) changed = true;
    return slideChanged ? { ...slide, transcript: nextTranscript } : slide;
  });

  if (!changed) return { lecture, changed: false };
  return {
    lecture: { ...lecture, slides: nextSlides },
    changed: true,
  };
}

function normalizeWhisperMode(raw?: unknown): WhisperMode {
  if (raw === "live" || raw === "post" || raw === "off" || raw === "auto") return raw;
  return "auto";
}

async function repairStoredTranscript(lectureId: string): Promise<void> {
  const db = await openDb();
  const tx = db.transaction("lectures", "readwrite");
  const store = tx.objectStore("lectures");
  const latest = await reqToPromise<Lecture | undefined>(store.get(lectureId));
  if (latest) {
    const { lecture, changed } = sanitizeLectureTranscripts(latest);
    if (changed) store.put(lecture);
  }
  await txDone(tx);
}

// --- Snapshot Read & Atomic Seed / Migration ---
export async function readFullSnapshot(options?: {
  skipWriteBackLectureId?: string | null;
}): Promise<JotDownSnapshot> {
  const skipId = options?.skipWriteBackLectureId || null;
  const [rawLectures, bookmarks, folders, rawAppearance, lectureAppearances, rawAiModel, rawWhisperMode] = await Promise.all([
    getAllLectures(),
    getAllBookmarks(),
    getAllFolders(),
    getMeta<Partial<Appearance>>("appearance"),
    getMeta<Record<string, Appearance>>("lectureAppearances"),
    getMeta<LocalAiModelId>("aiModel"),
    getMeta<WhisperMode>("whisperMode"),
  ]);

  const lectures = rawLectures.map((item) => {
    const { lecture: cleaned, changed } = sanitizeLectureTranscripts(item);
    // Never write back the active live-capturing lecture from the Dashboard:
    // background.js owns all writes to it via enqueueDbWrite (prevents overwriting incoming captions/slides).
    if (changed && item.id !== skipId) {
      // Repair the current record so a snapshot cannot undo newer Study Notes edits.
      repairStoredTranscript(item.id).catch(() => {});
    }
    return cleaned;
  });

  return {
    lectures,
    bookmarks,
    folders: folders.filter((folder) => !isBundledFolder(folder)),
    appearance: normalizeAppearance(rawAppearance),
    lectureAppearances: lectureAppearances ?? {},
    aiModel: rawAiModel === "SmolLM2-360M-Instruct" ? rawAiModel : "Qwen2.5-0.5B-Instruct",
    whisperMode: normalizeWhisperMode(rawWhisperMode),
  };
}

export async function importBackupJson(data: {
  lectures: Lecture[];
  bookmarks: Bookmark[];
  folders?: LibraryFolder[];
  appearance?: Partial<Appearance>;
  lectureAppearances?: Record<string, Partial<Appearance>>;
  aiModel?: LocalAiModelId;
  whisperMode?: WhisperMode;
}): Promise<JotDownSnapshot> {
  const nextFolders = (data.folders ?? []).filter((folder) => !isBundledFolder(folder));
  const folderIds = new Set(nextFolders.map(({ id }) => id));
  const nextAppearance = normalizeAppearance(data.appearance);
  const nextAiModel: LocalAiModelId =
    data.aiModel === "SmolLM2-360M-Instruct" ? data.aiModel : "Qwen2.5-0.5B-Instruct";
  const nextWhisperMode: WhisperMode = normalizeWhisperMode(data.whisperMode);
  const db = await openDb();
  const tx = db.transaction(["lectures", "bookmarks", "folders", "meta"], "readwrite");
  const discarded = await getDiscardedCaptureIds(tx);
  const lectures = data.lectures
    .filter(({ id }) => !bundledLectureIds.has(id) && !discarded.has(id))
    .map((lecture) => unfileMissingFolder(lecture, folderIds));
  const bookmarks = data.bookmarks.filter(({ lectureId }) => !bundledLectureIds.has(lectureId) && !discarded.has(lectureId));
  const lectureAppearances = Object.fromEntries(
    lectures.flatMap(({ id }) => Object.prototype.hasOwnProperty.call(data.lectureAppearances ?? {}, id)
      ? [[id, normalizeAppearance(data.lectureAppearances?.[id])] as const]
      : []),
  );

  const lectureStore = tx.objectStore("lectures");
  lectureStore.clear();
  for (const lecture of lectures) lectureStore.put(lecture);

  const bookmarkStore = tx.objectStore("bookmarks");
  bookmarkStore.clear();
  for (const bookmark of bookmarks) bookmarkStore.put(bookmark);

  const folderStore = tx.objectStore("folders");
  folderStore.clear();
  for (const folder of nextFolders) folderStore.put(folder);

  const metaStore = tx.objectStore("meta");
  metaStore.put({ key: "appearance", value: nextAppearance });
  metaStore.put({ key: "lectureAppearances", value: lectureAppearances });
  metaStore.put({ key: "aiModel", value: nextAiModel });
  metaStore.put({ key: "whisperMode", value: nextWhisperMode });
  metaStore.put({ key: "seeded", value: true });

  await txDone(tx);
  broadcastSync("import-backup");

  return {
    lectures,
    bookmarks,
    folders: nextFolders,
    appearance: nextAppearance,
    lectureAppearances,
    aiModel: nextAiModel,
    whisperMode: nextWhisperMode,
  };
}

export async function exportBackupJson(): Promise<string> {
  const snapshot = await readFullSnapshot();
  return JSON.stringify(
    {
      ...snapshot,
      onboardingComplete: true,
      exportedAt: new Date().toISOString(),
    },
    null,
    2,
  );
}

async function removeBundledLectures() {
  const db = await openDb();
  const tx = db.transaction(["lectures", "bookmarks", "slideAudio", "meta"], "readwrite");
  const meta = tx.objectStore("meta");
  if (!(await reqToPromise(meta.get("bundledLecturesRemoved")))) {
    const lectures = tx.objectStore("lectures");
    const bookmarks = tx.objectStore("bookmarks");
    const audio = tx.objectStore("slideAudio");
    const audioByLecture = audio.index("lectureId");
    const [savedBookmarks, bundledAudioKeys] = await Promise.all([
      reqToPromise<Bookmark[]>(bookmarks.getAll()),
      Promise.all([...bundledLectureIds].map((id) => reqToPromise(audioByLecture.getAllKeys(id)))),
    ]);
    for (const id of bundledLectureIds) lectures.delete(id);
    for (const { id, lectureId } of savedBookmarks) {
      if (bundledLectureIds.has(lectureId)) bookmarks.delete(id);
    }
    for (const key of bundledAudioKeys.flat()) audio.delete(key);
    meta.put({ key: "bundledLecturesRemoved", value: true });
  }
  await txDone(tx);
}

async function removeBundledFolders() {
  const db = await openDb();
  const tx = db.transaction(["folders", "lectures"], "readwrite");
  const folders = tx.objectStore("folders");
  const candidates = await Promise.all([...bundledFolderIcons.keys()].map((id) =>
    reqToPromise<LibraryFolder | undefined>(folders.get(id)),
  ));
  const removedFolderIds = new Set<string>();
  for (const folder of candidates) {
    if (folder && isBundledFolder(folder)) {
      folders.delete(folder.id);
      removedFolderIds.add(folder.id);
    }
  }

  if (removedFolderIds.size) {
    const request = tx.objectStore("lectures").openCursor();
    let cursor = await reqToPromise(request);
    while (cursor) {
      const lecture = cursor.value as Lecture;
      if (lecture.folderId && removedFolderIds.has(lecture.folderId)) {
        cursor.update({ ...lecture, folderId: null });
      }
      cursor.continue();
      cursor = await reqToPromise(request);
    }
  }
  await txDone(tx);
}

export async function loadOrSeedDatabase(legacyStorageKey: string): Promise<JotDownSnapshot> {
  await removeBundledLectures();
  await removeBundledFolders();
  const alreadySeeded = await getMeta<boolean>("seeded");
  if (alreadySeeded) {
    return readFullSnapshot();
  }

  // One-time migration from legacy localStorage if present
  try {
    const legacyRaw = localStorage.getItem(legacyStorageKey);
    if (legacyRaw) {
      const parsed = JSON.parse(legacyRaw) as {
        lectures?: Lecture[];
        bookmarks?: Bookmark[];
        folders?: LibraryFolder[];
        appearance?: Partial<Appearance>;
      };
      const savedFolders = Array.isArray(parsed.folders)
        ? parsed.folders.filter((folder) => !isBundledFolder(folder))
        : [];
      const db = await openDb();
      const tx = db.transaction(["lectures", "bookmarks", "folders", "meta"], "readwrite");
      const lectureStore = tx.objectStore("lectures");
      const bookmarkStore = tx.objectStore("bookmarks");
      const folderStore = tx.objectStore("folders");
      const [existingLectureKeys, existingBookmarkKeys, existingFolderKeys] = await Promise.all([
        reqToPromise(lectureStore.getAllKeys()),
        reqToPromise(bookmarkStore.getAllKeys()),
        reqToPromise(folderStore.getAllKeys()),
      ]);
      const existingLectureIds = new Set(existingLectureKeys);
      const existingBookmarkIds = new Set(existingBookmarkKeys);
      const folderIds = new Set([
        ...existingFolderKeys.filter((key) => typeof key === "string"),
        ...savedFolders.map(({ id }) => id),
      ]);
      for (const lecture of parsed.lectures || []) {
        if (bundledLectureIds.has(lecture.id) || existingLectureIds.has(lecture.id)) continue;
        lectureStore.put(unfileMissingFolder(lecture, folderIds));
      }
      for (const bookmark of parsed.bookmarks || []) {
        if (!bundledLectureIds.has(bookmark.lectureId) && !existingBookmarkIds.has(bookmark.id)) {
          bookmarkStore.put(bookmark);
        }
      }
      for (const folder of savedFolders) folderStore.put(folder);
      const metaStore = tx.objectStore("meta");
      metaStore.put({ key: "appearance", value: normalizeAppearance(parsed.appearance) });
      metaStore.put({ key: "aiModel", value: "Qwen2.5-0.5B-Instruct" });
      metaStore.put({ key: "whisperMode", value: "auto" });
      metaStore.put({ key: "seeded", value: true });
      await txDone(tx);

      localStorage.removeItem(legacyStorageKey);
      broadcastSync("legacy-migration");
      return readFullSnapshot();
    }
  } catch {
    // Fall back to clean seed below if legacy storage is malformed
  }

  // Initialize preferences alongside any captures already saved by the extension.
  await Promise.all([
    setMeta("appearance", defaultAppearance),
    setMeta("aiModel", "Qwen2.5-0.5B-Instruct"),
    setMeta("whisperMode", "auto"),
    setMeta("seeded", true),
  ]);
  broadcastSync("initial-seed");
  return readFullSnapshot();
}
