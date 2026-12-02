import Peer, { type DataConnection } from "peerjs";
import type { Lecture } from "../data";

export type ShareScope = "raw" | "full";

export type PeerLectureSummary = {
  id: string;
  title: string;
  date: string;
  duration: string;
  slideCount: number;
  course: string;
  excerpt: string;
};

export type ConnectedPeer = {
  peerId: string;
  code: string;
  name: string;
  lectures: PeerLectureSummary[];
  connectedAt: number;
};

export type IncomingLectureRequest = {
  requestId: string;
  fromPeerId: string;
  fromName: string;
  fromCode: string;
  lectureId: string;
  lectureTitle: string;
  message: string;
  receivedAt: number;
  nudged?: boolean;
};

export type ReceivedLectureTransfer = {
  transferId: string;
  requestId?: string;
  fromPeerId: string;
  fromName: string;
  scope: ShareScope;
  includedItems: string[];
  totalBytes: number;
  durationMs: number;
  note?: string;
  lecture: Lecture;
};

export type TransferProgress = {
  direction: "sending" | "receiving";
  transferId: string;
  lectureTitle: string;
  peerName: string;
  percent: number;
};

type WireMessage =
  | { type: "CLAIM_LECTURE"; code: string }
  | { type: "CLAIM_REJECTED"; code: string }
  | {
      type: "HELLO";
      name: string;
      code: string;
      lectures: PeerLectureSummary[];
    }
  | {
      type: "REQUEST_LECTURE";
      requestId: string;
      lectureId: string;
      lectureTitle: string;
      message: string;
      fromName: string;
      fromCode: string;
      sentAt: number;
    }
  | {
      type: "CANCEL_REQUEST";
      requestId: string;
    }
  | {
      type: "NUDGE_REQUEST";
      requestId: string;
      fromName: string;
    }
  | {
      type: "DECLINE_REQUEST";
      requestId: string;
      lectureTitle: string;
      fromName: string;
    }
  | {
      type: "LECTURE_CHUNK_START";
      transferId: string;
      requestId?: string;
      fromName: string;
      totalChunks: number;
      totalBytes: number;
      scope: ShareScope;
      includedItems: string[];
      lectureTitle: string;
      note?: string;
      startedAt: number;
    }
  | {
      type: "LECTURE_CHUNK";
      transferId: string;
      index: number;
      data: string;
    }
  | {
      type: "LECTURE_CHUNK_END";
      transferId: string;
    }
  | {
      type: "TRANSFER_ACK";
      transferId: string;
      requestId?: string;
      lectureTitle: string;
      totalBytes: number;
      durationMs: number;
    };

export const UNPOLISHED_PLACEHOLDER_HTML =
  "<p>Click Re-polish with Local AI to organize into structured notes.</p>";

const PEER_ID_PREFIX = "jotdown-space-";
const OFFER_ID_PREFIX = "jotdown-lecture-";
const CHUNK_SIZE = 16000;
const MAX_BUFFERED_AMOUNT = 256 * 1024;
const PEER_NAME_STORAGE_KEY = "jotdown-shared-peer-name";
const PEER_CODE_STORAGE_KEY = "jotdown-shared-space-code";

export function generateSpaceCode(): string {
  const num = Math.floor(1000 + Math.random() * 9000);
  return `JOT-${num}`;
}

