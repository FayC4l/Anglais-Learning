// The final boss of the Tower: the sealed C2 exam. An access code given by Faycal opens it; three papers, always sat to
// the end; a final score in % (80 % to win); then Faycal checks the candidate in person and signs with a second code.
import { h, icon, dialog } from "../ui.js";
import { EXTRA } from "../content.js";
import { state, tower, startTowerFloor, examStart, examPaper, examPassed, examLost, signVictory, retakeFinal, towerSafe, codeOwner, burnCode, checkBadges, addXp } from "../store.js";
import { FLOORS } from "../tower.js";
import { family } from "../profiles.js";
import { go } from "../router.js";
import { speakParts, stopSpeaking, ttsReady, sfx } from "../audio.js";
import { confetti } from "../fx.js";
import { mentorSays } from "../humor.js";
import { alertCount, guardLeaving, silenceGate, stopVoiceWatch } from "../anticheat.js";
import { PAPERS, ORDER, SKILLS, PASS_PERCENT, makeSheet, percentOf, finalScore, stillNeeded, controlQuestions, essayWords } from "../exam/format.js";
import { openWithCode, openJson, openBytes, parseCode } from "../exam/crypto.js";
import { sitPaper, markPaper, scoreCard, scoreRing, skillBoxes, minutes, canKeepAwake, awakeAllowed } from "./exam.js";
import { drama, victory } from "./tower.js";

const vault = () => EXTRA.examVault;
/** The opened exam: in memory only, so the code is asked again when the page has been closed. */
let session = null;

const dateFr = (at) => new Date(at).toLocaleDateString("fr-CA");
const topbar = (title) => h("div", { class: "topbar" }, h("button", { type: "button", class: "icon-btn", "aria-label": "Retour à la tour", html: icon("back"), onClick: () => go("tower") }), h("span", { class: "topbar-title" }, title));
const nextPaper = (x) => ORDER.find((p) => !x?.results[p]);

/** Which form this candidate sits: the brothers do not start with the same one, and each new try changes it. */
function pickForm() {
  const ids = Object.keys(vault().forms).sort();
  let n = (tower().exams || []).length;
  for (const c of state.player.id || state.player.name || "") n = (n + c.charCodeAt(0)) % 1000003;
  const last = (tower().exams || []).slice(-1)[0]?.form;
  const id = ids[n % ids.length];
  return id === last && ids.length > 1 ? ids[(n + 1) % ids.length] : id;
}

// ---------- Before the exam ----------

