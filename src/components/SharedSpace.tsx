import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { Lecture, LibraryFolder } from "../data";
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
  onIncomingCountChange?: (count: number) => void;
};

const HISTORY_STORAGE_KEY = "jotdown-shared-space-history-v1";
const defaultMessage = "I missed part of today's lecture. Could you share it?";
const files = ["Lecture slides", "Raw transcript", "Personal notes", "AI-polished notes"];

const panel = "rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5 sm:p-6";
const tint = "bg-[color-mix(in_srgb,var(--violet)_7%,var(--surface))]";
const inset = panel + " " + tint;
const muted = "text-sm leading-relaxed text-[var(--muted)]";
const row = "flex flex-wrap items-center justify-between gap-2";
const stack = "flex flex-col gap-4";
const secondary =
  "min-h-10 rounded-lg border border-[var(--line)] bg-[var(--surface)] px-5 py-2 text-sm font-semibold hover:border-[var(--violet)] disabled:opacity-50";
const primary =
  "min-h-10 rounded-lg bg-[var(--violet)] px-8 py-2 text-sm font-semibold text-white shadow-md hover:bg-[var(--violet-dark)] disabled:opacity-50";
const link = "text-xs font-semibold text-[var(--violet)] hover:underline disabled:opacity-50";
const field =
  "mt-2 block w-full rounded-xl border border-[var(--line)] bg-[var(--surface)] px-4 py-3 text-sm text-[var(--navy)]";
const badge =
  "rounded-full bg-[color-mix(in_srgb,var(--teal)_9%,white)] px-3 py-1 text-xs font-semibold text-[var(--teal)]";
const statusBadgeLg =
  "rounded-full bg-[color-mix(in_srgb,var(--teal)_11%,white)] px-4 py-2 text-sm font-bold text-[var(--teal)] border border-[color-mix(in_srgb,var(--teal)_22%,transparent)]";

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

