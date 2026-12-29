// Browser test of the final C2 exam on a phone-sized screen: codes, the three papers, a pause with the page closed,
// Faycal's check and the reward; then every way to lose it (weak paper, app left, page closed, time out), pasted
// texts, and a victory won with the old exam.
// Usage: node tools/smoke-exam.mjs [--shots] [--dark]
import { chromium } from "playwright-core";
import { micArgs } from "./fake-mic.mjs";
import { execSync } from "node:child_process";
import { resolve } from "node:path";
import { mkdirSync, existsSync } from "node:fs";
import { START, SIGN } from "./test-vault.mjs";
import { passExam, signExam, sitPaperOnScreen } from "./exam-player.mjs";

const shots = process.argv.includes("--shots");
const dark = process.argv.includes("--dark");
mkdirSync("shots", { recursive: true });
execSync("node tools/test-vault.mjs", { stdio: "inherit" });
execSync(`node build.mjs${process.argv.includes("--dev") ? " --dev" : ""}`, { env: { ...process.env, MB_TEST: "1", OUT_PREFIX: dark ? "exam-dark" : "exam", EXAM_VAULT: resolve("dist/test-vault.json") }, stdio: "inherit" });
const url = `file:///${resolve(`dist/${dark ? "exam-dark" : "exam"}-standalone.html`).replace(/\\/g, "/").replace(/^\//, "")}`;
const CANDIDATES = [process.env.PW_CHROME, "/opt/pw-browsers/chromium-1194/chrome-linux/chrome", "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", "C:/Program Files/Google/Chrome/Application/chrome.exe"].filter(Boolean);
const browser = await chromium.launch({ executablePath: CANDIDATES.find((p) => existsSync(p)), args: micArgs() });
const errors = [];
const scenarios = [];
const step = (label, fn) => scenarios.push([label, fn]);
const must = (ok, msg) => {
  if (!ok) throw new Error(msg);
};

