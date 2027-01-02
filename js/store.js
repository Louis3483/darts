// Speicher auf diesem Geraet. Ins Internet geht nur etwas, wenn der Abgleich eingeschaltet ist (siehe sync.js).
//
// stats und best enthalten nur, was auf DIESEM Geraet gespielt wurde. others enthaelt den letzten bekannten Stand
// der anderen Geraete. Angezeigt wird immer die Summe aus beiden: totals(). So wird nie etwas doppelt gezaehlt.
// Zuruecksetzen merkt sich nur den Zeitpunkt (zero). Alles, was davor geworfen wurde, zaehlt auf keinem Geraet mehr.
import { isX01, BOTS } from './engine.js';

const KEY = 'darts.v1';
const KEEP = 400; // so viele Spiele werden zusaetzlich einzeln aufgehoben, zusammen hoechstens etwa 300 kB
const isMap = o => !!o && typeof o === 'object' && !Array.isArray(o);
export const badName = n => typeof n !== 'string' || !n || n.startsWith('__') || n in {}; // „constructor“ und aehnliche Woerter haben in JavaScript eine eigene Bedeutung

export function empty() {
  return { names: [], config: null, view: 'pad', voice: 'de', caller: 'ruhig', stats: {}, best: {}, current: null,
    zero: 0, people: {}, fresh: [], others: {}, sync: null, cam: null };
}

export function load() {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY));
    if (raw && typeof raw === 'object') {
      const s = repair({ ...empty(), ...raw });
      if (typeof s.voice === 'boolean') s.voice = s.voice ? 'de' : ''; // frueher nur an oder aus
      for (const n of s.names) s.people[n] ||= { on: true, t: 1, zero: 0 }; // Spieler aus frueheren Fassungen
      return s;
    }
  } catch { /* beschaedigte Daten: neu anfangen */ }
  return empty();
}

// Ist ein Teil der gespeicherten Daten kaputt, faellt nur dieser Teil weg. Alles andere bleibt unveraendert.
function repair(s) {
  const fix = empty(), only = (o, good) => { for (const k in o) if (!good(o[k], k)) delete o[k]; };
  for (const k of ['stats', 'best', 'people', 'others']) if (!isMap(s[k])) s[k] = fix[k];
  for (const k of ['names', 'fresh']) if (!Array.isArray(s[k])) s[k] = fix[k];
  for (const k of ['config', 'current', 'sync', 'cam']) if (!isMap(s[k])) s[k] = null;
  const zero = (o, keys) => { for (const k of keys) if (!Number.isFinite(o[k])) o[k] = 0; }; // fehlende Zahlen zaehlen als 0
  const counts = all => { only(all, isMap); for (const x of Object.values(all)) { zero(x, [...SUMS, 'best']); if (!isMap(x.hits)) x.hits = {}; only(x.hits, Number.isFinite); } };
  const games = all => { only(all, isMap); for (const n in all) only(all[n], b => isMap(b) && Number.isFinite(b.value) && typeof b.date === 'string' && Array.isArray(b.vs)); };
  zero(s, ['zero']);
  only(s.people, (p, n) => isMap(p) && !badName(n)); for (const p of Object.values(s.people)) zero(p, ['t', 'zero']);
  if (!s.names.length) s.names = Object.keys(s.people).filter(n => s.people[n].on);
  s.names = [...new Set(s.names)].filter(n => !badName(n));
  counts(s.stats); games(s.best);
  for (const id in s.others) { const d = clean(s.others[id]); if (d) s.others[id] = d; else delete s.others[id]; }
  s.fresh = s.fresh.filter(g => isMap(g) && Number.isFinite(g.t) && isMap(g.stats) && isMap(g.best));
  for (const g of s.fresh) { counts(g.stats); games(g.best); }
  const plays = c => isMap(c) && ['501', '301', 'clock', 'double'].includes(c.mode) && Array.isArray(c.players) && c.players.every(p => isMap(p) && typeof p.name === 'string' && (!p.bot || p.bot in BOTS));
  if (!plays(s.config)) s.config = null;
  if (s.current && !(plays(s.current.config) && s.current.config.players.length && Array.isArray(s.current.throws) && s.current.throws.every(d => isMap(d) && Number.isFinite(d.s) && Number.isFinite(d.m)))) s.current = null;
  if (s.cam && !(Array.isArray(s.cam.pts) && s.cam.pts.length === 4 && s.cam.pts.every(p => Array.isArray(p) && p.every(Number.isFinite)))) s.cam = null;
  return s;
}

export function save(s) {
  try { localStorage.setItem(KEY, JSON.stringify(s)); return true; } catch { return false; }
}

// ---------- Zusammenzaehlen ----------
const SUMS = ['games', 'darts', 'points', 'tri', 'dbl', 'miss'];
const emptyStats = () => ({ games: 0, darts: 0, points: 0, best: 0, tri: 0, dbl: 0, miss: 0, hits: {} });

function add(to, name, stats, best) {
  if (stats) {
    const t = to.stats[name] ||= emptyStats();
    for (const k of SUMS) t[k] += stats[k];
    t.best = Math.max(t.best, stats.best);
    for (const k in stats.hits) t.hits[k] = (t.hits[k] || 0) + stats.hits[k];
  }
  for (const mode in best) {
    const mine = to.best[name] ||= {}, old = mine[mode], v = best[mode].value;
    if (!old || (mode === 'double' ? v > old.value : v < old.value)) mine[mode] = best[mode];
  }
}
// Ab wann zaehlt dieser Spieler? Der spaeteste Zeitpunkt gewinnt.
const zeroOf = (d, name) => Math.max(d.zero, d.people[name]?.zero || 0);

