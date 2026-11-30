import { createHeader } from "../components/header/header.js";
import { createBottomNavigation } from "../components/navigation/bottom-navigation.js";

export function createAppShell(root) {
  const shell = document.createElement("div");
  shell.className = "app-shell";
  const header = createHeader();
  const main = document.createElement("main");
  main.className = "page-content";
  main.id = "page-content";
  const navigation = createBottomNavigation();

  shell.append(header.element, main, navigation.element);
  root.replaceChildren(shell);

  return {
    renderPage(pageElement) {
      main.replaceChildren(pageElement);
      main.scrollTop = 0;
    },
    setGameMode(active) {
      shell.classList.toggle("is-game", active);
    },
    setActivePage(page) {
      navigation.setActive(page);
    },
    onNavigate(callback) {
      navigation.onNavigate(callback);
      header.onNavigate(callback);
    }
  };
}
