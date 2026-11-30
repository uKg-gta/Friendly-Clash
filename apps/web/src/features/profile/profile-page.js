import { createPageHeading } from "../../components/ui/page-heading.js";

export function createProfilePage() {
  const page = document.createElement("div");
  page.className = "page";
  page.append(createPageHeading("YOUR CORNER", "Make yourself at home.", "Your avatar, game history and preferences will be collected here."));
  const card = document.createElement("section");
  card.className = "profile-preview";
  card.innerHTML = `<div class="avatar-placeholder">?</div><div><p class="eyebrow">PLAYER PROFILE</p><h2>Your player identity</h2><p>Profile creation and custom avatars are coming later.</p></div>`;
  page.append(card);
  return page;
}
