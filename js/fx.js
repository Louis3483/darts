// Bewegungen und Ansage
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const EASE = 'cubic-bezier(.2,.8,.2,1)';

// Neue Seite: alle Teile mit data-in gleiten nacheinander herein
export function enter(root, dir = 0) {
  if (calm()) return;
  root.querySelectorAll('[data-in]').forEach((el, i) => el.animate(
    [{ opacity: 0, transform: dir ? `translateX(${dir * 2.2}rem)` : 'translateY(1.1rem) scale(.975)' }, { opacity: 1, transform: 'none' }],
    { duration: 460, delay: i * 45, easing: EASE, fill: 'backwards' }));
}

export function pop(el) {
  if (el && !calm()) el.animate([{ transform: 'scale(.8)' }, { transform: 'scale(1.06)', offset: .6 }, { transform: 'none' }], { duration: 340, easing: 'ease-out' });
}
export function slide(el, dir = 1) {
  if (el && !calm()) el.animate([{ opacity: 0, transform: `translateX(${dir * 1.6}rem)` }, { opacity: 1, transform: 'none' }], { duration: 380, easing: EASE });
}
// Waechst oder schrumpft von einer anderen Groesse auf die richtige
export function grow(el, from) {
  if (el && !calm()) el.animate([{ transform: `scale(${from})`, opacity: .3 }, { transform: 'none', opacity: 1 }], { duration: 550, easing: EASE });
}
export function shake(el) {
  if (el && !calm()) el.animate([0, -.5, .5, -.3, .3, 0].map(x => ({ transform: `translateX(${x}rem)` })), { duration: 360 });
}

// Zaehlt eine Zahl sichtbar herunter
const running = new WeakMap();
export function countTo(el, to) {
  const from = Number(el.dataset.v ?? to);
  clearInterval(running.get(el));
  el.dataset.v = to;
  if (calm() || from === to || document.hidden) { el.textContent = to; return; }
  const t0 = performance.now(), dur = 420;
  const id = setInterval(() => {
    const t = Math.min(1, (performance.now() - t0) / dur);
    el.textContent = Math.round(from + (to - from) * (1 - (1 - t) ** 3));
    if (t === 1) clearInterval(id);
  }, 16);
  running.set(el, id);
}

// Grosser Moment: Ringe in den Farben der Dartscheibe und ein Text
let cheering = 0;
export function hideBurst() { clearTimeout(cheering); document.querySelectorAll('#fx > :not(.hit)').forEach(e => e.remove()); }
export function burst(text, ms = 1500) {
  clearTimeout(cheering);
  const fx = document.getElementById('fx');
  const t = document.createElement('div');
  t.className = 'txt' + (text.length > 4 ? ' long' : '');
  t.textContent = text;
  const dim = document.createElement('div');
  dim.className = 'dim';
  const parts = [dim, t];
  if (calm()) { fx.replaceChildren(...parts); cheering = setTimeout(hideBurst, ms); return; }
  ['#D93A2F', '#F2E6CC', '#1F8F58', '#D93A2F'].forEach((c, i) => {
    const r = document.createElement('div');
    r.className = 'ring'; r.style.borderColor = c; parts.splice(1, 0, r);
    setTimeout(() => r.animate([{ transform: 'scale(.15)', opacity: .95 }, { transform: 'scale(4.6)', opacity: 0 }], { duration: 1150, easing: 'cubic-bezier(.15,.6,.3,1)' }), i * 130);
  });
  fx.replaceChildren(...parts);
  dim.animate([{ opacity: 0 }, { opacity: 1, offset: .15 }, { opacity: 1, offset: .75 }, { opacity: 0 }], { duration: ms, fill: 'forwards' });
  t.animate([{ transform: 'scale(.4)', opacity: 0 }, { transform: 'scale(1.1)', opacity: 1, offset: .2 }, { transform: 'scale(1)', opacity: 1, offset: .32 }, { transform: 'scale(1)', opacity: 1, offset: .78 }, { transform: 'scale(1.25)', opacity: 0 }], { duration: ms, easing: 'ease-out', fill: 'forwards' });
  cheering = setTimeout(hideBurst, ms + 100);
}

// Ein erkannter Pfeil: kurz und gross genug, um ihn vom Abwurf aus zu lesen. Kommen zwei auf einmal, folgt der zweite nach dem ersten.
// Gibt zurueck, in wie vielen Millisekunden die Anzeige wieder weg ist.
const HIT = 1500, AFTER = 1000;
let hits = [], free = 0;
export function showHit(big, small, miss) {
  const t = performance.now(), from = Math.max(t, free);
  free = from + AFTER;
  const go = () => {
    const e = document.createElement('div');
    e.className = 'hit glass' + (miss ? ' no' : ''); e.append(document.createElement('b'), document.createElement('span'));
    e.firstChild.textContent = big; e.lastChild.textContent = small;
    document.getElementById('fx').replaceChildren(e);
    if (!calm()) {
      e.animate([{ transform: 'scale(.72)', opacity: 0 }, { transform: 'scale(1.03)', opacity: 1, offset: .65 }, { transform: 'none', opacity: 1 }], { duration: 300, easing: 'ease-out' });
      hits.push(setTimeout(() => e.animate([{ transform: 'none', opacity: 1 }, { transform: 'scale(.94)', opacity: 0 }], { duration: 220, easing: 'ease-in', fill: 'forwards' }), HIT - 220));
    }
    hits.push(setTimeout(() => e.remove(), HIT));
  };
  if (from > t) hits.push(setTimeout(go, from - t)); else go();
  return from - t + HIT;
}
export function hideHit() { hits.forEach(clearTimeout); hits = []; free = 0; document.querySelectorAll('#fx .hit').forEach(e => e.remove()); }

