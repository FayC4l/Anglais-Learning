// The C2 exam: Cambridge conversion, marking, a different sheet for each candidate, warnings for Faycal.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { scaleOf, overall, makeSheet, markPart4, countPart4, markWord, markHeard, markReading, markListening, finalScore, stillNeeded, percentOf, SKILLS, ORDER, suspicions, controlQuestions } from "../src/exam/format.js";
import { perfectAnswers, checkForm } from "../tools/exam-check.mjs";
import { testForm } from "../tools/test-vault.mjs";

test("marks become Cambridge English Scale scores with the published anchors", () => {
  assert.deepEqual([14, 22, 28, 36].map((m) => scaleOf("reading", m)), [162, 180, 200, 220]);
  assert.deepEqual([9, 13, 17, 22].map((m) => scaleOf("uoe", m)), [162, 180, 200, 220]);
  assert.deepEqual([10, 14, 18, 24].map((m) => scaleOf("listening", m)), [162, 180, 200, 220]);
  assert.deepEqual([10, 16, 24, 34].map((m) => scaleOf("writing", m)), [162, 180, 200, 220]);
  for (const [k, max] of [["reading", 44], ["uoe", 28], ["listening", 30], ["writing", 40]]) {
    assert.equal(scaleOf(k, max), 230);
    assert.equal(scaleOf(k, 0), 120);
    for (let m = 1; m <= max; m++) assert.ok(scaleOf(k, m) >= scaleOf(k, m - 1));
  }
  assert.ok(scaleOf("reading", 27) < 200, "one mark under the bar is not a pass");
  assert.equal(overall([200, 210, 220, 201]), 208);
});

test("key word transformations: two marks, one for half, none if the key word or the length is wrong", () => {
  const t = { key: "LITTLE", answer: ["Little did we|know about it"] };
  assert.equal(markPart4("little did we know about it", t), 2);
  assert.equal(markPart4("Little did we hear about this", t), 1);
  assert.equal(markPart4("we did not know about it", t), 0, "key word missing");
  assert.equal(markPart4("little did we really and truly ever know about it", t), 0, "more than 8 words");
  assert.equal(markPart4("", t), 0);
  const c = { key: "BLAME", answer: ["is not to|blame for"] };
  assert.equal(markPart4("isn't to blame for", c), 2);
  assert.equal(countPart4("isn't to blame"), 4);
  assert.equal(countPart4("can't go on"), 3);
});

test("one word per gap, exact spelling; an article does not matter in the Listening", () => {
  assert.equal(markWord("Whose ", ["whose"]), 1);
  assert.equal(markWord("who's", ["whose"]), 0);
  assert.equal(markWord("", ["whose"]), 0);
  assert.equal(markHeard("the goat hair", ["goat hair"]), 1);
  assert.equal(markHeard("goats hair", ["goat hair"]), 0);
});

test("each candidate gets another order of choices, and the key follows", () => {
  const f = testForm();
  const a = makeSheet(f, "bilal");
  const b = makeSheet(f, "hamza");
  assert.deepEqual(makeSheet(f, "bilal"), a, "the same exam is drawn again after a pause");
  const order = (s) => JSON.stringify([s.part1.gaps.map((g) => g.answer), s.reading5.questions.map((q) => q.answer), s.reading6.answer]);
  assert.notEqual(order(a), order(b));
  for (const s of [a, b]) {
    const k = perfectAnswers(s);
    const r = markReading(s, k.R);
    assert.deepEqual(Object.values(r.skills).map((x) => [x.marks, x.scale]), [[44, 230], [28, 230]]);
    assert.equal(markListening(s, k.L).skills.listening.scale, 230);
  }
  // The letters copied from somebody else's sheet are wrong here.
  assert.ok(percentOf(markReading(b, { ...perfectAnswers(b).R, part1: perfectAnswers(a).R.part1, reading5: perfectAnswers(a).R.reading5, reading6: perfectAnswers(a).R.reading6 }).skills.reading) < 80);
});

