/* ---------- كلمات متقاطعة ----------
   A small crossword built from XW_BANK (crossword-words.js). Across words read right to left (the grid is drawn rtl),
   down words top to bottom. Daily: one grid for everyone from the date; open: a new grid each time.
   Uses the page's helpers: $, ls, rng, today, dayNum, AR, norm, ROWS, LETTERS, openModal, closeModal, toast, S, showMenu. */
(function () {
  const N = 9, TARGET = 13;
  const BANK = (() => { const seen = new Set(); return (window.XW_BANK || []).filter(x => !seen.has(x.w) && seen.add(x.w)).map(x => ({ w: x.w, q: x.c })); })();

  function tryBuild(R) {
    const cells = Array(N * N).fill(''), dirs = Array(N * N).fill(0), words = [];
    const list = BANK.slice();
    for (let i = list.length - 1; i > 0; i--) { const j = R() * (i + 1) | 0; [list[i], list[j]] = [list[j], list[i]]; }
    const at = (r, c) => r < 0 || c < 0 || r >= N || c >= N ? '' : cells[r * N + c];
    const fits = (w, r, c, d) => {
      const [dr, dc] = d === 'a' ? [0, 1] : [1, 0], bit = d === 'a' ? 1 : 2, L = w.length;
      if (r < 0 || c < 0 || r + dr * (L - 1) >= N || c + dc * (L - 1) >= N) return -1;
      if (at(r - dr, c - dc) || at(r + dr * L, c + dc * L)) return -1;
      let cross = 0;
      for (let i = 0; i < L; i++) {
        const rr = r + dr * i, cc = c + dc * i, ch = cells[rr * N + cc];
        if (ch) { if (ch !== w[i] || dirs[rr * N + cc] & bit) return -1; cross++; }
        else if (at(rr + dc, cc + dr) || at(rr - dc, cc - dr)) return -1;
      }
      return cross;
    };
    const put = (x, r, c, d) => {
      const [dr, dc] = d === 'a' ? [0, 1] : [1, 0];
      for (let i = 0; i < x.w.length; i++) { const k = (r + dr * i) * N + c + dc * i; cells[k] = x.w[i]; dirs[k] |= d === 'a' ? 1 : 2; }
      words.push({ ...x, r, c, d });
    };
    const first = list.find(x => x.w.length >= 4 && x.w.length <= 6);
    put(first, N >> 1, (N - first.w.length) >> 1, R() < .5 ? 'a' : 'd');
    const used = new Set([first.w]);
    for (let pass = 0; pass < 3 && words.length < TARGET; pass++) {
      for (const x of list) {
        if (words.length >= TARGET) break;
        if (used.has(x.w) || x.w.length < 2 || (x.w.length === 2 && R() < .7)) continue;
        let best = [], bc = 0;
        for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) for (const d of ['a', 'd']) {
          const k = fits(x.w, r, c, d);
          if (k > bc) { bc = k; best = [[r, c, d]]; } else if (k === bc && k > 0) best.push([r, c, d]);
        }
        if (bc > 0) { const p = best[R() * best.length | 0]; put(x, ...p); used.add(x.w); }
      }
    }
    return { cells, words };
  }

  function build(seed) {
    const R = rng(seed);
    let best = null, bs = -1;
    for (let t = 0; t < 24; t++) {
      const g = tryBuild(R), filled = g.cells.filter(Boolean).length;
      const s = g.words.length * 100 + filled;
      if (s > bs) { bs = s; best = g; }
    }
    // crop to the used area
    let r0 = N, r1 = 0, c0 = N, c1 = 0;
    best.cells.forEach((ch, k) => { if (!ch) return; const r = k / N | 0, c = k % N; r0 = Math.min(r0, r); r1 = Math.max(r1, r); c0 = Math.min(c0, c); c1 = Math.max(c1, c); });
    const H = r1 - r0 + 1, W = c1 - c0 + 1, sol = [];
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) sol.push(best.cells[r * N + c]);
    const words = best.words.map(x => ({ ...x, r: x.r - r0, c: x.c - c0 }))
      .sort((a, b) => a.r - b.r || a.c - b.c);
    // numbers: one per starting cell, in reading order (top row first, right to left)
    const num = {}; let n = 0;
    for (const x of words) { const k = x.r * W + x.c; if (!num[k]) num[k] = ++n; x.n = num[k]; x.cells = [...x.w].map((_, i) => (x.r + (x.d === 'd' ? i : 0)) * W + x.c + (x.d === 'a' ? i : 0)); }
    return { H, W, sol, words, num };
  }

  // ---------- state ----------
  let P = null, X = null, sel = { i: -1, d: 'a' }, tick = null;
  const key = k => k === 'd' ? 'kalima-x-d-' + today() : 'kalima-x-o';
  const save = () => ls.set(key(X.k), X);
  function load(kind, fresh) {
    const old = fresh ? null : ls.get(key(kind), null);
    const seed = old ? old.seed : kind === 'd' ? 7700000 + dayNum(today()) * 7919 : (Math.random() * 1e9) | 0;
    P = build(seed);
    X = old && old.fill && old.fill.length === P.sol.length ? old : { seed, k: kind, fill: P.sol.map(() => ''), rev: [], bad: [], checks: 0, secs: 0, done: false };
    const first = P.words[0];
    sel = { i: first.cells[0], d: first.d };
  }
  const wordsAt = i => P.words.filter(x => x.cells.includes(i));
  const curWord = () => { const ws = wordsAt(sel.i); return ws.find(x => x.d === sel.d) || ws[0]; };

  // ---------- drawing ----------
  function draw() {
    const g = $('#xGrid'), mid = $('#xMid');
    const byW = Math.floor((Math.min(mid.clientWidth, 460) - (P.W - 1) * 3) / P.W), byH = Math.floor((mid.clientHeight - 60 - (P.H - 1) * 3) / P.H);
    const size = Math.max(24, Math.min(46, byW, byH));
    g.style.setProperty('--xs', size + 'px'); g.style.gridTemplateColumns = `repeat(${P.W},var(--xs))`;
    const w = curWord(), on = new Set(w ? w.cells : []), bad = new Set(X.bad), rev = new Set(X.rev);
    g.innerHTML = P.sol.map((ch, i) => !ch ? '<div class="xc blk"></div>' :
      `<div class="xc${on.has(i) ? ' on' : ''}${i === sel.i ? ' cur' : ''}${bad.has(i) ? ' bad' : ''}${rev.has(i) ? ' rev' : ''}${X.done ? ' ok' : ''}" data-i="${i}">${P.num[i] ? `<span class="xn">${AR(P.num[i])}</span>` : ''}<b>${X.fill[i] || ''}</b></div>`).join('');
    $('#xClue').innerHTML = w ? `<b>${AR(w.n)} ${w.d === 'a' ? 'أفقي' : 'عمودي'}</b> <span>${escH(w.q)}</span><small>${AR(w.w.length)} حروف</small>` : '';
    const L = d => P.words.filter(x => x.d === d).map(x => `<button data-w="${P.words.indexOf(x)}" class="${x === w ? 'on' : ''}${x.cells.every(i => X.fill[i] === P.sol[i]) && X.done ? ' ok' : ''}"><b>${AR(x.n)}</b> ${escH(x.q)}</button>`).join('');
    $('#xLists').innerHTML = `<div><h3>أفقي</h3>${L('a')}</div><div><h3>عمودي</h3>${L('d')}</div>`;
    $('#xInfo').textContent = (X.k === 'd' ? 'كلمات اليوم' : 'لعب مفتوح') + ' · ' + fmt(X.secs);
    $('#xNew').hidden = X.k === 'd';
    ['#xCheck', '#xRevL', '#xRevW'].forEach(s => $(s).disabled = X.done);
  }
  const escH = s => String(s).replace(/[&<>"]/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[m]));
  const fmt = s => AR(Math.floor(s / 60)) + ':' + AR(String(s % 60).padStart(2, '0'));
  function drawKb() {
    const kb = $('#xKb'); kb.innerHTML = '';
    ROWS.slice(0, 3).forEach(r => {
      const row = document.createElement('div'); row.className = 'kr';
      r.forEach(k => {
        const b = document.createElement('button'); b.className = 'k' + (k === 'SP' ? ' sp0' : k === 'BACK' ? ' back' : ''); b.dataset.k = k;
        if (k === 'BACK') { b.innerHTML = '<svg viewBox="0 0 28 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M9 1h17v18H9L1 10z"/><path d="M13.5 6l8 8m0-8l-8 8"/></svg>'; b.setAttribute('aria-label', 'حذف'); }
        else if (k === 'SP') b.tabIndex = -1; else b.textContent = k;
        row.appendChild(b);
      });
      kb.appendChild(row);
    });
  }

  // ---------- playing ----------
  function step(dir) { // move inside the current word
    const w = curWord(); if (!w) return; const p = w.cells.indexOf(sel.i) + dir;
    if (p >= 0 && p < w.cells.length) sel.i = w.cells[p];
  }
  function nextWord(dir) {
    const w = curWord(), k = P.words.indexOf(w), nx = P.words[(k + dir + P.words.length) % P.words.length];
    sel = { i: nx.cells.find(i => !X.fill[i]) ?? nx.cells[0], d: nx.d }; draw();
  }
  function typeX(k) {
    if (X.done || sel.i < 0) return;
    if (k === 'BACK') {
      if (X.fill[sel.i] && !X.rev.includes(sel.i)) X.fill[sel.i] = '';
      else { step(-1); if (!X.rev.includes(sel.i)) X.fill[sel.i] = ''; }
      X.bad = X.bad.filter(i => i !== sel.i); save(); return draw();
    }
    if (!LETTERS.has(k)) return;
    if (!X.rev.includes(sel.i)) { X.fill[sel.i] = k; X.bad = X.bad.filter(i => i !== sel.i); }
    const w = curWord(), before = sel.i; step(1);
    if (sel.i === before && w) { const e = w.cells.find(i => !X.fill[i]); if (e != null) sel.i = e; }
    save(); draw(); finished();
  }
  function finished() {
    if (X.done || X.fill.some((ch, i) => P.sol[i] && ch !== P.sol[i])) return;
    X.done = true; save(); draw(); stopClock();
    const clean = !X.rev.length;
    if (window.PIF) PIF.kalima({ m: 'x', l: 7, k: X.k, won: clean, n: Math.min(12, X.checks + 1), s: X.secs });
    setTimeout(() => {
      openModal(`<h2>${clean ? 'حليتها كلها!' : 'خلصت الشبكة'}</h2><div class="stats"><div><b>${fmt(X.secs)}</b><small>الوقت</small></div><div><b>${AR(P.words.length)}</b><small>كلمة</small></div><div><b>${AR(X.checks)}</b><small>تحقق</small></div><div><b>${AR(X.rev.length)}</b><small>حروف مكشوفة</small></div></div>
        <p>${X.k === 'd' ? 'شبكة جديدة بكرة.' : ''}</p><div class="rows2">${X.k === 'o' ? '<button class="btn go" id="xAgain">شبكة جديدة</button>' : ''}<button class="btn" id="cls">تم</button></div>`);
      $('#cls').onclick = closeModal; const a = $('#xAgain'); if (a) a.onclick = () => { closeModal(); start('o', true); };
    }, 500);
  }
  function startClock() { stopClock(); if (X.done) return; tick = setInterval(() => { if (document.visibilityState === 'visible' && !$('#xw').hidden && $('#modal').hidden) { X.secs++; if (X.secs % 5 === 0) save(); $('#xInfo').textContent = (X.k === 'd' ? 'كلمات اليوم' : 'لعب مفتوح') + ' · ' + fmt(X.secs); } }, 1000); }
  function stopClock() { if (tick) clearInterval(tick); tick = null; }
  function start(kind, fresh) { load(kind, fresh); $('#xw').hidden = false; drawKb(); draw(); startClock(); if (!ls.get('kalima-seen-x', false)) { ls.set('kalima-seen-x', true); help(); } }
  function help() {
    openModal(`<h2>كلمات متقاطعة</h2><p>اضغط على أي خانة، ويطلع لك تلميح كلمتها فوق. اكتب الكلمة، والحروف اللي تتقاطع تخدم الكلمتين.</p>
      <p><b>أفقي</b> يُقرأ من اليمين لليسار، و<b>عمودي</b> من فوق لتحت. اضغط على نفس الخانة مرة ثانية عشان تبدّل الاتجاه.</p>
      <p>الهمزات على الألف ما تنكتب: «أسد» تنكتب «اسد».</p>
      <p><b>تحقق</b> يعلّم الحروف الغلط، و<b>اكشف</b> يعطيك حرف أو كلمة. تحلها كلها بدون كشف وتنحسب لك فوز.</p><button class="btn" id="cls">يلا</button>`);
    $('#cls').onclick = closeModal;
  }

  // ---------- events ----------
  $('#xGrid').addEventListener('click', e => {
    const c = e.target.closest('.xc[data-i]'); if (!c) return; const i = +c.dataset.i;
    const ds = wordsAt(i).map(x => x.d);
    if (i === sel.i && ds.length > 1) sel.d = sel.d === 'a' ? 'd' : 'a'; else { sel.i = i; if (!ds.includes(sel.d)) sel.d = ds[0]; }
    draw();
  });
  $('#xLists').addEventListener('click', e => { const b = e.target.closest('[data-w]'); if (!b) return; const w = P.words[+b.dataset.w]; sel = { i: w.cells.find(i => !X.fill[i]) ?? w.cells[0], d: w.d }; draw(); $('#xGrid').scrollIntoView({ block: 'nearest' }); });
  $('#xKb').addEventListener('click', e => { const b = e.target.closest('.k'); if (b && b.dataset.k !== 'SP') typeX(b.dataset.k); });
  $('#xCheck').onclick = () => { X.checks++; X.bad = X.fill.map((ch, i) => ch && ch !== P.sol[i] ? i : -1).filter(i => i >= 0); save(); draw(); toast(X.bad.length ? AR(X.bad.length) + ' حروف غلط' : 'كل اللي كتبته صح'); };
  const reveal = cells => { for (const i of cells) if (X.fill[i] !== P.sol[i]) { X.fill[i] = P.sol[i]; if (!X.rev.includes(i)) X.rev.push(i); } X.bad = X.bad.filter(i => !cells.includes(i)); save(); draw(); finished(); };
  $('#xRevL').onclick = () => { if (sel.i >= 0) reveal([sel.i]); };
  $('#xRevW').onclick = () => { const w = curWord(); if (w) reveal(w.cells); };
  $('#xNew').onclick = () => start('o', true);
  $('#xHelp').onclick = help;
  $('#xMenu').onclick = () => { stopClock(); $('#xw').hidden = true; showMenu(); };
  addEventListener('keydown', e => {
    if ($('#xw').hidden || !$('#modal').hidden || e.metaKey || e.ctrlKey || e.altKey || !X) return;
    if (e.key === 'Backspace') { e.preventDefault(); return typeX('BACK'); }
    if (e.key === 'Tab') { e.preventDefault(); return nextWord(e.shiftKey ? -1 : 1); }
    if (e.key.startsWith('Arrow')) {
      e.preventDefault();
      const [dr, dc] = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, 1], ArrowRight: [0, -1] }[e.key];
      let r = sel.i / P.W | 0, c = sel.i % P.W;
      for (;;) { r += dr; c += dc; if (r < 0 || c < 0 || r >= P.H || c >= P.W) return; if (P.sol[r * P.W + c]) break; }
      sel.i = r * P.W + c; const ds = wordsAt(sel.i).map(x => x.d); sel.d = dr ? (ds.includes('d') ? 'd' : ds[0]) : (ds.includes('a') ? 'a' : ds[0]); return draw();
    }
    const ch = norm(e.key); if (LETTERS.has(ch)) { e.preventDefault(); typeX(ch); }
  });
  addEventListener('resize', () => { if (X && !$('#xw').hidden) draw(); });
  window.xwOpen = kind => start(kind || 'd', false);
  window.xwDailyDone = () => { const g = ls.get('kalima-x-d-' + today(), null); return !!(g && g.done); };
})();
