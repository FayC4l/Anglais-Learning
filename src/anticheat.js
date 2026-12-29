// Anti-cheat. Phones do not tell web pages about screenshots, so the app watches what cheating needs instead:
// - leaving the app during a question (to send a screenshot to an AI, translate, ask someone…), or losing the focus
//   to a window opened over it (AI or search overlay, other window): Chikh Faycal waits for the player with a grotesque
//   laugh and the question is cancelled (guardQuestion); a Tower fight or the final exam is lost (guardLeaving); the
//   Tower writing boss gets a new subject;
// - translating: the page is marked "notranslate", question texts cannot be selected, copied or right-clicked, and a
//   page translated anyway (Google Translate) makes him laugh too; nothing can be pasted into the Tower writing boss;
// - talking to an AI (voice mode on another phone): during a Tower boss or the final exam the microphone listens for a
//   voice in the room (voice.js; nothing is recorded or sent). In the Tower the first voice is only a warning, the next
//   ones cancel the question; in the exam they go into the file Faycal reads before he signs;
// - on a computer, the screenshot shortcuts (Print Screen, Windows+Shift+S, Cmd+Shift+3/4/5). With Windows+Shift or
//   Cmd+Shift he shows up as soon as those two keys are down, so the capture shows him instead of the question;
// Alerts during questions are recorded in the profile (state.alerts) and shown on the Tower victory screen.
import { h, dialog } from "./ui.js";
import { state, save, examAlert } from "./store.js";
import { mentorFaceHtml } from "./humor.js";
import { sfx } from "./audio.js";
import { startVoiceWatch, stopVoiceWatch, voiceStarting } from "./voice.js";

const CAPTURE_LINES = [
  "Une capture d'écran ? Chikh Faycal a TOUT vu.",
  "Clic-clac, photo ? La réponse n'est pas dans l'image. Elle est dans ta tête.",
  "Je collectionne tes captures. J'en ferai un album pour ton mariage.",
  "Tricher en anglais ? « Cheating ». Tu vois, tu apprends quand même.",
];
const LEAVE_LINES = [
  "Tu es parti(e) en pleine question ? Je t'ai attendu. Avec mon thé. HA HA HA !",
  "Alors, ChatGPT t'a aidé ? Moi aussi je l'ai vu. HA HA HA !",
  "Tu reviens ? La question n'a pas bougé. Moi non plus. Je te regardais.",
  "Petite visite chez le traducteur ? Il m'a tout raconté. HA HA HA !",
  "On ne quitte pas un boss en plein combat. Surtout pas devant moi.",
];
const PASTE_LINES = [
  "Copier-coller une rédaction ? Même ChatGPT rigole. HA HA HA !",
  "Ici, on écrit avec ses doigts, pas avec ceux d'un robot. HA HA HA !",
];
const TRANSLATE_LINES = [
  "Google Traduction ? Il travaille pour moi. HA HA HA !",
  "Tu traduis la page ? Moi je traduis ta tête : « coupable ». HA HA HA !",
];
const VOICE_WARNING = "J'entends une voix… Pendant un boss, silence total. Encore une fois, et ta question est perdue.";
const VOICE_LINES = [
  "Tu parles à Claude ? Il est poli, il répond. Moi, je note. HA HA HA !",
  "J'ai entendu une petite voix intelligente. Ce n'était pas la tienne. HA HA HA !",
  "Demande à ton IA de passer l'examen, tant que tu y es. HA HA HA !",
  "Chut ! Le boss, c'est toi tout seul. Pas toi et ton robot. HA HA HA !",
];
const TAKEN_WARNING = "Une autre appli a pris le micro. Ferme-la : la prochaine fois, ta question est perdue.";
const TAKEN_LINE = "Une autre appli a pris le micro. Un assistant vocal, peut-être ? HA HA HA !";
// A huge cartoon mouth (laughing wide open) and tears of laughter, drawn over his portrait.
const MOUTH = `<svg class="laugh-mouth" viewBox="0 0 100 70" aria-hidden="true"><path d="M4 8 Q50 -4 96 8 Q92 66 50 68 Q8 66 4 8Z" fill="#5a0610" stroke="#1b1b1b" stroke-width="3"/><path d="M10 10 Q50 2 90 10 L88 20 Q50 13 12 20Z" fill="#fff"/><path d="M22 52 Q50 34 78 52 Q66 66 50 66 Q34 66 22 52Z" fill="#e8577a"/></svg>`;
const TEARS = `<span class="laugh-tear left"></span><span class="laugh-tear right"></span>`;
/** Away for less than this: a notification, a mis-tap… not worth a laugh. */
export const AWAY_MIN_MS = 2000;

