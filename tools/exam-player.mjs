// Plays the final C2 exam in a browser test, through the real screen, with the answer key of the sheet on display
// (test builds expose it as window.__mbExam).
import { perfectAnswers } from "./exam-check.mjs";

const essaysOf = (sheet) => [sheet.writing.part1.model, sheet.writing.part2[0].model];

/** Fills and hands in the paper on screen. `skip` leaves some Reading parts blank. */
export async function sitPaperOnScreen(page, { skip = [] } = {}) {
  const { paper, sheet } = await page.evaluate(() => ({ paper: window.__mbExam.paper, sheet: window.__mbExam.sheet }));
  if (paper === "R") {
    const key = perfectAnswers({ ...sheet, listening: [] }).R;
    let q = 1;
    for (const [i, id] of ["part1", "part2", "part3", "part4", "reading5", "reading6", "reading7"].entries()) {
      await page.locator(".xm-tab").nth(i).click();
      for (const [k, v] of key[id].entries()) {
        const n = q + k;
        if (skip.includes(id)) continue;
        if (id === "reading5") await page.locator("fieldset.c2-q").nth(k).locator(`input[value="${v}"]`).check();
        else if (["part2", "part3", "part4"].includes(id)) await page.fill(`input[aria-label="Question ${n}"]`, v);
        else await page.selectOption(`select[aria-label="Question ${n}"]`, v);
      }
      q += key[id].length;
    }
    await page.click(".xm-hand");
  } else if (paper === "L") {
    const key = perfectAnswers({ ...sheet, part1: { gaps: [] }, part2: { gaps: [] }, part3: { gaps: [] }, part4: [], reading5: { questions: [] }, reading6: { answer: [] }, reading7: { statements: [] } }).L;
    let q = 1;
    for (const [i, rec] of sheet.listening.entries()) {
      await page.waitForFunction((n) => document.querySelector(".xm-body .eyebrow")?.textContent.includes(`enregistrement ${n} `), i + 1);
      if (!(await page.locator(".xm-tasks input, .xm-tasks select").first().isDisabled())) throw new Error("answers open before the recording");
      if (!(await page.locator(".xm-rec-next").isDisabled())) throw new Error("next recording open before listening");
      await page.click("text=Lancer l'écoute");
      let k = 0;
      for (const t of rec.tasks) {
        const n = (t.type === "mc" ? t.questions : t.type === "gap" ? t.items : t.answer).length;
        for (let j = 0; j < n; j++, k++, q++) {
          if (t.type === "mc") await page.locator("fieldset.c2-q").nth(j).locator(`input[value="${key[rec.id][k]}"]`).check();
          else if (t.type === "gap") await page.fill(`input[aria-label="Question ${q}"]`, key[rec.id][k]);
          else await page.selectOption(`select[aria-label="Question ${q}"]`, key[rec.id][k]);
        }
      }
      await page.waitForSelector(".xm-rec-next:not([disabled])");
      await page.click(".xm-rec-next");
    }
  } else {
    const [one, two] = essaysOf(sheet);
    // Typed like on a keyboard: a text inserted in one go is refused.
    await page.locator('textarea[aria-label="Texte 1"]').pressSequentially(one);
    await page.locator(".xm-tab").nth(1).click();
    await page.locator(".xm-body .w-card").first().click();
    await page.locator('textarea[aria-label="Texte 2"]').pressSequentially(two);
    await page.click(".xm-hand");
  }
  await page.locator(".dialog .btn-danger").click();
  return paper;
}

/** From the lobby to the end of the three papers. */
export async function passExam(page, code) {
  await page.fill("#exam-code", code);
  await page.click("text=Ouvrir l'examen");
  for (const paper of ["R", "L", "W"]) {
    await page.waitForSelector(".final >> text=Commencer :", { timeout: 20000 });
    if (paper === "L") {
      await page.click("text=Tester le son");
      await page.click("text=J'ai bien entendu");
    }
    await page.click("text=Commencer :");
    await page.waitForSelector(`.xm[data-paper=${paper}]`);
    await sitPaperOnScreen(page);
    if (paper !== "W") {
      await page.waitForSelector("text=Préparer la suite");
      await page.click("text=Préparer la suite");
    }
  }
  await page.waitForSelector(".tower-pending");
}

/** Faycal opens the check and signs. */
export async function signExam(page, code) {
  await page.fill("#sign-code", code);
  await page.click("text=Ouvrir le contrôle");
  await page.waitForSelector(".xm-control", { timeout: 20000 });
  for (const b of await page.locator(".xm-control .check input").all()) await b.check();
  await page.click("text=Je signe");
}
