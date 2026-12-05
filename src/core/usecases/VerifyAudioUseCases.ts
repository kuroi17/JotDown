// Hexagonal Core — Application Use Cases for Local Whisper Audio Verification

import { isWhisperHallucination } from "../domain/captionQuality.ts";
import type { Lecture, Slide, Transcript } from "../domain/lecture.ts";
import type {
  AudioTranscriberPort,
  TranscribeProgressEvent,
} from "../ports/AudioTranscriberPort.ts";
import type { LectureRepositoryPort } from "../ports/LectureRepositoryPort.ts";

export class VerifyAudioUseCases {
  private readonly transcriber: AudioTranscriberPort;
  private readonly repo: LectureRepositoryPort;

  constructor(transcriber: AudioTranscriberPort, repo: LectureRepositoryPort) {
    this.transcriber = transcriber;
    this.repo = repo;
  }

  async getSlidesPendingVerification(lecture: Lecture): Promise<string[]> {
    const audioIds = new Set(await this.repo.getLectureAudioSlideIds(lecture.id));
    return lecture.slides
      .filter(
        (slide) =>
          audioIds.has(slide.id) &&
          !slide.whisperCompared &&
          !slide.transcript.some((segment) => segment.source === "whisper-verified"),
      )
      .map((slide) => slide.id);
  }

  async verifySlideAudio(params: {
    lectureId: string;
    slide: Slide;
    onProgress?: (progress: TranscribeProgressEvent) => void;
    signal?: AbortSignal;
  }): Promise<{ transcript: Transcript[] | null; ignoredHallucination: boolean }> {
    const result = await this.transcriber.transcribeSlideAudio(
      params.slide.id,
      params.slide.number,
      params.onProgress,
      params.signal,
    );
    params.signal?.throwIfAborted();

    if (isWhisperHallucination(result.text)) {
      return { transcript: null, ignoredHallucination: true };
    }

    const transcript = await this.transcriber.saveWhisperComparison(
      params.lectureId,
      params.slide.id,
      result.text,
    );
    return { transcript, ignoredHallucination: transcript === null };
  }

  transcribeSlideAudio(
    slideId: string,
    slideNumber: number,
    onProgress?: (progress: TranscribeProgressEvent) => void,
    signal?: AbortSignal,
  ) {
    return this.transcriber.transcribeSlideAudio(slideId, slideNumber, onProgress, signal);
  }

  saveWhisperComparison(lectureId: string, slideId: string, spokenText: string) {
    return this.transcriber.saveWhisperComparison(lectureId, slideId, spokenText);
  }
}
