// Hexagonal Core — Outbound (Driven) Port for Extension Capture Preferences

import type { WhisperMode } from "../domain/lecture.ts";

export interface CaptureSettingsPort {
  getWhisperMode(): Promise<WhisperMode>;
  setWhisperMode(mode: WhisperMode): Promise<void>;
  subscribeWhisperMode(onChange: (mode: WhisperMode) => void): () => void;
}
