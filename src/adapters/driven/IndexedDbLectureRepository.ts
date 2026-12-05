// Driven Adapter — IndexedDB + BroadcastChannel implementation of LectureRepositoryPort

import type {
  Appearance,
  Bookmark,
  JotDownSnapshot,
  Lecture,
  LibraryFolder,
  QuickNote,
} from "../../core/domain/lecture";
import type { BackupPayload, LectureRepositoryPort } from "../../core/ports/LectureRepositoryPort";
import {
  broadcastSync,
  deleteBookmark,
  exportBackupJson,
  getLectureAudioSlideIds,
  importBackupJson,
  loadOrSeedDatabase,
  putBookmark,
  readFullSnapshot,
  saveLectureAppearance,
  saveSlidePolish,
  saveSlideQuickNote,
  saveSlideStudyNote,
  setMeta,
  subscribeSync,
  syncFolders,
  syncLectures,
  updateBookmarkNote,
} from "../../db/jotdownDb";

export class IndexedDbLectureRepository implements LectureRepositoryPort {
  loadOrSeed(legacyStorageKey: string): Promise<JotDownSnapshot> {
    return loadOrSeedDatabase(legacyStorageKey);
  }

  readSnapshot(options?: { skipWriteBackLectureId?: string | null }): Promise<JotDownSnapshot> {
    return readFullSnapshot(options);
  }

  syncLectures(lectures: Lecture[]): Promise<void> {
    return syncLectures(lectures);
  }

  saveSlidePolish(lectureId: string, slideId: string, polished: string): Promise<void> {
    return saveSlidePolish(lectureId, slideId, polished);
  }

  saveSlideStudyNote(lectureId: string, slideId: string, personal: string): Promise<boolean> {
    return saveSlideStudyNote(lectureId, slideId, personal);
  }

  saveSlideQuickNote(lectureId: string, slideId: string, note: QuickNote): Promise<boolean> {
    return saveSlideQuickNote(lectureId, slideId, note);
  }

  putBookmark(bookmark: Bookmark): Promise<void> {
    return putBookmark(bookmark);
  }

  deleteBookmark(id: string): Promise<void> {
    return deleteBookmark(id);
  }

  updateBookmarkNote(id: string, note: string): Promise<boolean> {
    return updateBookmarkNote(id, note);
  }

  syncFolders(folders: LibraryFolder[]): Promise<void> {
    return syncFolders(folders);
  }

  saveLectureAppearance(lectureId: string, appearance: Appearance): Promise<void> {
    return saveLectureAppearance(lectureId, appearance);
  }

  setMeta<T>(key: string, value: T): Promise<void> {
    return setMeta(key, value);
  }

  getLectureAudioSlideIds(lectureId: string): Promise<string[]> {
    return getLectureAudioSlideIds(lectureId);
  }

  exportBackupJson(): Promise<string> {
    return exportBackupJson();
  }

  importBackupJson(data: BackupPayload): Promise<JotDownSnapshot> {
    return importBackupJson(data);
  }

  broadcastSync(reason?: string): void {
    broadcastSync(reason);
  }

  subscribeSync(onUpdate: (reason: string) => void): () => void {
    return subscribeSync(onUpdate);
  }
}