let open = null;
/** Settles when the laugh on screen is closed. */
let laughing = Promise.resolve();
/** Text the player has just cut or copied from their own essay: it may be put back. */
let ownText = null;
let counted = false;
let shownAt = 0;
let metaDown = false;
let shiftDown = false;
let leftAt = 0;
let leftDuring = false;
let leftForCapture = false;
let translated = false;
/** While a Tower fight or the final exam is on: called with a promise that settles when the laugh is closed. */
let guard = null;
/** While a question (or a Tower writing boss) is on: called when the player comes back, to cancel it. */
let questionGuard = null;

const pick = (list) => list[Math.floor(Math.random() * list.length)];
/** The writing boss of a Tower floor is being written. */
const TOWER_WRITING = ".writing:not(.w-report) > .tower-banner";
/** A paper of the C2 exam (final or mock) is being sat. */
const EXAM = ".xm";
/** A question, a C2 exercise or a Tower writing boss is on screen. */
const inQuestion = () => !!document.querySelector(`.quiz .q-card, .c2-ex, ${EXAM}, ${TOWER_WRITING}`);
/** Screens that may be captured: the Tower victory is meant to be shown to Faycal. */
const allowed = () => !!document.querySelector(".tower-victory, .tower-pending");

/** Registers what happens when the player leaves the app (Tower fights, final exam); returns the unregister. */
export function guardLeaving(fn) {
  guard = fn;
  return () => {
    if (guard === fn) guard = null;
  };
}

/** Registers how to cancel the current question when the player leaves the app; returns the unregister. */
export function guardQuestion(fn) {
  questionGuard = fn;
  return () => {
    if (questionGuard === fn) questionGuard = null;
  };
}

function record(how, during) {
  if (counted || !during || !state.player?.id) return;
  counted = true;
  state.alerts ||= [];
  const alert = { at: new Date().toISOString(), screen: document.getElementById("view")?.dataset.screen || "", how };
  state.alerts.push(alert);
  examAlert(alert);
  if (state.alerts.length > 200) state.alerts.splice(0, state.alerts.length - 200);
  save();
  open?.querySelector(".laugh-sub")?.replaceChildren(`Alerte n°${state.alerts.length} notée dans ton profil.`);
}

/** Shows the laugh; resolves when it is closed. */
function show(line, during) {
  counted = false;
  shownAt = Date.now();
  const minis = Array.from({ length: 8 }, (_, i) => h("span", { class: "laugh-mini", style: { "--x": `${(i * 37 + 9) % 88}%`, "--y": `${(i * 53 + 11) % 76}%`, "--d": `${(i % 4) * 0.12}s`, "--r": i % 2 ? "1" : "-1" }, html: mentorFaceHtml("laughing") }));
  const overlay = h(
    "div",
    { class: "laugh", role: "alertdialog", "aria-label": "Chikh Faycal éclate de rire" },
    minis,
    h("div", { class: "laugh-face", html: mentorFaceHtml("laughing") + MOUTH + TEARS }),
    h("div", { class: "laugh-ha", "aria-hidden": "true" }, ["HA", "HA", "HA", "HA", "HA"].map((t, i) => h("span", { style: { "--i": i } }, t))),
    h("p", { class: "laugh-line" }, line),
    h("p", { class: "laugh-sub" }, "Touche l'écran pour fermer."),
  );
  overlay.dataset.during = during ? "1" : "";
  document.body.append(overlay);
  open = overlay;
  sfx.laugh();
  laughing = new Promise((resolve) => {
    const close = () => {
      if (open !== overlay) return;
      open = null;
      overlay.classList.add("out");
      setTimeout(() => {
        overlay.remove();
        resolve();
      }, 250);
    };
    overlay.addEventListener("click", close);
    setTimeout(close, 4500);
  });
  return laughing;
}

/** A capture shortcut was seen; `sure` when it is certainly a screenshot (not only Windows+Shift held). */
function caught(how, sure) {
  if (allowed()) return;
  if (!open && Date.now() - shownAt > 1500) show(pick(CAPTURE_LINES), inQuestion());
  if (sure && open) record(how, open.dataset.during === "1");
}

const sameText = (a, b) => a != null && String(a).replace(/\r\n/g, "\n").trim() === String(b).replace(/\r\n/g, "\n").trim();

/** The element an event happened on (text nodes give their parent). */
const elementOf = (t) => (t?.nodeType === 1 ? t : t?.parentElement);
/** Inside a question, outside the answer fields. */
const protectedTarget = (t) => {
  const el = elementOf(t);
  return !!el?.closest?.(`.quiz, .c2-ex, ${EXAM}`) && !el.closest("input, textarea, select");
};

