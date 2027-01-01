// Kamera auf dem iPhone: Bild holen, Scheibe einpassen, Scheibe gerade ziehen. Das Bild bleibt auf dem Geraet.
//
// Das Stativ steht fast nie genau vor der Scheibe, darum ist sie im Bild ein schiefes Oval. Vier Punkte am aeusseren
// Draht der Double-Felder reichen, um das genau zurueckzurechnen. Danach liegt sie rund und gerade da, und die
// Dartscheibe zum Antippen (board.js) funktioniert ohne Aenderung.
// "fit" ist { turn: Vierteldrehungen im Uhrzeigersinn, pts: die vier Punkte im gedrehten Bild, jeweils 0 bis 1 }.
import { R } from './engine.js';

// Mitte von 20, 6, 3 und 11 am aeusseren Draht, in Millimetern ab der Mitte. Hier zeigt y nach unten, wie auf dem Bildschirm.
export const ANCHORS = [[0, -R.d1], [R.d1, 0], [0, R.d1], [-R.d1, 0]];
export const NUMBERS = [20, 6, 3, 11];

// ---------- Rechnen ----------
// Findet die Abbildung, die vier Punkte auf vier andere legt (3x3, zeilenweise)
export function homography(from, to) {
  const m = [];
  from.forEach(([x, y], i) => { const [u, v] = to[i]; m.push([x, y, 1, 0, 0, 0, -u * x, -u * y, u], [0, 0, 0, x, y, 1, -v * x, -v * y, v]); });
  for (let c = 0; c < 8; c++) {
    let p = c;
    for (let r = c + 1; r < 8; r++) if (Math.abs(m[r][c]) > Math.abs(m[p][c])) p = r;
    [m[c], m[p]] = [m[p], m[c]];
    for (let r = 0; r < 8; r++) if (r !== c) { const f = m[r][c] / m[c][c]; for (let k = c; k < 9; k++) m[r][k] -= f * m[c][k]; }
  }
  return [...m.map((r, i) => r[8] / r[i]), 1];
}
export const project = (h, x, y) => { const w = h[6] * x + h[7] * y + h[8]; return [(h[0] * x + h[1] * y + h[2]) / w, (h[3] * x + h[4] * y + h[5]) / w]; };
const mul = (a, b) => [0, 3, 6].flatMap(r => [0, 1, 2].map(c => a[r] * b[c] + a[r + 1] * b[c + 3] + a[r + 2] * b[c + 6]));
const css = m => `matrix3d(${[m[0], m[3], 0, m[6], m[1], m[4], 0, m[7], 0, 0, 1, 0, m[2], m[5], 0, m[8]].join()})`;

// In Apps auf dem Home-Bildschirm liefert iOS das Bild manchmal um 90 Grad gedreht (WebKit 299591). turn dreht es zurueck.
const upright = (v, turn) => { const w = v.videoWidth, h = v.videoHeight; return [[1, 0, 0, 0, 1, 0, 0, 0, 1], [0, -1, h, 1, 0, 0, 0, 0, 1], [-1, 0, w, 0, -1, h, 0, 0, 1], [0, 1, 0, -1, 0, w, 0, 0, 1]][turn]; };
const size = (v, turn) => turn % 2 ? [v.videoHeight, v.videoWidth] : [v.videoWidth, v.videoHeight];
const inPx = (v, { turn, pts }) => { const [w, h] = size(v, turn); return pts.map(([x, y]) => [x * w, y * h]); };
function put(v, m) { v.style.width = v.videoWidth + 'px'; v.style.height = v.videoHeight + 'px'; v.style.transform = css(m); }

// Ausgangslage: Das Handy liegt quer, also gehoert ein hohes Bild gedreht. Der Kreis ist so gross, dass die ganze Scheibe ins Bild passt.
export const firstTurn = v => v.videoHeight > v.videoWidth ? 3 : 0;
export function firstPoints(v, turn) {
  const [w, h] = size(v, turn), r = .38 * Math.min(w, h);
  return [[.5, .5 - r / h], [.5 + r / w, .5], [.5, .5 + r / h], [.5 - r / w, .5]];
}
// Vier Punkte muessen ein Viereck ohne Knick bilden, im Uhrzeigersinn und nicht zu klein
export function valid(px) {
  return px.every(([x, y], i) => { const [a, b] = px[(i + 1) % 4], [c, d] = px[(i + 2) % 4]; return (a - x) * (d - b) - (b - y) * (c - a) > 900; });
}

