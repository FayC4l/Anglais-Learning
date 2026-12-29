// The C2 exam: papers, official Cambridge conversion, marking, and the checks shown to Faycal. Pure (no DOM).
import { clean, forms, matches } from "../answer.js";

/** Papers in the order they are sat. All three are always sat: only the final score decides. */
export const PAPERS = {
  R: { id: "R", title: "Reading & Use of English", minutes: 90, skills: ["reading", "uoe"], fr: "7 parties, 53 questions : textes à trous, transformations, trois longs textes." },
  L: { id: "L", title: "Listening", minutes: 50, skills: ["listening"], fr: "4 parties, 30 questions. Chaque enregistrement passe deux fois, sans pause ni retour." },
  W: { id: "W", title: "Writing", minutes: 90, skills: ["writing"], fr: "2 textes : un essai obligatoire (240-280 mots), puis un sujet au choix (280-320 mots)." },
};
export const ORDER = ["R", "L", "W"];
/** Where C2 starts on the Cambridge English Scale. */
export const PASS = 200;
/** The final exam is won from this score: the average of the four skills, in % of the marks (C2 starts around 60 %). */
export const PASS_PERCENT = 80;

export const SKILLS = {
  // [raw mark, scale]: Cambridge English, "Converting practice test scores to Cambridge English Scale scores" (C2 Proficiency).
  reading: { name: "Reading", max: 44, anchors: [[0, 120], [14, 162], [22, 180], [28, 200], [36, 220], [44, 230]] },
  uoe: { name: "Use of English", max: 28, anchors: [[0, 120], [9, 162], [13, 180], [17, 200], [22, 220], [28, 230]] },
  listening: { name: "Listening", max: 30, anchors: [[0, 120], [10, 162], [14, 180], [18, 200], [24, 220], [30, 230]] },
  writing: { name: "Writing", max: 40, anchors: [[0, 120], [10, 162], [16, 180], [24, 200], [34, 220], [40, 230]] },
};

/** Marks (out of `max`) → Cambridge English Scale. Rounded down: 199.6 is not 200. */
export function scaleOf(skill, marks, max = SKILLS[skill].max) {
  const x = max ? (marks / max) * SKILLS[skill].max : 0;
  const pts = SKILLS[skill].anchors;
  for (let i = 1; i < pts.length; i++) {
    const [x0, y0] = pts[i - 1];
    const [x1, y1] = pts[i];
    if (x <= x1) return Math.floor(y0 + ((x - x0) / (x1 - x0)) * (y1 - y0) + 1e-9);
  }
  return 230;
}
/** Overall score: the average of the skills, as at Cambridge (Speaking is checked in person). */
export const overall = (scales) => Math.round(scales.reduce((s, x) => s + x, 0) / scales.length);

// ---------- The sheet: same exam, choices in another order for each candidate ----------

export function rng(seed) {
  let a = 2166136261;
  for (const c of String(seed)) a = Math.imul(a ^ c.charCodeAt(0), 16777619);
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function order(n, rand) {
  const p = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [p[i], p[j]] = [p[j], p[i]];
  }
  return p;
}
const mixChoices = (q, rand) => {
  const p = order(q.choices.length, rand);
  return { ...q, choices: p.map((k) => q.choices[k]), answer: p.indexOf(q.answer) };
};
const mixOptions = (t, rand) => {
  const p = order(t.options.length, rand);
  return { ...t, options: p.map((k) => t.options[k]), answer: t.answer.map((a) => p.indexOf(a)) };
};

/** The exam as this candidate sees it: "the answer to 3 is B" is useless to somebody else. */
export function makeSheet(form, seed) {
  const r = rng(seed);
  return {
    ...form,
    part1: { ...form.part1, gaps: form.part1.gaps.map((g) => mixChoices(g, r)) },
    reading5: { ...form.reading5, questions: form.reading5.questions.map((q) => mixChoices(q, r)) },
    reading6: mixOptions(form.reading6, r),
    listening: form.listening.map((rec) => ({
      ...rec,
      tasks: rec.tasks.map((t) => (t.type === "mc" ? { ...t, questions: t.questions.map((q) => mixChoices(q, r)) } : t.type === "match" ? mixOptions(t, r) : t)),
    })),
  };
}

// ---------- Marking ----------

