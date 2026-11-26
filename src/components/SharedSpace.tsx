import { useEffect, useRef, useState, type ReactNode } from "react";

type Stage = "request" | "sent" | "review" | "received" | "canceled" | "declined";
type Props = { onLibrary: () => void; onReviewerChange: (reviewing: boolean) => void };

const titles: Record<Stage, string> = {
  request: "Request a lecture",
  sent: "Request sent",
  canceled: "Request canceled",
  declined: "Request declined",
  review: "Choose what to share",
  received: "Lecture received",
};

const defaultLecture = "Biology 101 — Cell division";
const defaultMessage = "I missed the last part of today’s lecture. Could you share it?";
const excerpt =
  "…during metaphase, chromosomes align along the equatorial plate before sister chromatids separate. Spindle fibres attach to each chromosome at the centromere, helping guide the chromatids toward opposite poles during anaphase. This separation ensures that each new cell receives a complete set of chromosomes. As the cell moves into telophase, new nuclear membranes begin to form around each set, and…";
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

export default function SharedSpace({ onLibrary, onReviewerChange }: Props) {
  const [stage, setStage] = useState<Stage>("request");
  const [selected, setSelected] = useState(true);
  const [lecture, setLecture] = useState(defaultLecture);
  const [message, setMessage] = useState(defaultMessage);
  const [full, setFull] = useState(false);
  const [online, setOnline] = useState(true);
  const [mitosisPending, setMitosisPending] = useState(true);
  const [nudged, setNudged] = useState(false);
  const [notice, setNotice] = useState("");
  const [detail, setDetail] = useState<"pair" | "preview" | "lecture" | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    onReviewerChange(stage === "review");
  }, [stage, onReviewerChange]);

  useEffect(() => {
    if (detail) dialog.current?.showModal();
  }, [detail]);

  const items = full ? files : files.slice(0, 2);
  const review = stage === "review";

  function reset(text = "") {
    setStage("request");
    setFull(false);
    setNudged(false);
    setOnline(true);
    setNotice(text);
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
      <p className="text-[11px] font-bold tracking-widest text-[var(--violet)]">
        YOUR LOCAL STUDY SPACE &nbsp;/&nbsp; SHARED SPACE
      </p>
      <h1 className="mt-2 text-3xl font-extrabold">{titles[stage]}</h1>
      <p className={muted + " mt-1"}>Biology 101 · Catch up together. Keep your notes private.</p>

      <div
        className={
          "relative my-6 flex min-h-28 items-center overflow-hidden rounded-xl border border-[var(--line)] px-5 pr-28 " +
          tint
        }
      >
        <div>
          <strong>Device to device. Never through a server.</strong>
          <p className={muted + " mt-2"}>
            No accounts · No cloud storage · No central server · You choose what leaves your device.
          </p>
        </div>
        <img
          src="/shared-space-jot.png"
          alt=""
          className="absolute right-4 w-24 mix-blend-multiply sm:right-10"
        />
      </div>

      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1.95fr)_minmax(0,1fr)] min-[960px]:grid-cols-[minmax(0,1.95fr)_minmax(0,1fr)]">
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
                <div className={row + " mt-2 rounded-xl border border-[var(--line)] px-4 py-2 " + tint}>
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
                <input
                  className={field + " font-normal"}
                  required
                  value={lecture}
                  onChange={e => setLecture(e.target.value)}
                />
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
              <p className={muted}>Keep JotDown open and both devices connected for the transfer.</p>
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
                  Student B chose not to share <strong className="text-[var(--navy)]">{lecture}</strong>. No files were transferred.
                </p>
              </div>
              <div className={inset}>
                <p className={muted}>
                  Your Shared Space stays private—you can ask another connected classmate or return to your space anytime.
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
                        {!all && <small className="block py-1 font-bold">PRIVACY-FIRST DEFAULT</small>}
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
                <blockquote className={panel + " italic " + muted}>{excerpt}</blockquote>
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
                extra={
                  <span className={badge}>{online ? "● Direct link active" : "Disconnected"}</span>
                }
              >
                <div className={row}>
                  <strong>Student B</strong>
                  <small>Request sent</small>
                </div>
                <div className={row}>
                  <span className={muted}>{online ? "Online · Local P2P" : "Offline"}</span>
                  <button className="underline" onClick={() => setOnline(!online)}>
                    {online ? "Simulate drop" : "Reconnect"}
                  </button>
                </div>
                <div className={stack + " mt-5 border-t border-[var(--line)] pt-4"}>
                  <button
                    className={secondary}
                    disabled={!online || nudged}
                    onClick={() => setNudged(true)}
                  >
                    {nudged ? "Nudge sent" : "Send a nudge"}
                  </button>
                  <button
                    className={secondary + " text-[var(--violet)] " + tint}
                    disabled={!online}
                    onClick={() => setStage("review")}
                  >
                    Switch to Student B’s view →
                  </button>
                </div>
              </Card>

              {mitosisPending && (
                <section className={inset}>
                  <h3 className="mb-3 font-bold">Other pending requests</h3>
                  <div className={panel + " " + row}>
                    <div>
                      <strong>{pendingTitle}</strong>
                      <p className={muted}>Waiting on Student B</p>
                    </div>
                    <button
                      type="button"
                      className={secondary}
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
        ) : (
          <>
            <h2 id="shared-dialog-title" className="mb-3 text-xl font-bold">
              {lecture}
            </h2>
            <p className={muted}>{excerpt}</p>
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