import { createRouter } from "./router.js";
import { createAppShell } from "./shell.js";
import { createHomePage } from "../features/home/home-page.js";
import { createGamesPage } from "../features/games/games-page.js";
import { createFriendsPage } from "../features/friends/friends-page.js";
import { createProfilePage } from "../features/profile/profile-page.js";
import { createLudoPage } from "../features/games/ludo/ludo-page.js";

export function createApp(root) {
  const pages = {
    home: createHomePage,
    games: createGamesPage,
    friends: createFriendsPage,
    profile: createProfilePage,
    ludo: createLudoPage
  };
  const shell = createAppShell(root);
  const router = createRouter({
    onNavigate: (page) => {
      const renderPage = pages[page] || pages.home;
      shell.renderPage(renderPage());
      shell.setActivePage(page === "ludo" ? "games" : (page in pages ? page : "home"));
      shell.setGameMode(page === "ludo");
    }
  });

  shell.onNavigate(router.navigate);
  window.addEventListener("friendly-clash:navigate", (event) => router.navigate(event.detail));

  return {
    start() {
      router.navigate("home");
    }
  };
}
