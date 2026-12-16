// ================= Krill Dive — a birthday trivia game =================

// ---- Rarity tiers (each point = 10 m of depth) ----
const TIERS = [
  { key: 'plankton',  name: 'Plankton',          pts: 10,  color: '#7ee0a1', emoji: '🟩', dur: 1100, ease: 'sine',  blurb: 'The answer everybody gave.' },
  { key: 'clever',    name: 'Too Clever',        pts: 15,  color: '#ffa76b', emoji: '🟧', dur: 1300, ease: 'sine',  blurb: 'Everyone thought they were being original.' },
  { key: 'schooler',  name: 'Schooler',          pts: 30,  color: '#5ab0ff', emoji: '🟦', dur: 1700, ease: 'cubic', blurb: 'A solid answer with plenty of company.' },
  { key: 'rare',      name: 'Rare',              pts: 60,  color: '#ff6b8b' , emoji: '🟥', dur: 2200, ease: 'cubic', blurb: 'Not many people went there.' },
  { key: 'deepcut',   name: 'Deep Cut',          pts: 85,  color: '#b48cff', emoji: '🟪', dur: 2700, ease: 'back',  blurb: 'Seriously obscure. Respect.' },
  { key: 'krillion',  name: 'One in a Krillion', pts: 100, color: '#ffd166', emoji: '⭐', dur: 3300, ease: 'back',  blurb: 'The rarest catch in the sea.' },
];
const TIER_ALIASES = {
  plankton: 0, 'too clever': 1, clever: 1, schooler: 2, school: 2, rare: 3,
  'deep cut': 4, deepcut: 4, deep: 4, 'one in a krillion': 5, 'one in krillion': 5, krillion: 5,
};
const ZONES = [
  { name: 'Sunlight Zone', from: 0 }, { name: 'Twilight Zone', from: 200 },
  { name: 'Midnight Zone', from: 1000 }, { name: 'Abyssal Zone', from: 4000 }, { name: 'Hadal Zone', from: 6000 },
];
const CREATURES = [
  { d: 30, e: '🐠', s: 34 }, { d: 90, e: '🐢', s: 44 }, { d: 160, e: '🐬', s: 52 }, { d: 300, e: '🐟', s: 30 },
  { d: 450, e: '🐡', s: 34 }, { d: 700, e: '🦑', s: 46 }, { d: 950, e: '🪼', s: 40 }, { d: 1400, e: '🦈', s: 60 },
  { d: 2000, e: '🐋', s: 80 }, { d: 2700, e: '🐙', s: 50 }, { d: 3400, e: '🪼', s: 36 }, { d: 4300, e: '🦐', s: 34 },
  { d: 5100, e: '🐡', s: 30 }, { d: 5900, e: '🦑', s: 54 }, { d: 6600, e: '🦀', s: 34 },
];

const PX = 1.15;           // world pixels per meter
const SURFACE = 230;       // px of sky above the waterline
const KRILL_OFFSET = 70;   // krill sits this far below the waterline at 0 m
const KRILL_SCREEN = 0.34; // krill's fixed vertical position on screen (fraction of height)
const $ = id => document.getElementById(id);

// ---------------- Questions & settings (read from index.html) ----------------
function readQuestions() {
  const text = document.getElementById('questions').textContent;
  const qs = []; let cur = null;
  text.split('\n').forEach(raw => {
    const line = raw.trim();
    if (!line || line.startsWith('#')) return;
    if (line.startsWith('?')) { cur = { prompt: line.slice(1).trim(), answers: '' }; qs.push(cur); }
    else if (cur) cur.answers += line + '\n';
  });
  return qs.filter(q => q.prompt && parseAnswers(q.answers).length);
}
const cfg = document.body.dataset;
const SETTINGS = {
  seconds: parseInt(cfg.seconds, 10) || 25,
  perRound: cfg.perRound !== undefined ? Math.max(0, parseInt(cfg.perRound, 10) || 0) : 7,
  shuffle: (cfg.shuffle || 'yes').toLowerCase() !== 'no',
};
const TITLE = $('home-title').textContent.trim();
const MESSAGE = $('home-message').textContent.trim();

