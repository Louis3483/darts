// Erkennt die Dartscheibe und neue Pfeile im Kamerabild. Rechnet nur mit Bildpunkten und kennt keinen Bildschirm.
//
// Ueberall gilt: h ist die Abbildung von der Scheibe (Millimeter ab der Mitte, y nach unten) ins Bild (Bildpunkte).
import { R, fieldAt } from './engine.js';
import { project } from './camera.js';

const mul = (a, b) => [0, 3, 6].flatMap(r => [0, 1, 2].map(c => a[r] * b[c] + a[r + 1] * b[c + 3] + a[r + 2] * b[c + 6]));
const median = a => { const s = Float64Array.from(a).sort(); return s.length ? s[s.length >> 1] : 0; };

// Loest A x = b fuer kleine Gleichungssysteme
function solve(A, b) {
  const n = b.length, m = A.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(m[r][c]) > Math.abs(m[p][c])) p = r;
    if (Math.abs(m[p][c]) < 1e-12) return null;
    [m[c], m[p]] = [m[p], m[c]];
    for (let r = 0; r < n; r++) if (r !== c) { const f = m[r][c] / m[c][c]; for (let k = c; k <= n; k++) m[r][k] -= f * m[c][k]; }
  }
  return m.map((r, i) => r[n] / r[i]);
}
// Kleinste Quadrate: rows = [[Koeffizienten], Ziel, Gewicht]
function fitRows(rows, n) {
  const A = Array.from({ length: n }, () => new Array(n).fill(0)), b = new Array(n).fill(0);
  for (const [r, t, w] of rows) for (let i = 0; i < n; i++) { b[i] += w * r[i] * t; for (let k = 0; k < n; k++) A[i][k] += w * r[i] * r[k]; }
  for (let i = 0; i < n; i++) A[i][i] += 1e-9;
  return solve(A, b);
}

// Wie rot (positiv) oder gruen (negativ) ist das Bild an dieser Stelle? Creme, Schwarz und Holz liegen nahe 0.
function tint({ data: d, width: w, height: h }, x, y) {
  x -= .5; y -= .5; // die Farbe gilt fuer die Mitte eines Bildpunkts
  const a = Math.floor(x), b = Math.floor(y);
  if (a < 0 || b < 0 || a >= w - 1 || b >= h - 1) return 0;
  const u = x - a, v = y - b, i = (b * w + a) * 4, j = i + w * 4, p = (1 - u) * (1 - v), q = u * (1 - v), s = (1 - u) * v, t = u * v;
  const r = d[i] * p + d[i + 4] * q + d[j] * s + d[j + 4] * t, g = d[i + 1] * p + d[i + 5] * q + d[j + 1] * s + d[j + 5] * t, l = d[i + 2] * p + d[i + 6] * q + d[j + 2] * s + d[j + 6] * t;
  return (r - g) / (r + g + l + 30);
}
const RED = .24, GREEN = -.1;

