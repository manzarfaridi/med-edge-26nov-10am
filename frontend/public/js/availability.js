// The "Available / Available on order / Not available" sign shown on product cards, product pages and in the panels.
const ICONS = {
  available: '<svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="8.5" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M6 10.4l2.7 2.7L14 7.6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  on_order: '<svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="8.5" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M10 5.5V10l3 2" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  not_available: '<svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="8.5" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M7 7l6 6M13 7l-6 6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
};
export const AVAILABILITY = {
  available: "Available",
  on_order: "Available on order",
  not_available: "Not available",
};
export const AVAILABILITY_OPTIONS = Object.entries(AVAILABILITY);

/** `size` can be "lg" for the bigger sign on the product page. Older products with no value count as Available. */
export function availabilityBadge(value, size = "") {
  const key = AVAILABILITY[value] ? value : "available";
  return `<span class="avail avail-${key}${size ? ` avail-${size}` : ""}" data-testid="availability-${key}">${ICONS[key]}<span class="avail-text">${AVAILABILITY[key]}</span></span>`;
}
