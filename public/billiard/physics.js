/* Billiards: the movement of the balls, without any drawing (used by the page, the computer player and the tests).
   Only + - * / and square roots, so every phone and computer gets exactly the same shot (play over the network needs that).
   Meters and seconds, a 9-foot table: x across, z along (the cue ball starts at +z), y up. Ball mass = 1.
   Every touch is found at its exact moment inside a step, so a ball can never be inside another ball or a cushion. */
export const R = .028575, HW = .635, HL = 1.27, DT = 1 / 600, VMAX = 8.5, MAX_SPIN = .5;
const G = 9.81, MU_SLIDE = .2, MU_ROLL = .0105, SPIN_DEC = 9, E_BALL = .95, MU_BALL = .055, MU_RAIL = .14, NOSE = .2, EPS = 1e-9;

const len = (x, z) => Math.sqrt(x * x + z * z);

/* ---------- table ---------- */
const CM = .09, SM = .0685, CJ = .075, SJ = .055;   // pocket mouths and the length of their sides
const C1 = .788010753606722, S1 = .6156614753256583, C2 = .27563735581699916, S2 = .9612616959383189;   // their slopes: 38 and 74 degrees
export const POCKETS = [];
for (const sz of [-1, 0, 1]) for (const sx of [-1, 1]) POCKETS.push(sz
  ? { x: sx * (HW + .014), z: sz * (HL + .014), r: .062, ax: sx * (HW - .012), az: sz * (HL - .012), nx: -sx * Math.SQRT1_2, nz: -sz * Math.SQRT1_2 }
  : { x: sx * (HW + .064), z: 0, r: .062, ax: sx * (HW + .01), az: 0, nx: -sx, nz: 0, side: true });
/* the six cushions: side of a pocket, the straight edge, side of a pocket */
export const CUSHIONS = [];
for (const s of [-1, 1]) {
  CUSHIONS.push([[-HW + CM - C1 * CJ, s * (HL + S1 * CJ)], [-HW + CM, s * HL], [HW - CM, s * HL], [HW - CM + C1 * CJ, s * (HL + S1 * CJ)]]);
  for (const t of [-1, 1]) CUSHIONS.push([[s * (HW + S2 * SJ), t * (SM - C2 * SJ)], [s * HW, t * SM], [s * HW, t * (HL - CM)], [s * (HW + S1 * CJ), t * (HL - CM + C1 * CJ)]]);
}
const SEGS = [], PTS = [];
for (const c of CUSHIONS) {
  for (let i = 0; i < 3; i++) {
    const [ax, az] = c[i], [bx, bz] = c[i + 1], l = len(bx - ax, bz - az), ux = (bx - ax) / l, uz = (bz - az) / l;
    let nx = -uz, nz = ux; const [mx, mz] = c[1], [ex, ez] = c[2], cx = (mx + ex) / 2, cz = (mz + ez) / 2;
    // the normal points to the playing side: away from the middle of the cushion's rubber
    const bxk = cx + Math.sign(cx) * (Math.abs(cx) > HW - .01 ? .03 : 0), bzk = cz + Math.sign(cz) * (Math.abs(cz) > HL - .01 ? .03 : 0);
    if ((bxk - ax) * nx + (bzk - az) * nz > 0) { nx = -nx; nz = -nz; }
    SEGS.push({ ax, az, ux, uz, l, nx, nz });
  }
  for (const p of c) PTS.push(p);
}