// ---------- Scheibe finden ----------
// Der aeussere Ring aus roten und gruenen Feldern ist unverwechselbar. Erst grob als Oval, dann genau ueber alle Feldgrenzen.
export function findBoard(img) {
  const { width: w, height: h } = img, xs = [], ys = [];
  for (let y = 2; y < h - 2; y += 4) for (let x = 2; x < w - 2; x += 4) if (tint(img, x, y) < GREEN) { xs.push(x); ys.push(y); }
  if (xs.length < 60) return null;
  let cx = median(xs), cy = median(ys), far = 0;
  for (let k = 0; k < 3; k++) {
    const d = xs.map((x, i) => Math.hypot(x - cx, ys[i] - cy));
    far = median(d) * 2.1;
    const near = d.map((v, i) => v < far ? i : -1).filter(i => i >= 0);
    cx = median(near.map(i => xs[i])); cy = median(near.map(i => ys[i]));
  }
  // aeusserster roter oder gruener Punkt in jeder Richtung
  const rim = [];
  for (let a = 0; a < 180; a++) {
    const dx = Math.cos(a * Math.PI / 90), dy = Math.sin(a * Math.PI / 90);
    for (let r = far; r > far * .25; r--) { const hit = q => { const t = tint(img, cx + dx * q, cy + dy * q); return t > RED || t < GREEN; }; if (hit(r) && hit(r - 1.5) && hit(r - 3)) { rim.push([dx * r / far, dy * r / far]); break; } }
  }
  if (rim.length < 60) return null;
  let c = null, use = rim;
  for (let k = 0; k < 8; k++) {
    c = fitRows(use.map(([x, y]) => [[x * x, x * y, y * y, x, y], 1, 1]), 5);
    if (!c) return null;
    const err = rim.map(([x, y]) => Math.abs(c[0] * x * x + c[1] * x * y + c[2] * y * y + c[3] * x + c[4] * y - 1)), lim = Math.max(.02, 2.5 * median(err));
    use = rim.filter((_, i) => err[i] < lim);
    if (use.length < 40) return null;
  }
  const [a, b2, d, e, f] = [c[0], c[1] / 2, c[2], c[3], c[4]], det = a * d - b2 * b2;
  if (det <= 0 || a <= 0) return null;
  const mx = (-d * e + b2 * f) / (2 * det), my = (b2 * e - a * f) / (2 * det), k = 1 + a * mx * mx + 2 * b2 * mx * my + d * my * my;
  // Wurzel aus der Umkehrung: macht aus dem Kreis das Oval, ohne es zu verdrehen
  const p = d / det * k, q = -b2 / det * k, s = a / det * k, root = Math.sqrt(p * s - q * q), t = Math.sqrt(p + s + 2 * root);
  const oval = [(p + root) / t * far, q / t * far, cx + mx * far, q / t * far, (s + root) / t * far, cy + my * far, 0, 0, 1];
  // Schraeg gesehen liegt die Mitte der Scheibe nicht in der Mitte des Ovals. Verschiebung und Drehung durchprobieren, bis die Farben passen.
  let best = null;
  for (let vx = -.32; vx <= .33; vx += .04) for (let vy = -.32; vy <= .33; vy += .04) {
    const v2 = vx * vx + vy * vy, g = Math.sqrt(Math.max(.01, 1 - v2)), e2 = v2 < 1e-9 ? 0 : (1 - g) / v2;
    if (v2 > .11) continue;
    const shift = mul(oval, [g + e2 * vx * vx, e2 * vx * vy, vx, e2 * vx * vy, g + e2 * vy * vy, vy, vx, vy, 1]);
    for (let turn = -16; turn <= 16; turn += 2) {
      const u = Math.cos(turn * Math.PI / 180) / R.d1, v = Math.sin(turn * Math.PI / 180) / R.d1, H = mul(shift, [u, -v, 0, v, u, 0, 0, 0, 1]), hit = match(img, H) - Math.abs(turn) * .002;
      if (!best || hit > best.hit) best = { hit, H };
    }
  }
  const fine = refine(img, best.H, 12);
  return fine && fine.good > .55 && fine.off < 1.6 ? fine : null;
}
const sign = i => i % 2 ? -1 : 1; // 20, 18, 13 ... haben rote Double und Triple, 1, 4, 6 ... gruene
const at = (r, a) => [r * Math.sin(a), -r * Math.cos(a)];
// Wie gut passen die Farben der beiden Ringe? 1 ist perfekt.
export function match(img, h) {
  let hit = 0, all = 0;
  for (let i = 0; i < 20; i++) for (const r of [103, 166]) for (const o of [-5, 0, 5]) { const t = tint(img, ...project(h, ...at(r, (i * 18 + o) * Math.PI / 180))); all++; if (sign(i) > 0 ? t > RED : t < GREEN) hit++; }
  return hit / all;
}

// Misst an allen Feldgrenzen der beiden Ringe, wie weit sie von der erwarteten Stelle weg sind
function features(img, h, span, push) {
  for (const ring of [103, 166]) for (let i = 0; i < 20; i++) {
    for (const o of [-6, -3, 0, 3, 6]) { // Mitte des farbigen Rings suchen
      const a = (i * 18 + o) * Math.PI / 180, [nx, ny] = at(1, a);
      let sum = 0, m = 0;
      for (let r = -span - 4; r <= span + 4; r += .5) { const t = tint(img, ...project(h, nx * (ring + r), ny * (ring + r))), v = sign(i) > 0 ? t - .16 : -t - .06; if (v > 0) { sum += Math.min(v, .2); m += Math.min(v, .2) * r; } }
      if (sum > .6) push(nx * ring, ny * ring, nx, ny, m / sum);
    }
    const a = (i * 18 + 9) * Math.PI / 180, [px, py] = at(ring, a), tx = Math.cos(a), ty = Math.sin(a), v = [], s = Math.min(span, ring * .14); // Grenze zum naechsten Feld suchen
    for (let t = -s; t <= s; t += .5) { const c = tint(img, ...project(h, px + tx * t, py + ty * t)); v.push(sign(i) * (c > 0 ? Math.min(c, .3) : Math.max(c * 1.6, -.3))); }
    let sum = v.reduce((x, y) => x - y, 0), top = sum, best = -.5;
    v.forEach((x, n) => { sum += 2 * x; if (sum > top) { top = sum; best = n + .5; } });
    if (top > v.length * .12 && best > 1 && best < v.length - 2) push(px, py, tx, ty, best * .5 - s);
  }
}
// Ausreisser abwerten. Gibt die mittlere Abweichung und den Anteil brauchbarer Stellen zurueck.
function weigh(rows, q, least) {
  const err = rows.map(([r, t]) => Math.abs(r.reduce((x, y, n) => x + y * q[n], 0) - t)), lim = Math.max(least, 3 * median(err));
  rows.forEach((r, n) => { r[2] = err[n] < lim ? (1 - (err[n] / lim) ** 2) ** 2 : 0; });
  return [median(err), rows.filter(r => r[2] > 0).length / 240];
}

