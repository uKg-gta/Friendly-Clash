import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { access } from "node:fs/promises";

const root = new URL("../apps/web/", import.meta.url);

test("web app document references its modular stylesheet and entry point", async () => {
  const html = await readFile(new URL("index.html", root), "utf8");
  for (const path of [
    "styles/tokens.css",
    "styles/base.css",
    "styles/layout.css",
    "styles/components.css",
    "styles/pages.css",
    "styles/responsive.css",
    "src/main.js",
    "manifest.webmanifest"
  ]) {
    assert.ok(html.includes(path), `index.html should reference ${path}`);
    await access(new URL(path, root));
  }
});

test("PWA manifest has installable standalone metadata and an icon", async () => {
  const manifest = JSON.parse(await readFile(new URL("manifest.webmanifest", root), "utf8"));
  assert.equal(manifest.name, "Friendly Clash");
  assert.equal(manifest.display, "standalone");
  assert.ok(manifest.start_url);
  assert.ok(manifest.icons.length > 0);
  await access(new URL(manifest.icons[0].src, root));
});

test("app feature modules remain separated by responsibility", async () => {
  for (const path of [
    "src/app/create-app.js",
    "src/app/router.js",
    "src/app/shell.js",
    "src/components/header/header.js",
    "src/components/navigation/bottom-navigation.js",
    "src/features/home/home-page.js",
    "src/features/games/games-page.js",
    "src/features/games/ludo/ludo-page.js",
    "src/features/friends/friends-page.js",
    "src/features/profile/profile-page.js",
    "src/pwa/register-service-worker.js",
    "sw.js"
  ]) {
    await access(new URL(path, root));
  }
});

test("GitHub Pages deployment is gated by the test job", async () => {
  const workflow = await readFile(
    new URL("../.github/workflows/deploy-pwa.yml", import.meta.url),
    "utf8"
  );
  assert.match(workflow, /jobs:\s+test:/);
  assert.match(workflow, /test:[\s\S]*?run: npm test/);
  assert.match(workflow, /deploy:\s+needs: test/);
  assert.match(workflow, /uses: actions\/deploy-pages@v4/);
});

test("service worker precaches the complete app and Ludo module shell", async () => {
  const worker = await readFile(new URL("sw.js", root), "utf8");
  const match = worker.match(/const APP_SHELL = (\[[\s\S]*?\]);/);
  assert.ok(match, "service worker should declare a static app shell");
  const appShell = JSON.parse(match[1]);

  for (const path of appShell) {
    await access(new URL(path, root));
  }

  for (const path of [
    "./index.html",
    "./manifest.webmanifest",
    "./src/main.js",
    "./assets/icons/app-icon.svg",
    "./ludo/index.html",
    "./ludo/scripts/main.js",
    "./ludo/scripts/config/board.js",
    "./ludo/scripts/audio/sound-engine.js",
    "./ludo/scripts/state/game-state.js",
    "./ludo/scripts/animations/animations.js",
    "./ludo/scripts/rendering/board-renderer.js",
    "./ludo/scripts/rendering/dice-renderer.js",
    "./ludo/scripts/rendering/animation-loop.js",
    "./ludo/scripts/ui/game-ui.js",
    "./ludo/scripts/ui/interactions.js",
    "./ludo/scripts/controller/game-controller.js",
    "./ludo/scripts/engine/rules.js",
    "./ludo/styles/tokens.css",
    "./ludo/styles/layout.css",
    "./ludo/styles/components.css",
    "./ludo/styles/responsive.css"
  ]) {
    assert.ok(appShell.includes(path), `app shell should precache ${path}`);
  }
});

test("service worker refreshes cached shell assets and retains PWA activation behavior", async () => {
  const worker = await readFile(new URL("sw.js", root), "utf8");
  assert.match(worker, /friendly-clash-shell-v3/);
  assert.match(worker, /const networkResponse = await fetch\(request\)/);
  assert.match(worker, /await cache\.put\(request, networkResponse\.clone\(\)\)/);
  assert.match(worker, /cache\.match\(request, \{ ignoreSearch: true \}\)/);
  assert.match(worker, /self\.skipWaiting\(\)/);
  assert.match(worker, /self\.clients\.claim\(\)/);
  assert.match(worker, /keys\.filter\(\(key\) => key !== CACHE_NAME\)/);
  assert.match(worker, /request\.mode === "navigate"/);
  assert.doesNotMatch(worker, /return cached \|\| fetch\(/);
});
