// Spielregeln. Diese Datei kennt keinen Bildschirm und laesst sich deshalb einzeln testen.
// Ein Pfeil ist { s: Feld 0-20 oder 25, m: 0 daneben, 1 Single, 2 Double, 3 Triple }.
// Der Spielstand wird immer aus der Liste aller Pfeile neu berechnet. "Zurueck" loescht nur den letzten.

export const SECTORS = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5];
export const R = { bull: 6.35, outer: 15.9, t0: 99, t1: 107, d0: 162, d1: 170 }; // Radien in Millimetern
export const MISS = { s: 0, m: 0 };
export const isX01 = mode => mode === '501' || mode === '301';
export const value = d => d.s * d.m;

export function label(d) {
  if (!d.m) return 'Daneben';
  return ['Single', 'Double', 'Triple'][d.m - 1] + ' ' + (d.s === 25 ? 'Bull' : d.s);
}

// Welches Feld liegt an der Stelle x, y? Nullpunkt ist die Mitte, y zeigt nach oben.
export function fieldAt(x, y) {
  const r = Math.hypot(x, y);
  if (r <= R.bull) return { s: 25, m: 2 };
  if (r <= R.outer) return { s: 25, m: 1 };
  if (r > R.d1) return { ...MISS };
  let a = Math.atan2(x, y) / (Math.PI / 10);
  if (a < 0) a += 20;
  const s = SECTORS[Math.floor(a + 0.5) % 20];
  return { s, m: r >= R.t0 && r <= R.t1 ? 3 : r >= R.d0 ? 2 : 1 };
}

// Mittelpunkt eines Felds, zum Zielen und zum Markieren
export function pointOf(d) {
  if (!d.m) return { x: 0, y: -188 };
  if (d.s === 25) return d.m === 2 ? { x: 0, y: 0 } : { x: 0, y: 11 };
  const a = SECTORS.indexOf(d.s) * Math.PI / 10;
  const r = d.m === 3 ? (R.t0 + R.t1) / 2 : d.m === 2 ? (R.d0 + R.d1) / 2 : 134;
  return { x: r * Math.sin(a), y: r * Math.cos(a) };
}

function newPlayer(p, mode) {
  return {
    name: p.name, bot: p.bot || null,
    score: isX01(mode) ? Number(mode) : 0,
    legs: 0, legDarts: 0, bestLeg: null,
    target: 1, hit: 0, rounds: 0, done: false,
    darts: 0, points: 0, best: 0, tri: 0, dbl: 0, miss: 0, hits: {},
  };
}

export function replay(config, throws) {
  const { mode, players, legs = 1, doubleOut = true, start = 0 } = config;
  const n = players.length;
  const st = {
    mode, players: players.map(p => newPlayer(p, mode)),
    cur: start % n, starter: start % n, leg: 1,
    visit: [], visitStart: isX01(mode) ? Number(mode) : 0,
    lastVisit: null, legWon: null, over: false, winners: [], log: [],
  };

  let hitStart = 0; // Treffer im Training vor dieser Aufnahme
  const endVisit = (points, bust) => {
    const p = st.players[st.cur];
    p.points += points;
    p.best = Math.max(p.best, points);
    st.lastVisit = { player: st.cur, darts: st.visit, points, bust, hits: p.hit - hitStart };
    st.visit = [];
  };
  const nextPlayer = () => {
    st.cur = (st.cur + 1) % n;
    st.visitStart = st.players[st.cur].score;
  };

  for (const d of throws) {
    if (st.over) break;
    const p = st.players[st.cur];
    st.legWon = null;
    st.log.push(st.cur);
    if (!st.visit.length) hitStart = p.hit;
    st.visit.push(d);
    p.darts++; p.legDarts++;
    if (d.m === 3) p.tri++;
    if (d.m === 2) p.dbl++;
    if (!d.m) p.miss++;
    const key = d.s + '-' + d.m;
    p.hits[key] = (p.hits[key] || 0) + 1;

    if (isX01(mode)) {
      const rest = p.score - value(d);
      const bust = rest < 0 || (doubleOut && (rest === 1 || (rest === 0 && d.m !== 2)));
      if (bust) {
        p.score = st.visitStart;
        endVisit(0, true);
        nextPlayer();
      } else {
        p.score = rest;
        if (rest === 0) {
          p.legs++;
          if (p.bestLeg === null || p.legDarts < p.bestLeg) p.bestLeg = p.legDarts;
          st.legWon = st.cur;
          endVisit(st.visitStart, false);
          if (p.legs >= legs) {
            st.over = true; st.winners = [st.cur];
          } else {
            st.leg++;
            st.starter = (st.starter + 1) % n;
            for (const q of st.players) { q.score = Number(mode); q.legDarts = 0; }
            st.cur = st.starter;
            st.visitStart = Number(mode);
          }
        } else if (st.visit.length === 3) {
          endVisit(st.visitStart - rest, false);
          nextPlayer();
        }
      }
    } else if (mode === 'clock') {
      if (d.m && d.s === p.target) { p.hit++; p.target++; }
      if (p.target > 20) {
        p.done = true;
        endVisit(0, false);
        st.over = true; st.winners = [st.cur];
      } else if (st.visit.length === 3) { endVisit(0, false); nextPlayer(); }
    } else if (mode === 'double') {
      if (d.m === 2 && d.s === p.target) p.hit++;
      if (st.visit.length === 3) {
        p.rounds++;
        if (p.rounds === 20) p.done = true; else p.target++;
        endVisit(0, false);
        if (st.players.every(q => q.done)) {
          st.over = true;
          const top = Math.max(...st.players.map(q => q.hit));
          st.winners = st.players.map((q, i) => q.hit === top ? i : -1).filter(i => i >= 0);
        } else nextPlayer();
      }
    }
  }
  return st;
}

