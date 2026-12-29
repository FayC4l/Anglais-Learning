// Cambridge C2 Proficiency preparation: three timed mock papers in the real format (same engine as the final exam of
// the Tower, but corrected question by question), and every part of the exam to train on, one exercise at a time.
import { h, icon, shuffle, dialog } from "../ui.js";
import { EXTRA } from "../content.js";
import { state, save, addXp, touchStreak, checkBadges, highestLevelDone } from "../store.js";
import { go } from "../router.js";
import { stopSpeaking, sfx } from "../audio.js";
import { micAvailable, listenOnce } from "../mic.js";
import { confetti } from "../fx.js";
import { mentorSays, quip } from "../humor.js";
import { PAPERS, ORDER, SKILLS, PASS, PASS_PERCENT, percentOf, R_PARTS, makeSheet, markReadingPart, markRecording, scaleOf, overall } from "../exam/format.js";
import { sitPaper, markPaper, scoreCard, reviewPaper, reviewReading, reviewRecording, readingPart, recordingTasks, READING_HELP, playRecording, practiceAudio, canListen, clock } from "./exam.js";
import { quickCheck } from "./writing.js";

const U = () => EXTRA.c2uoe || {};
const P = () => EXTRA.c2papers || {};

export function grade(scale) {
  if (scale >= 220) return { label: "Grade A · C2", cls: "a" };
  if (scale >= 213) return { label: "Grade B · C2", cls: "b" };
  if (scale >= PASS) return { label: "Grade C · C2", cls: "c" };
  if (scale >= 180) return { label: "Niveau C1", cls: "c1" };
  return { label: "Pas encore le niveau C1", cls: "no" };
}

/** `min`: time to spend on the part in the real exam. */
const PARTS = [
  { id: "part1", paper: "R", min: 8, title: "Part 1 · Multiple-choice cloze", fr: "Texte à trous, 4 choix par trou : collocations, expressions figées, nuances.", pool: () => U().part1 },
  { id: "part2", paper: "R", min: 8, title: "Part 2 · Open cloze", fr: "Un seul mot par trou : prépositions, articles, connecteurs, auxiliaires.", pool: () => U().part2 },
  { id: "part3", paper: "R", min: 8, title: "Part 3 · Word formation", fr: "Forme le bon mot à partir du mot en MAJUSCULES.", pool: () => U().part3 },
  { id: "part4", paper: "R", min: 11, title: "Part 4 · Key word transformation", fr: "Réécris la phrase avec le mot imposé, en 3 à 8 mots.", pool: () => U().part4 },
  { id: "reading5", paper: "R", min: 18, title: "Part 5 · Multiple choice", fr: "Un long texte et 6 questions d'inférence, de ton, d'opinion.", pool: () => P().reading5 },
  { id: "reading6", paper: "R", min: 18, title: "Part 6 · Gapped text", fr: "Replace les 7 paragraphes manquants (un intrus).", pool: () => P().reading6 },
  { id: "reading7", paper: "R", min: 18, title: "Part 7 · Multiple matching", fr: "Associe 10 affirmations aux bonnes sections.", pool: () => P().reading7 },
  { id: "listening", paper: "L", min: 10, title: "Listening", fr: "Extraits, monologues à compléter, entretiens, cinq témoignages à associer.", pool: () => P().listening },
  { id: "writing", paper: "W", min: 45, title: "Writing", fr: "Essai (Part 1) et article, lettre, rapport, critique (Part 2), notés au niveau C2.", pool: () => P().writing },
  { id: "speaking", paper: "S", min: 2, title: "Speaking", fr: "Sujets d'oral, chrono et expressions utiles.", pool: () => P().speaking },
];
const partOf = (id) => PARTS.find((p) => p.id === id);
const skillOf = (id) => (id === "listening" ? "listening" : R_PARTS.find((p) => p.id === id)?.skill);

/** Latest scale of each skill in the mock papers: { reading, uoe, listening, writing }. */
const mockScales = () => Object.assign({}, ...ORDER.map((p) => state.c2?.papers?.[p]?.skills || {}));
/** The same in % of the marks. */
const mockPercents = () => Object.assign({}, ...ORDER.map((p) => state.c2?.papers?.[p]?.percents || {}));