// ---------- Bild holen ----------
const WISH = { audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } } };
let stream = null, starting = null, since = 0, now = null; // now: { box, done, video } fuer die Seite, die das Bild gerade zeigt
const live = () => stream?.getVideoTracks()[0]?.readyState === 'live';
const halt = () => { const s = stream; stream = null; s?.getTracks().forEach(t => t.stop()); };
const get = () => starting ||= navigator.mediaDevices.getUserMedia(WISH).then(s => {
  stream = s; since = Date.now();
  // iOS hat die Kamera weggenommen: einmal neu holen, aber nicht endlos
  s.getVideoTracks()[0].addEventListener('ended', () => { if (stream === s && now) Date.now() - since > 3000 ? connect(true) : now.done('fehler'); });
}).finally(() => { starting = null; });

async function connect(again) {
  const me = now;
  if (again) halt();
  if (!live()) {
    try { await get(); } catch (e) { if (now === me) me?.done(e.name === 'NotAllowedError' ? 'verboten' : 'fehler'); return; }
    if (!now) return halt();
    if (now !== me) return;
  }
  // Immer ein neues Element: Ein zweites Bild im selben Element zeichnet iOS 27 zu klein (WebKit 330932)
  const v = document.createElement('video');
  v.muted = v.autoplay = v.playsInline = true;
  v.setAttribute('playsinline', ''); v.setAttribute('muted', '');
  me.video?.remove(); me.video = v; me.box.prepend(v);
  let known = '';
  const tell = () => { const size = `${v.videoWidth}x${v.videoHeight}`; if (now === me && me.video === v && v.videoWidth && size !== known) { known = size; me.done('', v); } };
  v.addEventListener('loadeddata', tell); v.addEventListener('resize', tell);
  v.srcObject = stream;
  v.play().catch(() => {});
}
// Zeigt das Bild in box. done('', video) kommt, sobald es da ist oder sich seine Groesse aendert, sonst done('verboten' oder 'fehler').
export function open(box, done) { now = { box, done, video: null }; connect(); }
export const retry = () => connect(true);
export const close = () => { now = null; }; // Seite weg, Kamera laeuft weiter. So fragt iOS nicht jedes Mal neu.
export const stop = () => { now = null; halt(); };

// Kommt man aus einer anderen App zurueck, bleibt das Bild in iOS manchmal stehen oder schwarz
function black(v) {
  const c = document.createElement('canvas'); c.width = c.height = 8;
  const x = c.getContext('2d'); x.drawImage(v, 0, 0, 8, 8);
  return x.getImageData(0, 0, 8, 8).data.every((n, i) => i % 4 === 3 || n < 6);
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  setTimeout(() => {
    const me = now, v = me?.video, t = v?.currentTime;
    if (!v || document.hidden) return;
    v.play().catch(() => {});
    setTimeout(() => { if (now === me && me.video === v && !document.hidden && (!live() || stream.getVideoTracks()[0].muted || v.currentTime === t || black(v))) connect(true); }, 700);
  }, 600);
});