export function finalLobby(view) {
  const x = tower().exam;
  if (!vault() || !globalThis.crypto?.subtle) {
    view.replaceChildren(h("div", { class: "tower final" }, topbar("L'examen final"), mentorSays(vault() ? "Ton navigateur est trop ancien (ou la page n'est pas en https) : je ne peux pas ouvrir l'enveloppe de l'examen." : "L'enveloppe de l'examen n'est pas arrivée. Demande à Faycal.", "", "warning")));
    return undefined;
  }
  if (x && session?.examId === x.id) return paperLobby(view, nextPaper(x));
  const input = h("input", { type: "text", class: "field xm-code", id: "exam-code", autocomplete: "off", autocapitalize: "characters", spellcheck: "false", placeholder: "E00-XXXXX-XXXXX", maxlength: 20 });
  const msg = h("p", { class: "xm-msg", role: "status" });
  const open = h("button", { type: "submit", class: "btn btn-primary btn-xl" }, h("span", { html: icon("lock") }), "Ouvrir l'examen");
  const form = h("form", { class: "xm-codeform" }, h("label", { class: "field-label", for: "exam-code" }, x ? `Retape ton code (il commence par ${x.code})` : "Code donné par Faycal"), input, open, msg);
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const code = parseCode(input.value);
    if (!code || code.id[0] !== "E") return void (msg.textContent = "Ce n'est pas un code d'examen. Il ressemble à E00-XXXXX-XXXXX.");
    if (x && code.id !== x.code) return void (msg.textContent = `Ton examen a commencé avec le code ${x.code} : c'est celui-là qu'il faut.`);
    if (!x && codeOwner(code.id)) return void (msg.textContent = "Ce code a déjà servi. Demande un nouveau code à Faycal.");
    open.disabled = true;
    msg.textContent = "J'ouvre l'enveloppe…";
    const key = await openWithCode(vault().codes, input.value);
    if (!form.isConnected) return undefined; // left meanwhile: the code is not used
    open.disabled = false;
    if (!key) return void (msg.textContent = "Code faux. Vérifie chaque caractère avec Faycal.");
    const id = x?.form || pickForm();
    const paper = await openJson(key, vault().forms[id], `form:${id}`);
    if (!form.isConnected) return undefined;
    const exam = x || examStart({ form: id, code: code.id });
    session = { examId: exam.id, key, form: paper };
    return paperLobby(view, nextPaper(exam));
  });
  view.replaceChildren(
    h(
      "div",
      { class: "tower final" },
      topbar("Le boss final"),
      h("p", { class: "eyebrow" }, "Examen C2 · format Cambridge"),
      h("h1", { class: "tower-name" }, x ? "Ton examen continue" : "L'examen final"),
      x ? progress(x) : lastTry(),
      h(
        "ul",
        { class: "test-rules boss-rules" },
        h("li", null, h("span", { html: icon("clock") }), h("span", null, h("strong", null, "3 épreuves, environ 4 heures en tout. "), "Reading & Use of English (90 min), Listening (50 min au plus), Writing (90 min). Tu peux faire une pause entre deux épreuves, même jusqu'au lendemain. Jamais pendant.")),
        h("li", null, h("span", { html: icon("trophy") }), h("span", null, h("strong", null, `${PASS_PERCENT} % pour gagner. `), "Tu passes les 3 épreuves jusqu'au bout, même si l'une se passe mal. Ton score final est la moyenne de Reading, Use of English, Listening et Writing.")),
        h("li", null, h("span", { html: icon("eye") }), h("span", null, h("strong", null, "Sortir = perdu. "), `Quitter l'appli, prendre un appel ou fermer la page pendant une épreuve : examen perdu${towerSafe() ? "" : ", un cœur en moins"}, et il faut un nouveau code.${towerSafe() ? " Ton étage et tes cœurs ne risquent rien." : ""}`)),
        h("li", null, h("span", { html: icon("mic") }), h("span", null, h("strong", null, "Silence. "), "Le micro écoute s'il y a une voix (toi, une IA, un frère). Chaque voix est notée dans ton dossier. Rien n'est enregistré.")),
        h("li", null, h("span", { html: icon("shield") }), h("span", null, h("strong", null, "Faycal vérifie à la fin. "), "Durée de chaque épreuve, alertes et copies lui sont montrées, puis il te pose des questions sur TES réponses. Sans sa signature, pas de victoire et pas de récompense.")),
      ),
      mentorSays(x ? "Tu es revenu(e). J'avais gardé ta chaise. Et mon œil sur la porte." : "Personne ne connaît ces textes, pas même Internet. Moi, si. Mais je ne dirai rien.", "", "warning"),
      form,
    ),
  );
  window.scrollTo({ top: 0 }); // the rules first: focusing the field would jump over them on a phone
  return undefined;
}

/** What happened last time, before a new try. */
function lastTry() {
  const e = (tower().exams || []).slice(-1)[0];
  if (!e) return null;
  return h("p", { class: "tower-banner" }, h("strong", null, `Dernier essai (${dateFr(e.at)}) : `), e.percent != null ? `${e.percent} %. Il faut ${PASS_PERCENT} %.` : `${e.reason}.`);
}

const progress = (x) =>
  h(
    "ol",
    { class: "xm-progress" },
    ORDER.map((p) => {
      const r = x.results[p];
      return h("li", { class: r ? "done" : p === nextPaper(x) ? "now" : "" }, h("strong", null, PAPERS[p].title), h("small", null, r ? Object.values(r.skills).map((s) => `${percentOf(s)} %`).join(" · ") : `${PAPERS[p].minutes} min`));
    }),
  );