export function normalizeSpaceCode(raw: string): string {
  const cleaned = (raw || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (!cleaned) return "";
  if (/^\d{4}$/.test(cleaned)) return `JOT-${cleaned}`;
  if (cleaned.startsWith("JOT") && cleaned.length > 3) {
    return `JOT-${cleaned.slice(3)}`;
  }
  return cleaned;
}

export function codeToPeerId(code: string): string {
  const normalized = normalizeSpaceCode(code).replace(/[^A-Z0-9]/g, "");
  return `${PEER_ID_PREFIX}${normalized}`;
}

export function peerIdToCode(peerId: string): string {
  const raw = peerId.startsWith(PEER_ID_PREFIX) ? peerId.slice(PEER_ID_PREFIX.length) : peerId;
  return normalizeSpaceCode(raw);
}

export function loadSavedPeerName(): string {
  try {
    const saved = localStorage.getItem(PEER_NAME_STORAGE_KEY)?.trim();
    if (saved) return saved;
  } catch {
    // ignore
  }
  return `Student ${Math.floor(10 + Math.random() * 89)}`;
}

export function savePeerName(name: string): string {
  const clean = name.trim().slice(0, 32) || "Student";
  try {
    localStorage.setItem(PEER_NAME_STORAGE_KEY, clean);
  } catch {
    // ignore
  }
  return clean;
}

export function loadOrCreateSpaceCode(): string {
  try {
    const saved = sessionStorage.getItem(PEER_CODE_STORAGE_KEY);
    if (saved && normalizeSpaceCode(saved)) return normalizeSpaceCode(saved);
    const created = generateSpaceCode();
    sessionStorage.setItem(PEER_CODE_STORAGE_KEY, created);
    return created;
  } catch {
    return generateSpaceCode();
  }
}

export function stripHtmlPlain(html: string): string {
  return (html || "")
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function summarizeLectureForCatalog(
  lecture: Lecture,
  folderName?: string,
): PeerLectureSummary {
  const firstSlide = lecture.slides[0];
  const rawExcerpt =
    firstSlide?.transcript?.[0]?.text ||
    (firstSlide?.polished ? stripHtmlPlain(firstSlide.polished) : "") ||
    "Saved locally in My Library.";
  return {
    id: lecture.id,
    title: lecture.title,
    date: lecture.date,
    duration: lecture.duration,
    slideCount: lecture.slides.length || lecture.slideCount,
    course: folderName || "Recordings",
    excerpt: rawExcerpt.slice(0, 280),
  };
}

export function buildShareableLecture(lecture: Lecture, scope: ShareScope): Lecture {
  const receivedId = `shared-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const slides = lecture.slides.map((slide, idx) => ({
    ...slide,
    id: `${receivedId}-s${idx + 1}`,
    transcript: (slide.transcript || []).map((seg, segIdx) => ({
      ...seg,
      id: `${receivedId}-s${idx + 1}-t${segIdx + 1}`,
    })),
    personal: scope === "full" ? slide.personal || "" : "",
    quickNote: scope === "full" ? slide.quickNote : undefined,
    quickNotes: scope === "full" ? slide.quickNotes : undefined,
    polished:
      scope === "full"
        ? slide.polished || UNPOLISHED_PLACEHOLDER_HTML
        : UNPOLISHED_PLACEHOLDER_HTML,
  }));

  return {
    ...lecture,
    id: receivedId,
    folderId: null,
    deleted: false,
    slideCount: slides.length,
    slides,
  };
}

export function estimateLectureShareSize(lecture: Lecture, scope: ShareScope) {
  const enc = new TextEncoder();
  let slideBytes = 0;
  let transcriptBytes = 0;
  let personalBytes = 0;
  let polishedBytes = 0;
  let totalWords = 0;

  for (const slide of lecture.slides) {
    if (slide.imageDataUrl) {
      slideBytes += enc.encode(slide.imageDataUrl).length;
    }
    const transcriptJson = JSON.stringify(slide.transcript || []);
    transcriptBytes += enc.encode(transcriptJson).length;
    for (const seg of slide.transcript || []) {
      totalWords += (seg.text || "").trim().split(/\s+/).filter(Boolean).length;
    }
    if (scope === "full") {
      personalBytes += enc.encode(slide.personal || "").length;
      personalBytes += enc.encode(slide.quickNote?.text || "").length;
      for (const note of slide.quickNotes || []) {
        personalBytes += enc.encode(note.text).length;
      }
      polishedBytes += enc.encode(slide.polished || "").length;
    }
  }

  const totalBytes = slideBytes + transcriptBytes + personalBytes + polishedBytes + 512;
  return {
    totalBytes,
    slideBytes,
    transcriptBytes,
    personalBytes,
    polishedBytes,
    totalWords,
  };
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export type SharedSpaceCallbacks = {
  onStatusChange: (status: "connecting" | "ready" | "error", detail?: string) => void;
  onCodeChange: (code: string) => void;
  onPeersChange: (peers: ConnectedPeer[]) => void;
  onClaimRejected?: (code: string) => void;
  onIncomingRequest: (req: IncomingLectureRequest) => void;
  onRequestCanceled: (requestId: string) => void;
  onRequestNudged: (requestId: string, fromName: string) => void;
  onRequestDeclined: (requestId: string, lectureTitle: string, fromName: string) => void;
  onTransferProgress: (progress: TransferProgress | null) => void;
  onLectureReceived: (transfer: ReceivedLectureTransfer) => void;
  onTransferAck: (ack: {
    transferId: string;
    requestId?: string;
    lectureTitle: string;
    totalBytes: number;
    durationMs: number;
  }) => void;
};

type IncomingBuffer = {
  meta: Extract<WireMessage, { type: "LECTURE_CHUNK_START" }>;
  fromPeerId: string;
  chunks: string[];
  receivedCount: number;
};

export class SharedSpacePeerManager {
  private peer: Peer | null = null;
  private connections = new Map<string, DataConnection>();
  private peers = new Map<string, ConnectedPeer>();
  private incomingBuffers = new Map<string, IncomingBuffer>();
  private callbacks: SharedSpaceCallbacks;
  private localName: string;
  private localCode: string;
  private localCatalog: PeerLectureSummary[] = [];
  private offer?: {
    code: string;
    expiresAt: number;
    send: (peer: ConnectedPeer) => Promise<boolean>;
    claims: Set<string>;
    queue: Promise<void>;
    directory: Peer;
    timer: number;
  };
  private pendingDirectory?: Peer;
  private destroyed = false;

  constructor(
    localName: string,
    localCode: string,
    localCatalog: PeerLectureSummary[],
    callbacks: SharedSpaceCallbacks,
  ) {
    this.localName = localName;
    this.localCode = normalizeSpaceCode(localCode) || generateSpaceCode();
    this.localCatalog = localCatalog;
    this.callbacks = callbacks;
    this.initPeer(this.localCode);
  }

  private initPeer(code: string) {
    if (this.destroyed) return;
    this.localCode = code;
    this.callbacks.onCodeChange(code);
    this.callbacks.onStatusChange("connecting");

    const peer = new Peer(codeToPeerId(code), {
      config: {
        iceServers: [
          { urls: "stun:stun.l.google.com:19302" },
          { urls: "stun:stun1.l.google.com:19302" },
        ],
      },
    });
    this.peer = peer;

    peer.on("open", () => {
      if (this.destroyed) return;
      this.callbacks.onStatusChange("ready");
    });

    peer.on("connection", (conn) => {
      if (this.destroyed) return;
      this.attachConnection(conn);
    });

    peer.on("disconnected", () => {
      if (this.destroyed || peer.destroyed) return;
      try {
        peer.reconnect();
      } catch {
        // ignore
      }
    });

    peer.on("error", (err: Error & { type?: string }) => {
      if (this.destroyed) return;
      if (err.type === "unavailable-id") {
        try {
          peer.destroy();
        } catch {
          // ignore
        }
        const nextCode = generateSpaceCode();
        try {
          sessionStorage.setItem(PEER_CODE_STORAGE_KEY, nextCode);
        } catch {
          // ignore
        }
        this.initPeer(nextCode);
        return;
      }
      if (err.type === "peer-unavailable") {
        this.callbacks.onStatusChange("ready", "No classmate device found with that pairing code.");
        return;
      }
      this.callbacks.onStatusChange("error", err.message || "Connection error.");
    });
  }

  private emitPeers() {
    this.callbacks.onPeersChange(Array.from(this.peers.values()));
  }

  private sendHello(conn: DataConnection) {
    if (!conn.open) return;
    const msg: WireMessage = {
      type: "HELLO",
      name: this.localName,
      code: this.localCode,
      lectures: this.localCatalog,
    };
    conn.send(msg);
  }

  private attachConnection(conn: DataConnection) {
    const peerId = conn.peer;
    this.connections.set(peerId, conn);

    const onOpen = () => {
      if (!this.peers.has(peerId)) {
        this.peers.set(peerId, {
          peerId,
          code: peerIdToCode(peerId),
          name: `Classmate (${peerIdToCode(peerId)})`,
          lectures: [],
          connectedAt: Date.now(),
        });
        this.emitPeers();
      }
      this.sendHello(conn);
    };

    if (conn.open) {
      onOpen();
    } else {
      conn.on("open", onOpen);
    }

    conn.on("data", (raw) => {
      this.handleWireMessage(peerId, raw as WireMessage);
    });

    const onClose = () => {
      this.connections.delete(peerId);
      this.peers.delete(peerId);
      this.emitPeers();
    };

    conn.on("close", onClose);
    conn.on("error", onClose);
  }

  private handleWireMessage(fromPeerId: string, msg: WireMessage) {
    if (!msg || typeof msg !== "object" || !("type" in msg)) return;

    if (msg.type === "CLAIM_LECTURE") {
      const offer = this.offer;
      const peer = this.peers.get(fromPeerId);
      if (offer && peer && offer.expiresAt > Date.now() && offer.code === msg.code) {
        if (offer.claims.has(fromPeerId)) {
          this.connections.get(fromPeerId)?.send({ type: "CLAIM_REJECTED", code: msg.code });
          return;
        }
        offer.claims.add(fromPeerId);
        offer.queue = offer.queue
          .then(async () => {
            let sent = false;
            try {
              if (this.offer === offer) sent = await offer.send(peer);
            } finally {
              if (!sent) {
                offer.claims.delete(fromPeerId);
                const conn = this.connections.get(fromPeerId);
                if (conn?.open) conn.send({ type: "CLAIM_REJECTED", code: msg.code });
              }
            }
          })
          .catch(() => {});
      } else {
        this.connections.get(fromPeerId)?.send({ type: "CLAIM_REJECTED", code: msg.code });
      }
      return;
    }
    if (msg.type === "CLAIM_REJECTED") {
      if (typeof msg.code === "string") {
        this.callbacks.onClaimRejected?.(msg.code);
      }
      return;
    }

    if (msg.type === "HELLO") {
      const existing = this.peers.get(fromPeerId);
      this.peers.set(fromPeerId, {
        peerId: fromPeerId,
        code: msg.code || peerIdToCode(fromPeerId),
        name: msg.name || existing?.name || `Classmate (${peerIdToCode(fromPeerId)})`,
        lectures: Array.isArray(msg.lectures) ? msg.lectures : [],
        connectedAt: existing?.connectedAt || Date.now(),
      });
      this.emitPeers();
      return;
    }

    if (msg.type === "REQUEST_LECTURE") {
      this.callbacks.onIncomingRequest({
        requestId: msg.requestId,
        fromPeerId,
        fromName: msg.fromName,
        fromCode: msg.fromCode,
        lectureId: msg.lectureId,
        lectureTitle: msg.lectureTitle,
        message: msg.message,
        receivedAt: msg.sentAt || Date.now(),
      });
      return;
    }

    if (msg.type === "CANCEL_REQUEST") {
      this.callbacks.onRequestCanceled(msg.requestId);
      return;
    }

    if (msg.type === "NUDGE_REQUEST") {
      this.callbacks.onRequestNudged(msg.requestId, msg.fromName);
      return;
    }

    if (msg.type === "DECLINE_REQUEST") {
      this.callbacks.onRequestDeclined(msg.requestId, msg.lectureTitle, msg.fromName);
      return;
    }

    if (msg.type === "LECTURE_CHUNK_START") {
      this.incomingBuffers.set(msg.transferId, {
        meta: msg,
        fromPeerId,
        chunks: new Array(msg.totalChunks),
        receivedCount: 0,
      });
      this.callbacks.onTransferProgress({
        direction: "receiving",
        transferId: msg.transferId,
        lectureTitle: msg.lectureTitle,
        peerName: msg.fromName,
        percent: 5,
      });
      return;
    }

    if (msg.type === "LECTURE_CHUNK") {
      const buf = this.incomingBuffers.get(msg.transferId);
      if (!buf) return;
      if (buf.chunks[msg.index] === undefined) {
        buf.receivedCount++;
      }
      buf.chunks[msg.index] = msg.data;
      const pct = Math.min(
        98,
        Math.round((buf.receivedCount / Math.max(1, buf.meta.totalChunks)) * 100),
      );
      this.callbacks.onTransferProgress({
        direction: "receiving",
        transferId: msg.transferId,
        lectureTitle: buf.meta.lectureTitle,
        peerName: buf.meta.fromName,
        percent: pct,
      });
      return;
    }

    if (msg.type === "LECTURE_CHUNK_END") {
      const buf = this.incomingBuffers.get(msg.transferId);
      this.incomingBuffers.delete(msg.transferId);
      this.callbacks.onTransferProgress(null);
      if (!buf) return;
      try {
        const json = buf.chunks.join("");
        const parsed = JSON.parse(json) as Lecture;
        if (!parsed || !parsed.title || !Array.isArray(parsed.slides)) return;
        const durationMs = Math.max(200, Date.now() - (buf.meta.startedAt || Date.now()));
        const conn = this.connections.get(fromPeerId);
        if (conn?.open) {
          const ack: WireMessage = {
            type: "TRANSFER_ACK",
            transferId: msg.transferId,
            requestId: buf.meta.requestId,
            lectureTitle: parsed.title,
            totalBytes: buf.meta.totalBytes,
            durationMs,
          };
          conn.send(ack);
        }
        this.callbacks.onLectureReceived({
          transferId: msg.transferId,
          requestId: buf.meta.requestId,
          fromPeerId,
          fromName: buf.meta.fromName,
          scope: buf.meta.scope,
          includedItems: buf.meta.includedItems,
          totalBytes: buf.meta.totalBytes,
          durationMs,
          note: buf.meta.note,
          lecture: parsed,
        });
      } catch {
        // Ignore malformed transfer
      }
      return;
    }

    if (msg.type === "TRANSFER_ACK") {
      this.callbacks.onTransferAck({
        transferId: msg.transferId,
        requestId: msg.requestId,
        lectureTitle: msg.lectureTitle,
        totalBytes: msg.totalBytes,
        durationMs: msg.durationMs,
      });
    }
  }

  public updateLocalIdentity(name: string, catalog: PeerLectureSummary[]) {
    this.localName = name;
    this.localCatalog = catalog;
    for (const conn of this.connections.values()) {
      this.sendHello(conn);
    }
  }

  public async offerLecture(send: (peer: ConnectedPeer) => Promise<boolean>) {
    this.cancelOffer();
    if (!this.peer?.open || this.destroyed) return null;

    for (let attempt = 0; attempt < 4; attempt++) {
      const random = crypto.getRandomValues(new Uint32Array(1))[0];
      const code = String(random % 1_000_000).padStart(6, "0");
      // This PeerJS ID locates the sender. Lecture data uses the regular connection.
      const directory = new Peer(OFFER_ID_PREFIX + code);
      this.pendingDirectory = directory;
      const status = await new Promise<"ready" | "collision" | "error">((resolve) => {
        const finish = (result: "ready" | "collision" | "error") => {
          window.clearTimeout(timer);
          resolve(result);
        };
        const timer = window.setTimeout(() => finish("error"), 8000);
        directory.on("open", () => finish("ready"));
        directory.on("close", () => finish("error"));
        directory.on("error", (err) =>
          finish(err.type === "unavailable-id" ? "collision" : "error"),
        );
      });
      if (this.pendingDirectory !== directory) return null;
      this.pendingDirectory = undefined;
      if (status !== "ready") {
        directory.destroy();
        if (status === "collision") continue;
        return null;
      }

      const expiresAt = Date.now() + 300_000;
      const timer = window.setTimeout(() => this.cancelOffer(), 300_000);
      this.offer = {
        code,
        expiresAt,
        send,
        directory,
        timer,
        claims: new Set(),
        queue: Promise.resolve(),
      };
      directory.on("connection", (conn) => {
        conn.on("open", () => conn.send({ pairingCode: this.localCode }));
      });
      return { code, expiresAt };
    }
    return null;
  }

  public cancelOffer() {
    const pending = this.pendingDirectory;
    this.pendingDirectory = undefined;
    pending?.destroy();
    const offer = this.offer;
    this.offer = undefined;
    if (offer) {
      window.clearTimeout(offer.timer);
      offer.directory.destroy();
    }
  }

  private findOfferSender(code: string): Promise<string | null> {
    const peer = this.peer;
    if (!peer?.open) return Promise.resolve(null);
    return new Promise((resolve) => {
      const conn = peer.connect(OFFER_ID_PREFIX + code, { reliable: true });
      const finish = (pairingCode: string | null) => {
        window.clearTimeout(timer);
        resolve(pairingCode);
        conn.close();
      };
      const timer = window.setTimeout(() => finish(null), 8000);
      conn.on("data", (data) => {
        const pairingCode = (data as { pairingCode?: string } | null)?.pairingCode;
        finish(
          typeof pairingCode === "string" && /^JOT-\d{4}$/.test(pairingCode) ? pairingCode : null,
        );
      });
      conn.on("error", () => finish(null));
      conn.on("close", () => {
        window.clearTimeout(timer);
        resolve(null);
      });
    });
  }

  public async claimLecture(raw: string) {
    const code = raw.trim().toUpperCase();
    const legacy = /^(JOT-\d{4})-[0-9A-F]{8}$/.exec(code);
    if (!legacy && !/^\d{6}$/.test(code)) {
      return { ok: false, error: "Enter the six-digit lecture passcode." };
    }
    const sender = legacy ? legacy[1] : await this.findOfferSender(code).catch(() => null);
    if (!sender)
      return {
        ok: false,
        error: "No active lecture found. Check the code and ask the sender to keep JotDown open.",
      };
    const result = await this.connectToCode(sender);
    if (!result.ok || !result.peerId) return result;
    const conn = this.connections.get(result.peerId);
    if (!conn?.open) return { ok: false, error: "Connection closed. Enter the code again." };
    try {
      conn.send({ type: "CLAIM_LECTURE", code } satisfies WireMessage);
      return result;
    } catch {
      return { ok: false, error: "Could not request this lecture. Try again." };
    }
  }

  public connectToCode(rawCode: string): Promise<{ ok: boolean; error?: string; peerId?: string }> {
    const normalized = normalizeSpaceCode(rawCode);
    if (!normalized || normalized.length < 4) {
      return Promise.resolve({ ok: false, error: "Enter a valid pairing code (e.g. JOT-4826)." });
    }
    if (normalized === this.localCode) {
      return Promise.resolve({ ok: false, error: "That is your own device's pairing code." });
    }
    if (!this.peer || this.peer.destroyed) {
      return Promise.resolve({ ok: false, error: "Shared Space is still connecting. Try again." });
    }

    const targetPeerId = codeToPeerId(normalized);
    const existing = this.connections.get(targetPeerId);
    if (existing?.open) {
      return Promise.resolve({ ok: true, peerId: targetPeerId });
    }

    return new Promise((resolve) => {
      let settled = false;
      const finish = (res: { ok: boolean; error?: string; peerId?: string }) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timeoutId);
        resolve(res);
      };

      const timeoutId = window.setTimeout(() => {
        finish({
          ok: false,
          error: `Could not reach ${normalized}. Make sure their Shared Space is open.`,
        });
      }, 10000);

      try {
        const conn = this.peer!.connect(targetPeerId, { reliable: true });
        this.attachConnection(conn);
        conn.on("open", () => finish({ ok: true, peerId: targetPeerId }));
        conn.on("error", (err) =>
          finish({ ok: false, error: err?.message || "Connection failed." }),
        );
      } catch (err) {
        finish({ ok: false, error: err instanceof Error ? err.message : "Connection failed." });
      }
    });
  }

  public sendLectureRequest(
    peerId: string,
    lectureId: string,
    lectureTitle: string,
    message: string,
  ): string | null {
    const conn = this.connections.get(peerId);
    if (!conn?.open) return null;
    const requestId = `req-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const payload: WireMessage = {
      type: "REQUEST_LECTURE",
      requestId,
      lectureId,
      lectureTitle,
      message,
      fromName: this.localName,
      fromCode: this.localCode,
      sentAt: Date.now(),
    };
    conn.send(payload);
    return requestId;
  }

  public cancelLectureRequest(peerId: string, requestId: string) {
    const conn = this.connections.get(peerId);
    if (!conn?.open) return false;
    const payload: WireMessage = { type: "CANCEL_REQUEST", requestId };
    conn.send(payload);
    return true;
  }

  public nudgeLectureRequest(peerId: string, requestId: string) {
    const conn = this.connections.get(peerId);
    if (!conn?.open) return false;
    const payload: WireMessage = {
      type: "NUDGE_REQUEST",
      requestId,
      fromName: this.localName,
    };
    conn.send(payload);
    return true;
  }

  public declineLectureRequest(peerId: string, requestId: string, lectureTitle: string) {
    const conn = this.connections.get(peerId);
    if (!conn?.open) return false;
    const payload: WireMessage = {
      type: "DECLINE_REQUEST",
      requestId,
      lectureTitle,
      fromName: this.localName,
    };
    conn.send(payload);
    return true;
  }

  public async sendLecture(
    peerId: string,
    lecture: Lecture,
    scope: ShareScope,
    options?: { requestId?: string; note?: string },
  ): Promise<{ ok: boolean; totalBytes: number; durationMs: number; error?: string }> {
    const conn = this.connections.get(peerId);
    if (!conn?.open) {
      return { ok: false, totalBytes: 0, durationMs: 0, error: "Classmate is not connected." };
    }

    const peerInfo = this.peers.get(peerId);
    const peerName = peerInfo?.name || peerIdToCode(peerId);
    const shareable = buildShareableLecture(lecture, scope);
    const json = JSON.stringify(shareable);
    const totalBytes = new TextEncoder().encode(json).length;
    const totalChunks = Math.max(1, Math.ceil(json.length / CHUNK_SIZE));
    const transferId = `tx-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const includedItems =
      scope === "full"
        ? ["Lecture slides", "Raw transcript", "Personal notes", "AI-polished notes"]
        : ["Lecture slides", "Raw transcript"];
    const startedAt = Date.now();

    const startMsg: WireMessage = {
      type: "LECTURE_CHUNK_START",
      transferId,
      requestId: options?.requestId,
      fromName: this.localName,
      totalChunks,
      totalBytes,
      scope,
      includedItems,
      lectureTitle: shareable.title,
      note: options?.note,
      startedAt,
    };
    conn.send(startMsg);

    const dc = (conn as DataConnection & { dataChannel?: RTCDataChannel }).dataChannel;

    for (let i = 0; i < totalChunks; i++) {
      if (!conn.open) {
        this.callbacks.onTransferProgress(null);
        return {
          ok: false,
          totalBytes: 0,
          durationMs: 0,
          error: "Connection dropped during transfer.",
        };
      }
      if (dc && dc.bufferedAmount > MAX_BUFFERED_AMOUNT) {
        await new Promise<void>((resolve) => window.setTimeout(resolve, 25));
      }
      const chunkMsg: WireMessage = {
        type: "LECTURE_CHUNK",
        transferId,
        index: i,
        data: json.slice(i * CHUNK_SIZE, (i + 1) * CHUNK_SIZE),
      };
      conn.send(chunkMsg);
      if (i % 4 === 0 || i === totalChunks - 1) {
        this.callbacks.onTransferProgress({
          direction: "sending",
          transferId,
          lectureTitle: shareable.title,
          peerName,
          percent: Math.round(((i + 1) / totalChunks) * 100),
        });
      }
    }

    const endMsg: WireMessage = { type: "LECTURE_CHUNK_END", transferId };
    try {
      await new Promise<void>((resolve, reject) => {
        const finish = (error?: Error) => {
          window.clearTimeout(timer);
          conn.off("data", onData);
          conn.off("close", onClose);
          if (error) reject(error);
          else resolve();
        };
        const onData = (data: unknown) => {
          const message = data as WireMessage | null;
          if (message?.type === "TRANSFER_ACK" && message.transferId === transferId) finish();
        };
        const onClose = () =>
          finish(new Error("Connection dropped before the transfer was confirmed."));
        const timer = window.setTimeout(
          () => finish(new Error("The classmate's device did not confirm the transfer.")),
          30_000,
        );
        conn.on("data", onData);
        conn.on("close", onClose);
        try {
          conn.send(endMsg);
        } catch {
          onClose();
        }
      });
    } catch (error) {
      return { ok: false, totalBytes: 0, durationMs: 0, error: (error as Error).message };
    } finally {
      this.callbacks.onTransferProgress(null);
    }
    return {
      ok: true,
      totalBytes,
      durationMs: Math.max(200, Date.now() - startedAt),
    };
  }

  public destroy() {
    this.destroyed = true;
    this.cancelOffer();
    for (const conn of this.connections.values()) {
      try {
        conn.close();
      } catch {
        // ignore
      }
    }
    this.connections.clear();
    this.peers.clear();
    this.incomingBuffers.clear();
    if (this.peer) {
      try {
        this.peer.destroy();
      } catch {
        // ignore
      }
      this.peer = null;
    }
  }
}
