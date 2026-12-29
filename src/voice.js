// Is somebody speaking next to the phone? Works on short blocks of sound: nothing is recorded, nothing leaves the
// device, and words are not recognized. A voice is a loud enough sound with a pitch (80-350 Hz) that lasts: keyboard
// taps, a cough, a door or a fan are not. A television in the next room raises the background level and is ignored.
import { appSounding } from "./audio.js";

const RATE = 8000;
/** Sound of a voice needed (in seconds, pauses not counted) within WINDOW seconds. */
export const VOICED = 0.6;
export const WINDOW = 3;
/** Louder than the usual level of the room by this many dB, and never below FLOOR (a silent room). */
const ABOVE = 9;
const FLOOR = -52;
/** The app gets used to a distant television, never to somebody talking near the phone for a long time. */
const USED_TO = -42;

/** Strength of the pitch of a block, 0 (noise) to 1 (a pure voiced sound). */
export function pitchStrength(x) {
  const n = x.length;
  let best = 0;
  let prev = 1;
  let falling = true;
  for (let lag = Math.floor(RATE / 350); lag <= Math.ceil(RATE / 80); lag++) {
    let ac = 0;
    let e = 0;
    for (let i = 0; i + lag < n; i++) {
      ac += x[i] * x[i + lag];
      e += x[i] * x[i] + x[i + lag] * x[i + lag];
    }
    const r = e ? (2 * ac) / e : 0;
    // Only a peak after a dip counts: a low rumble is similar to itself at every small lag.
    if (falling && r < prev) falling = r > 0.3;
    if (!falling && r > best) best = r;
    prev = r;
  }
  return best;
}

/**
 * push(samples, sampleRate, seconds, judge) → true when a voice has just been heard (then starts again from zero).
 * With judge = false, only the level of the room is learned.
 */
export function createDetector({ pitch = 0.6, steady = 8, need = VOICED, above = ABOVE, floor = FLOOR, usedTo = USED_TO } = {}) {
  let levels = []; // dB of the last 20 seconds: the background of the room
  let recent = []; // [seconds, voiced, dB] of the last WINDOW seconds
  return {
    push(samples, sampleRate, dt, judge = true) {
      const step = Math.max(1, Math.round(sampleRate / RATE));
      // About 50 ms: the pitch of a voice moves too much over a longer block.
      const last = samples.subarray(Math.max(0, samples.length - Math.round(sampleRate * 0.05)));
      const x = new Float32Array(Math.floor(last.length / step));
      let mean = 0;
      for (let i = 0; i < x.length; i++) {
        let s = 0;
        for (let k = 0; k < step; k++) s += last[i * step + k];
        x[i] = s / step;
        mean += x[i];
      }
      mean /= x.length || 1;
      let e = 0;
      for (let i = 0; i < x.length; i++) {
        x[i] -= mean;
        e += x[i] * x[i];
      }
      const db = 10 * Math.log10(e / (x.length || 1) + 1e-10);
      // A tap on the screen dies out within the block, a voice holds: compare its thirds.
      const third = Math.floor(x.length / 3);
      const parts = [0, 0, 0];
      for (let i = 0; i < third * 3; i++) parts[Math.floor(i / third)] += x[i] * x[i];
      const swing = 10 * Math.log10((Math.max(...parts) + 1e-10) / (Math.min(...parts) + 1e-10));
      const sorted = [...levels].sort((a, b) => a - b);
      const room = Math.min(usedTo, sorted.length ? sorted[Math.floor(sorted.length / 2)] : floor - above);
      const voiced = db > Math.max(floor, room + above) && swing < steady && pitchStrength(x) > pitch;
      levels.push(db);
      if (levels.length * dt > 20) levels.shift();
      if (!judge) {
        recent = [];
        return false;
      }
      recent.push([dt, voiced, db]);
      while (recent.reduce((s, r) => s + r[0], 0) > WINDOW) recent.shift();
      if (recent.reduce((s, r) => s + (r[1] ? r[0] : 0), 0) < need - 1e-6) return false;
      const loud = recent.filter((r) => r[1]).map((r) => r[2]);
      recent = [];
      // A voice goes up and down; a motor or an electric hum has a pitch too, but always the same level.
      return Math.max(...loud) - Math.min(...loud) > 2.5;
    },
    /** The app itself makes a sound: forget the last seconds. */
    skip() {
      recent = [];
    },
  };
}