/** Just before a paper: last advice, sound test for the Listening. */
function paperLobby(view, paper) {
  const P = PAPERS[paper];
  const x = tower().exam;
  const start = h("button", { type: "button", class: "btn btn-primary btn-xl" }, `Commencer : ${P.title}`);
  const msg = h("p", { class: "xm-msg", role: "status" });
  let test = null;
  if (paper === "L") {
    start.disabled = true;
    const heard = h("button", { type: "button", class: "btn btn-go", hidden: true, onClick: () => ((start.disabled = false), (msg.textContent = "Parfait. Ne touche plus au volume.")) }, "J'ai bien entendu");
    const play = h("button", { type: "button", class: "btn btn-ghost" }, h("span", { html: icon("speaker") }), "Tester le son");
    play.addEventListener("click", async () => {
      play.disabled = true;
      msg.textContent = "Écoute…";
      await speakParts([{ text: "This is a sound test. If you can hear this sentence clearly, you are ready to begin.", lang: "en" }]);
      play.disabled = false;
      heard.hidden = false;
      msg.textContent = "Tu as entendu une phrase en anglais ? Sinon, monte le volume et coupe le mode silencieux.";
    });
    test = h("div", { class: "row" }, play, heard);
    const sealed = session.form.listening.every((r) => vault().audio?.[r.id]);
    if (!sealed && !ttsReady()) {
      play.disabled = true;
      msg.textContent = "Ton appareil n'a pas de voix anglaise. Installe-la dans ses réglages (Synthèse vocale), ou fais cette épreuve sur un autre appareil.";
    }
  }
  start.addEventListener("click", async () => {
    start.disabled = true;
    stopSpeaking();
    if (canKeepAwake() && !(await awakeAllowed())) {
      const go = await dialog({
        title: "Ton écran peut s'éteindre",
        body: "<p>Ton téléphone refuse de garder l'écran allumé (souvent le <strong>mode économie d'énergie</strong>). S'il se verrouille pendant l'épreuve, l'examen est perdu.</p><p>Branche-le, coupe l'économie d'énergie, ou règle le verrouillage automatique sur « Jamais ».</p>",
        actions: [{ label: "Je règle ça d'abord", value: false, primary: true }, { label: "C'est réglé, je commence", value: true }],
      });
      if (!go) return void (start.disabled = false);
    }
    if (paper !== "L" && !(await silenceGate({ exam: true }))) return void (start.disabled = false);
    if (!start.isConnected) return;
    try {
      const audio = paper === "L" ? await loadAudio((n, all) => (msg.textContent = `Je prépare les enregistrements… ${n}/${all}`)) : {};
      if (!start.isConnected) return void Object.values(audio).forEach((u) => URL.revokeObjectURL(u));
      run(view, paper, audio);
    } catch {
      msg.textContent = "Les enregistrements n'ont pas pu être téléchargés. Vérifie ta connexion, puis réessaie : rien n'a commencé.";
      start.disabled = false;
    }
  });
  view.replaceChildren(
    h(
      "div",
      { class: "tower final" },
      topbar("L'examen final"),
      progress(x),
      h("h1", { class: "tower-name" }, P.title),
      h("p", { class: "page-lead" }, `${P.fr} ${P.minutes} minutes au plus.`),
      h(
        "ul",
        { class: "test-rules boss-rules" },
        h("li", null, h("span", { html: icon("shield") }), "Mets le téléphone en mode Avion ou Ne pas déranger : un appel qui ouvre une autre appli te ferait perdre l'examen."),
        h("li", null, h("span", { html: icon("bolt") }), "Batterie pleine ou téléphone branché, toilettes faites, verre d'eau prêt."),
        canKeepAwake() ? null : h("li", { class: "warn" }, h("span", { html: icon("clock") }), h("strong", null, "Ton appareil peut s'éteindre tout seul : règle le verrouillage automatique sur « Jamais » avant de commencer.")),
        paper === "R" ? h("li", null, h("span", { html: icon("clock") }), "Conseil : 35 minutes pour les parties 1 à 4, 55 pour les trois longs textes.") : null,
        paper === "L" ? h("li", null, h("span", { html: icon("speaker") }), "Écouteurs conseillés. Chaque enregistrement passe deux fois, puis on ne revient plus en arrière.") : null,
        paper === "W" ? h("li", null, h("span", { html: icon("spell") }), "Un clavier d'ordinateur est plus confortable. Coupe la correction automatique et les suggestions : une phrase insérée d'un coup est refusée.") : null,
      ),
      test,
      start,
      msg,
      h("p", { class: "set-help" }, "Pas prêt(e) ? Reviens plus tard, rien n'est perdu tant que l'épreuve n'a pas commencé."),
    ),
  );
  window.scrollTo({ top: 0 });
  return undefined;
}