export function c2Screen(view, { tab } = {}) {
  if (tab === "writing") return writingList(view);
  const ready = highestLevelDone() >= 9 || state.placement?.band === "C1" || state.placement?.band === "C2";
  const best = (id) => state.c2?.[id]?.best;
  const scales = mockScales();
  const pct = mockPercents();
  const all = Object.keys(SKILLS).every((k) => pct[k] != null);
  const mean = all ? Math.floor(Object.keys(SKILLS).reduce((s, k) => s + pct[k], 0) / 4) : 0;
  const [worst] = Object.keys(SKILLS).sort((a, b) => pct[a] - pct[b]);
  view.append(
    h(
      "div",
      { class: "c2" },
      h("div", { class: "topbar" }, h("button", { type: "button", class: "icon-btn", "aria-label": "Retour", html: icon("back"), onClick: () => go("map") }), h("span", { class: "topbar-title" }, "Prépa C2 Proficiency")),
      h("h1", { class: "page-title" }, "Prépa Cambridge C2 Proficiency"),
      h("p", { class: "page-lead" }, `Le plus haut diplôme d'anglais de Cambridge. L'examen final de la tour suit son format et demande ${PASS_PERCENT} % de moyenne sur les trois épreuves. Ici, tu t'entraînes : mêmes épreuves, mêmes chronos, mais avec la correction.`),
      !ready ? mentorSays("Attention, ici c'est la montagne la plus haute. Je te conseille d'avoir fini la ligne 9 avant de grimper… mais tu peux jeter un œil.", "", "warning") : null,
      h("h2", { class: "section-title" }, "Où tu en es"),
      h("div", { class: "xm-score" }, Object.entries(SKILLS).map(([k, s]) => h("div", { class: `xm-skill ${pct[k] == null ? "none" : pct[k] >= PASS_PERCENT ? "ok" : scales[k] >= PASS ? "mid" : "ko"}` }, h("strong", null, pct[k] == null ? "?" : `${pct[k]} %`), h("span", null, s.name), pct[k] == null ? null : h("small", null, `Cambridge ${scales[k]}`)))),
      h("p", { class: "set-help" }, all ? `Moyenne : ${mean} %. ${mean >= PASS_PERCENT ? "Tu es prêt(e) pour l'examen final." : `Il faut ${PASS_PERCENT} % à l'examen final. À travailler en premier : ${SKILLS[worst].name}.`}` : "Passe les trois épreuves blanches pour connaître ton niveau dans chaque compétence."),
      h("h2", { class: "section-title" }, "Épreuves blanches, en conditions réelles"),
      h("div", { class: "xm-papers" }, ORDER.map((p) => {
        const last = state.c2?.papers?.[p];
        return h("button", { type: "button", class: `xm-paper paper-${p}`, onClick: () => mockPaper(view, p) }, h("strong", null, PAPERS[p].title), h("span", { class: "tag" }, `${PAPERS[p].minutes} min`), h("small", null, PAPERS[p].fr), h("span", { class: "c2-best" }, last ? `Dernière : ${Object.values(last.percents || {}).map((p) => `${p} %`).join(" · ")}, en ${Math.round(last.seconds / 60)} min` : "Pas encore passée"));
      })),
      h("h2", { class: "section-title" }, "S'entraîner partie par partie"),
      h(
        "div",
        { class: "c2-parts" },
        PARTS.filter((p) => p.pool()?.length).map((p) =>
          h(
            "button",
            { type: "button", class: `c2-part paper-${p.paper}`, onClick: () => (p.id === "writing" ? go("c2", { tab: "writing" }) : practice(view, p.id)) },
            h("strong", null, p.title),
            h("small", null, p.fr),
            h("span", { class: "c2-best" }, best(p.id) != null && skillOf(p.id) ? `Meilleur : ${Math.round(best(p.id) * 100)} % (≈ ${scaleOf(skillOf(p.id), best(p.id), 1)})` : `${p.id === "part4" ? Math.floor(p.pool().length / 6) : p.pool().length} exercices · ${p.min} min`),
          ),
        ),
      ),
      h("p", { class: "set-help" }, "Tous les textes sont originaux, écrits pour Mission Bilingue au format de l'examen. Les scores utilisent le barème de conversion publié par Cambridge : ils te situent, mais ne remplacent pas le vrai diplôme."),
    ),
  );
  return undefined;
}

function writingList(view) {
  view.append(
    h(
      "div",
      { class: "c2" },
      h("div", { class: "topbar" }, h("button", { type: "button", class: "icon-btn", "aria-label": "Retour", html: icon("back"), onClick: () => go("c2") }), h("span", { class: "topbar-title" }, "C2 · Writing")),
      h("h1", { class: "page-title" }, "Writing"),
      h("p", { class: "page-lead" }, "Part 1 : un essai qui résume et évalue deux textes (240-280 mots). Part 2 : un article, une lettre, un rapport ou une critique (280-320 mots). La note suit le niveau C2 : un texte sans faute mais simple reste sous 12/20."),
      h("div", { class: "w-grid" }, (P().writing || []).map((t) => h("button", { type: "button", class: "w-card", onClick: () => go("writing", { promptId: t.id }) }, h("span", { class: "tag" }, `Part ${t.part} · ${t.type}`), h("strong", null, t.title), h("small", null, `${t.words[0]}–${t.words[1]} words`)))),
    ),
  );
  return undefined;
}

// ---------- Drawing exercises ----------

const seenOf = (id) => state.c2?.[`seen-${id}`] || [];
const markSeen = (id, ids) => (state.c2[`seen-${id}`] = [...seenOf(id).filter((x) => !ids.includes(x)), ...ids].slice(-60));
/** `n` exercises of a pool, those never seen first, then the ones seen longest ago. */
function draw(id, pool, n = 1) {
  const seen = seenOf(id);
  const list = shuffle(pool).sort((a, b) => seen.indexOf(a.id) - seen.indexOf(b.id)).slice(0, n);
  markSeen(id, list.map((x) => x.id));
  return list;
}
/** Recordings all have "tasks" in the exam; the older practice ones have a list of questions. */
const asRecording = (r) => (r.tasks ? r : { ...r, tasks: [{ type: "mc", questions: r.questions }] });

function mockSheet(paper) {
  const one = (id) => draw(id, partOf(id).pool())[0];
  let form;
  if (paper === "R") form = { part1: one("part1"), part2: one("part2"), part3: one("part3"), part4: draw("part4", U().part4, 6), reading5: one("reading5"), reading6: one("reading6"), reading7: one("reading7"), listening: [] };
  else if (paper === "L") {
    const pool = P().listening.map(asRecording);
    const of = (part, type, n) => draw(`mock-L${part}`, pool.filter((r) => r.part === part && r.tasks[0].type === type), n);
    // 30 questions, as in the exam: the practice recordings have a few more.
    const first = (n) => (r) => ({ ...r, tasks: r.tasks.map((t) => ({ ...t, questions: t.questions.slice(0, n) })) });
    form = { listening: [...of(1, "mc", 2).map(first(3)), ...of(2, "gap", 1), ...of(3, "mc", 1).map(first(5)), ...of(4, "match", 1)] };
  } else {
    const tasks = P().writing;
    return { listening: [], writing: { part1: draw("mock-W1", tasks.filter((t) => t.part === 1))[0], part2: draw("mock-W2", tasks.filter((t) => t.part === 2), 3) } };
  }
  save();
  return paper === "R" ? makeSheet(form, `${Date.now()}`) : { ...form, listening: makeSheet({ ...form, part1: { gaps: [] }, reading5: { questions: [] }, reading6: { options: [], answer: [] } }, `${Date.now()}`).listening };
}

// ---------- A mock paper ----------

async function mockPaper(view, paper) {
  const pool = paper === "L" ? P().listening : [];
  if (pool.some((r) => !canListen(r, practiceAudio(r.id)))) return void dialog({ title: "Pas de voix anglaise", body: "<p>Ton appareil ne lit pas l'anglais à voix haute. Installe une voix anglaise dans ses réglages (Synthèse vocale), puis reviens.</p>" });
  const ok = await dialog({
    title: `${PAPERS[paper].title}, épreuve blanche`,
    body: `<p>${PAPERS[paper].fr}</p><p><strong>${PAPERS[paper].minutes} minutes, sans pause.</strong> La copie est ramassée à la fin du temps. Tu auras ensuite ta note par compétence${paper === "W" ? " et ce qui bloque tes textes" : " et la correction de chaque question"}.</p>`,
    actions: [{ label: "Plus tard", value: false }, { label: "Commencer", value: true, primary: true }],
  });
  if (!ok) return undefined;
  const sheet = mockSheet(paper);
  const audio = Object.fromEntries(sheet.listening.map((r) => [r.id, practiceAudio(r.id)]).filter(([, u]) => u));
  sitPaper(view, { paper, sheet, audio, onQuit: () => go("c2"), onDone: (raw) => mockResult(view, paper, sheet, raw) });
  return undefined;
}

function mockResult(view, paper, sheet, raw) {
  const r = markPaper(paper, sheet, raw);
  const skills = Object.fromEntries(Object.entries(r.skills).map(([k, s]) => [k, s.scale]));
  const percents = Object.fromEntries(Object.entries(r.skills).map(([k, s]) => [k, percentOf(s)]));
  state.c2.papers = { ...(state.c2.papers || {}), [paper]: { at: new Date().toISOString(), skills, percents, seconds: r.seconds } };
  const scales = mockScales();
  if (Object.keys(scales).length === 4) state.c2.mock = { v: 2, scale: overall(Object.values(scales)), at: new Date().toISOString(), papers: Object.entries(scales).map(([k, scale]) => ({ name: SKILLS[k].name, scale })) };
  if (r.texts) for (const t of r.texts) if (t.words) state.writing.push({ id: `${Date.now().toString(36)}${t.type}`, promptId: "", title: t.title, type: t.type, level: 12, text: t.text, score: t.total, criteria: t.criteria, at: new Date().toISOString(), c2: true });
  if (state.writing.length > 60) state.writing.splice(0, state.writing.length - 60);
  const good = Object.values(skills).every((s) => s >= PASS);
  addXp(raw.seconds > 600 ? (good ? 200 : 100) : 10);
  touchStreak();
  save();
  const badges = checkBadges();
  view.replaceChildren(
    h(
      "div",
      { class: "results c2-result" },
      h("p", { class: "eyebrow" }, `Épreuve blanche · ${PAPERS[paper].title}`),
      h("h1", { class: "results-title" }, good ? "Niveau C2 sur cette épreuve !" : "Copie corrigée"),
      scoreCard(r),
      h("p", { class: "results-line" }, Object.entries(skills).map(([k, s]) => `${SKILLS[k].name} : ${grade(s).label}`).join(". "), "."),
      raw.seconds < PAPERS[paper].minutes * 60 * 0.4 && !good ? h("p", { class: "tower-banner" }, "Tu as rendu très vite. Le vrai examen dure tout ce temps parce qu'il faut relire : sers-t'en.") : null,
      mentorSays(good ? "Alors là… chapeau. Et moustache aussi. Refais-le un autre jour : une fois, c'est de la chance ; trois fois, c'est le C2." : quip("fail")),
      h("h2", { class: "section-title" }, "Correction"),
      r.texts ? r.texts.map((t) => h("details", { class: "xm-review", open: true }, h("summary", null, `${t.title} · ${t.total} / 20 · ${t.words} mots`), t.limits.map((l) => h("p", { class: "tower-banner ko" }, l)), t.structures?.length ? h("p", { class: "set-help" }, "Structures avancées repérées : ", t.structures.join(", "), ".") : null, t.words ? quickCheck(t.text, 12) : null)) : reviewPaper(paper, sheet, raw),
      badges.length ? h("div", { class: "new-badges" }, badges.map((b) => h("div", { class: "badge-pop" }, h("span", { html: icon("trophy") }), h("strong", null, b.name), h("small", null, b.desc)))) : null,
      h("div", { class: "result-actions" }, h("button", { type: "button", class: "btn btn-primary btn-xl", onClick: () => go("c2") }, "Retour à la prépa C2")),
    ),
  );
  window.scrollTo({ top: 0 });
  if (good) {
    sfx.win();
    confetti({ count: 160 });
  } else sfx.level();
}

// ---------- One exercise of a part ----------

/** Records a practice score and gives XP. */
function record(id, pct) {
  const c = (state.c2[id] ||= { best: 0, attempts: 0 });
  c.best = Math.max(c.best || 0, pct);
  c.attempts++;
  addXp(Math.round(pct * 40));
  touchStreak();
  save();
  checkBadges();
}

/** The frame of an exercise: title, help, and a clock against the time of the real exam. */
function shell(view, partId, title, sub, ...body) {
  const p = partOf(partId);
  const t0 = Date.now();
  const timer = h("span", { class: "xm-clock", title: "Temps passé / temps conseillé" });
  const tick = () => {
    if (!timer.isConnected && Date.now() - t0 > 1000) return clearInterval(iv);
    const s = (Date.now() - t0) / 1000;
    timer.textContent = `${clock(s)} / ${p.min}:00`;
    timer.classList.toggle("late", s > p.min * 60);
    return undefined;
  };
  const iv = setInterval(tick, 1000);
  tick();
  view.replaceChildren(
    h(
      "div",
      { class: "c2 c2-ex" },
      h("div", { class: "topbar" }, h("button", { type: "button", class: "icon-btn", "aria-label": "Quitter", html: icon("close"), onClick: () => (stopSpeaking(), go("c2")) }), h("span", { class: "topbar-title" }, p.title), partId === "speaking" ? null : timer),
      title ? h("h1", { class: "c2-title" }, title) : null,
      sub ? h("p", { class: "set-help" }, sub) : null,
      ...body,
    ),
  );
  window.scrollTo({ top: 0 });
  return () => clearInterval(iv);
}

const again = (view, partId) => h("div", { class: "result-actions" }, h("button", { type: "button", class: "btn btn-primary btn-xl c2-continue", onClick: () => practice(view, partId) }, "Un autre exercice"), h("button", { type: "button", class: "btn btn-ghost", onClick: () => go("c2") }, "Retour à la prépa C2"));

/** Score, comment and correction under an exercise. */
function correction(view, partId, marks, max, rows) {
  const got = marks.reduce((s, x) => s + x, 0);
  const pct = got / max;
  record(partId, pct);
  sfx[pct >= 0.6 ? "win" : "lose"]();
  if (pct >= 0.8) confetti({ count: 70 });
  const scale = scaleOf(skillOf(partId), pct, 1);
  return h("div", { class: "c2-correction" }, h("p", { class: "c2-score" }, `${got} / ${max}`), h("p", { class: "set-help" }, `À ce rythme, environ ${scale} sur l'échelle Cambridge (${grade(scale).label}).`), mentorSays(quip(pct >= 0.75 ? "perfect" : pct >= 0.5 ? "correct" : "fail")), rows, again(view, partId));
}
/** Colours the answer fields once corrected (one field per question, or one group of radio buttons). */
function paint(box, marks, max) {
  const groups = box.querySelectorAll("fieldset.c2-q");
  const fields = groups.length ? groups : box.querySelectorAll(".c2-select, .c2-input");
  fields.forEach((f, i) => f.classList.add(marks[i] === max ? "ok" : "ko"));
  box.querySelectorAll("input, select").forEach((x) => (x.disabled = true));
}

function practice(view, partId) {
  if (partId === "speaking") return speaking(view, draw(partId, P().speaking)[0]);
  if (partId === "listening") return listening(view, asRecording(draw(partId, P().listening)[0]));
  const items = partId === "part4" ? draw(partId, U().part4, 6) : draw(partId, partOf(partId).pool())[0];
  save();
  const sheet = { [partId]: items };
  const a = [];
  const each = R_PARTS.find((p) => p.id === partId).each;
  if (__MB_TEST__) window.__mbItem = { partId, item: items };
  const box = h("div", { class: "c2-box" }, readingPart(partId, sheet, a, 1, () => {}));
  const check = h("button", { type: "button", class: "btn btn-primary btn-xl" }, "Corriger");
  const stop = shell(view, partId, "", READING_HELP[partId], box, check);
  check.addEventListener("click", () => {
    stop();
    const marks = markReadingPart(partId, sheet, a);
    paint(box, marks, each);
    check.replaceWith(correction(view, partId, marks, marks.length * each, reviewReading(partId, sheet, a)));
  });
  return undefined;
}

/** Listening: read the questions, listen (twice at most), answer. No answer before the first listening. */
function listening(view, rec) {
  save();
  const url = practiceAudio(rec.id);
  const a = [];
  if (__MB_TEST__) window.__mbItem = { partId: "listening", item: rec };
  const box = h("div", { class: "xm-tasks" }, recordingTasks(rec, a, 1));
  const fields = [...box.querySelectorAll("input, select")];
  const check = h("button", { type: "button", class: "btn btn-primary btn-xl", disabled: true }, "Corriger");
  if (!canListen(rec, url)) {
    shell(view, "listening", rec.title, "Ton appareil ne lit pas l'anglais à voix haute. Installe une voix anglaise dans ses réglages (Synthèse vocale), puis reviens.");
    return undefined;
  }
  fields.forEach((x) => (x.disabled = true));
  let plays = 0;
  const player = new Audio();
  const status = h("span", { class: "set-help", role: "status" }, "Lis d'abord les questions.");
  const play = h("button", { type: "button", class: "btn btn-primary" }, h("span", { html: icon("speaker") }), "Écouter l'enregistrement (2 écoutes)");
  play.addEventListener("click", async () => {
    play.disabled = true;
    fields.forEach((x) => (x.disabled = false));
    status.textContent = `Écoute ${plays + 1} sur 2…`;
    const ok = await playRecording(rec, url, player);
    if (ok === null || !box.isConnected || !play.isConnected) return;
    if (ok) plays++;
    status.textContent = !ok ? "Aucun son n'est sorti. Vérifie le volume, puis relance." : plays >= 2 ? "Plus d'écoute disponible." : "Tu peux réécouter une fois.";
    play.disabled = plays >= 2;
    check.disabled = plays < 1;
  });
  const stop = shell(view, "listening", rec.title, `Partie ${rec.part} de l'épreuve d'écoute.`, h("div", { class: "row" }, play, status), box, check);
  check.addEventListener("click", () => {
    stop();
    stopSpeaking();
    player.pause();
    play.remove();
    status.remove();
    const marks = markRecording(rec, a);
    paint(box, marks, 1);
    check.replaceWith(correction(view, "listening", marks, marks.length, reviewRecording(rec, a)));
  });
  return undefined;
}

/** Speaking: preparation, speaking time, optional transcript, self-assessment. */
function speaking(view, item) {
  const timer = h("div", { class: "c2-timer" }, "2:00");
  let t = 120;
  let iv = null;
  const start = h("button", { type: "button", class: "btn btn-primary" }, h("span", { html: icon("clock") }), "Démarrer : 2 minutes pour parler");
  start.addEventListener("click", () => {
    clearInterval(iv);
    t = 120;
    iv = setInterval(() => {
      t--;
      timer.textContent = clock(t);
      if (t <= 0 || !timer.isConnected) {
        clearInterval(iv);
        if (timer.isConnected) sfx.level();
      }
    }, 1000);
  });
  const transcript = h("p", { class: "set-help" });
  const micBtn = h("button", { type: "button", class: "btn btn-ghost", hidden: true }, h("span", { html: icon("mic") }), "Transcrire une phrase");
  micAvailable().then((ok) => (micBtn.hidden = !ok));
  micBtn.addEventListener("click", async () => {
    transcript.textContent = "Je t'écoute…";
    try {
      const alts = await listenOnce({ timeout: 12000 });
      transcript.textContent = `J'ai compris : « ${alts[0] || "?"} ». Si c'est bien ce que tu voulais dire, ta prononciation est claire !`;
    } catch (e) {
      transcript.textContent = e.message;
    }
  });
  const checks = ["J'ai parlé pendant toute la durée, sans longs silences.", "J'ai donné des exemples précis et justifié mon avis.", "J'ai utilisé au moins trois expressions utiles.", "J'ai varié mes structures (conditionnel, inversion, relatives…).", "Je me suis corrigé(e) quand je me suis trompé(e)."];
  const boxes = checks.map((c, i) => h("label", { class: "check" }, h("input", { type: "checkbox", id: `sp-${i}` }), h("span", null, c)));
  const done = h("button", { type: "button", class: "btn btn-go" }, "Terminé");
  done.addEventListener("click", () => {
    clearInterval(iv);
    record("speaking", boxes.filter((b) => b.querySelector("input").checked).length / checks.length);
    done.replaceWith(again(view, "speaking"));
  });
  shell(
    view,
    "speaking",
    `Speaking · Part ${item.part}`,
    "Lis le sujet, prépare-toi 30 secondes, puis parle à voix haute pendant 2 minutes. Enregistre-toi avec ton téléphone pour te réécouter : c'est l'exercice le plus efficace. À la fin de la tour, Faycal te fera parler pour de vrai.",
    h("div", { class: "c2-speak" }, h("p", { class: "c2-speak-prompt" }, item.prompt), item.followups?.length ? h("ul", null, item.followups.map((f) => h("li", null, f))) : null),
    h("h2", { class: "section-title" }, "Expressions utiles"),
    h("ul", { class: "w-list good" }, item.useful.map((u) => h("li", null, u))),
    h("div", { class: "row" }, start, timer, micBtn),
    transcript,
    h("h2", { class: "section-title" }, "Auto-évaluation"),
    ...boxes,
    done,
  );
  return undefined;
}
