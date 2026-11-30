import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Headphones, Settings, X, Play, Pause, SkipBack, SkipForward, RotateCcw, RotateCw, Mic, Volume2 } from "lucide-react";
import { getSlideQuickNotes, type Lecture } from "../data";
import { getSlideAudio } from "../db/jotdownDb";
import { isPlaceholderPolished } from "../pages/lectureExport";
import JotMascot from "./JotMascot";
import "./listen-mode.css";

type Source = "personal" | "polished";
const names = { personal: "My Notes", polished: "AI-polished notes" };

function plain(html: string) {
  const template = document.createElement("template");
  template.innerHTML = html.replace(/<br\s*\/?>|<\/(?:p|div|li|h[1-6])>/gi, "\n");
  return (template.content.textContent || "").trim();
}

function sectionsFor(lecture: Lecture, source: Source) {
  return lecture.slides.flatMap(slide => {
    const text = source === "personal"
      ? [plain(slide.personal || ""), ...getSlideQuickNotes(slide).map(note => note.text)].filter(Boolean).join("\n")
      : isPlaceholderPolished(slide.polished || "") ? "" : plain(slide.polished);
    const chunks = text.match(/\S(?:[^\n]{0,179}(?=\s|$)|[^\n]{0,179})/g)?.map(s => s.trim()).filter(Boolean) || [];
    if (chunks.length > 1 && chunks[0] === slide.title) chunks.shift();
    return chunks.length ? [{ slide, chunks }] : [];
  });
}

function seconds(text: string) {
  return Math.max(1, text.trim().split(/\s+/).length / 2.5);
}
function clock(value: number) {
  const n = Math.floor(value);
  return `${Math.floor(n / 60)}:${String(n % 60).padStart(2, "0")}`;
}

export default function ListenMode({ lecture, slideId }: { lecture: Lecture; slideId?: string }) {
  const [open, setOpen] = useState(false);
  return <>
    <button type="button" className="listen-launch" onClick={() => setOpen(true)} aria-haspopup="dialog">
      <Headphones size={15} /> Listen Mode
    </button>
    {open && createPortal(<Player lecture={lecture} slideId={slideId} close={() => setOpen(false)} />, document.body)}
  </>;
}

