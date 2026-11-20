import {
  defaultAppearance,
  sampleRecordings,
  seedBookmarks,
  seedFolders,
  seedLectures,
  type Appearance,
  type Bookmark,
  type Lecture,
  type LibraryFolder,
} from "../data";

export const DB_NAME = "jotdown-db";
export const DB_VERSION = 1;
export const SYNC_CHANNEL_NAME = "jotdown-sync";

export type LocalAiModelId = "Qwen2.5-0.5B-Instruct" | "SmolLM2-360M-Instruct";

export type JotDownSnapshot = {
  lectures: Lecture[];
  bookmarks: Bookmark[];
  folders: LibraryFolder[];
  appearance: Appearance;
  aiModel: LocalAiModelId;
};

const STORES = ["lectures", "bookmarks", "folders", "meta"] as const;
type StoreName = (typeof STORES)[number];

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

async function upsertStore<T>(storeName: StoreName, items: T[]): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(storeName, "readwrite");
  const store = tx.objectStore(storeName);
  for (const item of items) {
    store.put(item);
  }
  await txDone(tx);
}

// --- Lectures ---
export const getAllLectures = () => getAllFromStore<Lecture>("lectures");
export const getLecture = (id: string) => getByKey<Lecture>("lectures", id);
export const putLecture = (lecture: Lecture) => putOne("lectures", lecture);
export const deleteLecture = (id: string) => deleteOne("lectures", id);
// Non-destructive upsert: never calls store.clear(), so background-captured recordings are never wiped
export const syncLectures = (lectures: Lecture[]) => upsertStore("lectures", lectures);

// --- Bookmarks ---
export const getAllBookmarks = () => getAllFromStore<Bookmark>("bookmarks");
export const putBookmark = (bookmark: Bookmark) => putOne("bookmarks", bookmark);
export const deleteBookmark = (id: string) => deleteOne("bookmarks", id);
export const syncBookmarks = (bookmarks: Bookmark[]) => replaceStore("bookmarks", bookmarks);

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

// --- Cross-context sync ---
export function broadcastSync(reason = "db-updated"): void {
  if (typeof BroadcastChannel === "undefined") return;
  try {
    const channel = new BroadcastChannel(SYNC_CHANNEL_NAME);
    channel.postMessage({ type: "DB_UPDATED", reason, ts: Date.now() });
    channel.close();
  } catch {
    // ignore if unavailable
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

// --- Snapshot Read & Atomic Seed / Migration ---
export async function readFullSnapshot(): Promise<JotDownSnapshot> {
  const [lectures, bookmarks, folders, rawAppearance, rawAiModel] = await Promise.all([
    getAllLectures(),
    getAllBookmarks(),
    getAllFolders(),
    getMeta<Partial<Appearance>>("appearance"),
    getMeta<LocalAiModelId>("aiModel"),
  ]);

  return {
    lectures,
    bookmarks,
    folders,
    appearance: normalizeAppearance(rawAppearance),
    aiModel: rawAiModel === "SmolLM2-360M-Instruct" ? rawAiModel : "Qwen2.5-0.5B-Instruct",
  };
}

export async function importBackupJson(data: {
  lectures: Lecture[];
  bookmarks: Bookmark[];
  folders?: LibraryFolder[];
  appearance?: Partial<Appearance>;
  aiModel?: LocalAiModelId;
}): Promise<JotDownSnapshot> {
  const nextFolders = data.folders?.length ? data.folders : seedFolders;
  const nextAppearance = normalizeAppearance(data.appearance);
  const nextAiModel: LocalAiModelId =
    data.aiModel === "SmolLM2-360M-Instruct" ? data.aiModel : "Qwen2.5-0.5B-Instruct";

  const db = await openDb();
  const tx = db.transaction(["lectures", "bookmarks", "folders", "meta"], "readwrite");

  const lectureStore = tx.objectStore("lectures");
  lectureStore.clear();
  for (const lecture of data.lectures) lectureStore.put(lecture);

  const bookmarkStore = tx.objectStore("bookmarks");
  bookmarkStore.clear();
  for (const bookmark of data.bookmarks) bookmarkStore.put(bookmark);

  const folderStore = tx.objectStore("folders");
  folderStore.clear();
  for (const folder of nextFolders) folderStore.put(folder);

  const metaStore = tx.objectStore("meta");
  metaStore.put({ key: "appearance", value: nextAppearance });
  metaStore.put({ key: "aiModel", value: nextAiModel });
  metaStore.put({ key: "seeded", value: true });

  await txDone(tx);
  broadcastSync("import-backup");

  return {
    lectures: data.lectures,
    bookmarks: data.bookmarks,
    folders: nextFolders,
    appearance: nextAppearance,
    aiModel: nextAiModel,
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

export async function loadOrSeedDatabase(legacyStorageKey: string): Promise<JotDownSnapshot> {
  const alreadySeeded = await getMeta<boolean>("seeded");
  if (alreadySeeded) {
    return readFullSnapshot();
  }

  // Preserve any real lectures/bookmarks captured by background.js before the Dashboard was ever opened
  const [existingLectures, existingBookmarks] = await Promise.all([
    getAllLectures(),
    getAllBookmarks(),
  ]);

  const mergeWithExisting = (baseLectures: Lecture[], baseBookmarks: Bookmark[]) => {
    const mergedLectures = [
      ...existingLectures,
      ...baseLectures.filter((l) => !existingLectures.some((e) => e.id === l.id)),
    ];
    const mergedBookmarks = [
      ...existingBookmarks,
      ...baseBookmarks.filter((b) => !existingBookmarks.some((e) => e.id === b.id)),
    ];
    return { mergedLectures, mergedBookmarks };
  };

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
      const hasFolderModel = Array.isArray(parsed.folders);
      const savedFolders = parsed.folders?.length ? parsed.folders : seedFolders;
      const savedLectures = parsed.lectures || seedLectures;
      const missingSamples = sampleRecordings.filter(
        (sample) =>
          !savedLectures.some(
            (lecture) =>
              lecture.id === sample.id ||
              lecture.title.trim().toLowerCase() === sample.title.toLowerCase(),
          ),
      );
      const migratedLectures: Lecture[] = [
        ...savedLectures.map((lecture) => ({
          ...lecture,
          folderId: hasFolderModel ? (lecture.folderId ?? null) : lecture.subjectId,
        })),
        ...missingSamples,
      ];
      const { mergedLectures, mergedBookmarks } = mergeWithExisting(
        migratedLectures,
        parsed.bookmarks || seedBookmarks,
      );

      const migrated = await importBackupJson({
        lectures: mergedLectures,
        bookmarks: mergedBookmarks,
        folders: savedFolders,
        appearance: parsed.appearance,
      });

      localStorage.removeItem(legacyStorageKey);
      return migrated;
    }
  } catch {
    // Fall back to clean seed below if legacy storage is malformed
  }

  // Fresh first-run seed (preserving any live-captured records)
  const { mergedLectures, mergedBookmarks } = mergeWithExisting(seedLectures, seedBookmarks);
  return importBackupJson({
    lectures: mergedLectures,
    bookmarks: mergedBookmarks,
    folders: seedFolders,
    appearance: defaultAppearance,
  });
}