export function initAntiCheat() {
  // Leaving the app (hidden page) or losing the focus (an AI or search window over it) during a question.
  const leave = (capture = false) => {
    if (leftAt || voiceStarting()) return;
    leftAt = Date.now();
    leftForCapture = capture;
    leftDuring = (inQuestion() || !!guard) && !allowed();
  };
  const back = () => {
    if (!leftAt || document.visibilityState === "hidden") return;
    const away = Date.now() - leftAt;
    const during = leftDuring;
    leftAt = 0;
    if (!during || away < AWAY_MIN_MS) return;
    if (leftForCapture && away < 10000) return; // the screenshot tool of a computer: already counted
    // Leaving while he laughs about something else counts just the same.
    const closed = open ? laughing : show(pick(LEAVE_LINES), true);
    counted = false;
    record("sortie de l'appli pendant une question", true);
    if (guard) guard(closed);
    else questionGuard?.("left");
  };
  for (const type of ["cut", "copy"]) {
    document.addEventListener(type, (e) => {
      const el = elementOf(e.target);
      if (el?.tagName === "TEXTAREA") ownText = el.value.slice(el.selectionStart, el.selectionEnd);
    });
  }
  document.addEventListener("visibilitychange", () => (document.visibilityState === "hidden" ? leave() : back()));
  addEventListener("focus", back);

  // No selecting, copying, dragging or right-clicking the questions (the way to "Translate" a sentence).
  for (const type of ["copy", "cut", "contextmenu", "selectstart", "dragstart"]) {
    document.addEventListener(type, (e) => protectedTarget(e.target) && e.preventDefault(), true);
  }
  // No pasting into the Tower writing boss: an essay from somewhere else would have to be typed again.
  for (const type of ["paste", "drop"]) {
    document.addEventListener(
      type,
      (e) => {
        const el = elementOf(e.target);
        const exam = !!el?.closest?.(EXAM);
        if (!exam && (!el?.closest?.(".writing:not(.w-report)") || !document.querySelector(TOWER_WRITING))) return;
        // Moving a paragraph of one's own essay is writing, not cheating.
        if (type === "paste" && ownText && sameText(ownText, e.clipboardData?.getData("text/plain"))) return;
        e.preventDefault();
        if (!open) show(pick(PASTE_LINES), true);
        record(exam ? "copier-coller pendant l'examen C2" : "copier-coller dans le boss d'écriture", true);
      },
      true,
    );
  }
  // A page translated anyway (Google Translate marks the page): he laughs, and it is counted.
  new MutationObserver(() => {
    const now = /\btranslated-(ltr|rtl)\b/.test(document.documentElement.className);
    if (now && !translated && !allowed()) {
      const during = inQuestion();
      const closed = show(pick(TRANSLATE_LINES), during);
      record("traduction de la page", during);
      if (during) guard?.(closed);
    }
    translated = now;
  }).observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });

  // Screenshot shortcuts (computers).
  addEventListener(
    "keydown",
    (e) => {
      if (e.key === "Meta" || e.key === "OS") metaDown = true;
      if (e.key === "Shift") shiftDown = true;
      const meta = metaDown || e.metaKey;
      const shift = shiftDown || e.shiftKey;
      if (meta && shift && /^(KeyS|Digit3|Digit4|Digit5)$/.test(e.code)) return caught("capture d'écran", true);
      // Windows+Shift / Cmd+Shift: show up before the last key of the shortcut.
      if (meta && shift) caught("capture d'écran", false);
    },
    true,
  );
  addEventListener(
    "keyup",
    (e) => {
      if (e.key === "PrintScreen" || e.code === "PrintScreen") caught("capture d'écran", true);
      if (e.key === "Meta" || e.key === "OS") metaDown = false;
      if (e.key === "Shift") shiftDown = false;
    },
    true,
  );
  // Losing the focus: Windows+Shift+S opens the capture tool; otherwise another window or overlay took it.
  addEventListener("blur", () => {
    const capture = metaDown && shiftDown;
    if (capture) caught("capture d'écran", true);
    metaDown = false;
    shiftDown = false;
    // The list of a <select> can take the focus on phones: choosing an answer is not leaving. (An app opened over the
    // page still hides it, and that is always seen.)
    if (document.activeElement?.tagName === "SELECT" && matchMedia("(pointer: coarse)").matches) return;
    leave(capture);
  });
}

/**
 * Keyboards can insert a ready-made text without a "paste": clipboard suggestions, dictation, AI writing tools.
 * Watches a field, refuses any insertion longer than a long word, and counts what is typed and deleted. Undoing, and
 * putting back one's own text, are allowed.
 */
