import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { Lecture, LibraryFolder } from "../data";
import BackButton from "./BackButton";
import type { Toast } from "./feedback";
import {
  estimateLectureShareSize,
  formatBytes,
  loadOrCreateSpaceCode,
  loadSavedPeerName,
  normalizeSpaceCode,
  savePeerName,
  SharedSpacePeerManager,
  summarizeLectureForCatalog,
  type ConnectedPeer,
  type IncomingLectureRequest,
  type ReceivedLectureTransfer,
  type ShareScope,
  type TransferProgress,
} from "../p2p/sharedSpacePeer";

type Stage = "request" | "sent" | "received" | "canceled" | "declined";

type SharedHistoryEntry = {
  id: string;
  direction: "received" | "sent";
  title: string;
  peerName: string;
  lectureId?: string;
  timestamp: number;
  sizeLabel: string;
};

type Props = {
  lectures: Lecture[];
  folders: LibraryFolder[];
  onLibrary: () => void;
  onOpenLecture: (lectureId: string) => void;
  onReceiveLecture: (lecture: Lecture, fromName: string) => void;
  toast: (toast: Toast) => void;
  onIncomingCountChange?: (count: number) => void;
};

const HISTORY_STORAGE_KEY = "jotdown-shared-space-history-v1";
const defaultMessage = "I missed part of today's lecture. Could you share it?";
const files = ["Lecture slides", "Raw transcript", "Personal notes", "AI-polished notes"];

const panel = "rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5 lg:p-7";
const tint = "bg-[color-mix(in_srgb,var(--violet)_7%,var(--surface))]";
const inset = panel + " " + tint;
const muted = "text-sm leading-relaxed text-[var(--muted)]";
const row = "flex flex-wrap items-center justify-between gap-2";
const stack = "flex flex-col gap-4";
const transferPage = "mt-4 grid w-full gap-4 md:grid-cols-2";
const secondary =
  "min-h-12 rounded-lg border border-[var(--line)] bg-[var(--surface)] px-5 py-2.5 text-sm font-semibold hover:border-[var(--violet)] disabled:opacity-50";
const primary =
  "min-h-12 rounded-lg bg-[var(--violet)] px-6 py-2.5 text-sm font-semibold text-white shadow-md hover:bg-[var(--violet-dark)] disabled:opacity-50";
const link = "text-xs font-semibold text-[var(--violet)] hover:underline disabled:opacity-50";
const field =
  "mt-2 block min-h-12 w-full rounded-lg border border-[var(--line)] bg-[var(--surface)] px-4 py-3 text-base text-[var(--navy)]";
const badge =
  "rounded-full bg-[color-mix(in_srgb,var(--teal)_9%,white)] px-3 py-1 text-xs font-semibold text-[var(--teal)]";
