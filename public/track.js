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
  window.PIF = { signedIn: ok, user: ok ? cred.user : null,
    kalima: e => send("/stats/kalima", e),
    kalimaImport: list => send("/stats/kalima", { list, import: true }) };
})();
