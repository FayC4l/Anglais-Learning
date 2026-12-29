// The sealed exam: opened by its codes only, and nothing readable in the published file.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { execSync } from "node:child_process";
import { openWithCode, openJson, parseCode, newCode, ALPHABET, sealBytes, openBytes } from "../src/exam/crypto.js";
import { testVault, testForm, START, SIGN } from "../tools/test-vault.mjs";

test("codes are read in any case, with or without dashes", () => {
  assert.deepEqual(parseCode(" e07 kq7mt-4xdwp "), { id: "E07", secret: "KQ7MT4XDWP" });
  for (const bad of ["", "E07", "X07-KQ7MT-4XDWP", "E07-KQ7MT-4XDW", null]) assert.equal(parseCode(bad), null);
  const c = newCode("E12");
  assert.match(c, /^E12-.{5}-.{5}$/);
  assert.ok([...c.slice(4).replace("-", "")].every((x) => ALPHABET.includes(x)));
});

test("a code opens the exam, a wrong one opens nothing", async () => {
  const v = await testVault();
  const key = await openWithCode(v.codes, START[1].toLowerCase());
  assert.deepEqual(await openJson(key, v.forms.S, "form:S"), testForm("S", 0));
  await assert.rejects(openJson(key, v.forms.S, "form:T"), "a form cannot be passed off as another one");
  assert.equal(await openWithCode(v.codes, "E01-AAAAA-AAAAB"), null);
  assert.equal(await openWithCode(v.codes, "E99-AAAAA-AAAAA"), null);
  assert.equal(await openWithCode(v.codes, SIGN[0]), null, "a validation code does not open the exam");
  assert.ok(await openWithCode(v.sign, SIGN[0]));
  assert.equal(await openWithCode(v.sign, START[0]), null);
  assert.equal(JSON.stringify(v).includes(testForm("S", 0).part1.title), false);
});

test("recordings are sealed too", async () => {
  const raw = new Uint8Array(32).fill(3);
  const { iv, data } = await sealBytes(raw, new Uint8Array([1, 2, 3, 4]), "audio:A1");
  assert.deepEqual([...(await openBytes(raw, iv, data, "audio:A1"))], [1, 2, 3, 4]);
  await assert.rejects(openBytes(raw, iv, data, "audio:A2"));
});

test("the published vault shows nothing but encrypted data", { skip: !existsSync("content/exam-vault.json") }, () => {
  const v = JSON.parse(readFileSync("content/exam-vault.json", "utf8"));
  assert.ok(Object.values(v.forms).length >= 2);
  for (const f of Object.values(v.forms)) assert.deepEqual(Object.keys(f).sort(), ["ct", "iv"]);
  for (const c of [...v.codes, ...v.sign]) assert.deepEqual(Object.keys(c).sort(), ["ct", "id", "iv", "salt"]);
  assert.ok(v.codes.length >= 10 && v.sign.length >= 3);
});

test("the exam texts, keys and codes are never tracked by git", () => {
  const tracked = execSync("git ls-files private", { encoding: "utf8" }).trim();
  assert.equal(tracked, "");
  if (!existsSync("private/exam-secrets.json")) return;
  const s = JSON.parse(readFileSync("private/exam-secrets.json", "utf8"));
  const published = ["content/exam-vault.json", "index.html"].filter(existsSync).map((f) => readFileSync(f, "utf8")).join("\n");
  for (const c of [s.master, ...s.start, ...s.sign]) assert.equal(published.includes(c), false);
  for (const id of ["A", "B"]) {
    if (!existsSync(`private/exam-${id}.json`)) continue;
    const f = JSON.parse(readFileSync(`private/exam-${id}.json`, "utf8"));
    for (const t of [f.part1.text.slice(0, 40), f.reading5.text.slice(0, 40), f.reading5.title, f.listening[1].lines[0].en.slice(0, 40), f.writing.part1.title]) assert.equal(published.includes(t), false, `"${t}" is readable on the site`);
  }
});
