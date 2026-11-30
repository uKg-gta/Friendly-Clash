const VALID_PAGES = new Set(["home", "games", "friends", "profile", "ludo"]);

function pageFromHash(hash) {
  const page = String(hash || "").replace(/^#/, "");
  return VALID_PAGES.has(page) ? page : "home";
}

export function createRouter({ onNavigate }) {
  let currentPage = null;

  function renderCurrentLocation() {
    const page = pageFromHash(window.location.hash);
    if (page === currentPage) return;
    currentPage = page;
    onNavigate(page);
  }

  function navigate(page) {
    const nextPage = VALID_PAGES.has(page) ? page : "home";
    const nextHash = `#${nextPage}`;
    if (window.location.hash !== nextHash) {
      history.pushState({ page: nextPage }, "", nextHash);
    }
    if (nextPage === currentPage) return;
    currentPage = nextPage;
    onNavigate(nextPage);
  }

  window.addEventListener("popstate", renderCurrentLocation);
  window.addEventListener("hashchange", renderCurrentLocation);

  return { navigate, start: renderCurrentLocation };
}