// Schiebt eine ungefaehre Lage genau zurecht. win: so weit (in Millimetern) darf sie anfangs danebenliegen.
export function refine(img, h, win = 8) {
  let off = 99, used = 0;
  for (let k = 0; k < 9; k++) {
    const rows = [], span = Math.max(5, win * .72 ** k);
    const push = (x, y, nx, ny, delta) => { const X = x / 170, Y = y / 170, n = nx * X + ny * Y; rows.push([[nx, ny, nx * X, nx * Y, ny * X, ny * Y, -X * n, -Y * n], delta, 1]); };
    features(img, h, span, push);
    if (rows.length < 60) return null;
    let q = null;
    for (let pass = 0; pass < 4; pass++) {
      q = fitRows(rows, 8);
      if (!q) return null;
      [off, used] = weigh(rows, q, .6);
    }
    h = mul(h, [1 + q[2] / 170, q[3] / 170, q[0], q[4] / 170, 1 + q[5] / 170, q[1], q[6] / 28900, q[7] / 28900, 1]);
    h = h.map(v => v / h[8]);
  }
  return { h, off, used, good: match(img, h) }; // off: mittlere Abweichung in Millimetern
}

// Jede Scheibe ist etwas anders: Misst an der leeren Scheibe, bei welchen Radien die Drahtringe wirklich liegen (Bull, Single Bull, Triple, Double).
export function rings(img, h) {
  const { data: d, width: w, height: H } = img;
  const mean = (r, f) => { let s = 0; for (let i = 0; i < 20; i++) for (const o of [-6, -3, 0, 3, 6]) s += f(...project(h, ...at(r, (i * 18 + o) * Math.PI / 180))); return s / 100; };
  const light = (x, y) => { const X = Math.round(x - .5), Y = Math.round(y - .5), i = (Y * w + X) * 4; return X < 0 || Y < 0 || X >= w || Y >= H ? 0 : d[i] + d[i + 1] + d[i + 2]; };
  const wire = (from, to, usual) => { // hellste Stelle in diesem Bereich
    const v = []; for (let r = from; r <= to; r += .25) v.push(mean(r, light));
    const top = Math.max(...v), i = v.indexOf(top);
    return i > 1 && i < v.length - 2 && top > median(v) * 1.2 ? from + i * .25 : usual;
  };
  let bull = R.bull;
  for (let r = 4; r < 11; r += .25) if (mean(r, (x, y) => tint(img, x, y)) < .03) { bull = Math.min(8, Math.max(5.5, r)); break; } // hier wird aus Rot Gruen
  return [bull, wire(13, 20, R.outer), wire(94, 101, R.t0), wire(104, 111, R.t1), wire(157.5, 164.5, R.d0), wire(168, 175, R.d1)];
}
const USUAL = [R.bull, R.outer, R.t0, R.t1, R.d0, R.d1];
// In welchem Feld steckt die Spitze p? own sind die gemessenen Ringe dieser Scheibe.
export function fieldOf(p, own = USUAL) {
  const r = Math.hypot(p.x, p.y), a = [0, ...own, 230], b = [0, ...USUAL, 230];
  let i = 0; while (i < 6 && r > a[i + 1]) i++;
  const k = r ? (b[i] + (r - a[i]) / (a[i + 1] - a[i]) * (b[i + 1] - b[i])) / r : 1;
  return fieldAt(p.x * k, -p.y * k);
}

// ---------- Nachfuehren ----------
// Das Handy wackelt beim Antippen ein wenig. Gesucht ist nur, wie sich das ganze Bild verschoben und gedreht hat (3 Werte),
// das bleibt auch dann genau, wenn Pfeile oder Haende Teile der Scheibe verdecken.
export function follow(img, h, win = 9) {
  const cx = img.width / 2, cy = img.height / 2;
  let off = 99, used = 0;
  for (let k = 0; k < 5; k++) {
    const rows = [], span = Math.max(4, win * .6 ** k);
    const push = (x, y, nx, ny, delta) => {
      const [px, py] = project(h, x, y), [ax, ay] = project(h, x + 1, y), [bx, by] = project(h, x, y + 1);
      const a = ax - px, b = bx - px, c = ay - py, d = by - py, det = a * d - b * c, u = (nx * d - ny * c) / det, v = (ny * a - nx * b) / det;
      rows.push([[u, v, (v * (px - cx) - u * (py - cy)) / 500], delta, 1]);
    };
    features(img, h, span, push);
    if (rows.length < 60) return null;
    let q = null;
    for (let pass = 0; pass < 4; pass++) { q = fitRows(rows, 3); if (!q) return null; [off, used] = weigh(rows, q, .5); }
    const t = q[2] / 500, m = [1, -t, q[0] + t * cy, t, 1, q[1] - t * cx, 0, 0, 1];
    h = mul(m, h); h = h.map(v => v / h[8]);
  }
  return { h, off, used, good: match(img, h) };
}