// ---------- Scheibe im Spiel ----------
// Zieht die Scheibe gerade, sodass sie genau auf der gezeichneten liegt. width ist deren Breite, edge ihr Rand in Millimetern.
export function straighten(v, fit, width, edge) {
  const k = width / (2 * edge);
  put(v, mul(homography(inPx(v, fit), ANCHORS.map(([x, y]) => [(x + edge) * k, (y + edge) * k])), upright(v, fit.turn)));
}
const draw = (c, m, v) => { const x = c.getContext('2d'); x.setTransform(1, 0, 0, 1, 0, 0); x.fillStyle = '#0b0b0b'; x.fillRect(0, 0, c.width, c.height); x.setTransform(m[0], m[3], m[1], m[4], m[2], m[5]); x.drawImage(v, 0, 0); return x; };
// Schaerfe der Lupe: Bildpunkte pro Punkt. Gemessen am Rahmen, denn die Zeichenflaeche selbst ist beim ersten Tipp noch ausgeblendet.
function lensScale(c) { const w = c.parentElement.clientWidth, s = Math.round(w * Math.min(3, devicePixelRatio || 1)); if (c.width !== s) c.width = c.height = s; return s / w; }
// Lupe im Spiel: Umgebung der Stelle x, y (Millimeter, y nach unten), k Punkte pro Millimeter. Auf so kleinem Raum genuegt eine einfache Verzerrung.
export function paint(c, fit, x, y, k) {
  const v = now?.video;
  if (!v?.videoWidth) return false;
  const z = k * lensScale(c), s = c.width, h = homography(ANCHORS, inPx(v, fit));
  const [px, py] = project(h, x, y), [ax, ay] = project(h, x + 1, y), [bx, by] = project(h, x, y + 1);
  const a = ax - px, b = ay - py, c2 = bx - px, d = by - py, det = a * d - b * c2;
  const m = [z * d / det, -z * c2 / det, 0, -z * b / det, z * a / det, 0, 0, 0, 1];
  m[2] = s / 2 - m[0] * px - m[1] * py; m[5] = s / 2 - m[3] * px - m[4] * py;
  draw(c, mul(m, upright(v, fit.turn)), v);
  return true;
}

// ---------- Einpassen ----------
// Die Draehte der Scheibe als Linien im Bild
function wires(h) {
  const p = (r, a) => project(h, r * Math.sin(a), -r * Math.cos(a)).map(n => n.toFixed(1)).join(' ');
  const rings = [R.bull, R.outer, R.t0, R.t1, R.d0, R.d1].map(r => 'M' + Array.from({ length: 72 }, (_, i) => p(r, i * Math.PI / 36)).join('L') + 'Z');
  return rings.join('') + Array.from({ length: 20 }, (_, i) => { const a = (i + .5) * Math.PI / 10; return `M${p(R.outer, a)}L${p(R.d1, a)}`; }).join('');
}
// Punkt anfassen und ziehen verschiebt ihn. Daneben anfassen und ziehen verschiebt alle vier. Gibt die Funktion zum Neuzeichnen zurueck.
export function attachFit(frame, loupe, fit) {
  const svg = frame.querySelector('svg'), dots = [...frame.querySelectorAll('i')], lens = loupe.querySelector('canvas');
  let grab = null;
  const redraw = () => {
    const v = now?.video;
    if (!v?.videoWidth || !fit.pts) return;
    const [w, h] = size(v, fit.turn), px = inPx(v, fit), path = wires(homography(ANCHORS, px));
    frame.style.setProperty('--ar', w / h);
    const b = frame.getBoundingClientRect(), k = frame.clientWidth / w;
    put(v, mul([k, 0, 0, 0, k, 0, 0, 0, 1], upright(v, fit.turn)));
    svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
    svg.querySelectorAll('path').forEach(p => p.setAttribute('d', path));
    dots.forEach((d, i) => { d.style.left = fit.pts[i][0] * 100 + '%'; d.style.top = fit.pts[i][1] * 100 + '%'; });
    loupe.classList.toggle('on', grab?.i >= 0);
    if (!(grab?.i >= 0)) return;
    const sharp = lensScale(lens), s = lens.width, z = 2.6 * k * sharp, [x, y] = px[grab.i];
    const m = [z, 0, s / 2 - z * x, 0, z, s / 2 - z * y, 0, 0, 1], c = draw(lens, mul(m, upright(v, fit.turn)), v);
    c.setTransform(z, 0, 0, z, m[2], m[5]);
    for (const [color, wide] of [['rgba(0,0,0,.6)', 4], ['#7FE3FF', 1.8]]) { c.strokeStyle = color; c.lineWidth = wide * sharp / z; c.stroke(new Path2D(path)); }
    // Lupe zur Bildmitte hin, damit der Finger sie nicht verdeckt
    const lx = b.left + x * k, ly = b.top + y * k, r = loupe.offsetWidth;
    loupe.style.transform = `translate(${lx + (lx > innerWidth / 2 + 4 ? -r : r)}px, ${Math.min(Math.max(ly, r * .56), innerHeight - r * .56)}px)`;
  };
  frame.addEventListener('pointerdown', e => {
    if (grab || !fit.pts || !now?.video?.videoWidth) return;
    e.preventDefault();
    const b = frame.getBoundingClientRect(), x = (e.clientX - b.left) / b.width, y = (e.clientY - b.top) / b.height;
    const far = fit.pts.map(([a, c]) => Math.hypot((a - x) * b.width, (c - y) * b.height)), near = Math.min(...far);
    grab = { id: e.pointerId, x, y, pts: fit.pts, i: near < 56 ? far.indexOf(near) : -1 };
    try { frame.setPointerCapture(e.pointerId); } catch { /* nicht noetig */ }
    redraw();
  });
  frame.addEventListener('pointermove', e => {
    if (e.pointerId !== grab?.id) return;
    const b = frame.getBoundingClientRect(), mine = grab.i < 0 ? grab.pts : [grab.pts[grab.i]];
    const keep = (d, k) => Math.max(-Math.min(...mine.map(p => p[k])), Math.min(1 - Math.max(...mine.map(p => p[k])), d)); // im Bild bleiben
    const dx = keep((e.clientX - b.left) / b.width - grab.x, 0), dy = keep((e.clientY - b.top) / b.height - grab.y, 1);
    const pts = grab.pts.map((p, i) => grab.i < 0 || i === grab.i ? [p[0] + dx, p[1] + dy] : p);
    if (valid(inPx(now.video, { turn: fit.turn, pts }))) fit.pts = pts;
    redraw();
  });
  for (const t of ['pointerup', 'pointercancel']) frame.addEventListener(t, e => { if (e.pointerId === grab?.id) { grab = null; redraw(); } });
  return redraw;
}

