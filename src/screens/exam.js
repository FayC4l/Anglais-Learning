// Sitting one paper of the C2 exam (final or mock): one clock for the whole paper, no correction, no pause.
// Reading & Use of English: free movement between the 7 parts. Listening: each recording is played twice, then the
// next one, no way back. Writing: two texts. The paper is collected when the time is up.
import { h, icon, dialog, toast } from "../ui.js";
import { EXTRA } from "../content.js";
import { speakParts, stopSpeaking, ttsReady } from "../audio.js";
import { PAPERS, SKILLS, PASS, PASS_PERCENT, percentOf, R_PARTS, markReading, markListening, markReadingPart, markRecording, recordingCount, suspicions, scaleOf } from "../exam/format.js";
import { markEssay } from "../exam/writing.js";
import { guardTyping } from "../anticheat.js";

const LETTERS = "ABCDEFGH";
const pad = (n) => String(n).padStart(2, "0");
export const clock = (s) => `${Math.floor(s / 60)}:${pad(Math.max(0, Math.round(s % 60)))}`;
export const minutes = (s) => (s < 90 ? `${Math.round(s)} s` : s < 3600 ? `${Math.round(s / 60)} min` : `${Math.floor(s / 3600)} h ${pad(Math.round((s % 3600) / 60))}`);
const countWords = (t) => (String(t).match(/[A-Za-zÀ-ÿ0-9'’-]+/g) || []).length;
const paras = (text) => String(text).split(/\n\n/).map((p) => h("p", null, p));
const field = (attrs) => h("input", { type: "text", autocomplete: "off", autocorrect: "off", spellcheck: "false", autocapitalize: "off", ...attrs });

// ---------- Recordings ----------

/** Plays a recording once: the audio file when there is one, otherwise the device's voices (one per speaker). */
export async function playRecording(rec, url, player = new Audio()) {
  if (url) {
    player.src = url;
    try {
      await player.play();
    } catch {
      return false;
    }
    return new Promise((resolve) => {
      player.onended = () => resolve(true);
      player.onerror = () => resolve(false);
      player.onabort = () => resolve(null);
    });
  }
  const who = [...new Set(rec.lines.map((l) => l.who))];
  const guess = (w) => (/^(woman|ruth)$/i.test(w) ? "f" : /^(man|mateo)$/i.test(w) ? "m" : "");
  const gender = (w) => rec.cast?.[w] || guess(w);
  // The n-th woman (or man) of the recording gets the n-th female (or male) voice of the device.
  const index = (w) => who.filter((x) => gender(x) === gender(w)).indexOf(w);
  const t0 = Date.now();
  const ok = await speakParts(rec.lines.map((l) => ({ text: l.en, lang: "en", pause: 350, cast: { gender: gender(l.who), index: index(l.who) } })));
  if (!ok) return null;
  // Some devices "finish" at once without a sound (voice not downloaded, no network): that is not a listening.
  const words = rec.lines.reduce((n, l) => n + countWords(l.en), 0);
  return __MB_TEST__ || Date.now() - t0 > (words / 400) * 60000;
}
/** Published recording of a practice item (the exam's recordings are sealed: see screens/final.js). */
export const practiceAudio = (id) => EXTRA.audio?.[id] || "";
export const canListen = (rec, url) => !!url || ttsReady();

// ---------- Questions (shared by every paper) ----------

const letterSelect = (label, n, value, set, first = "?") => {
  const s = h("select", { class: "c2-select", "aria-label": label }, h("option", { value: "" }, first), Array.from({ length: n }, (_, k) => h("option", { value: k }, LETTERS[k])));
  s.value = value ?? "";
  s.addEventListener("change", () => set(s.value));
  return s;
};
function choiceBlock(q, i, number, value, set) {
  const name = `x${number}-${Math.random().toString(36).slice(2, 7)}`;
  return h(
    "fieldset",
    { class: "c2-q" },
    h("legend", null, `${number}. ${q.q}`),
    q.choices.map((c, k) => {
      const r = h("input", { type: "radio", name, value: k });
      r.checked = String(value ?? "") === String(k);
      r.addEventListener("change", () => set(String(k)));
      return h("label", { class: "c2-opt" }, r, h("span", null, `${LETTERS[k]}. ${c}`));
    }),
  );
}

/** One part of Reading & Use of English. `a` is the array of answers, `changed()` refreshes the counters. */
export function readingPart(id, sheet, a, first, changed) {
  const set = (i) => (v) => {
    a[i] = v;
    changed();
  };
  if (id === "part1" || id === "part2" || id === "part3") {
    const item = sheet[id];
    const box = h("div", { class: "c2-text" });
    item.text.split(/\{(\d)\}/).forEach((chunk, i) => {
      if (i % 2 === 0) {
        chunk.split(/\n\n/).forEach((para, k) => (k ? box.append(h("br"), h("br"), para) : box.append(para)));
        return;
      }
      const n = Number(chunk) - 1;
      const g = item.gaps[n];
      let ctl;
      if (id === "part1") {
        ctl = h("select", { class: "c2-select", "aria-label": `Question ${first + n}` }, h("option", { value: "" }, "…"), g.choices.map((c, k) => h("option", { value: k }, `${LETTERS[k]} ${c}`)));
        ctl.value = a[n] ?? "";
        ctl.addEventListener("change", () => set(n)(ctl.value));
      } else {
        ctl = field({ class: "c2-input", "aria-label": `Question ${first + n}`, size: 11, maxlength: 30 });
        ctl.value = a[n] ?? "";
        ctl.addEventListener("input", () => set(n)(ctl.value));
      }
      box.append(h("span", { class: "c2-gap" }, h("sup", null, first + n), ctl, id === "part3" ? h("span", { class: "c2-stem" }, g.stem) : null));
    });
    return [h("h2", { class: "xm-title" }, item.title), box];
  }
  if (id === "part4") {
    return sheet.part4.map((t, i) => {
      const input = field({ class: "c2-input xm-p4", "aria-label": `Question ${first + i}`, maxlength: 90, placeholder: "3 à 8 mots" });
      input.value = a[i] ?? "";
      input.addEventListener("input", () => set(i)(input.value));
      const [before, after] = t.q.split("___");
      return h("div", { class: "c2-q xm-kwt" }, h("p", null, h("strong", null, `${first + i}. `), t.lead), h("p", { class: "xm-key" }, t.key), h("p", null, before, input, after));
    });
  }
  if (id === "reading5") {
    const item = sheet.reading5;
    return [h("h2", { class: "xm-title" }, item.title), h("div", { class: "c2-text long" }, paras(item.text)), ...item.questions.map((q, i) => choiceBlock(q, i, first + i, a[i], set(i)))];
  }
  if (id === "reading6") {
    const item = sheet.reading6;
    let n = 0;
    return [
      h("h2", { class: "xm-title" }, item.title),
      h("div", { class: "c2-text long" }, item.parts.map((p) => {
        if (p !== "{gap}") return h("p", null, p);
        const i = n++;
        return h("p", { class: "c2-para-gap" }, h("strong", null, `${first + i}. `), letterSelect(`Question ${first + i}`, item.options.length, a[i], set(i), "paragraphe…"));
      })),
      h("h3", { class: "section-title" }, "Les paragraphes retirés (un ne sert pas)"),
      h("div", { class: "c2-options" }, item.options.map((o, k) => h("div", { class: "c2-option" }, h("strong", null, `${LETTERS[k]}. `), o))),
    ];
  }
  const item = sheet.reading7;
  const labels = item.sections.map((s) => s.label);
  return [
    h("h2", { class: "xm-title" }, item.title),
    item.intro ? h("p", { class: "set-help" }, item.intro) : null,
    h("div", { class: "c2-sections" }, item.sections.map((s) => h("section", null, h("h3", null, `${s.label}${s.title ? ` · ${s.title}` : ""}`), h("p", null, s.text)))),
    h("h3", { class: "section-title" }, "Which person or section…"),
    ...item.statements.map((st, i) => {
      const s = h("select", { class: "c2-select", "aria-label": `Question ${first + i}` }, h("option", { value: "" }, "?"), labels.map((l) => h("option", { value: l }, l)));
      s.value = a[i] ?? "";
      s.addEventListener("change", () => set(i)(s.value));
      return h("div", { class: "c2-match" }, s, h("span", null, `${first + i}. ${st.text}`));
    }),
  ];
}
export const READING_HELP = {
  part1: "Choisis le mot qui convient pour chaque trou. 1 point par réponse.",
  part2: "Écris UN seul mot par trou, sans faute d'orthographe. 1 point par réponse.",
  part3: "Transforme le mot en MAJUSCULES pour qu'il convienne. 1 point par réponse.",
  part4: "Complète la deuxième phrase pour qu'elle ait le même sens, avec le mot donné SANS le changer, en 3 à 8 mots (don't = 2 mots). 2 points par phrase.",
  reading5: "Lis le texte, puis choisis la meilleure réponse. 2 points par réponse.",
  reading6: "Replace les 7 paragraphes retirés. Un paragraphe est en trop. 2 points par réponse.",
  reading7: "Associe chaque affirmation à la bonne section. 1 point par réponse.",
};

/** The tasks of a recording. */
export function recordingTasks(rec, a, first) {
  let i = 0;
  const set = (k) => (v) => (a[k] = v);
  return rec.tasks.map((t) => {
    if (t.type === "mc") return h("div", { class: "xm-task" }, t.questions.map((q) => { const k = i++; return choiceBlock(q, k, first + k, a[k], set(k)); }));
    if (t.type === "gap") {
      return h("div", { class: "xm-task" }, h("p", { class: "set-help" }, "Complète avec un mot ou un petit groupe de mots entendu, sans faute d'orthographe."), t.items.map((g) => {
        const k = i++;
        const input = field({ class: "c2-input", "aria-label": `Question ${first + k}`, size: 16, maxlength: 40 });
        input.addEventListener("input", () => set(k)(input.value));
        return h("p", { class: "c2-q" }, h("strong", null, `${first + k}. `), `${g.before} `, input, /^[.,]/.test(g.after) ? g.after : ` ${g.after}`);
      }));
    }
    const who = [...new Set(rec.lines.map((l) => l.who))];
    return h(
      "div",
      { class: "xm-task" },
      h("h3", { class: "section-title" }, t.instruction),
      h("div", { class: "c2-options" }, t.options.map((o, k) => h("div", { class: "c2-option" }, h("strong", null, `${LETTERS[k]}. `), o))),
      who.map((w) => { const k = i++; return h("div", { class: "c2-match" }, letterSelect(`Question ${first + k}`, t.options.length, a[k], set(k)), h("span", null, `${first + k}. ${w}`)); }),
    );
  });
}

// ---------- A paper ----------

/** Can the screen be kept on right now? (Refused by some phones in low battery mode, even when the browser can.) */
export async function awakeAllowed() {
  try {
    const lock = await navigator.wakeLock.request("screen");
    await lock.release();
    return true;
  } catch {
    return false;
  }
}
/** Keeps the screen on: a phone that locks itself during a long text would look like somebody leaving. */
function keepAwake() {
  let lock = null;
  let off = false;
  let told = false;
  const ask = async () => {
    if (off || document.visibilityState !== "visible") return;
    try {
      lock = await navigator.wakeLock.request("screen");
      if (off) return void lock.release();
      lock.addEventListener?.("release", () => setTimeout(ask, 500), { once: true });
    } catch {
      if (!told) toast("Ton écran peut s'éteindre tout seul : touche-le de temps en temps.");
      told = true;
    }
  };
  ask();
  document.addEventListener("visibilitychange", ask);
  return () => {
    off = true;
    document.removeEventListener("visibilitychange", ask);
    lock?.release?.().catch?.(() => {});
  };
}
export const canKeepAwake = () => "wakeLock" in navigator;

/**
 * Shows a paper. `audio`: recording id → URL. Calls onDone({ answers, seconds, times, typing, auto }) once, when the
 * paper is handed in or collected. Returns { stop }.
 */
export function sitPaper(view, { paper, sheet, final = false, audio = {}, onDone, onQuit }) {
  const P = PAPERS[paper];
  // performance.now() cannot be moved by changing the phone's clock.
  const now = () => performance.now();
  const start = now();
  const end = start + P.minutes * 60000;
  const answers = paper === "W" ? { texts: ["", ""], choice: null } : {};
  const typing = { typed: 0, deleted: 0, blocked: 0 };
  const times = {};
  const cleanups = [];
  let over = false;
  let part = null;
  let since = start;
  const spend = () => {
    if (part) times[part] = (times[part] || 0) + (now() - since) / 1000;
    since = now();
  };

  const clockEl = h("span", { class: "xm-clock", role: "timer" }, clock(P.minutes * 60));
  const hand = h("button", { type: "button", class: "btn btn-small btn-primary xm-hand" }, "Rendre");
  const quit = h("button", { type: "button", class: "icon-btn", "aria-label": "Abandonner", html: icon("close") });
  const tabs = h("nav", { class: "xm-tabs", "aria-label": "Parties" });
  const body = h("div", { class: "xm-body" });
  view.replaceChildren(h("div", { class: "xm", "data-paper": paper }, h("header", { class: "xm-bar" }, quit, h("strong", { class: "xm-name" }, P.title), clockEl, hand), tabs, body));
  window.scrollTo({ top: 0 });

  const stop = () => {
    if (over) return;
    over = true;
    cleanups.forEach((f) => f());
    stopSpeaking();
    document.querySelector(".dialog-wrap")?.remove(); // a question still open when the time is up
  };
  const submit = (auto = false) => {
    if (over) return;
    spend();
    const seconds = Math.min(P.minutes * 60, (now() - start) / 1000);
    stop();
    onDone({ answers, seconds, times, typing, auto });
  };
  const askSubmit = async (blanks, extra = "") => {
    const ok = await dialog({
      title: "Rendre ta copie ?",
      body: `<p>${blanks ? `<strong>${blanks} question${blanks > 1 ? "s" : ""} sans réponse.</strong> ` : ""}${extra}Tu ne pourras plus rien changer. Il te reste ${minutes((end - now()) / 1000)}.</p>`,
      actions: [{ label: "Continuer à relire", value: false, primary: true }, { label: "Rendre", value: true, danger: true }],
    });
    if (ok) submit();
  };
  quit.addEventListener("click", async () => {
    const ok = await dialog({
      title: "Abandonner l'examen ?",
      body: final ? "<p><strong>C'est l'examen final : abandonner = examen perdu, et le code est grillé.</strong></p>" : "<p>Cette épreuve blanche ne sera pas notée.</p>",
      actions: [{ label: "Continuer l'examen", value: false, primary: true }, { label: "Abandonner", value: true, danger: true }],
    });
    if (ok && !over) {
      stop();
      onQuit();
    }
  });

  // One clock for the paper; warnings at 10 and 5 minutes.
  const warned = new Set();
  const iv = setInterval(() => {
    const left = Math.max(0, (end - now()) / 1000);
    clockEl.textContent = clock(Math.ceil(left));
    clockEl.classList.toggle("late", left <= 300);
    for (const m of [10, 5, 1]) {
      if (left <= m * 60 && left > m * 60 - 5 && !warned.has(m)) {
        warned.add(m);
        toast(`Il reste ${m} minute${m > 1 ? "s" : ""}.`);
      }
    }
    if (left <= 0) submit(true);
  }, 500);
  cleanups.push(() => clearInterval(iv), keepAwake());
  // The "back" button of a phone would close the page: it does nothing here.
  history.pushState({ exam: true }, "");
  const onPop = () => {
    history.pushState({ exam: true }, "");
    toast("Pour finir, touche « Rendre ».");
  };
  addEventListener("popstate", onPop);
  const onUnload = (e) => e.preventDefault();
  addEventListener("beforeunload", onUnload);
  cleanups.push(() => removeEventListener("popstate", onPop), () => removeEventListener("beforeunload", onUnload));
  if (__MB_TEST__) window.__mbExam = { paper, sheet, answers, submit };

  if (paper === "R") sitReading();
  else if (paper === "L") sitListening();
  else sitWriting();
  return { stop };

  function sitReading() {
    let first = 1;
    const parts = R_PARTS.map((p) => {
      const count = p.count(sheet);
      const x = { ...p, first, count };
      first += count;
      answers[p.id] = [];
      return x;
    });
    const filled = (p) => Array.from({ length: p.count }, (_, i) => answers[p.id][i]).filter((v) => String(v ?? "").trim() !== "").length;
    const btns = parts.map((p) => h("button", { type: "button", class: "xm-tab", onClick: () => show(p) }));
    const refresh = () => parts.forEach((p, i) => {
      btns[i].replaceChildren(h("strong", null, p.title.replace("Part ", "")), h("small", null, `${filled(p)}/${p.count}`));
      btns[i].setAttribute("aria-label", `${p.title}, ${filled(p)} réponses sur ${p.count}`);
      btns[i].classList.toggle("on", p.id === part);
      btns[i].classList.toggle("full", filled(p) === p.count);
    });
    const show = (p) => {
      spend();
      part = p.id;
      const k = parts.indexOf(p);
      body.replaceChildren(
        h("p", { class: "eyebrow" }, `${p.title} · ${p.name}`),
        h("p", { class: "set-help" }, READING_HELP[p.id]),
        ...[readingPart(p.id, sheet, answers[p.id], p.first, refresh)].flat().filter(Boolean),
        h("div", { class: "xm-next row" }, k ? h("button", { type: "button", class: "btn btn-ghost", onClick: () => show(parts[k - 1]) }, `← ${parts[k - 1].title}`) : null, k < parts.length - 1 ? h("button", { type: "button", class: "btn btn-primary", onClick: () => show(parts[k + 1]) }, `${parts[k + 1].title} →`) : h("button", { type: "button", class: "btn btn-primary", onClick: () => hand.click() }, "Rendre ma copie")),
      );
      refresh();
      window.scrollTo({ top: 0 });
    };
    tabs.append(...btns);
    hand.addEventListener("click", () => askSubmit(parts.reduce((n, p) => n + p.count - filled(p), 0)));
    show(parts[0]);
  }

  function sitListening() {
    hand.hidden = true;
    tabs.hidden = true;
    const player = new Audio();
    cleanups.push(() => (player.pause(), player.removeAttribute("src")));
    let first = 1;
    const show = (k) => {
      const rec = sheet.listening[k];
      const url = audio[rec.id];
      answers[rec.id] = [];
      spend();
      part = rec.id;
      const from = first;
      first += recordingCount(rec);
      const last = k === sheet.listening.length - 1;
      const status = h("p", { class: "xm-status", role: "status" }, "Lis d'abord les questions. Tu pourras répondre dès que l'enregistrement commence.");
      const go = h("button", { type: "button", class: "btn btn-primary btn-xl" }, h("span", { html: icon("speaker") }), "Lancer l'écoute (2 fois)");
      const next = h("button", { type: "button", class: "btn btn-primary btn-xl xm-rec-next", disabled: true }, last ? "Rendre ma copie" : "Enregistrement suivant");
      const tasks = h("div", { class: "xm-tasks" }, recordingTasks(rec, answers[rec.id], from));
      const inputs = [...tasks.querySelectorAll("input, select")];
      inputs.forEach((x) => (x.disabled = true));
      go.addEventListener("click", async () => {
        go.disabled = true;
        inputs.forEach((x) => (x.disabled = false));
        for (let play = 1; play <= 2; play++) {
          status.textContent = play === 1 ? "Première écoute…" : "Deuxième et dernière écoute…";
          const ok = await playRecording(rec, url, player);
          if (over || part !== rec.id || ok === null) return;
          if (!ok) {
            status.textContent = "Aucun son n'est sorti. Vérifie le volume et le mode silencieux, puis relance : ce passage ne compte pas.";
            go.disabled = false;
            return;
          }
          if (play === 1) {
            status.textContent = "Fin de la première écoute. La deuxième commence dans quelques secondes.";
            await new Promise((r) => setTimeout(r, __MB_TEST__ ? 20 : 5000));
            if (over || part !== rec.id) return;
          }
        }
        status.textContent = "Écoutes terminées. Vérifie tes réponses : tu ne pourras pas revenir en arrière.";
        go.hidden = true;
        next.disabled = false;
      });
      next.addEventListener("click", async () => {
        const blanks = recordingCount(rec) - Array.from({ length: recordingCount(rec) }, (_, i) => answers[rec.id][i]).filter((v) => String(v ?? "").trim() !== "").length;
        if (last) return askSubmit(blanks);
        if (blanks) {
          const ok = await dialog({ title: "Passer à la suite ?", body: `<p><strong>${blanks} question${blanks > 1 ? "s" : ""} sans réponse</strong>, et tu ne pourras pas revenir.</p>`, actions: [{ label: "Rester ici", value: false, primary: true }, { label: "Passer à la suite", value: true, danger: true }] });
          if (!ok || over) return undefined;
        }
        return show(k + 1);
      });
      body.replaceChildren(
        h("p", { class: "eyebrow" }, `Part ${rec.part} · enregistrement ${k + 1} sur ${sheet.listening.length}`),
        h("p", { class: "xm-context" }, rec.context || rec.title || ""),
        go,
        status,
        tasks,
        next,
      );
      window.scrollTo({ top: 0 });
    };
    show(0);
  }

  function sitWriting() {
    const W = sheet.writing;
    const show = (k) => {
      spend();
      part = `W${k + 1}`;
      btns.forEach((b, i) => b.classList.toggle("on", i === k));
      panels.forEach((p, i) => (p.hidden = i !== k));
      window.scrollTo({ top: 0 });
    };
    const refresh = () => btns.forEach((b, i) => b.replaceChildren(h("strong", null, `Texte ${i + 1}`), h("small", null, `${countWords(answers.texts[i])} mots`)));
    const area = (k, words) => {
      const t = h("textarea", { class: "field w-area", rows: 14, spellcheck: "false", autocorrect: "off", autocomplete: "off", autocapitalize: "sentences", "aria-label": `Texte ${k + 1}`, placeholder: "Write here…", "data-gramm": "false" });
      const n = h("span", { class: "w-count" });
      const count = () => {
        const c = countWords(t.value);
        const [min, max] = words();
        n.textContent = `${c} mot${c > 1 ? "s" : ""} · demandé : ${min}–${max}`;
        n.className = `w-count ${c < min ? "low" : c > max * 1.15 ? "high" : "ok"}`;
      };
      guardTyping(t, typing);
      t.addEventListener("input", () => {
        answers.texts[k] = t.value;
        count();
        refresh();
      });
      count();
      return { el: h("div", null, t, n), count };
    };
    const subject = (t) => [h("h2", { class: "xm-title" }, t.title), h("p", null, t.prompt), t.texts ? h("div", { class: "w-texts" }, t.texts.map((x, i) => h("blockquote", null, h("strong", null, `Text ${i + 1}. `), x))) : null];
    const one = area(0, () => W.part1.words);
    const two = area(1, () => W.part2[answers.choice ?? 0].words);
    const chosen = h("div");
    const cards = W.part2.map((t, i) => h("button", { type: "button", class: "w-card", onClick: () => choose(i) }, h("span", { class: "tag" }, t.type), h("strong", null, t.title)));
    const choose = (i) => {
      answers.choice = i;
      cards.forEach((c, k) => c.classList.toggle("on", k === i));
      chosen.replaceChildren(...subject(W.part2[i]).filter(Boolean), two.el);
      two.count();
    };
    const panels = [
      h("section", null, h("p", { class: "eyebrow" }, "Part 1 · essai obligatoire"), ...subject(W.part1), one.el, h("button", { type: "button", class: "btn btn-primary", onClick: () => show(1) }, "Texte 2 →")),
      h("section", { hidden: true }, h("p", { class: "eyebrow" }, "Part 2 · choisis UN sujet"), h("div", { class: "w-grid" }, cards), chosen),
    ];
    const btns = [0, 1].map((k) => h("button", { type: "button", class: "xm-tab wide", onClick: () => show(k) }));
    tabs.append(...btns);
    body.append(h("p", { class: "set-help" }, "Tape ton texte toi-même : le collage, la dictée et les textes proposés par le clavier sont refusés."), ...panels);
    hand.addEventListener("click", () => {
      const short = answers.texts.map((t, k) => (countWords(t) < (k ? W.part2[0] : W.part1).words[0] ? k + 1 : 0)).filter(Boolean);
      askSubmit(0, short.length ? `<strong>Texte ${short.join(" et ")} trop court.</strong> ` : "");
    });
    refresh();
    show(0);
  }
}

// ---------- Results ----------

/** Marks a paper: { skills, parts, seconds, flags, texts? }. */
export function markPaper(paper, sheet, raw) {
  let r;
  if (paper === "R") r = markReading(sheet, raw.answers);
  else if (paper === "L") r = markListening(sheet, raw.answers);
  else {
    const tasks = [sheet.writing.part1, sheet.writing.part2[raw.answers.choice ?? 0]];
    const marks = tasks.map((t, k) => ({ ...(countWords(raw.answers.texts[k]) < 5 ? { total: 0, limits: ["Pas de texte."], criteria: {}, words: 0 } : markEssay(raw.answers.texts[k], t)), title: t.title, type: t.type, prompt: t.prompt, need: t.words, text: raw.answers.texts[k] }));
    const total = marks.reduce((s, m) => s + m.total, 0);
    r = { skills: { writing: { marks: total, max: 40, scale: scaleOf("writing", total, 40) } }, parts: marks.map((m, k) => ({ id: `W${k + 1}`, title: `Texte ${k + 1} · ${m.title}`, marks: m.total, max: 20 })), texts: marks };
  }
  r.seconds = Math.round(raw.seconds);
  r.flags = suspicions(paper, sheet, { seconds: raw.seconds, parts: r.parts, times: raw.times, typing: raw.typing });
  return r;
}

/** One box per skill: %, marks, Cambridge scale. Green from the bar of the final exam, amber from C2, red under it. */
export const skillBoxes = (skills) =>
  Object.entries(skills).map(([k, s]) =>
    h("div", { class: `xm-skill ${percentOf(s) >= PASS_PERCENT ? "ok" : s.scale >= PASS ? "mid" : "ko"}` }, h("strong", null, `${percentOf(s)} %`), h("span", null, SKILLS[k].name), h("small", null, `${s.marks} / ${s.max}`), h("small", null, `Cambridge ${s.scale}`)),
  );
/** The final score, as a ring. */
export const scoreRing = (percent, ok) => h("div", { class: `score-ring ${ok ? "pass" : "fail"}`, style: { "--p": percent } }, h("span", { class: "score-num" }, percent), h("span", { class: "score-unit" }, "%"));

/** The scores of a marked paper: per skill, then marks per part (never the answers). */
export function scoreCard(r) {
  return h(
    "div",
    { class: "xm-score" },
    skillBoxes(r.skills),
    h("ul", { class: "xm-parts" }, r.parts.map((p) => h("li", null, h("span", null, p.title), h("strong", null, `${p.marks} / ${p.max}`)))),
    h("p", { class: "set-help" }, `Durée : ${minutes(r.seconds)}.`),
  );
}

const reviewRow = (n, mark, max, mine, right, explain) =>
  h("li", { class: mark === max ? "ok" : mark ? "half" : "ko", value: n }, mark === max ? h("strong", null, right) : [h("s", null, mine || "(rien)"), " → ", h("strong", null, right)], explain ? h("small", null, explain) : null);

/** Correction of one Reading & Use of English part (training and mocks only, never the final exam). */
export function reviewReading(id, sheet, a = [], first = 1) {
  const item = sheet[id];
  const rows = markReadingPart(id, sheet, a).map((m, i) => {
    const n = first + i;
    if (id === "part1") return reviewRow(n, m, 1, item.gaps[i].choices[a[i]], item.gaps[i].choices[item.gaps[i].answer], item.gaps[i].explain);
    if (id === "part2" || id === "part3") return reviewRow(n, m, 1, a[i], item.gaps[i].answer.join(" / "), item.gaps[i].explain);
    if (id === "part4") return reviewRow(n, m, 2, a[i], item[i].answer[0].replace("|", " "), item[i].explain);
    if (id === "reading5") return reviewRow(n, m, 2, item.questions[i].choices[a[i]], item.questions[i].choices[item.questions[i].answer], item.questions[i].explain);
    if (id === "reading6") return reviewRow(n, m, 2, LETTERS[a[i]], LETTERS[item.answer[i]]);
    return reviewRow(n, m, 1, a[i], item.statements[i].answer);
  });
  return [h("ol", { class: "xm-rows" }, rows), id === "reading6" && item.explain ? h("p", { class: "set-help" }, item.explain) : null];
}
/** Correction of a recording, with its transcript. */
export function reviewRecording(rec, a = [], first = 1) {
  const keys = rec.tasks.flatMap((t) => (t.type === "mc" ? t.questions.map((q) => [(v) => q.choices[v], q.choices[q.answer], q.explain]) : t.type === "gap" ? t.items.map((g) => [(v) => v, g.answer[0]]) : t.answer.map((k) => [(v) => t.options[v], t.options[k]])));
  return [
    h("ol", { class: "xm-rows" }, markRecording(rec, a).map((m, i) => reviewRow(first + i, m, 1, keys[i][0](a[i]), keys[i][1], keys[i][2]))),
    h("details", { class: "w-model" }, h("summary", null, "Lire la transcription"), h("div", { class: "w-model-text" }, rec.lines.map((l) => h("p", null, h("strong", null, `${l.who} : `), l.en)))),
  ];
}
/** Correction of a whole mock paper. */
export function reviewPaper(paper, sheet, raw) {
  let n = 1;
  const block = (title, marks, max, rows, count) => {
    n += count;
    return h("details", { class: "xm-review" }, h("summary", null, `${title} · ${marks} / ${max}`), rows);
  };
  const total = (l) => l.reduce((x, y) => x + y, 0);
  if (paper === "R") return R_PARTS.map((p) => block(`${p.title} · ${p.name}`, total(markReadingPart(p.id, sheet, raw.answers[p.id])), p.count(sheet) * p.each, reviewReading(p.id, sheet, raw.answers[p.id], n), p.count(sheet)));
  if (paper === "L") return sheet.listening.map((r) => block(`Part ${r.part} · ${r.title || r.context}`, total(markRecording(r, raw.answers[r.id])), recordingCount(r), reviewRecording(r, raw.answers[r.id], n), recordingCount(r)));
  return [];
}