// Zieht die Scheibe gerade: Quadrat von -half bis half Millimeter, px Bildpunkte pro Millimeter. Drei Farben hintereinander.
export function flatten(img, h, half = 262, px = 2) {
  const n = Math.round(2 * half * px), out = new Uint8ClampedArray(n * n * 3), { data: d, width: w, height: H } = img;
  for (let y = 0, o = 0; y < n; y++) {
    const my = (y + .5) / px - half;
    for (let x = 0; x < n; x++, o += 3) {
      const mx = (x + .5) / px - half, q = h[6] * mx + h[7] * my + h[8], u = (h[0] * mx + h[1] * my + h[2]) / q - .5, v = (h[3] * mx + h[4] * my + h[5]) / q - .5, a = Math.floor(u), b = Math.floor(v);
      if (a < 0 || b < 0 || a >= w - 1 || b >= H - 1) continue;
      const s = u - a, t = v - b, i = (b * w + a) * 4, j = i + w * 4, p1 = (1 - s) * (1 - t), p2 = s * (1 - t), p3 = (1 - s) * t, p4 = s * t;
      for (let c = 0; c < 3; c++) out[o + c] = d[i + c] * p1 + d[i + 4 + c] * p2 + d[j + c] * p3 + d[j + 4 + c] * p4;
    }
  }
  return { n, half, px, data: out };
}