let game = null;
let camDepth = 0, worldMax = 7000;

// ---------------- Answer matching ----------------
function normalize(s) {
  return String(s).toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/['’]/g, '').replace(/&/g, ' and ')
    .replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim()
    .replace(/^(the|a|an) /, '');
}
function lev(a, b) {
  const dp = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = dp[0]; dp[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = dp[j];
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = tmp;
    }
  }
  return dp[b.length];
}
function tierFromToken(tok) {
  if (/^\d+$/.test(tok)) return Math.min(6, Math.max(1, parseInt(tok, 10))) - 1;
  const n = normalize(tok);
  return n in TIER_ALIASES ? TIER_ALIASES[n] : null;
}
// Line format:  Answer; alias; alias | tier   (tier = 1-6 or a tier name)
function parseAnswers(text) {
  return (text || '').split('\n').map(l => l.trim()).filter(Boolean).map(line => {
    let tier = 0, namesPart = line;
    const m = line.match(/^(.*?)\s*\|\s*([^|]+?)\s*$/);
    if (m) { namesPart = m[1]; const t = tierFromToken(m[2]); if (t !== null) tier = t; }
    const names = namesPart.split(';').map(s => s.trim()).filter(Boolean);
    if (!names.length) return null;
    return { display: names[0], keys: names.map(normalize).filter(Boolean), tier };
  }).filter(Boolean);
}
function findMatch(g, answers) {
  for (const a of answers) if (a.keys.includes(g)) return a;
  let best = null, bestD = Infinity;
  for (const a of answers) for (const k of a.keys) {
    const allow = k.length >= 9 ? 2 : k.length >= 5 ? 1 : 0;
    if (!allow || Math.abs(k.length - g.length) > allow) continue;
    const d = lev(g, k);
    if (d <= allow && d < bestD) { best = a; bestD = d; }
  }
  return best;
}

