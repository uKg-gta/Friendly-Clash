import { createRouter } from "./router.js";
import { createAppShell } from "./shell.js";
import { createHomePage } from "../features/home/home-page.js";
import { createGamesPage } from "../features/games/games-page.js";
import { createFriendsPage } from "../features/friends/friends-page.js";
import { createProfilePage } from "../features/profile/profile-page.js";

export function createApp(root) {
  const pages = {
    home: createHomePage,
    games: createGamesPage,
    friends: createFriendsPage,
    profile: createProfilePage
  };
  const shell = createAppShell(root);
  const router = createRouter({
    onNavigate: (page) => {
      const renderPage = pages[page] || pages.home;
      shell.renderPage(renderPage());
      shell.setActivePage(page in pages ? page : "home");
    }
  });

  shell.onNavigate(router.navigate);

  return {
    start() {
      router.navigate("home");
    }
  };
}
