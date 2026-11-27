import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";

type Stage = "request" | "sent" | "review" | "received" | "canceled" | "declined";

export type LibraryLecture = {
  title: string;
  date?: string;
  duration?: string;
  course?: string;
  excerpt?: string;
};

type Props = {
  onLibrary: () => void;
  onReviewerChange: (reviewing: boolean) => void;
  libraryLectures?: LibraryLecture[];
  folders?: string[];
};

const defaultExcerpt =
  "…during metaphase, chromosomes align along the equatorial plate before sister chromatids separate. Spindle fibres attach to each chromosome at the centromere, helping guide the chromatids toward opposite poles during anaphase. This separation ensures that each new cell receives a complete set of chromosomes. As the cell moves into telophase, new nuclear membranes begin to form around each set, and…";

const incomingRequests = [
  {
    id: "req-1",
    student: "Student A",
    lecture: "IT 314 — Web Systems & Technologies",
    message: "I missed the last part of today’s lecture. Could you share it?",
    time: "2m ago",
  },
  {
    id: "req-2",
    student: "Student B",
    lecture: "IT 321 — Human-Computer Interaction",
    message: "Could I get the recording and transcript for today’s session?",
    time: "15m ago",
  },
];

const defaultMessage = "I missed the last part of today’s lecture. Could you share it?";
const files = ["Lecture recording", "Raw transcript", "Personal notes", "AI-polished notes"];

const panel = "rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5 sm:p-6";
const tint = "bg-[color-mix(in_srgb,var(--violet)_7%,var(--surface))]";
const inset = panel + " " + tint;
const muted = "text-sm leading-relaxed text-[var(--muted)]";
const row = "flex flex-wrap items-center justify-between gap-2";
const stack = "flex flex-col gap-4";
const secondary =
  "min-h-10 rounded-lg border border-[var(--line)] bg-[var(--surface)] px-5 py-2 text-sm font-semibold hover:border-[var(--violet)]";
const primary =
  "min-h-10 rounded-lg bg-[var(--violet)] px-8 py-2 text-sm font-semibold text-white shadow-md hover:bg-[var(--violet-dark)] disabled:opacity-50";
const link = "text-xs font-semibold text-[var(--violet)] hover:underline";
const field =
  "mt-2 block w-full rounded-xl border border-[var(--line)] bg-[var(--surface)] px-4 py-3 text-sm text-[var(--navy)]";
