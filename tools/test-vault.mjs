// A sealed exam for the tests: its form is made of the public practice exercises and its codes are known. The real
// exam (content/exam-vault.json) can only be opened with Faycal's codes, so no test ever needs them.
// Usage: node tools/test-vault.mjs → dist/test-vault.json   (then EXAM_VAULT=dist/test-vault.json node build.mjs)
import { readFileSync, writeFileSync, mkdirSync, renameSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { buildVault } from "./seal-exam.mjs";

export const START = ["E01-AAAAA-AAAAA", "E02-BBBBB-BBBBB", "E03-CCCCC-CCCCC"];
export const SIGN = ["V01-DDDDD-DDDDD", "V02-EEEEE-EEEEE"];

export function testForm(id = "T", k = 0) {
  const u = JSON.parse(readFileSync("content/c2-uoe.json", "utf8").replace(/^\uFEFF/, ""));
  const p = JSON.parse(readFileSync("content/c2-papers.json", "utf8").replace(/^\uFEFF/, ""));
  const rec = (lid) => {
    const r = p.listening.find((x) => x.id === lid);
    return { context: r.title, ...r, tasks: r.tasks || [{ type: "mc", questions: r.questions }] };
  };
  const task = (w, ideas) => ({ ...w, ideas });
  return {
    id,
    part1: u.part1[k],
    part2: u.part2[k],
    part3: u.part3[k],
    part4: u.part4.slice(k * 6, k * 6 + 6).map((t) => ({ ...t, answer: t.answer.map((a) => a.replace(/ (?=\S+$)/, "|")) })),
    reading5: p.reading5[k],
    reading6: p.reading6[k],
    reading7: p.reading7[k],
    listening: [rec(k ? "l-02" : "l-01"), rec(k ? "l-10" : "l-09"), rec(k ? "l-06" : "l-05"), rec(k ? "l-12" : "l-11")],
    writing: {
      part1: task(p.writing[0], [{ label: "la voiture en ville", any: ["car", "traffic", "driver", "vehicle"] }]),
      part2: p.writing.filter((w) => w.part === 2).slice(0, 3).map((w) => task(w, [])),
    },
  };
}
export const testVault = () => buildVault({ forms: [testForm("S", 0), testForm("T", 1)], master: new Uint8Array(32).fill(7), start: START, sign: SIGN });

if (import.meta.url === pathToFileURL(process.argv[1] || "").href) {
  mkdirSync("dist", { recursive: true });
  // Several tests can ask for it at the same moment: never leave a half-written file.
  const tmp = `dist/test-vault-${process.pid}.json`;
  writeFileSync(tmp, JSON.stringify(await testVault()));
  renameSync(tmp, "dist/test-vault.json");
  console.log("dist/test-vault.json");
}