// ---------- Pfeile finden ----------
// Wo steht die Kamera? Punkt auf der Scheibe (Millimeter), der ihr genau gegenueberliegt. Alles, was von der Scheibe absteht,
// kippt im geraden Bild von diesem Punkt weg. So weiss man, an welchem Ende des Pfeils die Spitze ist.
export function foot(h, w, H) {
  const f = 1400 * w / 1920, c = k => [(h[k] - w / 2 * h[6 + k]) / f, (h[3 + k] - H / 2 * h[6 + k]) / f, h[6 + k]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const r1 = c(0), r2 = c(1), t = c(2), s = 2 / (dot(r1, r1) + dot(r2, r2));
  const r3 = [r1[1] * r2[2] - r1[2] * r2[1], r1[2] * r2[0] - r1[0] * r2[2], r1[0] * r2[1] - r1[1] * r2[0]];
  return { x: -dot(r1, t) * s, y: -dot(r2, t) * s, z: Math.abs(dot(r3, t)) * s ** 1.5 };
}

const LONG = 140;
const HIGH = 24; // so stark muss sich eine Farbe (0 bis 255) aendern. Direkt am Ende des Pfeils reicht weniger, je nachdem wie stark das Bild rauscht.

// Vergleicht zwei gerade gezogene Bilder. Ergebnis pro Bildpunkt: Staerke des Unterschieds, Schatten zaehlen als negativ.
export function compare(old, neu) {
  const { n, half, px, data: b } = neu, a = old.data, gain = [0, 1, 2].map(c => {
    const q = [];
    for (let i = c; i < b.length; i += 3 * 211) if (a[i] > 40 && b[i] > 25 && a[i] < 240) q.push(a[i] / b[i]);
    return q.length > 50 ? median(q) : 1;
  });
  const d = new Int16Array(n * n), near = [1, -1, n, -n, n + 1, n - 1, 1 - n, -n - 1, 2, -2, 2 * n, -2 * n].map(v => v * 3), rr = (half * px - 3) ** 2;
  let r, g, l;
  const off = j => Math.max(Math.abs(r - a[j]), Math.abs(g - a[j + 1]), Math.abs(l - a[j + 2]));
  const strength = (i, lim) => { // kleine Verschiebungen verzeihen, sonst leuchten alle Draehte
    r = b[i] * gain[0]; g = b[i + 1] * gain[1]; l = b[i + 2] * gain[2];
    let v = off(i);
    for (let k = 0; k < near.length && v >= lim; k++) { const w = off(i + near[k]); if (w < v) v = w; }
    return v;
  };
  const probe = [];
  for (let y = 9; y < n - 9; y += 7) for (let x = 9; x < n - 9; x += 7) if ((x - n / 2) ** 2 + (y - n / 2) ** 2 < rr) probe.push(strength((y * n + x) * 3, 0));
  const low = Math.max(13, Math.min(HIGH, probe.sort((p, q) => p - q)[Math.floor(probe.length * .9)] * 1.6));
  for (let y = 3; y < n - 3; y++) for (let x = 3; x < n - 3; x++) {
    if ((x - n / 2) ** 2 + (y - n / 2) ** 2 > rr) continue;
    const i = (y * n + x) * 3;
    if (!a[i] && !a[i + 1] && !a[i + 2] || !b[i] && !b[i + 1] && !b[i + 2]) continue; // ausserhalb des Kamerabilds
    const v = strength(i, low);
    if (v < low) continue;
    const s1 = r + g + l, s0 = a[i] + a[i + 1] + a[i + 2], k = s1 / s0;
    const same = Math.abs(r / s1 - a[i] / s0) + Math.abs(g / s1 - a[i + 1] / s0) + Math.abs(l / s1 - a[i + 2] / s0);
    d[y * n + x] = k > .3 && k < .92 && same < .075 ? -v : v;
  }
  return { n, half, px, d, low };
}

// Rechnet anderes Licht heraus, zum Beispiel eine Lampe von der Seite: Das neue Bild bekommt die Helligkeit und Farbe des alten.
// Licht aendert sich ueber die Scheibe hinweg nur langsam, Pfeile dagegen sind kleine Flecken und fallen beim Ausgleichen heraus.
// Im Ergebnis ist nur die Flaeche innerhalb des aeusseren Drahts. Sie ist eben und sieht darum auch von einem anderen Standort gleich aus.
export function relight(old, neu) {
  const { n, half, px, data: b } = neu, a = old.data, out = new Uint8ClampedArray(b.length), T = 16, rows = [[], [], []];
  const terms = (x, y) => [1, x, y, x * x, x * y, y * y], place = v => ((v + T / 2) / px - half) / R.d1;
  for (let Y = 0; Y + T <= n; Y += T) for (let X = 0; X + T <= n; X += T) {
    const x = place(X), y = place(Y);
    if (x * x + y * y > .96) continue;
    const s = [0, 0, 0], t = [0, 0, 0];
    for (let v = 1; v < T; v += 2) for (let u = 1; u < T; u += 2) { const i = ((Y + v) * n + X + u) * 3; for (let c = 0; c < 3; c++) { s[c] += a[i + c]; t[c] += b[i + c]; } }
    if (!(s[0] + s[1] + s[2]) || !(t[0] + t[1] + t[2])) continue; // ausserhalb des Kamerabilds
    const w = terms(x, y);
    for (let c = 0; c < 3; c++) { const o = s[c] / 16320, m = t[c] / 16320; if (m < .97) rows[c].push([[...w.map(k => k * o), ...w], m, 1]); } // 64 Bildpunkte mal 255
  }
  const light = rows.map(r => {
    let q = null;
    for (let pass = 0; pass < 9 && r.length > 200; pass++) {
      q = fitRows(r, 12);
      if (!q) return null;
      const e = r.map(([k, m]) => Math.abs(k.reduce((v, w, i) => v + w * q[i], 0) - m)), l = Math.max(.015, 2.5 * median(e));
      r.forEach((k, i) => { k[2] = e[i] < l ? (1 - (e[i] / l) ** 2) ** 2 : 0; });
    }
    return q;
  });
  if (light.some(q => !q)) return null;
  const S = 8, edge = ((R.d1 + 2) * px) ** 2, mid = n / 2;
  for (let Y = 0; Y < n; Y += S) for (let X = 0; X < n; X += S) {
    if ((X + S / 2 - mid) ** 2 + (Y + S / 2 - mid) ** 2 > edge + 4000) continue;
    const w = terms(((X + S / 2) / px - half) / R.d1, ((Y + S / 2) / px - half) / R.d1), gain = light.map(q => Math.max(.15, w.reduce((v, k, i) => v + k * q[i], 0))), plus = light.map(q => 255 * w.reduce((v, k, i) => v + k * q[i + 6], 0));
    for (let y = Y; y < Y + S && y < n; y++) for (let x = X; x < X + S && x < n; x++) {
      const i = (y * n + x) * 3;
      if ((x - mid) ** 2 + (y - mid) ** 2 > edge || !b[i] && !b[i + 1] && !b[i + 2]) continue;
      for (let c = 0; c < 3; c++) out[i + c] = Math.max(1, (b[i + c] - plus[c]) / gain[c]);
    }
  }
  return { n, half, px, data: out };
}

// Wie viel von der Scheibe ist in now zu sehen, 0 bis 1? Draehte und Feldgrenzen bleiben bei jedem Licht erkennbar, vor einem Menschen dagegen nicht.
export function visible(empty, now) {
  const { n, px, data: D } = empty, N = now.data, T = 12, A = T * T, rr = (R.d1 * px) ** 2; let all = 0, seen = 0;
  for (let Y = T; Y + 2 * T <= n; Y += T) for (let X = T + (Y / T & 1) * T; X + 2 * T <= n; X += 2 * T) {
    if ((X + T / 2 - n / 2) ** 2 + (Y + T / 2 - n / 2) ** 2 > rr) continue;
    let best = 0, flat = false;
    for (let dy = -2; dy <= 2 && !flat; dy++) for (let dx = -2; dx <= 2; dx++) {
      let a = 0, b = 0, aa = 0, bb = 0, ab = 0;
      for (let y = Y; y < Y + T; y++) for (let x = X; x < X + T; x++) { const k = D[((y + dy) * n + x + dx) * 3 + 1], m = N[(y * n + x) * 3 + 1]; a += k; b += m; aa += k * k; bb += m * m; ab += k * m; }
      aa -= a * a / A; bb -= b * b / A; ab -= a * b / A;
      if (aa < 400 * A) { flat = true; break; } // hier ist nichts, woran man die Scheibe erkennt
      if (ab > 0 && bb > 0) best = Math.max(best, ab * ab / aa / bb);
    }
    if (flat) continue;
    all++; if (best > .5) seen++;
  }
  return all ? seen / all : 0;
}

// Wie viel von den Pfeilen aus dem Bild full ist in now wieder verschwunden? 0: alle stecken noch, 1: die Scheibe ist leer, null: in full war kein Pfeil.
// Geschaut wird nur dort, wo in full Pfeile sind, und nur auf das Muster in kleinen Kaestchen. Helligkeit und Farbe sind egal, darum stoert auch ein harter Schatten nicht.
export function pulled(empty, full, now) {
  const { n } = empty, T = 12; let diff = compare(empty, full), all = 0, gone = 0;
  const lit = changed(diff) > 10000 && relight(empty, full); if (lit) diff = compare(empty, lit); // so viel sind nie nur Pfeile: Schon waehrend der Aufnahme war das Licht anders
  const { d } = diff;
  if (visible(empty, now) < .8) return 0; // es steht noch jemand davor
  const miss = (pic, N, X, Y) => { // Was bleibt pro Bildpunkt uebrig, wenn das Kaestchen aus pic so hell gemacht wird wie in N? Kleine Verschiebungen sind erlaubt.
    const D = pic.data; let best = Infinity;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
      let sum = 0;
      for (let c = 0; c < 3; c++) {
        let a = 0, b = 0, aa = 0, bb = 0, ab = 0;
        for (let y = Y; y < Y + T; y++) for (let x = X; x < X + T; x++) { const k = D[((y + dy) * n + x + dx) * 3 + c], m = N[(y * n + x) * 3 + c]; a += k; b += m; aa += k * k; bb += m * m; ab += k * m; }
        if (!b) return NaN; // ausserhalb des Kamerabilds
        const A = T * T; aa -= a * a / A; bb -= b * b / A; ab -= a * b / A;
        const g = Math.max(.4, Math.min(1.6, aa ? ab / aa : 1)); sum += bb - 2 * g * ab + g * g * aa;
      }
      if (sum < best) best = sum;
    }
    return best / T / T;
  };
  for (let Y = T; Y + 2 * T <= n; Y += T) for (let X = T; X + 2 * T <= n; X += T) {
    let m = 0; for (let y = Y; y < Y + T; y++) for (let x = X; x < X + T; x++) if (d[y * n + x] >= HIGH) m++;
    if (m < .35 * T * T || !(miss(empty, full.data, X, Y) > 250)) continue; // nur anders beleuchtet: kein Pfeil
    const e = miss(empty, now.data, X, Y), f = miss(full, now.data, X, Y);
    if (!(e >= 0 && f >= 0)) continue;
    all++; if (e < f) gone++;
  }
  return all > 7 ? gone / all : null;
}
// Hilfen fuer den Unterschied: Flaeche in Quadratmillimetern, einen Pfeil herausnehmen
export function changed({ d, px }) { let n = 0; for (let i = 0; i < d.length; i++) if (d[i] >= HIGH) n++; return n / px / px; }

