export function createHeader() {
  const element = document.createElement("header");
  element.className = "app-header";
  element.innerHTML = `
    <a class="brand-lockup" href="#home" aria-label="Friendly Clash home">
      <span class="brand-mark">FC</span>
      <span class="brand-name">Friendly Clash</span>
    </a>
    <span class="header-note">Good games. Better company.</span>
  `;
  return {
    element,
    onNavigate(callback) {
      element.querySelector(".brand-lockup").addEventListener("click", (event) => {
        event.preventDefault();
        callback("home");
      });
    }
  };
}
