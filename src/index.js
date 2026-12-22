// =====================================================================
//  game-rooms: one multiplayer server for all your browser games
//  Cloudflare Worker + Durable Objects (works on the free plan)
//
//  Routes
//    GET  /                      health check
//    GET  /new/:game             a fresh room code
//    GET  /quick/:game?max=8     code of a public room with space (or a new one)
//    GET  /lobby/:game           public rooms of that game
//    WS   /room/:game/:code      join a room (query: name, data, max, public, label, token)
//
//  Accounts and saves (no password: each device gets a secret token;
//  a one-time transfer code moves the account to another device)
//    POST   /account               create an account → {id, token}
//    GET    /account               my account: name, games with saves      (auth)
//    PUT    /account               {name}                                   (auth)
//    POST   /account/reset         sign out every other device              (auth)
//    GET    /save/:game            my save for that game                    (auth)
//    PUT    /save/:game            {data, v?}  v = expected version          (auth)
//    DELETE /save/:game                                                      (auth)
//    POST   /transfer              a one-time code, valid 24 h              (auth)
//    POST   /transfer/claim        {code} → {id, token} on this device
//  auth = header  Authorization: Bearer <id>.<token>
//
//  2.0: a name and a simple password (no e-mail)
//    POST   /auth/register         {user, pass} → {id, token, user}
//    POST   /auth/login            {user, pass} → {id, token, user, admin}
//    POST   /auth/password         {old, pass}; old is not needed after signing in with a temporary password (auth)
//  the account called "admin" signs in with the secret ADMIN_PASS (npx wrangler secret put ADMIN_PASS)
//    GET    /site                  the site's look and its list of games (public)
//    PUT    /site                  {title, accent, bg, games:[{id,name,desc,path,online}]}   (admin)
//    POST   /admin/temp            {user} → {user, pass, until}: a temporary password for a player who forgot theirs (admin)
//    POST   /admin/commit          {message, files:[{path, b64 | text | del}]} → one commit on GitHub (admin)
//    friends and stats (auth; accounts with a name only)
//    GET  /friends                 {friends, incoming, outgoing}
//    POST /friends/add|accept|remove  {user}
//    POST /stats/play              {game, secs, start}   play time from a game page (max 180 s a call)
//    POST /stats/kalima            {m,l,k,won,n,s} one finished word, or {list:[...], import:true} once
//    GET  /stats/me | /stats/friends | /stats/public
//    PUT  /stats/privacy           {priv: pub | anon | friends | none}
//                                  needs the secrets GITHUB_TOKEN and GITHUB_REPO ("owner/repo"); only paths under public/
// =====================================================================
import { DurableObject } from "cloudflare:workers";

const VERSION = "2.3.0";
const ADMIN_ID = "aadmin0000000000";
const CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";   // no 0/O/1/I
const LIMITS = {
  tempPassMs: 24 * 3600_000,    // a temporary password works for a day
  messageBytes: 16 * 1024,      // biggest single message
  playerData: 1000,             // JSON chars of each player's own data
  stateBytes: 64 * 1024,        // whole shared room state
  perSecond: 120,               // messages per player per second
  maxPlayers: 64,
  reconnectMs: 30_000,          // a dropped player can come back as the same player
  emptyRoomMs: 5 * 60_000,      // an empty room is wiped after this
  saveBytes: 256 * 1024,        // one game's save
  devices: 10,                  // signed-in devices per account
  transferMs: 24 * 3600_000,    // a transfer code lives this long
  claimTries: 10,               // wrong transfer codes per IP per hour
};

const newCode = (n = 5) => Array.from(crypto.getRandomValues(new Uint8Array(n)), b => CODE_CHARS[b % CODE_CHARS.length]).join("");
const randId = (p, n = 8) => p + Array.from(crypto.getRandomValues(new Uint8Array(n)), b => (b % 36).toString(36)).join("");
const cleanName = s => String(s ?? "").replace(/[^\p{L}\p{N}_\- .]/gu, "").trim().slice(0, 24) || "Player";
const validGame = g => /^[a-z0-9_-]{1,32}$/i.test(g);
const validCode = c => /^[A-Z0-9]{3,12}$/.test(c);

function cors(env, req) {
  const allowed = (env.ALLOWED_ORIGINS || "*").split(",").map(s => s.trim());
  const origin = req.headers.get("Origin") || "";
  const ok = allowed.includes("*") || allowed.includes(origin);
  return { ok, headers: { "Access-Control-Allow-Origin": allowed.includes("*") ? "*" : (ok ? origin : "null"),
    "Access-Control-Allow-Methods": "GET,POST,PUT,DELETE,OPTIONS", "Access-Control-Allow-Headers": "content-type,authorization", "Vary": "Origin" } };
}
const json = (data, headers, status = 200) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", ...headers } });

