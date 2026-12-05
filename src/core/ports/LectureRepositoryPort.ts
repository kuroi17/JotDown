// Hexagonal Core — Outbound (Driven) Port for Local Persistence & Sync

import type {
  Appearance,
  Bookmark,
  JotDownSnapshot,
  Lecture,
  LibraryFolder,
  LocalAiModelId,
  QuickNote,
  WhisperMode,
} from "../domain/lecture.ts";

export type BackupPayload = {
  lectures: Lecture[];
  bookmarks: Bookmark[];
  folders?: LibraryFolder[];
  appearance?: Partial<Appearance>;
  lectureAppearances?: Record<string, Appearance>;
  aiModel?: LocalAiModelId;
  whisperMode?: WhisperMode;
};

export interface LectureRepositoryPort {
  loadOrSeed(legacyStorageKey: string): Promise<JotDownSnapshot>;
  readSnapshot(options?: { skipWriteBackLectureId?: string | null }): Promise<JotDownSnapshot>;
  syncLectures(lectures: Lecture[]): Promise<void>;
  saveSlidePolish(lectureId: string, slideId: string, polished: string): Promise<void>;
  saveSlideStudyNote(lectureId: string, slideId: string, personal: string): Promise<boolean>;
  saveSlideQuickNote(lectureId: string, slideId: string, note: QuickNote): Promise<boolean>;
  putBookmark(bookmark: Bookmark): Promise<void>;
  deleteBookmark(id: string): Promise<void>;
  updateBookmarkNote(id: string, note: string): Promise<boolean>;
  syncFolders(folders: LibraryFolder[]): Promise<void>;
  saveLectureAppearance(lectureId: string, appearance: Appearance): Promise<void>;
  setMeta<T>(key: string, value: T): Promise<void>;
  getLectureAudioSlideIds(lectureId: string): Promise<string[]>;
  exportBackupJson(): Promise<string>;
  importBackupJson(data: BackupPayload): Promise<JotDownSnapshot>;
  broadcastSync(reason?: string): void;
  subscribeSync(onUpdate: (reason: string) => void): () => void;
}
