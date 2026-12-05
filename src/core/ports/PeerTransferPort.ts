// Hexagonal Core — Outbound (Driven) Port for Peer-to-Peer Lecture Sharing

import type { Lecture, ShareScope } from "../domain/lecture.ts";

export type PeerLectureSummary = {
  id: string;
  title: string;
  date: string;
  duration: string;
  slideCount: number;
  course: string;
  excerpt: string;
};

export interface PeerTransferPort {
  sendScopedLecture(params: {
    peerId: string;
    lecture: Lecture;
    scope: ShareScope;
    includedItems: string[];
    requestId?: string;
    note?: string;
  }): Promise<{ ok: boolean; totalBytes: number; durationMs: number; error?: string }>;
}
