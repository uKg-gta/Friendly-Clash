const CACHE_NAME = "friendly-clash-shell-v4";
const APP_SHELL = [
  "./index.html",
  "./manifest.webmanifest",
  "./assets/icons/app-icon.svg",
  "./styles/tokens.css",
  "./styles/base.css",
  "./styles/layout.css",
  "./styles/components.css",
  "./styles/pages.css",
  "./styles/responsive.css",
  "./src/main.js",
  "./src/pwa/register-service-worker.js",
  "./src/app/create-app.js",
  "./src/app/router.js",
  "./src/app/shell.js",
  "./src/components/header/header.js",
  "./src/components/navigation/bottom-navigation.js",
  "./src/components/ui/page-heading.js",
  "./src/features/friends/friends-page.js",
  "./src/features/games/games-page.js",
  "./src/features/games/ludo/ludo-page.js",
  "./src/features/home/home-page.js",
  "./src/features/profile/profile-page.js",
  "./ludo/index.html",
  "./ludo/styles/tokens.css",
  "./ludo/styles/layout.css",
  "./ludo/styles/components.css",
  "./ludo/styles/responsive.css",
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
  "./ludo/scripts/ui/keyboard-controls.js",
  "./ludo/scripts/ui/victory-modal.js",
  "./ludo/scripts/controller/game-controller.js",
  "./ludo/scripts/engine/rules.js"
];

const APP_SHELL_URLS = new Set(
  APP_SHELL.map((path) => new URL(path, self.registration.scope).href)
);

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL)));
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key)))
    )
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;

  const requestUrl = new URL(request.url);
  if (requestUrl.origin !== self.location.origin) return;

  const isNavigation = request.mode === "navigate";
  const isAppShellAsset = APP_SHELL_URLS.has(requestUrl.href);
  if (!isNavigation && !isAppShellAsset) return;

  event.respondWith((async () => {
    try {
      // Network-first means deployed HTML, scripts and styles update instead of
      // being hidden indefinitely behind a previously cached response.
      const networkResponse = await fetch(request);
      if (networkResponse.ok && networkResponse.type === "basic") {
        const cache = await caches.open(CACHE_NAME);
        await cache.put(request, networkResponse.clone());
      }
      return networkResponse;
    } catch {
      const cache = await caches.open(CACHE_NAME);
      const cachedResponse = await cache.match(request, { ignoreSearch: true });
      if (cachedResponse) return cachedResponse;

      if (isNavigation) {
        const fallbackPath = requestUrl.pathname.endsWith("/ludo/")
          ? "./ludo/index.html"
          : "./index.html";
        const fallbackResponse = await cache.match(new URL(fallbackPath, self.registration.scope).href);
        if (fallbackResponse) return fallbackResponse;
      }

      return Response.error();
    }
  })());
});
