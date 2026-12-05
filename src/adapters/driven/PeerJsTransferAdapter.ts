// Driven Adapter — PeerJS WebRTC implementation of PeerTransferPort

import type { Lecture, ShareScope } from "../../core/domain/lecture";
import type { PeerTransferPort } from "../../core/ports/PeerTransferPort";
import type { SharedSpacePeerManager } from "../../p2p/sharedSpacePeer";

export class PeerJsTransferAdapter implements PeerTransferPort {
  private readonly manager: SharedSpacePeerManager;

  constructor(manager: SharedSpacePeerManager) {
    this.manager = manager;
  }

  sendScopedLecture(params: {
    peerId: string;
    lecture: Lecture;
    scope: ShareScope;
    includedItems: string[];
    requestId?: string;
    note?: string;
  }): Promise<{ ok: boolean; totalBytes: number; durationMs: number; error?: string }> {
    return this.manager.sendLecture(params.peerId, params.lecture, params.scope, {
      requestId: params.requestId,
      note: params.note,
    });
  }
}