// --------------------------------------------------------------------- Worker
export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const { ok, headers } = cors(env, req);
    if (req.method === "OPTIONS") return new Response(null, { headers });
    if (!ok) return json({ error: "origin not allowed" }, headers, 403);

    const [route, game, codeRaw] = url.pathname.split("/").filter(Boolean);
    if (!route) return json({ ok: true, service: "game-rooms", version: VERSION }, headers);
    if (route === "account" || route === "save" || route === "transfer" || route === "auth" || route === "site" || route === "admin" || route === "stats" || route === "friends") {
      try { return await accountRoutes(req, env, url, route, game, headers); }
      catch (e) { return json({ error: e.message || "server error" }, headers, e.status || 500); }
    }
    if (!validGame(game || "")) return json({ error: "bad game name (letters, numbers, - _ ; max 32)" }, headers, 400);
    const lobby = env.LOBBY.get(env.LOBBY.idFromName(game.toLowerCase()));

    if (route === "new") return json({ code: newCode() }, headers);
    if (route === "lobby") return json({ rooms: await lobby.list() }, headers);
    if (route === "quick") {
      const max = Math.min(LIMITS.maxPlayers, Math.max(2, +url.searchParams.get("max") || 8));
      return json({ code: await lobby.quick(max) || newCode() }, headers);
    }
    if (route === "room") {
      const code = String(codeRaw || "").toUpperCase();
      if (!validCode(code)) return json({ error: "bad room code" }, headers, 400);
      if (req.headers.get("Upgrade") !== "websocket") return json({ error: "expected a websocket" }, headers, 426);
      const stub = env.ROOMS.get(env.ROOMS.idFromName(game.toLowerCase() + ":" + code));
      const fwd = new Request(req, { headers: new Headers(req.headers) });
      fwd.headers.set("X-Game", game.toLowerCase()); fwd.headers.set("X-Code", code);
      return stub.fetch(fwd);
    }
    return json({ error: "not found" }, headers, 404);
  },
};

// --------------------------------------------------------------------- Accounts
const B36 = "abcdefghijklmnopqrstuvwxyz0123456789";
const rand36 = n => Array.from(crypto.getRandomValues(new Uint8Array(n)), b => B36[b % 36]).join("");
const sha = async s => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)))].map(b => b.toString(16).padStart(2, "0")).join("");
const fail = (status, msg) => Object.assign(new Error(msg), { status });
const accountStub = (env, id) => env.ACCOUNTS.get(env.ACCOUNTS.idFromName(id));
const codesStub = env => env.CODES.get(env.CODES.idFromName("codes"));
const socialStub = env => env.SOCIAL.get(env.SOCIAL.idFromName("social"));

async function readJSON(req, max) {
  const text = await req.text();
  if (text.length > max) throw fail(413, "too big");
  if (!text) return {};
  try { return JSON.parse(text); } catch { throw fail(400, "body is not JSON"); }
}
async function auth(req, env) {
  const m = (req.headers.get("Authorization") || "").match(/^Bearer (a[a-z0-9]{15})\.([a-z0-9]{32})$/);
  if (!m) throw fail(401, "not signed in");
  const acc = accountStub(env, m[1]);
  if (!(await acc.check(await sha(m[2])))) throw fail(401, "not signed in");
  return { id: m[1], acc, hash: await sha(m[2]) };
}
async function newDevice(acc, id) {
  const token = rand36(32); await acc.addToken(await sha(token)); return { id, token };
}

// passwords: PBKDF2-SHA256, 100 000 rounds, a salt per user
async function pbk(pass, salt) {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(pass), "PBKDF2", false, ["deriveBits"]);
  const b = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: new TextEncoder().encode(salt), iterations: 100000 }, k, 256);
  return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, "0")).join("");
}
async function same(a, b) { const [x, y] = await Promise.all([sha(a), sha(b)]); let d = 0; for (let i = 0; i < x.length; i++) d |= x.charCodeAt(i) ^ y.charCodeAt(i); return d === 0; }
// one commit with every file (GitHub's git data API); the site rebuilds itself from the repo
async function ghCommit(env, files, message) {
  if (!env.GITHUB_TOKEN || !env.GITHUB_REPO) throw fail(503, "GITHUB_TOKEN / GITHUB_REPO secrets are not set");
  if (!files.length || files.length > 50) throw fail(400, "1 to 50 files");
  for (const f of files) if (!/^public\/[\w\-./]+$/.test(f.path || "") || f.path.includes("..")) throw fail(400, "bad path " + f.path);
  const H = { authorization: "Bearer " + env.GITHUB_TOKEN, "user-agent": "game-rooms", accept: "application/vnd.github+json", "content-type": "application/json" };
  const gh = async (p, o = {}) => { const r = await fetch("https://api.github.com/repos/" + env.GITHUB_REPO + p, { ...o, headers: H, body: o.body && JSON.stringify(o.body) }); const j = await r.json().catch(() => ({})); if (!r.ok) throw fail(502, "GitHub: " + (j.message || r.status)); return j; };
  const branch = env.GITHUB_BRANCH || (await gh("")).default_branch || "main";
  const ref = await gh("/git/ref/heads/" + branch), head = ref.object.sha, base = (await gh("/git/commits/" + head)).tree.sha;
  const tree = [];
  for (const f of files) {
    if (f.del) { tree.push({ path: f.path, mode: "100644", type: "blob", sha: null }); continue; }
    const content = f.b64 != null ? String(f.b64) : btoa(unescape(encodeURIComponent(String(f.text ?? ""))));
    const blob = await gh("/git/blobs", { method: "POST", body: { content, encoding: "base64" } });
    tree.push({ path: f.path, mode: "100644", type: "blob", sha: blob.sha });
  }
  const t = await gh("/git/trees", { method: "POST", body: { base_tree: base, tree } });
  const c = await gh("/git/commits", { method: "POST", body: { message: String(message).slice(0, 200), tree: t.sha, parents: [head] } });
  await gh("/git/refs/heads/" + branch, { method: "PATCH", body: { sha: c.sha } });
  return { ok: true, commit: c.sha, files: files.length };
}

