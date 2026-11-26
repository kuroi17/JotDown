import { useEffect, useRef } from "react";
import "./jot-mascot.css";

type Pose = { x: number; y: number; sx: number; sy: number; rotation: number };
type Mood = {
  file: string;
  pose: (time: number) => Partial<Pose>;
  lid?: number;
  kick?: { sx: number; sy: number };
  shake?: (time: number) => number;
};

const TAU = Math.PI * 2;
const REST: Pose = { x: 0, y: 0, sx: 1, sy: 1, rotation: 0 };
const CHANNELS = ["x", "y", "sx", "sy", "rotation"] as const;

function breathe(time: number, period: number, amplitude: number) {
  const stretch = Math.sin(TAU * time / period) * amplitude;
  return { sx: 1 + stretch, sy: 1 - stretch };
}

function hop(time: number, period: number, height: number) {
  const progress = (time % period) / period;
  const airborne = 0.58;
  if (progress < airborne) {
    const angle = Math.PI * progress / airborne;
    const stretch = 0.035 * Math.abs(Math.cos(angle));
    return { y: -height * Math.sin(angle), sx: 1 - stretch * 0.7, sy: 1 + stretch };
  }
  const squash = Math.sin(Math.PI * (progress - airborne) / (1 - airborne));
  return { y: 0, sx: 1 + 0.05 * squash, sy: 1 - 0.06 * squash };
}

function sigh(time: number) {
  const progress = (time % 4.2) / 4.2;
  return progress < 0.22
    ? Math.sin(Math.PI / 2 * progress / 0.22)
    : Math.cos(Math.PI / 2 * (progress - 0.22) / 0.78) ** 2;
}

const moods = {
  idle: {
    file: "01_Idle_Default",
    lid: 0.4728,
    pose: (t) => ({
      ...breathe(t, 2.8, 0.007),
      y: -0.006 * (1 + Math.sin(TAU * t / 2.8)),
      rotation: 0.8 * Math.sin(TAU * t / 5.6),
    }),
  },
  ready: { file: "02_Ready_to_Record", pose: (t) => hop(t, 1.25, 0.022) },
  listening: {
    file: "03_Listening_Recording",
    lid: 0.4616,
    pose: (t) => {
      const level = 0.5 + 0.5 * (0.6 * Math.sin(TAU * 3.1 * t) + 0.4 * Math.sin(TAU * 4.7 * t + 1.3));
      const scale = 1 + 0.02 * level;
      return { sx: scale, sy: scale };
    },
  },
  processing: {
    file: "04_Processing",
    pose: (t) => ({ ...breathe(t, 3.6, 0.01), rotation: 1.6 * Math.sin(TAU * t / 3.6 + 1) }),
  },
  success: {
    file: "05_Success",
    kick: { sx: -1, sy: 1.4 },
    pose: (t) => hop(t, 0.9, 0.06),
  },
  bookmark: {
    file: "06_Add_Bookmark",
    lid: 0.4688,
    kick: { sx: -1.6, sy: 2.2 },
    pose: (t) => ({ ...breathe(t, 2.4, 0.006), y: -0.004 * (1 + Math.sin(TAU * t / 2.4)) }),
  },
  delete: {
    file: "07_Delete",
    lid: 0.4522,
    pose: () => ({ sx: 0.975, sy: 0.975 }),
    shake: (t) => (t % 2.2 < 0.45 ? 0.004 * Math.sin(TAU * 14 * t) : 0),
  },
  error: {
    file: "08_Error_Trouble",
    lid: 0.4728,
    kick: { sx: 1.8, sy: -2.4 },
    pose: (t) => {
      const strength = sigh(t);
      return {
        sx: 1.05 - 0.03 * strength,
        sy: 0.935 + 0.04 * strength,
        rotation: -2.6 + 0.9 * Math.sin(TAU * t / 6.3),
      };
    },
    shake: (t) => 0.02 * Math.sin(TAU * 6 * t) * Math.exp(-3.5 * t),
  },
  thinking: {
    file: "09_Thinking",
    lid: 0.4685,
    pose: (t) => ({ y: -0.003 * (1 + Math.sin(TAU * t / 1.6)), rotation: 3.2 * Math.sin(TAU * t / 3.2) }),
  },
  paused: { file: "10_Recording_Paused", pose: (t) => breathe(t, 5, 0.005) },
  done: {
    file: "12_Completed_All_Set",
    lid: 0.4774,
    kick: { sx: -1.3, sy: 1.8 },
    pose: (t) => ({ ...hop(t, 1.1, 0.075), rotation: 3 * Math.sin(TAU * t / 1.1) }),
  },
} satisfies Record<string, Mood>;

export type JotMood = keyof typeof moods;

