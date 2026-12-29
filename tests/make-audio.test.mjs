// Recordings made with VoiceStudio (tools/make-audio.mjs): choice of the voices, sound processing, then whole runs in a
// temporary folder against a pretend VoiceStudio. Invented texts only, never those of the exam.
import test from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { applyChoices, castRecording, defect, fingerprint, isLocal, joinLines, judge, loudness, readVoices, readWav, resample, speakerGender, trim, voiceGender } from "../tools/make-audio.mjs";

const RATE = 24000;
/** A pretend voice: a tone with syllables, `level` = peak amplitude. */
const tone = (seconds, level = 0.3, hz = 200, rate = RATE) => Float32Array.from({ length: Math.round(seconds * rate) }, (_, i) => level * Math.sin((2 * Math.PI * hz * i) / rate) * (0.6 + 0.4 * Math.sin((2 * Math.PI * 4 * i) / rate)));
const silence = (seconds, rate = RATE) => new Float32Array(Math.round(seconds * rate));
const glue = (...parts) => Float32Array.from(parts.flatMap((p) => [...p]));

/** Writes a WAV: format 1 (whole numbers) or 3 (floats). */
function wav(samples, { rate = RATE, bits = 16, format = 1, channels = 1, size, extra = false } = {}) {
  const step = bits / 8;
  const data = Buffer.alloc(samples.length * step * channels);
  samples.forEach((v, i) => {
    for (let c = 0; c < channels; c++) {
      const p = (i * channels + c) * step;
      if (format === 3) data.writeFloatLE(v, p);
      else if (bits === 8) data[p] = Math.round(v * 127) + 128;
      else data.writeIntLE(Math.round(v * (2 ** (bits - 1) - 1)), p, step);
    }
  });
  const fmt = Buffer.alloc(24);
  fmt.write("fmt ", 0);
  fmt.writeUInt32LE(16, 4);
  fmt.writeUInt16LE(format, 8);
  fmt.writeUInt16LE(channels, 10);
  fmt.writeUInt32LE(rate, 12);
  fmt.writeUInt32LE(rate * step * channels, 16);
  fmt.writeUInt16LE(step * channels, 20);
  fmt.writeUInt16LE(bits, 22);
  const list = extra ? Buffer.from("LIST\x03\x00\x00\x00abc\x00", "latin1") : Buffer.alloc(0); // odd size: one byte of padding
  const head = Buffer.alloc(8);
  head.write("data", 0);
  head.writeUInt32LE(size ?? data.length, 4);
  const riff = Buffer.alloc(12);
  riff.write("RIFF", 0);
  riff.writeUInt32LE(4 + fmt.length + list.length + 8 + data.length, 4);
  riff.write("WAVE", 8);
  return Buffer.concat([riff, fmt, list, head, data]);
}

// The shape of the real answers of VoiceStudio (backend/api/routers/openai_compat.py).
const alias = (id) => ({ voice_id: id, id, name: id, type: "openai_alias" });
const profile = (id, name, language = "Auto") => ({ voice_id: id, id, name, type: "profile", language, addressable_by_name: true });
const LIST = {
  voices: [alias("alloy"), alias("nova"), alias("onyx"), profile("0f3a", "Emma"), profile("1b7c", "Daniel"), profile("2c9d", "Marie", "French"), profile("3dd0", "Voix du studio")],
  engines: [
    { id: "omnivoice", preset_voices: [] },
    { id: "kittentts", preset_voices: ["expr-voice-2-m", "expr-voice-2-f", "expr-voice-3-m", "expr-voice-3-f"], preset_voice_names: { "expr-voice-2-m": "Jasper", "expr-voice-2-f": "Bella", "expr-voice-3-m": "Bruno", "expr-voice-3-f": "Luna" } },
    { id: "kokoro", preset_voices: ["af_heart", "bm_george", "ff_siwis"] },
  ],
};
const voices = readVoices(LIST, "kittentts");
const say = (who, en = "Hello there.") => ({ who, en });
const REC = { id: "T1", cast: { Ann: "f", Bob: "m", Carl: "m" }, lines: [say("Ann"), say("Bob"), say("Carl"), say("Ann")] };

