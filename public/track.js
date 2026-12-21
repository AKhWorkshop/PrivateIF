/* PrivateIF: counts active play time on a game page and sends game results to the site's stats.
   Needs the site account (signed in on the home page). Include: <script src="../track.js" data-game="mygame"></script> */
(function () {
  let cred = null;
  try { cred = JSON.parse(localStorage.getItem("gamenet-account:" + location.origin)); } catch (e) {}
  const me = document.currentScript;
  const game = ((me && me.dataset.game) || location.pathname.split("/").filter(Boolean)[0] || "").toLowerCase();
  const ok = !!(cred && cred.user && cred.id && cred.token && /^[a-z0-9_-]{1,32}$/.test(game));
  const send = (path, body, keep) => !ok ? Promise.resolve(null) :
    fetch(location.origin + path, { method: "POST", keepalive: !!keep, body: JSON.stringify(body),
      headers: { "content-type": "application/json", authorization: "Bearer " + cred.id + "." + cred.token } })
      .then(r => r.json()).catch(() => null);
  // time counts while the page is in front and was used in the last 3 minutes
  let secs = 0, started = false, last = Date.now(), tick = Date.now();
  const used = () => { last = Date.now(); };
  const step = () => { const now = Date.now(), dt = (now - tick) / 1000; tick = now; if (document.visibilityState === "visible" && now - last < 180000) secs += Math.min(dt, 30); };
  const flush = keep => { step(); const s = Math.floor(secs); if (s < 5) return; secs -= s; send("/stats/play", { game, secs: s, start: !started }, keep); started = true; };
  if (ok) {
    ["pointerdown", "keydown", "touchstart", "wheel"].forEach(e => addEventListener(e, used, { passive: true, capture: true }));
    setInterval(step, 5000); setInterval(() => flush(false), 60000);
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") flush(true); else { tick = Date.now(); used(); } });
    addEventListener("pagehide", () => flush(true));
  }
  // taps stay taps: no double-tap zoom on phones (tapping cards or letters fast zoomed the page in and out),
  // and nothing that pokes out sideways for a moment (a card in flight) can shift or zoom out the page
  const tapCss = document.createElement("style"); tapCss.textContent = "html,body{touch-action:manipulation}html{overflow-x:hidden}"; document.head.appendChild(tapCss);
  // big screens: the games are laid out for phones, so the whole page is zoomed to fill a computer screen.
  // data-base = the page's height at zoom 1 that should fill the screen; data-full = elements that fill the screen's height
  const fitCss = document.createElement("style"); document.head.appendChild(fitCss);
  const base = +(me && me.dataset.base) || 0, full = (me && me.dataset.full) || "", minFull = (me && me.dataset.minfull) || "";
  const fit = () => {
    const w = innerWidth, h = innerHeight;
    let z = base && w >= 900 && !matchMedia("(pointer: coarse)").matches ? Math.min(1.7, h / base, w / 760) : 1;
    z = Math.floor(z * 20) / 20;
    fitCss.textContent = z <= 1.05 ? "" : `body{zoom:${z}}` + (full ? `${full}{height:${h / z}px!important}` : "") + (minFull ? `${minFull}{min-height:${h / z}px!important}` : "");
  };
  if (base) { fit(); addEventListener("resize", fit); }
  // the site's colours are every game's default look (pages with data-themes); a small switch goes back to the game's own colours
  let th = null; const tk = "pif-th-" + game;
  if (me && me.dataset.themes) {
    th = "pif"; try { th = localStorage.getItem(tk) || "pif"; } catch (e) {}
    document.documentElement.dataset.th = th;
  }
  // the top bar: "home" (and the colours switch) sit right above the game, as wide as the game, on phones and computers
  const barCss = document.createElement("style"); document.head.appendChild(barCss);
  addEventListener("DOMContentLoaded", () => {
    const home = document.querySelector(".home"); if (!home) return;
    const box = document.querySelector(".app,.wrap"), mw = box ? parseFloat(getComputedStyle(box).maxWidth) || 480 : 480;
    barCss.textContent = `.pifbar{position:fixed;top:calc(env(safe-area-inset-top,0px) + 6px);left:0;right:0;z-index:50;display:flex;justify-content:center;pointer-events:none}
.pifbar>div{width:100%;max-width:${mw}px;padding-inline:14px;box-sizing:border-box;display:flex;align-items:center;gap:6px;direction:rtl}
.pifbar .home,.pifbar .pifth{position:static!important;inset:auto!important;pointer-events:auto;display:inline-flex;align-items:center;gap:4px;font:600 13px/1.2 inherit;font-family:inherit;color:var(--muted,inherit);opacity:.9;text-decoration:none;background:rgb(127 127 127/.16);border:0;border-radius:999px;padding:5px 12px;cursor:pointer;-webkit-tap-highlight-color:transparent}
.pifbar .home:hover,.pifbar .pifth:hover{opacity:1;background:rgb(127 127 127/.26)}
.pifbar .pifth{margin-inline-start:auto}`;
    const bar = document.createElement("div"), row = document.createElement("div"); bar.className = "pifbar"; bar.appendChild(row);
    home.textContent = "→ الرئيسية"; home.setAttribute("aria-label", "الرئيسية"); row.appendChild(home);
    if (th) {
      const b = document.createElement("button"); b.type = "button"; b.className = "pifth";
      const label = () => { b.textContent = th === "pif" ? "الألوان: الصندوق" : "الألوان: الأصلية"; };
      label(); b.onclick = () => { th = th === "pif" ? "own" : "pif"; document.documentElement.dataset.th = th; try { localStorage.setItem(tk, th); } catch (e) {} label(); };
      row.appendChild(b);
    }
    document.body.appendChild(bar);
  });
  window.PIF = { signedIn: ok, user: ok ? cred.user : null,
    kalima: e => send("/stats/kalima", e),
    kalimaImport: list => send("/stats/kalima", { list, import: true }) };
})();
