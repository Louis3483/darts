// Dartscheibe: Antippen mit Lupe, Markierungen und Trefferbild
import { SECTORS, R, fieldAt, label } from './engine.js';

export const EDGE = 204; // aeusserer Rand des Scheibenbilds in Millimetern
const pt = (r, a) => (r * Math.sin(a)).toFixed(2) + ' ' + (-r * Math.cos(a)).toFixed(2);

function ringPart(r1, r2, i) {
  const a = (i - .5) * Math.PI / 10, b = (i + .5) * Math.PI / 10;
  return `M${pt(r1, a)}L${pt(r2, a)}A${r2} ${r2} 0 0 1 ${pt(r2, b)}L${pt(r1, b)}A${r1} ${r1} 0 0 0 ${pt(r1, a)}Z`;
}
const circle = r => `M0 ${-r}A${r} ${r} 0 1 1 0 ${r}A${r} ${r} 0 1 1 0 ${-r}Z`;

function fieldPath(d) {
  if (!d.m) return '';
  if (d.s === 25) return d.m === 2 ? circle(R.bull) : circle(R.outer) + circle(R.bull);
  const i = SECTORS.indexOf(d.s);
  if (d.m === 3) return ringPart(R.t0, R.t1, i);
  if (d.m === 2) return ringPart(R.d0, R.d1, i);
  return ringPart(R.outer, R.t0, i) + ringPart(R.t1, R.d0, i);
}

export const boardHTML = () => `<div class="dboard disc" role="img" aria-label="Dartscheibe zum Antippen"><div class="cam"></div><svg viewBox="-204 -204 408 408"><path class="glow" fill="rgba(255,255,255,.55)" fill-rule="evenodd"/><g class="marks"></g></svg></div>`;

export function drawMarks(board, darts) {
  board.querySelector('.marks').innerHTML = darts.filter(d => d.x !== undefined).map((d, i) =>
    `<circle cx="${+d.x}" cy="${-d.y}" r="6.5" fill="#fff" stroke="#000" stroke-width="2.4"/><circle cx="${+d.x}" cy="${-d.y}" r="6.5" fill="none" stroke="#fff" stroke-width="2" ${i === darts.length - 1 ? 'class="ping"' : ''}/>`).join('');
  const p = board.querySelector('.ping');
  if (p && !matchMedia('(prefers-reduced-motion: reduce)').matches) p.animate([{ r: '6.5px', opacity: 1 }, { r: '34px', opacity: 0 }], { duration: 520, easing: 'ease-out', fill: 'forwards' });
  else p?.remove();
}

// Finger auflegen: Lupe zeigt das Feld. Loslassen: Feld zaehlt. Neben der Scheibe loslassen: abbrechen.
// paint zeichnet statt des festen Bilds das Kamerabild in die Lupe und meldet false, wenn es keins gibt.
export function attachBoard(board, loupe, allowed, onHit, paint) {
  const glow = board.querySelector('.glow'), lens = loupe.querySelector('.lens'), name = loupe.querySelector('span'), canvas = loupe.querySelector('canvas');
  let active = null;
  const read = e => {
    const b = board.getBoundingClientRect(), k = 2 * EDGE / b.width;
    const x = (e.clientX - b.left - b.width / 2) * k, y = -(e.clientY - b.top - b.height / 2) * k;
    return { b, x, y, out: Math.hypot(x, y) > EDGE + 12 };
  };
  const show = e => {
    const p = read(e), d = fieldAt(p.x, p.y);
    glow.setAttribute('d', p.out ? '' : fieldPath(d));
    loupe.classList.toggle('on', !p.out);
    if (p.out) return;
    const size = loupe.offsetWidth, z = 2.6, w = p.b.width * z, inner = lens.clientWidth;
    lens.style.backgroundSize = w + 'px';
    lens.style.backgroundPosition = `${inner / 2 - (e.clientX - p.b.left) * z}px ${inner / 2 - (e.clientY - p.b.top) * z}px`;
    lens.classList.toggle('live', !!paint?.(canvas, p.x, -p.y, w / (2 * EDGE)));
    // neben den Finger setzen, dorthin wo Platz ist
    const right = e.clientX + size * 1.45 < innerWidth;
    const lx = e.clientX + (right ? size * .9 : -size * .9);
    const ly = Math.min(Math.max(e.clientY - size * .45, size * .56), innerHeight - size * .95);
    loupe.style.transform = `translate(${lx}px, ${ly}px)`;
    name.textContent = label(d);
  };
  const end = () => { active = null; glow.setAttribute('d', ''); loupe.classList.remove('on'); };
  board.addEventListener('pointerdown', e => {
    if (active !== null || !allowed()) return;
    e.preventDefault(); active = e.pointerId;
    try { board.setPointerCapture(active); } catch { /* nicht noetig */ }
    show(e);
  });
  board.addEventListener('pointermove', e => { if (e.pointerId === active) show(e); });
  board.addEventListener('pointerup', e => {
    if (e.pointerId !== active) return;
    const p = read(e); end();
    if (!p.out) onHit({ ...fieldAt(p.x, p.y), x: Math.round(p.x), y: Math.round(p.y) });
  });
  board.addEventListener('pointercancel', e => { if (e.pointerId === active) end(); });
}

const STOPS = [[30, 43, 37], [39, 112, 75], [79, 227, 154]];
function heatColor(v) {
  const t = Math.min(1, v) * 2, i = t >= 1 ? 1 : 0, f = t - i;
  return `rgb(${STOPS[i].map((x, j) => Math.round(x + (STOPS[i + 1][j] - x) * f)).join(',')})`;
}

export function heatHTML(hits) {
  let max = 1, top = null;
  for (const k in hits) if (!k.endsWith('-0') && hits[k] >= max) { max = hits[k]; top = k; }
  const all = [];
  for (const s of SECTORS) for (const m of [1, 2, 3]) all.push({ s, m });
  all.push({ s: 25, m: 1 }, { s: 25, m: 2 });
  const parts = all.map(d => `<path d="${fieldPath(d)}" fill-rule="evenodd" fill="${heatColor(Math.sqrt((hits[d.s + '-' + d.m] || 0) / max))}"/>`).join('');
  const nums = SECTORS.map((s, i) => `<text x="${(187 * Math.sin(i * Math.PI / 10)).toFixed(1)}" y="${(-187 * Math.cos(i * Math.PI / 10)).toFixed(1)}">${s}</text>`).join('');
  const [s, m] = (top || '0-0').split('-').map(Number);
  const text = top ? `Trefferbild, am häufigsten ${label({ s, m })}` : 'Trefferbild, noch keine Treffer';
  return `<div><svg class="heat" viewBox="-206 -206 412 412" role="img" aria-label="${text}"><circle r="203" fill="#0E100F" stroke="#C9CFCC" stroke-width="1.6"/><g stroke="#0E100F" stroke-width="1.4">${parts}</g><g fill="#fff" font-size="19" font-weight="600" text-anchor="middle" dominant-baseline="central">${nums}</g></svg><div class="legend">selten<i></i>oft</div></div>`;
}
