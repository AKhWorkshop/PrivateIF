/* Billiards: the computer player. It tries shots on a copy of the table, scores what would happen, then plays the best one
   with a hand as steady as its level. think() is a generator: the page runs it bit by bit so nothing freezes. */
import { R, HW, HL, POCKETS, VMAX, cloneBalls, runShot, free } from './physics.js';
import { Game, kind } from './rules.js';
export const LEVELS = {
  1: { hand: .02, pow: .14, tops: 3, speeds: [2.4], spins: [0], look: 0, fan: 10 },
  2: { hand: .0065, pow: .07, tops: 5, speeds: [1.7, 3], spins: [0], look: .5, fan: 26 },
  3: { hand: .0012, pow: .025, tops: 7, speeds: [1.3, 2.1, 3.4], spins: [0, .4, -.4], look: 1, fan: 48 },
};
const seg = (B, ax, az, bx, bz, skip) => {   // is the way clear for a ball
  const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1e-9;
  for (const b of B) { if (!b.on || skip.includes(b.id)) continue; const t = Math.max(0, Math.min(1, ((b.x - ax) * dx + (b.z - az) * dz) / l2)); if (Math.hypot(ax + dx * t - b.x, az + dz * t - b.z) < 2 * R - 2e-4) return false; }
  return true;
};
/* straight shots from (x,z): each with how wide the allowed error of the aim is */
export function pots(B, legal, x = B[0].x, z = B[0].z) {
  const out = [];
  for (const id of legal) {
    const o = B[id];
    for (const p of POCKETS) {
      const dx = p.ax - o.x, dz = p.az - o.z, d2 = Math.hypot(dx, dz) || 1e-6, ux = dx / d2, uz = dz / d2;
      if (-(ux * p.nx + uz * p.nz) < (p.side ? .55 : .3)) continue;
      const gx = o.x - ux * 2 * R, gz = o.z - uz * 2 * R; if (Math.abs(gx) > HW - R + 1e-6 || Math.abs(gz) > HL - R + 1e-6) continue;
      const cx = gx - x, cz = gz - z, d1 = Math.hypot(cx, cz) || 1e-6, cos = (cx * ux + cz * uz) / d1; if (cos < .22) continue;
      if (!seg(B, o.x, o.z, p.ax, p.az, [0, id]) || !seg(B, x, z, gx, gz, [0, id])) continue;
      const tol = (p.side ? .026 : .03) / d2 * 2 * R * cos / d1;
      out.push({ id, dx: cx / d1, dz: cz / d1, tol, cos, d: d1 / cos + d2 });
    }
  }
  return out.sort((a, b) => b.tol - a.tol);
}
const ease = (B, legal) => { const p = pots(B, legal); return p.length ? Math.min(1, p[0].tol / .02) + (p[1] ? Math.min(1, p[1].tol / .02) * .2 : 0) : 0; };
export const gauss = (rnd = Math.random) => Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(6.283185307 * rnd());
const turn = (dx, dz, a) => ({ dx: dx * Math.cos(a) - dz * Math.sin(a), dz: dx * Math.sin(a) + dz * Math.cos(a) });