let mic = null;
let starting = null;
/** Changes when the watch is stopped: a microphone granted after that is closed at once. */
let turn = 0;
const TICK = 0.1;
/** The phone is asking for the microphone: its window takes the focus, which is not leaving the app. */
export const voiceStarting = () => !!starting;

/**
 * Turns the microphone on. Resolves with "on", "denied" (refused by the player), "busy" (held by another app), "none"
 * (no microphone here) or "off" (stopped meanwhile). `needed()`: a boss is on; `active()`: the room must be silent right
 * now; `onVoice(why)` is called when a voice is heard ("voice") or when another app takes the microphone ("taken").
 * The microphone goes off by itself 30 s after the last boss.
 */
export function startVoiceWatch(hooks) {
  if (mic) {
    Object.assign(mic, hooks, { idle: 0 });
    return Promise.resolve("on");
  }
  starting ||= openMic(hooks).finally(() => (starting = null));
  return starting;
}

async function openMic(hooks) {
  if (!navigator.mediaDevices?.getUserMedia) return "none";
  const mine = turn;
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: false, autoGainControl: false } });
  } catch (e) {
    if (e?.name === "NotAllowedError" || e?.name === "SecurityError") return "denied";
    return e?.name === "NotReadableError" || e?.name === "AbortError" ? "busy" : "none";
  }
  const release = () => stream.getTracks().forEach((t) => t.stop());
  if (mine !== turn) {
    release();
    return "off";
  }
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 4096;
    ctx.createMediaStreamSource(stream).connect(analyser);
    ctx.resume?.().catch(() => {});
    mic = watch({ ...hooks, idle: 0 }, ctx, analyser, stream.getAudioTracks()[0], release);
    return "on";
  } catch {
    release();
    return "none";
  }
}

function watch(me, ctx, analyser, track, release) {
  const buf = new Float32Array(analyser.fftSize);
  const detector = createDetector();
  let taken = 0;
  let deaf = 0;
  const restart = async () => {
    stopVoiceWatch();
    if ((await startVoiceWatch(me)) !== "on") me.onVoice("taken");
  };
  const timer = setInterval(() => {
    me.idle = me.needed() ? 0 : me.idle + TICK;
    if (me.idle > 30) return void stopVoiceWatch();
    if (!me.needed()) return void detector.skip();
    if (track.readyState === "ended") return void restart(); // headphones unplugged: use the microphone that is left
    if (ctx.state !== "running") {
      // Suspended by the phone (after a call, for example): wake it up, or start again.
      detector.skip();
      ctx.resume?.().catch(() => {});
      deaf += TICK;
      if (deaf > 5) restart();
      return;
    }
    deaf = 0;
    const active = me.active();
    // A phone that gives the microphone to a voice assistant mutes ours.
    taken = track.muted && active ? taken + TICK : Math.min(taken, 0);
    if (taken < 0) taken = Math.min(0, taken + TICK);
    if (taken > 3) {
      taken = -60; // said again after a minute at the earliest
      me.onVoice("taken");
      return;
    }
    if (track.muted || appSounding()) return void detector.skip();
    analyser.getFloatTimeDomainData(buf);
    // Between two questions the level of the room is still learned: a television just turned on is soon background.
    if (detector.push(buf, ctx.sampleRate, TICK, active)) me.onVoice("voice");
  }, TICK * 1000);
  me.stop = () => {
    clearInterval(timer);
    release();
    ctx.close?.().catch(() => {});
  };
  return me;
}

export function stopVoiceWatch() {
  turn++;
  const old = mic;
  mic = null;
  old?.stop();
}