/** One player in a browser context of their own (the scenarios run side by side). */
function player() {
let page;
const shot = async (n) => shots && page.screenshot({ path: `shots/exam-${dark ? "dark-" : ""}${n}.png` });
const saved = () => page.evaluate(() => {
  const g = JSON.parse(localStorage.getItem("mission-bilingue:global"));
  return JSON.parse(localStorage.getItem(`mission-bilingue:p:${g.activeId}`));
});
/** A new player standing in front of the final boss. */
async function candidate(tower = {}, { clock = false, touch = true, awake = true } = {}) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 800 }, hasTouch: touch, reducedMotion: "reduce", colorScheme: dark ? "dark" : "light" });
  page = await ctx.newPage();
  page.setDefaultTimeout(12000);
  if (clock) await page.clock.install();
  // A phone in low battery mode refuses to keep its screen on.
  await page.addInitScript((awake) => {
    const request = async () => {
      if (!awake && !window.__plugged) throw new DOMException("refused", "NotAllowedError");
      return { release: async () => {}, addEventListener() {} };
    };
    Object.defineProperty(navigator, "wakeLock", { value: { request }, configurable: true });
  }, awake);
  await page.addInitScript(() => {
    const voices = [{ name: "Google US English Female", lang: "en-US", voiceURI: "f" }, { name: "Daniel", lang: "en-GB", voiceURI: "m", default: true }];
    window.__said = [];
    Object.defineProperty(window, "speechSynthesis", { value: { getVoices: () => voices, speak(u) { window.__said.push(u.voice?.name); setTimeout(() => u.onend && u.onend(), 1); }, cancel() {}, addEventListener() {} }, configurable: true });
    window.SpeechSynthesisUtterance = function (t) { this.text = t; };
  });
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message} ${(e.stack || "").split("\n").slice(1, 5).map((l) => l.trim().slice(0, 90)).join(" < ")}`));
  page.on("console", (m) => m.type() === "error" && !/fonts\.g|ERR_|net::/.test(m.text()) && errors.push(`console: ${m.text()}`));
  page.on("dialog", (d) => d.accept());
  await page.goto(url, { waitUntil: "domcontentloaded" });
  await page.fill("#player-name", "Hamza");
  await page.click(".age-opt[data-age=ado]");
  await page.click("text=Monter à bord");
  await page.click("text=Je débute de zéro");
  await page.waitForSelector(".map");
  if (clock) await page.clock.runFor(1000);
  await page.evaluate((tower) => {
    const g = JSON.parse(localStorage.getItem("mission-bilingue:global"));
    const key = `mission-bilingue:p:${g.activeId}`;
    const s = JSON.parse(localStorage.getItem(key));
    s.settings.micTold = true;
    for (let L = 1; L <= 11; L++) s.bosses[L] = { defeated: true, at: new Date().toISOString() };
    s.tower = { id: "t1", seq: 1, floor: 50, lives: 200, maxLives: 200, best: 50, resets: 0, won: false, wonAt: "", shown: 50, pending: 0, prompts: {}, ...tower };
    if (s.tower.won) s.bosses[12] = { defeated: true, at: new Date().toISOString() };
    localStorage.setItem(key, JSON.stringify(s));
  }, tower);
  await openTower();
}
async function openTower() {
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForSelector(".map");
  await page.locator("#line-12 .tower-card").click();
}
/** No sideways scrolling on a phone. */
const noOverflow = async (where) => {
  const w = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  must(w <= 0, `${where}: the page is ${w} px too wide`);
};
const openPaper = async (code) => {
  await page.click(".tower-go");
  await page.fill("#exam-code", code);
  await page.click("text=Ouvrir l'examen");
  await page.click("text=Commencer :");
  await page.waitForSelector(".xm");
};
const loseHeart = async (re) => {
  await page.waitForSelector(".drama.life");
  const txt = await page.locator(".drama").innerText();
  must(re.test(txt), `drama: ${txt}`);
  await page.click(".drama-btn");
  await page.waitForSelector(".drama", { state: "detached" });
  const t = (await saved()).tower;
  must(t.lives === 199 && !t.exam && !t.won && t.exams.length === 1, JSON.stringify(t).slice(0, 300));
};
return { get page() { return page; }, shot, saved, candidate, openTower, noOverflow, openPaper, loseHeart };
}
step("codes: refused when wrong, then the three papers, the check and the reward", async ({ shot, saved, candidate, openTower, noOverflow, openPaper, loseHeart }, on) => {
  await candidate();
  const page = on();
  must(!/PlayStation.*Vérifié/s.test(await page.locator("#view").innerText()), "reward too early");
  await page.click(".tower-go");
  await page.waitForSelector("#exam-code");
  await noOverflow("lobby");
  await shot("01-lobby");
  await page.fill("#exam-code", "E01-ZZZZZ-ZZZZZ");
  await page.click("text=Ouvrir l'examen");
  await page.waitForSelector(".xm-msg:has-text('Code faux')");
  await passExam(page, START[0]);
  await noOverflow("pending");
  await shot("05-pending");
  let s = await saved();
  must(s.tower.exam.status === "passed" && !s.tower.won && !s.bosses[12]?.defeated, "won before Faycal's signature");
  must(!/PlayStation/.test(await page.locator("#view").innerText()), "the reward shows before the signature");
  must(s.tower.lives === 200, "a heart was lost");
  await page.fill("#sign-code", "V01-ZZZZZ-ZZZZZ");
  await page.click("text=Ouvrir le contrôle");
  await page.waitForSelector(".xm-msg:has-text('Code faux')");
  await page.fill("#sign-code", SIGN[0]);
  await page.click("text=Ouvrir le contrôle");
  await page.waitForSelector(".xm-control", { timeout: 20000 });
  await noOverflow("control");
  const txt = await page.locator(".xm-control").innerText();
  must(/À regarder de près/.test(txt) && /Reading & Use of English réussi en 0 min/.test(txt), "no warning about an exam done in seconds");
  must((await page.locator(".xm-ask > li").count()) === 4, "4 control questions expected");
  must(await page.locator("text=Je signe").isDisabled(), "signing without the checks");
  if (shots) await page.screenshot({ path: `shots/exam-${dark ? "dark-" : ""}06-control.png`, fullPage: true });
  for (const b of await page.locator(".xm-control .check input").all()) await b.check();
  await page.click("text=Je signe");
  await page.waitForSelector(".tower-victory");
  must(/PlayStation/.test(await page.locator(".tower-victory").innerText()), "no reward after the signature");
  await shot("07-victory");
  s = await saved();
  must(s.tower.won && s.tower.verified.code === "V01" && s.bosses[12].defeated, "victory not saved");
});
step("a pause with the page closed keeps the papers passed and asks for the same code", async ({ shot, saved, candidate, openTower, noOverflow, openPaper, loseHeart }, on) => {
  await candidate();
  const page = on();
  await openPaper(START[0]);
  await noOverflow("reading");
  await shot("02-reading");
  await page.locator(".xm-tab").nth(5).click();
  await noOverflow("part 6");
  await sitPaperOnScreen(page);
  await page.waitForSelector("text=Préparer la suite");
  await shot("03-paper-passed");
  await openTower();
  must(/Continuer l'examen final/.test(await page.locator(".tower-go").innerText()), "the exam is not resumed");
  await page.click(".tower-go");
  await page.fill("#exam-code", START[1]);
  await page.click("text=Ouvrir l'examen");
  await page.waitForSelector(".xm-msg:has-text('E01')");
  await page.fill("#exam-code", START[0]);
  await page.click("text=Ouvrir l'examen");
  await page.waitForSelector("text=Commencer : Listening");
  must(await page.locator("text=Commencer : Listening").isDisabled(), "Listening without the sound test");
  await page.click("text=Tester le son");
  await page.click("text=J'ai bien entendu");
  await page.click("text=Commencer : Listening");
  await page.waitForSelector(".xm[data-paper=L]");
  await noOverflow("listening");
  await shot("04-listening");
  await page.click("text=Lancer l'écoute");
  await page.waitForSelector(".xm-rec-next:not([disabled])");
  const voices = await page.evaluate(() => new Set(window.__said).size);
  must(voices === 2, `${voices} voice(s) for a man and a woman`);
});
step("a weak paper does not stop the exam; under 80 % at the end it is lost, with the score", async ({ shot, saved, candidate, openTower, noOverflow, openPaper, loseHeart }, on) => {
  await candidate();
  const page = on();
  await openPaper(START[0]);
  await sitPaperOnScreen(page, { skip: ["part2", "part3", "reading7"] });
  await page.waitForSelector("text=Préparer la suite");
  must(/il te faut \d+ % en moyenne/.test(await page.locator(".results").innerText()), "what is still needed is not shown");
  await noOverflow("paper done");
  await shot("08a-weak-paper");
  let s = await saved();
  must(s.tower.exam?.status === "running" && s.tower.lives === 200, "the weak paper stopped the exam");
  // The Listening is given; the Writing is handed in blank.
  await page.waitForTimeout(400);
  await page.evaluate(() => {
    const key = `mission-bilingue:p:${JSON.parse(localStorage.getItem("mission-bilingue:global")).activeId}`;
    const s = JSON.parse(localStorage.getItem(key));
    s.tower.exam.results.L = { skills: { listening: { marks: 27, max: 30, scale: 225 } }, parts: [], seconds: 2400, flags: [], at: new Date().toISOString() };
    localStorage.setItem(key, JSON.stringify(s));
    localStorage.removeItem("mission-bilingue:towers");
  });
  await openTower();
  await openPaper(START[0]);
  await page.waitForSelector(".xm[data-paper=W]");
  await page.click(".xm-hand");
  await page.locator(".dialog .btn-danger").click();
  await loseHeart(/Score final : \d+ %/);
  const end = await page.locator(".results").innerText();
  must(/Score final : \d+ %/.test(end) && /Writing/.test(end) && (await page.locator(".score-ring").count()), `no final score: ${end.slice(0, 200)}`);
  await noOverflow("final score");
  if (shots) await page.screenshot({ path: `shots/exam-${dark ? "dark-" : ""}08-failed.png`, fullPage: true });
  s = await saved();
  must(s.tower.exams[0].percent > 0 && s.tower.exams[0].percent < 80, JSON.stringify(s.tower.exams));
  await page.click("text=Retour à la tour");
  await page.click(".tower-go");
  must(/Dernier essai .*\d+ %/.test(await page.locator(".final").innerText()), "the last score is not shown");
  await page.fill("#exam-code", START[0]);
  await page.click("text=Ouvrir l'examen");
  await page.waitForSelector(".xm-msg:has-text('déjà servi')");
  const first = (await saved()).tower.exams[0].form;
  await page.fill("#exam-code", START[1]);
  await page.click("text=Ouvrir l'examen");
  await page.waitForSelector("text=Commencer :");
  must((await saved()).tower.exam.form !== first, "the same texts are given again");
});
step("leaving the app during a paper loses the exam", async ({ shot, saved, candidate, openTower, noOverflow, openPaper, loseHeart }, on) => {
  await candidate();
  const page = on();
  await openPaper(START[0]);
  await page.evaluate(async () => {
    Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
    await new Promise((r) => setTimeout(r, 2300));
    Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await page.waitForSelector(".laugh");
  await page.click(".laugh");
  await loseHeart(/quitté l'appli/);
});
step("leaving while he laughs about something else loses the exam too; the alerts survive an old save", async ({ saved, candidate, openPaper, loseHeart }, on) => {
  await candidate();
  const page = on();
  await openPaper(START[0]);
  await page.keyboard.press("PrintScreen");
  await page.waitForSelector(".laugh");
  await page.waitForTimeout(300);
  const x = (await saved()).tower.exam;
  must(x.alerts?.length === 1, `alerts kept with the exam: ${JSON.stringify(x.alerts)}`);
  await page.evaluate(async () => {
    Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
    await new Promise((r) => setTimeout(r, 2200));
    Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await loseHeart(/quitté l'appli/);
});
step("choosing in a list is not leaving", async ({ shot, saved, candidate, openTower, noOverflow, openPaper, loseHeart }, on) => {
  await candidate();
  const page = on();
  await openPaper(START[0]);
  await page.locator(".xm select").first().focus();
  await page.evaluate(async () => {
    window.dispatchEvent(new Event("blur"));
    await new Promise((r) => setTimeout(r, 2300));
    window.dispatchEvent(new Event("focus"));
  });
  await page.waitForTimeout(300);
  must(!(await page.locator(".laugh, .drama").count()), "the exam was lost");
});
step("on a computer, a list left open does not hide an exit", async ({ candidate, openPaper, loseHeart }, on) => {
  await candidate({}, { touch: false });
  const page = on();
  await openPaper(START[0]);
  await page.locator(".xm select").first().focus();
  await page.evaluate(async () => {
    window.dispatchEvent(new Event("blur"));
    await new Promise((r) => setTimeout(r, 2300));
    window.dispatchEvent(new Event("focus"));
  });
  await loseHeart(/quitté l'appli/);
});
step("a phone that refuses to keep its screen on: said before the paper, nothing is lost", async ({ shot, saved, candidate }, on) => {
  await candidate({}, { awake: false });
  const page = on();
  await page.click(".tower-go");
  await page.fill("#exam-code", START[0]);
  await page.click("text=Ouvrir l'examen");
  await page.click("text=Commencer :");
  await page.waitForSelector(".dialog:has-text('économie d')");
  await shot("09-screen");
  await page.click(".dialog >> text=Je règle ça d'abord");
  await page.waitForTimeout(400);
  const t = (await saved()).tower;
  must(!(await page.locator(".xm").count()) && t.lives === 200 && !t.pending && t.exam?.status === "running", `started all the same: ${JSON.stringify(t).slice(0, 200)}`);
  await page.evaluate(() => (window.__plugged = true));
  await page.click("text=Commencer :");
  await page.waitForSelector(".xm");
});
step("closing the page during a paper loses the exam", async ({ shot, saved, candidate, openTower, noOverflow, openPaper, loseHeart }, on) => {
  await candidate();
  const page = on();
  await openPaper(START[0]);
  await openTower();
  await loseHeart(/fuir/);
});
step("giving up is confirmed, then loses the exam", async ({ shot, saved, candidate, openTower, noOverflow, openPaper, loseHeart }, on) => {
  await candidate();
  const page = on();
  await openPaper(START[0]);
  await page.click(".xm-bar .icon-btn");
  await page.click(".dialog .btn-danger");
  await loseHeart(/Abandonner/);
});
step("the paper is collected when the time is up", async ({ shot, saved, candidate, openTower, noOverflow, openPaper, loseHeart }, on) => {
  await candidate({}, { clock: true });
  const page = on();
  await page.clock.runFor(1000);
  await page.click(".tower-go");
  await page.fill("#exam-code", START[0]);
  await page.press("#exam-code", "Enter");
  await page.waitForSelector("text=Commencer :", { timeout: 20000 });
  await page.click("text=Commencer :");
  await page.waitForSelector(".xm");
  await page.clock.runFor(60 * 1000);
  must(/^(88:5|89:0)/.test(await page.locator(".xm-clock").innerText()), `clock: ${await page.locator(".xm-clock").innerText()}`);
  await page.clock.fastForward(89 * 60 * 1000);
  await page.clock.runFor(4000);
  must(!(await page.locator(".xm").count()), "still writing after 90 minutes");
  must(/Préparer la suite/.test(await page.locator("#view").innerText()), "the paper was not marked");
});
step("a ready-made text is refused, an essay in simple English fails", async ({ shot, saved, candidate, openTower, noOverflow, openPaper, loseHeart }, on) => {
  const at = new Date().toISOString();
  const r = (skills) => ({ skills: Object.fromEntries(skills.map((k) => [k, { marks: 85, max: 100, scale: 221 }])), parts: [], seconds: 4000, flags: [], control: [], at });
  await candidate({ exam: { id: "x1", form: "S", code: "E02", status: "running", at, results: { R: r(["reading", "uoe"]), L: r(["listening"]) } } });
  const page = on();
  await openPaper(START[1]);
  await page.waitForSelector(".xm[data-paper=W]");
  await noOverflow("writing");
  const area = page.locator('textarea[aria-label="Texte 1"]');
  const text = "Cars are a problem in our city because the air is bad and people are sick. ";
  await area.fill(text);
  must((await area.inputValue()) === "", "a text inserted in one go was accepted");
  await page.waitForSelector(".laugh");
  await page.click(".laugh");
  await page.waitForSelector(".laugh", { state: "detached" });
  await area.evaluate((el) => {
    const d = new DataTransfer();
    d.setData("text/plain", "pasted");
    el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: d, bubbles: true, cancelable: true }));
  });
  must((await area.inputValue()) === "", "pasted");
  if (await page.locator(".laugh").count()) await page.click(".laugh");
  await page.waitForSelector(".laugh", { state: "detached" });
  // One's own text: a paragraph can be moved, and undone.
  const alerts = (await saved()).alerts.length;
  const first = "My opening paragraph, which I would rather put somewhere else in this essay. ";
  await area.pressSequentially(first + "Then the rest.");
  await area.evaluate((el, n) => el.setSelectionRange(0, n), first.length);
  await area.press("Control+x");
  must((await area.inputValue()) === "Then the rest.", "cut refused");
  await area.press("Control+End");
  await area.press("Control+v");
  must((await area.inputValue()) === `Then the rest.${first}`, `the paragraph was lost: ${await area.inputValue()}`);
  await area.press("Control+a");
  await area.press("Delete");
  await area.press("Control+z");
  must((await area.inputValue()).length > 60, "undo refused");
  must(!(await page.locator(".laugh").count()) && (await saved()).alerts.length === alerts, "moving one's own text was taken for cheating");
  // A keyboard that rewrites the whole text, without changing its length much.
  await area.evaluate((el) => {
    el.value = "Vehicular emissions exert a pernicious influence upon public health in most of our cities nowadays.";
    el.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertReplacementText" }));
  });
  must(/Then the rest/.test(await area.inputValue()), "a rewritten text was accepted");
  await page.waitForSelector(".laugh");
  await page.click(".laugh");
  await page.waitForSelector(".laugh", { state: "detached" });
  await area.press("Control+a");
  await area.press("Delete");
  await area.pressSequentially(text.repeat(17));
  await shot("09-writing");
  await page.locator(".xm-tab").nth(1).click();
  await page.locator(".xm-body .w-card").first().click();
  await page.locator('textarea[aria-label="Texte 2"]').pressSequentially("I like this place. It is nice and I go there with my friends every day. ".repeat(20));
  await page.click(".xm-hand");
  await page.locator(".dialog .btn-danger").click();
  await loseHeart(/Score final : 7\d %/);
  must(/travailler en premier : Writing/.test(await page.locator(".results").innerText()), "the weak skill is not named");
});
step("a victory won with the old exam waits for Faycal, who can sign it", async ({ shot, saved, candidate, openTower, noOverflow, openPaper, loseHeart }, on) => {
  await candidate({ won: true, wonAt: new Date().toISOString() });
  const page = on();
  await page.waitForSelector(".tower-pending");
  must(/ancien examen/.test(await page.locator(".tower-pending").innerText()), "no explanation");
  await shot("10-old-victory");
  await signExam(page, SIGN[1]);
  await page.waitForSelector(".tower-victory");
});
step("…or the new exam is sat instead, without losing a heart", async ({ shot, saved, candidate, openTower, noOverflow, openPaper, loseHeart }, on) => {
  await candidate({ won: true, wonAt: new Date().toISOString() });
  const page = on();
  await page.click(".tower-pending .btn-primary");
  await page.click(".dialog .btn-primary");
  await page.waitForSelector("#exam-code");
  const s = await saved();
  must(!s.tower.won && s.tower.oldWonAt && s.tower.lives === 200 && s.tower.floor === 50, JSON.stringify(s.tower));
});
step("…and losing the new exam then costs neither a heart nor a floor, even with one heart left", async ({ shot, saved, candidate, openTower }, on) => {
  await candidate({ won: true, wonAt: new Date().toISOString(), lives: 1 });
  const page = on();
  const before = await saved();
  await page.click(".tower-pending .btn-primary");
  await page.click(".dialog .btn-primary");
  await page.fill("#exam-code", START[0]);
  await page.click("text=Ouvrir l'examen");
  await page.click("text=Commencer :");
  await page.waitForSelector(".xm");
  await openTower(); // the page is closed in the middle of a paper
  await page.waitForSelector(".drama:has-text('EXAMEN PERDU')");
  must(/gardes ton étage et tous tes cœurs/.test(await page.locator(".drama").innerText()), "the drama does not say that nothing is lost");
  await page.waitForSelector(".drama-btn:not([hidden])");
  await shot("11-kept");
  await page.click(".drama-btn");
  await page.waitForSelector(".tower-go");
  const s = await saved();
  must(s.tower.floor === 50 && s.tower.lives === 1 && !s.tower.resets && !s.tower.pending && !s.tower.exam && s.tower.exams.length === 1, JSON.stringify(s.tower).slice(0, 300));
  must(s.xp >= before.xp && JSON.stringify(s.units) === JSON.stringify(before.units) && Object.keys(before.bosses).slice(0, 11).every((L) => s.bosses[L].defeated), "progress was lost");
});

const queue = [...scenarios];
await Promise.all(
  Array.from({ length: 5 }, async () => {
    for (let next = queue.shift(); next; next = queue.shift()) {
      const [label, fn] = next;
      const p = player();
      const t0 = Date.now();
      try {
        await fn(p, () => p.page);
        console.log(`ok   ${label} (${Math.round((Date.now() - t0) / 1000)} s)`);
      } catch (e) {
        console.log(`FAIL ${label}`);
        errors.push(`${label}: ${e.message.split("\n").slice(0, 3).join(" ")}`);
        await p.page?.screenshot({ path: `shots/exam-fail-${label.replace(/\W+/g, "_").slice(0, 50)}.png` }).catch(() => {});
      }
      await p.page?.context().close().catch(() => {});
    }
  }),
);
await browser.close();
console.log(errors.length ? errors.join("\n") : "NO ERRORS");
process.exit(errors.length ? 1 : 0);
