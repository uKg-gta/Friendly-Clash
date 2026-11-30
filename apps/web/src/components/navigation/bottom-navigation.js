const ITEMS = [
  { id: "home", label: "Home", symbol: "⌂" },
  { id: "games", label: "Games", symbol: "▦" },
  { id: "friends", label: "Friends", symbol: "♧" },
  { id: "profile", label: "Profile", symbol: "◉" }
];

export function createBottomNavigation() {
  const element = document.createElement("nav");
  element.className = "bottom-navigation";
  element.setAttribute("aria-label", "Main navigation");
  element.innerHTML = ITEMS.map((item) => `
    <button class="nav-item" type="button" data-page="${item.id}" aria-label="${item.label}">
      <span class="nav-symbol" aria-hidden="true">${item.symbol}</span>
      <span class="nav-label">${item.label}</span>
    </button>
  `).join("");

  let navigate = () => {};
  element.addEventListener("click", (event) => {
    const button = event.target.closest("[data-page]");
    if (button) navigate(button.dataset.page);
  });

  return {
    element,
    onNavigate(callback) { navigate = callback; },
    setActive(page) {
      element.querySelectorAll(".nav-item").forEach((button) => {
        const active = button.dataset.page === page;
        button.classList.toggle("is-active", active);
        button.setAttribute("aria-current", active ? "page" : "false");
      });
    }
  };
}