/* ---------- balls ---------- */
export const newBall = (id, x, z) => ({ id, x, z, vx: 0, vz: 0, wx: 0, wy: 0, wz: 0, on: true, mv: false });
export const cloneBalls = a => a.map(b => ({ ...b }));
export const moving = a => a.some(b => b.on && b.mv);
/* the cue: dir = unit vector, side and top in parts of the ball's radius (up to MAX_SPIN) */
export function strike(b, dx, dz, speed, side = 0, top = 0) {
  b.vx = dx * speed; b.vz = dz * speed; const k = 2.5 * speed / R;
  b.wx = dz * k * top; b.wz = -dx * k * top; b.wy = k * side; b.mv = true;
}
const hitBalls = (a, b, vn, nx, nz) => { const J = (1 + E_BALL) / 2 * vn; a.vx -= J * nx; a.vz -= J * nz; b.vx += J * nx; b.vz += J * nz; rub(a, b, J, nx, nz); };
/* the balls also rub each other: a little throw and spin */
const rub = (a, b, J, nx, nz) => {
  const vn = (a.vx - b.vx) * nx + (a.vz - b.vz) * nz, wx = a.wx + b.wx, wy = a.wy + b.wy, wz = a.wz + b.wz;
  let sx = a.vx - b.vx - vn * nx + R * wy * nz, sy = R * (wz * nx - wx * nz), sz = a.vz - b.vz - vn * nz - R * wy * nx;
  const s = Math.sqrt(sx * sx + sy * sy + sz * sz);
  if (s > 1e-7) {
    const f = -Math.min(MU_BALL * J, s / 7) / s, fx = sx * f, fy = sy * f, fz = sz * f, k = 2.5 / R;
    a.vx += fx; a.vz += fz; b.vx -= fx; b.vz -= fz;
    const tx = -nz * fy * k, ty = (nz * fx - nx * fz) * k, tz = nx * fy * k;
    a.wx += tx; a.wy += ty; a.wz += tz; b.wx += tx; b.wy += ty; b.wz += tz;
  }
  a.mv = b.mv = true;
};
/* a ball that hits a tight group (the rack): all of them are pressed together at the same moment, like springs, and share the hit */
const TOUCH = 4e-4, K = 1e9;
function group(B, a, b) {
  const g = [a, b], pairs = [];
  for (let i = 0; i < g.length; i++) for (const o of B) if (o.on && !g.includes(o) && len(o.x - g[i].x, o.z - g[i].z) < 2 * R + TOUCH) g.push(o);
  if (g.length < 3) return null;
  for (let i = 0; i < g.length; i++) for (let j = i + 1; j < g.length; j++) { const dx = g[j].x - g[i].x, dz = g[j].z - g[i].z, l = Math.sqrt(dx * dx + dz * dz); if (l < 2 * R + TOUCH) pairs.push({ a: g[i], b: g[j], nx: dx / l, nz: dz / l, d: 0, top: 0, J: 0 }); }
  return pairs;
}
function press(pairs, v) {
  const dm = Math.sqrt(Math.sqrt(v * v / K)), h = dm / v / 40;   // small enough to follow the squeeze
  for (let n = 0; n < 4000; n++) {
    let live = false;
    for (const p of pairs) { p.d += ((p.a.vx - p.b.vx) * p.nx + (p.a.vz - p.b.vz) * p.nz) * h; if (p.d > p.top) p.top = p.d; }
    for (const p of pairs) {
      if (p.d <= 0) { p.top = 0; continue; } live = true;
      const j = K * p.d * Math.sqrt(p.d) * (p.d < p.top ? E_BALL * E_BALL : 1) * h;
      p.a.vx -= j * p.nx; p.a.vz -= j * p.nz; p.b.vx += j * p.nx; p.b.vz += j * p.nz; p.J += j;
    }
    if (!live && n) break;
  }
  for (const p of pairs) if (p.J > 0) rub(p.a, p.b, p.J, p.nx, p.nz);
}
const hitRail = (b, nx, nz) => {
  // the edge of the cushion is higher than the middle of the ball (NOSE, in radii): it also turns the ball's roll around
  const vn = -(b.vx * nx + b.vz * nz), roll = R * (b.wx * nz - b.wz * nx), vc = Math.max(.2 * vn, vn - NOSE * roll), e = Math.max(.6, .84 - .025 * vn), J = (1 + e) * vc / (1 + 2.5 * NOSE * NOSE);
  b.wx += 2.5 * J * NOSE / R * nz; b.wz -= 2.5 * J * NOSE / R * nx;
  const sx = b.vx + vn * nx - R * b.wy * nz, sy = -R * (b.wz * nx - b.wx * nz), sz = b.vz + vn * nz + R * b.wy * nx, s = Math.sqrt(sx * sx + sy * sy + sz * sz);
  b.vx += J * nx; b.vz += J * nz;
  if (s > 1e-7) {
    const f = -Math.min(MU_RAIL * J, s / 3.5) / s, fx = sx * f, fy = sy * f, fz = sz * f, k = -2.5 / R;
    b.vx += fx; b.vz += fz; b.wx += -nz * fy * k; b.wy += (nz * fx - nx * fz) * k; b.wz += nx * fy * k;
  }
};
/* when does a point moving from (px,pz) with (vx,vz) come within d of the origin; -1 = not within max */
const reach = (px, pz, vx, vz, d, max) => {
  const b = px * vx + pz * vz; if (b >= 0) return -1;
  const a = vx * vx + vz * vz, c = px * px + pz * pz - d * d; if (c <= 0) return 0;
  const q = b * b - a * c; if (q < 0) return -1;
  const t = c / (-b + Math.sqrt(q)); return t <= max ? t : -1;
};
/* the first cushion a ball meets */
const H = { t: 0, nx: 0, nz: 0 };
function railHit(b, max) {
  H.t = -1; let best = max;
  const m = R + (Math.abs(b.vx) + Math.abs(b.vz)) * max + 1e-6; if (Math.abs(b.x) + m < HW && Math.abs(b.z) + m < HL) return false;
  for (const s of SEGS) {
    const vn = b.vx * s.nx + b.vz * s.nz; if (vn >= -EPS) continue;
    const d = (b.x - s.ax) * s.nx + (b.z - s.az) * s.nz; if (d < 0) continue;
    const t = Math.max(0, (d - R) / -vn); if (t > best) continue;
    const k = (b.x + b.vx * t - s.ax) * s.ux + (b.z + b.vz * t - s.az) * s.uz; if (k < 0 || k > s.l) continue;
    best = t; H.t = t; H.nx = s.nx; H.nz = s.nz;
  }
  for (const [x, z] of PTS) {
    const t = reach(b.x - x, b.z - z, b.vx, b.vz, R, best); if (t < 0) continue;
    const nx = b.x + b.vx * t - x, nz = b.z + b.vz * t - z, l = len(nx, nz) || 1;
    if ((b.vx * nx + b.vz * nz) / l >= -EPS) continue;
    best = t; H.t = t; H.nx = nx / l; H.nz = nz / l;
  }
  return H.t >= 0;
}
function pocketed(b) {
  if (Math.abs(b.x) < HW - .06 || (Math.abs(b.z) > .08 && Math.abs(b.z) < HL - .06)) return -1;
  for (let i = 0; i < 6; i++) { const p = POCKETS[i]; if ((b.x - p.x) ** 2 + (b.z - p.z) ** 2 < p.r * p.r) return i; }
  return -1;
}
/* one step of DT. ev collects what happened: {t:'ball',a,b,v} {t:'rail',a,v} {t:'pot',a,p,vx,vz} */
export function step(B, ev) {
  let rem = DT;
  for (let guard = 0; guard < 300; guard++) {
    let t = rem, kind = 0, i1, i2, nx, nz;
    for (let i = 0; i < B.length; i++) {
      const a = B[i]; if (!a.on || !a.mv) continue;
      if (railHit(a, t)) { t = H.t; kind = 1; i1 = a; nx = H.nx; nz = H.nz; }
      for (let j = 0; j < B.length; j++) {
        const b = B[j]; if (j === i || !b.on || (b.mv && j < i)) continue;
        const px = a.x - b.x, pz = a.z - b.z, vx = a.vx - b.vx, vz = a.vz - b.vz, q = 2 * R + (Math.abs(vx) + Math.abs(vz)) * t;
        if (px > q || px < -q || pz > q || pz < -q) continue;
        const h = reach(px, pz, vx, vz, 2 * R, t); if (h < 0) continue;
        const cx = -(px + vx * h), cz = -(pz + vz * h), l = Math.sqrt(cx * cx + cz * cz) || 1;
        if ((vx * cx + vz * cz) / l <= 1e-7) continue;
        t = h; kind = 2; i1 = a; i2 = b; nx = cx / l; nz = cz / l;
      }
    }
    for (const b of B) if (b.on && b.mv) { b.x += b.vx * t; b.z += b.vz * t; }
    rem -= t;
    if (kind === 1) { const v = -(i1.vx * nx + i1.vz * nz); hitRail(i1, nx, nz); ev && ev.push({ t: 'rail', a: i1.id, v }); }
    else if (kind === 2) { const v = (i1.vx - i2.vx) * nx + (i1.vz - i2.vz) * nz; ev && ev.push({ t: 'ball', a: i1.id, b: i2.id, v });
      const g = v > .02 && group(B, i1, i2); if (g) press(g, v); else hitBalls(i1, i2, v, nx, nz); }
    for (const b of B) if (b.on && b.mv) {
      const p = pocketed(b); if (p < 0) continue;
      ev && ev.push({ t: 'pot', a: b.id, p, vx: b.vx, vz: b.vz }); b.on = b.mv = false; b.vx = b.vz = b.wx = b.wy = b.wz = 0;
    }
    if (!kind || rem <= 0) break;
  }
  // the cloth: a sliding ball grips until it rolls, then slowly stops
  for (const b of B) {
    if (!b.on || !b.mv) continue;
    const ux = b.vx + R * b.wz, uz = b.vz - R * b.wx, u = Math.sqrt(ux * ux + uz * uz);
    if (u > 3.5 * MU_SLIDE * G * DT) {
      const fx = -MU_SLIDE * G * DT * ux / u, fz = -MU_SLIDE * G * DT * uz / u;
      b.vx += fx; b.vz += fz; b.wx -= 2.5 * fz / R; b.wz += 2.5 * fx / R;
    } else {
      b.vx -= ux * 2 / 7; b.vz -= uz * 2 / 7;
      const v = Math.sqrt(b.vx * b.vx + b.vz * b.vz), k = v > MU_ROLL * G * DT ? 1 - MU_ROLL * G * DT / v : 0;
      b.vx *= k; b.vz *= k; b.wx = b.vz / R; b.wz = -b.vx / R;
    }
    const w = SPIN_DEC * DT; b.wy = b.wy > w ? b.wy - w : b.wy < -w ? b.wy + w : 0;
    if (!b.vx && !b.vz && !b.wy) b.mv = false;
  }
}
/* play a whole shot at once (the computer player and the tests) */
export function runShot(B, dx, dz, speed, side, top) {
  strike(B[0], dx, dz, speed, side, top); const ev = []; let n = 0;
  while (n++ < 30 / DT && B.some(b => b.on && (b.vx || b.vz || b.wx || b.wz))) step(B, ev);
  for (const b of B) { b.mv = false; b.wy = 0; }
  return ev;
}
/* where the first touch sends the balls, played with the same movement as the real shot: for the aiming line.
   h = what cast() found. Gives the way of the hit ball, and the points the cue ball goes through */
