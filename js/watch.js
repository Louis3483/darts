// Beobachtet das Kamerabild: findet beim Einpassen die Scheibe und meldet im Spiel jeden neuen Pfeil. Alles bleibt auf dem Geraet.
//
// Im Spiel schaut die App ein paar Mal pro Sekunde auf ein kleines Bild. Ist dort etwas anders, vergleicht sie das grosse Bild mit dem
// letzten bekannten Stand. Ein Pfeil zaehlt erst, wenn er zweimal hintereinander an derselben Stelle steckt. Auf ein ruhiges Bild wartet
// sie nie: Das iPhone bewegt die Linse gegen Verwackeln staendig ein wenig. Nach der Aufnahme wartet sie, bis die Scheibe wieder leer ist.
import * as camera from './camera.js';
import { findBoard, refine, follow, flatten, compare, findDart, foot, changed, keep, remove, rings, fieldOf } from './detect.js';

const TICK = 150, AGAIN = 250, ANYWAY = 2000; // Millisekunden: zwischen zwei kleinen Blicken, bis zum zweiten grossen Blick, und so oft auch ohne Aenderung
const pause = () => new Promise(r => setTimeout(r)); // laesst zwischendurch Tipps und Bewegungen durch
let me = null, empty = null, own, pulling = false; // laufende Beobachtung, Bild der leeren Scheibe und ihre Ringe, ob noch Pfeile gezogen werden
export const report = { looks: 0, ms: 0, seen: 0, darts: 0, unclear: 0, blocked: 0, frozen: 0, area: 0, error: '' }; // was die Beobachtung im Spiel erlebt hat, nur zum Nachsehen

const run = (w, step, ms) => { me = w; (async function loop() { try { await step(w); } catch (e) { report.error = String(e?.message || e).slice(0, 60); } if (me === w) setTimeout(loop, ms); })(); };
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
// w: { fit, open() wie viele Pfeile fehlen noch, fresh() ob in dieser Aufnahme noch keiner geworfen ist, onDart(Pfeil), onState('start' | 'bereit' | 'ziehen' | 'verdeckt'), onMove(Punkte) }
// h: Lage der Scheibe, ref: letzter bekannter Stand, prev: voriges Bild, maybe: Pfeile, die erst einmal gesehen wurden, base: kleines Bild beim letzten Blick (null: gleich noch einmal schauen)
export function start(w) { run({ ...w, h: null, ref: null, prev: null, maybe: null, base: null, wait: 0, soon: 0, bad: 0, tries: 0, still: 0, clear: 0, gen: 0, sum: 0, state: '' }, step, TICK); tell(me, 'start'); }
// Aufnahme zu Ende (true): erst wieder zaehlen, wenn die Scheibe leer ist
export function pull(on) { pulling = on; if (me) { me.full = me.maybe = me.base = null; me.clear = 0; if (me.open) tell(me, on ? 'ziehen' : me.ref ? 'bereit' : 'start'); } }
// Ein Treffer wurde von Hand eingegeben: Was jetzt in der Scheibe steckt, ist bekannt
export function rebase() {
  if (pulling) { pulling = false; empty = null; }
  if (me) { me.ref = me.prev = me.maybe = me.base = null; me.gen++; }
}
function tell(w, state) { if (w.state !== state) w.onState(w.state = state); }

// Mittlere Farbe in Kaestchen von 8 mal 8 Bildpunkten. So faellt ein Pfeil auf, Rauschen und Zittern dagegen nicht.
function tiles({ data: d, width: w, height: h }) {
  const n = Math.ceil(w / 8), out = new Float32Array(n * Math.ceil(h / 8) * 3), many = new Uint16Array(out.length / 3);
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i += 4) { const k = (y >> 3) * n + (x >> 3); many[k]++; for (let c = 0; c < 3; c++) out[k * 3 + c] += d[i + c]; }
  for (let i = 0; i < out.length; i++) out[i] /= many[i / 3 | 0];
  return out;
}
// Hat sich irgendwo etwas veraendert? Wird es insgesamt heller oder dunkler, zaehlt das nicht.
function differs(a, b) {
  if (a.length !== b.length) return true;
  let m = 0; for (let i = 0; i < a.length; i++) m += (b[i] - a[i]) / a.length;
  return a.some((v, i) => Math.abs(b[i] - v - m) > 7);
}

