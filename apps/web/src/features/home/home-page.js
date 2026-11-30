import { createPageHeading } from "../../components/ui/page-heading.js";

export function createHomePage() {
  const page = document.createElement("div");
  page.className = "page page-home";
  page.append(createPageHeading("YOUR PRIVATE GAME ROOM", "Good games start here.", "A place to meet your friends, pick a game and make a little noise."));
  const feature = document.createElement("section");
  feature.className = "feature-card";
  feature.innerHTML = `
    <div class="feature-copy">
      <span class="status-dot">THE TABLE IS YOURS</span>
      <h2>Who's up for a game?</h2>
      <p>Choose a game and invite your people. Your next favourite memory might start with one roll.</p>
      <a class="primary-link" href="#games">Explore games <span aria-hidden="true">↗</span></a>
    </div>
    <div class="feature-dice" aria-hidden="true"><span>⚄</span><span>⚂</span></div>
  `;
  page.append(feature);
  const section = document.createElement("section");
  section.className = "section-block";
  section.innerHTML = `
    <div class="section-heading"><div><p class="eyebrow">PICK UP WHERE YOU LEFT OFF</p><h2>Your table</h2></div><span class="quiet-tag">PRIVATE BY DESIGN</span></div>
    <div class="empty-card"><span class="empty-icon">✦</span><h3>Your next game belongs here</h3><p>Recent matches and invitations will appear here as those features arrive.</p></div>
  `;
  page.append(section);
  page.querySelector(".primary-link").addEventListener("click", (event) => {
    event.preventDefault();
    window.dispatchEvent(new CustomEvent("friendly-clash:navigate", { detail: "games" }));
  });
  return page;
}