async function accountRoutes(req, env, url, route, sub, headers) {
  const M = req.method;
  if (route === "account" && !sub && M === "POST") {
    const id = "a" + rand36(15), acc = accountStub(env, id);
    await acc.create();
    return json(await newDevice(acc, id), headers, 201);
  }
  if (route === "transfer" && sub === "claim" && M === "POST") {
    const { code } = await readJSON(req, 200);
    const clean = String(code || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
    const r = await codesStub(env).claim(clean, req.headers.get("CF-Connecting-IP") || "local");
    if (r.error === "slow") throw fail(429, "too many tries, wait an hour");
    if (r.error) throw fail(404, "wrong or expired code");
    return json(await newDevice(accountStub(env, r.a), r.a), headers);
  }
  if (route === "auth" && (sub === "register" || sub === "login") && M === "POST") {
    const { user, pass } = await readJSON(req, 1000);
    const u = String(user || "").trim().toLowerCase(), pw = String(pass || "");
    const ip = req.headers.get("CF-Connecting-IP") || "local";
    if (!(await codesStub(env).tryIp("login:" + ip, 30))) throw fail(429, "too many tries, wait an hour");
    if (u === "admin") {
      if (sub === "register") throw fail(409, "name taken");
      if (!env.ADMIN_PASS || !(await same(pw, env.ADMIN_PASS))) throw fail(401, "wrong name or password");
      const acc = accountStub(env, ADMIN_ID); await acc.ensure("admin");
      return json({ ...(await newDevice(acc, ADMIN_ID)), user: "admin", admin: true }, headers);
    }
    if (!/^[\p{L}\p{N}_.-]{3,20}$/u.test(u)) throw fail(400, "name: 3-20 letters or numbers");
    const C = codesStub(env), rec = await C.userGet(u);
    if (sub === "register") {
      if (pw.length < 4 || pw.length > 100) throw fail(400, "password: at least 4 characters");
      if (rec) throw fail(409, "name taken");
      const id = "a" + rand36(15), acc = accountStub(env, id), salt = rand36(16);
      await acc.create(); await acc.setName(u);
      if (!(await C.userSet(u, { a: id, s: salt, h: await pbk(pw, salt) }, true))) throw fail(409, "name taken");
      return json({ ...(await newDevice(acc, id)), user: u }, headers, 201);
    }
    // a temporary password is all digits: accept it typed on an Arabic keyboard too
    const typed = rec && rec.tmp ? pw.trim().replace(/[٠-٩]/g, d => d.charCodeAt(0) - 0x660) : pw;
    if (!rec || rec.h !== (await pbk(typed, rec.s))) throw fail(401, "wrong name or password");
    if (rec.tmp && rec.tmp < Date.now()) throw fail(401, "temporary password expired");
    return json({ ...(await newDevice(accountStub(env, rec.a), rec.a)), user: u, admin: false, ...(rec.tmp ? { temp: true } : {}) }, headers);
  }
  if (route === "site" && M === "GET") return json(await codesStub(env).site(), headers);
  const me = await auth(req, env);
  const isAdmin = me.id === ADMIN_ID;
  if (route === "auth" && sub === "password" && M === "POST") {
    if (isAdmin) throw fail(400, "the admin password is the ADMIN_PASS secret");
    const { old, pass } = await readJSON(req, 1000), name = (await me.acc.info()).name, C = codesStub(env), rec = await C.userGet(name);
    // rec.tmp: making the temporary password signed every device out, so whoever is in now used it
    if (!rec || rec.a !== me.id || (!rec.tmp && rec.h !== (await pbk(String(old || ""), rec.s)))) throw fail(401, "wrong password");
    if (String(pass || "").length < 4 || String(pass).length > 100) throw fail(400, "password: at least 4 characters");
    const salt = rand36(16); await C.userSet(name, { a: me.id, s: salt, h: await pbk(String(pass), salt) });
    if (rec.tmp) await me.acc.reset(me.hash);
    return json({ ok: true }, headers);
  }
  if (route === "site" && M === "PUT") {
    if (!isAdmin) throw fail(403, "admin only");
    const b = await readJSON(req, 64 * 1024); return json(await codesStub(env).setSite(b), headers);
  }
  if (route === "admin" && sub === "temp" && M === "POST") {
    if (!isAdmin) throw fail(403, "admin only");
    const u = String((await readJSON(req, 500)).user || "").trim().toLowerCase(), C = codesStub(env);
    if (u === "admin") throw fail(400, "the admin password is the ADMIN_PASS secret");
    const rec = await C.userGet(u); if (!rec) throw fail(404, "no such player");
    const pass = Array.from(crypto.getRandomValues(new Uint32Array(8)), n => n % 10).join(""), salt = rand36(16), until = Date.now() + LIMITS.tempPassMs;
    await C.userSet(u, { a: rec.a, s: salt, h: await pbk(pass, salt), tmp: until });
    await accountStub(env, rec.a).reset("");
    return json({ user: u, pass, until }, headers);
  }
  if (route === "admin" && sub === "commit" && M === "POST") {
    if (!isAdmin) throw fail(403, "admin only");
    const b = await readJSON(req, 60 * 1024 * 1024); return json(await ghCommit(env, b.files || [], b.message || "admin edit"), headers);
  }
  if (route === "account") {
    if (!sub && M === "GET") return json({ id: me.id, admin: isAdmin, ...(await me.acc.info()) }, headers);
    if (!sub && M === "PUT") { const { name } = await readJSON(req, 500); await me.acc.setName(cleanName(name)); return json({ ok: true }, headers); }
    if (sub === "reset" && M === "POST") { await me.acc.reset(me.hash); return json({ ok: true }, headers); }
  }
  if (route === "transfer" && !sub && M === "POST") return json(await codesStub(env).create(me.id), headers);
  if (route === "stats" || route === "friends") {
    const u = isAdmin ? "admin" : (await me.acc.info()).name;
    if (!u) throw fail(403, "sign in with a name");
    const X = socialStub(env), out = r => { if (r && r.error) throw fail(r.status || 400, r.error); return json(r, headers); };
    if (route === "stats") {
      if (sub === "play" && M === "POST") {
        const b = await readJSON(req, 500), g = String(b.game || "").toLowerCase();
        if (!validGame(g)) throw fail(400, "bad game name");
        return out(await X.play(me.id, u, g, Math.max(0, Math.min(180, Math.round(+b.secs || 0))), !!b.start));
      }
      if (sub === "kalima" && M === "POST") {
        const b = await readJSON(req, 512 * 1024);
        return out(await X.kal(me.id, u, Array.isArray(b.list) ? b.list.slice(0, 5000) : [b], !!b.import));
      }
      if (sub === "privacy" && M === "PUT") {
        const { priv } = await readJSON(req, 200);
        if (!["pub", "anon", "friends", "none"].includes(priv)) throw fail(400, "bad privacy");
        return out(await X.setPriv(me.id, u, priv));
      }
      if (M === "GET" && sub === "me") return out(await X.me(me.id, u));
      if (M === "GET" && sub === "friends") return out(await X.friendStats(me.id));
      if (M === "GET" && sub === "public") return out(await X.pub(me.id));
    }
    if (route === "friends") {
      if (!sub && M === "GET") return out(await X.friends(me.id, u));
      const t = String((await readJSON(req, 200)).user || "").trim().toLowerCase();
      const rec = t === "admin" ? { a: ADMIN_ID } : await codesStub(env).userGet(t);
      if (!rec) throw fail(404, "no such player");
      if (sub === "add" && M === "POST") return out(await X.request(me.id, u, rec.a, t));
      if (sub === "accept" && M === "POST") return out(await X.accept(me.id, rec.a));
      if (sub === "remove" && M === "POST") return out(await X.remove(me.id, rec.a));
    }
  }
  if (route === "save") {
    if (!validGame(sub || "")) throw fail(400, "bad game name");
    const game = sub.toLowerCase();
    if (M === "GET") { const s = await me.acc.load(game); return json(s || { data: null, v: 0 }, headers); }
    if (M === "DELETE") { await me.acc.remove(game); return json({ ok: true }, headers); }
    if (M === "PUT") {
      const body = await readJSON(req, LIMITS.saveBytes);
      if (!("data" in body)) throw fail(400, "send {data}");
      const r = await me.acc.save(game, body.data, body.v);
      if (r.conflict) return json({ error: "conflict", v: r.v, at: r.at }, headers, 409);
      return json(r, headers);
    }
  }
  throw fail(404, "not found");
}

// one per account: device tokens (hashed) and one save per game
export class Account extends DurableObject {
  async meta() { return this._m ??= await this.ctx.storage.get("meta"); }
  async create() {
    if (await this.meta()) throw new Error("exists");
    this._m = { created: Date.now(), name: "", tokens: [], games: {} };
    await this.ctx.storage.put("meta", this._m);
  }
  async ensure(name) { if (!(await this.meta())) { this._m = { created: Date.now(), name, tokens: [], games: {} }; await this.ctx.storage.put("meta", this._m); } }
  async check(hash) { const m = await this.meta(); return !!m && m.tokens.some(t => t.h === hash); }
  async addToken(hash) {
    const m = await this.meta(); m.tokens.push({ h: hash, at: Date.now() });
    m.tokens = m.tokens.slice(-LIMITS.devices); await this.ctx.storage.put("meta", m);
  }
  async reset(keep) { const m = await this.meta(); m.tokens = m.tokens.filter(t => t.h === keep); await this.ctx.storage.put("meta", m); }
  async info() { const m = await this.meta(); return { created: m.created, name: m.name, devices: m.tokens.length, games: m.games }; }
  async setName(name) { const m = await this.meta(); m.name = name; await this.ctx.storage.put("meta", m); }
  async load(game) { return (await this.ctx.storage.get("save:" + game)) || null; }
  async save(game, data, expect) {
    const cur = await this.load(game), v = cur ? cur.v : 0;
    if (expect != null && expect !== v) return { conflict: true, v, at: cur && cur.at };
    const rec = { data, v: v + 1, at: Date.now() };
    const m = await this.meta(); m.games[game] = { v: rec.v, at: rec.at, size: JSON.stringify(data).length };
    await this.ctx.storage.put({ ["save:" + game]: rec, meta: m });
    return { v: rec.v, at: rec.at };
  }
  async remove(game) { const m = await this.meta(); delete m.games[game]; await this.ctx.storage.delete("save:" + game); await this.ctx.storage.put("meta", m); }
}

// one for everybody: transfer codes and wrong-guess counters
const SITE_DEFAULT = { title: "صندوق الاستثمارات الخاصة", title_en: "Private Investment Fund", accent: "#C9A227", bg: "#EFE6D2", card: "#FAF6EC",
  games: [] };
export class Codes extends DurableObject {
  async userGet(u) { return (await this.ctx.storage.get("u:" + u)) || null; }
  async userSet(u, rec, onlyNew) { if (onlyNew && (await this.ctx.storage.get("u:" + u))) return false; await this.ctx.storage.put("u:" + u, rec); return true; }
  async site() { return (await this.ctx.storage.get("site")) || SITE_DEFAULT; }
  async setSite(b) {
    const col = c => /^#[0-9a-f]{6}$/i.test(c || "") ? c : null, cur = await this.site();
    const games = Array.isArray(b.games) ? b.games.slice(0, 50).map(g => ({ id: String(g.id || "").replace(/[^a-z0-9_-]/gi, "").slice(0, 32), name: String(g.name || "").slice(0, 60), name_en: String(g.name_en || "").slice(0, 60),
      desc: String(g.desc || "").slice(0, 120), desc_en: String(g.desc_en || "").slice(0, 120), path: String(g.path || "").replace(/[^\w\-./]/g, "").slice(0, 80), online: !!g.online, img: String(g.img || "").slice(0, 200) })).filter(g => g.id) : cur.games;
    const s = { title: String(b.title ?? cur.title).slice(0, 60), title_en: String(b.title_en ?? cur.title_en ?? "").slice(0, 60), accent: col(b.accent) || cur.accent, bg: col(b.bg) || cur.bg, card: col(b.card) || cur.card || SITE_DEFAULT.card, games };
    await this.ctx.storage.put("site", s); return s;
  }
  async tryIp(k, max) { const now = Date.now(); let t = await this.ctx.storage.get("ip:" + k); if (!t || t.until < now) t = { n: 0, until: now + 3600_000 }; if (t.n >= max) return false; t.n++; await this.ctx.storage.put("ip:" + k, t); return true; }
  async create(accountId) {
    const old = await this.ctx.storage.get("a:" + accountId);
    if (old) await this.ctx.storage.delete("c:" + old);
    let code; do { code = newCode(8); } while (await this.ctx.storage.get("c:" + code));
    const until = Date.now() + LIMITS.transferMs;
    await this.ctx.storage.put({ ["c:" + code]: { a: accountId, until }, ["a:" + accountId]: code });
    return { code: code.slice(0, 4) + "-" + code.slice(4), expires: until };
  }
  async claim(code, ip) {
    const k = "ip:" + ip, now = Date.now();
    let t = await this.ctx.storage.get(k);
    if (!t || t.until < now) t = { n: 0, until: now + 3600_000 };
    if (t.n >= LIMITS.claimTries) return { error: "slow" };
    const rec = code.length === 8 ? await this.ctx.storage.get("c:" + code) : null;
    if (!rec || rec.until < now) { t.n++; await this.ctx.storage.put(k, t); return { error: "bad" }; }
    await this.ctx.storage.delete(["c:" + code, "a:" + rec.a]);
    return { a: rec.a };
  }
}

// one for everybody (SQLite): friends, privacy, play time, Kalima results
//  priv: pub = in public stats with the name, anon = in public stats without it,
//        friends = only friends see it, none = nobody
export class Social extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    ctx.storage.sql.exec(`CREATE TABLE IF NOT EXISTS users(a TEXT PRIMARY KEY, u TEXT, priv TEXT DEFAULT 'friends', at INTEGER);
      CREATE TABLE IF NOT EXISTS fr(a TEXT, b TEXT, st TEXT, at INTEGER, PRIMARY KEY(a, b));
      CREATE TABLE IF NOT EXISTS play(a TEXT, g TEXT, secs INTEGER DEFAULT 0, n INTEGER DEFAULT 0, last INTEGER, PRIMARY KEY(a, g));
      CREATE TABLE IF NOT EXISTS kal(a TEXT, m TEXT, l INTEGER, k TEXT, played INTEGER, won INTEGER, gsum INTEGER, ssum INTEGER, sn INTEGER, best INTEGER, dist TEXT, cur INTEGER, mx INTEGER, PRIMARY KEY(a, m, l, k));`);
  }
  q(s, ...b) { return this.ctx.storage.sql.exec(s, ...b).toArray(); }
  touch(a, u) { this.q("INSERT INTO users(a, u, at) VALUES(?, ?, ?) ON CONFLICT(a) DO UPDATE SET u = excluded.u, at = excluded.at", a, u, Date.now()); }
  play(a, u, g, secs, start) {
    this.touch(a, u);
    this.q("INSERT INTO play(a, g, secs, n, last) VALUES(?, ?, ?, ?, ?) ON CONFLICT(a, g) DO UPDATE SET secs = secs + excluded.secs, n = n + excluded.n, last = excluded.last", a, g, secs, start ? 1 : 0, Date.now());
    return { ok: true };
  }
  kal(a, u, list, imp) {
    this.touch(a, u);
    if (imp && this.q("SELECT 1 FROM kal WHERE a = ? LIMIT 1", a).length) return { skipped: true };
    let n = 0;
    for (const e of list) {
      if (!e || !/^[wcpx]$/.test(e.m) || !(e.l >= 2 && e.l <= 9)) continue;
      const m = e.m, l = e.l | 0, k = e.k === "o" ? "o" : "d", won = !!e.won, tries = Math.max(1, Math.min(12, e.n | 0)), s = e.s > 0 && e.s < 86400 ? Math.round(e.s) : 0;
      const r = this.q("SELECT * FROM kal WHERE a = ? AND m = ? AND l = ? AND k = ?", a, m, l, k)[0] || { played: 0, won: 0, gsum: 0, ssum: 0, sn: 0, best: null, dist: "{}", cur: 0, mx: 0 };
      const dist = JSON.parse(r.dist || "{}"); if (won) dist[tries] = (dist[tries] || 0) + 1;
      const cur = won ? r.cur + 1 : 0, timed = won && s > 0;
      this.q("INSERT OR REPLACE INTO kal VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)", a, m, l, k, r.played + 1, r.won + (won ? 1 : 0), r.gsum + (won ? tries : 0),
        r.ssum + (timed ? s : 0), r.sn + (timed ? 1 : 0), timed ? (r.best == null ? s : Math.min(r.best, s)) : r.best, JSON.stringify(dist), cur, Math.max(r.mx, cur));
      n++;
    }
    return { ok: true, added: n };
  }
  statsOf(a) {
    return { play: this.q("SELECT g, secs, n, last FROM play WHERE a = ? ORDER BY secs DESC", a),
      kal: this.q("SELECT m, l, k, played, won, gsum, ssum, sn, best, dist, cur, mx FROM kal WHERE a = ?", a).map(r => ({ ...r, dist: JSON.parse(r.dist || "{}") })) };
  }
  me(a, u) { this.touch(a, u); return { priv: this.q("SELECT priv FROM users WHERE a = ?", a)[0].priv, ...this.statsOf(a) }; }
  setPriv(a, u, p) { this.touch(a, u); this.q("UPDATE users SET priv = ? WHERE a = ?", p, a); return { ok: true, priv: p }; }
  friends(a, u) {
    this.touch(a, u);
    return { friends: this.q("SELECT u.u FROM fr f JOIN users u ON u.a = f.b WHERE f.a = ? AND f.st = 'ok' ORDER BY u.u", a).map(r => r.u),
      incoming: this.q("SELECT u.u FROM fr f JOIN users u ON u.a = f.a WHERE f.b = ? AND f.st = 'req'", a).map(r => r.u),
      outgoing: this.q("SELECT u.u FROM fr f JOIN users u ON u.a = f.b WHERE f.a = ? AND f.st = 'req'", a).map(r => r.u) };
  }
  request(a, u, b, bu) {
    if (a === b) return { error: "that is you" };
    this.touch(a, u);
    this.q("INSERT OR IGNORE INTO users(a, u, at) VALUES(?, ?, ?)", b, bu, Date.now());
    const st = (x, y) => (this.q("SELECT st FROM fr WHERE a = ? AND b = ?", x, y)[0] || {}).st;
    if (st(a, b) === "ok") return { state: "friends" };
    if (st(b, a) === "req") return this.accept(a, b);
    if (this.q("SELECT COUNT(*) n FROM fr WHERE a = ?", a)[0].n >= 300) return { error: "too many friends" };
    this.q("INSERT OR REPLACE INTO fr VALUES(?, ?, 'req', ?)", a, b, Date.now());
    return { state: "sent" };
  }
  accept(a, b) {
    if ((this.q("SELECT st FROM fr WHERE a = ? AND b = ?", b, a)[0] || {}).st !== "req") return { error: "no request", status: 404 };
    const now = Date.now();
    this.q("INSERT OR REPLACE INTO fr VALUES(?, ?, 'ok', ?)", a, b, now); this.q("INSERT OR REPLACE INTO fr VALUES(?, ?, 'ok', ?)", b, a, now);
    return { state: "friends" };
  }
  remove(a, b) { this.q("DELETE FROM fr WHERE (a = ? AND b = ?) OR (a = ? AND b = ?)", a, b, b, a); return { ok: true }; }
  friendStats(a) {
    return { friends: this.q("SELECT u.a, u.u, u.priv FROM fr f JOIN users u ON u.a = f.b WHERE f.a = ? AND f.st = 'ok' ORDER BY u.u", a)
      .map(r => r.priv === "none" ? { u: r.u, hidden: true } : { u: r.u, ...this.statsOf(r.a) }) };
  }
  pub(me) {
    const P = "JOIN users u ON u.a = x.a AND u.priv IN ('pub', 'anon')";
    const name = r => ({ u: r.priv === "pub" || r.a === me ? r.u : null, me: r.a === me });
    const tot = this.q(`SELECT COUNT(DISTINCT x.a) players, COALESCE(SUM(x.secs), 0) secs, COALESCE(SUM(x.n), 0) n FROM play x ${P}`)[0];
    return {
      players: tot.players, secs: tot.secs, sessions: tot.n,
      games: this.q(`SELECT x.g, SUM(x.secs) secs, COUNT(DISTINCT x.a) players, SUM(x.n) n FROM play x ${P} GROUP BY x.g ORDER BY secs DESC`),
      top: this.q(`SELECT x.a, u.u, u.priv, SUM(x.secs) secs FROM play x ${P} GROUP BY x.a ORDER BY secs DESC LIMIT 20`).map(r => ({ ...name(r), secs: r.secs })),
      kalTop: this.q(`SELECT x.a, u.u, u.priv, SUM(x.played) played, SUM(x.won) won, SUM(x.gsum) gsum, MAX(x.mx) mx FROM kal x ${P} GROUP BY x.a ORDER BY won DESC, played ASC LIMIT 20`)
        .map(r => ({ ...name(r), played: r.played, won: r.won, gsum: r.gsum, mx: r.mx })),
      kal: this.q(`SELECT x.m, x.l, x.k, COUNT(*) players, SUM(x.played) played, SUM(x.won) won, SUM(x.gsum) gsum, SUM(x.ssum) ssum, SUM(x.sn) sn, MIN(x.best) best, MAX(x.mx) mx FROM kal x ${P} GROUP BY x.m, x.l, x.k`),
    };
  }
}

