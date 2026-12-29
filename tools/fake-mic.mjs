// A pretend microphone for the browser tests: a quiet room, or a room where somebody speaks now and then.
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

export const RATE = 16000;
const db = (v) => 10 ** (v / 20);
/** Background hiss of a quiet room. */
export const room = (seconds, level = -65) => Float32Array.from({ length: Math.round(seconds * RATE) }, () => (Math.random() * 2 - 1) * 1.73 * db(level));

/** Something like speech: a buzzing pitch that moves, two formants, syllables and pauses. `level` in dB. */
export function speech(seconds, { pitch = 130, level = -28 } = {}) {
  const n = Math.round(seconds * RATE);
  const out = new Float32Array(n);
  let phase = 0;
  const res = [[700, 90], [1200, 110], [2500, 160]].map(([f, bw]) => {
    const r = Math.exp((-Math.PI * bw) / RATE);
    return { a: 2 * r * Math.cos((2 * Math.PI * f) / RATE), b: -r * r, y1: 0, y2: 0 };
  });
  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    const syllable = (t % 0.28) / 0.28;
    const speaking = t % 3 < 2.5 && syllable < 0.78;
    phase += (pitch * (1 + 0.12 * Math.sin(2 * Math.PI * 0.7 * t) + 0.03 * Math.sin(2 * Math.PI * 5 * t))) / RATE;
    let x = 0;
    if (phase >= 1) {
      phase -= 1;
      x = speaking ? Math.sin(Math.PI * Math.min(1, syllable / 0.78)) : 0;
    }
    for (const f of res) {
      const y = x + f.a * f.y1 + f.b * f.y2;
      f.y2 = f.y1;
      f.y1 = y;
      out[i] += y;
    }
  }
  const rms = Math.sqrt(out.reduce((s, v) => s + v * v, 0) / n);
  return out.map((v) => (v * db(level)) / rms);
}
export const mix = (base, add, at = 0) => {
  const from = Math.round(at * RATE);
  for (let i = 0; i < add.length && from + i < base.length; i++) base[from + i] += add[i];
  return base;
};
function wav(samples) {
  const b = Buffer.alloc(44 + samples.length * 2);
  b.write("RIFF", 0);
  b.writeUInt32LE(36 + samples.length * 2, 4);
  b.write("WAVEfmt ", 8);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(RATE, 24);
  b.writeUInt32LE(RATE * 2, 28);
  b.writeUInt16LE(2, 32);
  b.writeUInt16LE(16, 34);
  b.write("data", 36);
  b.writeUInt32LE(samples.length * 2, 40);
  samples.forEach((v, i) => b.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(v * 32767))), 44 + i * 2));
  return b;
}
/** Browser flags: the microphone is allowed and plays `samples` in a loop (a quiet room by default). */
export function micArgs(name = "quiet", samples = room(10)) {
  mkdirSync("dist", { recursive: true });
  const file = resolve(`dist/mic-${name}-${process.pid}.wav`);
  writeFileSync(file, wav(samples));
  return ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", `--use-file-for-fake-audio-capture=${file}`];
}
