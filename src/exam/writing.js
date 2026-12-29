// Marks an exam essay out of 20 for C2. The workshop's corrector counts mistakes: a simple text without mistakes gets a
// high mark there (a B1 essay reached 17/20). Here the level itself is measured: complex structures, range of
// vocabulary, length of the sentences, and every idea of the subject must be treated. Pure.
import { analyze } from "../writing/analyze.js";
import { score, errorDensity } from "../writing/score.js";
import { copiedShare } from "../tower.js";

const PRON = "(?:i|you|he|she|it|we|they|the|a|an|this|that|these|those|my|our|his|her|their|there|any|one|anyone|people)";
/** Structures that hardly appear before C1, common at C2. */
const STRUCTURES = {
  "inversion après une négation": new RegExp(`\\b(?:never|rarely|seldom|hardly|scarcely|little|nowhere|not only|not until[^.;]{0,40}|only (?:when|then|by|after|in|if)[^.,;]{0,40}|no sooner|nor|neither)\\s+(?:do|does|did|have|has|had|is|are|was|were|can|could|will|would|should|must)\\s+${PRON}\\b`, "i"),
  "conditionnel inversé (had we known…)": new RegExp(`(?:^|[.;:!?]\\s+|,\\s+)(?:had|were|should)\\s+${PRON}\\b[^.?]*,`, "im"),
  "relative avec préposition (in which)": /\b(?:in|on|at|to|for|with|from|by|of|through|about|upon|under|over|without|against)\s+(?:which|whom|whose)\b/i,
  whose: /\bwhose\b/i,
  "modal au passé (might have been)": /\b(?:would|could|should|might|may|must|cannot|can't|ought to)\s+(?:not\s+|never\s+|well\s+)?have\s+\w+/i,
  "phrase clivée (what matters is…)": /\bwhat\s+(?:\w+\s+){1,8}(?:is|was|are|were)\b|\bit\s+(?:is|was)\s+(?:not\s+)?[^.;?]{2,50}\s+(?:that|who)\b/i,
  "point-virgule": /;/,
  "deux-points": /\w:\s+[a-z]/i,
  "participe en tête (having seen…)": /(?:^|[.;]\s+|,\s+)(?:having|being|faced with|given|seen|taken|left|confronted with|driven by|deprived of|[a-z]{3,}ing)\s+[^.,;]{3,60},/im,
  "so… that, such… that, too… to": /\b(?:so|such)\s+(?:an?\s+)?\w+(?:\s+\w+){0,3}\s+(?:that|as to)\b|\btoo\s+\w+\s+(?:for\s+\w+\s+)?to\b/i,
  "concession (however hard, much as, albeit)": /\b(?:however|no matter how)\s+(?:\w+ly\s+)?[a-z]+\s+(?:it|they|we|he|she|the|this|that|i|you)\b|\b\w+\s+(?:though|as)\s+(?:it|they|we|he|she|i|you|this|that)\s+(?:may|might|seems?)\b|\bmuch as\b|\bfor all (?:its|their|his|her|the)\b|\balbeit\b/i,
  "subjonctif (insist that he be…)": /\b(?:insist|demand|suggest|recommend|propos|essential|vital|crucial|imperative)\w*\s+that\s+\w+(?:\s+\w+)?\s+(?:be|not be|have|take|make|go|remain|learn|receive|spend)\b|\bas if (?:it|he|she|they|we|i) were\b|\bwere (?:it|we|they|he|she|i) to\b|\bas it were\b/i,
  "causatif (have it done)": /\b(?:have|has|had|get|got|gets|having)\s+(?:\w+\s+){1,3}(?:done|made|repaired|built|checked|taken|removed|published|replaced)\b/i,
  "comparaison élaborée (the more… the more, the latter)": /\bthe (?:more|less|better|worse|greater|\w+er)\b[^.;]{2,60},?\s+the (?:more|less|better|worse|greater|\w+er)\b|\b(?:far|considerably|infinitely) (?:more|less)\b|\bfewer still\b|\blet alone\b|\bthe former\b|\bthe latter\b|\bnot so much\b/i,
};
export const structuresOf = (text) => Object.keys(STRUCTURES).filter((k) => STRUCTURES[k].test(text));

const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
/** Level of the language, 0 to 1. On the app's model answers: B1 ≈ 0, B2 ≈ 0.3-0.4, C2 ≥ 0.6. */
export const C2_LEVEL = 0.6;
export function languageLevel(a, text) {
  const long = a.tk.tokens.filter((t) => t.word && t.text.length >= 8).length / Math.max(1, a.words);
  const st = structuresOf(text).length;
  return 0.35 * clamp((long - 0.08) / 0.1) + 0.4 * clamp(st / 4) + 0.25 * clamp((a.avgSentence - 12) / 6);
}

/** Share of word 4-grams written more than once: a stretched or template text repeats itself. */
export function selfRepeat(text) {
  const w = String(text).toLowerCase().match(/[a-z']+/g) || [];
  const seen = new Map();
  for (let i = 0; i + 3 < w.length; i++) {
    const g = w.slice(i, i + 4).join(" ");
    seen.set(g, (seen.get(g) || 0) + 1);
  }
  const all = Math.max(1, w.length - 3);
  return [...seen.values()].filter((n) => n > 1).reduce((s, n) => s + n, 0) / all;
}
const covers = (text, idea) => {
  const low = ` ${text.toLowerCase().replace(/[^a-z'-]+/g, " ")} `;
  return idea.any.some((w) => low.includes(` ${w}`));
};

/** { total /20, criteria, words, level, ideas, limits: [why the mark is capped] } */
export function markEssay(text, task) {
  const prompt = { ...task, level: 12 };
  const a = analyze(text, prompt);
  const s = score(a, prompt);
  const level = languageLevel(a, text);
  const accuracy = clamp(1 - errorDensity(a) / 3);
  const ideas = (task.ideas || []).map((i) => ({ label: i.label, ok: covers(text, i) }));
  const done = ideas.length ? ideas.filter((i) => i.ok).length / ideas.length : 1;
  const [min, max] = task.words;
  const fit = a.words >= min && a.words <= max * 1.15 ? 1 : a.words < min ? clamp(a.words / min) : 0.7;
  const criteria = {
    content: ideas.length ? 5 * done * fit : s.criteria.content,
    communicative: s.criteria.communicative * (0.5 + 0.5 * clamp(level / 0.8)),
    organisation: s.criteria.organisation,
    language: 5 * (0.7 * clamp(level / 0.9) + 0.3 * accuracy),
  };
  let total = criteria.content + criteria.communicative + criteria.organisation + criteria.language;
  const limits = [];
  const cap = (n, why) => {
    limits.push(why);
    total = Math.min(total, n);
  };
  // A C2 pass is 12/20 (24/40): these faults keep a text under it, whatever its other qualities.
  if (level < C2_LEVEL) cap(11, "La langue est correcte mais reste sous le C2 : phrases, vocabulaire et structures trop simples.");
  if (done < 1) cap(10, `Sujet incomplet : il manque ${ideas.filter((i) => !i.ok).map((i) => i.label).join(", ")}.`);
  if (a.words < min * 0.9) cap(9, `Texte trop court : ${a.words} mots pour ${min} demandés.`);
  if (task.texts?.length && copiedShare(text, task.texts.join(" ")) > 0.15) cap(8, "Des passages des textes sont recopiés : il fallait employer ses propres mots.");
  if (selfRepeat(text) > 0.12) cap(6, "Le texte se répète.");
  const round = (x) => Math.round(x * 10) / 10;
  return { total: Math.floor(total * 2) / 2, criteria: Object.fromEntries(Object.entries(criteria).map(([k, v]) => [k, round(v)])), words: a.words, level: round(level * 100) / 100, structures: structuresOf(text), ideas, issues: a.issues.length, limits };
}
