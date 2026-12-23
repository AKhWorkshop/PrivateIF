/* Baloot online. The host's phone runs the table (baloot-rules.js + the loop in index.html); the computer plays the
   empty seats. Each other player's phone gets what it may see, turned so that player sits at the bottom, and answers
   the host's questions (bid, double, which card). Loaded after the main script: it uses its globals. */
(function () {
  if (typeof document === 'undefined' || !window.PIFOnline) return;
  let NET = null, mySeat = 0, askNow = null, sendT = 0;
  const OFF = { names: null };
  const rot = (p, s) => p < 0 || p == null ? p : (p - s + 4) % 4;     // host seat → that player's own view
  const byView = (a, s) => [0, 1, 2, 3].map(i => a[(i + s) % 4]);  // array by host seat → by view seat
  const team = (a, s) => s % 2 ? [a[1], a[0]] : a.slice();          // [us, them]
  const BOT = ['سعد', 'ماجد', 'عبدالله', 'تركي'];

  const OPTS = {
    game: 'baloot', title: 'بلوت المجلس', min: 2, max: 4, accent: 'var(--gold)', onAccent: 'var(--bg)',
    note: 'العب مع أصدقائك، كل لاعب من جواله. ثاني من يدخل يصبح شريكك، والكراسي الفارغة يلعبها الكمبيوتر.',
    ready: n => n === 4 ? 'الطاولة كاملة' : `${n === 2 ? 'لاعبان' : n + ' لاعبين'} · الكمبيوتر يكمّل ${4 - n}`,
    start, back: () => showMenu(), leave: () => leaveAsk(),
  };
  // the first screen: over the network, against the computer, or settings
  const MENU = {
    title: 'بلوت المجلس', sub: 'بلوت سعودي، أنت وشريكك ضد اثنين.', net: OPTS,
    local: 'العب مع الكمبيوتر', localSub: 'شريكك وخصومك يلعبهم الكمبيوتر',
    how: ['أنت والجالس أمامك فريق، ضد من على يمينك ويسارك. أول فريق يصل إلى ١٥٢ يفوز.',
      'بعد التوزيع تُكشف ورقة، وكل لاعب في دوره يشتري صن أو حكم، أو يقول بس.',
      'العب من نفس نوع أول ورقة نزلت. في الحكم، إذا لم يكن لديك منه فاقطع بورقة حكم.',
      'أكبر ورقة تأخذ الأكلة، وصاحبها يبدأ الأكلة التي بعدها.',
      'المشاريع (سرا، خمسين، مية، أربعمية) والبلوت تزيد نقاطك.',
      'إذا لم يجمع فريق المشتري أكثر من الخصم، تذهب النقاط كلها إلى الخصم.'],
    onSettings(done) {
      $('#gear').click();
      const ob = new MutationObserver(() => { if ($('#set').hidden) { ob.disconnect(); done(); } });
      ob.observe($('#set'), { attributes: true, attributeFilter: ['hidden'] });
    },
  };
  const showMenu = () => PIFOnline.menu(MENU);

  function leaveAsk() { if (confirm('هل تريد الخروج من اللعب عبر الشبكة؟')) stop('خرجت من اللعبة.'); }
  function stop(text) {
    if (!NET) return; const n = NET; NET = null; n.leave();
    ONL.on = false; ONL.client = false; ONL.seat = [null, null, null, null]; askNow = null;
    NAMES = S.names; document.querySelectorAll('.faceup').forEach(e => e.remove());
    try { const g = JSON.parse(localStorage.getItem('baloot')); G = g && g.score ? g : { score: [0, 0], dealer: rnd4() }; } catch (e) { G = { score: [0, 0], dealer: rnd4() }; }
    R = null; pending = null; curLegal = null; $('#modal').hidden = true; $('#hand').innerHTML = ''; $('#pub').innerHTML = ''; clearSlots(); hideReveal();
    [...aborts].forEach(f => f(ABORT)); aborts.clear();
    if (text) setTimeout(() => modal(`<h2>انتهى اللعب عبر الشبكة</h2><p>${esc(text)}</p><button class="btn go wide">حسنًا</button>`));
  }

  function start(net) {
    NET = net; ONL.on = true;
    net.onEnd(t => stop(t));
    // seats: the host sits at 0, the next player is the partner (2), then right (1) and left (3)
    const order = [0, 2, 1, 3];
    const seats = [null, null, null, null], names = BOT.slice();
    net.players.forEach((p, k) => { seats[order[k]] = p.id; names[order[k]] = p.name; });
    if (net.isHost) {
      ONL.client = false; ONL.seat = seats.map((id, p) => p === 0 ? null : id);
      NAMES = names; G = { score: [0, 0], dealer: rnd4() };
      net.onAction(onAnswer); net.onDrop(onDrop);
      [...aborts].forEach(f => f(ABORT)); aborts.clear();   // the table starts again, online
    } else {
      ONL.client = true; mySeat = order[net.players.findIndex(p => p.id === net.me)] || 0;
      R = null; G = { score: [0, 0], dealer: 0 }; NAMES = byView(names, mySeat);
      [...aborts].forEach(f => f(ABORT)); aborts.clear();   // stop the local table: the host runs it
      $('#hand').innerHTML = ''; $('#pub').innerHTML = ''; clearSlots(); hideReveal(); $('#modal').hidden = true;
      panel('<span class="hint">ننتظر أن يوزّع المضيف</span>'); render();
      net.onEvent(onEvent); net.onView(onView);
    }
  }

  /* ---------------- host ---------------- */
  const waits = new Map(); let askN = 0;
  rAsk = (p, kind, data) => {
    if (!NET || !ONL.seat[p]) return Promise.resolve(null);
    const id = ++askN, pid = ONL.seat[p];
    return wait(res => { waits.set(id, { res, p, kind, data }); NET.show(pid, { ask: { id, kind, ...data } }); })
      .then(v => { waits.delete(id); if (NET && ONL.seat[p]) NET.show(pid, { ask: null }); return v; });
  };
  function onAnswer(a, from) {
    if (!a || a.ans == null) return; const w = waits.get(a.ans); if (!w || ONL.seat[w.p] !== from) return;
    let v = clean(a.v, w.p);
    if (v && w.kind === 'bid') {   // the bid must fit the round: the first round's hokum is the shown card's suit, the second's is another suit
      const ps = su(w.data.pub);
      if (v.t === 'hokum') v.suit = w.data.phase === 1 ? ps : v.suit != null && v.suit !== ps ? v.suit : null;
      if ((v.t === 'hokum' && v.suit == null && w.data.phase !== 'over') || (v.t === 'ashkal' && !w.data.canAshkal) || (w.data.phase === 'over' && !['sun', 'pass'].includes(v.t))) v = null;
    }
    if (v && w.kind === 'play' && v.sawa && !w.data.sawa) v = null;
    w.res(v);
  }
  function clean(v, p) {   // only answers the rules allow; anything else counts as "no answer" and the computer decides
    if (!v || typeof v !== 'object') return null;
    if ('t' in v) return ['pass', 'sun', 'hokum', 'ashkal'].includes(v.t) ? { t: v.t, suit: v.t === 'hokum' ? (v.suit >= 0 && v.suit < 4 ? v.suit | 0 : null) : undefined } : null;
    if ('v' in v) return v.v === 'sun' || v.v === 'hokum' ? v.v : null;
    if ('yes' in v) return { yes: !!v.yes, lock: !!v.lock };
    if (v.sawa) return { sawa: true };
    if ('c' in v) return { c: v.c | 0 };
    return null;
  }
  function onDrop(id) {
    const p = ONL.seat.indexOf(id); if (p < 0) return;
    ONL.seat[p] = null; for (const w of waits.values()) if (w.p === p) w.res(null);
    say(p, 'خرج، والكمبيوتر يكمّل');
  }
  // the host's own drawing goes out to the others too
  const tell = v => { if (NET && ONL.on && !ONL.client) ONL.seat.forEach((id, s) => { if (id) NET.room.send({ k: 'e', v: { ...v, s } }, id); }); };
  onlEv = v => tell(v);
  const wrap = (name, fn) => { const f = window[name]; window[name] = function (...a) { const r = f.apply(this, a); try { fn(...a); } catch (e) { console.error(e); } return r; }; };
  wrap('render', () => { if (NET && ONL.on && !ONL.client && !sendT) sendT = setTimeout(sync, 30); });
  wrap('say', (p, t) => tell({ e: 'say', p, t }));
  wrap('placeTrick', (p, c) => tell({ e: 'card', p, c }));
  wrap('collect', w => tell({ e: 'collect', w }));
  wrap('clearSlots', () => tell({ e: 'clear' }));
  wrap('hideReveal', keep => tell({ e: 'hide', keep: !!keep }));
  wrap('showReveal', (ds, best) => tell({ e: 'reveal', ds, best: { p: best.p, x: best.x } }));
  wrap('panel', html => { if (!/<button|دورك/.test(html)) tell({ e: 'panel', html }); });
  wrap('summary', s => tell({ e: 'sum', sum: { ...s, best: s.best ? { p: s.best.p, x: s.best.x } : null } }));
  function sync() {
    sendT = 0; if (!NET || !ONL.on || ONL.client) return;
    ONL.seat.forEach((id, s) => { if (id) NET.room.send({ k: 'e', v: { e: 'st', s, st: snap(s) } }, id); });
  }
  function snap(s) {
    const g = { score: team(G.score, s), dealer: rot(G.dealer, s) };
    if (!R) return { g, names: byView(NAMES, s), r: null };
    const decl = byView(R.decl || [false, false, false, false], s);
    const r = {
      hands: byView(R.hands, s).map((h, i) => i === 0 ? h.slice() : h.map(() => -1)),
      trick: R.trick.map(x => ({ p: rot(x.p, s), c: x.c })), mode: R.mode, trump: R.trump, pub: R.pub,
      buyer: rot(R.buyer, s), turn: rot(R.turn, s), mult: R.mult || 1, lock: !!R.lock, qahwa: !!R.qahwa,
      proj: byView(R.proj, s).map((ps, i) => i === 0 || decl[i] ? ps : []), decl,
      showNow: R.showNow && byView(R.showNow, s), rvOn: !!R.rvOn, both: !!R.both, pinfo: R.pinfo && byView(R.pinfo, s),
      ab: team(R.ab, s), tw: team(R.tw, s), baloot: rot(R.baloot, s), sawa: rot(R.sawa, s),
      lastDbl: R.lastDbl == null || R.lastDbl < 0 ? -1 : s % 2 ? 1 - R.lastDbl : R.lastDbl, resolved: !!R.resolved,
    };
    return { g, names: byView(NAMES, s), r };
  }

  /* ---------------- a player's phone ---------------- */
  function onEvent(v) {
    if (!NET || !ONL.client) return; const s = v.s ?? mySeat; mySeat = s;
    switch (v.e) {
      case 'st': {
        const st = v.st; G = st.g; NAMES = st.names;
        if (st.r) { const keep = R && R.ekkaP; R = { ...st.r, played: new Set(), known: [new Set, new Set, new Set, new Set], void: [new Set, new Set, new Set, new Set], who: {}, actual: st.r.proj[0], ekkaP: keep }; }
        else R = null;
        render(); return;
      }
      case 'say': return say(rot(v.p, s), v.t);
      case 'card': {
        const p = rot(v.p, s), from = (p === 0 ? $('#hand') : $('#s' + p + ' .nm')).getBoundingClientRect();
        if (p === 0 && R) { const i = R.hands[0].indexOf(v.c); if (i >= 0) { R.hands[0].splice(i, 1); render(); } }
        return placeTrick(p, v.c, from, p === 0 ? 1 : .45);
      }
      case 'collect': return collect(rot(v.w, s));
      case 'clear': return clearSlots();
      case 'hide': return hideReveal(v.keep);
      case 'reveal': return R && showReveal(v.ds.map(p => rot(p, s)), { p: rot(v.best.p, s), x: v.best.x });
      case 'panel': if (!askNow) panel(v.html); return;
      case 'sum': {
        const x = v.sum, t = a => team(a, s);
        const sm = { ...x, cp: t(x.cp), pj: t(x.pj), bal: t(x.bal), total: t(x.total), best: x.best ? { p: rot(x.best.p, s), x: x.best.x } : null };
        $('#sheet').innerHTML = summary(sm); $('#modal').hidden = false; $('#sheet .btn').textContent = 'حسنًا';
        $('#sheet .btn').onclick = () => { $('#modal').hidden = true; }; return;
      }
      case 'final': {
        const [a, b] = team(v.score, s);
        $('#sheet').innerHTML = `<h2>${a > b ? 'مبروك، فزتم!' : 'فازوا عليكم هذه المرة'}</h2><p>النتيجة النهائية: لنا ${a} · لهم ${b}</p><button class="btn go wide">حسنًا</button>`;
        $('#modal').hidden = false; $('#sheet .btn').onclick = () => { $('#modal').hidden = true; }; return;
      }
      case 'faceup': {
        const hs = byView(v.hands, s);
        for (let q = 1; q < 4; q++) { const seat = $('#s' + q), f = document.createElement('div'); f.className = 'faceup'; hs[q].forEach(c => f.appendChild(cardEl(c))); seat.querySelector('.backs').hidden = true; seat.appendChild(f); }
        return;
      }
      case 'faceoff': document.querySelectorAll('.faceup').forEach(e => e.remove()); document.querySelectorAll('.backs').forEach(e => e.hidden = false); return;
    }
  }
  async function onView(v) {
    if (!NET || !ONL.client) return;
    if (!v.ask) { if (askNow) { askNow = null; pending = null; curLegal = null; panel(''); render(); } return; }
    if (askNow && askNow.id === v.ask.id) return;
    const a = askNow = v.ask; let ans = null;
    try {
      if (a.kind === 'bid') {
        ans = await humanBid(a.phase, { pub: a.pub }, a.canAshkal);
        if (ans.t === 'hokum' && ans.suit == null) {   // the second round: name the suit (it stays hidden from the others)
          const ps = su(a.pub), o = []; for (let x = 0; x < 4; x++) if (x !== ps) o.push({ label: 'حكم ' + SU[x], v: x, go: 1 });
          if (rk(a.pub) !== 7) o.push({ label: 'صن', v: 'sun' });
          const x = await ask(o, 'سمّ الحكم'); ans = x === 'sun' ? { t: 'sun' } : { t: 'hokum', suit: x };
        }
      } else if (a.kind === 'confirm') {
        ans = { v: await ask([{ label: 'أكّد الحكم', v: 'hokum', go: 1 }, ...(a.canSun ? [{ label: 'اقلبه صن', v: 'sun' }] : [])], 'حكم ' + SU[a.suit] + ': هل تؤكّده أم تقلبه صن؟') };
      } else if (a.kind === 'dbl') {
        const yes = await ask([{ label: DBW[a.lvl], v: 1, go: 1 }, { label: 'بس', v: 0 }], a.lvl === 2 ? `هل تدبّل على ${a.name}؟` : `${DBW[a.mult]} عليكم. هل ت${a.lvl === 3 ? 'ثرّي' : a.lvl === 4 ? 'فوّر' : 'قهوي'}؟`);
        let lock = false; if (yes && a.lockable) lock = await ask([{ label: 'مفتوح', v: false, go: 1 }, { label: 'مقفل', v: true }], 'مفتوح أم مقفل؟');
        ans = { yes: !!yes, lock };
      } else if (a.kind === 'play') {
        curLegal = a.legal; render();
        const el = $('#panel'); el.innerHTML = '<span class="hint">دورك، اختر ورقة</span>';
        if (a.sawa) { const b = document.createElement('button'); b.className = 'btn sm go'; b.textContent = 'سوا'; b.onclick = () => { if (pending) { const f = pending; pending = null; f({ sawa: true }); } }; el.appendChild(b); }
        const r = await wait(res => pending = res); curLegal = null; panel('');
        ans = r.sawa ? { sawa: true } : { c: r.c };
      }
    } catch (e) { if (e !== ABORT) console.error(e); return; }
    if (askNow !== a || !NET) return;
    askNow = null; NET.toHost({ ans: a.id, v: ans }); render();
  }

  if (!PIFOnline.fromLink(OPTS)) showMenu();
})();