/** Downloads and opens the sealed recordings: { recording id: blob URL }. */
async function loadAudio(onStep) {
  const list = session.form.listening.filter((r) => vault().audio?.[r.id]);
  const out = {};
  for (const [i, r] of list.entries()) {
    onStep(i + 1, list.length);
    const a = vault().audio[r.id];
    const res = await fetch(a.file);
    if (!res.ok) throw new Error(`audio ${res.status}`);
    out[r.id] = URL.createObjectURL(new Blob([await openBytes(session.key, a.iv, new Uint8Array(await res.arrayBuffer()), `audio:${r.id}`)], { type: "audio/mpeg" }));
  }
  return out;
}

// ---------- A paper of the exam ----------

function run(view, paper, audio) {
  const x = tower().exam;
  const sheet = makeSheet(session.form, x.id);
  if (paper === "L") stopVoiceWatch(); // the recordings are voices, and an open microphone lowers the sound on iPhone
  startTowerFloor(FLOORS); // from now on, a closed page is a lost exam
  let over = false;
  const end = () => {
    if (over) return false;
    over = true;
    unguard();
    ui.stop();
    Object.values(audio).forEach((u) => URL.revokeObjectURL(u));
    return true;
  };
  const unguard = guardLeaving(async (laughed) => {
    if (!end()) return;
    const r = examLost(`appli quittée pendant ${PAPERS[paper].title}`);
    checkBadges();
    await laughed;
    await drama(r, "Tu as quitté l'appli pendant l'examen final : c'est un examen perdu.");
    go("tower");
  });
  const ui = sitPaper(view, {
    paper,
    sheet,
    final: true,
    audio,
    onQuit: async () => {
      if (!end()) return;
      const r = examLost(`abandon pendant ${PAPERS[paper].title}`);
      checkBadges();
      await drama(r, "Abandonner l'examen final, c'est le perdre.");
      go("tower");
    },
    onDone: (raw) => {
      if (!end()) return;
      const r = markPaper(paper, sheet, raw);
      if (raw.auto) r.auto = true;
      if (paper === "R") r.control = controlQuestions(sheet, raw.answers);
      examPaper(paper, r);
      const skills = Object.values(r.skills);
      addXp(Math.round((150 * skills.reduce((s, k) => s + k.marks / k.max, 0)) / skills.length));
      if (nextPaper(tower().exam)) return void paperDone(view, paper, r);
      const score = finalScore(tower().exam.results);
      if (!score.passed) return void examFailed(view, score);
      examPassed();
      sfx.level();
      confetti({ count: 160 });
      pendingScreen(view);
    },
  });
}

