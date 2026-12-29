// Speicher: alles bleibt auf diesem Geraet, nichts wird ins Internet geschickt.
import { isX01 } from './engine.js';

const KEY = 'darts.v1';

export function empty() {
  return { names: [], config: null, view: 'pad', voice: 'de', caller: 'ruhig', stats: {}, best: {}, current: null };
}

export function load() {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY));
    if (raw && typeof raw === 'object') {
      const s = { ...empty(), ...raw };
      if (typeof s.voice === 'boolean') s.voice = s.voice ? 'de' : ''; // frueher nur an oder aus
      return s;
    }
  } catch { /* beschaedigte Daten: neu anfangen */ }
  return empty();
}

export function save(s) {
  try { localStorage.setItem(KEY, JSON.stringify(s)); return true; } catch { return false; }
}

const emptyStats = () => ({ games: 0, darts: 0, points: 0, best: 0, tri: 0, dbl: 0, miss: 0, hits: {} });

// Uebernimmt ein beendetes Spiel in Statistik und Historie
export function record(s, config, state, date) {
  const others = i => config.players.filter((_, k) => k !== i).map(p => p.name);
  state.players.forEach((p, i) => {
    if (p.bot || !p.darts) return;
    if (isX01(config.mode)) {
      const t = s.stats[p.name] || (s.stats[p.name] = emptyStats());
      t.games++;
      for (const k of ['darts', 'points', 'tri', 'dbl', 'miss']) t[k] += p[k];
      t.best = Math.max(t.best, p.best);
      for (const k in p.hits) t.hits[k] = (t.hits[k] || 0) + p.hits[k];
    }
    const value = isX01(config.mode) ? p.bestLeg : config.mode === 'clock' ? (p.done ? p.darts : null) : p.hit;
    if (value === null) return;
    const mine = s.best[p.name] || (s.best[p.name] = {});
    const old = mine[config.mode];
    const better = !old || (config.mode === 'double' ? value > old.value : value < old.value);
    if (better) mine[config.mode] = { value, date, vs: others(i) };
  });
}

export function removePlayer(s, name) {
  s.names = s.names.filter(n => n !== name);
  delete s.stats[name];
  delete s.best[name];
  if (s.config) s.config.players = s.config.players.filter(p => p.bot || p.name !== name);
}