function Card({ title, extra, children }: { title: string; extra?: ReactNode; children: ReactNode }) {
  return (
    <section className={panel}>
      <header className={row + " mb-4"}>
        <h3 className="text-lg font-bold">{title}</h3>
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
  const [showAllHistory, setShowAllHistory] = useState(false);

  // Mode & Request flow state
  const [mode, setMode] = useState<"request" | "send">("request");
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
  } | null>(null);
  const [nudged, setNudged] = useState(false);
  const [declinedInfo, setDeclinedInfo] = useState<{ peerName: string; lectureTitle: string } | null>(
    null,
  );
  const [receivedTransfers, setReceivedTransfers] = useState<ReceivedLectureTransfer[]>([]);

  // Send flow state (Student A - Sender)
  const [activeIncomingReqId, setActiveIncomingReqId] = useState<string | null>(null);
  const [sendPeerId, setSendPeerId] = useState<string>("");
  const [sendLectureId, setSendLectureId] = useState<string>("");
  const [full, setFull] = useState(false);
  const [sendNote, setSendNote] = useState("");
  const [isSending, setIsSending] = useState(false);
  const [waitingForReceiver, setWaitingForReceiver] = useState(false);
  const [expiresIn, setExpiresIn] = useState(300);
  const [copiedPasscode, setCopiedPasscode] = useState(false);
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
  const [receiverCodeBusy, setReceiverCodeBusy] = useState(false);
  const [receiverCodeFeedback, setReceiverCodeFeedback] = useState("");

  // Pairing & Preview Dialog state
  const [detail, setDetail] = useState<"pair" | "send-preview" | "received-preview" | null>(null);
  const [joinCodeInput, setJoinCodeInput] = useState("");
  const [joinBusy, setJoinBusy] = useState(false);
  const [joinFeedback, setJoinFeedback] = useState("");
  const [copiedCode, setCopiedCode] = useState(false);

  const dialog = useRef<HTMLDialogElement>(null);
  const managerRef = useRef<SharedSpacePeerManager | null>(null);
  const activeOutgoingRef = useRef(activeOutgoingReq);
  const onReceiveLectureRef = useRef(onReceiveLecture);
  const peersBeforeWaitRef = useRef<Set<string>>(new Set());
  const autoSendTriggeredRef = useRef(false);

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
        summarizeLectureForCatalog(lec, lec.folderId ? folderNameById.get(lec.folderId) : undefined),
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
      onIncomingRequest: (req) => {
        setIncomingRequests((prev) => [req, ...prev.filter((r) => r.requestId !== req.requestId)]);
        setStatusNotice(`${req.fromName} requested "${req.lectureTitle}".`);
      },
      onRequestCanceled: (requestId) => {
        setIncomingRequests((prev) => prev.filter((r) => r.requestId !== requestId));
        setActiveIncomingReqId((cur) => (cur === requestId ? null : cur));
      },
      onRequestNudged: (requestId, fromName) => {
        setIncomingRequests((prev) =>
          prev.map((r) => (r.requestId === requestId ? { ...r, nudged: true } : r)),
        );
        setStatusNotice(`${fromName} sent a gentle reminder for their lecture request.`);
      },
      onRequestDeclined: (requestId, lectureTitle, fromName) => {
        if (activeOutgoingRef.current?.requestId === requestId) {
          setDeclinedInfo({ peerName: fromName, lectureTitle });
          setActiveOutgoingReq(null);
          setStage("declined");
        }
        setStatusNotice(`${fromName} declined the request for "${lectureTitle}".`);
      },
      onTransferProgress: (progress) => setTransferProgress(progress),
      onLectureReceived: (transfer) => {
        onReceiveLectureRef.current(transfer.lecture, transfer.fromName);
        setReceivedTransfers((prev) => [
          transfer,
          ...prev.filter((t) => t.transferId !== transfer.transferId),
        ]);
        setActiveOutgoingReq(null);
        setStatusNotice("");
        setMode("request");
        setStage("received");
        setHistory((prev) => {
          const next: SharedHistoryEntry[] = [
            {
              id: transfer.transferId,
              direction: "received" as const,
              title: transfer.lecture.title,
              peerName: transfer.fromName,
              lectureId: transfer.lecture.id,
              timestamp: Date.now(),
              sizeLabel: formatBytes(transfer.totalBytes),
            },
            ...prev,
          ].slice(0, 12);
          saveHistory(next);
          return next;
        });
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

  // Countdown timer for the one-time passcode
  useEffect(() => {
    if (!waitingForReceiver) return;
    const timer = window.setInterval(() => {
      setExpiresIn((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [waitingForReceiver]);

  // Keep selected peers and lecture dropdowns valid
  useEffect(() => {
    if (connectedPeers.length > 0) {
      if (!selectedPeerId || !connectedPeers.some((p) => p.peerId === selectedPeerId)) {
        setSelectedPeerId(connectedPeers[0].peerId);
      }
      if (!sendPeerId || !connectedPeers.some((p) => p.peerId === sendPeerId)) {
        setSendPeerId(connectedPeers[0].peerId);
      }
    } else {
      setSelectedPeerId("");
      setSendPeerId("");
    }
  }, [connectedPeers, selectedPeerId, sendPeerId]);

  useEffect(() => {
    if (lectures.length > 0 && (!sendLectureId || !lectures.some((l) => l.id === sendLectureId))) {
      setSendLectureId(lectures[0].id);
    }
  }, [lectures, sendLectureId]);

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

  const sendPeer = connectedPeers.find((p) => p.peerId === sendPeerId) || null;
  const selectedSendLecture = lectures.find((l) => l.id === sendLectureId) || lectures[0] || null;
  const selectedSendSummary = selectedSendLecture
    ? summarizeLectureForCatalog(
        selectedSendLecture,
        selectedSendLecture.folderId ? folderNameById.get(selectedSendLecture.folderId) : undefined,
      )
    : null;

  const latestReceived = receivedTransfers[0] || null;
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

  // Auto-send lecture as soon as a receiver connects using the passcode
  useEffect(() => {
    if (!waitingForReceiver || isSending || autoSendTriggeredRef.current || !selectedSendLecture) {
      return;
    }
    const newlyConnected = connectedPeers.find((p) => !peersBeforeWaitRef.current.has(p.peerId));
    if (newlyConnected) {
      autoSendTriggeredRef.current = true;
      void executeSendLecture(newlyConnected);
    }
  }, [connectedPeers, waitingForReceiver, isSending, selectedSendLecture]);

  function resetRequestFlow(text = "") {
    setStage("request");
    setNudged(false);
    setActiveOutgoingReq(null);
    setDeclinedInfo(null);
    setStatusNotice(text);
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
      setSendPeerId(res.peerId);
      setJoinCodeInput("");
      setJoinFeedback("");
      setStatusNotice(`Connected directly to ${cleaned} via WebRTC P2P.`);
      if (detail === "pair") dialog.current?.close();
    } else {
      setJoinFeedback(res?.error || "Could not connect to that pairing code.");
    }
  }

  async function handleReceiverPasscodeSubmit(e: React.FormEvent) {
    e.preventDefault();
    const cleaned = normalizeSpaceCode(receiverCodeInput);
    if (!cleaned) {
      setReceiverCodeFeedback("Enter the sender's passcode (e.g. JOT-4826).");
      return;
    }

    setReceiverCodeFeedback("");
    setReceiverCodeBusy(true);
    const res = await managerRef.current?.connectToCode(cleaned);
    setReceiverCodeBusy(false);

    if (res?.ok && res.peerId) {
      setSelectedPeerId(res.peerId);
      setSendPeerId(res.peerId);
      setReceiverCodeInput("");
      setReceiverCodeFeedback("");
    } else {
      setReceiverCodeFeedback(
        res?.error || "Could not connect. Make sure the sender has JotDown open.",
      );
    }
  }

  function handleStartPasscodeWait(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedSendLecture) return;
    peersBeforeWaitRef.current = new Set(connectedPeers.map((p) => p.peerId));
    autoSendTriggeredRef.current = false;
    setExpiresIn(300);
    setWaitingForReceiver(true);
    setCopiedPasscode(false);
    setStatusNotice("");
  }

  async function executeSendLecture(targetPeer?: ConnectedPeer) {
    const recipient = targetPeer || sendPeer;
    if (!recipient || !selectedSendLecture || !managerRef.current || isSending) return;
    setIsSending(true);
    setStatusNotice("");
    const res = await managerRef.current.sendLecture(
      recipient.peerId,
      selectedSendLecture,
      shareScope,
      {
        requestId: activeIncomingReqId || undefined,
        note: sendNote.trim() || undefined,
      },
    );
    setIsSending(false);
    if (res.ok) {
      if (activeIncomingReqId) {
        setIncomingRequests((prev) => prev.filter((r) => r.requestId !== activeIncomingReqId));
        setActiveIncomingReqId(null);
      }
      setWaitingForReceiver(false);
      autoSendTriggeredRef.current = false;
      setSendReceipt({
        peerName: recipient.name,
        lectureTitle: selectedSendLecture.title,
        note: sendNote.trim(),
        items,
        totalBytes: res.totalBytes,
        durationMs: res.durationMs,
      });
      setHistory((prev) => {
        const next: SharedHistoryEntry[] = [
          {
            id: `sent-${Date.now()}`,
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
      autoSendTriggeredRef.current = false;
      setStatusNotice(res.error || "Failed to send lecture over WebRTC.");
    }
  }

  function handleRequestSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedPeer || !managerRef.current) return;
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
      setActiveOutgoingReq({
        requestId: reqId,
        peerId: selectedPeer.peerId,
        peerName: selectedPeer.name,
        lectureTitle: title,
      });
      setNudged(false);
      setStage("sent");
      setStatusNotice("");
    } else {
      setStatusNotice("Connection closed. Reconnect with your classmate's pairing code.");
    }
  }

  const visibleHistory = showAllHistory ? history : history.slice(0, 2);

  const historyCard = (
    <section className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-4">
      <header className={row + " mb-3"}>
        <h3 className="text-base font-bold">Recent Transfers</h3>
        <div className="flex items-center gap-2">
          <span className={badge}>{history.length}</span>
          {history.length > 2 && (
            <button
              type="button"
              className={link}
              onClick={() => setShowAllHistory((prev) => !prev)}
            >
              {showAllHistory ? "Show less" : `View all (${history.length})`}
            </button>
          )}
        </div>
      </header>
      {history.length === 0 ? (
        <p className="text-xs text-[var(--muted)]">
          Shared lectures transferred directly between devices will appear here.
        </p>
      ) : (
        <div className="flex flex-col gap-3">
          {visibleHistory.map((entry) => (
            <div
              key={entry.id}
              className="border-b border-[var(--line)] pb-2.5 last:border-0 last:pb-0"
            >
              <strong className="block truncate text-xs">{entry.title}</strong>
              <div className="my-0.5 text-[11px] text-[var(--teal)]">
                {entry.direction === "received"
                  ? `From ${entry.peerName}`
                  : `To ${entry.peerName}`}{" "}
                · {entry.sizeLabel} · {formatShortTime(entry.timestamp)}
              </div>
              {entry.lectureId ? (
                <button className={link} onClick={() => onOpenLecture(entry.lectureId!)}>
                  Open in Library →
                </button>
              ) : (
                <button className={link} onClick={onLibrary}>
                  Open in Library →
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  );

  return (
    <section aria-label="Shared Space" className="text-sm text-[var(--navy)]">
      <div className={row}>
        <div>
          <h1 className="text-3xl font-extrabold">Shared Space</h1>
          <p className={muted + " mt-1"}>
            Catch up together via direct WebRTC P2P. Zero cloud storage—your notes stay private.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span className={statusBadgeLg}>
            {connStatus === "ready"
              ? `● Ready · ${spaceCode}`
              : connStatus === "connecting"
                ? "Connecting P2P…"
                : "P2P offline"}
          </span>
        </div>
      </div>

      <div
        role="tablist"
        aria-label="Shared Space mode"
        className="mt-5 inline-flex items-center gap-1 rounded-2xl border border-[var(--line)] bg-[var(--lavender)] p-1.5"
      >
        <button
          type="button"
          role="tab"
          aria-selected={mode === "request"}
          onClick={() => setMode("request")}
          className={`inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-bold transition ${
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
          onClick={() => {
            setMode("send");
            setSendReceipt(null);
            setWaitingForReceiver(false);
          }}
          className={`inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-bold transition ${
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
      </div>

      {transferProgress && (
        <div className={inset + " mt-5"} role="status" aria-live="polite">
          <div className={row}>
            <strong>
              {transferProgress.direction === "sending" ? "Sending" : "Receiving"} “
              {transferProgress.lectureTitle}”{" "}
              {transferProgress.direction === "sending" ? "to" : "from"}{" "}
              {transferProgress.peerName}…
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
        <div className="mt-6 grid items-start gap-6 xl:grid-cols-[minmax(0,1.95fr)_minmax(0,1fr)] min-[960px]:grid-cols-[minmax(0,1.95fr)_minmax(0,1fr)]">
          <div className={stack}>
            {sendReceipt ? (
              <section className={panel + " space-y-6"}>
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
                    setWaitingForReceiver(false);
                    setSendNote("");
                  }}
                >
                  Send another lecture
                </button>
              </section>
            ) : waitingForReceiver ? (
              /* Dedicated Passcode Page */
              <section className={panel + " space-y-6"}>
                <div className={row}>
                  <div>
                    <h2 className="text-2xl font-bold">Share Passcode</h2>
                    <p className={muted}>
                      Give this code to the receiver. Both devices must stay open on JotDown.
                    </p>
                  </div>
                  <span className="text-xs font-semibold text-[var(--muted)]">
                    Expires in {formatCountdown(expiresIn)}
                  </span>
                </div>

                <div className={inset + " space-y-4"}>
                  <span className="block text-xs font-bold tracking-wider text-[var(--violet)]">
                    ONE-TIME KEY PASSCODE
                  </span>

                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--line)] bg-[var(--surface)] px-5 py-5">
                    <strong className="text-4xl font-extrabold tracking-[0.2em] text-[var(--navy)]">
                      {spaceCode}
                    </strong>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        className={secondary}
                        onClick={() => {
                          navigator.clipboard?.writeText(spaceCode).catch(() => {});
                          setCopiedPasscode(true);
                          window.setTimeout(() => setCopiedPasscode(false), 1800);
                        }}
                      >
                        {copiedPasscode ? "✓ Copied" : "Copy"}
                      </button>
                      <button
                        type="button"
                        className={secondary}
                        onClick={() => setExpiresIn(300)}
                      >
                        Reset timer
                      </button>
                    </div>
                  </div>

                  <div className="inline-flex items-center gap-2 rounded-full border border-[var(--line)] bg-[var(--surface)] px-3.5 py-1.5 text-xs font-semibold text-[var(--muted)]">
                    <span className="h-2 w-2 animate-pulse rounded-full bg-[var(--violet)]" />
                    {isSending
                      ? "Receiver connected! Sending lecture…"
                      : "Waiting for receiver to enter passcode…"}
                  </div>
                </div>

                <div className={panel + " space-y-1.5"}>
                  <div className={row}>
                    <strong>{selectedSendLecture?.title}</strong>
                    <span className={muted}>{items.length} items selected</span>
                  </div>
                  {sendNote && <p className={muted}>“{sendNote}”</p>}
                </div>

                <div className={row}>
                  <button
                    type="button"
                    className={secondary}
                    onClick={() => {
                      setWaitingForReceiver(false);
                      autoSendTriggeredRef.current = false;
                    }}
                  >
                    Back
                  </button>
                  {sendPeer && (
                    <button
                      type="button"
                      disabled={isSending}
                      className={primary}
                      onClick={() => executeSendLecture(sendPeer)}
                    >
                      {isSending ? "Sending…" : `Send now to ${sendPeer.name}`}
                    </button>
                  )}
                </div>
              </section>
            ) : (
              <form className={panel + " space-y-6"} onSubmit={handleStartPasscodeWait}>
                <div>
                  <h2 className="text-2xl font-bold">Share Lecture</h2>
                  <p className={muted}>
                    Generate a one-time passcode and send directly to your classmate. No pairing
                    needed beforehand.
                  </p>
                </div>

                <label className="block font-semibold">
                  Select lecture
                  <select
                    className={field + " font-normal"}
                    value={sendLectureId}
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
                  <button disabled={!selectedSendLecture || isSending} className={primary}>
                    Generate Passcode
                  </button>
                </div>
              </form>
            )}
          </div>

          <aside className={stack}>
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

            {/* Verify Lecture Preview (hidden once lecture is sent) */}
            {!sendReceipt && (
              <section className={inset}>
                <div className={row}>
                  <h3 className="text-lg font-bold">Verify lecture</h3>
                  <button
                    type="button"
                    className={link}
                    disabled={!selectedSendSummary}
                    onClick={() => setDetail("send-preview")}
                  >
                    Preview
                  </button>
                </div>
                <p className={muted + " my-3 text-xs"}>
                  {selectedSendSummary
                    ? [
                        selectedSendSummary.date,
                        selectedSendSummary.duration,
                        `${selectedSendSummary.slideCount} slides`,
                        selectedSendSummary.course,
                      ].join(" · ")
                    : "Select a lecture from your library to preview"}
                </p>
                <blockquote className={panel + " italic " + muted}>
                  {selectedSendSummary?.excerpt
                    ? `“${selectedSendSummary.excerpt}”`
                    : "No lecture selected yet."}
                </blockquote>
              </section>
            )}
          </aside>
        </div>
      ) : (
        <div className="mt-6 grid items-start gap-6 xl:grid-cols-[minmax(0,2.25fr)_minmax(0,1fr)] min-[960px]:grid-cols-[minmax(0,2.25fr)_minmax(0,1fr)]">
          <div className={stack}>
            {stage === "request" && (
              <form
                className="space-y-6 rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-6 sm:p-7"
                onSubmit={handleRequestSubmit}
              >
                <div>
                  <h2 className="text-2xl font-bold">Request Lecture</h2>
                  <p className={muted + " mt-1"}>
                    Ask a connected classmate in your Shared Space for a lecture.
                  </p>
                </div>
                <div>
                  <strong>Send request to</strong>
                  <div
                    className={
                      row + " mt-2 rounded-xl border border-[var(--line)] px-4 py-2.5 " + tint
                    }
                  >
                    <strong>
                      {selectedPeer
                        ? `${selectedPeer.name} (${selectedPeer.code}) · Connected`
                        : "No classmate connected yet"}
                    </strong>
                    <button
                      type="button"
                      className={secondary}
                      onClick={() => {
                        setJoinFeedback("");
                        setDetail("pair");
                      }}
                    >
                      {selectedPeer ? "+ Pair Another" : "Connect by Code"}
                    </button>
                  </div>
                </div>

                {selectedPeerLectures.length > 0 ? (
                  <label className="block font-semibold">
                    Lecture in {selectedPeer?.name}&apos;s Library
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
                    Lecture title to request
                    <input
                      type="text"
                      className={field + " font-normal"}
                      placeholder={
                        selectedPeer
                          ? "Enter lecture title to ask for..."
                          : "Connect with a classmate first to browse their lectures"
                      }
                      value={reqCustomTitle}
                      onChange={(e) => setReqCustomTitle(e.target.value)}
                    />
                  </label>
                )}

                <label className="block font-semibold">
                  Message (optional)
                  <textarea
                    className={field + " min-h-24 font-normal"}
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                  />
                </label>
                <p className={muted}>
                  Your classmate will decide which parts to share with you.
                </p>
                <div className={row}>
                  <button type="button" className={secondary} onClick={onLibrary}>
                    Cancel
                  </button>
                  <button
                    disabled={
                      !selectedPeer ||
                      (selectedPeerLectures.length > 0 ? !reqLectureId : !reqCustomTitle.trim())
                    }
                    className={primary}
                  >
                    Send request
                  </button>
                </div>
              </form>
            )}

            {stage === "sent" && activeOutgoingReq && (
              <section className={panel + " space-y-6"}>
                <div>
                  <h2 className="text-2xl font-bold">
                    Request sent to {activeOutgoingReq.peerName}
                  </h2>
                  <strong>Waiting for their approval</strong>
                </div>
                <div className={inset}>
                  <h3 className="text-lg font-bold">{activeOutgoingReq.lectureTitle}</h3>
                  {message && <p className={muted + " mt-2"}>“{message}”</p>}
                </div>
                <ol className="list-inside list-decimal space-y-4 font-semibold">
                  <li>Request delivered over WebRTC</li>
                  <li>{activeOutgoingReq.peerName} chooses what to share</li>
                  <li className={muted}>Receive copy directly into your My Library</li>
                </ol>
                <p className={muted}>
                  Keep JotDown open on both devices until the direct transfer completes.
                </p>
                <div className={row + " pt-4"}>
                  <button className={primary} onClick={() => resetRequestFlow()}>
                    Back to Shared Space
                  </button>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      className={secondary}
                      disabled={nudged}
                      onClick={() => {
                        managerRef.current?.nudgeLectureRequest(
                          activeOutgoingReq.peerId,
                          activeOutgoingReq.requestId,
                        );
                        setNudged(true);
                      }}
                    >
                      {nudged ? "Nudge sent" : "Send a nudge"}
                    </button>
                    <button
                      className={secondary}
                      type="button"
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
                </div>
              </section>
            )}

            {stage === "canceled" && (
              <section className={panel + " space-y-5"}>
                <div role="status">
                  <h2 className="text-2xl font-bold">Request canceled</h2>
                  <p className={muted + " mt-2"}>
                    You withdrew your request for {activeOutgoingReq?.lectureTitle || "this lecture"}.
                  </p>
                </div>
                <button type="button" className={primary} onClick={() => resetRequestFlow()}>
                  Back to Shared Space
                </button>
              </section>
            )}

            {stage === "declined" && (
              <section className={panel + " space-y-5"}>
                <div role="status">
                  <h2 className="text-2xl font-bold">Request declined</h2>
                  <p className={muted + " mt-2"}>
                    {declinedInfo?.peerName || "Your classmate"} chose not to share{" "}
                    <strong className="text-[var(--navy)]">
                      {declinedInfo?.lectureTitle || "the lecture"}
                    </strong>
                    . No files were transferred.
                  </p>
                </div>
                <button type="button" className={primary} onClick={() => resetRequestFlow()}>
                  Back to Shared Space
                </button>
              </section>
            )}

            {stage === "received" && latestReceived && (
              <section className={panel + " space-y-6"}>
                <div className={row}>
                  <div>
                    <h2 className="text-2xl font-bold">Ready to catch up</h2>
                    <p className={muted}>
                      {latestReceived.fromName} shared {latestReceived.includedItems.length} items
                      with you via direct WebRTC P2P.
                    </p>
                  </div>
                  {receivedTransfers.length > 1 && (
                    <span className={badge}>{receivedTransfers.length} received</span>
                  )}
                </div>

                <div className={stack}>
                  {receivedTransfers.map((item) => (
                    <div key={item.transferId} className={inset + " space-y-4"}>
                      <div className={row}>
                        <div>
                          <h3 className="text-xl font-bold">{item.lecture.title}</h3>
                          <p className={muted + " mt-1"}>
                            From {item.fromName} · Direct transfer complete
                          </p>
                        </div>
                        <button
                          className={primary}
                          onClick={() => onOpenLecture(item.lecture.id)}
                        >
                          Open lecture
                        </button>
                      </div>
                      {item.note && <p className={muted + " italic"}>“{item.note}”</p>}
                      <ul className="font-semibold">
                        {item.includedItems.map((f) => (
                          <li key={f}>✓ &nbsp;{f}</li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>

                <div className={row}>
                  <p className={muted}>
                    Saved locally in My Library. You can keep receiving more lectures without
                    refreshing.
                  </p>
                  <button className={secondary} onClick={() => resetRequestFlow()}>
                    Back to Shared Space
                  </button>
                </div>
              </section>
            )}

            {stage !== "received" && statusNotice && (
              <p role="status" className={muted}>
                {statusNotice}
              </p>
            )}
          </div>

          <aside className={stack}>
            {/* Receive Lecture via Passcode (always ready for simultaneous/back-to-back transfers) */}
            <Card title="Receive Lecture">
              <form className="space-y-3" onSubmit={handleReceiverPasscodeSubmit}>
                <p className={muted + " text-xs"}>
                  Enter the passcode from the sender&apos;s screen to receive immediately.
                </p>
                <div className={inset + " space-y-3 p-4"}>
                  <span className="block text-[11px] font-bold tracking-wider text-[var(--violet)]">
                    ENTER PASSCODE
                  </span>
                  <input
                    type="text"
                    placeholder="JOT-4826"
                    className="block w-full rounded-xl border border-[var(--line)] bg-[var(--surface)] px-4 py-3 text-center text-lg font-extrabold uppercase tracking-[0.2em] text-[var(--navy)]"
                    value={receiverCodeInput}
                    onChange={(e) => {
                      setReceiverCodeInput(e.target.value);
                      if (receiverCodeFeedback) setReceiverCodeFeedback("");
                    }}
                  />
                  {receiverCodeFeedback && (
                    <p role="alert" className="text-xs font-semibold text-red-600">
                      {receiverCodeFeedback}
                    </p>
                  )}
                  <div className={row}>
                    <span className="text-[11px] text-[var(--muted)]">
                      Both devices must stay open on JotDown.
                    </span>
                    <button
                      type="submit"
                      disabled={receiverCodeBusy || !receiverCodeInput.trim()}
                      className={primary + " px-5"}
                    >
                      {receiverCodeBusy ? "Connecting…" : "Connect"}
                    </button>
                  </div>
                </div>
                <p className="text-[11px] text-[var(--muted)]">
                  No account required · Saves directly to My Library
                </p>
              </form>
            </Card>

            {historyCard}
          </aside>
        </div>
      )}

      <dialog
        ref={dialog}
        onClose={() => setDetail(null)}
        aria-labelledby="shared-dialog-title"
        className={
          panel +
          " fixed inset-0 m-auto w-[min(92vw,34rem)] overflow-hidden p-5 backdrop:bg-black/40"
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
                  navigator.clipboard?.writeText(spaceCode).catch(() => {});
                  setCopiedCode(true);
                  window.setTimeout(() => setCopiedCode(false), 1800);
                }}
              >
                {copiedCode ? "✓ Copied code" : "Copy code"}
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
              <button
                type="button"
                className={secondary}
                onClick={() => dialog.current?.close()}
              >
                Done
              </button>
            </div>
          </div>
        ) : detail === "send-preview" ? (
          <>
            <h2 id="shared-dialog-title" className="mb-3 text-xl font-bold">
              {selectedSendSummary?.title}
            </h2>
            <p className={muted}>{selectedSendSummary?.excerpt}</p>
            <button
              autoFocus
              type="button"
              className={secondary + " mt-5"}
              onClick={() => dialog.current?.close()}
            >
              Close
            </button>
          </>
        ) : (
          <>
            <h2 id="shared-dialog-title" className="mb-3 text-xl font-bold">
              {latestReceived?.lecture.title || "Lecture Preview"}
            </h2>
            <p className={muted}>
              {latestReceived?.lecture.slides[0]?.transcript?.[0]?.text ||
                "Saved locally in My Library."}
            </p>
            <button
              autoFocus
              type="button"
              className={secondary + " mt-5"}
              onClick={() => dialog.current?.close()}
            >
              Close
            </button>
          </>
        )}
      </dialog>
    </section>
  );
}