// --------------------------------------------------------------------- Room
export class Room extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.rate = new Map();
    ctx.blockConcurrencyWhile(async () => {
      this.meta = (await ctx.storage.get("meta")) || null;
      this.state = (await ctx.storage.get("state")) || {};
    });
  }

  // live players, oldest first (attachments survive hibernation)
  players(except) {
    return this.ctx.getWebSockets()
      .filter(w => w !== except)
      .map(w => ({ ws: w, p: w.deserializeAttachment() }))
      .filter(x => x.p && !x.p.left)
      .sort((a, b) => a.p.t - b.p.t);
  }
  pub(p) { return { id: p.id, name: p.name, d: p.d }; }
  roomInfo() { const m = this.meta; return { game: m.game, code: m.code, max: m.max, public: m.public, locked: m.locked, stateBy: m.stateBy, label: m.label }; }
  send(ws, obj) { try { ws.send(typeof obj === "string" ? obj : JSON.stringify(obj)); } catch {} }
  broadcast(obj, except) { const s = JSON.stringify(obj); for (const { ws } of this.players(except)) this.send(ws, s); }
  async saveMeta() { await this.ctx.storage.put("meta", this.meta); }

  async tellLobby() {
    if (!this.meta) return;
    const list = this.players();
    try {
      const lobby = this.env.LOBBY.get(this.env.LOBBY.idFromName(this.meta.game));
      await lobby.update({ code: this.meta.code, label: this.meta.label, players: list.length, max: this.meta.max,
        public: this.meta.public && !this.meta.locked, host: list.find(x => x.p.id === this.meta.host)?.p.name || "" });
    } catch {}
  }

  async fetch(req) {
    const url = new URL(req.url), q = url.searchParams;
    const { 0: client, 1: server } = new WebSocketPair();
    const fail = (code, msg) => { server.accept(); this.send(server, { t: "error", code, m: msg }); server.close(4000, code); return new Response(null, { status: 101, webSocket: client }); };

    if (!this.meta && q.get("exist") === "1") return fail("noroom", "room not found");   // joining by a typed code: never make a new room from it
    if (!this.meta) {
      this.meta = { game: req.headers.get("X-Game"), code: req.headers.get("X-Code"), created: Date.now(), host: null,
        max: Math.min(LIMITS.maxPlayers, Math.max(2, +q.get("max") || 8)), public: q.get("public") === "1",
        locked: false, stateBy: q.get("stateBy") === "host" ? "host" : "any", label: q.get("label") ? cleanName(q.get("label")).slice(0, 32) : "" };
      this.state = {};
      await this.saveMeta();
    }

    let data = null;
    try { const raw = q.get("data"); if (raw) { if (raw.length > LIMITS.playerData) return fail("data", "player data too big"); data = JSON.parse(raw); } }
    catch { return fail("data", "player data is not JSON"); }

    // coming back after a drop?
    const token = q.get("token") || "";
    let ghost = null;
    if (token) {
      ghost = await this.ctx.storage.get("ghost:" + token);
      if (ghost && ghost.until < Date.now()) ghost = null;
      for (const { ws, p } of this.players()) if (p.token === token) { ghost = { id: p.id, name: p.name, d: p.d }; p.left = true; ws.serializeAttachment(p); try { ws.close(4001, "replaced"); } catch {} }
    }
    const live = this.players();
    if (!ghost && this.meta.locked) return fail("locked", "room is locked");
    if (!ghost && live.length >= this.meta.max) return fail("full", "room is full");

    const p = ghost
      ? { id: ghost.id, name: ghost.name, d: data ?? ghost.d, token, t: Date.now() }
      : { id: randId("p", 6), name: cleanName(q.get("name")), d: data, token: randId("k", 16), t: Date.now() };
    if (ghost) await this.ctx.storage.delete("ghost:" + token);

    this.ctx.acceptWebSocket(server);
    server.serializeAttachment(p);
    await this.ctx.storage.deleteAlarm();

    if (!this.meta.host || !live.some(x => x.p.id === this.meta.host)) { this.meta.host = p.id; await this.saveMeta(); }
    this.send(server, { t: "welcome", id: p.id, token: p.token, host: this.meta.host, room: this.roomInfo(),
      players: [...live.map(x => this.pub(x.p)), this.pub(p)], state: this.state, now: Date.now(), back: !!ghost });
    this.broadcast({ t: "join", p: this.pub(p), back: !!ghost }, server);
    await this.tellLobby();
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws, raw) {
    if (typeof raw !== "string" || raw.length > LIMITS.messageBytes) return;
    const p = ws.deserializeAttachment(); if (!p || p.left) return;
    // simple per-player rate limit
    const now = Date.now(), r = this.rate.get(p.id) || { s: now, n: 0 };
    if (now - r.s > 1000) { r.s = now; r.n = 0; }
    if (++r.n > LIMITS.perSecond) { this.rate.set(p.id, r); return; }
    this.rate.set(p.id, r);

    let m; try { m = JSON.parse(raw); } catch { return; }
    const isHost = p.id === this.meta.host;
    switch (m.t) {
      case "ping": return this.send(ws, { t: "pong", c: m.c, s: now });
      case "msg": {   // game messages: to everyone, or to one / some players
        const out = JSON.stringify({ t: "msg", from: p.id, d: m.d });
        if (m.to) { const to = new Set([].concat(m.to)); for (const x of this.players()) if (to.has(x.p.id)) this.send(x.ws, out); }
        else for (const x of this.players(ws)) this.send(x.ws, out);
        return;
      }
      case "me": {    // update my own player data (skin, team, ready...)
        const s = JSON.stringify(m.d ?? null); if (s.length > LIMITS.playerData) return this.send(ws, { t: "error", code: "data", m: "player data too big" });
        p.d = m.d ?? null; if (m.name) p.name = cleanName(m.name); ws.serializeAttachment(p);
        return this.broadcast({ t: "player", p: this.pub(p) });
      }
      case "state": { // shared room state: merge keys, null deletes a key
        if (this.meta.stateBy === "host" && !isHost) return this.send(ws, { t: "error", code: "host", m: "only the host can change room state" });
        if (!m.d || typeof m.d !== "object") return;
        const next = { ...this.state };
        for (const [k, v] of Object.entries(m.d)) { if (v === null) delete next[k]; else next[k] = v; }
        if (JSON.stringify(next).length > LIMITS.stateBytes) return this.send(ws, { t: "error", code: "state", m: "room state too big" });
        this.state = next; await this.ctx.storage.put("state", next);
        return this.broadcast({ t: "state", d: m.d, by: p.id }, ws);
      }
      case "kick": case "config": case "host": {
        if (!isHost) return this.send(ws, { t: "error", code: "host", m: "only the host can do that" });
        if (m.t === "kick") {
          for (const x of this.players()) if (x.p.id === m.id && x.p.id !== p.id) { this.send(x.ws, { t: "error", code: "kicked", m: "removed by the host" }); await this.leave(x.ws, true); try { x.ws.close(4002, "kicked"); } catch {} }
          return;
        }
        if (m.t === "host") {
          if (!this.players().some(x => x.p.id === m.id)) return;
          this.meta.host = m.id; await this.saveMeta(); this.broadcast({ t: "host", id: m.id }); return this.tellLobby();
        }
        const c = m.d || {};
        if ("public" in c) this.meta.public = !!c.public;
        if ("locked" in c) this.meta.locked = !!c.locked;
        if ("max" in c) this.meta.max = Math.min(LIMITS.maxPlayers, Math.max(2, +c.max || this.meta.max));
        if ("stateBy" in c) this.meta.stateBy = c.stateBy === "host" ? "host" : "any";
        if ("label" in c) this.meta.label = cleanName(c.label).slice(0, 32);
        await this.saveMeta(); this.broadcast({ t: "room", room: this.roomInfo() }); return this.tellLobby();
      }
    }
  }

  async leave(ws, kicked = false) {
    const p = ws.deserializeAttachment(); if (!p || p.left) return;
    p.left = true; try { ws.serializeAttachment(p); } catch {}
    this.rate.delete(p.id);
    if (!kicked) await this.ctx.storage.put("ghost:" + p.token, { id: p.id, name: p.name, d: p.d, until: Date.now() + LIMITS.reconnectMs });
    this.broadcast({ t: "leave", id: p.id, kicked }, ws);
    const rest = this.players(ws);
    if (this.meta.host === p.id) {
      this.meta.host = rest[0]?.p.id || null; await this.saveMeta();
      if (this.meta.host) this.broadcast({ t: "host", id: this.meta.host }, ws);
    }
    if (!rest.length) await this.ctx.storage.setAlarm(Date.now() + LIMITS.emptyRoomMs);
    await this.tellLobby();
  }
  async webSocketClose(ws, code) { await this.leave(ws); try { ws.close(1000); } catch {} }
  async webSocketError(ws) { await this.leave(ws); }

  async alarm() {   // still empty? forget the room
    if (this.players().length) return;
    const game = this.meta?.game, code = this.meta?.code;
    await this.ctx.storage.deleteAll();
    if (game) { try { await this.env.LOBBY.get(this.env.LOBBY.idFromName(game)).update({ code, players: 0 }); } catch {} }
    this.meta = null; this.state = {};
  }
}

// --------------------------------------------------------------------- Lobby (one per game)
export class Lobby extends DurableObject {
  async rooms() { return this._rooms ??= (await this.ctx.storage.get("rooms")) || {}; }
  async update(info) {
    const rooms = await this.rooms();
    if (!info.players || !info.public) delete rooms[info.code];
    else rooms[info.code] = { ...info, at: Date.now() };
    await this.ctx.storage.put("rooms", rooms);
  }
  async list() {
    const rooms = await this.rooms(), now = Date.now();
    return Object.values(rooms).filter(r => now - r.at < 30 * 60_000).sort((a, b) => b.players - a.players);
  }
  async quick(max) {
    const r = (await this.list()).find(r => r.players < r.max && r.max === max) || (await this.list()).find(r => r.players < r.max);
    return r ? r.code : null;
  }
}
