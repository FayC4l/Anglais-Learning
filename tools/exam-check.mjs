// Checks a C2 exam form (the plain text, before it is sealed): Cambridge format, answer keys that mark themselves
// right, sentence completions really heard in the recording. Returns the list of problems.
import { R_PARTS, SKILLS, markReading, markListening, markPart4, markHeard, countPart4, recordingCount } from "../src/exam/format.js";
import { clean } from "../src/answer.js";

/** The answers of a perfect candidate, in the shape the exam screen produces. */
export function perfectAnswers(sheet) {
  const a = {
    part1: sheet.part1.gaps.map((g) => String(g.answer)),
    part2: sheet.part2.gaps.map((g) => g.answer[0]),
    part3: sheet.part3.gaps.map((g) => g.answer[0]),
    part4: sheet.part4.map((t) => t.answer[0].replace("|", " ")),
    reading5: sheet.reading5.questions.map((q) => String(q.answer)),
    reading6: sheet.reading6.answer.map(String),
    reading7: sheet.reading7.statements.map((s) => s.answer),
  };
  const l = {};
  for (const rec of sheet.listening) l[rec.id] = rec.tasks.flatMap((t) => (t.type === "mc" ? t.questions.map((q) => String(q.answer)) : t.type === "gap" ? t.items.map((g) => g.answer[0]) : t.answer.map(String)));
  return { R: a, L: l };
}

export function checkForm(f) {
  const bad = [];
  const need = (ok, msg) => ok || bad.push(`${f.id}: ${msg}`);
  const mc = (q, n, where) => {
    need(q.choices?.length === n, `${where}: ${q.choices?.length} choices instead of ${n}`);
    need(new Set(q.choices.map(clean)).size === q.choices.length, `${where}: duplicate choices`);
    need(Number.isInteger(q.answer) && q.answer >= 0 && q.answer < n, `${where}: answer ${q.answer}`);
  };
  for (const p of ["part1", "part2", "part3"]) {
    const marks = [...f[p].text.matchAll(/\{(\d)\}/g)].map((m) => Number(m[1]));
    need(marks.join() === "1,2,3,4,5,6,7,8", `${p}: gaps in the text ${marks.join()}`);
    need(f[p].gaps.length === 8, `${p}: ${f[p].gaps.length} answers`);
  }
  f.part1.gaps.forEach((g, i) => mc(g, 4, `part1 ${i + 1}`));
  f.part2.gaps.forEach((g, i) => g.answer.forEach((a) => need(/^[a-z]+$/i.test(a), `part2 ${i + 1}: "${a}" is not one word`)));
  f.part3.gaps.forEach((g, i) => need(g.stem === g.stem.toUpperCase() && g.answer.every((a) => clean(a) !== clean(g.stem)), `part3 ${i + 1}: ${g.stem}`));
  need(f.part4.length === 6, `part4: ${f.part4.length} sentences`);
  f.part4.forEach((t, i) => {
    need(t.q.split("___").length === 2, `part4 ${i + 1}: one gap expected`);
    for (const a of t.answer) {
      const full = a.replace("|", " ");
      need(a.split("|").length === 2, `part4 ${i + 1}: "${a}" has no half mark`);
      need(markPart4(full, t) === 2, `part4 ${i + 1}: accepted answer refused: "${full}" (${countPart4(full)} words)`);
    }
  });
  need(f.reading5.questions.length === 6, "part5: 6 questions expected");
  f.reading5.questions.forEach((q, i) => mc(q, 4, `part5 ${i + 1}`));
  const holes = f.reading6.parts.filter((p) => p === "{gap}").length;
  need(holes === 7 && f.reading6.options.length === 8 && f.reading6.answer.length === 7, `part6: ${holes} gaps, ${f.reading6.options.length} paragraphs, ${f.reading6.answer.length} answers`);
  need(new Set(f.reading6.answer).size === 7, "part6: a paragraph is used twice");
  need(f.reading7.statements.length === 10, "part7: 10 statements expected");
  const labels = f.reading7.sections.map((s) => s.label);
  need(f.reading7.statements.every((s) => labels.includes(s.answer)), "part7: unknown section");
  need(labels.every((l) => f.reading7.statements.some((s) => s.answer === l)), "part7: a section is never the answer");
  const by = { 1: 0, 2: 0, 3: 0, 4: 0 };
  for (const rec of f.listening) {
    by[rec.part] += recordingCount(rec);
    const script = clean(rec.lines.map((l) => l.en).join(" "));
    for (const t of rec.tasks) {
      if (t.type === "mc") t.questions.forEach((q, i) => mc(q, rec.part === 1 ? 3 : 4, `${rec.id} ${i + 1}`));
      if (t.type === "gap") t.items.forEach((g, i) => {
        need(script.includes(clean(g.answer[0])), `${rec.id} ${i + 1}: "${g.answer[0]}" is never said`);
        need(markHeard(g.answer[0], g.answer) === 1, `${rec.id} ${i + 1}: key refused`);
      });
      if (t.type === "match") {
        need(t.options.length === 8 && t.answer.length === 5 && new Set(t.answer).size === 5, `${rec.id}: 5 answers out of 8 options expected`);
        need(new Set(rec.lines.map((l) => l.who)).size === 5, `${rec.id}: 5 speakers expected`);
      }
    }
  }
  need(by[1] === 6 && by[2] === 9 && by[3] === 5 && by[4] === 10, `listening: ${JSON.stringify(by)} questions instead of 6/9/5/10`);
  const key = perfectAnswers(f);
  const r = markReading(f, key.R).skills;
  const l = markListening(f, key.L).skills;
  for (const [k, s] of Object.entries({ ...r, ...l })) need(s.marks === SKILLS[k].max && s.max === SKILLS[k].max, `${k}: the key scores ${s.marks}/${s.max} instead of ${SKILLS[k].max}`);
  need(R_PARTS.reduce((n, p) => n + p.count(f), 0) === 53, "reading: 53 questions expected");
  const w = f.writing;
  need(w.part1.texts?.length === 2 && w.part1.words.join() === "240,280" && w.part1.ideas?.length === 4, "writing part 1");
  need(w.part2.length === 3 && w.part2.every((t) => t.words.join() === "280,320" && t.ideas?.length === 3), "writing part 2");
  return bad;
}
