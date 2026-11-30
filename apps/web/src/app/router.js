const VALID_PAGES = new Set(["home", "games", "friends", "profile", "ludo"]);

export function createRouter({ onNavigate }) {
  function navigate(page) {
    const nextPage = VALID_PAGES.has(page) ? page : "home";
    history.replaceState({ page: nextPage }, "", `#${nextPage}`);
    onNavigate(nextPage);
  }

  window.addEventListener("hashchange", () => {
    const page = location.hash.slice(1);
    onNavigate(VALID_PAGES.has(page) ? page : "home");
  });

  return { navigate };
}
