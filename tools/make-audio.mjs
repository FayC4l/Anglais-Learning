// Records the listening scripts with human-sounding voices, through VoiceStudio running on this computer:
// private/exam-*.json → private/audio/<id>.mp3 (sealed later by seal-exam.mjs), content/c2-papers.json → audio/c2/<id>.mp3.
// Usage: node tools/make-audio.mjs [--dry-run] [--exam | --practice] [--only A5,l-03] [--force] [--url http://localhost:3900]
// To choose the voices, private/voices.json (every key is optional; ids or names, as listed by --dry-run):
//   { "femmes": ["Emma"], "hommes": ["Daniel"], "enregistrements": { "A5": { "Helen": "Emma" } } }
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

const MAP_FILE = "private/voices.json";
const STATE_FILE = "private/audio-state.json"; // what each recording was made from: text, voices, size of the MP3
const VERSION = 1; // change it when the sound processing changes: every recording is then made again
const PAUSE = 0.35; // seconds between two lines
const EDGE = 1; // seconds of silence at both ends
const LEVEL = -20; // dB, level of every line
const USAGE = "Options : --dry-run (montre le plan), --exam, --practice, --only A5,l-03, --force, --url http://localhost:3900";

const sha = (x) => createHash("sha256").update(JSON.stringify(x)).digest("hex");
const sleep = (s) => new Promise((r) => setTimeout(r, s * 1000));
const readJson = (file) => JSON.parse(readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
const wordCount = (t) => (t.match(/[\p{L}\d'’-]+/gu) || []).length;
/** A problem the user can solve: shown without a stack trace, exit code 1. */
class Stop extends Error {}

// ---------- Voices ----------

const GENDER_WORDS = { f: "female femme woman girl fille dame lady", m: "male homme man boy garçon monsieur" };
const FIRST_NAMES = {
  f: "samantha karen moira tessa zira susan jenny aria libby sonia hazel victoria serena kate martha catherine fiona allison ava joelle emma clara natasha bella luna rosie kiki alice isabella lily sarah jessica nicole rachel grace olivia sophie sophia charlotte amelia ella mia chloe lucy anna maria marie julie claire helen nadia ruth imogen laura lisa linda amy emily hannah megan jane mary elizabeth margaret diana eva nina zoe julia",
  m: "daniel david mark george ryan guy arthur aaron fred oliver thomas rishi james gordon liam nathan evan william tom jasper bruno hugo leo adam eric michael lewis john paul peter jack harry henry edward charles robert richard brian kevin steve steven andrew matthew luke ben benjamin joseph joshua jacob ethan noah lucas marcus mateo tobias tomas simon martin max oscar philip patrick sean pierre louis nicolas antoine",
};
const lookup = (lists, words) => words.map((w) => Object.keys(lists).find((g) => lists[g].split(" ").includes(w))).find(Boolean) || "";

/** "f", "m" or "" (unknown): VoiceStudio does not say it, but the name often does (Emma, af_heart, M3, voice-2-f…). */
export function voiceGender({ id, name, type }) {
  // The id of a saved voice is random: only the ids of built-in voices mean something.
  const text = type === "preset" ? `${name} ${id}` : name;
  const code = type === "preset" && id.match(/^[a-z]([fm])_|^([FM])\d+$|[-_]([fm])$/);
  if (code) return (code[1] || code[2] || code[3]).toLowerCase();
  const words = text.toLowerCase().split(/[^\p{L}]+/u);
  return lookup(GENDER_WORDS, words) || lookup(FIRST_NAMES, words);
}

const ENGLISH = /^(auto$|en([-_ ]|$)|english)/i;
const foreignId = (id) => /^[^ab][fm]_/.test(id) || /(^|-)(?!en)[a-z]{2}_[A-Z]{2}/.test(id);
/**
 * The voices VoiceStudio really has: the saved ones, then the built-in ones of the active engine.
 * The OpenAI names (alloy, nova…) are left out: they all speak with one and the same default voice.
 */
export function readVoices(body, engine) {
  const saved = (body?.voices || []).filter((v) => v.type !== "openai_alias").map((v) => ({ id: v.voice_id || v.id, name: v.name || v.voice_id || v.id, type: "profile", english: !v.language || ENGLISH.test(v.language) }));
  const active = (body?.engines || []).find((e) => e.id === engine);
  const own = (active?.preset_voices || []).map((id) => ({ id, name: active.preset_voice_names?.[id] || id, type: "preset", english: !foreignId(id) }));
  return [...saved, ...own].filter((v) => v.id).map((v) => ({ ...v, gender: voiceGender(v) }));
}

/** Applies private/voices.json: gender and order of the listed voices, and the voices imposed on a speaker. */
export function applyChoices(voices, map, recs) {
  const bad = [];
  const list = voices.map((v) => ({ ...v }));
  const same = (a, b) => String(a).trim().toLowerCase() === String(b).trim().toLowerCase();
  const find = (ref) => {
    const byName = list.filter((v) => same(v.name, ref));
    const v = list.find((x) => x.id === ref) || (byName.length === 1 ? byName[0] : null);
    if (!v) bad.push(byName.length ? `« ${ref} » : plusieurs voix portent ce nom, mets l'identifiant` : `« ${ref} » : VoiceStudio n'a pas cette voix`);
    return v;
  };
  for (const [key, gender] of [["femmes", "f"], ["hommes", "m"]]) {
    [map[key] || []].flat().forEach((ref, rank) => {
      const v = find(ref);
      if (v?.rank !== undefined) bad.push(`« ${ref} » est écrite deux fois`);
      else if (v) Object.assign(v, { gender, rank });
    });
  }
  const roles = {};
  for (const [id, cast] of Object.entries(map.enregistrements || {})) {
    const rec = recs.find((r) => r.id === id);
    if (!rec) bad.push(`l'enregistrement « ${id} » n'existe pas`);
    else for (const [w, ref] of Object.entries(cast)) {
      if (!speakers(rec).includes(w)) bad.push(`${id} : personne ne s'appelle « ${w} » (${speakers(rec).join(", ")})`);
      else (roles[id] ||= {})[w] = find(ref);
    }
  }
  for (const key of Object.keys(map)) if (!["femmes", "hommes", "enregistrements"].includes(key)) bad.push(`« ${key} » n'est pas prévu (femmes, hommes, enregistrements)`);
  return { voices: list, roles, bad };
}

export const speakers = (rec) => [...new Set(rec.lines.map((l) => l.who))];
/** Same rule as playRecording (src/screens/exam.js): the cast, else a guess, else "" (man or woman, no matter). */
export const speakerGender = (rec, w) => rec.cast?.[w] || (/^(woman|ruth)$/i.test(w) ? "f" : /^(man|mateo)$/i.test(w) ? "m" : "");

/**
 * One voice per speaker, never the same twice in a recording: first the voices imposed by the user, then those of the
 * last time (`before`: speaker → id), then the voices listed by the user, then a draw that always gives the same result.
 */
export function castRecording(rec, voices, roles = {}, before = {}) {
  const cast = {};
  const bad = [];
  const names = speakers(rec);
  const taken = (v) => Object.values(cast).includes(v);
  const fits = (v, g) => (v.english || v.rank !== undefined) && (!g || v.gender === g) && !taken(v);
  const count = (g) => Object.values(cast).filter((v) => v.gender === g).length;
  for (const w of names) {
    if (!roles[w]) continue;
    if (taken(roles[w])) bad.push(`${rec.id} : la voix « ${roles[w].name} » sert à deux personnes`);
    cast[w] = roles[w];
  }
  const listed = new Set(voices.filter((v) => v.rank !== undefined).map((v) => v.gender));
  for (const w of names.filter((x) => !cast[x])) {
    const v = voices.find((x) => x.id === before[w]);
    if (v && !listed.has(v.gender) && fits(v, speakerGender(rec, w))) cast[w] = v;
  }
  // Speakers whose gender is known choose first; the others take the gender heard least so far (easier to tell apart).
  const rest = names.filter((x) => !cast[x]).sort((a, b) => !speakerGender(rec, a) - !speakerGender(rec, b));
  for (const w of rest) {
    const g = speakerGender(rec, w);
    const draw = (v) => sha([rec.id, v.id]);
    const order = (a, b) => (g ? 0 : count(a.gender) - count(b.gender)) || (a.rank ?? 1e3) - (b.rank ?? 1e3) || (draw(a) < draw(b) ? -1 : 1);
    const v = voices.filter((x) => fits(x, g)).sort(order)[0];
    if (v) cast[w] = v;
    else bad.push(`${rec.id} : il manque une voix${g === "f" ? " de femme" : g === "m" ? " d'homme" : ""} pour « ${w} »`);
  }
  return { cast, bad };
}

/** Changes as soon as a line or a speaker changes. */
export const fingerprint = (rec) => sha([VERSION, rec.lines.map((l) => [l.who, l.en])]);

// ---------- Sound ({ rate, samples }: one channel, -1 to 1) ----------

const READERS = {
  "1/8": (b, p) => (b[p] - 128) / 128,
  "1/16": (b, p) => b.readInt16LE(p) / 32768,
  "1/24": (b, p) => b.readIntLE(p, 3) / 8388608,
  "1/32": (b, p) => b.readInt32LE(p) / 2147483648,
  "3/32": (b, p) => b.readFloatLE(p),
  "3/64": (b, p) => b.readDoubleLE(p),
};
export function readWav(b) {
  if (b.length < 12 || b.toString("latin1", 0, 4) !== "RIFF" || b.toString("latin1", 8, 12) !== "WAVE") throw new Error("ce n'est pas un son WAV");
  let fmt;
  let data;
  for (let p = 12; p + 8 <= b.length && !data; ) {
    const id = b.toString("latin1", p, p + 4);
    const size = b.readUInt32LE(p + 4);
    const from = p + 8;
    const open = id === "data" && (size === 0 || size >= 0x7fffff00); // a WAV sent while it is made does not know its size
    if (!open && from + size > b.length) throw new Error("le son WAV est coupé");
    if (id === "fmt ") {
      const format = b.readUInt16LE(from);
      fmt = { format: format === 0xfffe ? b.readUInt16LE(from + 24) : format, channels: b.readUInt16LE(from + 2), rate: b.readUInt32LE(from + 4), bits: b.readUInt16LE(from + 14) };
    }
    if (id === "data") data = b.subarray(from, open ? b.length : from + size);
    p = from + size + (size % 2);
  }
  const read = fmt && READERS[`${fmt.format}/${fmt.bits}`];
  if (!read || !data || !fmt.channels || !fmt.rate) throw new Error("ce son WAV est illisible");
  const step = fmt.bits / 8;
  const samples = new Float32Array(Math.floor(data.length / (step * fmt.channels)));
  for (let i = 0; i < samples.length; i++) {
    for (let c = 0; c < fmt.channels; c++) samples[i] += read(data, (i * fmt.channels + c) * step) / fmt.channels;
  }
  return { rate: fmt.rate, samples };
}

const FRAME = 0.02;
const mean = (l) => l.reduce((a, b) => a + b, 0) / l.length;
/** Power of the sound, one value every 20 ms. */
function powers({ rate, samples }) {
  const n = Math.round(rate * FRAME);
  return Array.from({ length: Math.ceil(samples.length / n) }, (_, i) => mean(Array.from(samples.subarray(i * n, (i + 1) * n), (v) => v * v)));
}
/** Level of the voice in dB; the pauses inside the line do not count. -Infinity for a silence. */
export function loudness(sound) {
  const p = powers(sound).filter((x) => x > 1e-6);
  if (!p.length) return -Infinity;
  const gate = mean(p) / 10;
  return 10 * Math.log10(mean(p.filter((x) => x > gate)));
}
/** Removes the silence before and after the voice (keeps 40 ms), with a very short fade against clicks. */
export function trim(sound) {
  const { rate, samples } = sound;
  const p = powers(sound);
  const floor = 10 ** ((loudness(sound) - 35) / 10);
  const n = Math.round(rate * FRAME);
  const out = samples.slice(Math.max(0, p.findIndex((x) => x > floor) - 2) * n, (p.findLastIndex((x) => x > floor) + 3) * n);
  const fade = Math.min(Math.round(rate * 0.005), out.length >> 1);
  for (let i = 0; i < fade; i++) {
    out[i] *= i / fade;
    out[out.length - 1 - i] *= i / fade;
  }
  return { rate, samples: out };
}
export function resample({ rate, samples }, to) {
  if (rate === to) return { rate, samples };
  const last = samples.length - 1;
  const out = Float32Array.from({ length: Math.round((samples.length * to) / rate) }, (_, i) => {
    const x = Math.min(last, (i * rate) / to);
    const a = samples[Math.floor(x)];
    return a + (samples[Math.ceil(x)] - a) * (x % 1);
  });
  return { rate: to, samples: out };
}
/** One recording: silence, the lines at the same level with a pause between them, silence. */
export function joinLines(sounds) {
  const rate = Math.max(...sounds.map((s) => s.rate));
  const parts = sounds.map((s) => trim(resample(s, rate)));
  const edge = Math.round(EDGE * rate);
  const pause = Math.round(PAUSE * rate);
  const samples = new Float32Array(2 * edge + pause * (parts.length - 1) + parts.reduce((n, s) => n + s.samples.length, 0));
  let at = edge;
  for (const s of parts) {
    const gain = 10 ** ((LEVEL - loudness(s)) / 20);
    samples.set(s.samples.map((v) => v * gain), at);
    at += s.samples.length + pause;
  }
  return { rate, samples };
}
/** What is wrong with the sound of a line ("" when nothing is): silent, or too short for somebody to have read it. */
export function defect(sound, text) {
  if (!sound.samples.every(Number.isFinite)) return "le son est illisible";
  if (loudness(sound) < -50) return "le son est muet";
  const { rate, samples } = trim(sound);
  return samples.length / rate < (wordCount(text) / 400) * 60 ? "le son est trop court pour le texte" : "";
}

// ---------- VoiceStudio ----------

/** The exam is private: its texts only go to a program of this computer. */
export function isLocal(url) {
  try {
    const u = new URL(url);
    return u.protocol === "http:" && /^(localhost|127(\.\d+){3}|\[::1\])$/.test(u.hostname);
  } catch {
    return false;
  }
}

/** One HTTP call. Redirects are not followed; fetch() is not used because it gives up after five minutes. */
function ask(base, path, body, seconds = 30) {
  return new Promise((resolve, reject) => {
    const options = { agent: false, method: body ? "POST" : "GET", headers: body ? { "Content-Type": "application/json" } : {}, signal: AbortSignal.timeout(seconds * 1000) };
    const req = request(new URL(path, base), options, (res) => {
      const chunks = [];
      res.on("data", (c) => chunks.push(c));
      res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, bytes: Buffer.concat(chunks) }));
      res.on("error", reject);
    });
    req.on("error", reject);
    req.end(body && JSON.stringify(body));
  });
}
const parse = (bytes) => {
  try {
    return JSON.parse(bytes.toString("utf8"));
  } catch {
    return null;
  }
};
/** The explanation inside an error answer. */
function reason(bytes) {
  const body = parse(bytes);
  const said = body?.error?.message || body?.detail || body?.message;
  if (said) return (typeof said === "string" ? said : JSON.stringify(said)).slice(0, 300);
  const text = bytes.toString("utf8", 0, 200).trim();
  return /^[^\p{C}\uFFFD]+$/u.test(text) ? text : `réponse de ${bytes.length} octets`;
}
/** Checks an answer before it is used (an error can also come with a 200): { sound } or { bad }. */
export function judge({ status, bytes }, text) {
  if (status !== 200) return { bad: `VoiceStudio répond ${status} : ${reason(bytes)}` };
  let sound;
  try {
    sound = readWav(bytes);
  } catch (e) {
    return { bad: `${e.message} (${reason(bytes)})` };
  }
  const bad = defect(sound, text);
  return bad ? { bad } : { sound };
}

const noAnswer = (base) => `VoiceStudio ne répond pas à l'adresse ${base}.
  1. Ouvre VoiceStudio sur cet ordinateur et attends qu'il soit prêt.
  2. Vérifie dans ton navigateur que ${new URL("/health", base)} affiche "status": "ok".
  3. Relance la même commande (autre adresse : --url http://localhost:PORT).`;

/** Waits until VoiceStudio is ready; returns its active engine ("" if it does not say). */
async function connect(base) {
  let unknown = 5; // the first answers may not name the engine yet
  for (let i = 0; i < 90; i++) {
    const r = await ask(base, "/health").catch(() => null);
    if (!r) throw new Stop(noAnswer(base));
    if (r.status !== 200 && r.status !== 503) throw new Stop(`VoiceStudio répond ${r.status} à ${new URL("/health", base)} : ${reason(r.bytes)}`);
    const engine = parse(r.bytes)?.engine;
    if (r.status === 200 && (engine || !unknown--)) return engine || "";
    if (i === 0 && r.status === 503) console.log("VoiceStudio démarre, j'attends…");
    await sleep(1);
  }
  throw new Stop("VoiceStudio démarre encore après une minute et demie. Attends qu'il soit prêt, puis relance.");
}

/** The sound of one line. A second try when the engine failed; not when the request itself is refused (4xx). */
async function speak(base, voice, text) {
  for (let again = true; ; again = false) {
    const r = await ask(base, "/v1/audio/speech", { model: "tts-1", voice, input: text, response_format: "wav" }, 1800).catch((e) => {
      throw new Stop(`VoiceStudio ne répond plus (${e.code || e.message}). Rouvre-le, puis relance la même commande : ce qui est fini est gardé.`);
    });
    const { sound, bad } = judge(r, text);
    if (!bad) return sound;
    if (!again || (r.status >= 400 && r.status < 500 && r.status !== 429)) throw new Error(bad);
    await sleep(Math.min(30, Number(r.headers["retry-after"] ?? 1)));
  }
}

// ---------- Files ----------

const hasFfmpeg = () => !spawnSync("ffmpeg", ["-version"]).error;
/** Mono MP3, 64 kbps; the limiter only holds back rare peaks. Renamed once complete: never half a recording. */
function writeMp3({ rate, samples }, file) {
  const tmp = `${file}.tmp`;
  mkdirSync(dirname(file), { recursive: true });
  const args = ["-v", "error", "-y", "-f", "f32le", "-ar", String(rate), "-ac", "1", "-i", "pipe:0", "-af", "alimiter=limit=0.9:level=false", "-c:a", "libmp3lame", "-b:a", "64k", "-f", "mp3", tmp];
  const r = spawnSync("ffmpeg", args, { input: Buffer.from(samples.buffer, samples.byteOffset, samples.byteLength) });
  if (r.error || r.status !== 0) {
    rmSync(tmp, { force: true });
    throw new Error(`ffmpeg a échoué : ${r.error?.message || r.stderr.toString().trim().slice(0, 300)}`);
  }
  renameSync(tmp, file);
}

function readOptions(argv) {
  const flag = { type: "boolean" };
  try {
    const { values, positionals } = parseArgs({ args: argv, allowPositionals: true, options: { "dry-run": flag, exam: flag, practice: flag, force: flag, help: flag, only: { type: "string", multiple: true }, url: { type: "string" } } });
    // PowerShell turns « --only A5,l-03 » into two words: the second one is an id too.
    const only = [...(values.only || []), ...positionals].join(",").split(/[,\s]+/).filter(Boolean);
    return { ...values, only, url: values.url || "http://localhost:3900" };
  } catch {
    throw new Stop(`Je ne comprends pas cette commande.\n${USAGE}`);
  }
}

/** The recordings asked for: [{ rec, file }]. */
function findRecordings({ exam, practice, only }) {
  const forms = existsSync("private") ? readdirSync("private").filter((f) => /^exam-[A-Z]\.json$/.test(f)).sort() : [];
  const list = [];
  if (exam || !practice) {
    if (exam && !forms.length) throw new Stop("Aucun sujet private/exam-A.json ici : lance la commande dans le dossier du projet, sur l'ordinateur de Faycal.");
    for (const f of forms) for (const rec of readJson(join("private", f)).listening) list.push({ rec, file: `private/audio/${rec.id}.mp3` });
  }
  if (practice || !exam) {
    if (!existsSync("content/c2-papers.json")) throw new Stop("content/c2-papers.json est introuvable : lance la commande dans le dossier du projet.");
    for (const rec of readJson("content/c2-papers.json").listening) list.push({ rec, file: `audio/c2/${rec.id}.mp3` });
  }
  const unknown = only.filter((id) => !list.some((x) => x.rec.id.toLowerCase() === id.toLowerCase()));
  if (unknown.length) throw new Stop(`Enregistrement inconnu : ${unknown.join(", ")}.\nLes identifiants possibles : ${list.map((x) => x.rec.id).join(", ")}`);
  return list.map((x) => ({ ...x, wanted: !only.length || only.some((id) => id.toLowerCase() === x.rec.id.toLowerCase()) }));
}

function readMap() {
  if (!existsSync(MAP_FILE)) return {};
  try {
    return readJson(MAP_FILE) || {};
  } catch (e) {
    throw new Stop(`${MAP_FILE} est mal écrit (virgule ou guillemet en trop ou manquant ?) : ${e.message}`);
  }
}

/** What to do with a recording: "faire", "à jour" or "à la main" (an MP3 that does not come from here). `made`: its line in STATE_FILE. */
function statusOf({ rec, file, cast }, made, voices, roles = {}, force = false) {
  if (force || !existsSync(file)) return "faire";
  if (!made || made.size !== statSync(file).size) return "à la main";
  // A voice deleted since then (or another engine) is no reason to redo a good recording, unless the user chose a voice.
  const gone = (w) => !roles[w] && cast[w]?.rank === undefined && !voices.some((v) => v.id === made.voices[w]);
  return made.text === fingerprint(rec) && speakers(rec).every((w) => cast[w]?.id === made.voices[w] || gone(w)) ? "à jour" : "faire";
}

// ---------- Command ----------

const GENDER = { f: "femme", m: "homme", "": "genre inconnu" };
const STATUS = { faire: "à faire", impossible: "impossible", "à jour": "déjà à jour", "à la main": "MP3 déjà là, pas fait par cet outil : gardé (--force pour le remplacer)" };
const castLine = ({ rec, cast }) => speakers(rec).map((w) => `${w} = ${cast[w] ? `${cast[w].name} (${GENDER[cast[w].gender]})` : "?"}`).join(", ");

/** Voices that are missing, and how to get them. */
function helpVoices(jobs, voices) {
  const most = (g) => Math.max(...jobs.map(({ rec }) => speakers(rec).filter((w) => speakerGender(rec, w) === g).length));
  const total = Math.max(...jobs.map(({ rec }) => speakers(rec).length));
  const unknown = voices.filter((v) => !v.gender);
  console.error(`Il faut au moins ${most("f")} voix de femme, ${most("m")} d'homme et ${total} en tout. Crée-les dans VoiceStudio (en anglais), avec un prénom clair.`);
  if (unknown.length) console.error(`Je ne sais pas si ces voix sont des femmes ou des hommes : ${unknown.map((v) => v.name).join(", ")}. Range-les dans ${MAP_FILE} : { "femmes": ["…"], "hommes": ["…"] }`);
}

async function record({ rec, cast, file }, base, state) {
  process.stdout.write(`${rec.id} · ${castLine({ rec, cast })} `);
  const sounds = [];
  for (const l of rec.lines) {
    sounds.push(await speak(base, cast[l.who].id, l.en));
    process.stdout.write(".");
  }
  const sound = joinLines(sounds);
  writeMp3(sound, file);
  const { size } = statSync(file);
  state[rec.id] = { text: fingerprint(rec), size, voices: Object.fromEntries(speakers(rec).map((w) => [w, cast[w].id])) };
  mkdirSync("private", { recursive: true });
  writeFileSync(STATE_FILE, JSON.stringify(state, null, 1));
  const s = Math.round(sound.samples.length / sound.rate);
  console.log(` ${Math.floor(s / 60)} min ${String(s % 60).padStart(2, "0")} s, ${Math.round(size / 1024)} Ko → ${file}`);
}

async function main(argv) {
  const opts = readOptions(argv);
  if (opts.help) return void console.log(USAGE);
  if (!isLocal(opts.url)) throw new Stop(`Adresse refusée : ${opts.url}\nLes textes de l'examen sont privés : ils ne partent que vers cet ordinateur (exemple : --url http://localhost:3900).`);
  const all = findRecordings(opts);
  if (!hasFfmpeg()) {
    const msg = "ffmpeg est introuvable : c'est lui qui fabrique les MP3. Installe-le (winget install Gyan.FFmpeg), ferme et rouvre le terminal, puis relance.";
    if (!opts["dry-run"]) throw new Stop(msg);
    console.log(`Attention : ${msg}\n`);
  }

  const engine = await connect(opts.url);
  const r = await ask(opts.url, "/v1/audio/voices", null, 300).catch(() => null);
  if (!r) throw new Stop(noAnswer(opts.url));
  const body = parse(r.bytes);
  if (r.status !== 200 || !Array.isArray(body?.voices)) throw new Stop(`VoiceStudio n'a pas donné la liste de ses voix (${r.status}) : ${reason(r.bytes)}`);
  const known = readVoices(body, engine);
  console.log(`VoiceStudio : moteur ${engine || "inconnu"}, ${known.length} voix.`);
  if (opts["dry-run"]) for (const v of known) console.log(`  ${v.name}${v.name === v.id ? "" : ` [${v.id}]`} · ${GENDER[v.gender]}${v.english ? "" : " · pas anglaise : seulement si tu la choisis"}`);
  // The choices are checked against every recording, even when only some of them are made.
  const { voices, roles, bad } = applyChoices(known, readMap(), findRecordings({ only: [] }).map((x) => x.rec));
  if (bad.length) throw new Stop(`À corriger dans ${MAP_FILE} (--dry-run montre les voix) :\n${bad.map((b) => `  - ${b}`).join("\n")}`);

  const state = existsSync(STATE_FILE) ? readJson(STATE_FILE) : {};
  const jobs = all.filter((x) => x.wanted).map((x) => {
    const { id } = x.rec;
    const job = { ...x, ...castRecording(x.rec, voices, roles[id], state[id]?.voices) };
    const status = statusOf(job, state[id], voices, roles[id], opts.force);
    return { ...job, status: status === "faire" && job.bad.length ? "impossible" : status };
  });
  const [todo, manual, impossible] = ["faire", "à la main", "impossible"].map((s) => jobs.filter((j) => j.status === s));
  if (opts["dry-run"]) {
    console.log("\nPlan (rien n'est enregistré) :");
    for (const j of jobs) console.log(`  ${j.rec.id} · ${j.rec.lines.length} réplique${j.rec.lines.length > 1 ? "s" : ""} · ${STATUS[j.status]}${/faire|impossible/.test(j.status) ? `\n      ${castLine(j)}` : ""}`);
  }

  let failed = 0;
  let inRow = 0;
  if (!opts["dry-run"]) {
    for (const j of manual) console.log(`${j.rec.id} · ${STATUS[j.status]}`);
    for (const j of todo) {
      try {
        await record(j, opts.url, state);
        inRow = 0;
      } catch (e) {
        console.log(" ÉCHEC");
        if (e instanceof Stop) throw e;
        console.error(`${j.rec.id} : ${e.message}`);
        failed++;
        if (++inRow === 3) throw new Stop("Trois échecs de suite : je m'arrête. Essaie une phrase dans VoiceStudio avec la même voix, puis relance.");
      }
    }
  }
  if (impossible.length) {
    console.error(`\n${impossible.flatMap((j) => j.bad).join("\n")}`);
    helpVoices(jobs, voices);
  }
  const done = todo.length - failed;
  const upToDate = jobs.length - impossible.length - todo.length - manual.length;
  console.log(`\n${opts["dry-run"] ? `${todo.length} à faire` : `${done} fait${done > 1 ? "s" : ""}`}, ${upToDate} déjà à jour, ${failed + impossible.length} en échec.`);
  if (done && !opts["dry-run"]) {
    const sealed = todo.some((j) => j.file.startsWith("private/"));
    console.log(`Écoute-les, puis publie-les : ${sealed ? "node tools/seal-exam.mjs, puis " : ""}npm run build.`);
  }
  if (failed || impossible.length) process.exitCode = 1;
}

if (import.meta.url === pathToFileURL(process.argv[1] || "").href) {
  try {
    await main(process.argv.slice(2));
  } catch (e) {
    if (!(e instanceof Stop)) throw e;
    console.error(`\n${e.message}`);
    process.exitCode = 1;
  }
}
