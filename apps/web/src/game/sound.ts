"use client";

// Small synthesized sound effects (Web Audio), so there are no audio files to
// load or cache. The AudioContext is created on first use, which is always
// after a tap or key press, as browsers require.

export type SoundName = "select" | "word" | "hidden" | "invalid" | "relic" | "clear" | "lose" | "buy";

let ctx: AudioContext | null = null;

function audio(): AudioContext | null {
  if (typeof window === "undefined" || !("AudioContext" in window)) return null;
  ctx ??= new AudioContext();
  if (ctx.state === "suspended") void ctx.resume();
  return ctx;
}

function tone(freq: number, start: number, duration: number, type: OscillatorType = "sine", gain = 0.15) {
  const ac = audio();
  if (!ac) return;
  const t = ac.currentTime + start;
  const osc = ac.createOscillator();
  const amp = ac.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  amp.gain.setValueAtTime(0, t);
  amp.gain.linearRampToValueAtTime(gain, t + 0.01);
  amp.gain.exponentialRampToValueAtTime(0.0001, t + duration);
  osc.connect(amp).connect(ac.destination);
  osc.start(t);
  osc.stop(t + duration + 0.02);
}

const C5 = 523.25;
const semis = (n: number) => C5 * 2 ** (n / 12);

/** `step` raises the pitch, e.g. the position of the tile just selected. */
export function playSound(name: SoundName, step = 0) {
  switch (name) {
    case "select":
      return tone(semis(step * 2), 0, 0.08, "triangle", 0.1);
    case "word":
      tone(semis(4), 0, 0.12);
      return tone(semis(7), 0.07, 0.16);
    case "hidden":
      [0, 4, 7, 12].forEach((n, i) => tone(semis(n), i * 0.06, 0.2));
      return;
    case "invalid":
      return tone(110, 0, 0.18, "square", 0.06);
    case "relic":
      tone(semis(19), 0, 0.1, "sine", 0.07);
      return tone(semis(24), 0.05, 0.12, "sine", 0.07);
    case "clear":
      [0, 4, 7, 12, 16].forEach((n, i) => tone(semis(n), i * 0.08, 0.3, "triangle", 0.12));
      return;
    case "lose":
      [7, 3, 0, -5].forEach((n, i) => tone(semis(n - 12), i * 0.14, 0.3, "sawtooth", 0.06));
      return;
    case "buy":
      tone(semis(12), 0, 0.06, "square", 0.05);
      return tone(semis(19), 0.06, 0.12, "square", 0.05);
  }
}
