// The whole Tower in a real browser, like a perfect player: floors 1 to 49 answered correctly (a test build exposes
// the current question), original essays on the writing floors (tests/fixtures/tower-essays.json), then the final
// C2 exam (with a test vault) and Faycal's signature. Checks that every right answer is accepted, that a surprise
// floor appears after each floor past the 5th, that no heart is lost, and that the victory screen comes at the end.
// Usage: node tools/climb-tower.mjs [--from N] [--to M] [--shots]
//        node tools/climb-tower.mjs --jobs 6   (the whole climb, shared between 6 browsers)
import { chromium } from "playwright-core";
import { micArgs } from "./fake-mic.mjs";
import { execSync, spawn } from "node:child_process";
import { resolve } from "node:path";
import { mkdirSync, existsSync, readFileSync } from "node:fs";
import { floorSpec, FLOORS, VISIBLE, TOWER_LIVES } from "../src/tower.js";
import { gapWords } from "../src/fill.js";
import { START, SIGN } from "./test-vault.mjs";
import { passExam, signExam } from "./exam-player.mjs";

const arg = (name, def) => {
  const i = process.argv.indexOf(name);
  return i > 0 ? Number(process.argv[i + 1]) : def;
};
const from = arg("--from", 1);
/** The climb stops once this floor is won (the victory screen for the last one). */
const to = arg("--to", FLOORS);
const jobs = arg("--jobs", 0);
const shots = process.argv.includes("--shots");
mkdirSync("shots", { recursive: true });

if (!process.env.NO_BUILD) {
  execSync("node tools/test-vault.mjs");
  execSync("node build.mjs", { env: { ...process.env, MB_TEST: "1", OUT_PREFIX: "climb", EXAM_VAULT: resolve("dist/test-vault.json") }, stdio: "inherit" });
}
const file = resolve("dist/climb-standalone.html");
if (jobs > 1) {
  const size = Math.ceil(FLOORS / jobs);
  const codes = await Promise.all(
    Array.from({ length: jobs }, (_, i) => [i * size + 1, Math.min(FLOORS, (i + 1) * size)]).filter(([a]) => a <= FLOORS).map(
      ([a, b]) =>
        new Promise((done) => {
          const p = spawn(process.execPath, [process.argv[1], "--from", a, "--to", b, ...(shots ? ["--shots"] : [])].map(String), { env: { ...process.env, NO_BUILD: "1" } });
          let out = "";
          p.stdout.on("data", (d) => (out += d));
          p.stderr.on("data", (d) => (out += d));
          p.on("close", (code) => {
            console.log(`floors ${a}-${b}: ${out.trim().split("\n").filter((l) => !/^floor /.test(l)).join(" · ")}`);
            done(code);
          });
        }),
    ),
  );
  process.exit(codes.some(Boolean) ? 1 : 0);
}
const essays = JSON.parse(readFileSync("tests/fixtures/tower-essays.json", "utf8")).essays;
const essayOf = (n) => essays.find((e) => e.floors.includes(n));
const prompts = Object.fromEntries(essays.flatMap((e) => e.floors.map((n) => [n, e.prompt])));

const CANDIDATES = [process.env.PW_CHROME, "/opt/pw-browsers/chromium-1194/chrome-linux/chrome", "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", "C:/Program Files/Google/Chrome/Application/chrome.exe"].filter(Boolean);
const browser = await chromium.launch({ executablePath: CANDIDATES.find((p) => existsSync(p)), args: micArgs() });
const ctx = await browser.newContext({ viewport: { width: 1100, height: 860 }, reducedMotion: "reduce" });
const page = await ctx.newPage();
page.setDefaultTimeout(10000);
await page.addInitScript(() => {
  const voices = [{ name: "Mock", lang: "en-CA", voiceURI: "m", default: true, localService: true }];
  Object.defineProperty(window, "speechSynthesis", { value: { getVoices: () => voices, speak(u) { setTimeout(() => u.onend && u.onend(), 10); }, cancel() {}, addEventListener() {} }, configurable: true });
  window.SpeechSynthesisUtterance = function (t) { this.text = t; };
});
const errors = [];
page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
page.on("console", (m) => m.type() === "error" && !/fonts\.g|ERR_|net::/.test(m.text()) && errors.push(`console: ${m.text()}`));
const visible = async (sel) => (await page.locator(sel).count()) > 0 && (await page.locator(sel).first().isVisible());
const towerState = () => page.evaluate(() => {
  const g = JSON.parse(localStorage.getItem("mission-bilingue:global"));
  return JSON.parse(localStorage.getItem(`mission-bilingue:p:${g.activeId}`)).tower;
});

