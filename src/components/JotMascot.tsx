import { useEffect, useRef } from "react";
import { animateJot, jotMoods, type JotMood } from "./jot-motion";
import "./jot-mascot.css";

export type { JotMood } from "./jot-motion";

export default function JotMascot({ mood, decorative = false }: { mood: JotMood; decorative?: boolean }) {
  const body = useRef<HTMLSpanElement>(null);
  const shadow = useRef<HTMLImageElement>(null);
  const eyes = useRef<HTMLImageElement>(null);
  const halo = useRef<HTMLSpanElement>(null);
  const innerWave = useRef<HTMLImageElement>(null);
  const outerWave = useRef<HTMLImageElement>(null);
  const poke = useRef<(() => void) | null>(null);
  const animation = jotMoods[mood];
  const asset = `/jot/${animation.file}`;

  useEffect(() => {
    const animation = animateJot(mood, {
      body: body.current!,
      shadow: shadow.current,
      eyes: eyes.current,
      halo: halo.current,
      waves: [innerWave.current, outerWave.current],
    });
    poke.current = animation.poke;
    return animation.dispose;
  }, [mood, decorative]);

  const artwork = (
    <>
      <img className="jot-mascot-shadow" ref={shadow} src={`${asset}.shadow.webp`} alt="" draggable={false} />
      <span className="jot-mascot-body" ref={body}>
        {mood !== "listening" && <span className="jot-mascot-halo" ref={halo} />}
        <img src={`${asset}.bubble.webp`} alt="" draggable={false} />
        {"lid" in animation && (
          <img ref={eyes} src={`${asset}.eyes.webp`} alt="" draggable={false} />
        )}
        {mood === "listening" && (
          <>
            <img ref={innerWave} className="jot-mascot-wave" src={`${asset}.arcs-inner.webp`} alt="" draggable={false} />
            <img ref={outerWave} className="jot-mascot-wave" src={`${asset}.arcs-outer.webp`} alt="" draggable={false} />
          </>
        )}
      </span>
    </>
  );

  if (decorative) {
    return <span className="jot-mascot" data-mood={mood} aria-hidden="true">{artwork}</span>;
  }

  return (
    <button type="button" className="jot-mascot" aria-label="Poke Jot" data-mood={mood} onClick={() => poke.current?.()}>
      {artwork}
    </button>
  );
}
