export function createLudoPage() {
  const page = document.createElement("section");
  page.className = "ludo-screen";

  const back = document.createElement("button");
  back.className = "ludo-back-button";
  back.type = "button";
  back.textContent = "‹  Games";
  back.addEventListener("click", () => {
    window.dispatchEvent(new CustomEvent("friendly-clash:navigate", { detail: "games" }));
  });

  const frame = document.createElement("iframe");
  frame.className = "ludo-frame";
  frame.src = new URL("../../../../ludo/index.html", import.meta.url).href;
  frame.title = "Friendly Clash Ludo";
  frame.allow = "autoplay";
  frame.loading = "eager";

  page.append(back, frame);
  return page;
}