// ---------- Bilder fuer die Erkennung ----------
export const toMatrix = fit => homography(ANCHORS, inPx(now.video, fit)); // Scheibe (Millimeter, y nach unten) ins aufrechte Bild
export const toPoints = (h, img) => ANCHORS.map(([x, y]) => { const [a, b] = project(h, x, y); return [a / img.width, b / img.height]; });
const sheets = {};
function pixels(name, w, h, m) {
  const v = now?.video;
  if (!v?.videoWidth || v.readyState < 2) return null;
  const c = sheets[name] ||= document.createElement('canvas');
  c.getContext('2d', { willReadFrequently: true });
  if (c.width !== w) c.width = w; if (c.height !== h) c.height = h;
  return draw(c, m, v).getImageData(0, 0, w, h);
}
// Das ganze Bild, aufrecht
export function grab(turn) { const v = now?.video; return v?.videoWidth ? pixels('big', ...size(v, turn), upright(v, turn)) : null; }
// Klein und nur rund um die Scheibe, zum schnellen Vergleichen
export function peek(fit) {
  const v = now?.video;
  if (!v?.videoWidth) return null;
  const [w, h] = size(v, fit.turn), m = toMatrix(fit), p = Array.from({ length: 24 }, (_, i) => project(m, 235 * Math.sin(i * Math.PI / 12), 235 * Math.cos(i * Math.PI / 12)));
  const x0 = Math.max(0, Math.min(...p.map(q => q[0]))), x1 = Math.min(w, Math.max(...p.map(q => q[0]))), y0 = Math.max(0, Math.min(...p.map(q => q[1]))), y1 = Math.min(h, Math.max(...p.map(q => q[1])));
  const k = 160 / Math.max(x1 - x0, y1 - y0);
  return pixels('small', Math.round((x1 - x0) * k), Math.round((y1 - y0) * k), mul([k, 0, -x0 * k, 0, k, -y0 * k, 0, 0, 1], upright(v, fit.turn)));
}

// Das zuletzt untersuchte Bild als Foto
export const still = () => new Promise(r => sheets.big.toBlob(r, 'image/jpeg', .85));

// ---------- Testfotos ----------
// Zum Einstellen der Pfeil-Erkennung. Genau das Bild, das die App sieht. Es bleibt im Arbeitsspeicher, bis man es selbst weitergibt.
export async function photo(turn, name) {
  const v = now?.video, c = document.createElement('canvas');
  if (!v?.videoWidth) return null;
  [c.width, c.height] = size(v, turn);
  draw(c, upright(v, turn), v);
  const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', .9));
  return blob && new File([blob], name, { type: 'image/jpeg' });
}
