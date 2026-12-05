// Driven Adapter — Local Whisper ONNX Web Worker implementation of AudioTranscriberPort

import type { Transcript } from "../../core/domain/lecture";
import type {
  AudioTranscriberPort,
  TranscribeProgressEvent,
  TranscribeSlideOutput,
} from "../../core/ports/AudioTranscriberPort";
import {
  saveWhisperComparison,
  transcribeSlideAudioLocally,
} from "../../ai/localWhisper";

export class LocalWhisperAdapter implements AudioTranscriberPort {
  transcribeSlideAudio(
    slideId: string,
    slideNumber: number,
    onProgress?: (progress: TranscribeProgressEvent) => void,
    signal?: AbortSignal,
  ): Promise<TranscribeSlideOutput> {
    return transcribeSlideAudioLocally(slideId, slideNumber, onProgress, signal);
  }

  saveWhisperComparison(
    lectureId: string,
    slideId: string,
    spokenText: string,
  ): Promise<Transcript[] | null> {
    return saveWhisperComparison(lectureId, slideId, spokenText);
  }
}
