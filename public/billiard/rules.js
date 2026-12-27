/* Billiards: the rules of 8-ball, without any drawing. Players 0 and 1. Groups: 's' solids 1-7, 't' stripes 9-15 */
import { R, HL, HW, VMAX, MAX_SPIN, newBall, free, runShot } from './physics.js';
export const kind = id => id === 0 ? 'cue' : id === 8 ? '8' : id < 8 ? 's' : 't';
const HEAD = HL / 2, FOOT = -HL / 2;
export function rack(rnd = Math.random) {
  const mix = a => { for (let i = a.length - 1; i > 0; i--) { const j = rnd() * (i + 1) | 0;[a[i], a[j]] = [a[j], a[i]]; } return a; };
  const s = mix([1, 2, 3, 4, 5, 6, 7]), t = mix([9, 10, 11, 12, 13, 14, 15]), slot = Array(15).fill(0);
  slot[4] = 8; const c = mix([s.pop(), t.pop()]); slot[10] = c[0]; slot[14] = c[1];
  const rest = mix([...s, ...t]); for (let i = 0; i < 15; i++) if (!slot[i]) slot[i] = rest.pop();
  const B = [newBall(0, 0, HEAD)]; let k = 0;
  for (let r = 0; r < 5; r++) for (let i = 0; i <= r; i++) B[slot[k++]] = newBall(slot[k - 1], (i - r / 2) * (2 * R + 1.2e-4) + (rnd() - .5) * 5e-5, FOOT - r * (R * Math.sqrt(3) + 1.2e-4) + (rnd() - .5) * 5e-5);
  return B;
}
/* put a ball back on the foot spot, or the nearest free place behind it */
export function respot(B, id) {
  const b = B[id]; for (let i = 0; i < 400; i++) { const z = FOOT - i * .003, zz = z < -HL + R ? FOOT + (i - 200) * .003 : z; if (free(B, 0, zz, id)) { Object.assign(b, newBall(id, 0, zz)); return; } }
}
export class Game {
  constructor(first = 0) { this.turn = first; this.group = [null, null]; this.phase = 'break'; this.hand = 'head'; this.winner = null; this.shots = 0; }
  left(B, p) { const g = this.group[p]; return g ? B.filter(b => b.on && kind(b.id) === g).map(b => b.id) : null; }
  /* balls this player may hit first */
  legal(B, p = this.turn) {
    const g = this.group[p]; if (!g) return B.filter(b => b.on && b.id && b.id !== 8).map(b => b.id);
    const l = this.left(B, p); return l.length ? l : [8];
  }
  /* where the cue ball may be put */
  canPlace(B, x, z) { return free(B, x, z) && (this.hand !== 'head' || z >= HEAD - 1e-9); }
  /* the shot is over. legal = legal() before the shot, ev = what happened. Changes the balls when one goes back */
  judge(B, legal, ev) {
    const me = this.turn, op = 1 - me, brk = this.phase === 'break', out = { me, foul: null, pots: [], group: null, again: false, win: null };
    let first = null, rail = false; const rails = new Set();
    for (const e of ev) {
      if (e.t === 'ball' && first === null && (e.a === 0 || e.b === 0)) first = e.a || e.b;
      if (e.t === 'rail') { if (first !== null) rail = true; if (e.a) rails.add(e.a); }
      if (e.t === 'pot') out.pots.push(e.a);
    }
    this.shots++; const cue = out.pots.includes(0), eight = out.pots.includes(8), balls = out.pots.filter(i => i && i !== 8);
    if (cue) out.foul = 'cue';
    else if (first === null) out.foul = 'none';
    else if (!brk && !legal.includes(first)) out.foul = 'wrong';
    else if (brk ? !out.pots.length && rails.size < 4 : !out.pots.length && !rail) out.foul = brk ? 'weak' : 'rail';
    if (eight) {
      if (brk) { respot(B, 8); out.back8 = true; }
      else { this.winner = out.win = !out.foul && legal.length === 1 && legal[0] === 8 ? me : op; return out; }
    }
    if (!brk && !out.foul && !this.group[me] && balls.length) { const g = kind(balls[0]); this.group[me] = out.group = g; this.group[op] = g === 's' ? 't' : 's'; }
    const mine = brk || !this.group[me] ? balls.length > 0 || (brk && eight) : balls.some(i => kind(i) === this.group[me]);
    out.again = !out.foul && mine; if (!out.again) this.turn = op;
    this.hand = out.foul ? (brk && cue ? 'head' : 'any') : null; this.phase = 'play';
    if (cue) this.replaceCue(B);
    return out;
  }
  replaceCue(B) {
    for (let i = 0; i < 400; i++) { const x = (i % 2 ? 1 : -1) * Math.ceil(i / 2) * .003 % (HW - R), z = HEAD + (i / 100 | 0) * .08; if (free(B, x, z)) { Object.assign(B[0], newBall(0, x, z)); return; } }
  }
}
/* ---------- over the network: the host's device keeps the true table (Host) and sends every change to both players ---------- */
export const pack = B => B.map(b => b.on ? [b.x, b.z] : 0);
export const unpack = a => a.map((p, i) => { const b = newBall(i, p ? p[0] : 0, p ? p[1] : 9); b.on = !!p; return b; });
export const info = G => ({ turn: G.turn, group: [...G.group], phase: G.phase, hand: G.hand, winner: G.winner, shots: G.shots });
export class Host {
  constructor(first = 0) { this.n = 0; this.fresh(first); }
  fresh(first) { this.first = first; this.G = new Game(first); this.B = rack(); this.view = { n: ++this.n, after: pack(this.B), game: info(this.G), first }; return this.view; }
  /* a player's shot: the new view, or null when it is not allowed (not his turn, an old message, a bad place) */
  shot(seat, s) {
    const G = this.G, B = this.B; if (!s || s.n !== this.n || seat !== G.turn || G.winner !== null) return null;
    const v = ['x', 'z', 'dx', 'dz', 'sp', 'side', 'top'].map(k => +s[k]); if (!v.every(Number.isFinite)) return null;
    let [x, z, dx, dz, sp, side, top] = v; const l = Math.sqrt(dx * dx + dz * dz), q = Math.sqrt(side * side + top * top); if (l < .5) return null; dx /= l; dz /= l; sp = Math.max(.2, Math.min(VMAX, sp)); if (q > MAX_SPIN) { side *= MAX_SPIN / q; top *= MAX_SPIN / q; }
    if (G.hand) { if (!G.canPlace(B, x, z)) return null; B[0].x = x; B[0].z = z; }
    const before = pack(B), legal = G.legal(B), C = unpack(before), r = G.judge(C, legal, runShot(C, dx, dz, sp, side, top)); this.B = unpack(pack(C));
    return this.view = { n: ++this.n, before, shot: { dx, dz, sp, side, top }, by: seat, after: pack(C), game: info(G), r, first: this.first };
  }
}
