// Hexagonal Core — Application Use Cases for Library, Bookmarks, Folders, Appearance & Backups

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
import type { CaptureSettingsPort } from "../ports/CaptureSettingsPort.ts";
import type { BackupPayload, LectureRepositoryPort } from "../ports/LectureRepositoryPort.ts";

export class LectureLibraryUseCases {
  private readonly repo: LectureRepositoryPort;
  private readonly captureSettings: CaptureSettingsPort;

  constructor(repo: LectureRepositoryPort, captureSettings: CaptureSettingsPort) {
    this.repo = repo;
    this.captureSettings = captureSettings;
  }

  loadWorkspace(legacyStorageKey: string): Promise<JotDownSnapshot> {
    return this.repo.loadOrSeed(legacyStorageKey);
  }

  readSnapshot(options?: { skipWriteBackLectureId?: string | null }): Promise<JotDownSnapshot> {
    return this.repo.readSnapshot(options);
  }

  syncLectures(lectures: Lecture[]): Promise<void> {
    return this.repo.syncLectures(lectures);
  }

  saveSlidePolish(lectureId: string, slideId: string, polished: string): Promise<void> {
    return this.repo.saveSlidePolish(lectureId, slideId, polished);
  }

  saveSlideStudyNote(lectureId: string, slideId: string, personal: string): Promise<boolean> {
    return this.repo.saveSlideStudyNote(lectureId, slideId, personal);
  }

  saveSlideQuickNote(lectureId: string, slideId: string, note: QuickNote): Promise<boolean> {
    return this.repo.saveSlideQuickNote(lectureId, slideId, note);
  }

  saveBookmark(bookmark: Bookmark): Promise<void> {
    return this.repo.putBookmark(bookmark);
  }

  removeBookmark(id: string): Promise<void> {
    return this.repo.deleteBookmark(id);
  }

  updateBookmarkNote(id: string, note: string): Promise<boolean> {
    return this.repo.updateBookmarkNote(id, note);
  }

  syncFolders(folders: LibraryFolder[]): Promise<void> {
    return this.repo.syncFolders(folders);
  }

  saveLectureAppearance(lectureId: string, appearance: Appearance): Promise<void> {
    return this.repo.saveLectureAppearance(lectureId, appearance);
  }

  setDefaultAppearance(appearance: Appearance): Promise<void> {
    return this.repo.setMeta("appearance", appearance);
  }

  setAiModel(aiModel: LocalAiModelId): Promise<void> {
    return this.repo.setMeta("aiModel", aiModel);
  }

  getAudioSlideIds(lectureId: string): Promise<string[]> {
    return this.repo.getLectureAudioSlideIds(lectureId);
  }

  exportBackup(): Promise<string> {
    return this.repo.exportBackupJson();
  }

  restoreBackup(data: BackupPayload): Promise<JotDownSnapshot> {
    return this.repo.importBackupJson(data);
  }

  broadcastSync(reason?: string): void {
    this.repo.broadcastSync(reason);
  }

  subscribeSync(onUpdate: (reason: string) => void): () => void {
    return this.repo.subscribeSync(onUpdate);
  }

  getWhisperMode(): Promise<WhisperMode> {
    return this.captureSettings.getWhisperMode();
  }

  setWhisperMode(mode: WhisperMode): Promise<void> {
    return this.captureSettings.setWhisperMode(mode);
  }

  subscribeWhisperMode(onChange: (mode: WhisperMode) => void): () => void {
    return this.captureSettings.subscribeWhisperMode(onChange);
  }
}
