export function createPageHeading(eyebrow, title, description) {
  const element = document.createElement("section");
  element.className = "page-heading";
  element.innerHTML = `
    <p class="eyebrow">${eyebrow}</p>
    <h1>${title}</h1>
    <p class="page-description">${description}</p>
  `;
  return element;
}