const badge =
  "rounded-full bg-[color-mix(in_srgb,var(--teal)_9%,white)] px-3 py-1 text-xs font-semibold text-[var(--teal)]";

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
  onLibrary,
  onReviewerChange,
  libraryLectures = [],
  folders = [],
}: Props) {
  const lectureOptions = useMemo<LibraryLecture[]>(() => {
    const list: LibraryLecture[] = [...libraryLectures];
    const existing = new Set(list.map(item => item.title));

    for (const folder of folders) {
      const name = folder.trim();
      if (name && !existing.has(name)) {
        list.push({
          title: name,
          date: "Saved locally",
          duration: "Folder",
          course: name,
          excerpt: `Preview for ${name}. Ready for direct device-to-device sharing.`,
        });
        existing.add(name);
      }
    }
    return list;
  }, [libraryLectures, folders]);

  const [mode, setMode] = useState<"request" | "send">("request");
  const [stage, setStage] = useState<Stage>("request");
  const [selected, setSelected] = useState(true);
  const [lecture, setLecture] = useState("");
  const [message, setMessage] = useState(defaultMessage);
  const [full, setFull] = useState(false);
  const [mitosisPending, setMitosisPending] = useState(true);
  const [nudged, setNudged] = useState(false);
  const [notice, setNotice] = useState("");
  const [detail, setDetail] = useState<"pair" | "preview" | "send-preview" | "lecture" | null>(
    null
  );

  // Send a Lecture state
  const [activeRequestId, setActiveRequestId] = useState<string | null>(null);
  const [sendRecipient, setSendRecipient] = useState<string>("Student B");
  const [sendLecture, setSendLecture] = useState("");
  const [sendNote, setSendNote] = useState("");
  const [sendDone, setSendDone] = useState(false);

  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    onReviewerChange(stage === "review");
  }, [stage, onReviewerChange]);

  useEffect(() => {
    if (detail) dialog.current?.showModal();
  }, [detail]);

  useEffect(() => {
    if (lectureOptions.length > 0) {
      if (!lecture || !lectureOptions.some(o => o.title === lecture)) {
        setLecture(lectureOptions[0].title);
      }
      if (!sendLecture || !lectureOptions.some(o => o.title === sendLecture)) {
        setSendLecture(lectureOptions[0].title);
      }
    }
  }, [lectureOptions, lecture, sendLecture]);

  const selectedSendInfo =
    lectureOptions.find(item => item.title === sendLecture) ?? lectureOptions[0];

  const items = full ? files : files.slice(0, 2);
  const review = stage === "review";

  function reset(text = "") {
    setStage("request");
    setFull(false);
    setNudged(false);
    setNotice(text);
  }

  function handleSelectIncomingRequest(req: (typeof incomingRequests)[number]) {
    setActiveRequestId(req.id);
    setSendRecipient(req.student);
    setSendLecture(req.lecture);
    setSendDone(false);
  }

  const pendingTitle = "Biology 101 — Mitosis";

  function cancelOtherRequest() {
    setMitosisPending(false);
    setNotice(`Canceled the request for ${pendingTitle}.`);
  }

  const history = (
    <Card
      title="Pending & Recent Requests"
      extra={
        <span className={badge}>
          {1 + Number(stage === "received" || review) + Number(mitosisPending && !review)}
        </span>
      }
    >
      <div className="flex flex-col gap-7">
        {(stage === "received" || review) && (
          <div>
            <strong>{lecture}</strong>
            <div className={row}>
              <small className={muted}>
                {review ? "From Student A · Awaiting your review" : "Received · Just now"}
              </small>
              {review && (
                <button
                  className={link}
                  onClick={() => document.getElementById("sharing-choice")?.focus()}
                >
                  Review
                </button>
              )}
            </div>
            {!review && (
              <button className={link} onClick={onLibrary}>
                Open in Library →
              </button>
            )}
          </div>
        )}
        {mitosisPending && !review && (
          <div>
            <strong>{pendingTitle}</strong>
            <div className={row}>
              <small className={muted}>Waiting on Student B · 2m ago</small>
              <button className={secondary} onClick={cancelOtherRequest}>
                Cancel
              </button>
            </div>
          </div>
        )}
        <div>
          <strong>{review ? pendingTitle : "Biology 101 — DNA Replication"}</strong>
          <div className="my-1 text-xs text-[var(--teal)]">Received · Nov 18</div>
          <button className={link} onClick={onLibrary}>
            Open in Library →
          </button>
        </div>
      </div>
    </Card>
  );

  return (
    <section aria-label="Shared Space" className="text-sm text-[var(--navy)]">
      <h1 className="text-3xl font-extrabold">Shared Space</h1>
      <p className={muted + " mt-1"}>Catch up together. Keep your notes private.</p>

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
            setSendDone(false);
          }}
          className={`inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-bold transition ${
            mode === "send"
              ? "bg-[var(--violet)] text-white shadow-sm"
              : "text-[var(--muted)] hover:text-[var(--navy)]"
          }`}
        >
          Send a Lecture
        </button>
      </div>

      {mode === "send" ? (
        <div className="mt-6 grid items-start gap-6 xl:grid-cols-[minmax(0,1.95fr)_minmax(0,1fr)] min-[960px]:grid-cols-[minmax(0,1.95fr)_minmax(0,1fr)]">
          <div className={stack}>
            {!sendDone ? (
              <>
                <form
                  className={panel + " space-y-6"}
                  onSubmit={e => {
                    e.preventDefault();
                    if (sendRecipient && sendLecture.trim()) {
                      setSendDone(true);
                    }
                  }}
                >
                  <div>
                    <h2 className="text-2xl font-bold">Send a Lecture</h2>
                    <p className={muted}>
                      Share a recorded lecture directly with a classmate in your Shared Space.
                    </p>
                  </div>

                  <div>
                    <strong>Send to</strong>
                    <div
                      className={
                        row + " mt-2 rounded-xl border border-[var(--line)] px-4 py-2 " + tint
                      }
                    >
                      <strong>
                        {sendRecipient ? `${sendRecipient} · Connected` : "Choose a classmate"}
                      </strong>
                      <button
                        type="button"
                        className={secondary}
                        onClick={() => {
                          if (sendRecipient) {
                            setSendRecipient("");
                            setActiveRequestId(null);
                          } else {
                            setSendRecipient("Student B");
                          }
                        }}
                      >
                        {sendRecipient ? "Clear" : "Select Student B"}
                      </button>
                    </div>
                  </div>

                  <label className="block font-semibold">
                    Select Lecture
                    <select
                      className={field + " font-normal"}
                      value={sendLecture}
                      onChange={e => setSendLecture(e.target.value)}
                    >
                      {lectureOptions.length === 0 ? (
                        <option value="">No lectures or folders in your library yet</option>
                      ) : (
                        lectureOptions.map(item => (
                          <option key={item.title} value={item.title}>
                            {item.title}
                          </option>
                        ))
                      )}
                    </select>
                  </label>

                  <fieldset className={stack}>
                    <legend className="font-semibold">Choose what to include</legend>
                    {[false, true].map(all => (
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
                          <span className={muted}>
                            {all
                              ? "Includes recording, raw transcript, personal notes, and AI-polished notes."
                              : "Share the recording and original transcript. Keep personal notes on this device."}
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
                      onChange={e => setSendNote(e.target.value)}
                    />
                  </label>

                  <div className={row}>
                    <button type="button" className={secondary} onClick={() => setMode("request")}>
                      Cancel
                    </button>
                    <button disabled={!sendRecipient || !sendLecture.trim()} className={primary}>
                      Send {items.length} items
                    </button>
                  </div>
                </form>

                {/* Interactive Verify Lecture Preview */}
                <section className={inset}>
                  <div className={row}>
                    <h3 className="text-lg font-bold">Verify lecture</h3>
                    <button
                      type="button"
                      className={link}
                      disabled={!sendLecture}
                      onClick={() => setDetail("send-preview")}
                    >
                      Preview
                    </button>
                  </div>
                  <p className={muted + " my-4"}>
                    {selectedSendInfo
                      ? [
                          selectedSendInfo.date ?? "Saved locally",
                          selectedSendInfo.duration ?? "Lecture",
                          selectedSendInfo.course ?? selectedSendInfo.title,
                        ].join(" · ")
                      : "Select a lecture from your library to preview"}
                  </p>
                  <blockquote className={panel + " italic " + muted}>
                    {selectedSendInfo?.excerpt
                      ? `“${selectedSendInfo.excerpt}”`
                      : "No lecture selected yet."}
                  </blockquote>
                </section>
              </>
            ) : (
              <section className={panel + " space-y-6"}>
                <div>
                  <h2 className="text-2xl font-bold">Lecture sent to {sendRecipient}</h2>
                  <p className={muted}>Direct peer-to-peer transfer complete.</p>
                </div>
                <div className={inset}>
                  <h3 className="text-lg font-bold">{sendLecture}</h3>
                  {sendNote && <p className={muted + " mt-2"}>“{sendNote}”</p>}
                  <ul className="mt-4 font-semibold">
                    {items.map(f => (
                      <li key={f}>✓ &nbsp;{f}</li>
                    ))}
                  </ul>
                </div>
                <button
                  type="button"
                  className={primary}
                  onClick={() => {
                    setSendDone(false);
                    setSendNote("");
                  }}
                >
                  Send another lecture
                </button>
              </section>
            )}
          </div>

          {/* Incoming Requests container */}
          <aside className={stack}>
            <Card
              title="Incoming Requests"
              extra={<span className={badge}>{incomingRequests.length}</span>}
            >
              <p className={muted + " mb-4"}>
                Click a request to auto-fill the form. You can still choose what to include.
              </p>
              <div className={stack}>
                {incomingRequests.map(req => {
                  const isActive = activeRequestId === req.id;
                  return (
                    <button
                      key={req.id}
                      type="button"
                      aria-pressed={isActive}
                      onClick={() => handleSelectIncomingRequest(req)}
                      className={
                        "rounded-xl border p-4 text-left transition " +
                        (isActive
                          ? "border-[var(--violet)] " + tint
                          : "border-[var(--line)] hover:border-[var(--violet)]")
                      }
                    >
                      <span className={row}>
                        <strong>{req.student}</strong>
                        <small className={muted}>{req.time}</small>
                      </span>
                      <span className="mt-1 block font-semibold text-[var(--violet)]">
                        {req.lecture}
                      </span>
                      <span className={muted + " mt-1 block"}>“{req.message}”</span>
                    </button>
                  );
                })}
              </div>
            </Card>
          </aside>
        </div>
      ) : (
        <div className="mt-6 grid items-start gap-6 xl:grid-cols-[minmax(0,1.95fr)_minmax(0,1fr)] min-[960px]:grid-cols-[minmax(0,1.95fr)_minmax(0,1fr)]">
          <div className={stack}>
            {stage === "request" && (
              <form
                className={panel + " space-y-6"}
                onSubmit={e => {
                  e.preventDefault();
                  if (selected && lecture.trim()) {
                    setLecture(lecture.trim());
                    setStage("sent");
                    setNotice("");
                  }
                }}
              >
                <div>
                  <h2 className="text-2xl font-bold">Request Lecture</h2>
                  <p className={muted}>Ask a classmate in your Shared Space for a lecture.</p>
                </div>
                <div>
                  <strong>Send request to</strong>
                  <div
                    className={
                      row + " mt-2 rounded-xl border border-[var(--line)] px-4 py-2 " + tint
                    }
                  >
                    <strong>{selected ? "Student B · Connected" : "Choose a classmate"}</strong>
                    <button
                      type="button"
                      className={secondary}
                      onClick={() => setSelected(!selected)}
                    >
                      {selected ? "Clear" : "Select Student B"}
                    </button>
                  </div>
                </div>
                <label className="block font-semibold">
                  Lecture
                  <select
                    className={field + " font-normal"}
                    required
                    value={lecture}
                    onChange={e => setLecture(e.target.value)}
                  >
                    {lectureOptions.length === 0 ? (
                      <option value="">No lectures or folders in your library yet</option>
                    ) : (
                      lectureOptions.map(item => (
                        <option key={item.title} value={item.title}>
                          {item.title}
                        </option>
                      ))
                    )}
                  </select>
                </label>
                <label className="block font-semibold">
                  Message (optional)
                  <textarea
                    className={field + " min-h-20 font-normal"}
                    value={message}
                    onChange={e => setMessage(e.target.value)}
                  />
                </label>
                <p className={muted}>Student B will decide which parts to share with you.</p>
                <div className={row}>
                  <button type="button" className={secondary} onClick={onLibrary}>
                    Cancel
                  </button>
                  <button disabled={!selected || !lecture.trim()} className={primary}>
                    Send request
                  </button>
                </div>
              </form>
            )}

            {stage === "sent" && (
              <section className={panel + " space-y-6"}>
                <div>
                  <h2 className="text-2xl font-bold">Request sent to Student B</h2>
                  <strong>Waiting for their approval</strong>
                </div>
                <div className={inset}>
                  <h3 className="text-lg font-bold">{lecture}</h3>
                  {message && <p className={muted + " mt-2"}>“{message}”</p>}
                </div>
                <ol className="list-inside list-decimal space-y-5 font-semibold">
                  <li>Request delivered</li>
                  <li>Student B chooses what to share</li>
                  <li className={muted}>Receive a copy directly on your device</li>
                </ol>
                <p className={muted}>
                  Keep JotDown open and both devices connected for the transfer.
                </p>
                <div className={row + " pt-5"}>
                  <button className={primary} onClick={() => reset()}>
                    Back to Shared Space
                  </button>
                  <button
                    className={secondary}
                    type="button"
                    onClick={() => {
                      setStage("canceled");
                      setNotice("");
                    }}
                  >
                    Cancel request
                  </button>
                </div>
              </section>
            )}

            {stage === "canceled" && (
              <section className={panel + " space-y-5"}>
                <div role="status">
                  <h2 className="text-2xl font-bold">Request to Student B canceled</h2>
                  <p className={muted + " mt-2"}>You withdrew your request for {lecture}.</p>
                </div>
                <button type="button" className={primary} onClick={() => reset()}>
                  Back to Shared Space
                </button>
              </section>
            )}

            {stage === "declined" && (
              <section className={panel + " space-y-5"}>
                <div role="status">
                  <h2 className="text-2xl font-bold">Request declined</h2>
                  <p className={muted + " mt-2"}>
                    Student B chose not to share{" "}
                    <strong className="text-[var(--navy)]">{lecture}</strong>. No files were
                    transferred.
                  </p>
                </div>
                <div className={inset}>
                  <p className={muted}>
                    Your Shared Space stays private—you can ask another connected classmate or
                    return to your space anytime.
                  </p>
                </div>
                <button type="button" className={primary} onClick={() => reset()}>
                  Back to Shared Space
                </button>
              </section>
            )}

            {review && (
              <>
                <section className={panel + " space-y-5"}>
                  <div>
                    <h2 className="text-2xl font-bold">Student A requested your lecture</h2>
                    <h3 className="mt-2 font-bold">{lecture}</h3>
                    {message && <p className={muted}>“{message}”</p>}
                  </div>
                  <fieldset className={stack}>
                    <legend className="sr-only">Choose what to share</legend>
                    {[false, true].map(all => (
                      <label
                        key={String(all)}
                        className={
                          "flex cursor-pointer items-start gap-4 rounded-xl border p-5 " +
                          (all === full ? "border-[var(--violet)] " + tint : "border-[var(--line)]")
                        }
                      >
                        <input
                          id={!all ? "sharing-choice" : undefined}
                          type="radio"
                          name="share-scope"
                          className="mt-1 accent-[var(--violet)]"
                          checked={all === full}
                          onChange={() => setFull(all)}
                        />
                        <span>
                          <strong className="block text-lg">
                            {all ? "Full lecture" : "Lecture + raw transcript only"}
                          </strong>
                          {!all && (
                            <small className="block py-1 font-bold">PRIVACY-FIRST DEFAULT</small>
                          )}
                          <span className={muted}>
                            {all ? (
                              "Includes recording, raw transcript, personal notes, and AI-polished notes."
                            ) : (
                              <>
                                Share the recording and original transcript.
                                <br />
                                Keep personal notes and AI-polished notes on this device.
                              </>
                            )}
                          </span>
                        </span>
                      </label>
                    ))}
                  </fieldset>
                  <p className={muted}>Only this lecture is shared. Your library stays private.</p>
                  <div className={row + " pt-4"}>
                    <button
                      type="button"
                      className={secondary}
                      onClick={() => {
                        setStage("declined");
                        setNotice("");
                      }}
                    >
                      Decline
                    </button>
                    <button
                      className={primary}
                      onClick={() => {
                        setStage("received");
                        setNotice("");
                      }}
                    >
                      Share {items.length} items
                    </button>
                  </div>
                </section>

                <section className={inset}>
                  <div className={row}>
                    <h3 className="text-lg font-bold">Verify lecture</h3>
                    <button className={link} onClick={() => setDetail("preview")}>
                      Preview
                    </button>
                  </div>
                  <p className={muted + " my-4"}>Nov 24, 2026 · 48 min · Biology 101</p>
                  <blockquote className={panel + " italic " + muted}>{defaultExcerpt}</blockquote>
                </section>
              </>
            )}

            {stage === "received" && (
              <section className={panel + " space-y-7"}>
                <div>
                  <h2 className="text-2xl font-bold">Ready to catch up</h2>
                  <p className={muted}>Student B shared {items.length} items with you.</p>
                </div>
                <div className={inset + " min-h-52"}>
                  <h3 className="text-xl font-bold">{lecture}</h3>
                  <p className={muted + " mt-2"}>From Student B · Direct transfer complete</p>
                  <ul className="mt-6 font-semibold">
                    {items.map(f => (
                      <li key={f}>✓ &nbsp;{f}</li>
                    ))}
                  </ul>
                </div>
                <div>
                  <strong>Saved locally in My Library</strong>
                  <p className={muted}>You can open this lecture without an internet connection.</p>
                </div>
                <div className={row + " pt-5"}>
                  <button className={primary} onClick={() => setDetail("lecture")}>
                    Open lecture
                  </button>
                  <button className={secondary} onClick={() => reset()}>
                    Back to Shared Space
                  </button>
                </div>
              </section>
            )}

            <p role="status" className={muted}>
              {notice}
            </p>
          </div>

          <aside className={stack}>
            {stage === "request" && (
              <Card title="In this Shared Space" extra={<span className={badge}>● 1 online</span>}>
                <div className={stack}>
                  <button
                    aria-pressed={selected}
                    className={
                      "rounded-xl border p-3 text-left " +
                      (selected ? "border-[var(--violet)] " + tint : "border-[var(--line)]")
                    }
                    onClick={() => setSelected(true)}
                  >
                    <span className={row}>
                      <strong>
                        <span className="text-[var(--teal)]">●</span> Student B
                      </strong>
                      {selected && <span className={link}>Selected</span>}
                    </span>
                    <span className={muted + " ml-6"}>Connected · Direct transfer</span>
                  </button>
                  <div className="rounded-xl bg-[var(--lavender)] p-3 text-[var(--muted)]">
                    <strong>● Student C</strong>
                    <p className="ml-6">Not connected</p>
                  </div>
                  <button
                    className={secondary + " border-dashed text-[var(--violet)]"}
                    onClick={() => setDetail("pair")}
                  >
                    + Pair Device / Show Space Code
                  </button>
                </div>
              </Card>
            )}

            {stage === "sent" && (
              <>
                <Card
                  title="Live Connection"
                  extra={<span className={badge}>● Direct link active</span>}
                >
                  <div className={row}>
                    <strong>Student B</strong>
                    <small>Request sent</small>
                  </div>
                  <div className={row}>
                    <span className={muted}>Online · Local P2P</span>
                    <button type="button" className={link} onClick={() => setStage("review")}>
                      Switch to Student B’s view →
                    </button>
                  </div>
                  <div className={stack + " mt-5 border-t border-[var(--line)] pt-4"}>
                    <button
                      type="button"
                      className={secondary}
                      disabled={nudged}
                      onClick={() => setNudged(true)}
                    >
                      {nudged ? "Nudge sent" : "Send a nudge"}
                    </button>
                  </div>
                </Card>

                {mitosisPending && (
                  <section className={inset}>
                    <div className={row + " mb-4"}>
                      <h3 className="text-base font-bold">Other pending requests</h3>
                      <span className="flex h-6 w-6 items-center justify-center rounded-full border border-[var(--line)] bg-[var(--surface)] text-xs font-bold text-[var(--violet)]">
                        1
                      </span>
                    </div>
                    <div
                      className={
                        row +
                        " rounded-xl border border-[var(--line)] bg-[var(--surface)] px-4 py-3.5"
                      }
                    >
                      <div>
                        <strong>{pendingTitle}</strong>
                        <p className={muted}>Waiting on Student B</p>
                      </div>
                      <button
                        type="button"
                        className="text-sm font-semibold text-[var(--muted)] transition hover:text-[var(--navy)]"
                        aria-label={`Cancel request for ${pendingTitle}`}
                        onClick={cancelOtherRequest}
                      >
                        Cancel
                      </button>
                    </div>
                  </section>
                )}
              </>
            )}

            {review && (
              <Card title="Sharing with Student A">
                <small>WILL BE SENT</small>
                {items.map((f, i) => (
                  <div key={f} className={row + " mt-2"}>
                    <span className="text-[var(--violet)]">✓ {f}</span>
                    <small>
                      {
                        [
                          "48 min · 32.4 MB",
                          "4,120 words · 0.2 MB",
                          "640 words · 0.1 MB",
                          "510 words · 0.1 MB",
                        ][i]
                      }
                    </small>
                  </div>
                ))}
                <div className="my-6">
                  <small>STAYS ON YOUR DEVICE</small>
                  {(full ? ["Other lectures and files"] : files.slice(2)).map(f => (
                    <p key={f} className={muted}>
                      — {f}
                    </p>
                  ))}
                </div>
                <div className={row + " border-t border-[var(--line)] pt-3"}>
                  <span>{full ? "Full lecture size" : "Recording + transcript size"}</span>
                  <strong>{full ? "~32.8 MB" : "~32.6 MB"}</strong>
                </div>
                <small className={muted}>No other lectures or files are included.</small>
              </Card>
            )}

            {stage === "received" && (
              <Card title="Transfer receipt" extra={<span className={badge}>✓ Verified P2P</span>}>
                <dl>
                  {[
                    ["Items saved", items.length + " files"],
                    ["Total size", full ? "~32.8 MB" : "~32.6 MB"],
                    ["Transfer speed", "Completed in 4s"],
                    ["Location", "My Library / Biology 101"],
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

            {stage !== "sent" && history}

            {(review || stage === "received") && (
              <Card title="Recent lectures in your library">
                <p className={muted}>Biology 101 · Saved on this device</p>
                {["Cell division", "DNA Replication", "Introduction to genetics"].map((name, i) => (
                  <div key={name} className="mt-3">
                    <div className={row}>
                      <strong>{name}</strong>
                      <small>Nov {[20, 18, 14][i]}</small>
                    </div>
                    <button className={link} onClick={onLibrary}>
                      Open in Library →
                    </button>
                  </div>
                ))}
              </Card>
            )}
          </aside>
        </div>
      )}

      <dialog
        ref={dialog}
        onClose={() => setDetail(null)}
        aria-labelledby="shared-dialog-title"
        className={panel + " fixed inset-0 m-auto w-[min(90vw,32rem)] backdrop:bg-black/40"}
      >
        {detail === "pair" ? (
          <div className="space-y-5 text-center">
            <div>
              <h2 id="shared-dialog-title" className="text-xl font-bold">
                Pair a classmate’s device
              </h2>
              <p className={muted + " mt-1"}>
                Ask your classmate to enter this code in their Shared Space.
              </p>
            </div>

            <div className={inset + " flex flex-col items-center gap-3 py-6"}>
              <span className={badge}>PAIRING CODE</span>
              <strong className="text-3xl font-extrabold tracking-widest text-[var(--navy)]">
                BIO 4826
              </strong>
              <small className={muted}>Direct local connection · Expires when closed</small>
            </div>

            <div className="flex justify-center">
              <button
                autoFocus
                type="button"
                className={primary}
                onClick={() => dialog.current?.close()}
              >
                Done
              </button>
            </div>
          </div>
        ) : detail === "send-preview" ? (
          <>
            <h2 id="shared-dialog-title" className="mb-3 text-xl font-bold">
              {sendLecture}
            </h2>
            <p className={muted}>{selectedSendInfo?.excerpt ?? defaultExcerpt}</p>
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
              {lecture}
            </h2>
            <p className={muted}>{defaultExcerpt}</p>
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