const graded = (reading, uoe, listening, writing) => {
  const s = (k, pct) => ({ marks: pct, max: 100, scale: scaleOf(k, pct, 100) });
  return { R: { skills: { reading: s("reading", reading), uoe: s("uoe", uoe) } }, L: { skills: { listening: s("listening", listening) } }, W: { skills: { writing: s("writing", writing) } } };
};
test("the final score is the average of the four skills, and 80 % wins", () => {
  assert.deepEqual(finalScore(graded(80, 80, 80, 80)).percent, 80);
  assert.ok(finalScore(graded(80, 80, 80, 80)).passed);
  assert.ok(finalScore(graded(95, 90, 80, 55)).passed, "a weak skill can be made up for");
  const close = finalScore(graded(80, 80, 80, 79));
  assert.ok(close.percent === 79 && !close.passed, "79.75 % is not 80 %");
  assert.deepEqual(finalScore(graded(100, 100, 100, 30)).weak, ["writing"]);
});
test("80 % is always C2 on the Cambridge scale, whatever the mix of skills", () => {
  for (let a = 0; a <= 100; a += 5) for (let b = 0; b <= 100; b += 5) for (let c = 0; c <= 100; c += 5) for (let d = 0; d <= 100; d += 5) {
    const f = finalScore(graded(a, b, c, d));
    if (f.passed) assert.ok(f.scale >= 200, `${[a, b, c, d]}: ${f.scale}`);
  }
});
test("a blank or missing paper counts for 0 and never stops the exam", () => {
  const s = makeSheet(testForm(), "x");
  const blank = markReading(s, {});
  assert.equal(finalScore({ R: blank }).percent, 0);
  assert.equal(finalScore({ L: markListening(s, perfectAnswers(s).L) }).percent, 25);
});
test("what is still needed after a paper", () => {
  const { R, L } = graded(70, 80, 90, 0);
  assert.equal(stillNeeded({ R }), 85);
  assert.equal(stillNeeded({ R, L }), 80);
  assert.ok(stillNeeded({ R: graded(20, 20, 0, 0).R }) > 100, "out of reach");
  assert.deepEqual([ORDER.length, Object.keys(SKILLS).length], [3, 4]);
});

test("a paper done too fast is pointed out, a normal one is not", () => {
  const s = makeSheet(testForm(), "x");
  const parts = markReading(s, perfectAnswers(s).R).parts;
  const times = { reading5: 40, reading6: 900, reading7: 900 };
  const fast = suspicions("R", s, { seconds: 18 * 60, parts, times });
  assert.equal(fast.length, 2);
  assert.match(fast[0], /18 min/);
  assert.match(fast[1], /Part 5/);
  assert.deepEqual(suspicions("R", s, { seconds: 80 * 60, parts, times: { reading5: 900, reading6: 900, reading7: 900 } }), []);
  assert.equal(suspicions("W", s, { seconds: 70 * 60, parts: [], typing: { typed: 3500, deleted: 10, blocked: 2 } }).length, 2);
  assert.deepEqual(suspicions("W", s, { seconds: 70 * 60, parts: [], typing: { typed: 3900, deleted: 400, blocked: 0 } }), []);
});

test("Faycal's questions come from the right answers of the candidate", () => {
  const s = makeSheet(testForm(), "x");
  const q = controlQuestions(s, perfectAnswers(s).R);
  assert.equal(q.length, 4);
  assert.ok(q.every((x) => x.ask && x.expect));
  assert.deepEqual(controlQuestions(s, {}), []);
});

test("the private exam forms are correct (only on Faycal's computer)", { skip: !existsSync("private") }, () => {
  for (const f of readdirSync("private").filter((x) => /^exam-[A-Z]\.json$/.test(x))) assert.deepEqual(checkForm(JSON.parse(readFileSync(`private/${f}`, "utf8"))), []);
});
