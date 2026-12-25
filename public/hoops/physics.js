/* The ball's physics for رمية السلة. Meters and seconds; the hoop's center is the origin on the floor plan, y up, the board toward +z.
   Everything that is drawn is solid: board (all its sides), rim, neck, arm, pole, pad, stands, walls, ceiling and floor. No three.js here, so it can be tested alone. */
export const G = 9.81, BALL_R = .12, RIM_Y = 3.05, RIM_R = .225, RIM_T = .011, BOARD_Z = .375, BOARD_W = .9, BOARD_LO = 2.9, BOARD_HI = 4.0, BASE_Z = 1.575,
  NET_H = .42, POLE_Z = BOARD_Z + 1.4, STEP = 1 / 480;
export const ROOM = { x: 18, z0: BASE_Z - 26, z1: BASE_Z + 6, top: 13 };
export const netR = k => RIM_R * (1 - .42 * k);   // the net's radius, k = 0 at the rim and 1 at its end
// boxes: center, half sizes, bounce, friction
const box = (n, x, y, z, w, h, d, e, mu) => ({ n, x, y, z, w: w / 2, h: h / 2, d: d / 2, e, mu });
export const STANDS = [];
for (const side of [-1, 1]) for (let i = 0; i < 6; i++) STANDS.push(box('stand', side * (10 + i * 1.3), .22 + i * .45, BASE_Z - 7, 2, .45, 16, .5, .5));
export const BOXES = [
  box('board', 0, (BOARD_HI + BOARD_LO) / 2, BOARD_Z + .015, BOARD_W * 2 + .05, BOARD_HI - BOARD_LO + .05, .035, .7, .35),
  box('neck', 0, RIM_Y, (RIM_R + BOARD_Z) / 2, .06, .03, BOARD_Z - RIM_R, .5, .4),
  box('arm', 0, 3.35, BOARD_Z + .72, .14, .14, 1.4, .55, .4),
  box('pad', 0, .8, POLE_Z, .92, 1.6, .27, .35, .6), ...STANDS];
const POLE = { r: .105, top: 3.4 };

