// The C2 mark of an essay: correct but simple English stays under the bar (12/20), and so does an essay off the subject.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { loadDictionary } from "../src/writing/spell.js";
import { buildDictionary } from "../tools/dictionary.mjs";
import { markEssay, languageLevel, structuresOf, C2_LEVEL } from "../src/exam/writing.js";
import { analyze } from "../src/writing/analyze.js";

test("the dictionary loads by itself on the first word", async () => {
  const { tierOf, dictionaryReady } = await import("../src/writing/spell.js?fresh");
  assert.equal(tierOf("nonexistentword"), 0);
  assert.equal(dictionaryReady(), false, "no dictionary in this test");
});

const read = (f) => JSON.parse(readFileSync(`content/${f}`, "utf8").replace(/^\uFEFF/, ""));
loadDictionary(buildDictionary(process.cwd(), readdirSync("content").filter((f) => /^level-\d\d\.json$/.test(f)).sort().map(read)));
const tasks = read("c2-papers.json").writing;
const cars = { ...tasks.find((t) => t.id === "c2w-01"), ideas: [{ label: "les voitures", any: ["car", "traffic", "driver", "vehicle"] }, { label: "les commerces", any: ["shop", "business", "trade", "retail"] }, { label: "l'air", any: ["air", "pollut", "breath", "clean"] }] };

const B1 = `I think that cars in the city are a big problem today. There are too many cars and the air is not clean. People want to walk and they cannot walk because the streets are full. In my city there are a lot of cars every day and it is very noisy.

First, cars are bad for the air. When there are many cars, people are sick. Children play outside and they breathe bad air. If we stop the cars, the city will be better. Also, people can use the bus or the bike. The bus is cheap and it is good for everybody.

Second, some people say that shops need cars. They think that people will not come to the shops. I do not agree with this idea. I like to walk in the shops and I buy more things when I walk. When I am in a car, I do not stop. So I think it is good for the shops too.

But there is a problem for old people. They cannot walk a lot and they need a car. I think the city can help them with a small bus. It is also difficult for people who live far from the city. They need to have a car park near the city and then they can take the bus.

In conclusion, I think that cities without cars are a good idea. The air is clean, the shops are happy and the people are happy. I want to live in a city like this. I hope that my city will do it soon because it is important for our future and for our children.`;

test("a correct B1 essay stays well under the C2 bar", () => {
  const r = markEssay(B1, cars);
  assert.ok(r.words >= 230, `${r.words} words`);
  assert.ok(r.total < 12, `${r.total}/20`);
  assert.ok(r.level < 0.35, `level ${r.level}`);
  assert.match(r.limits.join(" "), /sous le C2/);
});

test("the C2 model answers pass", () => {
  for (const t of tasks) {
    const r = markEssay(t.model, t);
    assert.ok(r.total >= 14, `${t.id}: ${r.total}/20 ${r.limits.join(" ")}`);
    assert.ok(r.level >= C2_LEVEL, `${t.id}: level ${r.level}`);
  }
});

test("a very good essay on another subject fails", () => {
  const r = markEssay(tasks.find((t) => t.id === "c2w-02").model, cars);
  assert.ok(r.total < 12, `${r.total}/20`);
  assert.match(r.limits.join(" "), /Sujet incomplet/);
});

test("copied texts, repeated paragraphs and short essays are capped", () => {
  assert.ok(markEssay(cars.texts.join("\n\n"), cars).total < 12);
  const model = cars.model.split("\n\n")[0];
  assert.ok(markEssay([model, model, model, model].join("\n\n"), cars).total <= 6);
  assert.ok(markEssay(cars.model.split(" ").slice(0, 150).join(" "), cars).total <= 9);
});

test("the language level grows with the level of the course", () => {
  const avg = (L) => {
    const v = read("writing.json").prompts.filter((p) => p.level === L && p.model).map((p) => languageLevel(analyze(p.model, p), p.model));
    return v.reduce((s, x) => s + x, 0) / v.length;
  };
  assert.ok(avg(7) < 0.2 && avg(9) < 0.5 && avg(12) > 0.65, `${avg(7)} ${avg(9)} ${avg(12)}`);
});

test("advanced structures are recognized", () => {
  const has = (text, name) => assert.ok(structuresOf(text).some((s) => s.includes(name)), `${name}: ${text}`);
  has("Rarely have we seen such a change.", "inversion");
  has("Had they known the cost, they would have waited.", "conditionnel inversé");
  has("It is a rule to which nobody objects.", "relative avec préposition");
  has("What matters most is the time we lose.", "clivée");
  assert.deepEqual(structuresOf("I like my city. It is big and it has many shops."), []);
});
