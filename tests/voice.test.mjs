// The voice watch of the Tower and of the final exam: hears somebody speaking, ignores the noises of a normal room.
import test from "node:test";
import assert from "node:assert/strict";
import { createDetector } from "../src/voice.js";
import { room, speech, mix, RATE } from "../tools/fake-mic.mjs";

/** Seconds at which a voice is reported. */
function listen(samples, dt = 0.1) {
  const d = createDetector();
  const hits = [];
  for (let t = 0; (t + 0.1) * RATE < samples.length; t += dt) if (d.push(samples.subarray(Math.floor(t * RATE), Math.floor((t + 0.1) * RATE)), RATE, dt)) hits.push(t);
  return hits;
}

/** The same in a fight: each voice is followed by the laugh (its sound, then the picture) and by the correction. */
function fight(samples) {
  const d = createDetector();
  const hits = [];
  let sound = 0;
  let pause = 0;
  for (let t = 0; (t + 0.1) * RATE < samples.length; t += 0.1) {
    if (t < sound) d.skip();
    else if (d.push(samples.subarray(Math.floor(t * RATE), Math.floor((t + 0.1) * RATE)), RATE, 0.1, t >= pause)) {
      hits.push(t);
      sound = t + 2.2;
      pause = t + 6.5;
    }
  }
  return hits;
}

test("a man, a woman or a child speaking is heard within 4 seconds, loud or not", () => {
  for (const pitch of [110, 200, 290]) {
    for (const level of [-25, -40]) {
      const hits = listen(mix(room(20), speech(10, { pitch, level }), 6));
      assert.ok(hits.length && hits[0] >= 6 && hits[0] < 10, `${pitch} Hz at ${level} dB: ${hits}`);
    }
  }
});
test("a long conversation keeps being heard", () => {
  const hits = listen(mix(room(70), speech(60), 5));
  assert.ok(hits.some((t) => t > 50), `heard at ${hits}`);
});
test("silence, a fan and an electric hum are not voices", () => {
  assert.deepEqual(listen(room(60)), []);
  assert.deepEqual(listen(room(60, -35)), []);
  assert.deepEqual(listen(mix(room(60), Float32Array.from({ length: 60 * RATE }, (_, i) => 0.05 * Math.sin((2 * Math.PI * 60 * i) / RATE)))), []);
});
test("a hum or a television that starts in the middle of a fight does not go on and on", () => {
  const hum = (f, db) => Float32Array.from({ length: 60 * RATE }, (_, i) => 1.41 * 10 ** (db / 20) * (0.8 * Math.sin((2 * Math.PI * f * i) / RATE) + 0.6 * Math.sin((4 * Math.PI * f * i) / RATE)));
  for (const f of [100, 120, 180]) assert.deepEqual(listen(mix(room(90), hum(f, -32), 25)), [], `${f} Hz`);
  const tv = fight(mix(room(150), speech(120, { level: -45 }), 25));
  assert.ok(tv.length <= 3, `a distant television was reported ${tv.length} times: ${tv}`); // the first one is a warning
  const near = fight(mix(room(150), speech(120), 25));
  assert.ok(near.at(-1) > 130, `somebody talking next to the phone is no longer heard after ${near.at(-1)} s`);
});
test("the room is learned between two questions, without judging it", () => {
  const d = createDetector();
  const s = mix(room(60), speech(60, { level: -45 }), 0);
  for (let t = 0; t < 30; t += 0.1) assert.equal(d.push(s.subarray(Math.floor(t * RATE), Math.floor((t + 0.1) * RATE)), RATE, 0.1, false), false);
  let hits = 0;
  for (let t = 30; t < 59; t += 0.1) if (d.push(s.subarray(Math.floor(t * RATE), Math.floor((t + 0.1) * RATE)), RATE, 0.1)) hits++;
  assert.equal(hits, 0);
});
test("typing on the screen for two minutes is not a voice", () => {
  const s = room(120, -62);
  for (let t = 0.2; t < 119; t += 0.12 + Math.random() * 0.3) {
    const loud = 0.1 + Math.random() * 0.4;
    const f = 150 + Math.random() * 1500;
    const tap = Float32Array.from({ length: 900 }, (_, i) => loud * Math.exp(-i / 125) * (0.6 * Math.sin((2 * Math.PI * f * i) / RATE) + Math.random() - 0.5));
    mix(s, tap, t);
  }
  assert.deepEqual(listen(s), []);
});
test("a door, a cough: one short sound is not a voice", () => {
  assert.deepEqual(listen(mix(room(20), speech(0.4), 8)), []);
});
test("the app's own sounds start the count again", () => {
  const d = createDetector();
  const s = mix(room(12), speech(8), 4);
  let heard = false;
  for (let t = 0; t < 11.5; t += 0.1) {
    if (d.push(s.subarray(Math.floor(t * RATE), Math.floor((t + 0.1) * RATE)), RATE, 0.1)) heard = true;
    if (Math.round(t * 10) % 4 === 0) d.skip();
  }
  assert.equal(heard, false);
});
