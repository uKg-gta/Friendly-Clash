import test from "node:test";
import assert from "node:assert/strict";
import { readFile, access } from "node:fs/promises";

const root = new URL("../apps/web/", import.meta.url);

test("Ludo is integrated as a dedicated Games destination", async () => {
  const app = await readFile(new URL("src/app/create-app.js", root), "utf8");
  const router = await readFile(new URL("src/app/router.js", root), "utf8");
  const games = await readFile(new URL("src/features/games/games-page.js", root), "utf8");
  assert.match(app, /createLudoPage/);
  assert.match(app, /setGameMode\(page === "ludo"\)/);
  assert.match(router, /"ludo"/);
  assert.match(games, /friendly-clash:navigate/);
});

test("embedded Ludo page and its modular runtime are present", async () => {
  for (const path of [
    "ludo/index.html",
    "ludo/scripts/main.js",
    "ludo/scripts/config/board.js",
    "ludo/scripts/engine/rules.js",
    "ludo/scripts/controller/game-controller.js",
    "ludo/scripts/rendering/board-renderer.js",
    "ludo/scripts/ui/interactions.js",
    "src/features/games/ludo/ludo-page.js"
  ]) {
    await access(new URL(path, root));
  }
  const html = await readFile(new URL("ludo/index.html", root), "utf8");
  assert.match(html, /scripts\/main\.js/);
});
