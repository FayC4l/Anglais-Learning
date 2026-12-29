// Browser test of the silence rule: a pretend microphone plays a voice during a Tower fight and during the final exam;
// a refused microphone keeps the boss closed. Usage: node tools/smoke-voice.mjs [--shots]   (NO_BUILD=1 reuses the build)
import { chromium } from "playwright-core";
import { execSync } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { micArgs, room, speech, mix } from "./fake-mic.mjs";
import { START } from "./test-vault.mjs";

const shots = process.argv.includes("--shots");
mkdirSync("shots", { recursive: true });
if (!process.env.NO_BUILD) {
  execSync("node tools/test-vault.mjs");
  execSync("node build.mjs", { env: { ...process.env, MB_TEST: "1", OUT_PREFIX: "voice", EXAM_VAULT: resolve("dist/test-vault.json") } });
}
const url = `file:///${resolve("dist/voice-standalone.html").replace(/\\/g, "/")}`;
const exe = [process.env.PW_CHROME, "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", "C:/Program Files/Google/Chrome/Application/chrome.exe", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"].filter(Boolean).find((p) => existsSync(p));
const errors = [];
const must = (ok, msg) => {
  if (!ok) throw new Error(msg);
};

async function scenario(name, { args, floor, told = true, twice = false, tap = true }, fn) {
  const browser = await chromium.launch({ executablePath: exe, args });
  const page = await (await browser.newContext({ viewport: { width: 390, height: 800 }, hasTouch: true, reducedMotion: "reduce" })).newPage();
  page.setDefaultTimeout(20000);
  page.on("pageerror", (e) => errors.push(`${name}: ${e.message}`));
  const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem(`mission-bilingue:p:${JSON.parse(localStorage.getItem("mission-bilingue:global")).activeId}`)));
  const shot = (n) => shots && page.screenshot({ path: `shots/voice-${n}.png` });
  try {
    await page.goto(url, { waitUntil: "domcontentloaded" });
    await page.fill("#player-name", "Hamza");
    await page.click(".age-opt[data-age=ado]");
    await page.click("text=Monter à bord");
    await page.click("text=Je débute de zéro");
    await page.waitForSelector(".map");
    await page.waitForTimeout(400);
    await page.evaluate(([floor, told]) => {
      const key = `mission-bilingue:p:${JSON.parse(localStorage.getItem("mission-bilingue:global")).activeId}`;
      const s = JSON.parse(localStorage.getItem(key));
      for (let L = 1; L <= 11; L++) s.bosses[L] = { defeated: true, at: new Date().toISOString() };
      s.settings.micTold = told;
      s.tower = { id: "t1", seq: 1, floor, lives: 200, maxLives: 200, best: floor, resets: 0, won: false, wonAt: "", shown: floor, pending: 0, prompts: {} };
      localStorage.setItem(key, JSON.stringify(s));
    }, [floor, told]);
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForSelector(".map");
    await page.locator("#line-12 .tower-card").click();
    await page.evaluate(() => {
      window.__mics = 0;
      const ask = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
      navigator.mediaDevices.getUserMedia = async (c) => {
        const s = await ask(c);
        window.__mics++;
        window.__live = [...(window.__live || []), ...s.getTracks()];
        if (window.__slow) await new Promise((r) => setTimeout(r, 1500));
        return s;
      };
    });
    if (twice) await page.locator(".tower-go").evaluate((b) => (b.click(), b.click()));
    else if (tap) await page.click(".tower-go");
    await fn({ page, saved, shot });
    console.log(`ok   ${name}`);
  } catch (e) {
    errors.push(`${name}: ${e.message.split("\n")[0]}`);
    await page.screenshot({ path: `shots/voice-fail-${name.slice(0, 12).replace(/\W/g, "-")}.png` }).catch(() => {});
  } finally {
    await browser.close();
  }
}
const talking = (name) => micArgs(name, mix(room(12), speech(6), 6));