/** Between two papers: the marks of this one, and what is needed next. A weak paper never stops the exam. */
function paperDone(view, paper, r) {
  const x = tower().exam;
  const next = nextPaper(x);
  const need = stillNeeded(x.results);
  const good = Object.values(r.skills).every((s) => percentOf(s) >= PASS_PERCENT);
  if (good) {
    sfx.win();
    confetti({ count: 90 });
  } else sfx.level();
  view.replaceChildren(
    h(
      "div",
      { class: "results final" },
      h("p", { class: "eyebrow" }, "L'examen final"),
      h("h1", { class: "results-title" }, `${PAPERS[paper].title} : ${good ? "très bien !" : "c'est noté"}`),
      scoreCard(r),
      h("p", { class: "results-line" }, need > 100 ? `Les ${PASS_PERCENT} % ne sont plus atteignables cette fois. Va quand même au bout : ton score final te dira exactement quoi travailler.` : need ? `Pour gagner, il te faut ${need} % en moyenne sur la suite.` : `Tu as déjà assez de points pour les ${PASS_PERCENT} %.`),
      mentorSays(good ? "Une épreuve de moins. Je note tout dans mon petit carnet. Va boire de l'eau." : need > 100 ? "Celle-là t'a fait mal. Mais on ne quitte pas un examen au milieu : montre-moi ce que tu vaux sur la suite." : "Rien n'est joué : c'est la moyenne qui compte. Bois de l'eau, respire, et reviens plus fort.", "", good ? "love" : "welcome"),
      h("div", { class: "result-actions" }, h("button", { type: "button", class: "btn btn-primary btn-xl", onClick: () => paperLobby(view, next) }, `Préparer la suite : ${PAPERS[next].title}`), h("button", { type: "button", class: "btn btn-ghost", onClick: () => go("tower") }, "Faire une pause (l'examen m'attend)")),
    ),
  );
  window.scrollTo({ top: 0 });
}

/** The three papers are done and the score is under the bar: the score, skill by skill, and what to work on. */
async function examFailed(view, score) {
  const results = tower().exam.results;
  const res = examLost(`score final ${score.percent} % (il fallait ${PASS_PERCENT} %)`, score.percent);
  checkBadges();
  const [worst] = Object.entries(score.skills).sort((a, b) => a[1].marks / a[1].max - b[1].marks / b[1].max)[0];
  const limits = [...new Set((results.W?.texts || []).flatMap((t) => t.limits))];
  view.replaceChildren(
    h(
      "div",
      { class: "results final" },
      h("p", { class: "eyebrow" }, "L'examen final"),
      h("h1", { class: "results-title" }, score.percent >= PASS_PERCENT - 10 ? "Si près du but !" : "Pas encore cette fois"),
      scoreRing(score.percent, false),
      h("p", { class: "results-line" }, `Score final : ${score.percent} %. Il fallait ${PASS_PERCENT} %. Sur l'échelle Cambridge, cela fait ${score.scale}.`),
      h("div", { class: "xm-score" }, skillBoxes(score.skills)),
      h("p", null, h("strong", null, "À travailler en premier : "), `${SKILLS[worst].name}.`),
      limits.map((l) => h("p", { class: "tower-banner ko" }, l)),
      ORDER.map((p) => h("details", { class: "xm-review" }, h("summary", null, `Le détail · ${PAPERS[p].title}`), scoreCard(results[p]))),
      mentorSays("Le C2, ça ne se donne pas. Entraîne-toi dans la Prépa C2, puis demande un nouveau code à Faycal : les textes seront différents.", "", "worried"),
      h("div", { class: "result-actions" }, h("button", { type: "button", class: "btn btn-primary btn-xl", onClick: () => go("c2") }, "M'entraîner (Prépa C2)"), h("button", { type: "button", class: "btn btn-ghost", onClick: () => go("tower") }, "Retour à la tour")),
    ),
  );
  window.scrollTo({ top: 0 });
  await drama(res, `Score final : ${score.percent} %. Il fallait ${PASS_PERCENT} %.`);
}

// ---------- After the exam: Faycal's check ----------