// ---------- Ansage ----------
// Fertig aufgenommene Zahlen statt der Vorlesefunktion des Geraets: klingt ueberall gleich und bricht nicht ab.
// Jede Datei in ton/ enthaelt 184 Startstellen (je 4 Byte) und dahinter die einzelnen Aufnahmen als MP3.
// Stellen 0 bis 180 sind die Zahlen, 181 ist Applaus, 182 grosser Jubel (nur Turnier).
let lang = 'de', caller = 'ruhig', ctx = null, out = null, busy = 0, waiting = null;
const packs = {};

function pack() {
  const name = `${caller}-${lang}`;
  return packs[name] ||= fetch(`ton/${name}.bin`).then(r => { if (!r.ok) throw Error(r.status); return r.arrayBuffer(); }).catch(() => { delete packs[name]; return null; });
}
async function clip(n) {
  const data = await pack();
  if (!data) return null;
  const at = new Uint32Array(data, 0, 184), a = at[n], b = at[n + 1];
  return b > a ? ctx.decodeAudioData(data.slice(a, b)) : null;
}
function start(buffer, delay = 0, to = out) {
  const s = ctx.createBufferSource();
  s.buffer = buffer; s.connect(to); s.start(ctx.currentTime + delay);
}
// Laeuft noch eine Ansage, wartet die neue, bis sie fertig ist. Es wird nie mitten im Wort abgebrochen.
function next() {
  if (!waiting) return;
  const rest = busy - ctx.currentTime;
  if (rest > 0) { setTimeout(next, rest * 1000 + 20); return; }
  const { voice, crowd } = waiting;
  waiting = null; busy = ctx.currentTime + voice.duration - (caller === 'turnier' ? .7 : 0); // der Nachhall der Halle darf ueberlappen
  start(voice);
  if (crowd) start(crowd, Math.max(.3, voice.duration - 1.5));
}

export function setVoice(l, c) {
  lang = l; caller = c;
  if (lang) pack(); // schon vorher laden, damit die erste Ansage sofort kommt
}
// Das iPhone erlaubt Ton erst nach einem Tipp. Darum hier, wenn ein Spiel oder eine Hoerprobe startet.
export function wakeVoice() {
  if (!lang) return;
  if (!ctx) {
    if (navigator.audioSession) navigator.audioSession.type = 'playback'; // auch bei stummgeschaltetem Geraet
    ctx = new (globalThis.AudioContext || globalThis.webkitAudioContext)();
    out = ctx.createDynamicsCompressor(); // Stimme und Jubel zusammen duerfen nicht uebersteuern
    out.threshold.value = -4; out.knee.value = 0; out.ratio.value = 20; out.attack.value = .002; out.release.value = .15;
    out.connect(ctx.destination);
  }
  resumeVoice();
}
// Nach einem Anruf oder dem Sperren haelt das Geraet den Ton an. Der naechste Tipp holt ihn zurueck.
export function resumeVoice() { if (lang && ctx && ctx.state !== 'running') ctx.resume().catch(() => {}); }
// cheer: 0 ohne, 1 Applaus, 2 grosser Jubel (nur bei der Turnier-Stimme)
async function load(n, cheer) {
  wakeVoice();
  const clips = await Promise.all([clip(n), cheer && caller === 'turnier' ? clip(180 + cheer) : null]);
  if (ctx.state !== 'running') await Promise.race([ctx.resume(), new Promise(r => setTimeout(r, 500))]);
  return clips[0] && ctx.state === 'running' ? clips : []; // lieber still als viel zu spaet
}
// Hoerprobe in den Einstellungen: laeuft neben der Ansage im Spiel und laesst sich jederzeit anhalten
let demo = null;
export function stopSample() {
  const g = demo?.gain;
  demo = null; // eine Hoerprobe, die noch geladen wird, verfaellt damit auch
  if (!g) return;
  g.gain.setTargetAtTime(0, ctx.currentTime, .012); // in einem Wimpernschlag leise, damit es nicht knackt
  setTimeout(() => g.disconnect(), 120);
}
export async function sample(n, cheer = 0) {
  stopSample();
  if (!lang) return;
  const mine = demo = { gain: null };
  try {
    const [voice, crowd] = await load(n, cheer);
    if (!voice || demo !== mine) return;
    mine.gain = ctx.createGain(); mine.gain.connect(out);
    start(voice, 0, mine.gain);
    if (crowd) start(crowd, Math.max(.3, voice.duration - 1.5), mine.gain);
  } catch { /* ohne Ton geht alles normal weiter */ }
}
export async function speak(n, cheer = 0) {
  if (!lang) return;
  try {
    const [voice, crowd] = await load(n, cheer);
    if (!voice) return;
    const idle = !waiting;
    waiting = { voice, crowd };
    if (idle) next();
  } catch { /* ohne Ton geht das Spiel normal weiter */ }
}
