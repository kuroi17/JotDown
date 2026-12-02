import { useEffect, useMemo, useRef, useState } from "react";
import { Settings, Play, Pause, Mic, Volume2 } from "lucide-react";
import type { Lecture, Slide } from "../data";
import { getSlideAudio } from "../db/jotdownDb";
import { isPlaceholderPolished } from "../pages/lectureExport";
import "./listen-mode.css";

const names = { raw: "Raw Transcript", polished: "AI-polished notes" };
type Source = keyof typeof names;
type Section = { slide: Slide; cues: { text: string; time?: string }[] };

const voiceLanguages = [
  { label: "English", matches: /^en(?:[-_]|$)/i },
  { label: "Filipino/Tagalog", matches: /^(?:fil|tl)(?:[-_]|$)/i },
];

function plain(html: string) {
  const template = document.createElement("template");
  template.innerHTML = html.replace(/<br\s*\/?>|<\/(?:p|div|li|h[1-6])>/gi, "\n");
  return (template.content.textContent || "").trim();
}

function sectionsFor(lecture: Lecture, source: Source) {
  return lecture.slides.flatMap<Section>(slide => {
    if (source === "raw") {
      const cues = slide.transcript.flatMap(segment => {
        const text = (segment.correctedText || segment.text).trim();
        return text ? [{ text, time: segment.time }] : [];
      });
      return cues.length ? [{ slide, cues }] : [];
    }
    const text = isPlaceholderPolished(slide.polished || "") ? "" : plain(slide.polished);
    const chunks = text.match(/\S(?:[^\n]{0,179}(?=\s|$)|[^\n]{0,179})/g)?.map(s => s.trim()).filter(Boolean) || [];
    if (chunks.length > 1 && chunks[0] === slide.title) chunks.shift();
    return chunks.length ? [{ slide, cues: chunks.map(text => ({ text })) }] : [];
  });
}

function seconds(text: string) {
  return Math.max(1, text.trim().split(/\s+/).length / 2.5);
}
function clock(value: number) {
  const n = Math.floor(value);
  return `${Math.floor(n / 60)}:${String(n % 60).padStart(2, "0")}`;
}