/** Papers passed (or a victory won with the old exam): nothing is won until Faycal signs. */
export function pendingScreen(view) {
  const t = tower();
  const x = t.exam?.status === "passed" ? t.exam : null;
  const input = h("input", { type: "text", class: "field xm-code secret", id: "sign-code", autocomplete: "off", autocapitalize: "characters", spellcheck: "false", placeholder: "V00-XXXXX-XXXXX", maxlength: 20 });
  const msg = h("p", { class: "xm-msg", role: "status" });
  const btn = h("button", { type: "submit", class: "btn btn-ghost" }, "Ouvrir le contrôle");
  const form = h("form", { class: "xm-codeform" }, h("label", { class: "field-label", for: "sign-code" }, "Réservé à Faycal : code de validation"), input, btn, msg);
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const code = parseCode(input.value);
    const owner = x?.id || t.id;
    if (!code || code.id[0] !== "V") return void (msg.textContent = "Ce n'est pas un code de validation (il commence par V).");
    if (codeOwner(code.id) && codeOwner(code.id) !== owner) return void (msg.textContent = "Ce code a déjà servi pour une autre réussite.");
    btn.disabled = true;
    msg.textContent = "Vérification…";
    const ok = await openWithCode(vault()?.sign, input.value);
    if (!form.isConnected) return undefined;
    btn.disabled = false;
    if (!ok) return void (msg.textContent = "Code faux.");
    burnCode(code.id, owner);
    return controlPanel(view, code.id);
  });
  const score = x ? finalScore(x.results) : null;
  view.replaceChildren(
    h(
      "div",
      { class: "results final tower-pending" },
      h("p", { class: "eyebrow" }, "La Tour de Chikh Faycal"),
      h("h1", { class: "results-title" }, x ? "Examen réussi !" : "Une dernière étape"),
      x ? scoreRing(score.percent, true) : null,
      x
        ? h("p", { class: "results-line" }, `Score final : ${score.percent} %, soit ${score.scale} sur l'échelle Cambridge.`)
        : h("p", { class: "results-line" }, `Tu as vaincu la tour le ${dateFr(t.wonAt)}, avec l'ancien examen. Depuis, l'examen final a changé : la victoire doit être confirmée par Faycal.`),
      x ? h("div", { class: "xm-score" }, skillBoxes(score.skills)) : null,
      mentorSays(x ? "Impressionnant. Maintenant, on se voit en vrai, toi et moi : quelques questions sur tes réponses, deux minutes d'anglais à voix haute. Si c'est bien toi qui as passé l'examen, ce sera facile." : "Faycal peut confirmer ta victoire après un petit contrôle, ou te demander de passer le nouvel examen. Tu gardes ton étage, tes cœurs et tes XP.", "", x ? "love" : "welcome"),
      h("p", null, h("strong", null, "Montre cet écran à Faycal. "), "La récompense s'affichera quand il aura signé."),
      form,
      h(
        "div",
        { class: "result-actions" },
        x
          ? null
          : h("button", {
              type: "button",
              class: "btn btn-primary",
              onClick: async () => {
                const ok = await dialog({ title: "Passer le nouvel examen ?", body: "<p><strong>Tu gardes tout</strong> : ton étage, tes cœurs, tes XP et tes badges. Tu refais seulement le C2, avec un code de Faycal : 3 épreuves, environ 4 heures en tout.</p><p>Même si tu le rates, tu ne redescends pas : tu réessaies avec un nouveau code.</p>", actions: [{ label: "Annuler", value: false }, { label: "Je passe le nouvel examen", value: true, primary: true }] });
                if (!ok) return;
                retakeFinal();
                finalLobby(view);
              },
            }, "Passer le nouvel examen"),
        h("button", { type: "button", class: "btn btn-ghost", onClick: () => go("map") }, "Retour au réseau"),
      ),
    ),
  );
  window.scrollTo({ top: 0 });
  return undefined;
}