export const average = p => p.darts ? p.points / p.darts * 3 : 0;

// Nimmt den letzten Pfeil zurueck. Pfeile des Computers danach verschwinden mit.
export function undo(config, throws) {
  const log = replay(config, throws).log;
  let i = log.length - 1;
  while (i >= 0 && config.players[log[i]].bot) i--;
  return i < 0 ? throws : throws.slice(0, i);
}

// ---------- Checkout-Tipps ----------

const ALL = [];
for (let s = 1; s <= 20; s++) for (let m = 1; m <= 3; m++) ALL.push({ s, m });
ALL.push({ s: 25, m: 1 }, { s: 25, m: 2 });
ALL.sort((a, b) => value(b) - value(a)); // hohe Felder zuerst nennen

// Je kleiner die Zahl, desto lieber wird das Feld vorgeschlagen. Jeder weitere Pfeil kostet DART.
const DART = 12;
const DOUBLE_COST = { 20: 0, 16: .3, 18: 1, 8: 1.5, 12: 2, 10: 2, 14: 4, 6: 4.5, 4: 5 };
function finalCost(d, doubleOut) {
  if (d.m === 2) {
    if (d.s === 25) return 6;
    return (doubleOut ? 0 : 2) + (DOUBLE_COST[d.s] ?? 7);
  }
  return doubleOut ? Infinity : d.m === 1 ? 0 : 3;
}
function setupCost(d) {
  if (d.s === 25) return d.m === 2 ? 6 : 5;
  if (d.m === 1) return .5 + (20 - d.s) * .02;
  if (d.m === 2) return 8;
  return d.s >= 17 ? 2 + (20 - d.s) * .6 : 4.2 + (16 - d.s) * .25;
}
const memo = new Map();
export function checkout(rest, darts = 3, doubleOut = true) {
  if (rest < 1 || rest > (doubleOut ? 170 : 180) || darts < 1) return null;
  const key = rest + '|' + darts + '|' + doubleOut;
  if (memo.has(key)) return memo.get(key);
  let best = null, cost = Infinity;
  for (const d of ALL) {
    if (value(d) === rest) {
      const c = DART + finalCost(d, doubleOut);
      if (c < cost) { cost = c; best = [d]; }
    } else if (darts > 1 && value(d) < rest) {
      const next = checkout(rest - value(d), darts - 1, doubleOut);
      if (next) {
        const c = DART + setupCost(d) + next.cost;
        if (c < cost - 1e-9) { cost = c; best = [d, ...next]; }
      }
    }
  }
  if (best) { best = [...best]; best.cost = cost; }
  memo.set(key, best);
  return best;
}

// ---------- Computer-Gegner ----------

// spread: Streuung in Millimetern, je kleiner, desto besser trifft der Computer.
// avg: gemessener Schnitt mit drei Pfeilen, wird beim Auswaehlen angezeigt (tests/index.html prueft ihn).
export const BOTS = {
  beginner: { name: 'Beginner', spread: 46, avg: 18 },
  leicht: { name: 'Leicht', spread: 30, avg: 28 },
  mittel: { name: 'Mittel', spread: 22, avg: 38 },
  schwer: { name: 'Schwer', spread: 15, avg: 52 },
  experte: { name: 'Experte', spread: 11.5, avg: 67 },
  profi: { name: 'Profi', spread: 8.5, avg: 85 },
};

export function botAim(rest, dartsLeft, doubleOut) {
  const way = checkout(rest, dartsLeft, doubleOut);
  if (way) return way[0];
  if (rest > 100) return { s: 20, m: 3 };
  // Kein Weg zum Beenden: ein Single werfen, das ein gutes Double uebrig laesst
  for (const good of [40, 32, 36, 24, 20, 16, 8, 4]) {
    const need = rest - good;
    if (need >= 1 && need <= 20) return { s: need, m: 1 };
  }
  return rest > 62 ? { s: 20, m: 3 } : { s: 1, m: 1 };
}

export function botThrow(level, rest, dartsLeft, doubleOut, random = Math.random) {
  const p = pointOf(botAim(rest, dartsLeft, doubleOut));
  const u = Math.sqrt(-2 * Math.log(1 - random())), v = 2 * Math.PI * random();
  const x = p.x + BOTS[level].spread * u * Math.cos(v);
  const y = p.y + BOTS[level].spread * u * Math.sin(v);
  return { ...fieldAt(x, y), x: Math.round(x), y: Math.round(y) };
}
