// Shared bits for content pages: back button, page header, contact details.
import { backButtonHTML } from "./utils.js";

export const CONTACT = {
  address: "Khairat Ahmed Road, Near Mazar, Murarpur, Gaya, Bihar",
  phone: "09109236117",
  email: "Bihardrugsagency.com",
  hours: "[Working hours — to be confirmed]",
};

export const TAGLINE = "Dedicated Medical Sutures Search & Hospital Supply";

export function backBar() {
  return backButtonHTML();
}

export function pageHead(eyebrow, title, intro = "") {
  return `${backBar()}
    <header class="page-head">
      <p class="eyebrow">${eyebrow}</p>
      <h1 data-testid="page-title">${title}</h1>
      ${intro ? `<p class="page-intro">${intro}</p>` : ""}
    </header>`;
}
