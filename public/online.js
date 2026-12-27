/* online.js — play a party game online, each player on their own phone.
   Load after ../net.js. Styled with the game's own colours (--bg --panel --line --ink --muted and opts.accent).

   PIFOnline.open({
     game: "mafia", title: "مافيا الليل", min: 4, max: 16, accent: "var(--blood)", onAccent: "#fff",
     note: "…",                              // a line under the title (optional)
     start(net) { … },                       // the game starts: everyone gets a net (below)
     back() { … },                           // the player left the online screen without playing
   });
   A link with ?room=CODE opens the room straight away (PIFOnline.fromLink(opts) returns true if it did).
   opts.leave() (optional): a "اطلع" button on the status bar while playing calls it.

   PIFOnline.menu({ title, sub, local: "على جوال واحد", localSub, onLocal(), onSettings(), how: ["short rule", …], net: opts })
     the game's first screen: play over the network, the game's own way, settings.

   net (host-run game: the host's device runs the game and tells each player what to show):
     net.me, net.isHost, net.players [{id,name}] (fixed at start, host first)
     net.toHost(a)            a player's move → the host's onAction (the host's own moves too)
     net.onAction(fn(a, id))  host only
     net.show(id, v)          what that player should see (a plain object); kept so a player who drops and comes back gets it again
     net.onView(fn(v))        draw what the host sent
     net.all(v)               broadcast an event to everyone else (not kept): net.onEvent(fn(v))
     net.onDrop(fn(id))       host: a player left for good (30 s)
     net.onEnd(fn(text))      the game was closed (the host left, or the room closed)
     net.leave()
*/
(function () {
  const SERVER = location.origin;
  const NAME_KEY = "pif-online-name";
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const css = `
.onl{position:fixed;inset:0;z-index:60;background:var(--bg);color:var(--ink);overflow:auto;display:flex;justify-content:center;font-family:inherit}
.onl .in{width:100%;max-width:440px;padding:56px 18px 28px;display:flex;flex-direction:column;gap:14px;box-sizing:border-box}
.onl h1{margin:0;text-align:center;font-size:28px;font-weight:800}
.onl .s{margin:0;text-align:center;color:var(--muted);font-size:15px;line-height:1.6}
.onl .b{appearance:none;background:var(--panel,var(--felt2));border:1px solid var(--line);border-radius:14px;padding:14px;font:inherit;font-size:17px;font-weight:700;color:var(--ink);width:100%;cursor:pointer}
.onl .b.go{background:var(--onl-acc);border-color:var(--onl-acc);color:var(--onl-on)}
.onl .b.gh{background:transparent;font-weight:500;color:var(--muted)}
.onl .b:disabled{opacity:.45;cursor:default}
.onl .b:active:not(:disabled){transform:scale(.98)}
.onl input{box-sizing:border-box;width:100%;background:var(--panel,var(--felt2));border:1px solid var(--line);border-radius:12px;padding:13px;font:inherit;font-size:17px;color:var(--ink);text-align:center;-webkit-user-select:text;user-select:text}
.onl input.code{letter-spacing:.3em;font-weight:800;text-transform:uppercase;direction:ltr}
.onl label{font-size:13px;color:var(--muted);margin-bottom:-8px}
.onl .row{display:flex;gap:8px}.onl .row>*{flex:1;min-width:0}
.onl .box{background:var(--panel,var(--felt2));border:1px solid var(--line);border-radius:18px;padding:16px;display:flex;flex-direction:column;gap:10px;text-align:center}
.onl .big{font-size:40px;font-weight:800;letter-spacing:.18em;direction:ltr;color:var(--onl-acc)}
.onl .ps{display:flex;flex-direction:column;gap:6px;text-align:start}
.onl .ps div{display:flex;align-items:center;gap:8px;border:1px solid var(--line);border-radius:12px;padding:10px 12px;font-size:16px}
.onl .ps small{margin-inline-start:auto;color:var(--muted);font-size:12px}
.onl .ps .x{margin-inline-start:6px;background:none;border:0;color:var(--muted);font-size:18px;cursor:pointer;padding:0 4px}
.onl .err{color:#e8735f;text-align:center;font-size:14px;min-height:20px;margin:0}
.onl .dot{width:8px;height:8px;border-radius:50%;background:#6fcf8a;flex:none}
.onl .dot.off{background:var(--muted)}
.onl-bar{position:fixed;bottom:calc(env(safe-area-inset-bottom,0px) + 8px);left:8px;z-index:40;font-size:12px;color:var(--muted);background:rgb(127 127 127/.16);border-radius:999px;padding:3px 10px;direction:rtl;display:inline-flex;align-items:center;gap:8px;pointer-events:auto}
.pifbar .onl-bar{position:static;margin-inline-start:auto;font-size:12.5px;padding:4px 6px 4px 12px}
.onl-bar.bad{color:#e8735f}
.onl-bar button{border:0;background:var(--onl-acc,rgb(127 127 127/.3));color:var(--onl-on,inherit);font:inherit;font-weight:700;border-radius:999px;padding:2px 10px;cursor:pointer}
.onl.mnu{z-index:48}
.onl.mnu .in{justify-content:center;min-height:100%;gap:12px;padding-top:64px}
.onl .logo{display:flex;flex-direction:column;align-items:center;gap:6px;margin-bottom:14px}
.onl .logo img{width:84px;height:84px;border-radius:22px}
.onl .opt{display:flex;flex-direction:column;align-items:center;gap:3px;padding:16px 14px}
.onl .opt small{font-size:13px;font-weight:500;opacity:.75}
.onl.mnu .row .b{font-size:15.5px;min-height:52px;padding:10px}
.onl .b:focus-visible{outline:3px solid var(--onl-acc);outline-offset:2px}
.onl .how{margin:0;padding:0;list-style:none;counter-reset:h;display:flex;flex-direction:column;gap:14px;font-size:16px;line-height:1.7}
.onl .how li{counter-increment:h;display:flex;gap:12px}
.onl .how li::before{content:counter(h,arabic-indic);flex:none;width:30px;height:30px;border-radius:50%;background:var(--onl-acc);color:var(--onl-on);font-weight:800;display:flex;align-items:center;justify-content:center;font-size:15px}
@media (hover:hover){.onl .b:not(:disabled):hover{filter:brightness(1.08)}}`;
  function addCss() { if (document.getElementById("onl-css")) return; const s = document.createElement("style"); s.id = "onl-css"; s.textContent = css; document.head.appendChild(s); }

  function myName() {
    try { const u = window.PIF && PIF.name; if (u) return u; } catch (e) {}
    try { return localStorage.getItem(NAME_KEY) || ""; } catch (e) { return ""; }
  }
  function keepName(n) { try { localStorage.setItem(NAME_KEY, n); } catch (e) {} }
  // the name used in each room, so a player who reloads the page gets his own seat back
  const seatKey = c => "pif-seat:" + c, seatName = c => { try { return sessionStorage.getItem(seatKey(c)) || ""; } catch (e) { return ""; } };
  const codeFromLink = () => (new URLSearchParams(location.search).get("room") || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  function dropLink() { if (/[?&](room|online)=/.test(location.search)) history.replaceState(null, "", location.pathname); }
  const linkOf = code => location.origin + location.pathname + "?room=" + code;

  function open(opts, codeIn) {
    addCss();
    const el = document.createElement("div"); el.className = "onl"; el.dir = "rtl"; el.lang = "ar";
    el.style.setProperty("--onl-acc", opts.accent || "var(--ink)"); el.style.setProperty("--onl-on", opts.onAccent || "var(--bg)");
    document.body.appendChild(el);
    const $ = s => el.querySelector(s);
    let room = null, started = false;
    const close = () => { el.remove(); };
    const back = () => { if (room) room.leave(); room = null; dropLink(); close(); opts.back && opts.back(); };

    function first() {
      el.innerHTML = `<div class="in"><h1>${esc(opts.title)}</h1><p class="s" style="margin-top:-8px">عبر الشبكة</p><p class="s">${opts.note ? esc(opts.note) : "كل لاعب يلعب من جواله. افتح غرفة وأرسل الرابط إلى أصدقائك، أو ادخل برمز."}</p>
        <label>اسمك</label><input id="nm" maxlength="14" placeholder="اسمك" value="${esc(myName())}" autocomplete="off">
        <button class="b go" id="mk">افتح غرفة</button>
        <div class="row"><input class="code" id="cd" maxlength="6" placeholder="الرمز" autocomplete="off" value="${esc(codeIn || "")}"><button class="b" id="jn">ادخل</button></div>
        <p class="err" id="err"></p><button class="b gh" id="bk">رجوع</button></div>`;
      const name = () => { const n = $("#nm").value.trim(); if (!n) { $("#err").textContent = "اكتب اسمك."; $("#nm").focus(); return null; } keepName(n); return n; };
      $("#mk").onclick = () => { const n = name(); if (n) connect(n, null); };
      $("#jn").onclick = () => { const n = name(), c = $("#cd").value.trim().toUpperCase(); if (!n) return; if (c.length < 4) { $("#err").textContent = "اكتب رمز الغرفة."; return; } connect(n, c); };
      $("#cd").onkeydown = e => { if (e.key === "Enter") $("#jn").click(); };
      $("#bk").onclick = back;
      const nm = codeIn && (seatName(codeIn) || myName()); if (nm) connect(nm, codeIn);
    }

    async function connect(name, code) {
      const err = $("#err"); if (err) err.textContent = "جارٍ الاتصال…";
      el.querySelectorAll(".b").forEach(b => b.disabled = true);
      try {
        room = await GameNet.join({ server: SERVER, game: opts.game, code: code || undefined, name, max: opts.max, public: true, label: opts.title });
      } catch (e) {
        room = null; el.querySelectorAll(".b").forEach(b => b.disabled = false);
        const m = String(e && e.message || "");
        if ($("#err")) $("#err").textContent = /full/i.test(m) ? "الغرفة ممتلئة." : /exist|not found|no such|closed/i.test(m) || code ? "لم نجد غرفة بهذا الرمز." : "تعذّر الاتصال. حاول مرة أخرى.";
        return;
      }
      try { sessionStorage.setItem(seatKey(room.code), name); } catch (e) {}
      if (room.state.started) { // the game is already on: wait for the host to send us our screen
        return begin(room.state.started);
      }
      wait();
    }

    function wait() {
      dropLink(); history.replaceState(null, "", location.pathname + "?room=" + room.code);
      const draw = () => {
        if (started || !room) return;
        const ps = [...room.players.values()], n = ps.length, host = room.isHost;
        el.innerHTML = `<div class="in"><h1>${esc(opts.title)}</h1><p class="s" style="margin-top:-8px">عبر الشبكة</p>
          <div class="box"><p class="s">رمز الغرفة</p><div class="big">${esc(room.code)}</div><button class="b" id="sh">أرسل الرابط إلى أصدقائك</button></div>
          <div class="ps">${ps.map(p => `<div><span class="dot"></span>${esc(p.name)}${p.id === room.id ? " (أنت)" : ""}<small>${p.id === room.host ? "المضيف" : ""}</small>${host && p.id !== room.id ? `<button class="x" data-k="${esc(p.id)}" aria-label="إخراج اللاعب">×</button>` : ""}</div>`).join("")}</div>
          <p class="s">${n < opts.min ? `ننتظر ${opts.min - n === 1 ? "لاعبًا واحدًا" : opts.min - n === 2 ? "لاعبين اثنين" : (opts.min - n) + " لاعبين"} على الأقل` : host ? (opts.ready ? esc(opts.ready(n)) : "هل أنتم جاهزون؟") : "ننتظر أن يبدأ المضيف"}</p>
          ${host ? `<button class="b go" id="go" ${n < opts.min ? "disabled" : ""}>ابدأ</button>` : ""}
          <p class="err" id="err"></p><button class="b gh" id="bk">اخرج من الغرفة</button></div>`;
        $("#sh").onclick = async () => {
          const url = linkOf(room.code), text = `تعال نلعب ${opts.title}: ${url}`;
          try { if (navigator.share) { await navigator.share({ title: opts.title, text, url }); return; } } catch (e) { return; }
          try { await navigator.clipboard.writeText(url); $("#sh").textContent = "نُسخ الرابط ✓"; } catch (e) { prompt("انسخ الرابط", url); }
        };
        el.querySelectorAll("[data-k]").forEach(b => b.onclick = () => room.kick(b.dataset.k));
        $("#bk").onclick = back;
        const go = $("#go"); if (go) go.onclick = () => {
          const order = [room.id, ...ps.map(p => p.id).filter(id => id !== room.id)];
          const list = order.map(id => ({ id, name: room.players.get(id).name }));
          room.setState({ started: list }); room.config({ public: false });
          room.send({ k: "go", list }); begin(list);
        };
      };
      room.on("join", draw).on("leave", draw).on("host", draw).on("player", draw);
      room.on("msg", d => { if (d && d.k === "go" && !started) begin(d.list); });
      room.on("status", s => { if (s === "closed" && !started && room) { room = null; first(); const e = $("#err"); if (e) e.textContent = "انقطع الاتصال بالغرفة."; } });
      draw();
    }

    function begin(list) {
      if (started) return; started = true; close();
      opts.start(makeNet(room, list, opts));
    }
    first();
  }

  function makeNet(room, list, opts) {
    let hostId = list[0].id, myId = room.id;
    const isHost = room.id === hostId;
    const H = { action: [], view: [], event: [], drop: [], end: [] }, last = new Map(), gone = new Map();
    let ended = false;
    const bar = document.createElement("div"), txt = document.createElement("span"); bar.className = "onl-bar"; bar.appendChild(txt);
    bar.style.setProperty("--onl-acc", opts.accent || "var(--ink)"); bar.style.setProperty("--onl-on", opts.onAccent || "var(--bg)");
    if (opts.leave) { const lb = document.createElement("button"); lb.type = "button"; lb.textContent = "اخرج"; lb.onclick = () => opts.leave(); bar.appendChild(lb); }
    const row = document.querySelector(".pifbar>div"); if (row) row.insertBefore(bar, row.querySelector(".pifth")); else document.body.appendChild(bar);
    const status = () => { txt.textContent = (room.status === "online" ? "عبر الشبكة · " : "نعيد الاتصال… · ") + room.code; bar.classList.toggle("bad", room.status !== "online"); };
    status(); room.on("status", s => { status(); if (s === "closed") end("انقطع الاتصال باللعبة."); });
    const end = t => { if (ended) return; ended = true; bar.remove(); H.end.forEach(f => f(t)); };
    room.on("msg", (d, from) => {
      if (!d) return;
      if (d.k === "a" && isHost) H.action.forEach(f => f(d.a, from));
      else if (d.k === "v" && from === hostId) H.view.forEach(f => f(d.v));
      else if (d.k === "e" && from === hostId) H.event.forEach(f => f(d.v));
      else if (d.k === "host" && !isHost && d.old === hostId) { hostId = from; list[0].id = from; }
      else if (d.k === "hi" && isHost && last.has(from)) room.send({ k: "v", v: last.get(from) }, from);
      else if (d.k === "swap" && isHost) {   // a player reloaded the page: same name, new connection
        const e = list.find(x => x.id === d.old);
        if (e && !room.players.has(d.old)) { e.id = from; clearTimeout(gone.get(d.old)); if (last.has(d.old)) { last.set(from, last.get(d.old)); last.delete(d.old); room.send({ k: "v", v: last.get(from) }, from); } }
      }
    });
    room.on("join", (p, back) => { if (isHost && last.has(p.id)) { clearTimeout(gone.get(p.id)); room.send({ k: "v", v: last.get(p.id) }, p.id); } });
    room.on("leave", id => {
      if (id === hostId && !isHost) { setTimeout(() => { if (!room.players.has(hostId)) end("خرج المضيف من اللعبة."); }, 31000); return; }
      if (isHost && list.some(x => x.id === id)) gone.set(id, setTimeout(() => { if (!room.players.has(id)) H.drop.forEach(f => f(id)); }, 31000));
    });
    // the connection came back with a new id (the server restarted): keep the seat
    room.on("welcome", () => {
      if (room.id === myId) return;
      const old = myId; myId = room.id; net.me = myId;
      const e = list.find(x => x.id === old); if (e) e.id = myId;
      if (isHost) {
        hostId = myId; room.send({ k: "host", old });
        if (last.has(old)) { last.set(myId, last.get(old)); last.delete(old); }
      } else room.send({ k: "swap", old }, hostId);
    });
    // a player who came back asks the host for the screen again
    if (!isHost) {
      const mine = list.find(x => x.id === room.id), old = !mine && list.find(x => x.name === (room.players.get(room.id) || {}).name && !room.players.has(x.id));
      if (mine) setTimeout(() => room.send({ k: "hi" }, hostId), 300);
      else if (old) { const o = old.id; old.id = room.id; setTimeout(() => room.send({ k: "swap", old: o }, hostId), 300); }
      else setTimeout(() => end("بدأت اللعبة قبل دخولك. انتظر الجولة القادمة."), 50);
    }
    const net = {
      me: room.id, isHost, players: list, code: room.code, room,
      name: id => (list.find(x => x.id === id) || {}).name || "",
      toHost(a) { if (isHost) setTimeout(() => H.action.forEach(f => f(a, room.id))); else room.send({ k: "a", a }, hostId); },
      onAction(f) { H.action.push(f); return net; },
      show(id, v) { last.set(id, v); if (id === room.id) setTimeout(() => H.view.forEach(f => f(v))); else room.send({ k: "v", v }, id); },
      onView(f) { H.view.push(f); return net; },
      all(v) { room.send({ k: "e", v }); },
      onEvent(f) { H.event.push(f); return net; },
      onDrop(f) { H.drop.push(f); return net; },
      onEnd(f) { H.end.push(f); return net; },
      online: id => room.players.has(id),
      leave() { ended = true; bar.remove(); try { room.leave(); } catch (e) {} dropLink(); },
    };
    return net;
  }

  // the first screen of a game that can be played over the network
  function menu(m) {
    addCss(); document.querySelectorAll(".onl.mnu").forEach(e => e.remove());
    const el = document.createElement("div"); el.className = "onl mnu"; el.dir = "rtl"; el.lang = "ar";
    const o = m.net || {}; el.style.setProperty("--onl-acc", o.accent || "var(--ink)"); el.style.setProperty("--onl-on", o.onAccent || "var(--bg)");
    const icon = document.querySelector('link[rel="icon"]');
    el.innerHTML = `<div class="in"><div class="logo">${icon ? `<img src="${esc(icon.href)}" alt="">` : ""}<h1>${esc(m.title || o.title || "")}</h1>${m.sub ? `<p class="s">${esc(m.sub)}</p>` : ""}</div>
      <button class="b go opt" id="mNet">العب عبر الشبكة<small>كل لاعب يلعب من جواله</small></button>
      <button class="b opt" id="mLoc">${esc(m.local || "العب")}${m.localSub ? `<small>${esc(m.localSub)}</small>` : ""}</button>
      ${m.how || m.onSettings ? `<div class="row">${m.how ? `<button class="b" id="mHow">كيف ألعب</button>` : ""}${m.onSettings ? `<button class="b" id="mSet">الإعدادات</button>` : ""}</div>` : ""}</div>`;
    document.body.appendChild(el);
    const close = () => el.remove();
    el.querySelector("#mNet").onclick = () => { close(); open(Object.assign({}, o, { back() { o.back && o.back(); menu(m); } }), ""); };
    el.querySelector("#mLoc").onclick = () => { close(); m.onLocal && m.onLocal(); };
    const hw = el.querySelector("#mHow"); if (hw) hw.onclick = () => {
      el.scrollTop = 0; el.querySelector(".in").innerHTML = `<h1>كيف ألعب</h1><ol class="how">${m.how.map(x => `<li><span>${esc(x)}</span></li>`).join("")}</ol><button class="b go" id="mBack">فهمت</button>`;
      el.querySelector("#mBack").onclick = () => { close(); menu(m); };
    };
    const st = el.querySelector("#mSet"); if (st) st.onclick = () => { close(); m.onSettings(() => menu(m)); };
    return close;
  }

  window.PIFOnline = {
    open: opts => open(opts, ""), menu,
    fromLink(opts) {
      if (new URLSearchParams(location.search).has("online")) { dropLink(); open(opts, ""); return true; }   // ?online=1: the site's "open a room" link
      const c = codeFromLink(); if (!c) return false; open(opts, c); return true;
    },
    esc,
  };
})();
