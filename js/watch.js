// Beobachtet das Kamerabild: findet beim Einpassen die Scheibe und meldet im Spiel jeden neuen Pfeil. Alles bleibt auf dem Geraet.
//
// Im Spiel schaut die App ein paar Mal pro Sekunde auf ein kleines Bild. Ist dort etwas anders, vergleicht sie das grosse Bild mit dem
// letzten bekannten Stand. Ein Pfeil zaehlt erst, wenn er zweimal hintereinander an derselben Stelle steckt. Auf ein ruhiges Bild wartet
// sie nie: Das iPhone bewegt die Linse gegen Verwackeln staendig ein wenig. Nach der Aufnahme wartet sie, bis die Scheibe wieder leer ist.
import * as camera from './camera.js';
import { label } from './engine.js';
import { findBoard, refine, follow, flatten, compare, relight, pulled, foot, changed, darts, news, rings, fieldOf } from './detect.js';

const TICK = 150, AGAIN = 250, ANYWAY = 2000, CALM = 900; // Millisekunden: zwischen zwei kleinen Blicken, bis zum zweiten grossen Blick, so oft auch ohne Aenderung, und so lange nach einem Treffer besonders genau hinsehen
const pause = () => new Promise(r => setTimeout(r)); // laesst zwischendurch Tipps und Bewegungen durch
let me = null, empty = null, own, pulling = false; // laufende Beobachtung, Bild der leeren Scheibe und ihre Ringe, ob noch Pfeile gezogen werden
let full = null, cleared = false; // beim Ziehen: Bild mit allen Pfeilen, und ob die Scheibe danach leer war
export const report = { looks: 0, ms: 0, seen: 0, darts: 0, moved: 0, unclear: 0, blocked: 0, frozen: 0, area: 0, error: '' }; // was die Beobachtung im Spiel erlebt hat, nur zum Nachsehen

// Bilder der laufenden Aufnahme, erst die leere Scheibe, dann nach jedem Pfeil. Sie helfen, wenn ein Pfeil falsch erkannt wurde, und bleiben auf dem Geraet.
export let album = []; // { photo: Versprechen auf ein Bild, text: was die App darauf erkannt hat }
const snap = (text, first) => { if (first) album = []; if (album.length < 8) album.push({ photo: camera.still(), text }); };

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
// h: Lage der Scheibe, ref: letzter bekannter Stand, known: Pfeile, die schon stecken, prev: voriges Bild, maybe: Pfeile, die noch nicht oft genug gesehen wurden, base: kleines Bild beim letzten Blick (null: gleich noch einmal schauen)
export function start(w) { run({ ...w, h: null, ref: null, known: [], prev: null, maybe: null, seen: 0, last: 0, base: null, wait: 0, soon: 0, bad: 0, tries: 0, still: 0, clear: 0, gen: 0, sum: 0, state: '' }, step, TICK); tell(me, 'start'); }
// Aufnahme zu Ende (true): erst wieder zaehlen, wenn die Scheibe leer ist
export function pull(on) { pulling = on; full = on && me?.ref || null; cleared = false; if (me) { me.full = me.maybe = me.base = null; me.clear = me.still = 0; if (me.open) tell(me, on ? 'ziehen' : me.ref ? 'bereit' : 'start'); } }
// Ein Treffer wurde von Hand eingegeben: Was jetzt in der Scheibe steckt, ist bekannt
export function rebase() {
  if (pulling) { pulling = false; empty = null; }
  cleared = false;
  if (me) { me.ref = me.prev = me.maybe = me.base = null; me.gen++; }
}
// Die Kamera wurde neu eingerichtet. first: In dieser Aufnahme ist noch kein Pfeil geworfen. Dann ist die Scheibe jetzt leer, und alles beginnt von vorn.
export function renew(first) { if (pulling || first) { pulling = cleared = false; empty = full = null; } }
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

// Was ist anders als auf der leeren Scheibe? Ist es sehr viel, kann es auch am Licht oder an einem neuen Standort liegen. Dann wird das zuerst herausgerechnet.
function since(now, eye, most) {
  let d = compare(empty, now), much = changed(d) > 4000;
  const other = much, lit = much && relight(empty, now);
  if (lit) { d = compare(empty, lit); much = changed(d) > 2500; }
  return { much, other, list: darts(d, eye, most) };
}