// Liegt der Bildpunkt i auf dem Pfeil p?
const inside = ({ n, half, px }, p, i) => { const x = (i % n + .5) / px - half - p.x, y = ((i / n | 0) + .5) / px - half - p.y, s = x * p.ux + y * p.uy, t = Math.abs(y * p.ux - x * p.uy); return s < 12 && s > -190 && t < (s < -45 ? 32 : 10); };
export function remove(diff, p) { const { d } = diff; for (let i = 0; i < d.length; i++) if (d[i] && inside(diff, p, i)) d[i] = 0; }

// Alle Pfeile in einem Unterschied. Nach dem ersten bleiben oft Reste von Federn und Schatten uebrig: Die sind viel kleiner und haben keinen klaren Schaft.
export function darts(diff, ft, most) {
  const a = { ...diff, d: diff.d.slice() }, v = [];
  for (let k = 0; k < most + 2 && v.length < most; k++) {
    const p = findDart(a, ft);
    if (!p) break;
    remove(a, p);
    if (v.length ? p.thin >= 26 && p.area > .3 * v[0].area : p.thin >= 22 && p.area > 300) v.push(p);
  }
  return v;
}

// Was ist seit ref neu dazugekommen? d: compare(ref, now), known: Pfeile, die schon stecken.
// Ein Pfeil, der nach dem Treffer noch absackt, sieht an der neuen Stelle aus wie ein zweiter. Verraeterisch ist, dass an seiner alten Stelle
// wieder die leere Scheibe zu sehen ist. Dann wird noch einmal von vorn gezaehlt und geschaut, welcher Pfeil wirklich dazugekommen ist.
export function news(d, ref, empty, now, ft, known, most) {
  if (ref === empty || !empty) return { found: darts(d, ft, most), known, free: 0 };
  const e = now.e ||= compare(empty, now), o = ref.e ||= compare(empty, ref);
  let free = 0;
  for (let i = 0; i < d.d.length; i++) if (o.d[i] && !e.d[i]) { d.d[i] = 0; if (o.d[i] >= HIGH) free++; } // hier steckte vorher etwas, jetzt ist es wieder leer
  free /= d.px * d.px;
  let found = darts(d, ft, most);
  if (!known.length || free < 60 && (!found.length || free < .15 * found[0].area)) return { found, known, free };
  const rest = darts(e, ft, known.length + most), stay = [];
  const take = (q, test) => { const i = rest.map((p, n) => [test(p, q), n]).sort((a, b) => a[0] - b[0])[0]; if (!i || i[0] > 15) return false; const p = rest.splice(i[1], 1)[0]; stay.push({ ...p, x: q.x, y: q.y }); return true; };
  // Manchmal ist nur der hintere Teil zu sehen, dann liegt die andere Spitze genau in der Verlaengerung
  const line = (p, q) => { const x = q.x - p.x, y = q.y - p.y; return Math.abs(x * p.ux + y * p.uy) < 75 ? 1.8 * Math.abs(y * p.ux - x * p.uy) : 99; };
  for (const q of known.filter(q => !take(q, (p, q) => Math.hypot(p.x - q.x, p.y - q.y)))) take(q, line);
  const fresh = rest.filter(p => { let n = 0; for (let i = 0; i < d.d.length; i++) if (d.d[i] >= HIGH && inside(d, p, i)) n++; return n / d.px / d.px > .35 * p.area; });
  found = fresh.slice(0, most).map(p => found.find(q => line(p, q) < 15) || p); // im Vergleich mit dem letzten Stand ist die Spitze am genauesten
  return { found, known: stay, free };
}

