// About page (/about). The design and text live in views/about.html.
import { backButtonHTML } from "./utils.js";

export function init() {
  document.title = "About Med-Edge Solutions | Med-Edge";
  // The Back button goes inside the dark hero, in its top left corner, so no white strip sits between the site header and the page.
  const hero = document.querySelector(".me-about .me-hero");
  if (hero && !hero.querySelector("[data-back]")) hero.insertAdjacentHTML("afterbegin", backButtonHTML().replace('class="back-link"', 'class="back-link me-back"'));
  window.scrollTo(0, 0);
}