// Sind alle Pfeile gezogen? Steht das Handy noch am selben Platz, hilft bei anderem Licht der Blick auf genau die Stellen, an denen sie steckten.
// Gemessen an den Testfotos: leer ab 0,97, mit einem letzten Pfeil hoechstens 0,76. Ergebnis null: sieht leer aus, aber das Bild ist noch nicht ruhig.
function clean(w, now, eye) {
  if (changed(compare(empty, now)) > 4000 && full.pts.every(([x, y], i) => Math.hypot(x - now.pts[i][0], y - now.pts[i][1]) < .03)) {
    const gone = pulled(empty, full, now), calm = same(w, now);
    if (gone !== null) return gone > .87 && (calm || null);
  }
  const s = since(now, eye, 1);
  return !s.much && !s.list.length;
}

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
  const now = flatten(img, f.h), eye = foot(f.h, img.width, img.height); now.pts = pts;
  await pause();
  if (gone()) return;

  if (pulling) {
    let free;
    full ||= now;
    if (empty) free = clean(w, now, eye);
    else { w.full ||= now; free = changed(compare(w.full, now)) >= 300; }
    w.bad = 0;
    if (!free) { w.clear = 0; tell(w, 'ziehen'); return free === false; }
    if (++w.clear < 2) return false;
    pulling = false; cleared = true; w.ref = w.prev = null; w.still = 0;
  }
  const open = w.open();
  if (!w.ref) {
    if (!same(w, now)) return false; // steht oder laeuft noch jemand davor?
    w.bad = 0;
    const s = empty && since(now, eye, 3), in0 = s && !(cleared && s.other) ? s.list : []; // gerade erst leer bei anderem Licht: nicht noch einmal suchen
    if (w.fresh() && in0.length) { pulling = true; full = now; tell(w, 'ziehen'); return true; } // neues Spiel, aber es stecken noch welche
    const bare = w.fresh() || cleared && !in0.length; // auch wenn die Pfeile schon gezogen sind, waehrend der Computer noch wirft
    cleared = false; w.ref = now; w.known = in0; snap('neuer-Stand', bare); if (bare) { empty = now; own = rings(img, f.h); }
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
  let found = [], known = w.known;
  if (area > 60) {
    await pause();
    const a = news(d, w.ref, empty, now, eye, known, open);
    await pause();
    if (gone()) return false;
    found = a.found;
    if (a.known !== known) { known = a.known; if (!found.length) report.moved++; }
    else if (!found.length && changed(d) > 150) { w.maybe = null; if (++w.tries < 6) return false; report.unclear++; } // vielleicht wackelt noch etwas
  }
  if (found.length) { // mehrmals an derselben Stelle gesehen? Kurz nach einem Treffer und bei zweien auf einmal einmal oefter, denn da wackelt oft noch der vorige
    const twin = found.map(p => w.maybe?.find(q => Math.hypot(p.x - q.x, p.y - q.y) < 4)), n = w.maybe?.length === found.length && twin.every(Boolean) ? w.seen : 0;
    if (n) found = found.map((p, i) => ({ ...p, x: (twin[i].x * n + p.x) / (n + 1), y: (twin[i].y * n + p.y) / (n + 1) })); // Mittelwert aller Blicke
    report.seen++; w.seen = n + 1; w.maybe = found;
    const tight = found.some(p => { const f = label(fieldOf(p, own)); return [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([x, y]) => label(fieldOf({ x: p.x + x, y: p.y + y }, own)) !== f); }); // dicht an einem Draht
    if (w.seen < (tight ? 4 : found.length > 1 || performance.now() - w.last < CALM ? 3 : 2)) return false;
    w.last = performance.now();
  }
  w.tries = 0; w.maybe = null; w.ref = now; w.known = [...known, ...found];
  const list = found.map(p => ({ ...fieldOf(p, own), x: Math.round(p.x), y: Math.round(-p.y) }));
  if (list.length) { report.darts += list.length; snap('sah_' + list.map(d => label(d).replace(' ', '-')).join('_')); }
  for (const d of list) w.onDart(d);
  return true;
}