function Player({ lecture, slideId, close }: { lecture: Lecture; slideId?: string; close: () => void }) {
  const sets = useMemo(() => ({ personal: sectionsFor(lecture, "personal"), polished: sectionsFor(lecture, "polished") }), [lecture]);
  const [source, setSource] = useState<Source>(sets.polished.length ? "polished" : "personal");
  const sections = sets[source];
  const [position, setPosition] = useState(() => ({ section: Math.max(0, sections.findIndex(item => item.slide.id === slideId)), chunk: 0 }));
  const section = sections[position.section];
  const [playing, setPlaying] = useState(false);
  const [settings, setSettings] = useState(false);
  const [rate, setRate] = useState(1);
  const [volume, setVolume] = useState(0.75);
  const [spokenChar, setSpokenChar] = useState(0);
  const [original, setOriginal] = useState(false);
  const timeline = useMemo(() => {
    let end = 0;
    return sections.flatMap((item, i) => item.chunks.map((text, j) => {
      const start = end;
      end += seconds(text) / rate;
      return { section: i, chunk: j, start, end, text };
    }));
  }, [sections, rate]);
  const passage = timeline.find(t => t.section === position.section && t.chunk === position.chunk);
  const duration = timeline[timeline.length - 1]?.end || 0;
  const elapsed = passage ? passage.start + (passage.end - passage.start) * spokenChar / passage.text.length : 0;
  const [voice, setVoice] = useState("");
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [loop, setLoop] = useState(false);
  const loopRef = useRef(loop);
  const [scroll, setScroll] = useState(true);
  const [error, setError] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const current = useRef<HTMLButtonElement>(null);
  const settingsBox = useRef<HTMLElement>(null);
  const gear = useRef<HTMLButtonElement>(null);
  const offset = useRef(0);
  const synth = window.speechSynthesis;
  const [audioUrl, setAudioUrl] = useState("");
  const audio = useRef<HTMLAudioElement>(null);
  useEffect(() => { loopRef.current = loop; }, [loop]);
  useEffect(() => {
    const d = dialog.current!;
    d.showModal();
    return () => d.close();
  }, []);
  useEffect(() => {
    if (!synth) return;
    const load = () => setVoices(synth.getVoices());
    load();
    synth.addEventListener("voiceschanged", load);
    return () => synth.removeEventListener("voiceschanged", load);
  }, [synth]);
  useEffect(() => {
    let active = true;
    let url = "";
    setAudioUrl("");
    if (section) void getSlideAudio(section.slide.id).then(record => {
      if (active && record?.chunks.length) {
        url = URL.createObjectURL(new Blob(record.chunks, { type: record.mimeType }));
        setAudioUrl(url);
      }
    }).catch(() => {});
    return () => { active = false; if (url) URL.revokeObjectURL(url); };
  }, [section]);
  useEffect(() => {
    if (scroll) current.current?.scrollIntoView({ block: "nearest" });
  }, [position, source, scroll]);
  useEffect(() => {
    if (!settings) return;
    const outside = (event: PointerEvent) => {
      if (!gear.current?.contains(event.target as Node) && !settingsBox.current?.contains(event.target as Node)) setSettings(false);
    };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [settings]);
  useEffect(() => {
    if (!playing || !section || !synth) return;
    const start = offset.current;
    const utterance = new SpeechSynthesisUtterance(section.chunks[position.chunk].slice(start));
    utterance.rate = rate;
    utterance.volume = volume;
    utterance.voice = synth.getVoices().find(v => v.voiceURI === voice) || null;
    let active = true;
    utterance.onboundary = e => { if (active) { offset.current = start + e.charIndex; setSpokenChar(offset.current); } };
    utterance.onend = () => {
      if (!active) return;
      offset.current = 0;
      setSpokenChar(0);
      if (position.chunk + 1 < section.chunks.length) setPosition({ ...position, chunk: position.chunk + 1 });
      else if (loopRef.current) setPosition({ ...position, chunk: 0 });
      else if (position.section + 1 < sections.length) setPosition({ section: position.section + 1, chunk: 0 });
      else { setPlaying(false); setPosition({ section: 0, chunk: 0 }); }
    };
    utterance.onerror = () => {
      if (!active) return;
      setPlaying(false);
      setError("Narration could not play. Choose another voice in Playback settings or check your device’s speech voices.");
    };
    synth.speak(utterance);
    return () => { active = false; synth.cancel(); };
  }, [playing, position, section, sections, synth, rate, volume, voice]);
  function jump(sectionIndex: number, chunk = 0) {
    offset.current = 0;
    setSpokenChar(0);
    setPosition({ section: sectionIndex, chunk });
  }
  function seek(target: number) {
    const t = timeline.find(item => item.end > target) || timeline[timeline.length - 1];
    if (!t) return;
    const fraction = Math.max(0, Math.min(1, (target - t.start) / (t.end - t.start)));
    const index = Math.min(t.text.length - 1, Math.floor(t.text.length * fraction));
    const word = t.text.lastIndexOf(" ", Math.max(0, index - 1)) + 1;
    offset.current = word;
    setSpokenChar(word);
    setPosition({ section: t.section, chunk: t.chunk });
  }
  return <dialog ref={dialog} className="listen-dialog" aria-label="Listen Mode" onCancel={e => {
    e.preventDefault();
    if (settings) { setSettings(false); gear.current?.focus(); } else close();
  }}>
    <div className="listen-layout">
      <section className="listen-read"><h3>Read along</h3><p className="listen-sub">Choose which notes you want to hear.</p>
        <div className="listen-sources">{(["personal", "polished"] as const).map(s =>
          <button key={s} aria-pressed={s === source} onClick={() => {
            if (s === source) return;
            audio.current?.pause(); setPlaying(false); setError(""); setSource(s); jump(0);
          }}>{names[s]} <small title="Estimated reading time">{clock(sets[s].reduce((sum, item) => sum + item.chunks.reduce((total, text) => total + seconds(text), 0), 0) / rate)}</small></button>)}</div>
        {section ? <>
          <div className="listen-line"><strong>Now reading · Section {position.section + 1} of {sections.length}</strong>
            <label>Auto-scroll <input type="checkbox" checked={scroll} onChange={e => setScroll(e.target.checked)} /></label></div>
          <div className="listen-text">{sections.map((item, i) => <section key={item.slide.id}>
            {i > 0 && <h4>{item.slide.title}</h4>}
            {item.chunks.map((chunk, j) => {
              const selected = i === position.section && j === position.chunk;
              return <button key={j} ref={selected ? current : undefined} aria-current={selected || undefined} onClick={() => jump(i,j)}>{chunk}</button>;
            })}
          </section>)}</div>
          <nav className="listen-jump" aria-label="Jump to section"><strong>Jump to section</strong>
            <div>{sections.map((item,i) => <button key={item.slide.id} aria-current={i === position.section || undefined} onClick={() => jump(i)} title={item.slide.title}>{i+1}. {item.slide.title}</button>)}</div>
          </nav>
        </> : <p className="listen-sub">This lecture has no {source === "personal" ? "personal" : "AI-polished"} notes to read.</p>}
      </section>
      <div className="listen-rail"><section className="listen-player" aria-label="Lecture player">
        <button className="listen-close" aria-label="Close Listen Mode" onClick={close}><X size={16} /></button>
        <JotMascot mood={playing ? "listening" : "idle"} />
        <h3>{playing ? "Playing your" : "Listen to your"} {source === "personal" ? "notes" : "AI-polished notes"}</h3>
        <p className="listen-sub">{section ? `${section.slide.title} · Section ${position.section + 1} of ${sections.length}` : lecture.title}</p>
        <input type="range" className="listen-track" aria-label="Estimated reading position" min="0" max={duration || 1} step=".1" disabled={!section} value={elapsed} onChange={e => seek(Number(e.target.value))} />
        <div className="listen-times" title="Estimated narration times"><span>{clock(elapsed)}</span><span>{clock(duration)}</span></div>
        <div className="listen-controls">
          <button aria-label="Previous section" disabled={position.section === 0} onClick={() => jump(position.section - 1)}><SkipBack size={15} /></button>
          <button className="listen-play" aria-label={playing ? "Pause narration" : "Play narration"} disabled={!section || !synth} onClick={() => {
            audio.current?.pause(); setError(""); setPlaying(!playing);
          }}><i>{playing ? <Pause size={20} /> : <Play size={20} />}</i><small>{playing ? "Pause" : "Play"}</small></button>
          <button aria-label="Next section" disabled={position.section + 1 >= sections.length} onClick={() => jump(position.section + 1)}><SkipForward size={15} /></button>
        </div>
        <div className="listen-seek">
          <button aria-label="Back 15 seconds" disabled={!section} onClick={() => seek(elapsed-15)}><i><RotateCcw size={17} /></i><small>−15 sec</small></button>
          <button aria-label="Forward 15 seconds" disabled={!section} onClick={() => seek(elapsed+15)}><i><RotateCw size={17} /></i><small>+15 sec</small></button>
        </div>
        {!synth && <p role="status">Speech playback is unavailable in this browser.</p>}
        {error && <p role="status">{error}</p>}
        {audioUrl && (
          <button className="listen-original-toggle" aria-expanded={original} onClick={() => setOriginal(!original)}><Mic size={14} /> Original audio</button>
        )}
        {audioUrl && original && <audio controls ref={audio} src={audioUrl} onPlay={() => setPlaying(false)} />}
        <div className="listen-tools">
          <label><input type="checkbox" checked={loop} onChange={e => setLoop(e.target.checked)} /> Loop section</label>
          <button ref={gear} aria-label="Playback settings" title="Playback settings" aria-expanded={settings} onClick={() => setSettings(!settings)}><Settings size={16} /> Playback settings</button></div>
      </section>
      {settings && <section className="listen-options" ref={settingsBox}><h3>Playback settings</h3>
        <fieldset><legend>Speed</legend><div>{[1,1.25,1.5,2].map(n => <button key={n} aria-pressed={rate === n} onClick={() => setRate(n)}>{n}×</button>)}</div></fieldset>
        <label>Voice<select value={voice} onChange={e => setVoice(e.target.value)}><option value="">System voice</option>
          {voices.map(v => <option key={v.voiceURI} value={v.voiceURI}>{v.name} ({v.lang})</option>)}</select></label>
        <label>Volume <b>{Math.round(volume * 100)}%</b><span><Volume2 size={16} /><input type="range" min="0" max="1" step=".01" value={volume} onChange={e => setVolume(Number(e.target.value))} /></span></label>
      </section>}</div>
    </div>
  </dialog>;
}
