// Abgleich zwischen den eigenen Geraeten ueber ein Schliessfach im Internet (Firebase Realtime Database).
//
// - Der Code (100 Bit Zufall) entsteht auf dem ersten Geraet und verlaesst die Geraete nie.
// - Aus dem Code werden zwei Dinge berechnet: die Nummer des Fachs und der Schluessel. Der Server kennt nur die Nummer.
// - Alles wird vor dem Senden verschluesselt (AES-256-GCM). Der Server sieht nur Zeichensalat.
// - Die Regeln des Servers (firebase-regeln.json) lassen genau ein Fach zu. Wer die Nummer nicht kennt, kann weder lesen noch schreiben.
// - Jedes Geraet schreibt nur seinen eigenen Eintrag. Darum koennen sich zwei Geraete nie gegenseitig ueberschreiben.
import { doc, clean, absorb } from './store.js';

// Adresse des Servers. Sie ist nicht geheim, geschuetzt wird durch Regeln und Verschluesselung. Steht auch in index.html (connect-src).
// Leer: Der Abgleich wird nicht angezeigt.
let server = 'https://dartscheibe-46cad-default-rtdb.europe-west1.firebasedatabase.app';
export const useServer = url => { server = url; }; // fuer die Tests
export const available = () => !!server && !!globalThis.crypto?.subtle;

// ---------- Code ----------
const ABC = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'; // ohne I, L, O und U, damit man nichts verwechselt
export function newCode() {
  const c = [...crypto.getRandomValues(new Uint8Array(20))].map(b => ABC[b & 31]).join('');
  return c.match(/.{5}/g).join('-');
}
// Vertippte Buchstaben, Leerzeichen und Striche verzeihen. Ergibt null, wenn es kein ganzer Code ist.
export function readCode(text) {
  const c = text.toUpperCase().replace(/O/g, '0').replace(/[IL]/g, '1').replace(/[^0-9A-Z]/g, '');
  return c.length === 20 && [...c].every(x => ABC.includes(x)) ? c.match(/.{5}/g).join('-') : null;
}

// ---------- Verschluesseln ----------
const utf = new TextEncoder(), text = new TextDecoder();
const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
const b64 = b => { let s = ''; for (const x of b) s += String.fromCharCode(x); return btoa(s); };
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
let known = null; // { code, box, key }
export async function open(code) {
  if (known?.code === code) return known;
  const base = await crypto.subtle.importKey('raw', utf.encode(code), 'HKDF', false, ['deriveBits', 'deriveKey']);
  const how = info => ({ name: 'HKDF', hash: 'SHA-256', salt: utf.encode('darts-abgleich-1'), info: utf.encode(info) });
  const box = hex(await crypto.subtle.deriveBits(how('fach'), base, 256));
  const key = await crypto.subtle.deriveKey(how('schluessel'), base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  return known = { code, box, key };
}
export async function lock(key, dev, data) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const c = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: utf.encode(dev) }, key, utf.encode(JSON.stringify(data))));
  const all = new Uint8Array(12 + c.length); all.set(iv); all.set(c, 12);
  return b64(all);
}
export async function unlock(key, dev, cipher) {
  const all = unb64(cipher);
  return JSON.parse(text.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: all.slice(0, 12), additionalData: utf.encode(dev) }, key, all.slice(12))));
}

// ---------- Server ----------
class Denied extends Error {}
async function call(path, body) {
  const r = await fetch(`${server}/${path}.json${body === undefined ? '' : '?print=silent'}`, {
    method: body === undefined ? 'GET' : 'PUT', body: body === undefined ? undefined : JSON.stringify(body),
    cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(12000) });
  if (r.status === 401 || r.status === 403) throw new Denied();
  if (!r.ok) throw new Error('Server ' + r.status);
  return body === undefined ? r.json() : null;
}

// ---------- Verbinden ----------
const setUp = (s, code, box) => {
  const same = s.sync?.box === box;
  if (!same) s.others = {}; // ein anderes Fach: alte Ergebnisse der anderen Geraete gehoeren nicht dazu
  s.sync = { code, box, dev: same ? s.sync.dev : hex(crypto.getRandomValues(new Uint8Array(8))), at: 0, sent: '' };
  s.newCode = null;
};
// Erstes Geraet: Fach belegen. Das geht nur ein einziges Mal, danach ist es fuer alle anderen zu.
// Der Code wird vorher gespeichert (keep). Reisst die Verbindung mittendrin ab, klappt der zweite Versuch mit demselben Code.
export async function create(s, keep) {
  if (s.newCode && !await join(s, s.newCode)) return '';
  const code = s.newCode ||= newCode(), { box } = await open(code);
  keep();
  try { await call('lock', box); } catch (e) { return e instanceof Denied ? 'belegt' : 'netz'; }
  setUp(s, code, box);
  return '';
}
// Weiteres Geraet: Nur wer den richtigen Code hat, darf das Fach lesen.
export async function join(s, code) {
  const { box } = await open(code);
  try { await call('box/' + box); } catch (e) { return e instanceof Denied ? 'code' : 'netz'; }
  setUp(s, code, box);
  return '';
}
// Trennen: Ergebnisse bleiben, der Code wird auf diesem Geraet geloescht.
export function leave(s) { s.sync = { ...s.sync, code: null }; }
export const connected = s => !!s.sync?.code;

// ---------- Abgleichen ----------
let running = null, again = false;
// Holt den Stand der anderen Geraete und schickt den eigenen, falls er sich geaendert hat. done(ok) meldet jedes Ergebnis.
// live() liefert den eigenen Stand samt einem Spiel, das fertig ist, dessen Ergebnis aber noch offen auf dem Bildschirm steht.
export function run(s, done, live = () => s) {
  if (!available() || !connected(s)) return Promise.resolve();
  if (running) { again = true; return running; }
  return running = once(s, live).then(() => true, () => false).then(ok => {
    running = null;
    done?.(ok);
    if (again) { again = false; return run(s, done, live); }
  });
}
async function once(s, live) {
  const { code, dev } = s.sync, { box, key } = await open(code), all = await call('box/' + box) || {}, docs = {};
  for (const id of Object.keys(all)) if (id !== dev) {
    const d = await unlock(key, id, all[id]).then(clean, () => null);
    if (d || s.others[id]) docs[id] = d || s.others[id]; // nicht lesbar: beim letzten guten Stand bleiben
  }
  if (s.sync.code !== code) return; // inzwischen getrennt
  absorb(s, docs);
  const mine = JSON.stringify(doc(live())), sent = hex(await crypto.subtle.digest('SHA-256', utf.encode(mine)));
  if (sent !== s.sync.sent || !all[dev]) { await call(`box/${box}/${dev}`, await lock(key, dev, JSON.parse(mine))); s.sync.sent = sent; }
  s.sync.at = Date.now();
}