// Sucht im Unterschied einen Pfeil. Gibt die Spitze in Millimetern zurueck (y nach unten) oder null.
// Die Kante der Scheibe steht von der Wand ab und wandert, wenn sich das Handy bewegt. Darum zaehlt nur, was in der Scheibe steckt.
export function findDart(diff, ft) {
  for (let k = 0; k < 3; k++) { const p = seek(diff, ft); if (!p || Math.hypot(p.x, p.y) < 205) return p; remove(diff, p); }
  return null;
}
function seek(diff, ft) {
  const { n, half, px, d, low } = diff, mm = v => (v + .5) / px - half;
  // zusammenhaengende Flecken, Luecken bis 2 Millimeter werden ueberbrueckt
  const g = 4, m = Math.ceil(n / g), cell = new Float32Array(m * m), mark = new Int32Array(m * m);
  for (let i = 0; i < d.length; i++) if (d[i] >= HIGH) cell[((i / n | 0) / g | 0) * m + ((i % n) / g | 0)]++;
  let big = null;
  for (let s = 0, id = 0; s < m * m; s++) {
    if (mark[s] || cell[s] < 5) continue;
    const todo = [s]; let area = 0, sx = 0, sy = 0; mark[s] = ++id;
    while (todo.length) {
      const c = todo.pop(), X = c % m, Y = c / m | 0; area += cell[c]; sx += cell[c] * (X + .5); sy += cell[c] * (Y + .5);
      for (let y = Math.max(0, Y - 1); y <= Math.min(m - 1, Y + 1); y++) for (let x = Math.max(0, X - 1); x <= Math.min(m - 1, X + 1); x++) { const q = y * m + x; if (!mark[q] && cell[q] >= 4) { mark[q] = id; todo.push(q); } }
    }
    if (!big || area > big.area) big = { area, x: sx / area * g / px - half, y: sy / area * g / px - half };
  }
  if (!big || big.area / px / px < 150) return null; // kleiner sind nur Reste von Draehten
  // Wie viel hat sich an der Stelle s laengs und t quer zur Achse veraendert?
  let cx = big.x, cy = big.y, ux = 1, uy = 0, lim = HIGH;
  const on = (s, t) => { const X = Math.round((cx + ux * s - uy * t + half) * px - .5), Y = Math.round((cy + uy * s + ux * t + half) * px - .5); return X >= 0 && Y >= 0 && X < n && Y < n && Math.abs(d[Y * n + X]) >= lim ? 1 : 0; };
  const inner = s => (on(s, -1.5) + on(s, -.75) + on(s, 0) + on(s, .75) + on(s, 1.5)) / 5;
  const outer = s => (on(s, -8) + on(s, -6.5) + on(s, -5) + on(s, 5) + on(s, 6.5) + on(s, 8)) / 6;
  // Der Schaft ist schmal und zeigt ungefaehr zur Kamera hin. Beste Richtung durch den Fleck suchen.
  const dx = ft.x - cx, dy = ft.y - cy, base = Math.atan2(dy, dx), wide = Math.max(.6, Math.atan2(50, 130 * Math.hypot(dx, dy) / ft.z));
  let best = { v: 0 };
  for (let a = base - wide; a <= base + wide; a += .0175) for (let o = -12; o <= 12; o++) {
    ux = Math.cos(a); uy = Math.sin(a); cx = big.x - uy * o; cy = big.y + ux * o;
    let v = 0, gap = 0;
    for (let s = -20; s < 170 && gap < 12; s++) { const w = inner(s) * (1 - outer(s)); v += w; gap = w > .3 || s < 25 ? 0 : gap + 1; }
    if (v > best.v) best = { v, a, o };
  }
  if (best.v < 18) return null;
  ux = Math.cos(best.a); uy = Math.sin(best.a); cx = big.x - uy * best.o; cy = big.y + ux * best.o;
  // Ein Pfeil steht etwa LONG Millimeter von der Scheibe ab. Damit ist klar, wie weit seine Spitze mindestens von der Mitte des Flecks weg sein muss.
  // Davor duerfen Luecken sein: Stellen, an denen der Pfeil dieselbe Farbe hat wie die Scheibe dahinter.
  const least = s => .5 * Math.hypot(cx + ux * s - ft.x, cy + uy * s - ft.y) * LONG / (ft.z - LONG);
  const run = () => { // von der Mitte des Schafts bis zu seinem Ende laufen. Duenne Striche nach einer Luecke sind Draehte und zaehlen nicht.
    let end = 0, hold = 0, gap = 0;
    for (let s = 0; s < 190; s += .5) {
      const w = inner(s); // hinter einer langen Luecke zaehlt nur ein klarer, schmaler Streifen und kein Rauschen
      if (gap > 12 ? w > .5 && outer(s) < .2 : w > .3) { hold += .5; if (gap < 2 || hold >= (gap > 12 ? 4 : 2)) { end = s; gap = 0; } } else { hold = 0; }
      if (s > end) gap = s - end;
      if (gap > 12 && s > 30 && end > least(end)) break;
    }
    return end;
  };
  let end = run();
  for (let k = 0; k < 6; k++) { // Achse genau durch die Mitte des Schafts legen, nur mit dem vorderen Teil und zuletzt empfindlicher
    const rows = [], wide = []; // Stellen, an denen nur eine Kante des Schafts zu sehen ist, zaehlen weniger
    if (k > 2) lim = low;
    for (let s = Math.max(-30, end - Math.max(32, .8 * least(end))); s < end - 3; s++) { let c = 0, w = 0; if (outer(s) > .2) continue; for (let t = -4; t <= 4; t += .5) if (on(s, t)) { c++; w += t; } if (c > 1) { rows.push([[1, s], w / c, 1]); wide.push(Math.min(1, c / 13) ** 2); } }
    lim = HIGH;
    if (rows.length < 12) break;
    let q = null;
    for (let pass = 0; pass < 4; pass++) { q = fitRows(rows, 2); if (!q) return null; const e = rows.map(([r, t]) => Math.abs(q[0] + q[1] * r[1] - t)), l = Math.max(.7, 2.5 * median(e)); rows.forEach((r, i) => { r[2] = wide[i] * (e[i] < l ? (1 - (e[i] / l) ** 2) ** 2 : 0); }); }
    const L = Math.hypot(1, q[1]), nx = (ux - uy * q[1]) / L, ny = (uy + ux * q[1]) / L;
    cx -= uy * q[0]; cy += ux * q[0]; ux = nx; uy = ny; end = run();
  }
  const sure = end; // empfindlicher bis zur duennen Stahlspitze, aber nie weit ueber das sichere Ende hinaus
  lim = low; end = Math.max(sure, Math.min(run(), sure + 17));
  // Der Schatten beginnt genau dort, wo die Spitze steckt. Seine Mitte auf die Achse verlaengern.
  let tip = end - 1.8, shade = null; // gemessen: Das sichtbare Ende liegt knapp 2 mm hinter der Spitze, die Mitte des Schattens 1 mm davor
  for (const side of [1, -1]) {
    const rows = [];
    for (let t = 3; t <= 13; t += .5) { let c = 0, w = 0; for (let s = end - 9; s <= end + 7; s += .5) if (on(s, side * t)) { c++; w += s; } if (c >= 3 && c <= 16) rows.push([[1, t], w / c, 1]); }
    if (rows.length < 9) continue;
    let q = null;
    for (let pass = 0; pass < 4; pass++) { q = fitRows(rows, 2); if (!q) break; const e = rows.map(([r, s]) => Math.abs(q[0] + q[1] * r[1] - s)), l = Math.max(.7, 2.5 * median(e)); rows.forEach((r, i) => { r[2] = e[i] < l ? (1 - (e[i] / l) ** 2) ** 2 : 0; }); }
    const good = q ? rows.filter(r => r[2] > .2).length : 0;
    if (good >= 8 && Math.abs(q[0] - end) < 6 && Math.abs(q[1]) < 1 && (!shade || good > shade.good)) shade = { good, s: q[0] };
  }
  if (shade) tip = Math.max(shade.s - .6, Math.min(shade.s + 2, tip));
  return { x: cx + ux * tip, y: cy + uy * tip, ux, uy, end, tip, shade: !!shade, thin: best.v, area: big.area / px / px };
}
