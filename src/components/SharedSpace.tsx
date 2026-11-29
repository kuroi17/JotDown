import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { Lecture, LibraryFolder } from "../data";
import { Button } from "./DashboardPrimitives";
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
  const [receivedTransfer, setReceivedTransfer] = useState<ReceivedLectureTransfer | null>(null);

  // Send flow state
  const [activeIncomingReqId, setActiveIncomingReqId] = useState<string | null>(null);
  const [sendPeerId, setSendPeerId] = useState<string>("");
  const [sendLectureId, setSendLectureId] = useState<string>("");
  const [full, setFull] = useState(false);
  const [sendNote, setSendNote] = useState("");
  const [isSending, setIsSending] = useState(false);
  const [sendReceipt, setSendReceipt] = useState<{
    peerName: string;
    lectureTitle: string;
    note: string;
    items: string[];
    totalBytes: number;
    durationMs: number;
  } | null>(null);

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
        setReceivedTransfer(transfer);
        setActiveOutgoingReq(null);
        setMode("request");
        setStage("received");
        setStatusNotice(`Received "${transfer.lecture.title}" from ${transfer.fromName}.`);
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
      onTransferAck: (ack) => {
        setStatusNotice(
          `Transfer verified: "${ack.lectureTitle}" (${formatBytes(ack.totalBytes)}) saved on classmate's device.`,
        );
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

  const shareScope: ShareScope = full ? "full" : "raw";
  const items = full ? files : files.slice(0, 2);

  const sizeStats = useMemo(
    () => (selectedSendLecture ? estimateLectureShareSize(selectedSendLecture, shareScope) : null),
    [selectedSendLecture, shareScope],
  );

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

  function handleSelectIncomingRequest(req: IncomingLectureRequest) {
    setActiveIncomingReqId(req.requestId);
    setSendPeerId(req.fromPeerId);
    setSendReceipt(null);
    const exactMatch =
      lectures.find((l) => l.id === req.lectureId) ||
      lectures.find((l) => l.title.toLowerCase() === req.lectureTitle.toLowerCase());
    if (exactMatch) {
      setSendLectureId(exactMatch.id);
    }
    setMode("send");
  }

  function handleDeclineIncomingRequest(req: IncomingLectureRequest) {
    managerRef.current?.declineLectureRequest(req.fromPeerId, req.requestId, req.lectureTitle);
    setIncomingRequests((prev) => prev.filter((r) => r.requestId !== req.requestId));
    if (activeIncomingReqId === req.requestId) setActiveIncomingReqId(null);
    setStatusNotice(`Declined ${req.fromName}'s request for "${req.lectureTitle}".`);
  }

  async function handleSendLectureSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!sendPeer || !selectedSendLecture || !managerRef.current || isSending) return;
    setIsSending(true);
    setStatusNotice("");
    const res = await managerRef.current.sendLecture(
      sendPeer.peerId,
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
      setSendReceipt({
        peerName: sendPeer.name,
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
            peerName: sendPeer.name,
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

  const historyCard = (
    <Card
      title="Recent Transfers"
      extra={<span className={badge}>{history.length}</span>}
    >
      {history.length === 0 ? (
        <p className={muted}>
          Shared lectures transferred directly between devices will appear here.
        </p>
      ) : (
        <div className="flex flex-col gap-5">
          {history.slice(0, 5).map((entry) => (
            <div key={entry.id}>
              <strong>{entry.title}</strong>
              <div className="my-1 text-xs text-[var(--teal)]">
                {entry.direction === "received"
                  ? `Received from ${entry.peerName}`
                  : `Sent to ${entry.peerName}`}{" "}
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
    </Card>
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
          <span className={badge}>
            {connStatus === "ready"
              ? `● Ready · ${spaceCode}`
              : connStatus === "connecting"
                ? "Connecting P2P…"
                : "P2P offline"}
          </span>
          <button
            type="button"
            className={secondary}
            onClick={() => {
              setJoinFeedback("");
              setDetail("pair");
            }}
          >
            Pair / Connect
          </button>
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
            {!sendReceipt ? (
              <>
                <form className={panel + " space-y-6"} onSubmit={handleSendLectureSubmit}>
                  <div>
                    <h2 className="text-2xl font-bold">Send a Lecture</h2>
                    <p className={muted}>
                      Share a recorded lecture directly with a connected classmate over WebRTC.
                    </p>
                  </div>

                  <div>
                    <strong>Send to</strong>
                    <div
                      className={
                        row + " mt-2 rounded-xl border border-[var(--line)] px-4 py-2 " + tint
                      }
                    >
                      {connectedPeers.length > 0 ? (
                        <select
                          aria-label="Choose connected classmate"
                          className="bg-transparent font-semibold text-[var(--navy)] outline-none"
                          value={sendPeerId}
                          onChange={(e) => setSendPeerId(e.target.value)}
                        >
                          {connectedPeers.map((p) => (
                            <option key={p.peerId} value={p.peerId}>
                              {p.name} ({p.code}) · Connected
                            </option>
                          ))}
                        </select>
                      ) : (
                        <span className={muted}>No classmate connected yet</span>
                      )}
                      <button
                        type="button"
                        className={secondary}
                        onClick={() => {
                          setJoinFeedback("");
                          setDetail("pair");
                        }}
                      >
                        + Connect Device
                      </button>
                    </div>
                  </div>

                  <label className="block font-semibold">
                    Select Lecture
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
                    <legend className="font-semibold">Choose what to include</legend>
                    {[false, true].map((all) => (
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
                        <span>
                          <strong className="block">
                            {all ? "Full lecture" : "Lecture + raw transcript only"}
                          </strong>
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
                    ))}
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
                    <button type="button" className={secondary} onClick={() => setMode("request")}>
                      Cancel
                    </button>
                    <button
                      disabled={!sendPeer || !selectedSendLecture || isSending}
                      className={primary}
                    >
                      {isSending ? "Sending…" : `Send ${items.length} items`}
                    </button>
                  </div>
                </form>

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
                  <p className={muted + " my-4"}>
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
              </>
            ) : (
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
                    setSendNote("");
                  }}
                >
                  Send another lecture
                </button>
              </section>
            )}
          </div>

          <aside className={stack}>
            <Card
              title="Incoming Requests"
              extra={<span className={badge}>{incomingRequests.length}</span>}
            >
              {incomingRequests.length === 0 ? (
                <p className={muted}>
                  No incoming requests right now. Connected classmates can request any lecture from
                  your library.
                </p>
              ) : (
                <div className={stack}>
                  {incomingRequests.map((req) => {
                    const isActive = activeIncomingReqId === req.requestId;
                    return (
                      <div
                        key={req.requestId}
                        className={
                          "rounded-xl border p-4 transition " +
                          (isActive
                            ? "border-[var(--violet)] " + tint
                            : "border-[var(--line)] hover:border-[var(--violet)]")
                        }
                      >
                        <div className={row}>
                          <strong>
                            {req.fromName}
                            {req.nudged && (
                              <span className="ml-2 text-xs text-[var(--violet)]">· Nudged</span>
                            )}
                          </strong>
                          <small className={muted}>{formatShortTime(req.receivedAt)}</small>
                        </div>
                        <span className="mt-1 block font-semibold text-[var(--violet)]">
                          {req.lectureTitle}
                        </span>
                        {req.message && <span className={muted + " mt-1 block"}>“{req.message}”</span>}
                        <div className="mt-3 flex items-center gap-2">
                          <button
                            type="button"
                            className={link}
                            onClick={() => handleSelectIncomingRequest(req)}
                          >
                            Fill form to share
                          </button>
                          <span className={muted}>·</span>
                          <button
                            type="button"
                            className="text-xs font-semibold text-[var(--muted)] hover:text-red-600"
                            onClick={() => handleDeclineIncomingRequest(req)}
                          >
                            Decline
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </Card>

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
      ) : (
        <div className="mt-6 grid items-start gap-6 xl:grid-cols-[minmax(0,1.95fr)_minmax(0,1fr)] min-[960px]:grid-cols-[minmax(0,1.95fr)_minmax(0,1fr)]">
          <div className={stack}>
            {stage === "request" && (
              <form className={panel + " space-y-6"} onSubmit={handleRequestSubmit}>
                <div>
                  <h2 className="text-2xl font-bold">Request Lecture</h2>
                  <p className={muted}>
                    Ask a connected classmate in your Shared Space for a lecture.
                  </p>
                </div>
                <div>
                  <strong>Send request to</strong>
                  <div
                    className={
                      row + " mt-2 rounded-xl border border-[var(--line)] px-4 py-2 " + tint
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
                    className={field + " min-h-20 font-normal"}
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

            {stage === "received" && receivedTransfer && (
              <section className={panel + " space-y-7"}>
                <div>
                  <h2 className="text-2xl font-bold">Ready to catch up</h2>
                  <p className={muted}>
                    {receivedTransfer.fromName} shared {receivedTransfer.includedItems.length} items
                    with you via direct WebRTC P2P.
                  </p>
                </div>
                <div className={inset + " min-h-44"}>
                  <h3 className="text-xl font-bold">{receivedTransfer.lecture.title}</h3>
                  <p className={muted + " mt-2"}>
                    From {receivedTransfer.fromName} · Direct transfer complete
                  </p>
                  {receivedTransfer.note && (
                    <p className={muted + " mt-2 italic"}>“{receivedTransfer.note}”</p>
                  )}
                  <ul className="mt-5 font-semibold">
                    {receivedTransfer.includedItems.map((f) => (
                      <li key={f}>✓ &nbsp;{f}</li>
                    ))}
                  </ul>
                </div>
                <div>
                  <strong>Saved locally in My Library</strong>
                  <p className={muted}>
                    You can open and review this lecture anytime—even offline.
                  </p>
                </div>
                <div className={row + " pt-4"}>
                  <button
                    className={primary}
                    onClick={() => onOpenLecture(receivedTransfer.lecture.id)}
                  >
                    Open lecture
                  </button>
                  <button className={secondary} onClick={() => resetRequestFlow()}>
                    Back to Shared Space
                  </button>
                </div>
              </section>
            )}

            {statusNotice && (
              <p role="status" className={muted}>
                {statusNotice}
              </p>
            )}
          </div>

          <aside className={stack}>
            <Card
              title="In this Shared Space"
              extra={<span className={badge}>● {connectedPeers.length} online</span>}
            >
              <div className={stack}>
                {connectedPeers.length === 0 ? (
                  <div className="rounded-xl bg-[var(--lavender)] p-3.5 text-[var(--muted)]">
                    <strong>No devices paired yet</strong>
                    <p className="mt-1 text-xs">
                      Share your code <strong className="text-[var(--navy)]">{spaceCode}</strong> or
                      enter a classmate&apos;s code to connect directly.
                    </p>
                  </div>
                ) : (
                  connectedPeers.map((peer) => {
                    const isSelected = peer.peerId === selectedPeerId;
                    return (
                      <button
                        key={peer.peerId}
                        type="button"
                        aria-pressed={isSelected}
                        className={
                          "rounded-xl border p-3 text-left " +
                          (isSelected ? "border-[var(--violet)] " + tint : "border-[var(--line)]")
                        }
                        onClick={() => setSelectedPeerId(peer.peerId)}
                      >
                        <span className={row}>
                          <strong>
                            <span className="text-[var(--teal)]">●</span> {peer.name}
                          </strong>
                          {isSelected && <span className={link}>Selected</span>}
                        </span>
                        <span className={muted + " ml-4 block text-xs"}>
                          {peer.code} · {peer.lectures.length} lecture
                          {peer.lectures.length === 1 ? "" : "s"} · Direct P2P
                        </span>
                      </button>
                    );
                  })
                )}
                <button
                  type="button"
                  className={secondary + " border-dashed text-[var(--violet)]"}
                  onClick={() => {
                    setJoinFeedback("");
                    setDetail("pair");
                  }}
                >
                  + Pair Device / Show Space Code
                </button>
              </div>
            </Card>

            {stage === "received" && receivedTransfer && (
              <Card title="Transfer receipt" extra={<span className={badge}>✓ Verified P2P</span>}>
                <dl>
                  {[
                    ["Items saved", `${receivedTransfer.includedItems.length} items`],
                    ["Total size", formatBytes(receivedTransfer.totalBytes)],
                    ["Transfer time", `${(receivedTransfer.durationMs / 1000).toFixed(1)}s`],
                    ["Location", "My Library / Recordings"],
                  ].map(([k, v]) => (
                    <div
                      key={k}
                      className={row + " border-b border-[var(--line)] py-3 last:border-0"}
                    >
                      <dt className={muted}>{k}</dt>
                      <dd className="font-semibold">{v}</dd>
                    </div>
                  ))}
                </dl>
              </Card>
            )}

            {historyCard}
          </aside>
        </div>
      )}

      <dialog
        ref={dialog}
        onClose={() => setDetail(null)}
        aria-labelledby="shared-dialog-title"
        className={panel + " shared-space-dialog fixed inset-0 m-auto w-[min(92vw,34rem)]"}
      >
        {detail === "pair" ? (
          <div className="space-y-5">
            <div className="text-center">
              <h2 id="shared-dialog-title" className="dialog-title">
                Pair a classmate&apos;s device
              </h2>
              <p className="dialog-description">
                Share your code below, or enter your classmate&apos;s code to connect directly.
              </p>
            </div>

            <div className={inset + " flex flex-col items-center gap-2 py-5 text-center"}>
              <span className={badge}>YOUR PAIRING CODE</span>
              <strong className="text-3xl font-extrabold tracking-widest text-[var(--navy)]">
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
              <small className={muted}>Direct WebRTC P2P · No lecture data stored on servers</small>
            </div>

            <label className="block text-sm font-semibold">
              Your display name
              <input
                type="text"
                className={field + " font-normal"}
                value={peerName}
                onChange={(e) => setPeerName(savePeerName(e.target.value))}
                placeholder="e.g. Jyvhan"
              />
            </label>

            <form className="space-y-3 border-t border-[var(--line)] pt-4" onSubmit={handleConnectByCode}>
              <label className="block text-sm font-semibold">
                Connect using classmate&apos;s code
                <div className="mt-2 flex gap-2">
                  <input
                    type="text"
                    className="block w-full rounded-xl border border-[var(--line)] bg-[var(--surface)] px-4 py-2.5 text-sm uppercase tracking-wider text-[var(--navy)]"
                    placeholder="JOT-4826"
                    value={joinCodeInput}
                    onChange={(e) => setJoinCodeInput(e.target.value)}
                  />
                  <Button type="submit" disabled={joinBusy || !joinCodeInput.trim()}>
                    {joinBusy ? "Connecting…" : "Connect"}
                  </Button>
                </div>
              </label>
              {joinFeedback && <p className="text-xs font-medium text-red-600">{joinFeedback}</p>}
            </form>

            <div className="flex justify-end pt-2">
              <Button
                type="button"
                variant="secondary"
                onClick={() => dialog.current?.close()}
              >
                Done
              </Button>
            </div>
          </div>
        ) : detail === "send-preview" ? (
          <>
            <h2 id="shared-dialog-title" className="dialog-title">
              {selectedSendSummary?.title}
            </h2>
            <p className="dialog-description">{selectedSendSummary?.excerpt}</p>
            <Button
              autoFocus
              type="button"
              variant="secondary"
              className="mt-3.5"
              onClick={() => dialog.current?.close()}
            >
              Close
            </Button>
          </>
        ) : (
          <>
            <h2 id="shared-dialog-title" className="dialog-title">
              {receivedTransfer?.lecture.title || "Lecture Preview"}
            </h2>
            <p className="dialog-description">
              {receivedTransfer?.lecture.slides[0]?.transcript?.[0]?.text ||
                "Saved locally in My Library."}
            </p>
            <Button
              autoFocus
              type="button"
              variant="secondary"
              className="mt-3.5"
              onClick={() => dialog.current?.close()}
            >
              Close
            </Button>
          </>
        )}
      </dialog>
    </section>
  );
}