async function step(w) {
  const s = !document.hidden && camera.peek(w.fit);
  if (!s || (w.ref && !pulling && !w.open())) return;
  const t = performance.now(), now = tiles(s), sum = s.data.reduce((a, v) => a + v, 0);
  if (sum === w.sum) report.frozen++; w.sum = sum; // eine echte Kamera rauscht immer, zweimal genau gleich heisst: Das Bild steht
  if (t < w.wait || (w.base && t < w.soon && !differs(w.base, now))) return;
  const done = await look(w), end = performance.now();
  report.looks++; report.ms = Math.round(end - t);
  w.base = done ? now : null; w.soon = end + ANYWAY; w.wait = Math.max(w.wait, end + AGAIN);
}

function blocked(w) { report.blocked++; w.maybe = null; w.wait = performance.now() + 600; if (++w.bad > 2) tell(w, 'verdeckt'); }
// Sieht es noch genauso aus wie beim Blick davor?
function same(w, now) { const yes = !!w.prev && changed(compare(w.prev, now)) < 300; w.prev = now; return yes; }

// Ein Blick auf das grosse Bild. Gibt true zurueck, wenn alles klar ist und die App erst bei der naechsten Aenderung wieder schauen muss.
async function look(w) {
  const img = camera.grab(w.fit.turn), gen = w.gen, gone = () => me !== w || w.gen !== gen;
  if (!img) return;
  const good = f => f && f.good > .8 && f.off < 1.6;
  let f = w.h ? follow(img, w.h) : refine(img, camera.toMatrix(w.fit));
  if (!good(f)) { await pause(); f = findBoard(img); } // Handy angestossen?
  if (!good(f)) return blocked(w);
  if (w.h && (pulling || w.fresh())) { const g = refine(img, f.h, 4); if (good(g)) f = g; } // ohne Pfeile im Weg geht es am genauesten
  const pts = camera.toPoints(f.h, img), old = w.pts || w.fit.pts, far = Math.max(...pts.map(([x, y], i) => Math.hypot((x - old[i][0]) * img.width, (y - old[i][1]) * img.height)));
  if (far > 2.5) w.onMove(w.pts = pts);
  w.h = f.h;
  await pause();
  const now = flatten(img, f.h), eye = foot(f.h, img.width, img.height);
  await pause();
  if (gone()) return;

  if (pulling) {
    let full;
    if (empty) { const d = compare(empty, now); full = changed(d) > 4000 || !!findDart(d, eye); }
    else { w.full ||= now; full = changed(compare(w.full, now)) < 300; }
    w.bad = 0;
    if (full) { w.clear = 0; tell(w, 'ziehen'); return true; }
    if (++w.clear < 2) return false;
    pulling = false; w.ref = w.prev = null;
  }
  const open = w.open();
  if (!w.ref) {
    if (!same(w, now)) return false; // steht oder laeuft noch jemand davor?
    w.bad = 0;
    if (w.fresh() && empty && findDart(compare(empty, now), eye)) { pulling = true; tell(w, 'ziehen'); return true; } // neues Spiel, aber es stecken noch welche
    w.ref = now; if (w.fresh()) { empty = now; own = rings(img, f.h); }
    tell(w, 'bereit');
    return true;
  }
  if (!open) return false;
  const d = compare(w.ref, now), area = changed(d);
  report.area = Math.round(area);
  if (area > 14000) { // so gross ist nur ein Mensch. Bleibt es lange genau so, hat sich nur das Licht oder der Standort geaendert.
    w.still = same(w, now) ? w.still + 1 : 0;
    if (w.still < 8) return blocked(w);
    w.still = 0; w.ref = null; return false;
  }
  w.bad = w.still = 0; tell(w, 'bereit');
  const found = [];
  if (area > 60) {
    await pause();
    if (empty && w.ref !== empty) keep(d, compare(empty, now)); // was jetzt wieder aussieht wie die leere Scheibe, ist kein neuer Pfeil
    while (found.length < open) { const p = findDart(d, eye); if (!p) break; found.push(p); remove(d, p); }
    await pause();
    if (gone()) return false;
    if (!found.length && changed(d) > 150) { w.maybe = null; if (++w.tries < 6) return false; report.unclear++; } // vielleicht wackelt noch etwas
  }
  if (found.length) {
    const sure = w.maybe?.length === found.length && found.every(p => w.maybe.some(q => Math.hypot(p.x - q.x, p.y - q.y) < 4));
    report.seen++; w.maybe = sure ? null : found;
    if (!sure) return false; // noch einmal hinsehen
  }
  w.tries = 0; w.maybe = null; w.ref = now;
  for (const p of found) { report.darts++; w.onDart({ ...fieldOf(p, own), x: Math.round(p.x), y: Math.round(-p.y) }); }
  return true;
}
