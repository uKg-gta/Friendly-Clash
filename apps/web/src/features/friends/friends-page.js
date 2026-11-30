import { createPageHeading } from "../../components/ui/page-heading.js";

export function createFriendsPage() {
  const page = document.createElement("div");
  page.className = "page";
  page.append(createPageHeading("YOUR PEOPLE", "Friends make the game.", "Your friend list and private invitations will live here."));
  const card = document.createElement("section");
  card.className = "empty-card friends-empty";
  card.innerHTML = `<span class="empty-icon">♧</span><h2>Your circle, your rules.</h2><p>Friend requests, online status and invites are planned. There is no public feed.</p>`;
  page.append(card);
  return page;
}