const words = (s) => clean(s).split(" ").filter(Boolean).length;
/** Length of a Part 4 answer the way Cambridge counts it: a contraction is two words ("cannot" is one). */
export const countPart4 = (s) => words(s) + (String(s).replace(/[’`´]/g, "'").match(/\w'(?:t|re|ve|ll|d|m)\b/gi) || []).length - (String(s).match(/\bcan['’]t\b/gi) || []).length;

const squash = (s) => clean(s).replace(/\bcan not\b/g, "cannot");
const allForms = (s) => [...forms(s)].map((f) => f.replace(/\bcan not\b/g, "cannot"));

/** Key word transformation: 2 marks, or 1 when one half is right. Key word unchanged, 3 to 8 words. */
export function markPart4(typed, item) {
  if (!squash(typed)) return 0;
  if (!squash(typed).split(" ").includes(item.key.toLowerCase())) return 0;
  const n = countPart4(typed);
  if (n < 3 || n > 8) return 0;
  const mine = allForms(typed);
  let best = 0;
  for (const a of item.answer) {
    let [x, y] = a.split("|");
    if (y === undefined) {
      // Practice items do not say where their halves meet: in the middle.
      const w = x.split(" ");
      [x, y] = [w.slice(0, Math.ceil(w.length / 2)).join(" "), w.slice(Math.ceil(w.length / 2)).join(" ")];
    }
    for (const full of allForms(`${x} ${y}`)) if (mine.includes(full)) return 2;
    for (const f of mine) {
      if (allForms(x).some((h) => f.startsWith(`${h} `)) || allForms(y).some((h) => f.endsWith(` ${h}`))) best = 1;
    }
  }
  return best;
}

/** One-word gaps: exact spelling, and really one word. */
export const markWord = (typed, accepted) => (words(typed) >= 1 && words(typed) <= 2 && matches(typed, accepted) ? 1 : 0);
/** Sentence completion (Listening): exact words heard; a leading article does not matter. */
export const markHeard = (typed, accepted) => {
  const s = clean(typed).replace(/^(a|an|the|some) /, "");
  return s && matches(s, accepted) ? 1 : 0;
};
const markIndex = (v, answer) => (v !== "" && v != null && Number(v) === answer ? 1 : 0);

export const R_PARTS = [
  { id: "part1", title: "Part 1", name: "Multiple-choice cloze", skill: "reading", each: 1, count: (s) => s.part1.gaps.length },
  { id: "part2", title: "Part 2", name: "Open cloze", skill: "uoe", each: 1, count: (s) => s.part2.gaps.length },
  { id: "part3", title: "Part 3", name: "Word formation", skill: "uoe", each: 1, count: (s) => s.part3.gaps.length },
  { id: "part4", title: "Part 4", name: "Key word transformation", skill: "uoe", each: 2, count: (s) => s.part4.length },
  { id: "reading5", title: "Part 5", name: "Multiple choice", skill: "reading", each: 2, count: (s) => s.reading5.questions.length },
  { id: "reading6", title: "Part 6", name: "Gapped text", skill: "reading", each: 2, count: (s) => s.reading6.answer.length },
  { id: "reading7", title: "Part 7", name: "Multiple matching", skill: "reading", each: 1, count: (s) => s.reading7.statements.length },
];

/** Marks of each question of a Reading & Use of English part. */
export function markReadingPart(id, sheet, a = []) {
  if (id === "part1") return sheet.part1.gaps.map((g, i) => markIndex(a[i], g.answer));
  if (id === "part2" || id === "part3") return sheet[id].gaps.map((g, i) => markWord(a[i] || "", g.answer));
  if (id === "part4") return sheet.part4.map((t, i) => markPart4(a[i] || "", t));
  if (id === "reading5") return sheet.reading5.questions.map((q, i) => markIndex(a[i], q.answer) * 2);
  if (id === "reading6") return sheet.reading6.answer.map((k, i) => markIndex(a[i], k) * 2);
  return sheet.reading7.statements.map((s, i) => (a[i] === s.answer ? 1 : 0));
}
/** Marks of each question of a recording (all its tasks one after the other). */
export function markRecording(rec, a = []) {
  let i = 0;
  return rec.tasks.flatMap((t) => {
    if (t.type === "mc") return t.questions.map((q) => markIndex(a[i++], q.answer));
    if (t.type === "gap") return t.items.map((g) => markHeard(a[i++] || "", g.answer));
    return t.answer.map((k) => markIndex(a[i++], k));
  });
}
export const recordingCount = (rec) => rec.tasks.reduce((n, t) => n + (t.type === "mc" ? t.questions : t.type === "gap" ? t.items : t.answer).length, 0);

const sum = (l) => l.reduce((s, x) => s + x, 0);
const skillResult = (skill, marks, max) => ({ marks, max, scale: scaleOf(skill, marks, max) });

/** { skills: {reading, uoe}, parts: [{id, title, marks, max}] } */
export function markReading(sheet, answers) {
  const parts = R_PARTS.map((p) => ({ id: p.id, title: `${p.title} · ${p.name}`, skill: p.skill, marks: sum(markReadingPart(p.id, sheet, answers[p.id])), max: p.count(sheet) * p.each }));
  const of = (skill) => parts.filter((p) => p.skill === skill);
  const total = (skill) => skillResult(skill, sum(of(skill).map((p) => p.marks)), sum(of(skill).map((p) => p.max)));
  return { skills: { reading: total("reading"), uoe: total("uoe") }, parts };
}
export function markListening(sheet, answers) {
  const by = {};
  for (const rec of sheet.listening) {
    const p = (by[rec.part] ||= { id: `L${rec.part}`, title: `Part ${rec.part}`, marks: 0, max: 0 });
    p.marks += sum(markRecording(rec, answers[rec.id]));
    p.max += recordingCount(rec);
  }
  const parts = Object.values(by);
  return { skills: { listening: skillResult("listening", sum(parts.map((p) => p.marks)), sum(parts.map((p) => p.max))) }, parts };
}
/** Marks of a skill in %. Rounded down: 79.9 is not 80. */
export const percentOf = (s) => Math.floor((s.marks / s.max) * 100 + 1e-9);
const skillsOf = (results) => Object.assign({}, ...ORDER.map((p) => results[p]?.skills || {}));
const exactSum = (skills) => sum(Object.values(skills).map((s) => (s.marks / s.max) * 100));

/** The final score of the exam. `results`: { R, L, W } (a paper that was not sat counts for 0). `weak`: skills under C2. */
export function finalScore(results) {
  const skills = skillsOf(results);
  const percent = Math.floor(exactSum(skills) / Object.keys(SKILLS).length + 1e-9);
  return {
    percent,
    passed: percent >= PASS_PERCENT,
    scale: overall(Object.keys(SKILLS).map((k) => skills[k]?.scale ?? 120)),
    skills,
    weak: Object.keys(skills).filter((k) => skills[k].scale < PASS),
  };
}
/** Average (in %) still needed on the skills left to reach the bar; more than 100 when it is out of reach. */
export function stillNeeded(results) {
  const skills = skillsOf(results);
  const total = Object.keys(SKILLS).length;
  const left = total - Object.keys(skills).length;
  return left ? Math.max(0, Math.ceil((PASS_PERCENT * total - exactSum(skills)) / left - 1e-9)) : 0;
}

// ---------- What Faycal should look at ----------

const textWords = (s) => (String(s || "").match(/\S+/g) || []).length;
const partWords = (sheet, id) => {
  const p = sheet[id];
  if (id === "reading5") return textWords(p.text) + sum(p.questions.map((q) => textWords(q.q) + sum(q.choices.map(textWords))));
  if (id === "reading6") return sum(p.parts.map(textWords)) + sum(p.options.map(textWords));
  if (id === "reading7") return sum(p.sections.map((s) => textWords(s.text))) + sum(p.statements.map((s) => textWords(s.text)));
  return 0;
};
/** Fastest believable reading: 330 words a minute, once, without thinking. */
const FASTEST = 330;

/** Signs that somebody (or something) else did the work. They never fail a paper: Faycal decides. */
export function suspicions(paper, sheet, { seconds, parts, times = {}, typing } = {}) {
  const out = [];
  const min = Math.round(seconds / 60);
  if (paper === "R") {
    if (seconds < 35 * 60) out.push(`Reading & Use of English réussi en ${min} min. Un excellent candidat met plus de 60 min.`);
    for (const id of ["reading5", "reading6", "reading7"]) {
      const p = parts.find((x) => x.id === id);
      const need = (partWords(sheet, id) / FASTEST) * 60;
      if (p.marks / p.max >= 0.7 && (times[id] || 0) < need) out.push(`${p.title} : ${p.marks}/${p.max} en ${Math.round(times[id] || 0)} s, moins que le temps de lire le texte une fois (${Math.round(need)} s).`);
    }
  }
  if (paper === "W" && typing) {
    if (seconds < 25 * 60) out.push(`Deux textes de C2 écrits en ${min} min.`);
    if (typing.typed > 1500 && typing.deleted / typing.typed < 0.015) out.push("Presque aucune correction pendant l'écriture : on dirait un texte recopié.");
    if (typing.blocked) out.push(`${typing.blocked} tentative${typing.blocked > 1 ? "s" : ""} d'insérer un texte tout fait (collage, dictée ou suggestion).`);
  }
  return out;
}

/** Questions for the face-to-face check, taken from what the candidate got right. `expect` is for Faycal only. */
export function controlQuestions(sheet, answers, rand = Math.random) {
  const pick = (list, n) => [...list].sort(() => rand() - 0.5).slice(0, n);
  const p4 = sheet.part4.filter((t, i) => markPart4(answers.part4?.[i] || "", t) === 2);
  const p3 = sheet.part3.gaps.filter((g, i) => markWord(answers.part3?.[i] || "", g.answer));
  const p1 = sheet.part1.gaps.filter((g, i) => markIndex(answers.part1?.[i], g.answer));
  return [
    ...pick(p4, 2).map((t) => ({ ask: `Refais cette phrase à voix haute avec le mot ${t.key} : « ${t.lead} » → « ${t.q.replace("___", "…")} »`, expect: t.answer[0].replace("|", " ") })),
    ...pick(p3, 1).map((g) => ({ ask: `Donne la forme utilisée dans l'examen à partir de ${g.stem}, puis fais une phrase avec.`, expect: g.answer[0] })),
    ...pick(p1, 1).map((g) => ({ ask: `Explique la différence entre ces mots : ${g.choices.join(", ")}.`, expect: `La réponse de l'examen était « ${g.choices[g.answer]} ».` })),
  ];
}
/** Words of the candidate's own essay that a C2 writer can explain on the spot. */
export function essayWords(text, n = 3) {
  const seen = [...new Set((String(text).toLowerCase().match(/[a-z]{9,}/g) || []))];
  return seen.sort((a, b) => b.length - a.length).slice(0, n);
}
