/* Points started on 23 December 2026. Whoever solved the word of the day on the 22nd gets its points once, by the same rules.
   The day's games are only kept on the player's own device, so the page sends them. Can be deleted after 5 January 2027. */
window.pifYesterday = async (user, send) => {
  const day = "2026-12-22", flag = "pif-back-" + day + "-" + user, best = {};
  try {
    if (localStorage.getItem(flag) || Date.now() > Date.parse("2027-01-06T00:00:00+03:00")) return null;
    for (const m of ["w", "c", "p"]) for (const l of [3, 4, 5, 6]) {
      const g = JSON.parse(localStorage.getItem(`kalima-d-${m}-${l}-${day}`) || "null");
      if (g && g.done && g.won && g.tries <= (m === "c" ? 8 : 6)) best[m] = Math.max(best[m] || 1, g.hard && m !== "c" ? 2 : 1);
    }
    if (!Object.keys(best).length) return null;
    const r = await send({ g: "kalima", k: "back", won: true, best });
    if (r && !r.error) { localStorage.setItem(flag, "1"); return r; }
  } catch (e) {}
  return null;
};
