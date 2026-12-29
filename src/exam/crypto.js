// The sealed exam: texts and answer keys are published encrypted (AES-GCM), because the site and its repository are
// public. Only a one-use access code, given by Faycal, opens them. Shared by the app and tools/seal-exam.mjs.
const enc = new TextEncoder();
const dec = new TextDecoder();
export const ITERATIONS = 600000;
/** No 0/O, 1/I/L, U/V confusion when a code is read aloud or copied by hand. */
export const ALPHABET = "23456789ABCDEFGHJKMNPQRSTWXYZ";

export const toB64 = (bytes) => {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
};
export const fromB64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

/** "e07 kq7mt-4xdwp" → { id: "E07", secret: "KQ7MT4XDWP" }, or null when it does not look like a code. */
export function parseCode(input) {
  const s = String(input || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  const m = s.match(/^([EV]\d\d)([A-Z0-9]{10})$/);
  return m ? { id: m[1], secret: m[2] } : null;
}

async function wrapKey(secret, salt, id, usage) {
  const base = await crypto.subtle.importKey("raw", enc.encode(`${id}:${secret}`), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt, iterations: ITERATIONS }, base, { name: "AES-GCM", length: 256 }, false, [usage]);
}
const aesKey = (raw, usage) => crypto.subtle.importKey("raw", raw, "AES-GCM", false, [usage]);

/** Encrypts bytes with a raw key; `label` is authenticated, so two sealed pieces cannot be swapped. */
export async function sealBytes(raw, bytes, label) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: enc.encode(label) }, await aesKey(raw, "encrypt"), bytes);
  return { iv: toB64(iv), data: new Uint8Array(ct) };
}
export async function openBytes(raw, iv, data, label) {
  return new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromB64(iv), additionalData: enc.encode(label) }, await aesKey(raw, "decrypt"), data));
}
export async function sealJson(raw, value, label) {
  const { iv, data } = await sealBytes(raw, enc.encode(JSON.stringify(value)), label);
  return { iv, ct: toB64(data) };
}
export const openJson = async (raw, box, label) => JSON.parse(dec.decode(await openBytes(raw, box.iv, fromB64(box.ct), label)));

/** Wraps `payload` (bytes) so that one code opens it. */
export async function wrapWithCode(code, payload) {
  const { id, secret } = parseCode(code);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: enc.encode(id) }, await wrapKey(secret, salt, id, "encrypt"), payload);
  return { id, salt: toB64(salt), iv: toB64(iv), ct: toB64(new Uint8Array(ct)) };
}

/** The bytes wrapped behind a code, or null when the code is wrong or unknown. */
export async function openWithCode(wraps, input) {
  const code = parseCode(input);
  const w = code && (wraps || []).find((x) => x.id === code.id);
  if (!w) return null;
  try {
    const key = await wrapKey(code.secret, fromB64(w.salt), code.id, "decrypt");
    return new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromB64(w.iv), additionalData: enc.encode(code.id) }, key, fromB64(w.ct)));
  } catch {
    return null;
  }
}

export function newCode(id) {
  const out = [];
  // Rejection sampling keeps every letter equally likely.
  while (out.length < 10) {
    const [b] = crypto.getRandomValues(new Uint8Array(1));
    if (b < 256 - (256 % ALPHABET.length)) out.push(ALPHABET[b % ALPHABET.length]);
  }
  return `${id}-${out.slice(0, 5).join("")}-${out.slice(5).join("")}`;
}