export default function ListenMode({ lecture, slideId, onSlideChange }: {
  lecture: Lecture;
  slideId: string;
  onSlideChange: (id: string) => void;
}) {
  const sets = useMemo(() => ({ raw: sectionsFor(lecture, "raw"), polished: sectionsFor(lecture, "polished") }), [lecture]);
  const [source, setSource] = useState<Source>(sets.raw.length || !sets.polished.length ? "raw" : "polished");
  const sections = sets[source];
  const [position, setPosition] = useState(() => ({ section: Math.max(0, sections.findIndex(item => item.slide.id === slideId)), chunk: 0 }));
  const section = sections[position.section];
  const [playing, setPlaying] = useState(false);
  const [settings, setSettings] = useState(false);
  const [rate, setRate] = useState(1);
  const [volume, setVolume] = useState(0.75);
  const [original, setOriginal] = useState(false);
  const cueTimes = useMemo(() => {
    let time = 0;
    return sections.map(item => item.cues.map(({ text, time: timestamp }) => {
      const start = time;
      time += seconds(text) / rate;
      return timestamp ?? clock(start);
    }));
  }, [sections, rate]);
  const [voice, setVoice] = useState("");
  const [voices, setVoices] = useState<{ label: string; voice: SpeechSynthesisVoice }[]>([]);
  const selectedVoice = voices.find(option => option.label === voice)?.voice ?? voices[0]?.voice;
  const [scroll, setScroll] = useState(true);
  const [error, setError] = useState("");
  const reader = useRef<HTMLDivElement>(null);
  const current = useRef<HTMLButtonElement>(null);
  const settingsBox = useRef<HTMLElement>(null);
  const gear = useRef<HTMLButtonElement>(null);
  const offset = useRef(0);
  const previousSlideId = useRef(slideId);
  const synth = window.speechSynthesis;
  const [audioUrl, setAudioUrl] = useState("");
  const audio = useRef<HTMLAudioElement>(null);
  useEffect(() => {
    if (!synth) return;
    const load = () => {
      const available = synth.getVoices();
      setVoices(voiceLanguages.flatMap(({ label, matches }) => {
        const supported = available.filter(candidate => matches.test(candidate.lang));
        const voice = supported.find(candidate => candidate.default) ?? supported[0];
        return voice ? [{ label, voice }] : [];
      }));
    };
    load();
    synth.addEventListener("voiceschanged", load);
    return () => synth.removeEventListener("voiceschanged", load);
  }, [synth]);
  useEffect(() => {
    let active = true;
    let url = "";
    setAudioUrl("");
    void getSlideAudio(slideId).then(record => {
      if (active && record?.chunks.length) {
        url = URL.createObjectURL(new Blob(record.chunks, { type: record.mimeType }));
        setAudioUrl(url);
      }
    }).catch(() => {});
    return () => { active = false; if (url) URL.revokeObjectURL(url); };
  }, [slideId]);
  useEffect(() => {
    if (previousSlideId.current === slideId) return;
    previousSlideId.current = slideId;
    const next = sections.findIndex(item => item.slide.id === slideId);
    if (next === position.section) return;
    offset.current = 0;
    setPlaying(false);
    if (next >= 0) setPosition({ section: next, chunk: 0 });
  }, [slideId, sections, position.section]);
  useEffect(() => {
    const box = reader.current?.closest<HTMLElement>(".review-notes-content");
    const active = current.current;
    if (!scroll || !box || !active) return;
    const bounds = box.getBoundingClientRect();
    const row = active.getBoundingClientRect();
    if (row.top < bounds.top || row.height >= bounds.height) box.scrollTop += row.top - bounds.top;
    else if (row.bottom > bounds.bottom) box.scrollTop += row.bottom - bounds.bottom;
  }, [position, source, scroll]);
  useEffect(() => {
    if (!settings) return;
    const outside = (event: MouseEvent) => {
      if (!gear.current?.contains(event.target as Node) && !settingsBox.current?.contains(event.target as Node)) setSettings(false);
    };
    document.addEventListener("click", outside);
    return () => document.removeEventListener("click", outside);
  }, [settings]);
  useEffect(() => {
    const cue = section?.cues[position.chunk];
    if (!playing || !section || !cue || !synth || !selectedVoice) return;
    const start = offset.current;
    const utterance = new SpeechSynthesisUtterance(cue.text.slice(start));
    utterance.rate = rate;
    utterance.volume = volume;
    utterance.voice = selectedVoice;
    utterance.lang = selectedVoice.lang;
    let active = true;
    utterance.onboundary = e => { if (active) { offset.current = start + e.charIndex; } };
    utterance.onend = () => {
      if (!active) return;
      offset.current = 0;
      if (position.chunk + 1 < section.cues.length) setPosition({ ...position, chunk: position.chunk + 1 });
      else if (position.section + 1 < sections.length) {
        const next = position.section + 1;
        setPosition({ section: next, chunk: 0 });
        onSlideChange(sections[next].slide.id);
      } else setPlaying(false);
    };
    utterance.onerror = () => {
      if (!active) return;
      setPlaying(false);
      setError("Narration could not play. Choose another voice in Playback settings or check your device’s speech voices.");
    };
    synth.speak(utterance);
    return () => { active = false; synth.cancel(); };
  }, [playing, position, section, sections, synth, rate, volume, selectedVoice, onSlideChange]);
  function jump(sectionIndex: number, chunk = 0) {
    offset.current = 0;
    setPosition({ section: sectionIndex, chunk });
    const nextSlideId = sections[sectionIndex].slide.id;
    if (nextSlideId !== slideId) onSlideChange(nextSlideId);
  }
  function playFrom(sectionIndex: number, chunk: number) {
    audio.current?.pause();
    setError("");
    jump(sectionIndex, chunk);
    setPlaying(Boolean(selectedVoice));
  }
  return <section className="listen-inline" aria-label="Listen Mode" onKeyDown={e => {
    if (settings && e.key === "Escape") { setSettings(false); gear.current?.focus(); }
  }}>
    <div className="listen-layout">
      <section className="listen-read">
        <button ref={gear} className="listen-settings-button" aria-expanded={settings} onClick={() => setSettings(!settings)}><Settings size={16} /> Playback settings</button>
      {settings && <section className="listen-options" ref={settingsBox}><h3>Playback settings</h3>
        <fieldset><legend>Speed</legend><div>{[1,1.25,1.5,2].map(n => <button key={n} aria-pressed={rate === n} onClick={() => setRate(n)}>{n}×</button>)}</div></fieldset>
        {voices.length > 0 && <label>Voice<select value={voices.find(option => option.voice === selectedVoice)?.label}
          onChange={e => setVoice(e.target.value)}>
          {voices.map(({ label }) => <option key={label}>{label}</option>)}</select></label>}
        <label>Volume <b>{Math.round(volume * 100)}%</b><span><Volume2 size={16} /><input type="range" min="0" max="1" step=".01" value={volume} onChange={e => setVolume(Number(e.target.value))} /></span></label>
        <label className="listen-autoscroll">Auto-scroll <input type="checkbox" checked={scroll} onChange={e => setScroll(e.target.checked)} /></label>
      </section>}
        <div className="listen-sources">{(["raw", "polished"] as const).map(s =>
          <button key={s} aria-pressed={s === source} onClick={() => {
            if (s === source) return;
            audio.current?.pause(); setPlaying(false); setError(""); setSource(s);
            offset.current = 0;
            setPosition({ section: Math.max(0, sets[s].findIndex(item => item.slide.id === slideId)), chunk: 0 });
          }}>{names[s]} <small title="Estimated reading time">{clock(sets[s].reduce((sum, item) => sum + item.cues.reduce((total, cue) => total + seconds(cue.text), 0), 0) / rate)}</small></button>)}</div>
        {section ? <>
          <div className="listen-line"><button className="listen-toggle" aria-label={playing ? "Pause narration" : "Play narration"} disabled={!selectedVoice}
            onClick={() => {
              audio.current?.pause();
              setError("");
              if (!playing && section.slide.id !== slideId) onSlideChange(section.slide.id);
              setPlaying(!playing);
            }}>
            {playing ? <Pause size={14} /> : <Play size={14} />} {playing ? "Pause" : "Play"}
          </button><strong>Now reading · Section {position.section + 1} of {sections.length}</strong>
          </div>
          <div className="listen-text" ref={reader}>{sections.map((item, i) => <section key={item.slide.id}>
            {i > 0 && <h4>{item.slide.title}</h4>}
            {item.cues.map(({ text, time }, j) => {
              const selected = i === position.section && j === position.chunk;
              return <button key={j} ref={selected ? current : undefined}
                aria-current={selected || undefined} onClick={() => playFrom(i, j)}>
                <span className="listen-cue" title={time === undefined ? "Estimated narration time" : "Transcript timestamp"}>{cueTimes[i][j]}</span>
                <span>{text}</span>
              </button>;
            })}
          </section>)}</div>
          <nav className="listen-jump" aria-label="Jump to section"><strong>Jump to section</strong>
            <div>{sections.map((item,i) => <button key={item.slide.id} aria-current={i === position.section || undefined} onClick={() => jump(i)} title={item.slide.title}>{i+1}. {item.slide.title}</button>)}</div>
          </nav>
        </> : <p className="listen-sub">This lecture has no {source === "raw" ? "raw transcript" : "AI-polished notes"} to read.</p>}
        {!synth ? <p role="status">Speech playback is unavailable in this browser.</p>
          : !selectedVoice && <p role="status">No English or Filipino/Tagalog voice is available on this device.</p>}
        {error && <p role="status">{error}</p>}
        {audioUrl && (
          <button className="listen-original-toggle" aria-expanded={original} onClick={() => setOriginal(!original)}><Mic size={14} /> Original audio</button>
        )}
        {audioUrl && original && <audio controls ref={audio} src={audioUrl} onPlay={() => setPlaying(false)} />}
      </section>
    </div>
  </section>;
}
