// Bildschirme und Bedienung
import { replay, undo, checkout, average, label, isX01, value, botThrow, BOTS } from './engine.js';
import * as store from './store.js';
import { boardHTML, drawMarks, attachBoard, heatHTML, EDGE } from './board.js';
import * as camera from './camera.js';
import * as watch from './watch.js';
import { enter, pop, slide, grow, shake, countTo, burst, hideBurst, showHit, hideHit, speak, sample, stopSample, setVoice, wakeVoice, resumeVoice } from './fx.js';
import * as sync from './sync.js';

const $ = (q, r = document) => r.querySelector(q);
const $$ = (q, r = document) => [...r.querySelectorAll(q)];
const esc = t => String(t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const S = store.load();
const save = () => store.save(S);
const screen = $('#screen'), modal = $('#modal'), tabs = $('#tabs');
const MODES = { 501: '501', 301: '301', clock: 'Rund um die Uhr', double: 'Doppel-Training' };
const VIEWS = { pad: 'Punktebrett', board: 'Dartscheibe', cam: 'Kamera' };
const MAX = 5;

const ICONS = {
  target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4.6"/><circle cx="12" cy="12" r=".9" fill="currentColor"/>',
  repeat: '<path d="M4 11a7 7 0 0 1 7-6h7M15 2l3 3-3 3M20 13a7 7 0 0 1-7 6H6M9 22l-3-3 3-3"/>',
  chart: '<path d="M5 20v-7M12 20V4M19 20v-11"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.4 2"/>',
  tune: '<path d="M4 8h9M19 8h1M4 16h1M11 16h9"/><circle cx="16" cy="8" r="2.6"/><circle cx="8" cy="16" r="2.6"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>', right: '<path d="M9.5 6l6 6-6 6"/>', plus: '<path d="M12 5v14M5 12h14"/>',
  more: '<g fill="currentColor" stroke="none"><circle cx="5.5" cy="12" r="1.9"/><circle cx="12" cy="12" r="1.9"/><circle cx="18.5" cy="12" r="1.9"/></g>',
  cam: '<path d="M3 9a2.4 2.4 0 0 1 2.4-2.4h2L9 4.4h6l1.6 2.2h2A2.4 2.4 0 0 1 21 9v7.6a2.4 2.4 0 0 1-2.4 2.4H5.4A2.4 2.4 0 0 1 3 16.6z"/><circle cx="12" cy="12.7" r="3.5"/>',
  turn: '<path d="M19.5 12a7.5 7.5 0 1 1-2.4-5.5L19.5 9M19.5 4v5h-5"/>',
};
const ic = n => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${ICONS[n]}</svg>`;
const num = (n, d = 1) => n.toLocaleString('de-DE', { minimumFractionDigits: d, maximumFractionDigits: d });
const pct = (a, b) => (b ? Math.round(a / b * 100) : 0) + ' %';
const joinNames = a => a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' und ' + a.at(-1);
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

// ---------- Rahmen ----------
let tab = 'home', now = 'home';
const TABS = [['home', 'Spielen', 'target'], ['train', 'Training', 'repeat'], ['stats', 'Statistik', 'chart'], ['best', 'Historie', 'clock']];
tabs.innerHTML = '<span class="mark"></span>' + TABS.map(([k, t, i]) => `<button data-do="tab" data-v="${k}">${ic(i)}${t}</button>`).join('');

function form() {
  const phone = innerWidth / innerHeight > 1.7;
  document.body.dataset.form = phone ? 'phone' : 'tablet';
  // iPad mit altem App-Symbol: Meldet das Geraet keine Hoehe fuer die Leiste mit der Uhrzeit, obwohl sie ueber der App liegt, nehmen wir die uebliche.
  const root = document.documentElement, none = !parseFloat(getComputedStyle(root).getPropertyValue('--bar'));
  if (!phone && none && navigator.standalone && innerHeight >= Math.min(window.screen.width, window.screen.height)) root.style.setProperty('--bar', '24px');
}
addEventListener('resize', () => { form(); if (now === 'fit') redraw?.(); }); form();

function show(name, html, { scene = 'blur', withTabs = false, dir = 0 } = {}) {
  now = name;
  stopPlay(); stopSample();
  if (['play', 'fit', 'result'].includes(name)) camera.close(); else camera.stop();
  document.body.dataset.scene = scene;
  document.body.dataset.tabs = withTabs ? '1' : '0';
  if (name !== 'play') delete document.body.dataset.view;
  screen.innerHTML = html;
  screen.scrollTop = 0;
  if (withTabs) {
    const i = TABS.findIndex(t => t[0] === tab);
    $('.mark', tabs).style.transform = `translateX(${i * 100}%)`;
    $$('button', tabs).forEach((b, k) => k === i ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'));
  }
  enter(screen, dir);
}
function openTab(name) {
  const dir = Math.sign(TABS.findIndex(t => t[0] === name) - TABS.findIndex(t => t[0] === tab));
  tab = name;
  ({ home, train, stats, best }[name])(dir);
}
function openModal(html) {
  stopSample();
  modal.innerHTML = html;
  modal.classList.add('on');
  enter(modal);
}
let stale = false; // Beim Abgleich kam etwas Neues an, waehrend ein Fenster offen war
function closeModal() {
  link = null; modal.classList.remove('on'); modal.innerHTML = '';
  if (stale && now === tab) openTab(tab);
  stale = false;
}

// ---------- Einstellungen eines Spiels ----------
const people = c => c.players.filter(p => !p.bot);
const hasBot = c => c.players.some(p => p.bot);
const there = list => list.filter(p => p.bot || S.names.includes(p.name)); // ohne Spieler, die inzwischen geloescht wurden, auch auf einem anderen Geraet
const defaultConfig = name => ({ mode: '501', legs: 3, doubleOut: true, players: [{ name }, { name: 'Computer', bot: 'mittel' }] });
const versus = c => {
  const n = c.players.map(p => p.name);
  return n.length === 1 ? n[0] : n.length === 2 ? `${n[0]} gegen ${n[1]}` : joinNames(n);
};
const details = c => [hasBot(c) && BOTS[c.players.find(p => p.bot).bot].name, isX01(c.mode) && plural(c.legs, 'Leg', 'Legs')].filter(Boolean).join(', ');

// ---------- Startseite ----------
function welcome() {
  show('welcome', `<div class="card glass" data-in><h1>Wie heißt du?</h1>
    <form data-form-do="welcome"><input class="field" style="margin-top:1rem" name="n" maxlength="12" autocomplete="off" autocapitalize="words" placeholder="Dein Name" aria-label="Dein Name" aria-describedby="e"><p class="err" id="e" aria-live="polite"></p>
    <button class="play solid" style="margin-top:.2rem">Los geht’s</button></form></div>`, { scene: 'home' });
}
function home(dir = 0) {
  if (!S.names.length) return welcome();
  if (!S.config || !people(S.config).length) S.config = defaultConfig(S.names[0]);
  const c = S.current ? S.current.config : S.config, long = !isX01(c.mode);
  show('home', `<div class="card glass" data-in><div class="row" style="align-items:flex-start"><div class="grow big${long ? ' long' : ''}">${MODES[c.mode]}</div>
    <button class="round fill" data-do="setup" aria-label="Neues Spiel einstellen">${ic('tune')}</button></div>
    <div class="vs">${esc(versus(c))}</div><div class="soft" style="margin-top:.2rem;min-height:1.2rem">${S.current ? 'Angefangenes Spiel' : esc(details(c))}</div>
    <button class="play solid" data-do="${S.current ? 'resume' : 'start'}">${S.current ? 'Weiterspielen' : 'Spielen'}</button></div>`, { scene: 'home', withTabs: true, dir });
}

// ---------- Neues Spiel ----------
let draft = null;
function setup() {
  draft = structuredClone(S.config || defaultConfig(S.names[0]));
  if (!isX01(draft.mode)) draft.mode = '501';
  show('setup', `<div class="page"><div class="top" data-in><button class="round glass" data-do="tab" data-v="home" aria-label="Schließen">${ic('x')}</button><h1>Neues Spiel</h1><button class="pill solid" data-do="setup-start">Start</button></div>
    <div class="two"><div class="list glass" data-in id="opts"></div><div class="views glass" data-in id="views"></div></div></div>`);
  drawSetup();
}
function drawSetup() {
  const c = draft;
  $('#opts').innerHTML = `
    <div><span>Spiel</span><span class="seg">${['501', '301'].map(m => `<button data-do="mode" data-v="${m}" aria-pressed="${c.mode === m}">${m}</button>`).join('')}</span></div>
    <button class="li" data-do="players"><span>Spieler</span><span class="row soft" style="min-width:0"><span class="cut">${esc(c.players.map(p => p.name).join(', ')) || 'Auswählen'}</span>${ic('right')}</span></button>
    <div><span>Legs zum Sieg</span><span class="step"><button data-do="legs" data-v="-1" aria-label="Weniger Legs">−</button><b>${c.legs}</b><button data-do="legs" data-v="1" aria-label="Mehr Legs">+</button></span></div>
    <button class="li" role="switch" aria-checked="${c.doubleOut}" data-do="dout"><span>Mit Double beenden</span><span class="sw"></span></button>
    <div><span>Ansage</span><span class="seg lang">${[['', 'Aus'], ['de', 'Deutsch'], ['en', 'Englisch']].map(([k, t]) => `<button data-do="voice" data-v="${k}" aria-pressed="${S.voice === k}">${t}</button>`).join('')}</span></div>
    <div><span>Stimme</span><span class="seg lang">${[['ruhig', 'Ruhig'], ['turnier', 'WM-Finale']].map(([k, t]) => `<button data-do="caller" data-v="${k}" aria-pressed="${S.caller === k}" ${S.voice ? '' : 'disabled'}>${t}</button>`).join('')}</span></div>`;
  drawViews();
}
// Nach dem Umstellen gibt es eine kurze Hoerprobe. Sie endet beim naechsten Umstellen und beim Verlassen der Seite.
function trySound() { setVoice(S.voice, S.caller); save(); drawSetup(); sample(180, 2); }
function drawViews() {
  const phone = document.body.dataset.form === 'phone';
  const pic = {
    pad: `<span class="keysmini">${'<i></i>'.repeat(16)}</span>`,
    board: '<span class="disc" style="width:5.6rem;height:5.6rem"></span>',
    cam: '<span class="disc" style="width:3.8rem;height:3.8rem"></span><svg viewBox="0 0 80 80" style="position:absolute;width:5.6rem;height:5.6rem" fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round" aria-hidden="true"><path d="M2 16V8a6 6 0 0 1 6-6h8M64 2h8a6 6 0 0 1 6 6v8M78 64v8a6 6 0 0 1-6 6h-8M16 78H8a6 6 0 0 1-6-6v-8"/></svg>',
  };
  $('#views').innerHTML = (phone ? ['cam', 'board', 'pad'] : ['board', 'pad']).map(v => `<button data-do="view" data-v="${v}" aria-pressed="${S.view === v}"><span class="pic" style="display:grid">${pic[v]}</span>${VIEWS[v]}</button>`).join('');
}

// ---------- Spieler waehlen ----------
let pick = null; // { list, bot, done, edit, ask }
function openPlayers(list, bot, done) { pick = { list: structuredClone(list), bot, done, edit: false, ask: null }; drawPlayers(true); }
function drawPlayers(first, error = '') {
  const p = pick, b = p.list.find(x => x.bot);
  const chip = n => {
    const i = p.list.findIndex(x => !x.bot && x.name === n);
    if (p.edit) return `<button class="chip${p.ask === n ? ' del' : ''}" data-do="p-del" data-v="${esc(n)}"><span class="cut">${p.ask === n ? `${esc(n)} und Statistik löschen?` : esc(n)}</span>${ic('x')}</button>`;
    return `<button class="chip" data-do="p-toggle" data-v="${esc(n)}" aria-pressed="${i >= 0}">${i >= 0 ? `<i>${i + 1}</i>` : ''}<span class="cut">${esc(n)}</span></button>`;
  };
  const html = `<div class="box glass" data-in role="dialog" aria-label="Spieler wählen"><div class="top"><h1>Wer spielt?</h1><div class="row"><button class="pill fill" data-do="p-edit">${p.edit ? 'Zurück' : 'Bearbeiten'}</button>${p.edit ? '' : '<button class="pill solid" data-do="p-done">Fertig</button>'}</div></div>
    ${p.edit ? '' : `<form class="row" style="margin-top:.9rem" data-form-do="p-add"><input class="field grow" name="n" maxlength="12" autocomplete="off" autocapitalize="words" placeholder="Neuer Spieler" aria-label="Neuer Spieler" aria-describedby="pe"><button class="round fill" aria-label="Hinzufügen">${ic('plus')}</button></form>`}
    <p class="err" id="pe" aria-live="polite" style="margin-bottom:-.6rem">${esc(error)}</p>
    <div class="chips">${S.names.map(chip).join('')}${p.bot && !p.edit ? `<button class="chip" data-do="p-bot" aria-pressed="${!!b}">${b ? `<i>${p.list.indexOf(b) + 1}</i>` : ''}Computer</button>` : ''}</div>
    ${b && !p.edit ? `<div class="seg six">${Object.entries(BOTS).map(([k, v]) => `<button data-do="p-level" data-v="${k}" aria-pressed="${b.bot === k}">${v.name}</button>`).join('')}</div><p class="soft" style="margin-top:.6rem;text-align:center">Der Computer wirft im Schnitt etwa ${BOTS[b.bot].avg} Punkte mit drei Pfeilen.</p>` : ''}</div>`;
  if (first) openModal(html); else modal.innerHTML = html;
}
function checkName(raw) {
  const n = raw.trim().replace(/\s+/g, ' ');
  if (!n) return [null, 'Bitte gib einen Namen ein.'];
  if (n.toLowerCase() === 'computer' || store.badName(n)) return [null, 'Dieser Name geht leider nicht.'];
  if (S.names.some(x => x.toLowerCase() === n.toLowerCase())) return [null, `${n} gibt es schon.`];
  return [n, ''];
}

// ---------- Spiel ----------
let mult = 1, hold = null, timers = [], shown = null, wake = null;
let pending = null, asked = 0; // Aufnahme eines Menschen, die noch bestaetigt werden muss, und seit wann das Fenster offen ist
let fix = null; // dieser Pfeil der Aufnahme (0 bis 2) wird gerade verbessert
const confirmTime = () => S.view === 'cam' ? 5 : 3; // Sekunden, dann geht es von selbst weiter. Mit Kamera laenger, denn man steht noch am Abwurf.
const later = (fn, ms) => { const t = setTimeout(fn, ms); timers.push(t); return t; };
const stopTimers = () => { timers.forEach(clearTimeout); timers = []; };
function stopPlay() { stopTimers(); hideHit(); hideBurst(); wrong = false; watch.stop(); if (pending) { pending = null; closeModal(); } hold = null; fix = null; shown = null; wake?.release?.().catch(() => {}); wake = null; }
const busy = () => now === 'play' || now === 'fit'; // hier darf der Bildschirm nicht ausgehen
const stayOn = () => navigator.wakeLock?.request('screen').then(w => { if (!busy()) return w.release(); wake?.release?.().catch(() => {}); wake = w; }).catch(() => {});

function startGame(config) {
  commit(); // ein fertiges, noch nicht gespeichertes Spiel zaehlt trotzdem
  S.current = { config, throws: [] };
  save(); play();
}
function play() {
  if (!S.current) return openTab('home');
  setVoice(S.voice, S.caller); wakeVoice();
  if (S.view === 'cam' && !isPhone()) S.view = 'pad';
  const cam = S.view === 'cam', view = cam ? 'board' : S.view; // Die Kamera nutzt die Ansicht mit der Dartscheibe, nur mit echtem Bild
  if (cam && !fitted) return fit();
  document.body.dataset.view = view;
  show('play', `<div class="playg"><div class="panel glass" data-in></div>
    <div class="ctl" data-in><button class="round fill" data-do="leave" aria-label="Zur Startseite">${ic('x')}</button>${cam ? `<button class="round fill" data-do="fit" aria-label="Kamera einrichten">${ic('cam')}</button><span class="soft" id="cs"></span>` : ''}</div>
    <div class="side" data-in><div class="me"><div class="nm"><span class="cut" id="nm"></span><small id="sm"></small></div><div class="pts" id="pts"></div><div class="tip" id="tip"></div></div><div class="oth" id="oth"></div></div>
    <div class="slots" id="slots" data-in></div>
    <div class="bwrap" data-in>${boardHTML()}</div>
    <div class="keys" data-in>${[...Array(20).keys()].map(i => `<button data-do="key" data-v="${i + 1}">${i + 1}</button>`).join('')}<button class="bull" data-do="key" data-v="25">Bull</button></div>
    <div class="seg segb" data-in>${['Single', 'Double', 'Triple'].map((t, i) => `<button data-do="mult" data-v="${i + 1}" aria-pressed="${i === 0}">${t}</button>`).join('')}</div>
    <div class="acts" data-in><button class="miss" data-do="miss">Daneben</button><button data-do="undo">Zurück</button></div>
    <div class="loupe" aria-hidden="true"><div class="lens"><canvas></canvas></div><span></span></div></div>`);
  document.body.dataset.view = view;
  mult = 1;
  attachBoard($('.dboard'), $('.loupe'), canThrow, d => humanThrow(d), cam && ((c, x, y, k) => camera.paint(c, S.cam, x, y, k)));
  if (cam) showCamera($('.dboard'));
  stayOn();
  const g = state();
  if (g.over) return result();
  drawPlay(g);
  nextTurn(g);
}
// ---------- Kamera ----------
let fitted = false; // seit dem Oeffnen der App schon eingepasst? Beim naechsten Mal steht das Stativ bestimmt woanders.
let aim = null, redraw = null, shots = []; // Lage der Scheibe beim Einpassen, Neuzeichnen, Testfotos
let wrong = false, slips = [], slip = 0; // in dieser Aufnahme einen Pfeil der Kamera verbessert oder zurueckgenommen? Bilder solcher Aufnahmen, und wie viele es schon gab
const seen = new WeakSet(); // Pfeile, die die Kamera eingetragen hat
const isPhone = () => document.body.dataset.form === 'phone' || Math.min(window.screen.width, window.screen.height) < 600;

// Legt das Kamerabild ueber die gezeichnete Scheibe. Ohne Bild bleibt die gezeichnete, und man spielt einfach weiter.
// Neue Pfeile traegt die App selbst ein. Stimmt einer nicht, tippt man ihn an und dann das richtige Feld.
const NOTE = { start: 'Moment …', bereit: 'Bereit', ziehen: 'Pfeile ziehen', verdeckt: 'Scheibe verdeckt' };
function showCamera(board) {
  let video = null;
  const place = () => { if (video && board.clientWidth) camera.straighten(video, S.cam, board.clientWidth, EDGE); };
  camera.open($('.cam', board), (problem, v) => {
    video = problem ? null : v;
    board.classList.toggle('live', !problem);
    $('#cs').textContent = problem ? 'Kamera aus' : '';
    place();
    if (problem) return watch.stop();
    watch.start({
      fit: S.cam,
      open: () => fix === null && canThrow() ? 3 - state().visit.length : 0,
      fresh: () => !hold && !state().visit.length,
      onDart: d => { if (fix === null && canThrow()) { hold = null; seen.add(d); addThrow(d, true); } },
      onState: s => { $('#cs').textContent = NOTE[s] || ''; },
      onMove: pts => { S.cam = { ...S.cam, pts }; save(); place(); }, // Handy hat sich etwas bewegt
    });
  });
  new ResizeObserver(place).observe(board);
}
const HINT = ['Zieh die vier Punkte auf den Außenrand der Double-Felder. Es passt, wenn die Linien auf den Drähten liegen.', 'Scheibe erkannt. Liegen die Linien auf den Drähten, tippe auf „Fertig“.', 'Scheibe erkannt. Zieh zuerst alle Pfeile heraus. Liegen die Linien auf den Drähten, tippe auf „Fertig“.'];
const noneYet = () => !S.current || !state().visit.length; // in dieser Aufnahme ist noch kein Pfeil geworfen
function findIt() {
  watch.search({ fit: aim, onBoard: pts => {
    const hint = $('.hint'), text = HINT[pts ? noneYet() ? 2 : 1 : 0];
    if (hint.textContent !== text) hint.textContent = text;
    if (pts) { aim.pts = pts; redraw(); }
  } });
}
function fit() {
  aim = structuredClone(S.cam) || { turn: null, pts: null };
  show('fit', `<div class="fit"><div class="frame" role="img" aria-label="Kamerabild mit vier Punkten zum Einpassen der Dartscheibe"><svg aria-hidden="true"><path class="under"/><path/></svg>${camera.NUMBERS.map(n => `<i><b>${n}</b></i>`).join('')}</div>
    <button class="round glass" data-do="fit-leave" aria-label="Schließen" data-in>${ic('x')}</button><p class="hint glass" data-in>${HINT[0]}</p>
    <div class="fitr" data-in><button class="pill solid" data-do="fit-ok">Fertig</button><span class="grow"></span><span id="shots"></span><button class="round glass" data-do="fit-turn" aria-label="Bild drehen">${ic('turn')}</button></div>
    <p class="rep"></p><div class="wait"><p class="soft">Kamera startet …</p></div><div class="loupe" aria-hidden="true"><div class="lens"><canvas></canvas></div></div></div>`);
  const page = $('.fit');
  redraw = camera.attachFit($('.frame'), $('.loupe'), aim);
  $('.frame').addEventListener('pointerdown', () => { watch.stop(); $('.hint').textContent = HINT[0]; }); // wer selbst zieht, hat recht
  drawShots(); stayOn();
  camera.open($('.frame'), (problem, v) => {
    page.classList.toggle('on', !problem);
    if (problem) return drawProblem(problem);
    aim.turn ??= camera.firstTurn(v);
    aim.pts ??= camera.firstPoints(v, aim.turn);
    redraw(); findIt();
  });
}
function drawProblem(problem) {
  const [title, text] = problem === 'verboten' ? ['Kamera nicht erlaubt', 'Tippe auf „Nochmal“ und dann auf „Erlauben“. Kommt keine Frage, schließ die App ganz und öffne sie neu.']
    : ['Kamera startet nicht', 'Vielleicht benutzt gerade eine andere App die Kamera. Versuch es gleich noch einmal.'];
  $('.fit .wait').innerHTML = `<div class="empty glass"><h1>${title}</h1><p>${text}</p><div class="pair"><button class="pill fill" data-do="fit-without">Ohne Kamera</button><button class="pill solid" data-do="fit-retry">Nochmal</button></div></div>`;
}
// Testfotos fuer die Pfeil-Erkennung. Verschwindet wieder, sobald die Erkennung fertig ist.
function drawShots() {
  if (!navigator.canShare?.({ files: [new File([''], 'a.jpg', { type: 'image/jpeg' })] })) return;
  const r = watch.report; // nach einem Spiel mit Kamera: was die Erkennung erlebt hat. Hilft beim Suchen von Fehlern.
  if (r.looks) $('.rep').textContent = `Bericht: ${r.looks} Blicke, ${r.ms} ms, ${r.seen} gesehen, ${r.darts} Pfeile, ${r.moved} verrutscht, ${r.unclear} unklar, ${r.blocked} verdeckt, ${r.frozen} gleich, ${r.area} mm²${r.error ? `, ${r.error}` : ''}`;
  const n = allShots().length;
  $('#shots').innerHTML = `${n ? `<button class="pill glass" data-do="shots-send">${plural(n, 'Foto', 'Fotos')} senden</button>` : ''}<button class="pill glass" data-do="shot">Testfoto</button>`;
}
const allShots = () => [...shots, ...slips.flat()];
// Hat jemand einen Pfeil der Kamera verbessert, merkt sich die App die Bilder dieser Aufnahme, hoechstens von den letzten acht.
// Sie liegen nur im Arbeitsspeicher und gehen erst weg, wenn man sie selbst sendet. Der Name verraet, was die App sah und was richtig war.
function keepSlip(v) {
  const list = watch.album.slice(), name = `wurf${String(++slip).padStart(2, '0')}`, good = v.darts.map(d => label(d).replace(' ', '-')).join('_');
  Promise.all(list.map(a => a.photo)).then(all => {
    const files = all.flatMap((b, i) => b ? [new File([b], `${name}-${i}_${i ? list[i].text : 'richtig_' + good}.jpg`, { type: 'image/jpeg' })] : []);
    slips = [...slips, files].slice(-8);
  }, () => {});
}

const state = () => replay(S.current.config, S.current.throws);
const isBot = (g, i) => !!S.current.config.players[i].bot;
function canThrow() {
  if (now !== 'play' || !S.current) return false;
  if (fix !== null) return true;
  if (pending) return false;
  const g = state();
  return !g.over && !isBot(g, g.cur);
}

function addThrow(d, cam) { S.current.throws.push(d); settle(undefined, cam && d); }
// Einen Pfeil der laufenden Aufnahme austauschen. Endet sie dadurch frueher, fallen die Pfeile danach weg.
function swapThrow(d) {
  const list = S.current.throws.slice(), first = list.length - (hold ? hold.darts : state().visit).length, k = fix;
  if (seen.has(list[first + k])) wrong = true;
  list[first + k] = d;
  let n = first + 1;
  while (n < list.length && replay(S.current.config, list.slice(0, n)).visit.length) n++;
  S.current.throws = list.slice(0, n);
  fix = null; pending = null;
  settle(k);
}
// Was sagt die Ansage? Immer nur die Zahl: Punkte der Aufnahme, im Training die Treffer
function announce(g) {
  const v = g.lastVisit, x01 = isX01(g.mode), big = g.over || g.legWon !== null || (x01 && v.points === 180);
  speak(x01 ? v.points : v.hits, big ? 2 : x01 && v.points >= 100 ? 1 : 0);
}
// k: dieser Pfeil wurde verbessert, auto: diesen Pfeil hat die Kamera gerade erkannt
function settle(k, auto) {
  save();
  stopTimers();
  const g = state();
  const ended = g.visit.length === 0;
  hold = ended ? g.lastVisit : null;
  if (!isBot(g, ended ? g.lastVisit.player : g.cur)) watch.pull(ended);
  drawPlay(g);
  pop($$('.slot')[k ?? (ended ? g.lastVisit.darts.length : g.visit.length) - 1]);
  const wait = auto ? showHit(isX01(g.mode) || !auto.m ? value(auto) : (auto.m > 1 ? 'DT'[auto.m - 2] : '') + (auto.s === 25 ? 'Bull' : auto.s), label(auto), !auto.m) : 0;
  if (!ended) { if (isBot(g, g.cur)) nextTurn(g); return; }
  if (g.lastVisit.bust) shake($('.me'));
  if (isBot(g, g.lastVisit.player)) return endTurn(g, 1050);
  if (S.view === 'cam') announce(g); // mit Kamera sofort, nach einer Verbesserung noch einmal
  pending = g; later(askTurn, Math.max(260, wait)); // kurz warten, damit man den letzten Pfeil noch landen sieht
}

// Zwischenfenster nach der Aufnahme eines Menschen: pruefen, dann "Fertig" oder "Zurueck". Ohne Tipp geht es nach ein paar Sekunden weiter.
function askTurn() {
  const CONFIRM = confirmTime(), g = pending, v = g.lastVisit, x01 = isX01(g.mode), n = x01 ? v.points : v.hits;
  const sum = v.bust ? '<div class="sum bad">Überworfen</div>' : `<div class="sum">${n}<small>${x01 ? (n === 1 ? 'Punkt' : 'Punkte') : 'Treffer'}</small></div>`;
  openModal(`<div class="box glass turn" data-in role="dialog" aria-label="Aufnahme prüfen"><div class="row"><div class="grow"><div class="soft cut">${esc(g.players[v.player].name)}${x01 && g.legWon !== null ? ', Leg gewonnen' : ''}</div>${sum}</div>
    <div class="count" aria-hidden="true"><svg viewBox="0 0 48 48"><circle cx="24" cy="24" r="21.5"/><circle class="left" cx="24" cy="24" r="21.5" pathLength="100" style="animation-duration:${CONFIRM}s"/></svg><b>${CONFIRM}</b></div></div>
    <div class="darts">${v.darts.map((d, k) => `<button class="${d.m ? '' : 'no'}" data-do="slot" data-v="${k}" aria-label="${label(d)}, ändern">${label(d)}</button>`).join('')}</div>${S.view === 'cam' ? '<p class="soft">Falsch erkannt? Tippe auf den Pfeil.</p>' : ''}
    <div class="pair"><button class="pill fill" data-do="undo">Zurück</button><button class="pill solid" data-do="turn-ok">Fertig</button></div></div>`);
  asked = performance.now();
  for (let s = 1; s < CONFIRM; s++) later(() => { $('.count b', modal).textContent = CONFIRM - s; }, s * 1000);
  later(turnOk, CONFIRM * 1000);
}
function turnOk() {
  const g = pending;
  if (!g) return;
  pending = null; stopTimers(); closeModal();
  endTurn(g, 0);
}

// Aufnahme steht fest: ansagen, feiern, weiter zum Naechsten
function endTurn(g, wait) {
  const v = g.lastVisit, x01 = isX01(g.mode);
  if (S.view !== 'cam' || isBot(g, v.player)) announce(g); // sonst kam die Ansage schon
  const auto = v.darts.some(d => seen.has(d));
  if (!isBot(g, v.player)) { if (wrong || auto && v.darts.some(d => d.m && !seen.has(d))) keepSlip(v); wrong = false; } // verbessert, zurueckgenommen oder uebersehen
  if (g.over) {
    const names = joinNames(g.winners.map(i => g.players[i].name));
    burst(g.players.length === 1 ? 'Geschafft' : g.winners.length > 1 ? 'Unentschieden' : `${names} gewinnt`, 1900); wait = 1900;
    later(result, wait);
    return;
  }
  if (g.legWon !== null) { burst(`Leg für ${g.players[g.legWon].name}`, 1600); wait = 1600; }
  else if (x01 && v.points === 180) { burst('180', 1700); wait = 1700; }
  later(() => { hold = null; const n = state(); drawPlay(n); nextTurn(n); }, wait);
}

// Ist der Computer dran, wirft er. Sonst wartet die App auf eine Eingabe.
function nextTurn(g) {
  if (g.over) return;
  if (!isBot(g, g.cur)) return;
  later(() => {
    const n = state(), p = n.players[n.cur];
    addThrow(botThrow(p.bot, p.score, 3 - n.visit.length, S.current.config.doubleOut !== false));
  }, 850);
}

function humanThrow(d) {
  if (!canThrow()) return;
  if (fix !== null) return swapThrow(d);
  hold = null;

  watch.rebase();
  addThrow(d);
}

function drawPlay(g) {
  const c = S.current.config, x01 = isX01(g.mode);
  const i = hold ? hold.player : g.cur, p = g.players[i];
  const finished = hold && (g.legWon === i || (g.over && x01));
  const darts = hold ? hold.darts : g.visit;
  $('.playg').classList.toggle('locked', isBot(g, i) || g.over);
  $('#nm').textContent = p.name;
  $('#sm').textContent = x01 && c.legs > 1 ? plural(p.legs, 'Leg', 'Legs') : g.mode === 'double' ? `Runde ${Math.min(20, p.rounds + (hold ? 0 : 1))} von 20` : '';
  const pts = $('#pts');
  // Zu zweit hat auf dem iPad jeder seine Seite: Spieler 1 links, Spieler 2 rechts. Wer dran ist, wird gross.
  const flip = g.players.length === 2 && i === 1;
  $('.playg').classList.toggle('flip', flip);
  if (shown !== i && shown !== null) {
    delete pts.dataset.v;
    if (document.body.dataset.form === 'tablet' && S.view === 'board') { grow($('.me'), .5); if (g.players.length === 2) { grow($('.oth'), 1.8); [$('#slots'), $('.acts')].forEach(e => slide(e, flip ? 1 : -1)); } }
    else slide($('.me'));
  }
  shown = i;
  if (x01) countTo(pts, finished ? 0 : p.score);
  else { const t = Math.min(20, p.target - (hold && g.mode === 'double' ? 1 : 0)), text = g.mode === 'double' ? 'D' + t : String(t); if (pts.textContent !== text) { pts.textContent = text; pop(pts); } }
  const tip = $('#tip');
  tip.classList.toggle('bad', !!(hold && hold.bust) && fix === null);
  if (fix !== null) tip.textContent = 'Richtiges Feld antippen';
  else if (hold && x01) tip.textContent = finished ? 'Leg gewonnen' : hold.bust ? 'Überworfen' : plural(hold.points, 'Punkt', 'Punkte');
  else if (x01) { const way = checkout(p.score, 3 - g.visit.length, c.doubleOut !== false); tip.textContent = way ? way.map(label).join(', ') : ''; }
  else tip.textContent = g.mode === 'double' ? plural(p.hit, 'Treffer', 'Treffer') : plural(p.darts, 'Pfeil', 'Pfeile');
  const rest = g.players.map((q, k) => ({ q, k })).filter(o => o.k !== i);
  const o = $('#oth');
  o.className = 'oth' + (rest.length === 1 ? ' one' : rest.length > 2 ? ' many' : '');
  o.innerHTML = rest.map(({ q }) => `<div><span class="cut">${esc(q.name)}${x01 && c.legs > 1 && q.legs ? ` <small>${plural(q.legs, 'Leg', 'Legs')}</small>` : ''}</span><b>${x01 ? q.score : g.mode === 'double' ? q.hit : Math.min(20, q.target)}</b></div>`).join('');
  $('#slots').innerHTML = [0, 1, 2].map(k => darts[k] ? isBot(g, i) ? `<div class="slot full">${label(darts[k])}</div>` : `<button class="slot full${fix === k ? ' now' : ''}" data-do="slot" data-v="${k}" aria-label="${label(darts[k])}, ändern">${label(darts[k])}</button>` : `<div class="slot${!hold && fix === null && k === darts.length ? ' now' : ''}">Pfeil ${k + 1}</div>`).join('');
  drawMarks($('.dboard'), darts);
  setMult(mult);
  if (!hold && darts.length === 0) $('#live').textContent = `${p.name} ist dran`;
}
function setMult(m) {
  mult = m;
  $$('.segb button').forEach((b, k) => b.setAttribute('aria-pressed', k + 1 === m));
  $('.keys .bull')?.classList.toggle('off', m === 3);
}

// ---------- Ergebnis ----------
const mark = (list, high = true) => {
  const v = list.filter(x => x !== null), max = Math.max(...v), min = Math.min(...v);
  return x => x === null || max === min ? '' : x === (high ? max : min) ? 'p' : x === (high ? min : max) ? 'm' : '';
};
function table(head, rows, cols) {
  // cols: [{ get, high, text }]
  const marks = cols.map(c => mark(rows.map(c.get), c.high));
  return `<table><thead><tr><th></th>${head.map(h => `<th scope="col">${h}</th>`).join('')}</tr></thead><tbody>${rows.map((r, i) => `<tr><td class="cut">${r.link}</td>${cols.map((c, k) => { const v = c.get(r); return `<td class="${marks[k](v)}">${v === null ? '–' : c.text(v, r)}</td>`; }).join('')}</tr>`).join('')}</tbody></table>`;
}
const share = k => p => p.darts ? Math.round(p[k] / p.darts * 100) : null;
const percent = v => v + ' %';
function result() {
  const g = state(), x01 = isX01(g.mode), solo = g.players.length === 1;
  const names = joinNames(g.winners.map(i => g.players[i].name));
  const rows = g.players.map((p, i) => ({ ...p, link: x01 ? `<button class="cut" data-do="g-heat" data-v="${i}">${esc(p.name)}</button>` : esc(p.name) }));
  let html;
  if (x01) html = table(['Schnitt', 'Bester Wurf', 'Triple', 'Double', 'Daneben'], rows, [
    { get: p => p.darts ? Math.round(average(p) * 10) / 10 : null, high: true, text: v => num(v) },
    { get: p => p.darts ? p.best : null, high: true, text: v => v },
    { get: share('tri'), high: true, text: percent }, { get: share('dbl'), high: true, text: percent }, { get: share('miss'), high: false, text: percent }]);
  else if (g.mode === 'clock') html = table(['Feld erreicht', 'Pfeile', 'Trefferquote'], rows, [
    { get: p => Math.min(20, p.target), high: true, text: v => v }, { get: p => p.darts, high: false, text: v => v }, { get: share('hit'), high: true, text: percent }]);
  else html = table(['Treffer', 'Pfeile', 'Trefferquote'], rows, [
    { get: p => p.hit, high: true, text: v => v }, { get: p => p.darts, high: false, text: v => v }, { get: share('hit'), high: true, text: percent }]);
  doSync();
  show('result', `<div class="page"><div class="top" data-in><h1 class="cut">${solo ? 'Geschafft' : g.winners.length > 1 ? 'Unentschieden' : esc(names) + ' gewinnt'}</h1><div class="row"><button class="pill glass" data-do="res-undo">Zurück</button><button class="pill glass" data-do="res-done">Fertig</button><button class="pill solid" data-do="res-again">Nochmal</button></div></div>
    <div class="tablebox glass" data-in>${html}</div></div>`);
}
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
function commit() {
  if (!S.current) return null;
  const { config } = S.current, g = state();
  if (g.over) store.record(S, config, g, today());
  S.current = null;
  save(); doSync();
  return config;
}
// Steht ein fertiges Spiel noch auf dem Bildschirm, zaehlt es schon mit. "Zurueck" nimmt es auch auf den anderen Geraeten wieder heraus.
function live() {
  const g = S.current && state();
  if (!g?.over) return S;
  const s = structuredClone(S);
  store.record(s, S.current.config, g, today());
  return s;
}
const all = () => store.totals(live());

// ---------- Training ----------
function train(dir = 0) {
  const who = trainPlayers(), done = all().best;
  const card = (m, text) => { const b = who.length === 1 && done[who[0].name]?.[m]; return `<div class="tcard glass" data-in><h1>${MODES[m]}</h1><p>${text}</p>${b ? `<div style="font-weight:500">Bestes Spiel: ${bestText(m, b.value)}</div>` : ''}<button class="pill solid" data-do="t-start" data-v="${m}">Start</button></div>`; };
  show('train', `<div class="page"><div class="top" data-in><h1>Training</h1><button class="pill glass" data-do="t-players" style="max-width:60%"><span class="cut" style="display:block">${esc(joinNames(who.map(p => p.name)))}</span></button></div>
    <div class="two">${card('clock', 'Triff die Felder 1 bis 20 der Reihe nach. Single, Double und Triple zählen gleich.')}${card('double', 'Drei Pfeile auf jedes Double von 1 bis 20. Jeder Treffer zählt.')}</div></div>`, { withTabs: true, dir });
}
function trainPlayers() {
  const p = S.config ? people(S.config) : [];
  return p.length ? p : [{ name: S.names[0] }];
}
const bestText = (m, v) => m === 'double' ? plural(v, 'Treffer', 'Treffer') : plural(v, 'Pfeil', 'Pfeile');

// ---------- Statistik ----------
let who = null;
const MORE = `<button class="round glass" data-do="data" aria-label="Abgleichen und Zurücksetzen">${ic('more')}</button>`;
const emptyPage = (title, text) => `<div class="page"><div class="top" data-in><h1>${title}</h1>${MORE}</div><div class="empty glass" data-in><h1>Noch keine Spiele</h1><p>${text}</p><button class="pill solid" data-do="tab" data-v="home">Zum Spiel</button></div></div>`;
function statBody(p, head) {
  return `<div class="stat"><div class="left"><div class="top" data-in>${head}</div><div data-in><div class="nums"><div><div class="soft">Durchschnitt, 3 Pfeile</div><div class="a">${num(average(p))}</div></div><div style="text-align:right"><div class="soft">Bester Wurf</div><div class="b">${p.best}</div></div></div>
    <div class="quota glass">${[['Triple', p.tri], ['Double', p.dbl], ['Daneben', p.miss]].map(([t, v]) => `<div><span>${t}</span><b>${pct(v, p.darts)}</b><span>${plural(v, 'Pfeil', 'Pfeile')}</span></div>`).join('')}</div></div></div><div data-in>${heatHTML(p.hits)}</div></div>`;
}
function stats(dir = 0) {
  const sum = all().stats, names = S.names.filter(n => sum[n]);
  if (!names.length) return show('stats', emptyPage('Statistik', 'Nach deinem ersten Spiel mit 501 oder 301 siehst du hier deine Werte.'), { withTabs: true, dir });
  if (!names.includes(who)) who = names[0];
  show('stats', `<div class="page">${statBody(sum[who], `<h1>Statistik</h1><div class="names glass">${names.map(n => `<button data-do="who" data-v="${esc(n)}" aria-pressed="${n === who}">${esc(n)}</button>`).join('')}</div>${MORE}`)}</div>`, { withTabs: true, dir });
  const box = $('.names'), on = $('.names [aria-pressed=true]');
  box.scrollLeft = on.offsetLeft - box.offsetLeft - 20;
}

// ---------- Historie ----------
function best(dir = 0) {
  const games = all().best, names = S.names.filter(n => games[n]);
  if (!names.length) return show('best', emptyPage('Historie', 'Hier steht später das beste Spiel von jedem Spieler.'), { withTabs: true, dir });
  const rows = names.map(n => ({ n, link: esc(n) }));
  const order = ['501', '301', 'clock', 'double'];
  const col = m => ({ get: r => games[r.n][m]?.value ?? null, high: m === 'double', text: (v, r) => `<button data-do="b-info" data-v="${m}" data-n="${esc(r.n)}">${bestText(m, v)}</button>` });
  show('best', `<div class="page"><div class="top" data-in><h1>Historie</h1><div class="row"><span class="soft">Bestes Spiel pro Spieler</span>${MORE}</div></div><div class="tablebox glass" data-in>${table(order.map(m => MODES[m]), rows, order.map(col))}</div></div>`, { withTabs: true, dir });
}

// ---------- Zuruecksetzen und Abgleich ----------
const CLOSE = `<button class="round fill" data-do="close" aria-label="Schließen">${ic('x')}</button>`;
const box = (title, body) => `<div class="box glass" data-in style="width:min(100%,31rem)" role="dialog" aria-label="${title}"><div class="top"><h1>${title}</h1>${CLOSE}</div>${body}</div>`;
function askReset() {
  openModal(box('Alles auf 0 setzen?', `<p class="say">Die Statistik und die Historie von allen Spielern werden gelöscht${sync.connected(S) ? ', auch auf deinen anderen Geräten' : ''}. ${S.current ? 'Das angefangene Spiel ebenso. ' : ''}Deine Spieler bleiben. Das lässt sich nicht rückgängig machen.</p>
    <div class="pair"><button class="pill fill" data-do="close">Abbrechen</button><button class="pill danger" data-do="reset-yes">Auf 0 setzen</button></div>`));
}

let link = null; // offenes Fenster zum Abgleich: { step, error, wait }
let online = true;
function openSync() { link = { step: '', error: '', wait: false }; drawSync(true); doSync(); }
function drawSync(first) {
  const { step, error, wait } = link, on = sync.connected(S), off = wait ? 'disabled' : '';
  const when = S.sync?.at ? new Date(S.sync.at).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }) : '';
  const html = on && step === 'leave' ? box('Gerät trennen?', `<p class="say">Auf diesem Gerät kommen dann keine neuen Ergebnisse mehr an. Zum erneuten Verbinden brauchst du den Code. Er steht auf deinem anderen Gerät.</p>
      <div class="pair"><button class="pill fill" data-do="sync-step" data-v="">Abbrechen</button><button class="pill danger" data-do="sync-leave">Trennen</button></div>`)
    : on && step === 'code' ? box('Dein Code', `<p class="code">${S.sync.code}</p><p class="say">Gib ihn auf dem anderen Gerät ein: Statistik öffnen, auf die drei Punkte tippen, dann auf „Abgleich“. Zeig den Code niemandem.</p>
      <div class="pair"><button class="pill fill" data-do="sync-copy">Kopieren</button><button class="pill solid" data-do="sync-step" data-v="">Fertig</button></div>`)
    : on ? box('Abgleich ist an', `<p class="say">${online ? `Deine Geräte teilen sich Spieler, Statistik und Historie. ${when ? `Zuletzt abgeglichen um ${when} Uhr.` : ''}` : 'Gerade keine Verbindung. Die App versucht es von selbst wieder.'}</p>
      <div class="pair"><button class="pill fill" data-do="sync-step" data-v="leave">Gerät trennen</button><button class="pill solid" data-do="sync-step" data-v="code">Code anzeigen</button></div>`)
    : box('Abgleich', `<p class="say">Ergebnisse von iPhone und iPad zusammenzählen. Alles wird verschlüsselt übertragen.</p>
      <form class="row" style="margin-top:1rem" data-form-do="join"><input class="field grow" name="n" maxlength="40" autocomplete="off" autocapitalize="characters" autocorrect="off" spellcheck="false" placeholder="Code vom anderen Gerät" aria-label="Code vom anderen Gerät" aria-describedby="se" ${off}><button class="pill solid" ${off}>Verbinden</button></form>
      <p class="err" id="se" aria-live="polite" style="margin-bottom:.6rem">${error}</p><button class="pill fill" style="width:100%" data-do="sync-new" ${off}>${wait ? 'Einen Moment …' : 'Noch kein Code? Hier erstellen'}</button>`);
  if (first) openModal(html); else modal.innerHTML = html;
}
const PROBLEM = { netz: 'Keine Verbindung. Bitte versuch es gleich noch einmal.', code: 'Dieser Code passt nicht. Bitte prüf ihn noch einmal.',
  belegt: 'Es gibt schon einen Code. Du findest ihn auf deinem ersten Gerät.' };
async function connect(how, next) {
  const mine = link;
  link.wait = true; link.error = ''; drawSync();
  const problem = await how().catch(() => 'netz');
  save();
  if (!problem) doSync();
  if (link !== mine || !$('.box', modal)) return;
  link = { step: problem ? '' : next, error: PROBLEM[problem] || '', wait: false }; drawSync();
}
// Laeuft beim Oeffnen, nach jeder Aenderung und alle 20 Sekunden. Im Spiel nie, damit nichts stockt.
function doSync() {
  let old = JSON.stringify([S.names, all()]);
  sync.run(S, ok => {
    online = ok; save();
    const fresh = JSON.stringify([S.names, all()]), changed = fresh !== old;
    old = fresh;
    if (modal.classList.contains('on')) { stale ||= changed; if (link && !link.wait && !link.step && sync.connected(S)) drawSync(); }
    else if (changed && now === tab) openTab(tab);
  }, live);
}

// ---------- Alle Tipps auf Knoepfe ----------
const actions = {
  tab: v => { openTab(v); if ((v === 'stats' || v === 'best') && Date.now() - (S.sync?.at || 0) > 2000) doSync(); },
  data: () => openModal(box('Deine Daten', `<div class="list inset">${sync.available() ? `<button class="li" data-do="sync"><span>Abgleich</span><span class="row soft">${sync.connected(S) ? 'An' : 'Aus'}${ic('right')}</span></button>` : ''}
    <button class="li" data-do="reset"><span>Statistik zurücksetzen</span><span class="soft">${ic('right')}</span></button></div>`)),
  reset: () => askReset(),
  'reset-yes': () => { store.reset(S); save(); closeModal(); openTab(tab); doSync(); },
  sync: () => openSync(),
  'sync-step': v => { link.step = v; drawSync(); },
  'sync-new': () => connect(() => sync.create(S, save), 'code'),
  'sync-copy': (v, b) => navigator.clipboard.writeText(S.sync.code).then(() => { b.textContent = 'Kopiert'; }, () => { b.textContent = 'Geht hier nicht'; }),
  'sync-leave': () => { sync.leave(S); save(); link.step = ''; drawSync(); },
  setup: () => setup(),
  start: () => startGame({ ...structuredClone(S.config), start: 0 }),
  resume: () => play(),
  mode: v => { draft.mode = v; drawSetup(); },
  legs: v => { draft.legs = Math.min(9, Math.max(1, draft.legs + Number(v))); drawSetup(); },
  dout: () => { draft.doubleOut = !draft.doubleOut; drawSetup(); },
  voice: v => { S.voice = v; trySound(); },
  caller: v => { S.caller = v; trySound(); },
  view: v => { S.view = v; save(); drawViews(); },
  players: () => openPlayers(draft.players, true, l => { draft.players = l; drawSetup(); }),
  'setup-start': () => { draft.players = there(draft.players); if (!people(draft).length) { drawSetup(); return actions.players(); } S.config = structuredClone(draft); startGame({ ...draft, start: 0 }); },
  'p-toggle': v => {
    const i = pick.list.findIndex(p => !p.bot && p.name === v);
    if (i >= 0) pick.list.splice(i, 1);
    else if (pick.list.length >= MAX) return drawPlayers(false, `Es können höchstens ${MAX} mitspielen.`);
    else pick.list.push({ name: v });
    drawPlayers();
  },
  'p-bot': () => {
    const i = pick.list.findIndex(p => p.bot);
    if (i >= 0) pick.list.splice(i, 1);
    else if (pick.list.length >= MAX) return drawPlayers(false, `Es können höchstens ${MAX} mitspielen.`);
    else pick.list.push({ name: 'Computer', bot: 'mittel' });
    drawPlayers();
  },
  'p-level': v => { pick.list.find(p => p.bot).bot = v; drawPlayers(); },
  'p-edit': () => { pick.edit = !pick.edit; pick.ask = null; drawPlayers(); },
  'p-del': v => {
    if (S.names.length === 1) return drawPlayers(false, 'Mindestens ein Spieler muss bleiben.');
    if (pick.ask !== v) { pick.ask = v; return drawPlayers(); }
    store.removePlayer(S, v); pick.list = pick.list.filter(p => p.bot || p.name !== v); pick.ask = null; save(); drawPlayers(); doSync();
  },
  'p-done': () => {
    pick.list = there(pick.list);
    if (!pick.list.some(p => !p.bot)) return drawPlayers(false, 'Wähle mindestens einen Spieler aus.');
    const { done, list } = pick; closeModal(); done(list);
  },
  leave: () => { closeModal(); openTab('home'); doSync(); },
  fit: () => fit(),
  'fit-leave': () => fitted ? play() : actions.leave(),
  'fit-ok': () => { S.cam = aim; fitted = true; watch.renew(noneYet()); save(); play(); },
  'fit-turn': () => { const v = $('.frame video'); aim.turn = (aim.turn + 1) % 4; aim.pts = camera.firstPoints(v, aim.turn); redraw(); findIt(); },
  'fit-retry': () => { $('.fit .wait').innerHTML = '<p class="soft">Kamera startet …</p>'; camera.retry(); },
  'fit-without': () => { S.view = 'board'; save(); play(); },
  shot: async (v, b) => {
    b.disabled = true;
    const file = await camera.photo(aim.turn, `darts-${String(shots.length + 1).padStart(2, '0')}.jpg`).catch(() => null);
    if (file) shots.push(file);
    if (now === 'fit') { drawShots(); pop($('[data-do=shots-send]')); }
  },
  'shots-send': () => navigator.share({ files: allShots() }).then(() => { shots = []; slips = []; if (now === 'fit') drawShots(); }, () => {}), // abgebrochen: Fotos behalten
  key: (v, b) => {
    if (!canThrow()) return;
    const s = Number(v), m = mult;
    if (s === 25 && m === 3) return shake(b);
    b.classList.add('hit'); setTimeout(() => b.classList.remove('hit'), 90);
    mult = 1;
    humanThrow({ s, m });
  },
  mult: v => { if (canThrow()) setMult(Number(v) === mult ? 1 : Number(v)); },
  miss: () => { mult = 1; humanThrow({ s: 0, m: 0 }); },
  'turn-ok': () => turnOk(),
  // Pfeil antippen: danach zaehlt das naechste Feld fuer ihn. Noch einmal antippen bricht ab.
  slot: v => {
    if (!pending && (hold || !canThrow())) return;
    hideHit();
    if (pending && fix === null) { stopTimers(); closeModal(); }
    fix = fix === Number(v) ? null : Number(v); mult = 1;
    if (fix === null && pending) { drawPlay(pending); return askTurn(); }
    drawPlay(pending || state());
  },
  undo: () => {
    const before = S.current.throws;
    S.current.throws = undo(S.current.config, before);
    if (S.current.throws.length === before.length) return;
    if (seen.has(before[S.current.throws.length])) wrong = true;
    save(); stopTimers(); hideHit(); hideBurst(); if (pending) { pending = null; closeModal(); } hold = null; fix = null; mult = 1;
    watch.pull(false); // die Aufnahme geht weiter, auch wenn die Kamera schon auf das Ziehen gewartet hat
    const g = state(); drawPlay(g); nextTurn(g);
  },
  'res-undo': () => { S.current.throws = undo(S.current.config, S.current.throws); save(); watch.pull(false); play(); },
  'res-done': () => { commit(); openTab('home'); },
  'res-again': () => { const c = commit(), players = there(c.players); if (!people({ players }).length) return openTab('home'); startGame({ ...c, players, start: ((c.start || 0) + 1) % players.length }); },
  'g-heat': v => { const p = state().players[Number(v)]; openModal(`<div class="box glass" data-in style="width:min(100%,44rem)" role="dialog" aria-label="Spiel von ${esc(p.name)}">${statBody(p, `<button class="round fill" data-do="close" aria-label="Schließen">${ic('x')}</button><h1 class="cut grow">${esc(p.name)}</h1>`)}</div>`); },
  close: () => closeModal(),
  't-start': v => startGame({ mode: v, legs: 1, doubleOut: true, players: structuredClone(trainPlayers()), start: 0 }),
  't-players': () => openPlayers(trainPlayers(), false, l => {
    const c = S.config || defaultConfig(S.names[0]);
    S.config = { ...c, players: [...l, ...c.players.filter(p => p.bot)].slice(0, MAX) }; save(); train();
  }),
  who: v => { who = v; stats(); },
  'b-info': (m, b) => {
    const n = b.dataset.n, r = all().best[n][m], [y, mo, d] = r.date.split('-').map(Number);
    const day = new Date(y, mo - 1, d).toLocaleDateString('de-DE', { day: 'numeric', month: 'long', year: 'numeric' });
    openModal(`<div class="box glass" data-in style="width:min(100%,24rem)" role="dialog" aria-label="Bestes Spiel"><div class="top"><h1 class="cut">${esc(n)}</h1><button class="round fill" data-do="close" aria-label="Schließen">${ic('x')}</button></div><div class="soft" style="margin-top:.6rem">${MODES[m]}</div><div style="font-size:3.4rem;font-weight:600;letter-spacing:-.04em">${bestText(m, r.value)}</div>${isX01(m) ? `<div style="font-size:1.15rem;font-weight:500">Schnitt ${num(Number(m) / r.value * 3)}</div>` : ''}<div class="soft" style="margin-top:.4rem">${day}${r.vs.length ? ', gegen ' + esc(joinNames(r.vs)) : ''}</div></div>`);
  },
};
document.addEventListener('click', e => {
  if (pending && modal.contains(e.target) && (e.target === modal || performance.now() - asked < 350)) return; // ein doppelter Tipp auf den letzten Pfeil darf hier nichts ausloesen
  if (e.target === modal) { if (!pick || !$('.chips', modal)) closeModal(); return; }
  const b = e.target.closest('[data-do]');
  if (b && !b.disabled) actions[b.dataset.do]?.(b.dataset.v, b);
});
for (const t of ['pointerup', 'touchend']) document.addEventListener(t, resumeVoice); // holt den Ton zurueck, falls das Geraet ihn angehalten hat
document.addEventListener('submit', e => {
  e.preventDefault();
  const f = e.target, input = f.elements.n;
  if (f.dataset.formDo === 'join') {
    const code = sync.readCode(input.value);
    input.blur();
    if (code) connect(() => sync.join(S, code), ''); else $('#se').textContent = 'Ein Code hat 20 Zeichen. Da fehlt noch etwas.';
    return;
  }
  const [n, error] = checkName(input.value);
  if (f.dataset.formDo === 'welcome') {
    if (error) { $('#e').textContent = error; return input.focus(); }
    store.addPlayer(S, n); S.config = defaultConfig(n); save(); input.blur(); home();
  } else {
    if (error) { $('#pe').textContent = error; return; }
    store.addPlayer(S, n); save(); doSync();
    if (pick.list.length < MAX) { pick.list.push({ name: n }); drawPlayers(); } else drawPlayers(false, `${n} ist gespeichert. Es können höchstens ${MAX} mitspielen.`);
  }
});
document.addEventListener('input', e => { const x = e.target.closest('form')?.parentElement.querySelector('.err'); if (x) x.textContent = ''; });
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return stopSample();
  if (busy()) stayOn();
  if (now !== 'play') doSync();
});
addEventListener('online', () => { if (now !== 'play') doSync(); });
setInterval(() => { if (!document.hidden && now !== 'play') doSync(); }, 20000);
document.addEventListener('contextmenu', e => e.preventDefault());
document.addEventListener('gesturestart', e => e.preventDefault());

navigator.storage?.persist?.().catch(() => {});
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.search.includes('sw'))) {
  const old = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register('sw.js').catch(() => {});
  // Neue Fassung geladen: gleich zeigen, aber nie mitten im Spiel
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (old && now === 'home') location.reload(); });
  // Alle Ansagen auf das Geraet holen, damit sie auch ohne Internet gehen
  navigator.serviceWorker.ready.then(async () => {
    const c = await caches.open('darts-ton-1');
    for (const f of ['ruhig-de', 'turnier-de', 'ruhig-en', 'turnier-en']) if (!await c.match(`ton/${f}.bin`)) await c.add(`ton/${f}.bin`);
  }).catch(() => {});
}
home();
doSync();
