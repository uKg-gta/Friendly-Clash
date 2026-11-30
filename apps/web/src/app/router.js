const VALID_PAGES = new Set(["home", "games", "friends", "profile", "ludo"]);

function pageFromHash(hash) {
  const page = String(hash || "").replace(/^#/, "");
  return VALID_PAGES.has(page) ? page : "home";
}

export function createRouter({ onNavigate }) {
  function renderCurrentLocation() {
    onNavigate(pageFromHash(window.location.hash));
  }

  function navigate(page) {
    const nextPage = VALID_PAGES.has(page) ? page : "home";
    const nextHash = `#${nextPage}`;

    if (window.location.hash !== nextHash) {
      history.pushState({ page: nextPage }, "", nextHash);
    }
    onNavigate(nextPage);
  }

  window.addEventListener("popstate", renderCurrentLocation);
  window.addEventListener("hashchange", renderCurrentLocation);

  return {
    navigate,
    start: renderCurrentLocation
  };
}
