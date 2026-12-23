/* ---------- كلمات متقاطعة ----------
   Two sizes and two levels. Mini: a dense 5x5 from XW_MINI (crossword-more.js). Big: built here from the word bank.
   Easy uses the easy clues, hard the hard ones (and a bigger grid with more words).
   Across words read right to left (the grid is drawn rtl), down words top to bottom. Daily: one grid for everyone from the date.
   Uses the page's helpers: $, ls, rng, today, dayNum, AR, norm, ROWS, LETTERS, openModal, closeModal, toast, S, showMenu. */
(function () {
  let N = 9, TARGET = 13;
  const ALL = window.XW_ALL || [], CLUE = {}; for (const x of ALL) CLUE[x.w] = x;
  const HARD = ALL.filter(x => x.h && x.w.length > 2).map(x => ({ w: x.w, q: x.h }));
  const BANK = (() => { const seen = new Set(); return (window.XW_BANK || []).filter(x => !seen.has(x.w) && seen.add(x.w)).map(x => ({ w: x.w, q: x.c })); })();

  function tryBuild(R, bank) {
    const cells = Array(N * N).fill(''), dirs = Array(N * N).fill(0), words = [];
    const list = bank.slice();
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

  function build(seed, lv) {
    const R = rng(seed), hard = lv === 'h'; N = hard ? 10 : 9; TARGET = hard ? 18 : 13;
    let best = null, bs = -1;
    for (let t = 0; t < (hard ? 12 : 24); t++) {
      const g = tryBuild(R, hard ? HARD : BANK), filled = g.cells.filter(Boolean).length;
      const s = g.words.length * 100 + filled;
      if (s > bs) { bs = s; best = g; }
    }
    // crop to the used area
    let r0 = N, r1 = 0, c0 = N, c1 = 0;
    best.cells.forEach((ch, k) => { if (!ch) return; const r = k / N | 0, c = k % N; r0 = Math.min(r0, r); r1 = Math.max(r1, r); c0 = Math.min(c0, c); c1 = Math.max(c1, c); });
    const H = r1 - r0 + 1, W = c1 - c0 + 1, sol = [];
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) sol.push(best.cells[r * N + c]);
    return number(H, W, sol, best.words.map(x => ({ ...x, r: x.r - r0, c: x.c - c0 })));
  }
  function mini(i, lv) {
    const g = [...XW_MINI[i % XW_MINI.length]].map(c => c === '#' ? '' : c), words = [];
    for (const d of ['a', 'd']) for (let p = 0; p < 5; p++) for (let q = 0, w = ''; q <= 5; q++) {
      const ch = q < 5 ? g[d === 'a' ? p * 5 + q : q * 5 + p] : '';
      if (ch) { w += ch; continue; }
      if (w.length > 1) { const b = q - w.length, x = CLUE[w]; words.push({ w, q: lv === 'h' && x.h || x.e, d, r: d === 'a' ? p : b, c: d === 'a' ? b : p }); }
      w = '';
    }
    return number(5, 5, g, words);
  }
  function number(H, W, sol, words) {
    words.sort((a, b) => a.r - b.r || a.c - b.c || (a.d === 'a' ? -1 : 1));
    // numbers: one per starting cell, in reading order (top row first, right to left)
    const num = {}; let n = 0;
    for (const x of words) { const k = x.r * W + x.c; if (!num[k]) num[k] = ++n; x.n = num[k]; x.cells = [...x.w].map((_, i) => (x.r + (x.d === 'd' ? i : 0)) * W + x.c + (x.d === 'a' ? i : 0)); }
    return { H, W, sol, words, num, order: [...words.filter(x => x.d === 'a'), ...words.filter(x => x.d === 'd')] };
  }

  // ---------- state ----------
  let P = null, X = null, sel = { i: -1, d: 'a' }, tick = null;
  // the big easy grid keeps the keys it always had, so a started one goes on
  const key = (k, sz, lv) => { const t = sz === 'b' && lv === 'e' ? '' : sz + lv + '-'; return 'kalima-x-' + t + (k === 'd' ? 'd-' + today() : 'o'); };
  const save = () => ls.set(key(X.k, X.sz, X.lv), X);
  const NAME = (sz, lv) => (sz === 'm' ? 'مصغّرة' : 'كبيرة') + ' · ' + (lv === 'h' ? 'صعب' : 'سهل');
  function load(kind, fresh, sz, lv) {
    const old = fresh ? null : ls.get(key(kind, sz, lv), null), last = ls.get(key('o', sz, lv), null);
    let seed;
    if (old) seed = old.seed;
    else if (sz === 'm') { const n = XW_MINI.length; seed = kind === 'd' ? (dayNum(today()) + (lv === 'h' ? n >> 1 : 0)) % n : Math.random() * n | 0; if (last && seed === last.seed && kind === 'o') seed = (seed + 1) % n; }
    else seed = kind === 'd' ? (lv === 'h' ? 9100000 : 7700000) + dayNum(today()) * 7919 : (Math.random() * 1e9) | 0;
    P = sz === 'm' ? mini(seed, lv) : build(seed, lv);
    X = old && old.fill && old.fill.length === P.sol.length ? old : { seed, k: kind, fill: P.sol.map(() => ''), rev: [], bad: [], checks: 0, secs: 0, done: false };
    X.sz = sz; X.lv = lv;
    const first = P.order.find(x => x.cells.some(i => !X.fill[i])) || P.order[0];
    sel = { i: first.cells.find(i => !X.fill[i]) ?? first.cells[0], d: first.d };
  }
  const wordsAt = i => P.words.filter(x => x.cells.includes(i));
  const curWord = () => { const ws = wordsAt(sel.i); return ws.find(x => x.d === sel.d) || ws[0]; };

  // ---------- drawing ----------
  function draw() {
    const g = $('#xGrid'), mid = $('#xMid');
    const byW = Math.floor((mid.clientWidth - (P.W - 1) * 3) / P.W), byH = Math.floor((mid.clientHeight - 8 - (P.H - 1) * 3) / P.H);
    const size = Math.max(22, Math.min(X.sz === 'm' ? 68 : 50, byW, byH));
    g.style.setProperty('--xs', size + 'px'); g.style.gridTemplateColumns = `repeat(${P.W},var(--xs))`; g.classList.toggle('mini', X.sz === 'm');
    const w = curWord(), on = new Set(w ? w.cells : []), bad = new Set(X.bad), rev = new Set(X.rev);
    g.innerHTML = P.sol.map((ch, i) => !ch ? '<div class="xc blk"></div>' :
      `<div class="xc${on.has(i) ? ' on' : ''}${i === sel.i ? ' cur' : ''}${bad.has(i) ? ' bad' : ''}${rev.has(i) ? ' rev' : ''}${X.done ? ' ok' : ''}" data-i="${i}" style="--n:${i}" role="button" aria-label="${X.fill[i] || 'خانة فارغة'}">${P.num[i] ? `<span class="xn">${AR(P.num[i])}</span>` : ''}<b>${X.fill[i] || ''}</b></div>`).join('');
    $('#xClue').innerHTML = w ? `<b>${AR(w.n)} ${w.d === 'a' ? 'أفقي' : 'عمودي'}</b><span>${escH(w.q)}</span><small>${w.w.length === 2 ? 'حرفان' : AR(w.w.length) + ' حروف'}</small>` : '';
    const c = $('#xClue'), sp = c.querySelector('span'); c.classList.remove('two'); if (sp && sp.scrollHeight > sp.clientHeight + 2) c.classList.add('two');
    $('#xLists').innerHTML = lists(); info();
    const cur = $('#xLists .on'); if (cur && $('#xLists').clientHeight) { const L = $('#xLists'), t = cur.offsetTop - L.offsetTop; if (t < L.scrollTop || t + cur.offsetHeight > L.scrollTop + L.clientHeight) L.scrollTop = t - 40; }
    $('#xNew').hidden = X.k === 'd';
    ['#xCheck', '#xRevL', '#xRevW'].forEach(s => $(s).disabled = X.done);
  }
  const lists = () => { const w = curWord(), L = d => P.order.filter(x => x.d === d).map(x => `<button data-w="${P.words.indexOf(x)}" class="${x === w ? 'on' : ''}${x.cells.every(i => X.fill[i]) ? ' full' : ''}"><b>${AR(x.n)}</b><span>${escH(x.q)}</span></button>`).join('');
    return `<div><h3>أفقي</h3>${L('a')}</div><div><h3>عمودي</h3>${L('d')}</div>`; };
  const info = () => { $('#xInfo').innerHTML = `<b>${fmt(X.secs)}</b><small>${NAME(X.sz, X.lv)}${X.k === 'd' ? ' · اليوم' : ''}</small>`; };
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
  function nextWord(dir, open) { // open: only words that still have an empty cell
    const O = P.order, k = O.indexOf(curWord());
    for (let n = 1; n <= O.length; n++) {
      const nx = O[(k + dir * n + O.length * n) % O.length], e = nx.cells.find(i => !X.fill[i]);
      if (open && e == null) continue;
      sel = { i: e ?? nx.cells[0], d: nx.d }; break;
    }
    draw();
  }
  function typeX(k) {
    if (X.done || sel.i < 0) return;
    if (k === 'BACK') {
      if (X.fill[sel.i] && !X.rev.includes(sel.i)) X.fill[sel.i] = '';
      else { step(-1); if (!X.rev.includes(sel.i)) X.fill[sel.i] = ''; }
      X.bad = X.bad.filter(i => i !== sel.i); save(); return draw();
    }
    if (!LETTERS.has(k)) return;
    const had = X.fill[sel.i], w = curWord(), p = w.cells.indexOf(sel.i);
    if (!X.rev.includes(sel.i)) { X.fill[sel.i] = k; X.bad = X.bad.filter(i => i !== sel.i); }
    const e = w.cells.find((i, n) => n > p && !X.fill[i]) ?? w.cells.find(i => !X.fill[i]);
    save();
    if (had && p < w.cells.length - 1) { sel.i = w.cells[p + 1]; draw(); }   // writing over a word: letter by letter
    else if (e != null) { sel.i = e; draw(); }
    else if (P.words.some(x => x.cells.some(i => !X.fill[i]))) nextWord(1, true);
    else { draw(); if (!finished()) toast('اكتملت الشبكة، لكن فيها حروفًا خاطئة'); return; }
    finished();
  }
  function finished() {
    if (X.done || X.fill.some((ch, i) => P.sol[i] && ch !== P.sol[i])) return X.done;
    X.done = true; X.bad = []; save(); stopClock();
    const clean = !X.rev.length, id = X.sz + X.lv, B = ls.get('kalima-x-best', {}), was = B[id], rec = clean && (!was || X.secs < was);
    if (rec) { B[id] = X.secs; ls.set('kalima-x-best', B); }
    if (X.k === 'd') { const K = ls.get('kalima-x-streak', {}), d = dayNum(today()), o = K[id] || { d: 0, n: 0 }; if (o.d !== d) { K[id] = { d, n: o.d === d - 1 ? o.n + 1 : 1 }; ls.set('kalima-x-streak', K); } }
    draw(); $('#xGrid').classList.add('won');
    if (window.PIF) PIF.kalima({ m: 'x', l: { me: 5, mh: 6, be: 7, bh: 8 }[id], k: X.k, won: clean, n: Math.min(12, X.checks + 1), s: X.secs });
    setTimeout(() => result(rec && was), 900);
    return true;
  }
  function result(beat) {
    const id = X.sz + X.lv, clean = !X.rev.length, best = ls.get('kalima-x-best', {})[id], st = (ls.get('kalima-x-streak', {})[id] || {}).n || 0;
    const other = X.lv === 'e' ? 'h' : 'e', next = X.k === 'o' ? ['شبكة جديدة', () => start('o', true, X.sz, X.lv)] : !xwDailyDone(X.sz, other) ? [other === 'h' ? 'جرّب الصعب' : 'جرّب السهل', () => start('d', false, X.sz, other)] : ['العب شبكة مفتوحة', () => start('o', true, X.sz, X.lv)];
    openModal(`<h2>${clean ? 'أحسنت، حللتها كاملة!' : 'اكتملت الشبكة'}</h2><p style="text-align:center;margin:0">${NAME(X.sz, X.lv)}${beat ? ' · رقم قياسي جديد لك' : ''}</p>
      <div class="xtime">${fmt(X.secs)}</div>
      <div class="stats" style="grid-template-columns:repeat(3,1fr)"><div><b>${best ? fmt(best) : '—'}</b><small>أسرع وقت لك</small></div>${X.k === 'd' ? `<div><b>${AR(st)}</b><small>أيام متتالية</small></div>` : `<div><b>${AR(P.words.length)}</b><small>كلمة</small></div>`}<div><b>${AR(X.rev.length)}</b><small>حروف مكشوفة</small></div></div>
      ${clean ? '' : '<p>كشفتَ بعض الحروف، لذلك لا تُحسب لك فوزًا.</p>'}
      <button class="btn go" id="xNext">${next[0]}</button><div class="rows2"><button class="btn" id="xShare">شارك نتيجتك</button><button class="btn" id="cls">اعرض الشبكة</button></div>`);
    $('#cls').onclick = closeModal; $('#xNext').onclick = () => { closeModal(); next[1](); };
    $('#xShare').onclick = async () => {
      const text = `كلمات متقاطعة ${NAME(X.sz, X.lv)}${X.k === 'd' ? ' · ' + today() : ''}\nأنهيتها في ${fmt(X.secs)}${clean ? '' : ' مع كشف حروف'}`, url = location.origin + location.pathname + '?go=' + (X.sz === 'm' ? 'mini' : 'big');
      try { if (navigator.share) return await navigator.share({ text, url }); } catch (e) { return; }
      try { await navigator.clipboard.writeText(text + '\n' + url); toast('نُسخت النتيجة'); } catch (e) { toast('تعذّر النسخ'); }
    };
  }
  function startClock() { stopClock(); if (X.done) return; tick = setInterval(() => { if (document.visibilityState === 'visible' && !$('#xw').hidden && $('#modal').hidden) { X.secs++; if (X.secs % 5 === 0) save(); info(); } }, 1000); }
  function stopClock() { if (tick) clearInterval(tick); tick = null; }
  function start(kind, fresh, sz, lv) {
    load(kind, fresh, sz, lv); $('#xw').hidden = false; $('#xGrid').classList.remove('won'); drawKb(); draw(); startClock();
    if (!ls.get('kalima-seen-x', false)) { ls.set('kalima-seen-x', true); help(); } else if (X.done) result();
  }
  function clues() { openModal(`<h2>التلميحات</h2><div class="xlists in">${lists()}</div><button class="btn" id="cls">رجوع</button>`); $('#cls').onclick = closeModal; $('#sheet .xlists').onclick = e => { if (pickClue(e)) closeModal(); }; }
  function pickClue(e) { const b = e.target.closest('[data-w]'); if (!b) return false; const w = P.words[+b.dataset.w]; sel = { i: w.cells.find(i => !X.fill[i]) ?? w.cells[0], d: w.d }; draw(); return true; }
  function help() {
    openModal(`<h2>كلمات متقاطعة</h2><p>اضغط على أي خانة ليظهر تلميح كلمتها فوق لوحة المفاتيح، ثم اكتب الكلمة. الحرف الواقع عند التقاطع مشترك بين كلمتين.</p>
      <p><b>أفقي</b> يُقرأ من اليمين إلى اليسار، و<b>عمودي</b> من الأعلى إلى الأسفل. اضغط على الخانة نفسها مرة أخرى لتبديل الاتجاه، واستخدم الأسهم للتنقل بين الكلمات.</p>
      <p><b>المصغّرة</b> شبكة ٥×٥ تُحل في دقيقة أو دقيقتين. وتلميحات المستوى <b>الصعب</b> ألغاز وثقافة عامة.</p>
      <p>تُكتب الألف بلا همزة: «أسد» تُكتب «اسد».</p>
      <p><b>تحقق</b> يحدد الحروف الخاطئة، و<b>اكشف</b> يُظهر حرفًا أو كلمة. تُحسب لك فوزًا إذا حللتها كاملة دون كشف.</p><button class="btn" id="cls">ابدأ</button>`);
    $('#cls').onclick = closeModal;
  }

  // ---------- events ----------
  $('#xGrid').addEventListener('click', e => {
    const c = e.target.closest('.xc[data-i]'); if (!c) return; const i = +c.dataset.i;
    const ds = wordsAt(i).map(x => x.d);
    if (i === sel.i && ds.length > 1) sel.d = sel.d === 'a' ? 'd' : 'a'; else { sel.i = i; if (!ds.includes(sel.d)) sel.d = ds[0]; }
    draw();
  });
  $('#xLists').addEventListener('click', pickClue);
  $('#xClue').onclick = () => { const ds = wordsAt(sel.i).map(x => x.d); if (ds.length > 1) { sel.d = sel.d === 'a' ? 'd' : 'a'; draw(); } };
  $('#xNextW').onclick = () => nextWord(1); $('#xPrevW').onclick = () => nextWord(-1); $('#xAll').onclick = clues;
  $('#xKb').addEventListener('click', e => { const b = e.target.closest('.k'); if (b && b.dataset.k !== 'SP') typeX(b.dataset.k); });
  $('#xCheck').onclick = () => { X.checks++; X.bad = X.fill.map((ch, i) => ch && ch !== P.sol[i] ? i : -1).filter(i => i >= 0); save(); draw(); toast(X.bad.length ? (X.bad.length === 1 ? 'حرف واحد خاطئ' : X.bad.length === 2 ? 'حرفان خاطئان' : AR(X.bad.length) + (X.bad.length < 11 ? ' حروف خاطئة' : ' حرفًا خاطئًا')) : 'كل ما كتبته صحيح'); };
  const reveal = cells => { for (const i of cells) if (X.fill[i] !== P.sol[i]) { X.fill[i] = P.sol[i]; if (!X.rev.includes(i)) X.rev.push(i); } X.bad = X.bad.filter(i => !cells.includes(i)); save(); draw(); finished(); };
  $('#xRevL').onclick = () => { if (sel.i >= 0) reveal([sel.i]); };
  $('#xRevW').onclick = () => { const w = curWord(); if (w) reveal(w.cells); };
  $('#xNew').onclick = () => { if (!X.done && X.fill.some(Boolean) && !confirm('هل تريد ترك هذه الشبكة وفتح شبكة جديدة؟')) return; start('o', true, X.sz, X.lv); };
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
  window.xwOpen = (kind, sz, lv) => start(kind || 'd', false, sz || 'm', lv || 'e');
  window.xwDailyDone = (sz, lv) => { const g = ls.get(key('d', sz, lv), null); return !!(g && g.done); };
})();