// ---------------- The ocean world ----------------
const depthToY = d => SURFACE + d * PX;
function el(tag, cls, parent, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  if (parent) parent.appendChild(e);
  return e;
}
function buildWorld(maxDepth) {
  worldMax = maxDepth;
  const w = $('world'); w.innerHTML = '';
  const y = depthToY, H = y(maxDepth) + 700;
  w.style.height = H + 'px';
  w.style.background = `linear-gradient(180deg,
    #d9f1fa 0px, #b4e1f0 ${SURFACE * 0.85}px, #9fd6ea ${SURFACE}px,
    #3fc4e2 ${SURFACE + 1}px, #1b92cc ${y(150)}px, #1063a8 ${y(500)}px, #0b3d7e ${y(1000)}px,
    #072252 ${y(2200)}px, #041133 ${y(4000)}px, #02061b ${y(6000)}px, #01020b ${y(maxDepth)}px, #000 ${H}px)`;

  // sky decorations
  [['☁️', 8, 40, 46], ['☁️', 70, 70, 60], ['☁️', 40, 20, 34], ['🎈', 86, 30, 38], ['🎈', 14, 110, 30]].forEach(([e, l, t, s]) => {
    const c = el('div', 'sky-deco', w, e);
    c.style.left = l + '%'; c.style.top = t + 'px'; c.style.fontSize = s + 'px';
  });
  const boat = el('div', 'boat', w, '⛵'); boat.style.top = (SURFACE - 52) + 'px';

  // waves + light rays
  const w2 = el('div', 'waves back', w); w2.style.top = (SURFACE - 34) + 'px';
  const w1 = el('div', 'waves', w); w1.style.top = (SURFACE - 26) + 'px';
  const rays = el('div', 'rays', w); rays.style.top = SURFACE + 'px';

  // marine snow + bioluminescence
  const glowColors = ['#7ff9ff', '#9dffb0', '#ff9ef0', '#b9a8ff'];
  for (let i = 0; i < 260; i++) {
    const d = 120 + Math.random() * (maxDepth - 120);
    const glow = d > 900 && Math.random() < 0.35;
    const p = el('div', glow ? 'glow' : 'snow', w);
    p.style.top = y(d) + 'px'; p.style.left = Math.random() * 100 + '%';
    if (glow) { p.style.color = glowColors[i % 4]; p.style.animationDelay = -Math.random() * 4 + 's'; }
  }

  // zones
  ZONES.filter(z => z.from < maxDepth).forEach((z, i, arr) => {
    if (z.from > 0) { const line = el('div', 'zone-line', w); line.style.top = y(z.from) + 'px'; }
    const lab = el('div', 'zone', w, z.name);
    const to = arr[i + 1] ? arr[i + 1].from : maxDepth;
    el('small', null, lab, `${z.from.toLocaleString()}–${to.toLocaleString()} m`);
    lab.style.top = (y(z.from) + 16) + 'px';
  });

  // depth ruler
  for (let d = 100; d <= maxDepth; d += 100) {
    const t = el('div', 'tick' + (d % 500 === 0 ? ' major' : ''), w);
    t.style.top = y(d) + 'px';
    if (d % 500 === 0) el('span', null, t, d.toLocaleString() + ' m');
  }

  // creatures
  CREATURES.filter(c => c.d < maxDepth - 100).forEach((c, i) => {
    const cr = el('div', 'creature' + (i % 2 ? ' rev' : '') + (c.d > 1000 ? ' deep' : ''), w);
    cr.style.top = y(c.d) + 'px';
    cr.style.animationDuration = 16 + Math.random() * 18 + 's';
    cr.style.animationDelay = -Math.random() * 30 + 's';
    const inner = el('span', null, cr, c.e); inner.style.fontSize = c.s + 'px';
  });

  // trench floor
  const floor = el('div', 'seabed', w); floor.style.top = (y(maxDepth) - 30) + 'px';
  el('div', 'floor-label', floor, `Trench floor · ${maxDepth.toLocaleString()} m`);
  ['🪸', '🎁', '🪸', '🦀', '🐚'].forEach((e, i) => {
    const d = el('span', 'floor-deco', floor, e); d.style.left = (12 + i * 19) + '%';
    if (e === '🎁') d.classList.add('gift');
  });
}
function setCamera(d) {
  camDepth = d;
  const cam = depthToY(d) + KRILL_OFFSET - window.innerHeight * KRILL_SCREEN;
  $('world').style.transform = `translate3d(0, ${-cam}px, 0)`;
  const glow = Math.min(1, Math.max(0, (d - 800) / 3000));
  $('krill').style.setProperty('--glow', glow.toFixed(2));
}
window.addEventListener('resize', () => setCamera(camDepth));

// ---------------- Animation helpers ----------------
const EASES = {
  sine: t => -(Math.cos(Math.PI * t) - 1) / 2,
  cubic: t => t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2,
  back: t => { const c1 = 1.4, c2 = c1 * 1.525; return t < 0.5 ? (Math.pow(2 * t, 2) * ((c2 + 1) * 2 * t - c2)) / 2 : (Math.pow(2 * t - 2, 2) * ((c2 + 1) * (t * 2 - 2) + c2) + 2) / 2; },
};
function tween(from, to, dur, ease, onFrame, onDone) {
  const start = performance.now(), f = EASES[ease] || EASES.cubic;
  const step = now => {
    const p = Math.min(1, (now - start) / dur);
    onFrame(from + (to - from) * f(p));
    if (p < 1) requestAnimationFrame(step); else if (onDone) onDone();
  };
  requestAnimationFrame(step);
}
function setHudDepth(d) { $('hud-depth').textContent = Math.max(0, Math.round(d)).toLocaleString(); }
function krillCenter() {
  const r = $('krill').getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}