// Was die App anzeigt: alle Geraete zusammen
export function totals(s) {
  const all = { stats: {}, best: {} };
  for (const d of [s, ...Object.values(s.others)]) for (const n of s.names) if (zeroOf(d, n) >= zeroOf(s, n)) add(all, n, d.stats[n], d.best[n]);
  return all;
}

// Uebernimmt ein beendetes Spiel in Statistik und Historie. Wer inzwischen geloescht wurde, zaehlt nicht mehr.
export function record(s, config, state, date, now = Date.now()) {
  const others = i => config.players.filter((_, k) => k !== i).map(p => p.name);
  const game = { t: now, stats: {}, best: {} };
  state.players.forEach((p, i) => {
    if (p.bot || !p.darts || s.people[p.name]?.on === false) return;
    if (isX01(config.mode)) game.stats[p.name] = { games: 1, ...Object.fromEntries(['darts', 'points', 'best', 'tri', 'dbl', 'miss'].map(k => [k, p[k]])), hits: { ...p.hits } };
    const value = isX01(config.mode) ? p.bestLeg : config.mode === 'clock' ? (p.done ? p.darts : null) : p.hit;
    if (value !== null) game.best[p.name] = { [config.mode]: { value, date, vs: others(i) } };
    add(s, p.name, game.stats[p.name], game.best[p.name]);
  });
  // Die letzten Spiele einzeln aufheben: Kommt spaeter ein Zuruecksetzen vom anderen Geraet an, bleiben die neueren erhalten.
  // Ohne Frist, denn ein Geraet kann lange ohne Internet sein.
  s.fresh = [...s.fresh, game].slice(-KEEP);
}

// ---------- Spieler und Zuruecksetzen ----------
export function addPlayer(s, name, now = Date.now()) {
  s.names.push(name);
  s.people[name] = { on: true, t: now, zero: s.people[name]?.zero || 0 };
}
function drop(s, name) {
  s.names = s.names.filter(n => n !== name);
  delete s.stats[name];
  delete s.best[name];
  if (s.config) s.config.players = s.config.players.filter(p => p.bot || p.name !== name);
}
export function removePlayer(s, name, now = Date.now()) {
  drop(s, name);
  s.people[name] = { on: false, t: now, zero: now };
}
// Alles auf 0. Spieler und Einstellungen bleiben.
export function reset(s, now = Date.now()) {
  s.zero = Math.max(now, s.zero + 1);
  s.stats = {}; s.best = {}; s.fresh = []; s.current = null;
}

// ---------- Abgleich ----------
// Was dieses Geraet den anderen mitteilt
export const doc = s => ({ v: 1, zero: s.zero, people: s.people, stats: s.stats, best: s.best });

// Prueft, was von einem anderen Geraet kommt, und laesst nur bekannte Felder mit gueltigen Werten durch
export function clean(d) {
  if (!d || d.v !== 1) return null;
  const n = (v, max = 1e15) => Number.isFinite(v) && v >= 0 ? Math.min(max, Math.round(v)) : 0;
  const map = o => Object.entries(isMap(o) ? o : {}).filter(([, v]) => v && typeof v === 'object'); // alles darin muss selbst wieder Felder haben
  const counts = o => Object.entries(isMap(o) ? o : {});
  const people = {}, stats = {}, best = {};
  for (const [name, p] of map(d.people)) if (name.length <= 12 && !badName(name)) people[name] = { on: !!p.on, t: n(p.t), zero: n(p.zero) };
  for (const [name, x] of map(d.stats)) if (people[name]) {
    stats[name] = { ...emptyStats(), best: n(x.best, 180), hits: {} };
    for (const k of SUMS) stats[name][k] = n(x[k]);
    for (const [k, v] of counts(x.hits)) if (/^\d{1,2}-[0-3]$/.test(k)) stats[name].hits[k] = n(v);
  }
  for (const [name, x] of map(d.best)) if (people[name]) {
    best[name] = {};
    for (const [mode, b] of map(x)) if (['501', '301', 'clock', 'double'].includes(mode) && /^\d{4}-\d{2}-\d{2}$/.test(b.date))
      best[name][mode] = { value: n(b.value), date: b.date, vs: (Array.isArray(b.vs) ? b.vs : []).slice(0, 4).map(v => String(v).slice(0, 12)) };
  }
  return { v: 1, zero: n(d.zero), people, stats, best };
}

// Uebernimmt den Stand der anderen Geraete: neue und geloeschte Spieler, Zuruecksetzen, Ergebnisse
export function absorb(s, docs) {
  const old = { zero: s.zero, people: s.people };
  s.others = docs;
  s.people = { ...s.people };
  for (const d of Object.values(docs)) {
    s.zero = Math.max(s.zero, d.zero);
    for (const [n, p] of Object.entries(d.people)) {
      const q = s.people[n], last = !q || p.t > q.t ? p : q;
      s.people[n] = { on: last.on, t: last.t, zero: Math.max(p.zero, q?.zero || 0) };
    }
  }
  for (const [n, p] of Object.entries(s.people)) {
    if (!p.on && s.names.includes(n)) drop(s, n);
    if (p.on && !s.names.includes(n)) s.names.push(n);
    const zero = zeroOf(s, n);
    if (zero <= zeroOf(old, n)) continue;
    delete s.stats[n]; delete s.best[n];
    for (const g of s.fresh) if (g.t > zero) add(s, n, g.stats[n], g.best[n]);
  }
}