function formatCountdown(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function loadHistory(): SharedHistoryEntry[] {
  try {
    const raw = localStorage.getItem(HISTORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.slice(0, 12) : [];
  } catch {
    return [];
  }
}

function saveHistory(entries: SharedHistoryEntry[]) {
  try {
    localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(entries.slice(0, 12)));
  } catch {
    // ignore
  }
}

function formatShortTime(ts: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return "Just now";
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  return new Date(ts).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

function Card({
  title,
  extra,
  children,
}: {
  title: string;
  extra?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className={panel}>
      <header className={row + " mb-3"}>
        <h3 className="text-xl font-bold">{title}</h3>
        {extra}
      </header>
      {children}
    </section>
  );
}

export default function SharedSpace({
  lectures,
  folders,
  onLibrary,
  onOpenLecture,
  onReceiveLecture,
  toast,
  onIncomingCountChange,
}: Props) {
  const [peerName, setPeerName] = useState<string>(() => loadSavedPeerName());
  const [spaceCode, setSpaceCode] = useState<string>(() => loadOrCreateSpaceCode());
  const [connStatus, setConnStatus] = useState<"connecting" | "ready" | "error">("connecting");
  const [statusNotice, setStatusNotice] = useState("");
  const [connectedPeers, setConnectedPeers] = useState<ConnectedPeer[]>([]);
  const [incomingRequests, setIncomingRequests] = useState<IncomingLectureRequest[]>([]);
  const [transferProgress, setTransferProgress] = useState<TransferProgress | null>(null);
  const [history, setHistory] = useState<SharedHistoryEntry[]>(() => loadHistory());

  // Mode & Request flow state
  const [mode, setMode] = useState<"request" | "send" | "receive">("request");
  const [stage, setStage] = useState<Stage>("request");
  const [selectedPeerId, setSelectedPeerId] = useState<string>("");
  const [reqLectureId, setReqLectureId] = useState<string>("");
  const [reqCustomTitle, setReqCustomTitle] = useState<string>("");
  const [message, setMessage] = useState(defaultMessage);
  const [activeOutgoingReq, setActiveOutgoingReq] = useState<{
    requestId: string;
    peerId: string;
    peerName: string;
    lectureTitle: string;
    message: string;
  } | null>(null);
  const [nudged, setNudged] = useState(false);
  const [requestedTransfer, setRequestedTransfer] = useState<ReceivedLectureTransfer | null>(null);

  // Send flow state (Student A - Sender)
  const [activeIncomingReqId, setActiveIncomingReqId] = useState<string | null>(null);
  const sendForm = useRef<HTMLFormElement>(null);
  const [sendLectureId, setSendLectureId] = useState<string>("");
  const [full, setFull] = useState(false);
  const [sendNote, setSendNote] = useState("");
  const [isSending, setIsSending] = useState(false);
  const [offer, setOffer] = useState<{ code: string; expiresAt: number } | null>(null);
  const [offerBusy, setOfferBusy] = useState(false);
  const [offerSentCount, setOfferSentCount] = useState(0);
  const [expiresIn, setExpiresIn] = useState(300);
  const [sendReceipt, setSendReceipt] = useState<{
    peerName: string;
    lectureTitle: string;
    note: string;
    items: string[];
    totalBytes: number;
    durationMs: number;
  } | null>(null);

  // Receiver Passcode Input state (Student B - Receiver)
  const [receiverCodeInput, setReceiverCodeInput] = useState("");
  const [receivePreview, setReceivePreview] = useState<ReceivedLectureTransfer | null>(null);
  const [receiveReceipt, setReceiveReceipt] = useState<ReceivedLectureTransfer | null>(null);
  const [receiverCodeBusy, setReceiverCodeBusy] = useState(false);
  const [receiverCodeFeedback, setReceiverCodeFeedback] = useState("");

  // Pairing & Preview Dialog state
  const [detail, setDetail] = useState<"pair" | "history" | null>(null);
  const [joinCodeInput, setJoinCodeInput] = useState("");
  const [joinBusy, setJoinBusy] = useState(false);
  const [joinFeedback, setJoinFeedback] = useState("");

  const dialog = useRef<HTMLDialogElement>(null);
  const managerRef = useRef<SharedSpacePeerManager | null>(null);
  const activeOutgoingRef = useRef(activeOutgoingReq);
  const onReceiveLectureRef = useRef(onReceiveLecture);
  const lastClaimRef = useRef("");
  const requestScroll = useRef(0);
  const shareScroll = useRef(0);
  const pendingScroll = useRef<number | null>(null);

  useLayoutEffect(() => {
    if (pendingScroll.current === null) return;
    window.scrollTo({ top: pendingScroll.current, behavior: "instant" });
    pendingScroll.current = null;
  }, [stage, offer]);

  useEffect(() => {
    activeOutgoingRef.current = activeOutgoingReq;
  }, [activeOutgoingReq]);

  useEffect(() => {
    onReceiveLectureRef.current = onReceiveLecture;
  }, [onReceiveLecture]);

  const folderNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const f of folders) map.set(f.id, f.name);
    return map;
  }, [folders]);

  const localCatalog = useMemo(
    () =>
      lectures.map((lec) =>
        summarizeLectureForCatalog(
          lec,
          lec.folderId ? folderNameById.get(lec.folderId) : undefined,
        ),
      ),
    [lectures, folderNameById],
  );

  // Boot PeerJS WebRTC manager once on mount
  useEffect(() => {
    const mgr = new SharedSpacePeerManager(peerName, spaceCode, localCatalog, {
      onStatusChange: (status, msg) => {
        setConnStatus(status);
        if (msg) setStatusNotice(msg);
      },
      onCodeChange: (nextCode) => setSpaceCode(nextCode),
      onPeersChange: (peers) => setConnectedPeers(peers),
      onClaimRejected: (code) => {
        if (lastClaimRef.current === code) {
          setReceiverCodeBusy(false);
          setReceiverCodeFeedback(
            "Could not receive this lecture. Check the current code with the sender.",
          );
        }
      },
      onIncomingRequest: (req) => {
        setIncomingRequests((prev) => [req, ...prev.filter((r) => r.requestId !== req.requestId)]);
        setStatusNotice(`${req.fromName} requested "${req.lectureTitle}".`);
      },
      onRequestCanceled: (requestId) => {
        setIncomingRequests((prev) => prev.filter((r) => r.requestId !== requestId));
        setActiveIncomingReqId((cur) => (cur === requestId ? null : cur));
      },
      onRequestNudged: (requestId) => {
        setIncomingRequests((prev) =>
          prev.map((r) => (r.requestId === requestId ? { ...r, nudged: true } : r)),
        );
      },
      onRequestDeclined: (requestId, lectureTitle, fromName) => {
        if (activeOutgoingRef.current?.requestId === requestId) {
          setStage("declined");
        }
        setStatusNotice(`${fromName} declined the request for "${lectureTitle}".`);
      },
      onTransferProgress: (progress) => setTransferProgress(progress),
      onLectureReceived: (transfer) => {
        if (!transfer.requestId) {
          lastClaimRef.current = "";
          setReceiverCodeFeedback("");
          setReceiverCodeBusy(false);
          setReceivePreview(transfer);
          return;
        }
        saveReceivedTransfer(transfer);
        if (transfer.requestId === activeOutgoingRef.current?.requestId) {
          setRequestedTransfer(transfer);
          setStage("received");
        }
        setStatusNotice("");
      },
      onTransferAck: () => {
        // Silent verification
      },
    });
    managerRef.current = mgr;
    return () => {
      mgr.destroy();
      managerRef.current = null;
    };
  }, []);

  // Push updated local catalog / display name to connected classmates
  useEffect(() => {
    managerRef.current?.updateLocalIdentity(peerName, localCatalog);
  }, [peerName, localCatalog]);

  useEffect(() => {
    onIncomingCountChange?.(incomingRequests.length);
  }, [incomingRequests.length, onIncomingCountChange]);

  useEffect(() => {
    if (detail) dialog.current?.showModal();
  }, [detail]);

  useEffect(() => {
    if (!offer) return;
    const tick = () => setExpiresIn(Math.max(0, Math.ceil((offer.expiresAt - Date.now()) / 1000)));
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [offer]);

  const receivingPercent =
    transferProgress?.direction === "receiving" ? transferProgress.percent : null;
  useEffect(() => {
    if (!receiverCodeBusy) return;
    const timer = window.setTimeout(() => {
      lastClaimRef.current = "";
      setReceiverCodeBusy(false);
      setReceiverCodeFeedback("The transfer did not finish. Enter the code again to retry.");
    }, 60_000);
    return () => window.clearTimeout(timer);
  }, [receiverCodeBusy, receivingPercent]);

  // Keep selected peers and lecture dropdowns valid
  useEffect(() => {
    if (connectedPeers.length > 0) {
      if (!selectedPeerId || !connectedPeers.some((p) => p.peerId === selectedPeerId)) {
        setSelectedPeerId(connectedPeers[0].peerId);
      }
    } else {
      setSelectedPeerId("");
    }
  }, [connectedPeers, selectedPeerId]);

  useEffect(() => {
    if (lectures.length > 0 && (!sendLectureId || !lectures.some((l) => l.id === sendLectureId))) {
      setSendLectureId(lectures[0].id);
    }
  }, [lectures, sendLectureId]);

  const requestPeerConnected = connectedPeers.some(
    (peer) => peer.peerId === activeOutgoingReq?.peerId,
  );
  const selectedPeer = connectedPeers.find((p) => p.peerId === selectedPeerId) || null;
  const selectedPeerLectures = selectedPeer?.lectures || [];

  useEffect(() => {
    if (selectedPeerLectures.length > 0) {
      if (!reqLectureId || !selectedPeerLectures.some((l) => l.id === reqLectureId)) {
        setReqLectureId(selectedPeerLectures[0].id);
      }
    } else {
      setReqLectureId("");
    }
  }, [selectedPeerId, selectedPeerLectures, reqLectureId]);

  const selectedSendLecture = lectures.find((l) => l.id === sendLectureId) || lectures[0] || null;
  const selectedRequest = incomingRequests.find((req) => req.requestId === activeIncomingReqId);
  const requester = connectedPeers.find((peer) => peer.peerId === selectedRequest?.fromPeerId);

  function matchRequestedLecture(request: IncomingLectureRequest) {
    const normalize = (title: string) => title.trim().replace(/\s+/g, " ").toLowerCase();
    const matches = lectures.filter((lecture) =>
      request.lectureId
        ? lecture.id === request.lectureId
        : normalize(lecture.title) === normalize(request.lectureTitle),
    );
    return matches.length === 1 ? matches[0] : undefined;
  }

  const canSendRequest =
    selectedRequest &&
    requester &&
    matchRequestedLecture(selectedRequest)?.id === selectedSendLecture?.id;
  const shareScope: ShareScope = full ? "full" : "raw";
  const items = full ? files : files.slice(0, 2);

  const rawSizeStats = useMemo(
    () => (selectedSendLecture ? estimateLectureShareSize(selectedSendLecture, "raw") : null),
    [selectedSendLecture],
  );
  const fullSizeStats = useMemo(
    () => (selectedSendLecture ? estimateLectureShareSize(selectedSendLecture, "full") : null),
    [selectedSendLecture],
  );
  const sizeStats = full ? fullSizeStats : rawSizeStats;

  function resetRequestFlow(text = "") {
    pendingScroll.current = requestScroll.current;
    setStage("request");
    setNudged(false);
    setActiveOutgoingReq(null);
    setRequestedTransfer(null);
    setStatusNotice(text);
  }

  async function copyCode(code: string, message: string) {
    try {
      await navigator.clipboard.writeText(code);
      toast({ message, tone: "success" });
    } catch {
      toast({ message: "Could not copy the code. You can select and copy it manually." });
    }
  }

  async function handleConnectByCode(e?: React.FormEvent) {
    e?.preventDefault();
    const cleaned = normalizeSpaceCode(joinCodeInput);
    if (!cleaned) {
      setJoinFeedback("Enter a classmate's pairing code (e.g. JOT-4826).");
      return;
    }
    setJoinBusy(true);
    setJoinFeedback("");
    const res = await managerRef.current?.connectToCode(cleaned);
    setJoinBusy(false);
    if (res?.ok && res.peerId) {
      setSelectedPeerId(res.peerId);
      setJoinCodeInput("");
      setJoinFeedback("");
      setStatusNotice(`Connected directly to ${cleaned} via WebRTC P2P.`);
      if (detail === "pair") dialog.current?.close();
    } else {
      setJoinFeedback(res?.error || "Could not connect to that pairing code.");
    }
  }

  function saveReceivedTransfer(transfer: ReceivedLectureTransfer) {
    onReceiveLectureRef.current(transfer.lecture, transfer.fromName);
    setHistory((prev) => {
      const entry: SharedHistoryEntry = {
        id: transfer.transferId,
        direction: "received",
        title: transfer.lecture.title,
        peerName: transfer.fromName,
        lectureId: transfer.lecture.id,
        timestamp: Date.now(),
        sizeLabel: formatBytes(transfer.totalBytes),
      };
      const next = [entry, ...prev].slice(0, 12);
      saveHistory(next);
      return next;
    });
  }

  function saveReceivePreview() {
    if (!receivePreview) return;
    saveReceivedTransfer(receivePreview);
    setReceiveReceipt(receivePreview);
    setReceivePreview(null);
    setReceiverCodeInput("");
  }

  async function handleReceiverPasscodeSubmit(e: React.FormEvent) {
    e.preventDefault();
    const code = receiverCodeInput;
    if (!/^\d{6}$/.test(code) || receiverCodeBusy || receivePreview) return;
    lastClaimRef.current = code;
    setReceiveReceipt(null);
    setReceiverCodeFeedback("");
    setReceiverCodeBusy(true);
    const res = await managerRef.current?.claimLecture(code);
    if (!res?.ok) {
      lastClaimRef.current = "";
      setReceiverCodeBusy(false);
      setReceiverCodeFeedback(
        res?.error || "Could not connect. Make sure the sender has JotDown open.",
      );
    }
  }

  async function handleSendSubmit(e: React.FormEvent) {
    e.preventDefault();
    const manager = managerRef.current;
    if (!selectedSendLecture || !manager || isSending || offerBusy) return;
    if (selectedRequest) {
      if (canSendRequest && requester)
        await executeSendLecture(requester, selectedRequest.requestId);
      return;
    }
    if (!offer) shareScroll.current = window.scrollY;
    setOfferBusy(true);
    setStatusNotice("");
    const nextOffer = await manager
      .offerLecture(async (recipient) => {
        const sent = await executeSendLecture(recipient);
        if (sent) setOfferSentCount((count) => count + 1);
        return sent;
      })
      .catch(() => null);
    setOfferBusy(false);
    if (nextOffer) {
      pendingScroll.current = 0;
      setExpiresIn(300);
      setOfferSentCount(0);
    } else {
      setStatusNotice("Could not generate a passcode. Try again.");
    }
    setOffer(nextOffer);
  }

  function cancelOffer() {
    managerRef.current?.cancelOffer();
    setOffer(null);
  }

  async function executeSendLecture(recipient: ConnectedPeer, requestId?: string) {
    if (!selectedSendLecture || !managerRef.current) return false;
    setIsSending(true);
    setStatusNotice("");
    const res = await managerRef.current
      .sendLecture(recipient.peerId, selectedSendLecture, shareScope, {
        requestId,
        note: sendNote.trim() || undefined,
      })
      .catch(() => ({
        ok: false,
        totalBytes: 0,
        durationMs: 0,
        error: "Transfer interrupted. Generate another code to retry.",
      }));
    setIsSending(false);
    if (res.ok) {
      if (requestId) {
        setIncomingRequests((prev) => prev.filter((req) => req.requestId !== requestId));
        setActiveIncomingReqId(null);
        setSendReceipt({
          peerName: recipient.name,
          lectureTitle: selectedSendLecture.title,
          note: sendNote.trim(),
          items,
          totalBytes: res.totalBytes,
          durationMs: res.durationMs,
        });
      }
      setHistory((prev) => {
        const next: SharedHistoryEntry[] = [
          {
            id: crypto.randomUUID(),
            direction: "sent" as const,
            title: selectedSendLecture.title,
            peerName: recipient.name,
            lectureId: selectedSendLecture.id,
            timestamp: Date.now(),
            sizeLabel: formatBytes(res.totalBytes),
          },
          ...prev,
        ].slice(0, 12);
        saveHistory(next);
        return next;
      });
    } else {
      setTransferProgress(null);
      setStatusNotice(res.error || "Failed to send lecture over WebRTC.");
    }
    return res.ok;
  }

  function handleRequestSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (activeOutgoingReq || !selectedPeer || !managerRef.current) return;
    const chosenSummary = selectedPeerLectures.find((l) => l.id === reqLectureId);
    const title = chosenSummary?.title || reqCustomTitle.trim();
    if (!title) return;
    const reqId = managerRef.current.sendLectureRequest(
      selectedPeer.peerId,
      chosenSummary?.id || "",
      title,
      message.trim(),
    );
    if (reqId) {
      requestScroll.current = window.scrollY;
      pendingScroll.current = 0;
      setActiveOutgoingReq({
        requestId: reqId,
        peerId: selectedPeer.peerId,
        peerName: selectedPeer.name,
        lectureTitle: title,
        message: message.trim(),
      });
      setNudged(false);
      setStage("sent");
      setStatusNotice("");
    } else {
      setStatusNotice("Connection closed. Reconnect with your classmate's pairing code.");
    }
  }

  const historyList = (
    <>
      {history.length === 0 ? (
        <p className="text-xs text-[var(--muted)]">
          Shared lectures transferred directly between devices will appear here.
        </p>
      ) : (
        <div className="flex flex-col gap-3">
          {history.map((entry) => (
            <div
              key={entry.id}
              className="border-b border-[var(--line)] pb-2.5 last:border-0 last:pb-0"
            >
              <strong className="block truncate text-xs">{entry.title}</strong>
              <div className="my-0.5 text-[11px] text-[var(--teal)]">
                {entry.direction === "received" ? `From ${entry.peerName}` : `To ${entry.peerName}`}{" "}
                · {entry.sizeLabel} · {formatShortTime(entry.timestamp)}
              </div>
              {entry.lectureId ? (
                <button
                  className={link}
                  onClick={() => {
                    dialog.current?.close();
                    onOpenLecture(entry.lectureId!);
                  }}
                >
                  Open in Library →
                </button>
              ) : (
                <button
                  className={link}
                  onClick={() => {
                    dialog.current?.close();
                    onLibrary();
                  }}
                >
                  Open in Library →
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </>
  );

  return (
    <section
      aria-label="Shared Space"
      className="flex min-w-0 flex-1 flex-col text-sm text-[var(--navy)]"
    >
      <h1 className="sr-only">Shared Space</h1>
      <div className={row}>
        <div
          role="tablist"
          aria-label="Shared Space mode"
          className="inline-flex flex-wrap items-center gap-1 rounded-2xl border border-[var(--line)] bg-[var(--lavender)] p-1.5"
        >
          <button
            type="button"
            role="tab"
            aria-selected={mode === "request"}
            disabled={isSending || offerBusy}
            onClick={() => {
              cancelOffer();
              setMode("request");
            }}
            className={`inline-flex items-center gap-2 rounded-xl px-3 py-2.5 text-sm font-bold transition sm:px-5 ${
              mode === "request"
                ? "bg-[var(--violet)] text-white shadow-sm"
                : "text-[var(--muted)] hover:text-[var(--navy)]"
            }`}
          >
            Request a Lecture
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={mode === "send"}
            disabled={isSending || offerBusy}
            onClick={() => {
              setMode("send");
              setSendReceipt(null);
              cancelOffer();
            }}
            className={`inline-flex items-center gap-2 rounded-xl px-3 py-2.5 text-sm font-bold transition sm:px-5 ${
              mode === "send"
                ? "bg-[var(--violet)] text-white shadow-sm"
                : "text-[var(--muted)] hover:text-[var(--navy)]"
            }`}
          >
            Send a Lecture
            {incomingRequests.length > 0 && (
              <span className="rounded-full bg-white/20 px-2 py-0.5 text-xs">
                {incomingRequests.length}
              </span>
            )}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === "receive"}
            disabled={isSending || offerBusy}
            onClick={() => {
              cancelOffer();
              setMode("receive");
            }}
            className={`rounded-xl px-3 py-2.5 text-sm font-bold transition sm:px-5 ${
              mode === "receive"
                ? "bg-[var(--violet)] text-white shadow-sm"
                : "text-[var(--muted)] hover:text-[var(--navy)]"
            }`}
          >
            Receive a Lecture
          </button>
        </div>
        <button type="button" className={secondary + " px-3"} onClick={() => setDetail("history")}>
          Recent Transfers
        </button>
      </div>

      {transferProgress && (
        <div className={inset + " mt-5"} role="status" aria-live="polite">
          <div className={row}>
            <strong>
              {transferProgress.direction === "sending" ? "Sending" : "Receiving"} “
              {transferProgress.lectureTitle}”{" "}
              {transferProgress.direction === "sending" ? "to" : "from"} {transferProgress.peerName}
              …
            </strong>
            <span className="font-bold text-[var(--violet)]">{transferProgress.percent}%</span>
          </div>
          <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-[var(--line)]">
            <div
              className="h-full bg-[var(--violet)] transition-all"
              style={{ width: `${Math.max(4, transferProgress.percent)}%` }}
            />
          </div>
        </div>
      )}

      {mode === "send" ? (
        <div className="mt-3 grid items-start gap-3 min-[960px]:grid-cols-[minmax(0,1.95fr)_minmax(0,1fr)]">
          <div className={stack}>
            {sendReceipt ? (
              <section className={panel + " space-y-4"}>
                <div>
                  <h2 className="text-2xl font-bold">Lecture sent to {sendReceipt.peerName}</h2>
                  <p className={muted}>
                    Direct WebRTC P2P transfer complete ({formatBytes(sendReceipt.totalBytes)} in{" "}
                    {(sendReceipt.durationMs / 1000).toFixed(1)}s).
                  </p>
                </div>
                <div className={inset}>
                  <h3 className="text-lg font-bold">{sendReceipt.lectureTitle}</h3>
                  {sendReceipt.note && <p className={muted + " mt-2"}>“{sendReceipt.note}”</p>}
                  <ul className="mt-4 font-semibold">
                    {sendReceipt.items.map((f) => (
                      <li key={f}>✓ &nbsp;{f}</li>
                    ))}
                  </ul>
                </div>
                <button
                  type="button"
                  className={primary}
                  onClick={() => {
                    setSendReceipt(null);
                    cancelOffer();
                    setSendNote("");
                  }}
                >
                  Send another lecture
                </button>
              </section>
            ) : offer ? (
              /* Dedicated Passcode Page */
              <section className={panel + " space-y-4"}>
                <div className={row}>
                  <div>
                    <BackButton
                      destination="Share Lecture"
                      disabled={isSending || offerBusy}
                      onBack={() => {
                        pendingScroll.current = shareScroll.current;
                        cancelOffer();
                      }}
                    />
                    <h2 className="text-2xl font-bold">Share Passcode</h2>
                    <p className={muted}>
                      Share the same code with each classmate. Both devices must stay open on
                      JotDown.
                    </p>
                  </div>
                  <span className="text-xs font-semibold text-[var(--muted)]">
                    Expires in {formatCountdown(expiresIn)}
                  </span>
                </div>

                <div className={inset + " space-y-4"}>
                  <span className="block text-xs font-bold tracking-wider text-[var(--violet)]">
                    LECTURE CODE
                  </span>

                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--line)] bg-[var(--surface)] px-5 py-5">
                    <strong className="text-4xl font-extrabold tracking-[0.2em] text-[var(--navy)]">
                      {offer.code}
                    </strong>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        className={secondary}
                        onClick={() => {
                          void copyCode(offer.code, "Lecture code copied.");
                        }}
                      >
                        Copy
                      </button>
                      <button
                        type="button"
                        className={secondary}
                        disabled={isSending || offerBusy}
                        onClick={handleSendSubmit}
                      >
                        Generate new code
                      </button>
                    </div>
                  </div>

                  <div className="inline-flex items-center gap-2 rounded-full border border-[var(--line)] bg-[var(--surface)] px-3.5 py-1.5 text-xs font-semibold text-[var(--muted)]">
                    <span className="h-2 w-2 animate-pulse rounded-full bg-[var(--violet)]" />
                    {isSending
                      ? "Receiver connected! Sending lecture…"
                      : expiresIn === 0
                        ? "Code expired. Generate a new code."
                        : "Waiting for receiver to enter code…"}
                  </div>
                </div>

                {offerSentCount > 0 && (
                  <p role="status" className={muted}>
                    Sent to {offerSentCount} {offerSentCount === 1 ? "classmate" : "classmates"}.
                  </p>
                )}

                <div className={panel + " space-y-1.5"}>
                  <div className={row}>
                    <strong>{selectedSendLecture?.title}</strong>
                    <span className={muted}>{items.length} items selected</span>
                  </div>
                  {sendNote && <p className={muted}>“{sendNote}”</p>}
                </div>
              </section>
            ) : (
              <form
                ref={sendForm}
                tabIndex={-1}
                className={panel + " space-y-4"}
                onSubmit={handleSendSubmit}
              >
                <div>
                  <h2 className="text-2xl font-bold">Share Lecture</h2>
                  <p className={muted}>
                    Choose what to share, then send it to the requester or generate a passcode for
                    classmates.
                  </p>
                </div>

                {selectedRequest && (
                  <div className={row}>
                    <strong>Send to {selectedRequest.fromName}</strong>
                    <button
                      type="button"
                      className={link}
                      disabled={isSending}
                      onClick={() => setActiveIncomingReqId(null)}
                    >
                      Clear requester
                    </button>
                    {!requester && <p className={muted}>The requester is disconnected.</p>}
                  </div>
                )}
                <label className="block font-semibold">
                  Select lecture
                  <select
                    className={field + " font-normal"}
                    value={sendLectureId}
                    disabled={Boolean(selectedRequest) || isSending || offerBusy}
                    onChange={(e) => setSendLectureId(e.target.value)}
                  >
                    {lectures.length === 0 ? (
                      <option value="">No lectures in your library yet</option>
                    ) : (
                      lectures.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.title} ({item.slides.length} slides)
                        </option>
                      ))
                    )}
                  </select>
                </label>

                <fieldset className={stack}>
                  <legend className="font-semibold">Choose what to share</legend>
                  {[false, true].map((all) => {
                    const stats = all ? fullSizeStats : rawSizeStats;
                    return (
                      <label
                        key={String(all)}
                        className={
                          "flex cursor-pointer items-start gap-4 rounded-xl border p-4 " +
                          (all === full ? "border-[var(--violet)] " + tint : "border-[var(--line)]")
                        }
                      >
                        <input
                          type="radio"
                          name="send-scope"
                          className="mt-1 accent-[var(--violet)]"
                          checked={all === full}
                          onChange={() => setFull(all)}
                        />
                        <span className="flex-1">
                          <span className={row}>
                            <strong className="block">
                              {all ? "Full lecture" : "Lecture + raw transcript only"}
                            </strong>
                            {stats && (
                              <span className="rounded-full bg-[var(--lavender)] px-2.5 py-0.5 text-xs font-semibold text-[var(--violet)]">
                                {all ? 4 : 2} items · {formatBytes(stats.totalBytes)}
                              </span>
                            )}
                          </span>
                          {!all && (
                            <small className="block py-0.5 font-bold text-[var(--violet)]">
                              PRIVACY-FIRST DEFAULT
                            </small>
                          )}
                          <span className={muted}>
                            {all
                              ? "Includes slides, raw transcript, personal notes, and AI-polished notes."
                              : "Share slides and raw transcript only. Personal and AI-polished notes stay on this device."}
                          </span>
                        </span>
                      </label>
                    );
                  })}
                </fieldset>

                <label className="block font-semibold">
                  Note (optional)
                  <textarea
                    className={field + " min-h-20 font-normal"}
                    placeholder="Add a short note for your classmate..."
                    value={sendNote}
                    onChange={(e) => setSendNote(e.target.value)}
                  />
                </label>

                <div className={row}>
                  <span className={muted}>
                    {selectedSendLecture && sizeStats
                      ? `${selectedSendLecture.title} · ${items.length} items (${formatBytes(sizeStats.totalBytes)})`
                      : "Select a lecture to share"}
                  </span>
                  <button
                    disabled={
                      !selectedSendLecture ||
                      isSending ||
                      offerBusy ||
                      Boolean(selectedRequest && !canSendRequest)
                    }
                    className={primary}
                  >
                    {selectedRequest
                      ? "Send lecture"
                      : offerBusy
                        ? "Generating..."
                        : "Generate Passcode"}
                  </button>
                </div>
              </form>
            )}
          </div>

          <aside className={stack}>
            {incomingRequests.length > 0 && (
              <Card title="Pending requests">
                <ul className={stack}>
                  {incomingRequests.map((request) => {
                    const lecture = matchRequestedLecture(request);
                    const connected = connectedPeers.some(
                      (peer) => peer.peerId === request.fromPeerId,
                    );
                    return (
                      <li key={request.requestId} className={row}>
                        <div>
                          <strong>{request.lectureTitle}</strong>
                          <p className={muted}>
                            From {request.fromName}
                            {request.nudged ? " (reminder sent)" : ""}
                          </p>
                          {request.message && <p className={muted}>{request.message}</p>}
                          {!lecture && <p className={muted}>No unique lecture match.</p>}
                          {!connected && <p className={muted}>Requester disconnected.</p>}
                        </div>
                        <button
                          type="button"
                          className={secondary}
                          disabled={
                            !lecture || !connected || isSending || offerBusy || Boolean(offer)
                          }
                          onClick={() => {
                            if (!lecture) return;
                            setActiveIncomingReqId(request.requestId);
                            setSendLectureId(lecture.id);
                            setSendReceipt(null);
                            setFull(false);
                            setSendNote("");
                            requestAnimationFrame(() => sendForm.current?.focus());
                          }}
                        >
                          Fill form
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </Card>
            )}
            {selectedSendLecture && sizeStats && (
              <Card title="Package Summary">
                <small className="font-semibold text-[var(--muted)]">WILL BE SENT</small>
                <div className={row + " mt-2"}>
                  <span className="text-[var(--violet)]">✓ Lecture slides</span>
                  <small>{formatBytes(sizeStats.slideBytes)}</small>
                </div>
                <div className={row + " mt-2"}>
                  <span className="text-[var(--violet)]">✓ Raw transcript</span>
                  <small>
                    {sizeStats.totalWords.toLocaleString()} words ·{" "}
                    {formatBytes(sizeStats.transcriptBytes)}
                  </small>
                </div>
                {full && (
                  <>
                    <div className={row + " mt-2"}>
                      <span className="text-[var(--violet)]">✓ Personal notes</span>
                      <small>{formatBytes(sizeStats.personalBytes)}</small>
                    </div>
                    <div className={row + " mt-2"}>
                      <span className="text-[var(--violet)]">✓ AI-polished notes</span>
                      <small>{formatBytes(sizeStats.polishedBytes)}</small>
                    </div>
                  </>
                )}
                <div className="my-4">
                  <small className="font-semibold text-[var(--muted)]">STAYS ON YOUR DEVICE</small>
                  {(full ? ["Other lectures and folders"] : files.slice(2)).map((f) => (
                    <p key={f} className={muted}>
                      — {f}
                    </p>
                  ))}
                </div>
                <div className={row + " border-t border-[var(--line)] pt-3"}>
                  <span>Estimated P2P payload</span>
                  <strong>{formatBytes(sizeStats.totalBytes)}</strong>
                </div>
              </Card>
            )}
          </aside>
        </div>
      ) : mode === "receive" ? (
        <div className={transferPage}>
          <Card title="Receive a Lecture">
            <form className="space-y-4" onSubmit={handleReceiverPasscodeSubmit}>
              <div className="grid gap-3">
                <label className="block font-semibold">
                  Six-digit passcode
                  <input
                    type="text"
                    placeholder="123456"
                    inputMode="numeric"
                    maxLength={6}
                    disabled={receiverCodeBusy || Boolean(receivePreview)}
                    className="mt-2 block min-h-20 w-full rounded-xl border border-[var(--line)] bg-[var(--surface)] px-4 py-4 text-center font-mono text-3xl tracking-[0.25em] text-[var(--navy)]"
                    value={receiverCodeInput}
                    onChange={(e) => {
                      setReceiverCodeInput(e.target.value.replace(/\D/g, ""));
                      setReceiverCodeFeedback("");
                    }}
                  />
                </label>
                <button
                  type="submit"
                  disabled={
                    receiverCodeBusy ||
                    receiverCodeInput.length !== 6 ||
                    Boolean(receivePreview) ||
                    connStatus !== "ready"
                  }
                  className={primary + " w-full"}
                >
                  {receiverCodeBusy ? "Loading lecture…" : "Check passcode"}
                </button>
              </div>
              {receiverCodeFeedback && (
                <p role="alert" className="text-sm text-red-600">
                  {receiverCodeFeedback}
                </p>
              )}
              <p className={muted}>
                Keep JotDown open on both devices while the lecture transfers.
              </p>
            </form>
          </Card>

          <Card title="Lecture details">
            {receivePreview ? (
              <div className={stack}>
                <div>
                  <h4 className="break-words text-xl font-bold">{receivePreview.lecture.title}</h4>
                  <p className={muted}>
                    From {receivePreview.fromName} · {receivePreview.lecture.slides.length}{" "}
                    {receivePreview.lecture.slides.length === 1 ? "slide" : "slides"}
                  </p>
                </div>
                <div>
                  <h4 className="font-semibold">Included materials</h4>
                  <ul className="mt-2 grid gap-2 sm:grid-cols-2 md:grid-cols-1 xl:grid-cols-2">
                    {receivePreview.includedItems.map((item) => (
                      <li key={item} className="rounded-lg border border-[var(--line)] px-4 py-3">
                        {item}
                      </li>
                    ))}
                  </ul>
                </div>
                {receivePreview.note && <p className={muted}>{receivePreview.note}</p>}
                <div>
                  <button
                    type="button"
                    className={primary + " w-full"}
                    onClick={saveReceivePreview}
                  >
                    Save to My Library
                  </button>
                </div>
              </div>
            ) : receiveReceipt ? (
              <div className={stack}>
                <p role="status" className={muted}>
                  {receiveReceipt.lecture.title} was saved to My Library.
                </p>
                <div>
                  <button
                    type="button"
                    className={secondary}
                    onClick={() => onOpenLecture(receiveReceipt.lecture.id)}
                  >
                    Open lecture
                  </button>
                </div>
              </div>
            ) : (
              <p role="status" className={muted + " " + tint + " rounded-xl px-4 py-5"}>
                {receiverCodeBusy
                  ? "Waiting for the lecture from the sender."
                  : "Enter a passcode to see what the sender shared."}
              </p>
            )}
          </Card>
        </div>
      ) : (
        <form
          className={transferPage + " lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]"}
          onSubmit={handleRequestSubmit}
        >
          <Card title="Request a Lecture">
            {activeOutgoingReq && stage === "request" ? (
              <div className={row}>
                <p className="break-words">
                  {activeOutgoingReq.lectureTitle} · {activeOutgoingReq.peerName}
                </p>
                <button type="button" className={secondary} onClick={() => setStage("sent")}>
                  View request
                </button>
              </div>
            ) : activeOutgoingReq ? (
              <dl className={stack + " break-words"}>
                <div>
                  <dt className="font-semibold">Classmate</dt>
                  <dd>{activeOutgoingReq.peerName}</dd>
                </div>
                <div>
                  <dt className="font-semibold">Lecture</dt>
                  <dd>{activeOutgoingReq.lectureTitle}</dd>
                </div>
                <div>
                  <dt className="font-semibold">Message</dt>
                  <dd className="whitespace-pre-wrap">
                    {activeOutgoingReq.message || "No message"}
                  </dd>
                </div>
              </dl>
            ) : (
              <div className={stack}>
                <div>
                  <div className="flex flex-wrap items-end gap-2">
                    <label className="min-w-40 flex-1 font-semibold">
                      Classmate
                      <select
                        className={field + " font-normal"}
                        value={selectedPeerId}
                        disabled={connectedPeers.length === 0}
                        onChange={(e) => setSelectedPeerId(e.target.value)}
                      >
                        {connectedPeers.length === 0 && (
                          <option value="">No classmates connected</option>
                        )}
                        {connectedPeers.map((peer) => (
                          <option key={peer.peerId} value={peer.peerId}>
                            {peer.name} ({peer.code})
                          </option>
                        ))}
                      </select>
                    </label>
                    <button
                      type="button"
                      className={secondary + " shrink-0"}
                      onClick={() => {
                        setJoinFeedback("");
                        setDetail("pair");
                      }}
                    >
                      {selectedPeer ? "Pair another" : "Connect by code"}
                    </button>
                  </div>
                </div>
                {selectedPeerLectures.length > 0 ? (
                  <label className="block font-semibold">
                    Lecture
                    <select
                      className={field + " font-normal"}
                      value={reqLectureId}
                      onChange={(e) => setReqLectureId(e.target.value)}
                    >
                      {selectedPeerLectures.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.title} ({item.slideCount} slides)
                        </option>
                      ))}
                    </select>
                  </label>
                ) : (
                  <label className="block font-semibold">
                    Lecture title
                    <input
                      className={field + " font-normal"}
                      value={reqCustomTitle}
                      disabled={!selectedPeer}
                      onChange={(e) => setReqCustomTitle(e.target.value)}
                    />
                  </label>
                )}
                <label className="block font-semibold">
                  Message (optional)
                  <textarea
                    className={field + " min-h-32 font-normal lg:min-h-40"}
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                  />
                </label>
              </div>
            )}
          </Card>

          <Card title="Request status">
            <ol className="space-y-3" aria-label="Request progress">
              {["Sent", "Awaiting approval", "Received"].map((label, index) => {
                const current = activeOutgoingReq
                  ? stage === "received"
                    ? 2
                    : stage === "canceled" || stage === "declined"
                      ? 0
                      : 1
                  : -1;
                return (
                  <li
                    key={label}
                    aria-current={index === current ? "step" : undefined}
                    className={`flex min-h-16 items-center gap-4 rounded-xl border px-4 py-3 ${
                      index === current
                        ? "border-[var(--violet)] font-bold " + tint
                        : "border-[var(--line)] " + muted
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className="grid size-9 shrink-0 place-items-center rounded-full bg-[var(--lavender)] font-semibold text-[var(--violet)]"
                    >
                      {index < current ? "✓" : index + 1}
                    </span>
                    {label}
                  </li>
                );
              })}
            </ol>
            <div role="status" className={muted + " mt-4"}>
              {stage === "canceled"
                ? "Request canceled."
                : stage === "declined"
                  ? "Request declined."
                  : stage === "received"
                    ? "Saved to My Library."
                    : activeOutgoingReq
                      ? "Waiting for your classmate to share the lecture."
                      : "Your request has not been sent yet."}
            </div>
            {stage === "received" && requestedTransfer && (
              <button
                type="button"
                className={secondary + " mt-4"}
                onClick={() => onOpenLecture(requestedTransfer.lecture.id)}
              >
                Open lecture
              </button>
            )}
          </Card>

          <div className={row + " md:col-span-2"}>
            {stage !== "request" ? (
              <BackButton
                destination="Shared Space"
                onBack={() => {
                  if (stage === "sent") {
                    pendingScroll.current = requestScroll.current;
                    setStage("request");
                  } else {
                    resetRequestFlow();
                  }
                }}
              />
            ) : (
              <button type="button" className={secondary} onClick={onLibrary}>
                Back to My Library
              </button>
            )}
            {stage === "sent" && activeOutgoingReq ? (
              <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
                <button
                  type="button"
                  className={secondary}
                  disabled={nudged || !requestPeerConnected}
                  onClick={() => {
                    managerRef.current?.nudgeLectureRequest(
                      activeOutgoingReq.peerId,
                      activeOutgoingReq.requestId,
                    );
                    setNudged(true);
                  }}
                >
                  {nudged ? "Reminder sent" : "Send a reminder"}
                </button>
                <button
                  type="button"
                  className={secondary}
                  onClick={() => {
                    managerRef.current?.cancelLectureRequest(
                      activeOutgoingReq.peerId,
                      activeOutgoingReq.requestId,
                    );
                    setStage("canceled");
                    setStatusNotice("");
                  }}
                >
                  Cancel request
                </button>
              </div>
            ) : (
              !activeOutgoingReq && (
                <button
                  type="submit"
                  className={primary + " ml-auto"}
                  disabled={
                    !selectedPeer ||
                    (selectedPeerLectures.length > 0 ? !reqLectureId : !reqCustomTitle.trim())
                  }
                >
                  Send request
                </button>
              )
            )}
          </div>
        </form>
      )}

      {statusNotice && (
        <p role="status" className={muted + " mt-4"}>
          {statusNotice}
        </p>
      )}

      <dialog
        ref={dialog}
        onClose={() => setDetail(null)}
        aria-labelledby="shared-dialog-title"
        className={
          panel +
          " fixed inset-0 m-auto w-[min(92vw,34rem)] max-h-[85vh] overflow-y-auto p-5 backdrop:bg-black/40"
        }
      >
        {detail === "pair" ? (
          <div className="space-y-3.5">
            <div className="text-center">
              <h2 id="shared-dialog-title" className="text-lg font-bold">
                Pair a classmate&apos;s device
              </h2>
              <p className={muted + " mt-0.5 text-xs"}>
                Share your code below, or enter your classmate&apos;s code to connect directly.
              </p>
            </div>

            <div className={inset + " flex flex-col items-center gap-1.5 py-3.5 text-center"}>
              <span className={badge}>YOUR PAIRING CODE</span>
              <strong className="text-2xl font-extrabold tracking-widest text-[var(--navy)]">
                {spaceCode}
              </strong>
              <button
                type="button"
                className={link}
                onClick={() => {
                  void copyCode(spaceCode, "Pairing code copied.");
                }}
              >
                Copy code
              </button>
              <small className={muted + " text-xs"}>
                Direct WebRTC P2P · No lecture data stored on servers
              </small>
            </div>

            <label className="block text-sm font-semibold">
              Your display name
              <input
                type="text"
                className="mt-1.5 block w-full rounded-xl border border-[var(--line)] bg-[var(--surface)] px-4 py-2 text-sm font-normal text-[var(--navy)]"
                value={peerName}
                onChange={(e) => setPeerName(savePeerName(e.target.value))}
                placeholder="e.g. Jyvhan"
              />
            </label>

            <form
              className="space-y-2 border-t border-[var(--line)] pt-3"
              onSubmit={handleConnectByCode}
            >
              <label className="block text-sm font-semibold">
                Connect using classmate&apos;s code
                <div className="mt-1.5 flex gap-2">
                  <input
                    type="text"
                    className="block w-full rounded-xl border border-[var(--line)] bg-[var(--surface)] px-4 py-2 text-sm uppercase tracking-wider text-[var(--navy)]"
                    placeholder="JOT-4826"
                    value={joinCodeInput}
                    onChange={(e) => setJoinCodeInput(e.target.value)}
                  />
                  <button
                    type="submit"
                    disabled={joinBusy || !joinCodeInput.trim()}
                    className={primary}
                  >
                    {joinBusy ? "Connecting…" : "Connect"}
                  </button>
                </div>
              </label>
              {joinFeedback && <p className="text-xs font-medium text-red-600">{joinFeedback}</p>}
            </form>

            <div className="flex justify-end pt-1">
              <button type="button" className={secondary} onClick={() => dialog.current?.close()}>
                Done
              </button>
            </div>
          </div>
        ) : detail === "history" ? (
          <>
            <h2 id="shared-dialog-title" className="mb-3 text-xl font-bold">
              Recent Transfers
            </h2>
            {historyList}
            <button
              autoFocus
              type="button"
              className={secondary + " mt-5"}
              onClick={() => dialog.current?.close()}
            >
              Close
            </button>
          </>
        ) : null}
      </dialog>
    </section>
  );
}