function bubbles(n, spread = 40) {
  const { x, y } = krillCenter();
  for (let i = 0; i < n; i++) {
    const b = el('span', 'fxb', $('fx'));
    const s = 5 + Math.random() * 12;
    b.style.width = b.style.height = s + 'px';
    b.style.left = (x - 20 + (Math.random() - 0.5) * spread) + 'px';
    b.style.top = (y + (Math.random() - 0.5) * spread) + 'px';
    b.style.setProperty('--dx', (Math.random() - 0.5) * 60 + 'px');
    b.style.setProperty('--dy', -(120 + Math.random() * 220) + 'px');
    b.style.setProperty('--t', 0.9 + Math.random() * 0.9 + 's');
    b.style.animationDelay = Math.random() * 0.25 + 's';
    setTimeout(() => b.remove(), 2400);
  }
}
function burst(colors, n = 28, emojis = null) {
  const { x, y } = krillCenter();
  for (let i = 0; i < n; i++) {
    const useEmoji = emojis && i % 3 === 0;
    const p = el('span', useEmoji ? 'spark emoji' : 'spark', $('fx'), useEmoji ? emojis[i % emojis.length] : null);
    const ang = (i / n) * Math.PI * 2 + Math.random() * 0.3, dist = 90 + Math.random() * 160;
    p.style.left = x + 'px'; p.style.top = y + 'px';
    p.style.setProperty('--c', colors[i % colors.length]);
    p.style.setProperty('--dx', Math.cos(ang) * dist + 'px');
    p.style.setProperty('--dy', Math.sin(ang) * dist + 'px');
    setTimeout(() => p.remove(), 1400);
  }
}
function school() {
  const { y } = krillCenter();
  const wrap = el('div', 'school', $('fx'));
  for (let i = 0; i < 14; i++) {
    const f = el('span', null, wrap, '🐟');
    f.style.top = (y - 90 + Math.random() * 180) + 'px';
    f.style.animationDelay = Math.random() * 0.5 + 's';
    f.style.fontSize = 18 + Math.random() * 14 + 'px';
  }
  setTimeout(() => wrap.remove(), 2600);
}
function flash(color) {
  const f = $('flash'); f.style.background = color;
  f.classList.remove('on'); void f.offsetWidth; f.classList.add('on');
}
function shake(big) {
  const v = document.body;
  v.classList.remove('shake', 'shake-big'); void v.offsetWidth;
  v.classList.add(big ? 'shake-big' : 'shake');
  setTimeout(() => v.classList.remove('shake', 'shake-big'), 700);
}
function speedLines(on, color) {
  const s = $('speedlines');
  if (color) s.style.setProperty('--sl', color);
  s.classList.toggle('on', on);
}
function makeSpeedLines() {
  const s = $('speedlines');
  for (let i = 0; i < 26; i++) {
    const l = el('span', null, s);
    l.style.left = Math.random() * 100 + '%';
    l.style.height = 60 + Math.random() * 140 + 'px';
    l.style.animationDuration = 0.35 + Math.random() * 0.4 + 's';
    l.style.animationDelay = -Math.random() + 's';
  }
}
function showBanner(name, sub, color, key, ms) {
  const b = $('banner');
  $('banner-name').textContent = name; $('banner-sub').textContent = sub;
  b.style.setProperty('--c', color);
  b.className = ''; void b.offsetWidth;
  b.className = 'show ' + (key || '');
  b.style.animationDuration = ms + 'ms';
}