// ---------- Setup: a teenager who reached level 12 ----------
await page.goto(`file:///${file.replace(/\\/g, "/").replace(/^\//, "")}`, { waitUntil: "domcontentloaded", timeout: 30000 });
await page.fill("#player-name", "Hamza");
await page.click(".age-opt[data-age=ado]");
await page.click("text=Monter à bord");
await page.click("text=Je débute de zéro");
await page.waitForSelector(".map");
await page.evaluate(({ from, prompts, visibleFloors, lives }) => {
  const g = JSON.parse(localStorage.getItem("mission-bilingue:global"));
  const key = `mission-bilingue:p:${g.activeId}`;
  const s = JSON.parse(localStorage.getItem(key));
  s.settings.micTold = true;
  for (let L = 1; L <= 11; L++) s.bosses[L] = { defeated: true, at: new Date().toISOString() };
  s.tower = { floor: from, lives: lives, maxLives: lives, best: from, resets: 0, won: false, wonAt: "", shown: Math.max(visibleFloors, from), pending: 0, prompts };
  localStorage.setItem(key, JSON.stringify(s));
}, { from, prompts, visibleFloors: VISIBLE, lives: TOWER_LIVES });
await page.reload({ waitUntil: "domcontentloaded" });
await page.waitForSelector(".map");
await page.click(".next-card.tower-hero");

// ---------- Answering ----------
let answered = 0;
async function answerQuestion() {
  const q = await page.evaluate(() => window.__mbQ);
  const mount = page.locator(".q-mount");
  await page.waitForTimeout(120); // the question focuses its first box 60 ms after showing up
  if (q.kind === "fill") {
    const words = gapWords(q.expected);
    const boxes = mount.locator(".gap-box");
    if ((await boxes.count()) !== words.length) throw new Error(`fill: ${await boxes.count()} boxes for "${q.expected}"`);
    for (let i = 0; i < words.length; i++) await boxes.nth(i).fill(words[i]);
    await boxes.last().press("Enter");
  } else if (["mcq", "choose_fr", "listen_choose", "reading", "listening"].includes(q.kind)) {
    await mount.locator(".choices .choice").nth(q.answer).click();
  } else if (q.kind === "error") {
    await mount.locator(".error-words .word-chip").nth(q.wrong).click();
    await page.fill("#answer-input", q.accept[0]);
    await page.press("#answer-input", "Enter");
  } else if (q.kind === "build") {
    for (const w of q.words) await mount.locator(".build-bank .tile", { hasText: new RegExp(`^${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`) }).first().click();
    await mount.locator(".btn-validate").click();
  } else {
    await page.fill("#answer-input", q.expected);
    await page.press("#answer-input", "Enter");
  }
  await page.waitForSelector(".feedback:not([hidden])");
  if (!(await page.locator(".feedback.is-ok").count())) throw new Error(`right answer refused: [${q.kind}] ${q.q || q.fr || ""} → ${q.expected}`);
  answered++;
  await page.waitForTimeout(280);
  await page.click(".btn-continue");
  await page.waitForSelector(".feedback", { state: "hidden" });
}

