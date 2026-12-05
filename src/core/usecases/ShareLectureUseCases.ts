// Hexagonal Core — Application Use Cases for Privacy-First Peer Lecture Sharing

import {
  buildScopedLectureForShare,
  type Lecture,
  type ShareScope,
} from "../domain/lecture.ts";
import type { PeerTransferPort } from "../ports/PeerTransferPort.ts";

export class ShareLectureUseCases {
  private readonly peerPort?: PeerTransferPort;

  constructor(peerPort?: PeerTransferPort) {
    this.peerPort = peerPort;
  }

  prepareLectureForScope(lecture: Lecture, scope: ShareScope): Lecture {
    return buildScopedLectureForShare(lecture, scope);
  }

  describeIncludedItems(scope: ShareScope): string[] {
    return scope === "full"
      ? ["Slides", "Raw transcript", "AI polished notes", "Personal & quick notes"]
      : ["Slides", "Raw transcript"];
  }

  async sendLectureToPeer(params: {
    peerId: string;
    lecture: Lecture;
    scope: ShareScope;
    requestId?: string;
    note?: string;
  }): Promise<{ ok: boolean; totalBytes: number; durationMs: number; error?: string; scopedLecture: Lecture }> {
    if (!this.peerPort) {
      throw new Error("PeerTransferPort is not configured.");
    }
    const scopedLecture = this.prepareLectureForScope(params.lecture, params.scope);
    const includedItems = this.describeIncludedItems(params.scope);
    const sent = await this.peerPort.sendScopedLecture({
      peerId: params.peerId,
      lecture: scopedLecture,
      scope: params.scope,
      includedItems,
      requestId: params.requestId,
      note: params.note,
    });
    return { ...sent, scopedLecture };
  }
}
