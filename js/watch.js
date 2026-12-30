// Beobachtet das Kamerabild: findet beim Einpassen die Scheibe und meldet im Spiel jeden neuen Pfeil. Alles bleibt auf dem Geraet.
//
// Im Spiel schaut die App ein paar Mal pro Sekunde auf ein kleines Bild. Erst wenn dort etwas anders ist und nichts mehr wackelt,
// vergleicht sie das grosse Bild mit dem letzten bekannten Stand. Nach der Aufnahme wartet sie, bis die Scheibe wieder leer ist.
import * as camera from './camera.js';
import { findBoard, refine, follow, flatten, compare, findDart, foot, changed, keep, remove, rings, fieldOf } from './detect.js';

const TICK = 150, CALM = 4; // Millisekunden zwischen zwei Blicken, und so viele ruhige Blicke hintereinander
const pause = () => new Promise(r => setTimeout(r)); // laesst zwischendurch Tipps und Bewegungen durch
let me = null, empty = null, own, pulling = false; // laufende Beobachtung, Bild der leeren Scheibe und ihre Ringe, ob noch Pfeile gezogen werden

const run = (w, step, ms) => { me = w; (async function loop() { try { await step(w); } finally { if (me === w) setTimeout(loop, ms); } })(); };
export const stop = () => { me = null; };

// ---------- Einpassen ----------
// w: { fit, onBoard(Punkte oder null) }. Laeuft weiter, bis jemand selbst zieht, denn das Handy wird dabei oft noch geschoben.
export function search(w) {
  run({ ...w, h: null }, async s => {
    const img = !document.hidden && camera.grab(s.fit.turn);
    if (!img) return;
    let f = s.h && refine(img, s.h, 12);
    if (!f || f.good < .9) f = findBoard(img);
    s.h = f?.h;
    await pause();
    if (me === s) s.onBoard(f ? camera.toPoints(f.h, img) : null);
  }, 400);
}

// ---------- Im Spiel ----------
// w: { fit, open() wie viele Pfeile fehlen noch, fresh() ob in dieser Aufnahme noch keiner geworfen ist, onDart(Pfeil), onState('' | 'ziehen' | 'verdeckt'), onMove(Punkte) }
export function start(w) { run({ ...w, h: null, ref: null, last: null, seen: null, calm: 0, low: [], soon: 0, bad: 0, tries: 0, gen: 0, state: '' }, step, TICK); }
// Aufnahme zu Ende (true): erst wieder zaehlen, wenn die Scheibe leer ist
export function pull(on) { pulling = on; if (me) { me.full = null; me.soon = 0; if (me.open) tell(me, on ? 'ziehen' : ''); } }
// Ein Treffer wurde von Hand eingegeben: Was jetzt in der Scheibe steckt, ist bekannt
export function rebase() {
  if (pulling) { pulling = false; empty = null; }
  if (me) { me.ref = null; me.gen++; me.soon = 0; }
}
function tell(w, state) { if (w.state !== state) w.onState(w.state = state); }

// Zahl der Bildpunkte, die sich zwischen zwei kleinen Bildern geaendert haben. Wird es insgesamt heller oder dunkler, zaehlt das nicht.
function differs(a, b) {
  if (a.length !== b.length) return Infinity;
  let sum = 0, n = 0;
  for (let i = 0; i < a.length; i += 4) sum += b[i] + b[i + 1] + b[i + 2] - a[i] - a[i + 1] - a[i + 2];
  const m = sum / a.length * 4 / 3;
  for (let i = 0; i < a.length; i += 4) if (Math.abs(b[i] - a[i] - m) > 16 || Math.abs(b[i + 1] - a[i + 1] - m) > 16 || Math.abs(b[i + 2] - a[i + 2] - m) > 16) n++;
  return n;
}

async function step(w) {
  const s = !document.hidden && camera.peek(w.fit);
  if (!s) { w.last = null; w.calm = 0; return; }
  const move = w.last ? differs(w.last, s) : Infinity;
  w.last = s;
  if (w.low.push(move) > 25) w.low.shift(); // manche Kameras rauschen oder flackern immer ein wenig
  w.calm = move < Math.max(30, Math.min(900, Math.min(...w.low) * 1.6)) ? w.calm + 1 : 0;
  if (w.calm < CALM || (w.ref && !pulling && !w.open())) return;
  const t = performance.now();
  if (w.seen && t < w.soon && differs(w.seen, s) < 12) return;
  w.seen = s; w.soon = t + 3000; // auch ohne sichtbare Aenderung ab und zu nachsehen
  await look(w);
}

const later = (w, ms) => { w.soon = performance.now() + ms; };
function blocked(w) { later(w, 700); if (++w.bad > 2) tell(w, 'verdeckt'); }

async function look(w) {
  const img = camera.grab(w.fit.turn), gen = w.gen, gone = () => me !== w || w.gen !== gen;
  if (!img) return;
  const good = f => f && f.good > .8 && f.off < 1.6;
  let f = w.h ? follow(img, w.h) : refine(img, camera.toMatrix(w.fit));
  if (!good(f)) { await pause(); f = findBoard(img); } // Handy angestossen?
  if (!good(f)) return blocked(w);
  if (w.h && (pulling || w.fresh())) { const g = refine(img, f.h, 4); if (good(g)) f = g; } // ohne Pfeile im Weg geht es am genauesten
  const pts = camera.toPoints(f.h, img), old = w.pts || w.fit.pts, far = Math.max(...pts.map(([x, y], i) => Math.hypot((x - old[i][0]) * img.width, (y - old[i][1]) * img.height)));
  if (far > 1.5) w.onMove(w.pts = pts);
  w.h = f.h;
  await pause();
  const now = flatten(img, f.h), eye = foot(f.h, img.width, img.height);
  await pause();
  if (gone()) return;

  if (pulling) {
    if (empty) { const d = compare(empty, now); if (changed(d) > 4000 || findDart(d, eye)) { w.bad = 0; return tell(w, 'ziehen'); } }
    else { w.full ||= now; if (changed(compare(w.full, now)) < 300) return tell(w, 'ziehen'); }
    pulling = false; w.ref = null;
  }
  const open = w.open();
  if (!w.ref && w.fresh() && empty && findDart(compare(empty, now), eye)) { pulling = true; w.bad = 0; return tell(w, 'ziehen'); } // neues Spiel, aber es stecken noch welche
  if (!w.ref) { w.ref = now; if (w.fresh()) { empty = now; own = rings(img, f.h); } w.bad = 0; return tell(w, ''); }
  if (!open) { w.seen = null; return; }
  const d = compare(w.ref, now), area = changed(d);
  if (area > 14000) return blocked(w); // so gross ist nur ein Mensch
  w.bad = 0; tell(w, '');
  const found = [];
  if (area > 60) {
    await pause();
    if (empty && w.ref !== empty) keep(d, compare(empty, now)); // was jetzt wieder aussieht wie die leere Scheibe, ist kein neuer Pfeil
    while (found.length < open) { const p = findDart(d, eye); if (!p) break; found.push(p); remove(d, p); }
    if (!found.length && changed(d) > 150 && ++w.tries < 3) return later(w, 400); // vielleicht wackelt noch etwas
    await pause();
    if (gone()) return;
  }
  w.tries = 0; w.ref = now;
  for (const p of found) w.onDart({ ...fieldOf(p, own), x: Math.round(p.x), y: Math.round(-p.y) });
}
