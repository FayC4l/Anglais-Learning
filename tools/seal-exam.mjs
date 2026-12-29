// Seals the C2 exam: checks private/exam-*.json, encrypts them (and private/audio/*.mp3) into content/exam-vault.json
// and audio/exam/, and writes the access codes and the answer keys for Faycal in private/ (never published).
// Usage: node tools/seal-exam.mjs [--new-codes]
import { readFileSync, readdirSync, writeFileSync, existsSync, mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { sealJson, sealBytes, wrapWithCode, newCode, toB64, fromB64 } from "../src/exam/crypto.js";
import { checkForm } from "./exam-check.mjs";

const pad = (n) => String(n).padStart(2, "0");
/** Devices remember the numbers already used: new codes go on from the last number, never from 01 again. */
export const makeCodes = (letter, n, after = []) => {
  const last = Math.max(0, ...after.map((c) => Number(c.slice(1, 3))));
  if (last + n > 99) throw new Error(`no number left for the ${letter} codes`);
  return Array.from({ length: n }, (_, i) => newCode(`${letter}${pad(last + i + 1)}`));
};

/** The published vault: `start` codes open the exam, `sign` codes validate a success. */
export async function buildVault({ forms, master, start, sign, audio = {} }) {
  const vault = { v: 1, forms: {}, audio, codes: [], sign: [] };
  for (const f of forms) vault.forms[f.id] = await sealJson(master, f, `form:${f.id}`);
  for (const c of start) vault.codes.push(await wrapWithCode(c, master));
  for (const c of sign) vault.sign.push(await wrapWithCode(c, new TextEncoder().encode("signed")));
  return vault;
}

const answerKey = (f) => {
  const L = "ABCDEFGH";
  const out = [`# Corrigé du sujet ${f.id}`, "", "Document privé : ne le montre à personne, ne le publie pas.", "", "## Reading & Use of English"];
  out.push(`- Part 1 : ${f.part1.gaps.map((g, i) => `${i + 1} ${g.choices[g.answer]}`).join(", ")}`);
  out.push(`- Part 2 : ${f.part2.gaps.map((g, i) => `${i + 1} ${g.answer.join("/")}`).join(", ")}`);
  out.push(`- Part 3 : ${f.part3.gaps.map((g, i) => `${i + 1} ${g.answer.join("/")}`).join(", ")}`);
  out.push("- Part 4 :", ...f.part4.map((t, i) => `  ${i + 1}. ${t.q.replace("___", `**${t.answer[0].replace("|", " ")}**`)}`));
  out.push("- Part 5 :", ...f.reading5.questions.map((q, i) => `  ${i + 1}. ${q.choices[q.answer]}`));
  out.push(`- Part 6 : ${f.reading6.answer.map((k, i) => `${i + 1} « ${f.reading6.options[k].split(" ").slice(0, 6).join(" ")}… »`).join(", ")}`);
  out.push(`- Part 7 : ${f.reading7.statements.map((s, i) => `${i + 1} ${s.answer}`).join(", ")}`, "", "## Listening");
  let n = 1;
  for (const rec of f.listening) for (const t of rec.tasks) {
    if (t.type === "mc") for (const q of t.questions) out.push(`- ${n++}. ${q.choices[q.answer]}`);
    if (t.type === "gap") for (const g of t.items) out.push(`- ${n++}. ${g.answer[0]}`);
    if (t.type === "match") for (const k of t.answer) out.push(`- ${n++}. ${t.options[k]}`);
  }
  out.push("", "L'ordre des choix (A, B, C…) change pour chaque candidat : fie-toi au texte des réponses.", "", `Lettres utilisées dans l'examen : ${L[0]} à ${L[7]}.`, "");
  return out.join("\n");
};

const codeSheet = (s) => `CODES DE L'EXAMEN FINAL C2 — Mission Bilingue
Document privé de Faycal. Ne le montre à personne et ne le publie pas.

1) CODES POUR COMMENCER (un code = un essai)
   Le candidat arrive à l'examen final et te demande un code. Donne-lui le premier qui n'est pas barré, puis barre-le.
   Le même code sert pour les 3 épreuves d'un même examen (il est redemandé si la page a été fermée entre deux épreuves).
   Écris à côté le prénom et la date.

${s.start.map((c) => `   [ ] ${c}     pour : ______________  le : __________`).join("\n")}

2) CODES POUR VALIDER UNE RÉUSSITE
   Quand un candidat a réussi les 3 épreuves, installe-toi à côté de lui : l'appli te guide (questions de contrôle,
   deux minutes d'oral, lecture de ses copies). Si tu es convaincu, tape toi-même un de ces codes : la récompense
   s'affiche. Sinon, ne tape rien.

${s.sign.map((c) => `   [ ] ${c}     pour : ______________  le : __________`).join("\n")}

Plus de codes ? Demande à Claude de lancer : node tools/seal-exam.mjs --new-codes
(les anciens codes cessent de marcher dès que le site est republié).
`;

if (import.meta.url === pathToFileURL(process.argv[1] || "").href) {
  const files = existsSync("private") ? readdirSync("private").filter((f) => /^exam-[A-Z]\.json$/.test(f)).sort() : [];
  if (!files.length) {
    console.error("No private/exam-*.json here: the exam can only be sealed on Faycal's computer.");
    process.exit(1);
  }
  const forms = files.map((f) => JSON.parse(readFileSync(join("private", f), "utf8")));
  const bad = forms.flatMap(checkForm);
  if (bad.length) {
    console.error(bad.join("\n"));
    process.exit(1);
  }
  const secretsFile = "private/exam-secrets.json";
  let secrets = existsSync(secretsFile) ? JSON.parse(readFileSync(secretsFile, "utf8")) : null;
  if (!secrets || process.argv.includes("--new-codes")) {
    secrets = { master: toB64(crypto.getRandomValues(new Uint8Array(32))), start: makeCodes("E", 20, secrets?.start), sign: makeCodes("V", 8, secrets?.sign) };
    writeFileSync(secretsFile, JSON.stringify(secrets, null, 1));
    writeFileSync("private/CODES-EXAMEN.txt", `\uFEFF${codeSheet(secrets).replace(/\n/g, "\r\n")}`);
  }
  const master = fromB64(secrets.master);
  // Recordings: sealed too, or they could be played (or transcribed) before the exam.
  const audio = {};
  const missing = [];
  rmSync("audio/exam", { recursive: true, force: true });
  for (const rec of forms.flatMap((f) => f.listening)) {
    const src = `private/audio/${rec.id}.mp3`;
    if (!existsSync(src)) {
      missing.push(rec.id);
      continue;
    }
    mkdirSync("audio/exam", { recursive: true });
    const { iv, data } = await sealBytes(master, readFileSync(src), `audio:${rec.id}`);
    const file = `audio/exam/${toB64(crypto.getRandomValues(new Uint8Array(9))).replace(/[^a-zA-Z0-9]/g, "")}.bin`;
    writeFileSync(file, data);
    audio[rec.id] = { file, iv, size: data.length };
  }
  const vault = await buildVault({ forms, master, start: secrets.start, sign: secrets.sign, audio });
  writeFileSync("content/exam-vault.json", JSON.stringify(vault));
  for (const f of forms) writeFileSync(`private/corrige-${f.id}.md`, answerKey(f));
  console.log(`sealed: forms ${forms.map((f) => f.id).join(", ")} · ${Object.keys(audio).length} recordings${missing.length ? ` (missing: ${missing.join(", ")}: read by the device's voices)` : ""} · ${secrets.start.length} start codes, ${secrets.sign.length} validation codes`);
}