export default function JotMascot({ mood }: { mood: JotMood }) {
  const body = useRef<HTMLSpanElement>(null);
  const shadow = useRef<HTMLImageElement>(null);
  const eyes = useRef<HTMLImageElement>(null);
  const halo = useRef<HTMLSpanElement>(null);
  const innerWave = useRef<HTMLImageElement>(null);
  const outerWave = useRef<HTMLImageElement>(null);
  const poke = useRef<(() => void) | null>(null);
  const animation: Mood = moods[mood];
  const asset = `/jot/${animation.file}`;

  useEffect(() => {
    const bodyLayer = body.current!;
    const shadowLayer = shadow.current!;
    const eyesLayer = eyes.current;
    const haloLayer = halo.current;
    const waves = [innerWave.current, outerWave.current];
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const position = { ...REST };
    const velocity = { x: 0, y: 0, rotation: 0, ...(animation.kick ?? { sx: 0.7, sy: -0.9 }) };
    const blinkSpeed = mood === "error" ? 1.9 : 1;
    let frameId = 0;
    let startedAt = performance.now();
    let lastTime = 0;
    let blinkAt = 1.5;
    let doubleBlink = false;

    function eyeClosure(time: number) {
      const elapsed = (time - blinkAt) / blinkSpeed;
      if (elapsed < 0) return 0;
      if (elapsed < 0.07) return elapsed / 0.07;
      if (elapsed < 0.12) return 1;
      if (elapsed < 0.23) return 1 - (elapsed - 0.12) / 0.11;
      blinkAt = time + (doubleBlink ? 0.28 * blinkSpeed : 2.2 + Math.random() * 3);
      doubleBlink = !doubleBlink && Math.random() < 0.2;
      return 0;
    }

    function render(time: number, still: boolean) {
      const x = 100 * (position.x + (still ? 0 : animation.shake?.(time) ?? 0));
      bodyLayer.style.transform = `translate(${x}%, ${position.y * 100}%) rotate(${position.rotation}deg) scale(${position.sx}, ${position.sy})`;
      const lift = Math.max(0, -position.y);
      const shadowScale = Math.max(0.55, 1 - lift * 3.2);
      shadowLayer.style.transform = `translateX(${x}%) scale(${shadowScale * position.sx}, ${shadowScale})`;
      shadowLayer.style.opacity = String(Math.max(0.4, 1 - lift * 4));

      if (eyesLayer) {
        const closure = still ? 0 : eyeClosure(time);
        eyesLayer.style.transform = `scaleY(${1 - 0.9 * closure})`;
        eyesLayer.style.opacity = String(closure < 0.7 ? 1 : Math.max(0, 1 - (closure - 0.7) / 0.25));
      }
      waves.forEach((wave, index) => {
        if (!wave) return;
        const ripple = still ? 1 : 0.5 - 0.5 * Math.cos(TAU * (time / 1.15 - 0.28 * index));
        wave.style.opacity = String(0.45 + 0.55 * ripple);
        wave.style.transform = `scale(${0.985 + 0.045 * ripple})`;
      });
      if (haloLayer) {
        const period = mood === "error" ? 4.2 : 2.4;
        haloLayer.style.transform = `scale(${still ? 1 : 1 + 0.025 * Math.sin(TAU * time / period)})`;
      }
    }

    function frame(now: number) {
      const time = (now - startedAt) / 1000;
      const delta = Math.min(time - lastTime, 1 / 30);
      lastTime = time;
      const target = { ...REST, ...animation.pose(time) };
      for (const channel of CHANNELS) {
        const stiffness = channel === "x" ? 1520 : 380;
        const damping = 2 * Math.sqrt(stiffness) * (channel === "x" ? 0.6 : 0.55);
        velocity[channel] += (stiffness * (target[channel] - position[channel]) - damping * velocity[channel]) * delta;
        position[channel] += velocity[channel] * delta;
      }
      render(time, false);
      frameId = requestAnimationFrame(frame);
    }

    function syncMotion() {
      cancelAnimationFrame(frameId);
      Object.assign(position, REST);
      render(0, reducedMotion.matches);
      if (!reducedMotion.matches) {
        startedAt = performance.now();
        lastTime = 0;
        blinkAt = 1.5;
        frameId = requestAnimationFrame(frame);
      }
    }

    poke.current = () => {
      if (reducedMotion.matches) return;
      velocity.sy -= 1.6;
      velocity.sx += 1.2;
      if (lastTime < blinkAt || lastTime >= blinkAt + 0.5) blinkAt = lastTime;
    };
    syncMotion();
    reducedMotion.addEventListener("change", syncMotion);
    return () => {
      cancelAnimationFrame(frameId);
      reducedMotion.removeEventListener("change", syncMotion);
    };
  }, [animation, mood]);

  return (
    <button type="button" className="jot-mascot" aria-label="Poke Jot" data-mood={mood} onClick={() => poke.current?.()}>
      <img className="jot-mascot-shadow" ref={shadow} src={`${asset}.shadow.webp`} alt="" draggable={false} />
      <span className="jot-mascot-body" ref={body}>
        {mood !== "listening" && <span className="jot-mascot-halo" ref={halo} />}
        <img src={`${asset}.bubble.webp`} alt="" draggable={false} />
        {animation.lid && (
          <img ref={eyes} src={`${asset}.eyes.webp`} alt="" draggable={false} style={{ transformOrigin: `50% ${animation.lid * 100}%` }} />
        )}
        {mood === "listening" && (
          <>
            <img ref={innerWave} className="jot-mascot-wave" src={`${asset}.arcs-inner.webp`} alt="" draggable={false} />
            <img ref={outerWave} className="jot-mascot-wave" src={`${asset}.arcs-outer.webp`} alt="" draggable={false} />
          </>
        )}
      </span>
    </button>
  );
}
