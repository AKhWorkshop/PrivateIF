// Gets the shared games, then builds this site into dist/ (wrangler runs this by itself, see wrangler.toml).
//  wrangler dev : uses the folder ../websiteGames-Common as it is, so a change there shows at once
//  deploy       : uses exactly the commit written in games.json
import { existsSync, readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const site = dirname(fileURLToPath(import.meta.url)), near = join(site, "..", "websiteGames-Common");
let games = near;
if (process.env.WRANGLER_COMMAND !== "dev" || !existsSync(near)) {
  games = join(site, ".games");
  const { repo, commit } = JSON.parse(readFileSync(join(site, "games.json"), "utf8")), git = (...a) => execFileSync("git", ["-C", games, "-c", "core.autocrlf=false", ...a], { stdio: ["ignore", "pipe", "inherit"] }).toString().trim();
  if (!existsSync(join(games, ".git"))) execFileSync("git", ["init", "-q", games]);
  let have = ""; try { have = execFileSync("git", ["-C", games, "rev-parse", "-q", "--verify", "HEAD"], { stdio: "pipe" }).toString().trim(); } catch (e) {}
  if (have !== commit) git("fetch", "-q", "--depth", "1", process.env.GAMES_REPO || repo, commit);
  git("checkout", "-q", "-f", commit); git("clean", "-fdq");
}
(await import(pathToFileURL(join(games, "build.mjs")))).build(site);