// ---------------- The dive ----------------
function dive(tierIdx, onDone) {
  const krill = $('krill');
  if (tierIdx < 0) {
    showBanner('No dive', 'You float in place… +0 m', '#c9d6e8', 'none', 1800);
    krill.classList.add('sad');
    bubbles(3, 20);
    setTimeout(() => { krill.classList.remove('sad'); onDone(); }, 1500);
    return;
  }
  const t = TIERS[tierIdx];
  const from = game.depth, to = from + t.pts * 10;
  game.depth = to;
  const lead = tierIdx >= 4 ? 650 : 350; // big tiers get a dramatic pause first
  showBanner(t.name, `+${t.pts} pts · +${(t.pts * 10).toLocaleString()} m`, t.color, t.key, t.dur + lead + 900);

  // anticipation
  if (tierIdx === 5) { flash('rgba(255, 220, 120, .55)'); burst(['#ffd166', '#ff9ecd', '#9be7ff', '#fff'], 34, ['🎉', '✨', '🎂']); shake(true); }
  else if (tierIdx === 4) { shake(false); burst(['#ff6b8b', '#ffb3c6'], 18); }
  else bubbles(4 + tierIdx * 2);
  krill.classList.add('windup');

  setTimeout(() => {
    krill.classList.remove('windup');
    krill.classList.add('diving');
    if (tierIdx === 1) krill.classList.add('wobble');
    if (tierIdx === 5) krill.classList.add('spin');
    if (tierIdx === 2) school();
    if (tierIdx >= 3) speedLines(true, tierIdx === 5 ? 'rgba(255,214,120,.55)' : 'rgba(255,255,255,.28)');
    if (tierIdx >= 4) $('vignette').classList.add('on');
    const trail = setInterval(() => bubbles(tierIdx >= 3 ? 3 : 1, 24), tierIdx >= 3 ? 90 : 220);

    tween(from, to, t.dur, t.ease, d => { setCamera(d); setHudDepth(d); }, () => {
      clearInterval(trail);
      speedLines(false);
      $('vignette').classList.remove('on');
      krill.classList.remove('diving', 'wobble', 'spin');
      krill.classList.add('land');
      bubbles(6, 50);
      if (tierIdx === 5) burst(['#ffd166', '#fff6c8'], 20);
      setTimeout(() => { krill.classList.remove('land'); onDone(); }, 550);
    });
  }, lead);
}

// ---------------- Screens ----------------
function view(name) {
  ['home', 'play', 'results'].forEach(n => $(n).classList.toggle('hidden', n !== name));
  $('hud').classList.toggle('hidden', name === 'home');
}
function roundLength() {
  const n = readQuestions().length || 7;
  return SETTINGS.perRound > 0 ? Math.min(SETTINGS.perRound, n) : n;
}
function renderHome() {
  if (game) stopTimer();
  $('hud-title').textContent = TITLE;
  document.title = TITLE;
  buildWorld(roundLength() * 1000);
  setCamera(0);
  view('home');
}
function renderTierChips() {
  const box = $('tier-chips'); box.innerHTML = '';
  TIERS.forEach(t => {
    const c = el('div', 'chip', box);
    const dot = el('span', 'chip-dot', c); dot.style.background = t.color;
    el('b', null, c, t.name);
    el('span', 'chip-pts', c, `${t.pts} · ${(t.pts * 10).toLocaleString()} m`);
  });
}
function badge(tier) {
  const b = el('span', 'badge', null, TIERS[tier].name);
  b.style.background = TIERS[tier].color;
  return b;
}

