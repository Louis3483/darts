// Bewegungen und Sprachansage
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
export function burst(text, ms = 1500) {
  const fx = document.getElementById('fx');
  const t = document.createElement('div');
  t.className = 'txt' + (text.length > 4 ? ' long' : '');
  t.textContent = text;
  const dim = document.createElement('div');
  dim.className = 'dim';
  const parts = [dim, t];
  if (calm()) { fx.replaceChildren(...parts); setTimeout(() => parts.forEach(p => p.remove()), ms); return; }
  ['#D93A2F', '#F2E6CC', '#1F8F58', '#D93A2F'].forEach((c, i) => {
    const r = document.createElement('div');
    r.className = 'ring'; r.style.borderColor = c; parts.splice(1, 0, r);
    setTimeout(() => r.animate([{ transform: 'scale(.15)', opacity: .95 }, { transform: 'scale(4.6)', opacity: 0 }], { duration: 1150, easing: 'cubic-bezier(.15,.6,.3,1)' }), i * 130);
  });
  fx.replaceChildren(...parts);
  dim.animate([{ opacity: 0 }, { opacity: 1, offset: .15 }, { opacity: 1, offset: .75 }, { opacity: 0 }], { duration: ms, fill: 'forwards' });
  t.animate([{ transform: 'scale(.4)', opacity: 0 }, { transform: 'scale(1.1)', opacity: 1, offset: .2 }, { transform: 'scale(1)', opacity: 1, offset: .32 }, { transform: 'scale(1)', opacity: 1, offset: .78 }, { transform: 'scale(1.25)', opacity: 0 }], { duration: ms, easing: 'ease-out', fill: 'forwards' });
  setTimeout(() => parts.forEach(p => p.remove()), ms + 100);
}

// ---------- Sprache ----------
let voiceLang = 'de'; // 'de', 'en' oder '' fuer aus
export const setVoice = lang => { voiceLang = lang; if (!lang) globalThis.speechSynthesis?.cancel(); };
// Bekannte, gut klingende Stimmen zuerst (iPhone und iPad, Windows, Android). Sonst waehlt das Geraet selbst eine passende.
const VOICES = {
  de: { code: 'de-DE', good: ['Anna', 'Petra', 'Helena', 'Markus', 'Katja', 'Hedda', 'Google Deutsch'] },
  en: { code: 'en-GB', good: ['Daniel', 'George', 'Hazel', 'Ryan', 'Sonia', 'Google UK English Male'] },
};
function findVoice() {
  const list = speechSynthesis.getVoices().filter(v => v.lang.toLowerCase().startsWith(voiceLang) && (v.localService || navigator.onLine));
  for (const n of VOICES[voiceLang].good) { const v = list.find(x => x.name.includes(n)); if (v) return v; }
  return null;
}
let speaking = null; // festhalten, sonst brechen manche Browser mitten im Satz ab
export function speak(text) {
  if (!voiceLang || !globalThis.speechSynthesis) return;
  if (speechSynthesis.speaking || speechSynthesis.pending) speechSynthesis.cancel();
  const u = speaking = new SpeechSynthesisUtterance(String(text)), v = findVoice();
  u.lang = VOICES[voiceLang].code; u.rate = 1.05;
  if (v) u.voice = v;
  speechSynthesis.speak(u);
}
// Das iPhone erlaubt Sprache erst nach einem Tipp auf den Bildschirm
export function wakeVoice() { if (voiceLang && globalThis.speechSynthesis) speechSynthesis.speak(new SpeechSynthesisUtterance('')); }