export function newBall(p, v, spin = 9) {
  const h = Math.hypot(v.vx, v.vz) || 1;   // backspin, as from a real hand
  return { x: p.x, y: p.y, z: p.z, vx: v.vx, vy: v.vy, vz: v.vz, wx: -spin * v.vz / h, wy: 0, wz: spin * v.vx / h, age: 0, touched: false, over: false, scored: false, hits: {} };
}
/* n = from the surface to the ball. The bounce, and the grip that trades spin for speed (a ball is a thin shell) */
function hit(b, nx, ny, nz, e, mu, name) {
  const vn = b.vx * nx + b.vy * ny + b.vz * nz; if (vn >= 0) return;
  const j = -(1 + (vn > -.35 ? 0 : e)) * vn; b.vx += j * nx; b.vy += j * ny; b.vz += j * nz;
  const rx = -nx * BALL_R, ry = -ny * BALL_R, rz = -nz * BALL_R;
  let tx = b.vx + b.wy * rz - b.wz * ry, ty = b.vy + b.wz * rx - b.wx * rz, tz = b.vz + b.wx * ry - b.wy * rx;
  const m = tx * nx + ty * ny + tz * nz; tx -= m * nx; ty -= m * ny; tz -= m * nz; const t = Math.hypot(tx, ty, tz);
  if (t > 1e-6) {
    const k = Math.min(mu * j, .4 * t) / t; tx *= -k; ty *= -k; tz *= -k; b.vx += tx; b.vy += ty; b.vz += tz;
    const I = 1.5 / (BALL_R * BALL_R); b.wx += (ry * tz - rz * ty) * I; b.wy += (rz * tx - rx * tz) * I; b.wz += (rx * ty - ry * tx) * I;
  }
  b.hits[name] = (b.hits[name] || 0) + 1;
}
function vsBox(b, o) {
  const dx = b.x - o.x, dy = b.y - o.y, dz = b.z - o.z;
  if (Math.abs(dx) > o.w + BALL_R || Math.abs(dy) > o.h + BALL_R || Math.abs(dz) > o.d + BALL_R) return false;
  const cx = Math.max(-o.w, Math.min(o.w, dx)), cy = Math.max(-o.h, Math.min(o.h, dy)), cz = Math.max(-o.d, Math.min(o.d, dz));
  let nx = dx - cx, ny = dy - cy, nz = dz - cz; const d = Math.hypot(nx, ny, nz); if (d >= BALL_R) return false;
  if (d > 1e-9) { nx /= d; ny /= d; nz /= d; b.x = o.x + cx + nx * BALL_R; b.y = o.y + cy + ny * BALL_R; b.z = o.z + cz + nz * BALL_R; }
  else {   // the center got inside: out by the nearest face
    const px = o.w - Math.abs(dx), py = o.h - Math.abs(dy), pz = o.d - Math.abs(dz); nx = ny = nz = 0;
    if (pz <= px && pz <= py) { nz = Math.sign(dz) || -1; b.z = o.z + nz * (o.d + BALL_R); } else if (px <= py) { nx = Math.sign(dx) || 1; b.x = o.x + nx * (o.w + BALL_R); } else { ny = Math.sign(dy) || 1; b.y = o.y + ny * (o.h + BALL_R); }
  }
  hit(b, nx, ny, nz, o.e, o.mu, o.n); return true;
}
function vsRim(b) {
  const h = Math.hypot(b.x, b.z); if (h < 1e-6) return false;
  const qx = b.x / h * RIM_R, qz = b.z / h * RIM_R, dx = b.x - qx, dy = b.y - RIM_Y, dz = b.z - qz, d = Math.hypot(dx, dy, dz), min = BALL_R + RIM_T;
  if (d >= min || d < 1e-9) return false;
  const nx = dx / d, ny = dy / d, nz = dz / d; b.x = qx + nx * min; b.y = RIM_Y + ny * min; b.z = qz + nz * min; hit(b, nx, ny, nz, .5, .4, 'rim'); return true;
}
function vsPole(b) {
  if (b.y > POLE.top + BALL_R) return false; const dx = b.x, dz = b.z - POLE_Z, d = Math.hypot(dx, dz), min = POLE.r + BALL_R; if (d >= min || d < 1e-9) return false;
  if (b.y > POLE.top) { b.y = POLE.top + BALL_R; hit(b, 0, 1, 0, .5, .4, 'pole'); return true; }
  b.x = dx / d * min; b.z = POLE_Z + dz / d * min; hit(b, dx / d, 0, dz / d, .55, .4, 'pole'); return true;
}
/* cloth: it holds the ball that is inside, slows it, and gives way to one that brushes it from outside */
function vsNet(b, dt) {
  const k = (RIM_Y - b.y) / NET_H; if (k < 0 || k > 1.2) return 0; const h = Math.hypot(b.x, b.z);
  if (b.over) {
    const f = Math.exp(-7 * dt); b.vx *= f; b.vz *= f; if (b.vy < -2.2) b.vy *= Math.exp(-5 * dt);
    const lim = Math.max(.012, netR(Math.min(1, k)) - BALL_R + .02);
    if (h > lim) { const nx = b.x / h, nz = b.z / h, v = b.vx * nx + b.vz * nz, s = Math.min(1, 40 * dt); b.x -= nx * (h - lim) * s; b.z -= nz * (h - lim) * s; if (v > 0) { b.vx -= v * nx; b.vz -= v * nz; } }
    return 1;
  }
  const r = netR(Math.min(1, k)) + BALL_R * .8;
  if (k <= 1 && h < r && h > 1e-6) { const nx = b.x / h, nz = b.z / h, v = b.vx * nx + b.vz * nz; if (v < 0) { const s = 1 - Math.exp(-30 * dt); b.vx -= v * nx * s; b.vz -= v * nz * s; } return .5; }
  return 0;
}
/* one small step of STEP seconds. Returns true at the moment the ball is in */
export function step(b, dt = STEP) {
  b.age += dt; b.vy -= G * dt; const py = b.y; b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt;
  // over the ring's opening and going down through it; it counts once the ball is really through
  if (!b.over && b.vy < 0 && py > RIM_Y && b.y <= RIM_Y && Math.hypot(b.x, b.z) < RIM_R) b.over = true;
  else if (b.over && !b.scored && b.y > RIM_Y) b.over = false;
  b.net = vsNet(b, dt);
  for (let i = 0; i < 4; i++) {   // again when one push moves the ball into something else (between the rim and the board)
    let any = vsRim(b), r = Math.hypot(b.x, b.z) < 3;
    for (const o of BOXES) if (o.n === 'stand' ? !r : r) any = vsBox(b, o) || any;
    any = vsPole(b) || any; if (!any) break; if (b.hits.rim || b.hits.board || b.hits.neck) b.touched = true;
  }
  if (b.z > ROOM.z1 - BALL_R) { b.z = ROOM.z1 - BALL_R; hit(b, 0, 0, -1, .65, .5, 'wall'); }
  if (b.z < ROOM.z0 + BALL_R) { b.z = ROOM.z0 + BALL_R; hit(b, 0, 0, 1, .65, .5, 'wall'); }
  if (Math.abs(b.x) > ROOM.x - BALL_R) { const s = Math.sign(b.x); b.x = s * (ROOM.x - BALL_R); hit(b, -s, 0, 0, .65, .5, 'wall'); }
  if (b.y > ROOM.top - BALL_R) { b.y = ROOM.top - BALL_R; hit(b, 0, -1, 0, .5, .4, 'ceiling'); }
  if (b.y < BALL_R) { b.y = BALL_R; hit(b, 0, 1, 0, .74, .6, 'floor'); const f = Math.exp(-.35 * dt); b.vx *= f; b.vz *= f; }
  if (b.over && !b.scored && b.y < RIM_Y - BALL_R * .7) { b.scored = true; return true; }
  return false;
}