// ---------- The climb: act on whatever screen is shown ----------
const reveals = [];
let examDone = false;
let floor = from;
let lastFloor = 0;
let idle = 0;
const started = Date.now();
for (let guard = 0; guard < 6000; guard++) {
  if (Date.now() - started > 40 * 60000) {
    errors.push("climb took more than 40 minutes");
    break;
  }
  try {
    if (await visible(".tower-victory")) break;
    if (await visible(".drama")) throw new Error(`a heart was lost on floor ${floor}: ${await page.locator(".drama").innerText()}`);
    if (await visible(".reveal")) {
      const t = await towerState();
      reveals.push(t.floor);
      if (shots && t.floor === 6) await page.screenshot({ path: "shots/climb-reveal-6.png" });
      await page.waitForSelector(".reveal-btn:not([hidden])");
      await page.click(".reveal-btn");
      await page.waitForSelector(".reveal", { state: "detached" });
      idle = 0;
      continue;
    }
    if (to < FLOORS && ((await visible(".tower-won")) || (await visible(".tower-banner.ok"))) && (await towerState()).floor > to) break;
    if (await visible("#exam-code")) {
      await passExam(page, START[0]);
      await signExam(page, SIGN[0]);
      examDone = true;
      idle = 0;
      continue;
    }
    if (await visible(".feedback:not([hidden]) .btn-continue")) {
      await page.click(".btn-continue");
      idle = 0;
      continue;
    }
    if (await visible(".quiz .q-card") && !(await page.locator(".q-mount.answered").count())) {
      await answerQuestion();
      idle = 0;
      continue;
    }
    if (await visible(".tower-won")) {
      const t = await towerState();
      const label = await page.locator(".tower-won .btn-primary").innerText();
      const surprise = t.floor > t.shown && t.floor < FLOORS;
      const expected = surprise || t.floor === FLOORS ? "Affronter le boss final" : `Monter à l'étage ${t.floor}`;
      if (!label.includes(expected)) errors.push(`floor ${t.floor - 1} won: button "${label}" instead of "${expected}"`);
      await page.click(".tower-won .btn-primary");
      idle = 0;
      continue;
    }
    if (await visible("#w-text")) {
      const t = await towerState();
      const e = essayOf(t.floor);
      if (!e) throw new Error(`no essay for floor ${t.floor}`);
      await page.fill("#w-text", e.text);
      await page.click("text=Faire corriger");
      await page.waitForSelector(".tower-banner");
      if (!(await page.locator(".tower-banner.ok").count())) throw new Error(`writing floor ${t.floor} failed: ${await page.locator(".tower-banner").innerText()}`);
      if (shots && t.floor === 45) await page.screenshot({ path: "shots/climb-writing-45.png" });
      const after = await towerState();
      if (to < FLOORS && after.floor > to) break;
      const label = await page.locator(".w-report .result-actions .btn-primary").innerText();
      const expected = after.floor > after.shown && after.floor < FLOORS ? "Affronter le boss final" : `Monter à l'étage ${after.floor}`;
      if (!label.includes(expected)) errors.push(`writing floor ${t.floor} won: button "${label}" instead of "${expected}"`);
      await page.locator(".w-report .result-actions .btn-primary").click();
      idle = 0;
      continue;
    }
    if (await visible(".tower-intro")) {
      await page.click("text=Combattre");
      await page.waitForSelector(".arena"); // the fight starts once the microphone is on
      idle = 0;
      continue;
    }
    if (await visible(".tower .tower-go")) {
      const t = await towerState();
      floor = t.floor;
      if (floor !== lastFloor) {
        const rows = await page.locator(".tower-floor").count();
        const want = Math.min(FLOORS - 1, Math.max(VISIBLE, floor)) + 1;
        if (rows !== want) errors.push(`floor ${floor}: ${rows} rows shown instead of ${want}`);
        if (t.lives !== TOWER_LIVES) errors.push(`floor ${floor}: ${t.lives} hearts`);
        console.log(`floor ${floor} (${floorSpec(floor).kind}) · ${answered} answers so far · ${Math.round((Date.now() - started) / 1000)} s`);
        lastFloor = floor;
      }
      await page.click(".tower-go");
      await page.waitForSelector(".tower-go", { state: "detached" }); // a writing floor opens once the microphone is on
      idle = 0;
      continue;
    }
    await page.waitForTimeout(150);
    if (++idle > 60) throw new Error(`stuck on screen "${await page.locator("#view").getAttribute("data-screen")}"`);
    continue;
  } catch (e) {
    errors.push(e.message.split("\n").filter((l) => /Timeout|waiting for|refused|failed|lost|error/i.test(l)).slice(0, 3).join(" | ") || e.message);
    await page.screenshot({ path: `shots/climb-fail-${floor}.png` }).catch(() => {});
    break;
  }
}

if (to < FLOORS) {
  const t = await towerState();
  if (t.floor !== to + 1 || t.lives !== TOWER_LIVES) errors.push(`stopped on floor ${t.floor} with ${t.lives} hearts`);
} else if (await visible(".tower-victory")) {
  const t = await towerState();
  const txt = await page.locator(".tower-victory").innerText();
  if (!/PlayStation/.test(txt) || !/25 \$/.test(txt)) errors.push("victory without the reward");
  if (!t.won || t.lives !== TOWER_LIVES || t.resets) errors.push(`final state: ${JSON.stringify(t)}`);
  if (shots) await page.screenshot({ path: "shots/climb-victory.png" });
} else errors.push(`no victory (stopped on floor ${floor})`);
const wantReveals = Array.from({ length: FLOORS - 1 }, (_, i) => i + 1).filter((n) => n > Math.max(VISIBLE, from) && n <= to);
if (reveals.join() !== wantReveals.join()) errors.push(`reveals ${reveals.join(",")} (expected ${wantReveals.join(",")})`);
if (to === FLOORS && !examDone) errors.push("the final exam was not played");
console.log(`${answered} questions answered, ${reveals.length} surprise floors, final exam: ${examDone ? "passed" : "no"}, ${Math.round((Date.now() - started) / 1000)} s`);
await browser.close();
console.log(errors.length ? errors.join("\n") : "NO ERRORS");
process.exit(errors.length ? 1 : 0);
