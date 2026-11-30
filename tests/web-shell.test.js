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