// ---------------- Game flow ----------------
function startGame() {
  let qs = readQuestions();
  if (!qs.length) { toast('No questions found. Add some in index.html.'); return; }
  if (SETTINGS.shuffle) shuffleArr(qs);
  if (SETTINGS.perRound > 0) qs = qs.slice(0, SETTINGS.perRound);
  const begin = () => {
    game = { qs, i: 0, depth: 0, results: [], seconds: SETTINGS.seconds, timer: null };
    buildWorld(qs.length * 1000);
    setCamera(0); setHudDepth(0);
    const dots = $('dots'); dots.innerHTML = '';
    qs.forEach(() => el('span', 'dot', dots));
    view('play');
    loadQuestion();
  };
  if (camDepth > 5) { // swim back up to the surface first
    $('results').classList.add('hidden');
    tween(camDepth, 0, 1400, 'cubic', d => { setCamera(d); setHudDepth(d); }, begin);
  } else begin();
}
function loadQuestion() {
  const q = game.qs[game.i];
  game.parsed = parseAnswers(q.answers);
  game.tried = new Set();
  game.done = false;
  [...$('dots').children].forEach((d, i) => d.classList.toggle('current', i === game.i));
  $('q-num').textContent = `Prompt ${game.i + 1} of ${game.qs.length}`;
  $('prompt-text').textContent = q.prompt;
  $('ask').classList.remove('hidden');
  $('after').classList.add('hidden');
  $('feedback').textContent = ''; $('feedback').className = 'feedback';
  const inp = $('answer-input'); inp.value = ''; inp.disabled = false;
  $('play').classList.remove('tucked');
  setTimeout(() => inp.focus(), 50);
  startTimer(game.seconds);
}
function startTimer(sec) {
  stopTimer();
  const total = sec * 1000, end = performance.now() + total;
  const tick = () => {
    const left = Math.max(0, end - performance.now());
    $('timer-bar').style.width = (left / total) * 100 + '%';
    $('timer-bar').classList.toggle('low', left < 5000);
    $('timer-text').textContent = Math.ceil(left / 1000);
    if (left <= 0) finishQuestion(null, 'time');
  };
  tick();
  game.timer = setInterval(tick, 100);
}
function stopTimer() { if (game && game.timer) { clearInterval(game.timer); game.timer = null; } }
function feedback(msg) {
  const fb = $('feedback'); fb.textContent = msg; fb.className = 'feedback bad';
  const f = $('answer-form'); f.classList.remove('nope'); void f.offsetWidth; f.classList.add('nope');
}
$('answer-form').addEventListener('submit', e => {
  e.preventDefault();
  if (!game || game.done) return;
  const raw = $('answer-input').value.trim(), g = normalize(raw);
  if (!g) return;
  if (game.tried.has(g)) { feedback('Already tried that one.'); return; }
  game.tried.add(g);
  const m = findMatch(g, game.parsed);
  if (m) finishQuestion(m, 'answer');
  else { feedback(`“${raw}” isn't on the list — keep trying!`); $('answer-input').value = ''; }
});
$('btn-pass').addEventListener('click', () => finishQuestion(null, 'pass'));

// Lists every accepted answer, rarest first, highlighting the one the player gave
function fillAnswerList(list, answers, match) {
  list.innerHTML = '';
  answers.slice().sort((a, b) => b.tier - a.tier || a.display.localeCompare(b.display)).forEach(a => {
    const li = el('li', a === match ? 'hit' : null, list);
    const d = el('span', 'chip-dot', li); d.style.background = TIERS[a.tier].color;
    el('span', null, li, a.display);
  });
}
function finishQuestion(match, reason) {
  if (game.done) return;
  game.done = true; stopTimer();
  $('answer-input').disabled = true;
  const tier = match ? match.tier : -1;
  game.results.push({ prompt: game.qs[game.i].prompt, tier, answer: match ? match.display : null, match, answers: game.parsed });
  const dot = $('dots').children[game.i];
  dot.classList.remove('current');
  if (match) dot.style.background = dot.style.borderColor = TIERS[tier].color; else dot.classList.add('miss');

  // build the "after" view now, show it once the dive lands
  const res = $('result-line'); res.innerHTML = '';
  if (match) {
    res.append(badge(tier));
    el('span', 'result-answer', res, ' ' + match.display);
    el('div', 'result-blurb', res, `${TIERS[tier].blurb} +${TIERS[tier].pts} pts`);
  } else {
    el('span', 'result-answer', res, reason === 'time' ? "⏰ Time's up!" : 'Passed.');
  }
  fillAnswerList($('reveal-list'), game.parsed, match);
  $('reveal').open = false;
  $('btn-next').textContent = game.i + 1 < game.qs.length ? 'Keep diving ↓' : 'See my dive';

  $('play').classList.add('tucked');
  setTimeout(() => dive(tier, () => {
    $('ask').classList.add('hidden');
    $('after').classList.remove('hidden');
    $('play').classList.remove('tucked');
    setTimeout(() => $('btn-next').focus(), 80);
  }), 250);
}
$('btn-next').addEventListener('click', () => {
  game.i++;
  if (game.i < game.qs.length) {
    $('play').classList.add('tucked');
    setTimeout(loadQuestion, 300);
  } else showResults();
});