/** The report and the oral check, for Faycal only. */
function controlPanel(view, code) {
  const t = tower();
  const x = t.exam?.status === "passed" ? t.exam : null;
  const score = x ? finalScore(x.results) : null;
  const flags = x ? [...score.weak.map((k) => `${SKILLS[k].name} : ${percentOf(score.skills[k])} %, sous le niveau C2 dans cette compétence. Les autres notes ont compensé.`), ...ORDER.flatMap((p) => x.results[p].flags || [])] : [];
  const total = x ? ORDER.reduce((s, p) => s + x.results[p].seconds, 0) : 0;
  const alerts = x ? x.alerts || [] : state.alerts || [];
  const essays = x?.results.W?.texts || [];
  const topics = (EXTRA.c2papers?.speaking || []).filter((s) => s.part === 2 || s.part === 3);
  const topic = topics.length ? topics[Math.floor(Math.random() * topics.length)] : null;
  const check = (label) => h("label", { class: "check" }, h("input", { type: "checkbox" }), h("span", null, label));
  const boxes = [
    check("Ses réponses aux questions de contrôle sont justes, sans hésiter longtemps."),
    check("Il ou elle explique avec ses mots ce que disent ses propres textes."),
    check("Deux minutes d'anglais fluide, précis, sans chercher ses mots."),
    check("Je suis convaincu que c'est bien cette personne qui a passé l'examen, seule."),
  ];
  const sign = h("button", { type: "button", class: "btn btn-primary btn-xl", disabled: true }, "Je signe : le C2 est atteint");
  const refresh = () => (sign.disabled = !boxes.every((b) => b.querySelector("input").checked));
  boxes.forEach((b) => b.addEventListener("change", refresh));
  sign.addEventListener("click", () => {
    signVictory(code);
    checkBadges();
    victory(view);
    window.scrollTo({ top: 0 });
  });
  const refuse = h("button", { type: "button", class: "btn btn-danger" }, x ? "Je refuse : examen à repasser" : "Je refuse : il faut passer le nouvel examen");
  refuse.addEventListener("click", async () => {
    const ok = await dialog({ title: "Refuser cette réussite ?", body: x ? `<p>L'examen est annulé${towerSafe() ? "" : ", un cœur est perdu,"} et il faudra un nouveau code pour recommencer.</p>` : "<p>L'ancienne victoire est mise de côté : le nouvel examen devra être réussi. L'étage, les cœurs et les XP sont gardés.</p>", actions: [{ label: "Annuler", value: false, primary: true }, { label: "Refuser", value: true, danger: true }] });
    if (!ok) return;
    if (!x) retakeFinal();
    else await drama(examLost("refusé au contrôle de Faycal"), "Faycal n'est pas convaincu.");
    go("tower");
  });
  view.replaceChildren(
    h(
      "div",
      { class: "final xm-control tower-pending" },
      topbar("Contrôle de Faycal"),
      h("h1", { class: "page-title" }, `Contrôle de ${state.player.name}`),
      h("p", { class: "page-lead" }, "Garde le téléphone en main : les réponses attendues sont affichées ici."),
      h("h2", { class: "section-title" }, "1. Le dossier"),
      x
        ? h("ul", { class: "history" },
            h("li", null, h("strong", null, `Score final : ${score.percent} %`), ` (${score.scale} sur l'échelle Cambridge). Il fallait ${PASS_PERCENT} %.`),
            h("li", null, `Code ${x.code}, sujet ${x.form}, commencé le ${dateFr(x.at)} et fini le ${dateFr(x.passedAt)}. Vérifie ce code sur ta feuille.`),
            h("li", null, `Temps total : ${minutes(total)}. Essais précédents : ${(t.exams || []).length}.`),
            h("li", null, `Alertes de triche depuis le début de l'examen : ${alerts.length}${alerts.length ? ` (${[...new Set(alerts.map((a) => a.how))].join(", ")})` : ""}. Depuis toujours : ${alertCount()}.`))
        : h("ul", { class: "history" }, h("li", null, `Victoire du ${dateFr(t.wonAt)} avec l'ancien examen : textes publics, durée non mesurée, aucune copie gardée.`), h("li", null, `Alertes de triche depuis toujours : ${alertCount()}.`)),
      flags.length ? h("div", { class: "xm-flags" }, h("strong", null, "À regarder de près"), h("ul", null, flags.map((f) => h("li", null, f)))) : x ? h("p", { class: "tower-banner ok" }, "Rien d'anormal dans les notes, les durées et la façon d'écrire.") : null,
      x ? ORDER.map((p) => h("details", { class: "xm-review" }, h("summary", null, `${PAPERS[p].title} · ${Object.values(x.results[p].skills).map((s) => `${percentOf(s)} %`).join(" / ")} · ${minutes(x.results[p].seconds)}`), scoreCard(x.results[p]))) : null,
      h("h2", { class: "section-title" }, "2. Questions de contrôle"),
      h("p", { class: "set-help" }, x ? "Elles viennent de ses bonnes réponses. Quelqu'un qui a vraiment réussi y répond en quelques secondes." : "Pas de copie à contrôler : pose-lui des questions en anglais sur un sujet qu'il ou elle connaît, ou choisis le nouvel examen."),
      x ? h("ol", { class: "xm-ask" }, x.results.R.control.map((q) => h("li", null, h("p", null, q.ask), h("details", null, h("summary", null, "Réponse attendue"), q.expect)))) : null,
      essays.length ? h("h2", { class: "section-title" }, "3. Ses deux textes") : null,
      essays.map((e, i) => {
        const w = essayWords(e.text);
        const box = h("div", { class: "w-ai" });
        const ai = family.aiKey ? h("button", { type: "button", class: "btn btn-small btn-ghost" }, h("span", { html: icon("sparkle") }), "Avis de Claude sur ce texte") : null;
        ai?.addEventListener("click", () => askClaude(box, ai, e));
        return h("details", { class: "xm-review" }, h("summary", null, `Texte ${i + 1} · ${e.title} · ${e.total}/20 · ${e.words} mots`), h("div", { class: "w-model-text" }, e.text.split(/\n+/).map((p) => h("p", null, p))), w.length ? h("p", null, h("strong", null, "Demande-lui d'expliquer : "), w.join(", "), ".") : null, ai, box);
      }),
      essays.length ? h("p", { class: "set-help" }, "La note vient d'un algorithme : il mesure la richesse de la langue et vérifie que le sujet est traité, mais il ne comprend pas le sens. Lis les textes (ou fais-les lire) avant de signer.") : null,
      h("h2", { class: "section-title" }, `${essays.length ? 4 : 3}. Deux minutes d'oral`),
      topic ? h("div", { class: "c2-speak" }, h("p", { class: "c2-speak-prompt" }, topic.prompt), topic.followups?.length ? h("ul", null, topic.followups.map((f) => h("li", null, f))) : null) : null,
      h("h2", { class: "section-title" }, "Ta décision"),
      ...boxes,
      h("div", { class: "result-actions" }, sign, refuse, h("button", { type: "button", class: "btn btn-ghost", onClick: () => go("tower") }, "Décider plus tard")),
    ),
  );
  window.scrollTo({ top: 0 });
}

async function askClaude(box, btn, e) {
  btn.disabled = true;
  box.replaceChildren(h("p", { class: "w-ai-wait" }, "Claude lit le texte… (cela peut prendre une minute)"));
  try {
    const { aiCorrect } = await import("../writing/ai.js");
    const r = await aiCorrect({ apiKey: family.aiKey, model: family.aiModel, text: e.text, prompt: { cefr: "C2", level: 12, type: e.type, words: e.need, prompt: e.prompt }, age: state.player.age });
    box.replaceChildren(h("p", { class: `tower-banner ${r.cefr === "C2" ? "ok" : "ko"}` }, h("strong", null, `Claude : ${String(r.total).replace(".", ",")}/20, niveau ${r.cefr}. `), r.comment_fr));
  } catch (err) {
    box.replaceChildren(h("p", { class: "w-ai-err" }, err.message));
  }
  btn.disabled = false;
}