test("only real voices are kept: no OpenAI name, no voice of another engine", () => {
  assert.deepEqual(voices.map((v) => v.id), ["0f3a", "1b7c", "2c9d", "3dd0", "expr-voice-2-m", "expr-voice-2-f", "expr-voice-3-m", "expr-voice-3-f"]);
  assert.deepEqual(readVoices(LIST, "").map((v) => v.id), ["0f3a", "1b7c", "2c9d", "3dd0"]);
  assert.deepEqual(readVoices(LIST, "kokoro").filter((v) => !v.english).map((v) => v.id), ["2c9d", "ff_siwis"]);
  assert.deepEqual(readVoices({}, "x"), []);
});
test("the gender of a voice comes from its name, or stays unknown", () => {
  const preset = (id) => voiceGender({ id, name: id, type: "preset" });
  for (const id of ["af_heart", "F3", "expr-voice-2-f", "caramel-2-female"]) assert.equal(preset(id), "f", id);
  for (const id of ["bm_george", "M1", "expr-voice-2-m", "caramel-2-male"]) assert.equal(preset(id), "m", id);
  const saved = (name) => voiceGender({ id: "ab-f", name, type: "profile" });
  assert.deepEqual(["Emma", "Vieil homme", "Daniel (narrateur)", "Femme 2", "Voix du studio", "Alex"].map(saved), ["f", "m", "m", "f", "", ""]);
});
test("one voice per speaker, never twice, of the right gender", () => {
  const { cast, bad } = castRecording(REC, voices);
  assert.deepEqual(bad, []);
  assert.deepEqual(Object.fromEntries(Object.entries(cast).map(([w, v]) => [w, v.gender])), { Ann: "f", Bob: "m", Carl: "m" });
  assert.equal(new Set(Object.values(cast).map((v) => v.id)).size, 3);
  assert.ok(Object.values(cast).every((v) => v.english));
});
test("speakers without a gender: guessed as in the app, else a voice that differs from the others", () => {
  const rec = { id: "T2", lines: [say("Presenter"), say("Ruth")] };
  assert.equal(speakerGender(rec, "Ruth"), "f");
  assert.equal(speakerGender(rec, "Presenter"), "");
  const { cast } = castRecording(rec, voices);
  assert.equal(cast.Ruth.gender, "f");
  assert.notEqual(cast.Presenter.gender, "f");
  const five = { id: "T3", lines: ["one", "two", "three", "four", "five"].map((n) => say(`Speaker ${n}`)) };
  assert.equal(new Set(Object.values(castRecording(five, voices).cast)).size, 5);
});
test("the choice is stable: same result again, in another order, and with new voices", () => {
  const ids = (list, before) => Object.fromEntries(Object.entries(castRecording(REC, list, {}, before).cast).map(([w, v]) => [w, v.id]));
  const first = ids(voices);
  assert.deepEqual(ids(voices), first);
  assert.deepEqual(ids([...voices].reverse()), first);
  const more = [...voices, ...Array.from({ length: 30 }, (_, i) => ({ id: `n${i}`, name: `n${i}`, gender: i % 2 ? "f" : "m", english: true }))];
  assert.deepEqual(ids(more, first), first);
  // A voice that was deleted is replaced; the other speakers keep theirs.
  const now = ids(more.filter((v) => v.id !== first.Bob), first);
  assert.notEqual(now.Bob, first.Bob);
  assert.deepEqual([now.Ann, now.Carl], [first.Ann, first.Carl]);
});
test("a missing voice is reported, never replaced by the wrong gender or by a voice already used", () => {
  const few = voices.filter((v) => ["0f3a", "1b7c", "expr-voice-2-f"].includes(v.id));
  const { cast, bad } = castRecording(REC, few);
  assert.deepEqual(bad, ["T1 : il manque une voix d'homme pour « Carl »"]);
  assert.equal(cast.Carl, undefined);
});
test("voices.json decides: lists in order, one speaker, a gender the tool did not know", () => {
  const map = { femmes: ["Voix du studio"], hommes: ["expr-voice-3-m", "daniel"], enregistrements: { T1: { Carl: "Jasper" } } };
  const { voices: list, roles, bad } = applyChoices(voices, map, [REC]);
  assert.deepEqual(bad, []);
  const { cast } = castRecording(REC, list, roles.T1, { Ann: "0f3a" });
  assert.deepEqual([cast.Ann.id, cast.Bob.id, cast.Carl.id], ["3dd0", "expr-voice-3-m", "expr-voice-2-m"]);
});
test("voices.json: every mistake is explained", () => {
  const check = (map, list = voices) => applyChoices(list, map, [REC]).bad.join("\n");
  assert.match(check({ femmes: ["alloy"] }), /« alloy » : VoiceStudio n'a pas cette voix/);
  assert.match(check({ femmes: ["Emma"], hommes: ["0f3a"] }), /écrite deux fois/);
  assert.match(check({ hommes: ["Emma"] }, [...voices, { id: "zz", name: "Emma" }]), /plusieurs voix portent ce nom/);
  assert.match(check({ enregistrements: { T9: {} } }), /« T9 » n'existe pas/);
  assert.match(check({ enregistrements: { T1: { Anne: "Emma" } } }), /personne ne s'appelle « Anne » \(Ann, Bob, Carl\)/);
  assert.match(check({ femme: ["Emma"] }), /« femme » n'est pas prévu/);
  const { roles } = applyChoices(voices, { enregistrements: { T1: { Bob: "Daniel", Carl: "Daniel" } } }, [REC]);
  assert.match(castRecording(REC, voices, roles.T1).bad[0], /sert à deux personnes/);
});
test("the fingerprint follows the text and who says it", () => {
  const key = fingerprint(REC);
  assert.equal(fingerprint(structuredClone(REC)), key);
  assert.notEqual(fingerprint({ ...REC, lines: [say("Ann", "Hello here."), ...REC.lines.slice(1)] }), key);
  assert.notEqual(fingerprint({ ...REC, lines: [say("Bob"), ...REC.lines.slice(1)] }), key);
});

test("WAV files are read whatever their format", () => {
  const s = tone(0.1);
  for (const o of [{}, { bits: 8 }, { bits: 24 }, { bits: 32 }, { bits: 32, format: 3 }, { channels: 2 }, { extra: true }, { size: 0xffffffff }, { size: 0 }]) {
    const out = readWav(wav(s, o));
    assert.equal(out.rate, RATE);
    assert.equal(out.samples.length, s.length, JSON.stringify(o));
    assert.ok(out.samples.every((v, i) => Math.abs(v - s[i]) < 0.01), JSON.stringify(o));
  }
  assert.throws(() => readWav(Buffer.from('{"detail":"no model"}')), /pas un son WAV/);
  assert.throws(() => readWav(Buffer.alloc(0)), /pas un son WAV/);
  assert.throws(() => readWav(wav(s).subarray(0, 1000)), /coupé/);
  assert.throws(() => readWav(wav(s).subarray(0, 36)), /illisible/);
});
test("a silence, a hiss or a cut sentence is not a voice", () => {
  const text = "One two three four five six seven eight nine ten.";
  const ok = (samples) => defect({ rate: RATE, samples }, text);
  assert.equal(ok(tone(4)), "");
  assert.match(ok(silence(4)), /muet/);
  assert.match(ok(silence(4).map(() => (Math.random() - 0.5) * 0.002)), /muet/);
  assert.match(ok(new Float32Array(0)), /muet/);
  assert.match(ok(glue(tone(0.3), silence(5))), /trop court/);
  assert.match(ok(tone(4).fill(NaN, 10, 20)), /illisible/);
});
test("an error answer is recognised, whatever its status", () => {
  const error = Buffer.from(JSON.stringify({ error: { message: "Model not downloaded" }, detail: "x" }));
  assert.match(judge({ status: 503, bytes: error }, "Hi").bad, /503 : Model not downloaded/);
  assert.match(judge({ status: 200, bytes: error }, "Hi").bad, /pas un son WAV \(Model not downloaded\)/);
  assert.equal(judge({ status: 200, bytes: wav(tone(1)) }, "Hi").bad, undefined);
});
test("silence around a line is removed, the pauses inside stay", () => {
  const s = trim({ rate: RATE, samples: glue(silence(0.8), tone(1), silence(0.5), tone(1), silence(1.2)) });
  const seconds = s.samples.length / RATE;
  assert.ok(seconds > 2.5 && seconds < 2.62, `${seconds} s`);
});
test("joined lines: 1 s, a pause of 350 ms, 1 s, all at the same level", () => {
  const out = joinLines([{ rate: RATE, samples: tone(2, 0.9) }, { rate: RATE, samples: glue(silence(0.7), tone(2, 0.02, 120)) }, { rate: 16000, samples: tone(2, 0.2, 200, 16000) }]);
  assert.equal(out.rate, RATE);
  assert.ok(Math.abs(out.samples.length / RATE - (1 + 2 + 0.35 + 2 + 0.35 + 2 + 1)) < 0.15, `${out.samples.length / RATE} s`);
  const part = (a, b) => loudness({ rate: RATE, samples: out.samples.subarray(a * RATE, b * RATE) });
  for (const l of [part(1.1, 2.9), part(3.5, 5.2), part(5.9, 7.6)]) assert.ok(Math.abs(l + 20) < 0.7, `${l} dB`);
  assert.ok(out.samples.subarray(0, 0.99 * RATE).every((v) => v === 0));
  assert.equal(resample({ rate: 16000, samples: tone(1, 0.3, 200, 16000) }, RATE).samples.length, RATE);
});
test("the texts only go to this computer", () => {
  for (const u of ["http://localhost:3900", "http://127.0.0.1:8000/", "http://[::1]:3900"]) assert.ok(isLocal(u), u);
  for (const u of ["http://example.com", "http://localhost.example.com:3900", "http://127.0.0.1.example.com", "http://192.168.1.10:3900", "https://api.example.com", "localhost:3900", "x"]) assert.ok(!isLocal(u), u);
});

// ---------- Whole runs ----------

const TOOL = resolve("tools/make-audio.mjs");
const noFfmpeg = spawnSync("ffmpeg", ["-version"]).error ? "ffmpeg is not installed" : false;

/** A pretend VoiceStudio: one pitch and one level per voice. `next` (a list of functions) replaces the next answers. */
async function studio(t, { starting = 0 } = {}) {
  const s = { asked: [], next: [], list: structuredClone(LIST), hits: 0 };
  const server = createServer(async (req, res) => {
    let body = "";
    for await (const c of req) body += c;
    const json = (status, x) => res.writeHead(status, { "Content-Type": "application/json", "Retry-After": "0" }).end(JSON.stringify(x));
    s.hits++;
    if (req.url === "/health") return starting-- > 0 ? json(503, { status: "starting" }) : json(200, { status: "ok", engine: "kittentts" });
    if (req.url === "/v1/audio/voices") return json(200, s.list);
    if (req.url !== "/v1/audio/speech" || req.method !== "POST") return json(404, { detail: "Not Found" });
    const r = JSON.parse(body);
    s.asked.push(r);
    const other = s.next.shift();
    if (other) return other(res, json);
    const k = readVoices(s.list, "kittentts").findIndex((v) => v.id === r.voice);
    if (k < 0) return json(400, { error: { message: `There is no voice named '${r.voice}'.` } });
    const words = r.input.split(" ").length;
    return res.writeHead(200, { "Content-Type": "audio/wav" }).end(wav(glue(silence(0.3), tone(words * 0.4, 0.03 + 0.1 * (k % 8), 110 + 25 * k), silence(0.6))));
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => (server.closeAllConnections(), server.close()));
  s.url = `http://127.0.0.1:${server.address().port}`;
  return s;
}
const EXAM = { id: "A", listening: [REC, { id: "T4", cast: { Eve: "f" }, lines: [say("Eve", "The tide was out and the boats lay still.")] }] };
const PAPERS = { listening: [{ id: "p-01", lines: [say("Man", "Good morning to you all."), say("Woman", "And a good evening to you.")] }] };
function folder(t) {
  const dir = mkdtempSync(join(tmpdir(), "make-audio-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, "private"));
  mkdirSync(join(dir, "content"));
  writeFileSync(join(dir, "private/exam-A.json"), JSON.stringify(EXAM));
  writeFileSync(join(dir, "content/c2-papers.json"), JSON.stringify(PAPERS));
  return dir;
}
const run = (dir, url, args = [], env = {}) => new Promise((done) => {
  const p = spawn(process.execPath, [TOOL, "--url", url, ...args], { cwd: dir, env: { ...process.env, ...env } });
  let out = "";
  p.stdout.on("data", (c) => (out += c));
  p.stderr.on("data", (c) => (out += c));
  p.on("close", (code) => done({ code, out }));
});
const mp3s = (dir) => ["private/audio", "audio/c2"].flatMap((d) => (existsSync(join(dir, d)) ? readdirSync(join(dir, d)).map((f) => `${d}/${f}`) : []));

test("a full run, then only what changed", { skip: noFfmpeg }, async (t) => {
  const s = await studio(t, { starting: 1 });
  const dir = folder(t);
  const first = await run(dir, s.url);
  assert.equal(first.code, 0, first.out);
  assert.match(first.out, /VoiceStudio démarre/);
  assert.match(first.out, /3 faits, 0 déjà à jour, 0 en échec/);
  assert.deepEqual(mp3s(dir), ["private/audio/T1.mp3", "private/audio/T4.mp3", "audio/c2/p-01.mp3"]);
  assert.equal(s.asked.length, 7);
  const real = readVoices(LIST, "kittentts").map((v) => v.id);
  for (const r of s.asked) {
    assert.deepEqual(Object.keys(r), ["model", "voice", "input", "response_format"]);
    assert.ok(r.model === "tts-1" && r.response_format === "wav" && real.includes(r.voice), JSON.stringify(r));
  }

  // The MP3 itself: mono, 64 kbps, 1 s at both ends, pauses of about 350 ms, even level.
  const mp3 = join(dir, "private/audio/T1.mp3");
  assert.match(spawnSync("ffmpeg", ["-i", mp3]).stderr.toString(), /Audio: mp3.*mono.*6[34] kb\/s/);
  const pcm = spawnSync("ffmpeg", ["-v", "error", "-i", mp3, "-f", "f32le", "-ac", "1", "-ar", String(RATE), "pipe:1"], { maxBuffer: 1e9 }).stdout;
  const samples = new Float32Array(pcm.buffer.slice(pcm.byteOffset, pcm.byteOffset + pcm.length - (pcm.length % 4)));
  const loud = Array.from({ length: Math.floor(samples.length / 240) }, (_, i) => samples.subarray(i * 240, i * 240 + 240).some((v) => Math.abs(v) > 0.01));
  const runs = [];
  loud.forEach((v, i) => (runs.at(-1)?.v === v ? runs.at(-1).n++ : runs.push({ v, n: 1, i })));
  const long = runs.filter((r) => r.n > 5);
  assert.deepEqual(long.map((r) => r.v), [false, true, false, true, false, true, false, true, false]);
  for (const r of [long[0], long.at(-1)]) assert.ok(Math.abs(r.n / 100 - 1) < 0.12, `end: ${r.n * 10} ms`);
  for (const r of [long[2], long[4], long[6]]) assert.ok(Math.abs(r.n / 100 - 0.35) < 0.12, `pause: ${r.n * 10} ms`);
  const levels = long.filter((r) => r.v).map((r) => loudness({ rate: RATE, samples: samples.subarray(r.i * 240, (r.i + r.n) * 240) }));
  assert.ok(Math.max(...levels) - Math.min(...levels) < 1, `levels: ${levels}`);

  // Nothing changed, and new voices do not change the old choices.
  s.asked.length = 0;
  s.list.voices.push(...["Olivia", "James", "Lucy", "Peter", "Grace", "Henry"].map((n, i) => profile(`new${i}`, n)));
  const again = await run(dir, s.url);
  assert.equal(again.code, 0, again.out);
  assert.match(again.out, /0 fait, 3 déjà à jour/);
  assert.equal(s.asked.length, 0);

  // Another engine (the built-in voices are gone): what is done stays done.
  const full = s.list;
  s.list = { voices: [alias("alloy")], engines: [] };
  const later = await run(dir, s.url);
  assert.equal(later.code, 0, later.out);
  assert.match(later.out, /0 fait, 3 déjà à jour, 0 en échec/);
  s.list = full;

  // Another voice chosen for one speaker: this recording only, the other speakers keep their voices.
  const made = () => JSON.parse(readFileSync(join(dir, "private/audio-state.json"), "utf8")).T1.voices;
  const old = made();
  const other = ["Olivia", "Lucy"].find((n, i) => old.Ann !== `new${i * 2}`);
  writeFileSync(join(dir, "private/voices.json"), JSON.stringify({ enregistrements: { T1: { Ann: other } } }));
  assert.match((await run(dir, s.url)).out, /1 fait, 2 déjà à jour/);
  assert.deepEqual(made(), { ...old, Ann: other === "Olivia" ? "new0" : "new2" });
  s.asked.length = 0;

  // One line rewritten: this recording only. Then --force, and the ids are not case-sensitive.
  const exam = structuredClone(EXAM);
  exam.listening[1].lines[0].en = "The tide was in and the boats were gone.";
  writeFileSync(join(dir, "private/exam-A.json"), JSON.stringify(exam));
  assert.match((await run(dir, s.url)).out, /1 fait, 2 déjà à jour/);
  assert.deepEqual(s.asked.map((r) => r.input), [exam.listening[1].lines[0].en]);
  s.asked.length = 0;
  assert.equal((await run(dir, s.url, ["--force", "--only", "P-01"])).code, 0);
  assert.deepEqual(s.asked.map((r) => r.input), PAPERS.listening[0].lines.map((l) => l.en));

  // An MP3 put there by hand is never replaced without --force.
  writeFileSync(join(dir, "private/audio/T4.mp3"), "my own recording");
  assert.match((await run(dir, s.url, ["--exam"])).out, /T4 · MP3 déjà là/);
  assert.equal(readFileSync(join(dir, "private/audio/T4.mp3"), "utf8"), "my own recording");
});

test("--dry-run shows the plan and the voices, asks for no sound and writes nothing", async (t) => {
  const s = await studio(t);
  const dir = folder(t);
  writeFileSync(join(dir, "private/voices.json"), `\uFEFF${JSON.stringify({ enregistrements: { T1: { Ann: "Bella" } } })}`);
  const { code, out } = await run(dir, s.url, ["--dry-run", "--exam"]);
  assert.equal(code, 0, out);
  assert.match(out, /T1 · 4 répliques · à faire\n {6}Ann = Bella \(femme\), Bob = \w+ \(homme\), Carl = \w+ \(homme\)/);
  assert.match(out, /Emma \[0f3a\] · femme/);
  assert.match(out, /2 à faire/);
  assert.ok(!/p-01|alloy/.test(out), out);
  assert.equal(s.asked.length, 0);
  assert.deepEqual(readdirSync(dir).sort(), ["content", "private"]);
  assert.deepEqual(readdirSync(join(dir, "private")).sort(), ["exam-A.json", "voices.json"]);
});

test("a failed line leaves no file; the other recordings are made; one more try when the engine failed", { skip: noFfmpeg }, async (t) => {
  const s = await studio(t);
  const dir = folder(t);
  const error = (status) => (res, json) => json(status, { error: { message: "Model not downloaded" } });
  const mute = (res) => res.writeHead(200).end(wav(silence(2)));
  s.next.push(error(400), error(503), null, mute, mute); // T1: refused at once · T4: made at the second try · p-01: silent twice
  const { code, out } = await run(dir, s.url);
  assert.equal(code, 1, out);
  assert.match(out, /T1 : VoiceStudio répond 400 : Model not downloaded/);
  assert.match(out, /p-01 : le son est muet/);
  assert.match(out, /1 fait, 0 déjà à jour, 2 en échec/);
  assert.deepEqual(mp3s(dir), ["private/audio/T4.mp3"]);
  s.next.push(error(200));
  assert.match((await run(dir, s.url, ["--only", "p-01"])).out, /1 fait/);
});

test("missing voices: the recording is not made and the user is told what to add", { skip: noFfmpeg }, async (t) => {
  const s = await studio(t);
  s.list = { voices: [alias("alloy"), alias("onyx"), profile("a1", "Emma"), profile("a2", "Voix 7")], engines: [] };
  const dir = folder(t);
  const { code, out } = await run(dir, s.url, ["--exam"]);
  assert.equal(code, 1, out);
  assert.match(out, /T1 : il manque une voix d'homme pour « Bob »/);
  assert.match(out, /au moins 1 voix de femme, 2 d'homme et 3 en tout/);
  assert.match(out, /femmes ou des hommes : Voix 7/);
  assert.deepEqual(mp3s(dir), ["private/audio/T4.mp3"]);
});

test("clear messages and exit code 1 when something is not ready", async (t) => {
  const s = await studio(t);
  const dir = folder(t);
  const fails = async (re, url, args, env) => {
    const { code, out } = await run(dir, url, args, env);
    assert.equal(code, 1, out);
    assert.match(out, re);
    assert.ok(!/ at .*\.mjs/.test(out), `stack trace: ${out}`);
  };
  await fails(/VoiceStudio ne répond pas[^]*Ouvre VoiceStudio/, "http://127.0.0.1:9", ["--dry-run"]);
  await fails(/Adresse refusée[^]*privés/, "http://example.com:3900");
  await fails(/Je ne comprends pas/, s.url, ["--dryrun"]);
  await fails(/Enregistrement inconnu : Z9/, s.url, ["--only", "Z9"]);
  // Every spelling of PATH: Windows does not mind the case, and spawn() would keep both.
  const nowhere = Object.fromEntries(Object.keys(process.env).filter((k) => /^path$/i.test(k)).map((k) => [k, dir]));
  await fails(/ffmpeg est introuvable[^]*winget install/, s.url, [], nowhere);
  writeFileSync(join(dir, "private/voices.json"), '{ "femmes": ["Emma", }');
  await fails(/voices\.json est mal écrit/, s.url, ["--dry-run"]);
  writeFileSync(join(dir, "private/voices.json"), '{ "femmes": ["nova"] }');
  await fails(/« nova » : VoiceStudio n'a pas cette voix/, s.url, ["--dry-run"]);
  assert.equal(s.asked.length, 0);
  assert.deepEqual(mp3s(dir), []);
});