await Promise.all([
  scenario("Tower fight: a warning, then the question is cancelled, the fight goes on", { args: talking("fight"), floor: 7, told: false }, async ({ page, saved, shot }) => {
    must(/Silence total/.test(await page.locator(".boss-rules").innerText()), "the rule is not announced");
    await page.click("text=Combattre");
    await page.waitForSelector(".dialog:has-text('Rien n')");
    await shot("01-explained");
    await page.click(".dialog >> text=J'ai compris");
    await page.waitForSelector(".arena");
    await page.waitForSelector(".laugh:has-text('entends une voix')", { timeout: 30000 });
    await shot("02-warning");
    must(!(await saved()).alerts.length, "the warning was counted");
    must(!(await page.locator(".q-mount.answered").count()), "the warning cancelled the question");
    await page.click(".laugh");
    await page.waitForSelector(".laugh", { state: "detached" });
    await page.waitForSelector(".laugh:has-text('Alerte n°1')", { timeout: 30000 });
    await shot("03-cancelled");
    must(/Question annulée/.test(await page.locator(".feedback:not([hidden]) .fb-title").innerText()), "the question was not cancelled");
    await page.waitForTimeout(400);
    const s = await saved();
    must(s.alerts.length === 1 && /voix/.test(s.alerts[0].how), JSON.stringify(s.alerts));
    must(s.tower.lives === 200 && s.tower.pending === 7, "the fight was lost");
  }),
  scenario("Tower writing boss: talking draws a new subject, the text is kept", { args: talking("writing"), floor: 5, twice: true }, async ({ page, saved }) => {
    await page.waitForSelector("#w-text");
    must((await page.evaluate(() => window.__mics)) === 1, "tapped twice: two microphones");
    await page.fill("#w-text", "My own sentence.");
    await page.waitForSelector(".laugh:has-text('entends une voix')", { timeout: 30000 });
    await page.click(".laugh");
    await page.waitForSelector(".w-new-subject", { timeout: 30000 });
    must((await page.inputValue("#w-text")) === "My own sentence.", "the text was lost");
    must((await saved()).tower.lives === 200, "a heart was lost");
  }),
  scenario("final exam: noted in the file, the paper goes on", { args: talking("exam"), floor: 50 }, async ({ page, saved }) => {
    await page.fill("#exam-code", START[0]);
    await page.click("text=Ouvrir l'examen");
    await page.click("text=Commencer :");
    await page.waitForSelector(".xm");
    await page.waitForSelector(".laugh:has-text('Alerte n°1')", { timeout: 30000 });
    await page.click(".laugh");
    await page.waitForTimeout(500);
    const s = await saved();
    must(/voix/.test(s.alerts[0].how) && s.tower.lives === 200 && s.tower.exam, JSON.stringify(s.alerts));
    must(await page.locator(".xm-tab").first().isVisible(), "the paper stopped");
  }),
  scenario("typing does not hide a voice", { args: micArgs("typing", mix(room(26), speech(10), 16)), floor: 7 }, async ({ page }) => {
    await page.click("text=Combattre");
    await page.waitForSelector(".arena");
    // The room is quiet for 16 s: time to reach a question that is typed.
    for (let i = 0; i < 6 && !(await page.locator(".q-mount input:visible").count()); i++) {
      const q = await page.evaluate(() => window.__mbQ);
      if (q.kind === "error") await page.locator(".error-words .word-chip").nth(q.wrong).click();
      else {
        await page.locator(".q-mount .choice").nth(q.answer).click();
        await page.waitForSelector(".feedback:not([hidden]) .btn-continue");
        await page.waitForTimeout(300);
        await page.click(".btn-continue");
        await page.waitForSelector(".feedback", { state: "hidden" });
      }
    }
    await page.evaluate(() => {
      window.__keys = 0;
      setInterval(() => {
        const el = document.querySelector(".q-mount:not(.answered) input");
        if (!el || document.querySelector(".laugh")) return;
        el.value = el.value ? "" : "a";
        el.dispatchEvent(new Event("input", { bubbles: true }));
        window.__keys++;
      }, 300);
    });
    await page.waitForSelector(".laugh:has-text('entends une voix')", { timeout: 40000 });
    const keys = await page.evaluate(() => window.__keys);
    must(keys > 5, `only ${keys} keys typed: the test proves nothing`);
  }),
  scenario("a lost writing boss tried again: the microphone is asked for again", { args: micArgs("quiet-again"), floor: 5 }, async ({ page, saved }) => {
    await page.waitForSelector("#w-text");
    await page.fill("#w-text", "I like my town because it is nice.");
    await page.click("text=Faire corriger");
    await page.waitForSelector(".drama");
    await page.click(".drama-btn");
    await page.waitForSelector(".drama", { state: "detached" });
    await page.waitForTimeout(31500); // the microphone goes off by itself
    must((await page.evaluate(() => window.__live.filter((t) => t.readyState === "live").length)) === 0, "the microphone stays on over the report");
    await page.evaluate(() => (navigator.mediaDevices.getUserMedia = async () => { throw new DOMException("no", "NotAllowedError"); }));
    await page.click("text=retenter");
    await page.waitForSelector(".dialog:has-text('Pas de micro, pas de boss')");
    await page.click(".dialog .btn-primary");
    must(!(await page.locator("#w-text").count()), "the boss started without the microphone");
    must((await saved()).tower.lives === 199, "another heart was lost");
  }),
  scenario("quiet room: ten questions' time without a word from him", { args: micArgs("quiet-check"), floor: 7 }, async ({ page, saved }) => {
    await page.click("text=Combattre");
    await page.waitForSelector(".arena");
    await page.waitForTimeout(25000);
    must(!(await page.locator(".laugh").count()) && !(await saved()).alerts.length, "he heard a voice in a quiet room");
  }),
  scenario("back to the map while the phone asks: no boss opens, the microphone goes off", { args: micArgs("quiet-back"), floor: 5, tap: false }, async ({ page, saved }) => {
    await page.evaluate(() => (window.__slow = true));
    await page.click(".tower-go");
    await page.click(".topbar .icon-btn");
    await page.waitForSelector(".map");
    await page.waitForTimeout(2500);
    must((await page.locator(".map").count()) && !(await page.locator("#w-text").count()), "the boss opened over the map");
    must((await saved()).tower.lives === 200, "a heart was lost");
    await page.waitForTimeout(31000);
    must((await page.evaluate(() => window.__live.filter((t) => t.readyState === "live").length)) === 0, "a microphone is still on");
  }),
  scenario("microphone refused: the boss stays closed, no heart lost", { args: ["--use-fake-device-for-media-stream", "--deny-permission-prompts"], floor: 7 }, async ({ page, saved, shot }) => {
    await page.click("text=Combattre");
    await page.waitForSelector(".dialog:has-text('Pas de micro, pas de boss')");
    await shot("04-refused");
    await page.click(".dialog .btn-primary");
    must(!(await page.locator(".arena").count()), "the fight started");
    must((await saved()).tower.lives === 200, "a heart was lost");
  }),
]);
console.log(errors.length ? errors.join("\n") : "NO ERRORS");
process.exit(errors.length ? 1 : 0);