export function predict(B, h, dx, dz, speed, side, top, far) {
  const c = newBall(0, B[0].x, B[0].z), o = h.ball && newBall(h.ball.id, h.ball.x, h.ball.z), A = o ? [c, o] : [c], ev = [], path = []; let way = null, gone = 0, n = 0;
  strike(c, dx, dz, Math.max(speed, Math.sqrt(1.2 + 3.2 * h.t)), side, top);
  while (n++ < 3000 && !ev.length && c.mv) step(A, ev);
  if (!ev.length) return { way, path };
  if (o) { const v = len(o.vx, o.vz) || 1; way = { x: o.vx / v, z: o.vz / v }; o.on = false; }
  path.push([c.x, c.z]); const k = ev.length;
  for (n = 0; n < 900 && gone < far && c.on && (c.vx || c.vz || c.wx || c.wz); n++) { const x = c.x, z = c.z; step(A, ev); if (ev.length > k) break; gone += len(c.x - x, c.z - z); if (gone >= far * path.length / 8) path.push([c.x, c.z]); }
  if (path.length < 9) path.push([c.x, c.z]);
  return { way, path };
}
/* what the cue ball meets first when sent straight: for the aiming line */
export function cast(B, x, z, dx, dz) {
  let t = 9, ball = null; const me = { x, z, vx: dx, vz: dz };
  for (const b of B) if (b.on && b.id !== 0) { const h = reach(x - b.x, z - b.z, dx, dz, 2 * R, t); if (h >= 0) { t = h; ball = b; } }
  let n = null; if (railHit(me, t)) { t = H.t; ball = null; n = { x: H.nx, z: H.nz }; }
  // or straight into a pocket
  let pot = false; for (const p of POCKETS) { const h = reach(x - p.x, z - p.z, dx, dz, p.r, t); if (h >= 0) { t = h; pot = true; ball = n = null; } }
  return { t, x: x + dx * t, z: z + dz * t, ball, n, pot };
}
/* may a ball stand here */
export const free = (B, x, z, me = 0, gap = 5e-5) => Math.abs(x) <= HW - R && Math.abs(z) <= HL - R && B.every(b => !b.on || b.id === me || len(b.x - x, b.z - z) >= 2 * R + gap);
