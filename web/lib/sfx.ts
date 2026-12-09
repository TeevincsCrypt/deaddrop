"use client";
// Tiny synthesized sound design (WebAudio, no assets). Muted by default until the user opts in.

let ctx: AudioContext | null = null;
const KEY = "deaddrop:sound";

export const soundEnabled = () => typeof window !== "undefined" && localStorage.getItem(KEY) === "on";
export const setSound = (on: boolean) => localStorage.setItem(KEY, on ? "on" : "off");

function ac() {
  if (typeof window === "undefined") return null;
  ctx ??= new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)();
  if (ctx.state === "suspended") void ctx.resume();
  return ctx;
}

function tone(freq: number, dur: number, type: OscillatorType, gain: number, delay = 0, slideTo?: number) {
  const a = ac();
  if (!a) return;
  const t = a.currentTime + delay;
  const o = a.createOscillator();
  const g = a.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + 0.02);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(a.destination);
  o.start(t);
  o.stop(t + dur + 0.05);
}

export const sfx = {
  seal() {
    if (!soundEnabled()) return;
    tone(880, 0.08, "square", 0.04);
    tone(1320, 0.12, "square", 0.03, 0.07);
  },
  stamp() {
    if (!soundEnabled()) return;
    tone(90, 0.35, "sine", 0.4, 0, 40);
    tone(180, 0.08, "triangle", 0.15);
  },
  alarm() {
    if (!soundEnabled()) return;
    for (let i = 0; i < 3; i++) tone(440, 0.18, "sawtooth", 0.05, i * 0.24, 330);
  },
  success() {
    if (!soundEnabled()) return;
    [523, 659, 784].forEach((f, i) => tone(f, 0.25, "triangle", 0.06, i * 0.09));
  },
  drone() {
    if (!soundEnabled()) return;
    tone(55, 2.4, "sawtooth", 0.06, 0, 48);
    tone(82, 2.4, "sine", 0.08, 0.1, 70);
  },
};
