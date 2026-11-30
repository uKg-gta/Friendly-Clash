import { createPageHeading } from "../../components/ui/page-heading.js";

export function createGamesPage() {
  const page = document.createElement("div");
  page.className = "page";
  page.append(createPageHeading("THE GAME SHELF", "Choose your game.", "The classics are better when your friends are around."));
  const grid = document.createElement("div");
  grid.className = "game-grid";
  grid.innerHTML = `
    <article class="game-card game-card-featured">
      <div class="game-art ludo-art"><span>⚄</span><span>⚂</span></div>
      <div class="game-card-copy"><p class="eyebrow">FIRST TO THE TABLE</p><h2>Ludo</h2><p>Race your tokens home. Outsmart your friends.</p><span class="availability-tag">Playable local prototype</span><button class="game-launch-button" type="button">Play Ludo <span aria-hidden="true">↗</span></button></div>
    </article>
    <article class="game-card game-card-muted"><div class="game-art pool-art">◉</div><div class="game-card-copy"><p class="eyebrow">COMING LATER</p><h2>Pool</h2><p>Line up the shot. Own the table.</p><span class="availability-tag">Planned</span></div></article>
    <article class="game-card game-card-muted"><div class="game-art carrom-art">◎</div><div class="game-card-copy"><p class="eyebrow">COMING LATER</p><h2>Carrom</h2><p>Precision, angles and a little friendly rivalry.</p><span class="availability-tag">Planned</span></div></article>
  `;
  grid.querySelector(".game-launch-button").addEventListener("click", () => {
    window.dispatchEvent(new CustomEvent("friendly-clash:navigate", { detail: "ludo" }));
  });
  page.append(grid);
  return page;
}
