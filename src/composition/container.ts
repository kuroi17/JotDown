// Hexagonal Composition Root — Single wiring boundary binding Driven Adapters to Core Use Cases

import { BrowserExportAdapter } from "../adapters/driven/BrowserExportAdapter";
import { ChromeCaptureSettingsAdapter } from "../adapters/driven/ChromeCaptureSettingsAdapter";
import { IndexedDbLectureRepository } from "../adapters/driven/IndexedDbLectureRepository";
import { LocalAiPolisherAdapter } from "../adapters/driven/LocalAiPolisherAdapter";
import { LocalWhisperAdapter } from "../adapters/driven/LocalWhisperAdapter";
import type { AiPolisherPort } from "../core/ports/AiPolisherPort";
import type { AudioTranscriberPort } from "../core/ports/AudioTranscriberPort";
import type { CaptureSettingsPort } from "../core/ports/CaptureSettingsPort";
import type { ExportPort } from "../core/ports/ExportPort";
import type { LectureRepositoryPort } from "../core/ports/LectureRepositoryPort";
import type { PeerTransferPort } from "../core/ports/PeerTransferPort";
import { ExportLectureUseCases } from "../core/usecases/ExportLectureUseCases";
import { LectureLibraryUseCases } from "../core/usecases/LectureLibraryUseCases";
import { PolishLectureUseCases } from "../core/usecases/PolishLectureUseCases";
import { ShareLectureUseCases } from "../core/usecases/ShareLectureUseCases";
import { VerifyAudioUseCases } from "../core/usecases/VerifyAudioUseCases";

export type JotDownPorts = {
  lectureRepository: LectureRepositoryPort;
  aiPolisher: AiPolisherPort;
  audioTranscriber: AudioTranscriberPort;
  exporter: ExportPort;
  captureSettings: CaptureSettingsPort;
  peerTransfer?: PeerTransferPort;
};

export type JotDownContainer = {
  library: LectureLibraryUseCases;
  polish: PolishLectureUseCases;
  audio: VerifyAudioUseCases;
  exporting: ExportLectureUseCases;
  sharing: ShareLectureUseCases;
};

export function createJotDownContainer(overrides: Partial<JotDownPorts> = {}): JotDownContainer {
  const lectureRepository = overrides.lectureRepository ?? new IndexedDbLectureRepository();
  const aiPolisher = overrides.aiPolisher ?? new LocalAiPolisherAdapter();
  const audioTranscriber = overrides.audioTranscriber ?? new LocalWhisperAdapter();
  const exporter = overrides.exporter ?? new BrowserExportAdapter();
  const captureSettings = overrides.captureSettings ?? new ChromeCaptureSettingsAdapter();

  return {
    library: new LectureLibraryUseCases(lectureRepository, captureSettings),
    polish: new PolishLectureUseCases(aiPolisher, lectureRepository),
    audio: new VerifyAudioUseCases(audioTranscriber, lectureRepository),
    exporting: new ExportLectureUseCases(exporter, lectureRepository),
    sharing: new ShareLectureUseCases(overrides.peerTransfer),
  };
}

export const jotdownApp = createJotDownContainer();