export function guardTyping(field, typing) {
  const BURST = 45;
  let last = field.value;
  const refuse = (e) => {
    e?.preventDefault?.();
    typing.blocked++;
    if (!open) show(pick(PASTE_LINES), true);
    record("texte tout fait inséré pendant l'examen C2", true);
  };
  const mine = (text) => !!ownText && sameText(ownText, text);
  field.addEventListener("beforeinput", (e) => {
    if ((e.data || "").length > BURST && !mine(e.data)) refuse(e);
  });
  field.addEventListener("input", (e) => {
    const { added, removed } = change(last, field.value);
    // A real paste gets here only when it is the player's own text (the others are stopped before).
    const own = mine(added) || (!!ownText && added.length <= ownText.length + 2 && (e.inputType === "insertFromPaste" || ownText.includes(added.trim())));
    if (added.length > BURST && !/^history/.test(e.inputType || "") && !own) {
      field.value = last; // the keyboard went around "beforeinput"
      refuse();
      return;
    }
    typing.typed += added.length;
    typing.deleted += removed;
    last = field.value;
  });
}

// ---------- Silence in the room ----------

const LISTENING = '.xm[data-paper="L"]';
/** A Tower boss or a paper of the final exam is on (not the Listening: its recordings are voices). */
const bossOn = () => (!!guard || !!document.querySelector(TOWER_WRITING)) && !document.querySelector(LISTENING);
/** A question is waiting for its answer: the room must be silent. */
const mustBeSilent = () => bossOn() && inQuestion() && !open && document.visibilityState === "visible" && !document.querySelector(".q-mount.answered, .dialog-wrap");
let voices = 0;
let lastVoice = 0;
/** In the exam nothing is lost for a voice: said once a minute at most, so that a noisy street does not ruin a paper. */
const EXAM_PAUSE_MS = 60000;

function heardVoice(why) {
  const exam = !!document.querySelector(EXAM);
  if (exam && Date.now() - lastVoice < EXAM_PAUSE_MS) return;
  lastVoice = Date.now();
  voices++;
  const warning = voices === 1 && !exam;
  show(why === "taken" ? (warning ? TAKEN_WARNING : TAKEN_LINE) : warning ? VOICE_WARNING : pick(VOICE_LINES), true);
  if (warning) return;
  record(why === "taken" ? "micro pris par une autre appli" : "voix entendue pendant une question", true);
  questionGuard?.("voice");
}
/** Listens to the room, without asking anything. */
export const watchVoices = () => startVoiceWatch({ needed: bossOn, active: mustBeSilent, onVoice: heardVoice });
export { stopVoiceWatch };

/** Before a Tower boss or a paper of the final exam: the microphone must be on. Resolves with true when it can start. */
export async function silenceGate({ exam = false } = {}) {
  voices = 0;
  lastVoice = 0;
  if (!state.settings.micTold) {
    const ok = await dialog({
      title: "Silence, on combat !",
      body: "<p>Pendant les boss de la Tour et l'examen final, le micro vérifie que <strong>personne ne parle</strong> : ni toi, ni une IA, ni un frère qui souffle.</p><p>Rien n'est enregistré et rien n'est envoyé : l'appli entend juste s'il y a une voix. Coupe la télé et préviens la famille.</p>",
      actions: [{ label: "Plus tard", value: false }, { label: "J'ai compris", value: true, primary: true }],
    });
    if (!ok) return false;
    state.settings.micTold = true;
    save();
  }
  const r = await watchVoices();
  if (r === "on") return true;
  if (r === "off") return false;
  if (r === "none") {
    // No microphone on this device: nobody is locked out, but Faycal is told.
    if (exam) {
      counted = false;
      record("épreuve passée sur un appareil sans micro", true);
    }
    return true;
  }
  await dialog({
    title: r === "busy" ? "Le micro est déjà pris" : "Pas de micro, pas de boss",
    body: r === "busy"
      ? "<p>Une autre appli utilise le micro : un appel, un enregistrement ou un assistant vocal. Ferme-la, puis réessaie.</p>"
      : "<p>Tu as refusé le micro. Pour le rendre : touche l'icône à gauche de l'adresse du site (<strong>réglages du site</strong> sur Android, <strong>aA</strong> ou l'icône de page sur iPhone), mets <strong>Micro</strong> sur « Autoriser », puis recharge la page.</p><p>Tu as ouvert le lien dans WhatsApp, Messenger ou Instagram ? Ouvre-le plutôt dans Chrome ou Safari.</p>",
    actions: [{ label: "OK", value: true, primary: true }],
  });
  return false;
}

/** What changed between two versions of a text: the part added, and how many characters were removed. */
export function change(before, after) {
  const max = Math.min(before.length, after.length);
  let start = 0;
  while (start < max && before[start] === after[start]) start++;
  let end = 0;
  while (end < max - start && before[before.length - 1 - end] === after[after.length - 1 - end]) end++;
  return { added: after.slice(start, after.length - end), removed: before.length - start - end };
}

/** Alerts recorded for the active profile (captures, translations and exits during questions). */
export const alertCount = () => (state.alerts || []).length;