export function* think(game, B, level, rnd = Math.random) {
  const L = LEVELS[level], me = game.turn, legal = game.legal(B); let place = null;
  if (game.phase === 'break') {
    const x = (rnd() - .5) * .3, a = B.reduce((m, b) => b.on && b.id && b.z > m.z ? b : m, { z: -9 }), l = Math.hypot(a.x - x, a.z - HL / 2);
    place = { x, z: HL / 2 }; return finish({ dx: (a.x - x) / l, dz: (a.z - HL / 2) / l, sp: VMAX * (level === 1 ? .72 : .95), side: 0, top: 0 });
  }
  if (game.hand) {   // ball in hand: the easiest place behind a pot
    let best = null;
    for (const id of legal) for (const p of POCKETS) {
      const o = B[id], dx = p.ax - o.x, dz = p.az - o.z, d = Math.hypot(dx, dz) || 1e-6; if (-(dx * p.nx + dz * p.nz) / d < (p.side ? .6 : .35) || !seg(B, o.x, o.z, p.ax, p.az, [0, id])) continue;
      for (const back of [.2, .34, .5]) for (const a of [0, .3, -.3]) {
        const q = turn(-dx / d, -dz / d, a), x = o.x + q.dx * back, z = o.z + q.dz * back; if (!game.canPlace(B, x, z)) continue;
        const s = pots(B, [id], x, z)[0]; if (s && (!best || s.tol > best.tol)) best = { x, z, tol: s.tol };
      }
    }
    if (!best) for (let i = 0; i < 200 && !best; i++) { const x = (rnd() * 2 - 1) * (HW - R), z = game.hand === 'head' ? HL / 2 + rnd() * (HL / 2 - R) : (rnd() * 2 - 1) * (HL - R); if (game.canPlace(B, x, z)) best = { x, z }; }
    if (best) { place = best; B = cloneBalls(B); B[0].x = best.x; B[0].z = best.z; }
  }
  const tryShot = s => {
    const c = cloneBalls(B), g = Object.assign(new Game(), { turn: me, group: [...game.group], phase: 'play' }), ev = runShot(c, s.dx, s.dz, s.sp, s.side, s.top), r = g.judge(c, legal, ev);
    if (r.win !== null) return r.win === me ? 1000 : -1000;
    if (r.foul) return -100 - 20 * (L.look ? ease(c, g.legal(c)) : 0);
    const e = L.look ? ease(c, g.legal(c)) : 0;
    return r.again ? 60 + r.pots.length + 30 * L.look * e : -30 * L.look * e;
  };
  let best = null; const keep = (s, v) => { if (!best || v > best.v) best = { ...s, v }; };
  const list = pots(B, legal).slice(0, L.tops);
  if (level === 1) { // plays the first pot that comes to its mind
    if (list.length) { const s = list[rnd() * Math.min(2, list.length) | 0]; return finish({ ...s, sp: Math.min(4.5, 1.5 + s.d * .9), side: 0, top: 0 }); }
  } else for (const s of list) for (const k of L.speeds) for (const top of L.spins) {
    const sp = Math.min(5, Math.sqrt(k * k * .6 + s.d * 1.1) / Math.max(.45, s.cos)), sh = { ...s, sp, side: 0, top }; let v = tryShot(sh); yield;
    if (v < 50) for (const a of [.25, -.25, .55, -.55]) { const t = { ...sh, ...turn(s.dx, s.dz, a * s.tol) }; const w = tryShot(t); yield; if (w >= 50) { v = w; Object.assign(sh, t); break; } }
    // would it still go in when the hand is a little off
    if (v >= 50) { let ok = 1; for (const a of [L.hand, -L.hand]) { const w = tryShot({ ...sh, ...turn(sh.dx, sh.dz, a) }); yield; ok += w >= 50 ? 1 : w < -90 ? -1 : 0; } v = v * ok / 3 - (3 - ok) * 8; }
    keep(sh, v);
  }
  if (!best || best.v < 15) {   // nothing to pot: at least a legal shot that leaves little for the other player
    const c = B[0];
    for (let i = 0; i < L.fan; i++) {
      const o = B[legal[i % legal.length]], direct = i < L.fan * .6, l = Math.hypot(o.x - c.x, o.z - c.z) || 1, off = direct ? Math.asin(Math.min(1, 2 * R / l)) * (rnd() * 1.9 - .95) : rnd() * 6.28;
      const q = turn((o.x - c.x) / l, (o.z - c.z) / l, off), s = { ...q, sp: 1 + rnd() * 2.6, side: 0, top: 0 }; keep(s, tryShot(s)); yield;
    }
  }
  return finish(best);
  function finish(s) { const q = turn(s.dx, s.dz, gauss(rnd) * L.hand); return { place, dx: q.dx, dz: q.dz, sp: Math.min(VMAX, Math.max(.4, s.sp * (1 + gauss(rnd) * L.pow))), side: s.side, top: s.top }; }
}