// Sonion congratulates the diver, then steps aside for the results
function showSonion() {
  $('sonion').classList.remove('hidden');
  document.body.classList.add('party');
  burst(['#ffd166', '#ff9ecd', '#9be7ff'], 36, ['🧅', '🎉', '✨']);
  setTimeout(() => $('btn-sonion').focus(), 400);
}
function hideSonion() {
  $('sonion').classList.add('hidden');
  document.body.classList.remove('party');
  $('results').scrollTop = 0;
}
$('btn-sonion').addEventListener('click', hideSonion);
document.addEventListener('keydown', e => { if (e.key === 'Escape') hideSonion(); });

function showResults() {
  const pts = game.results.reduce((s, r) => s + (r.tier >= 0 ? TIERS[r.tier].pts : 0), 0);
  const zone = ZONES.filter(z => game.depth >= z.from).pop();
  $('final-depth').textContent = game.depth.toLocaleString() + ' m';
  $('final-sub').textContent = `${pts} pts · ${zone.name}` + (game.depth >= game.qs.length * 1000 ? ' · You hit the trench floor! 🎁' : '');
  $('final-message').textContent = MESSAGE;
  const ol = $('summary'); ol.innerHTML = '';
  game.results.forEach(r => {
    const li = el('li', null, ol);
    el('div', 'sum-prompt', li, r.prompt);
    const a = el('div', null, li);
    if (r.tier >= 0) { a.append(badge(r.tier)); el('span', null, a, ' ' + r.answer); }
    else el('span', 'muted', a, '— no answer');
    const more = el('details', 'reveal sum-reveal', li);
    el('summary', null, more, `See all ${r.answers.length} answers`);
    fillAnswerList(el('ul', 'reveal-list', more), r.answers, r.match);
  });
  view('results');
  showSonion();
  if (game.depth >= game.qs.length * 1000) burst(['#ffd166', '#ff9ecd', '#9be7ff'], 40, ['🎉', '🎂', '✨', '🎁']);
}
$('btn-copy').addEventListener('click', async () => {
  const pts = game.results.reduce((s, r) => s + (r.tier >= 0 ? TIERS[r.tier].pts : 0), 0);
  const squares = game.results.map(r => r.tier >= 0 ? TIERS[r.tier].emoji : '⬛').join('');
  const text = `${TITLE} 🦐\n${squares}\n${pts} pts · ${game.depth.toLocaleString()} m`;
  try { await navigator.clipboard.writeText(text); toast('Copied!'); }
  catch (e) { window.prompt('Copy your result:', text); }
});

// ---------------- Misc helpers ----------------
let toastTimer;
function toast(msg) {
  const t = $('toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), 2400);
}
function shuffleArr(a) {
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

// ---------------- Wire up ----------------
$('btn-play').addEventListener('click', startGame);
$('btn-quit').addEventListener('click', () => { stopTimer(); renderHome(); });
$('btn-home').addEventListener('click', renderHome);
$('btn-again').addEventListener('click', startGame);

makeSpeedLines();
renderTierChips();
renderHome();