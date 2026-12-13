// A product's brief info is shown as bullet points, one point per line, each line highlighted.
// The admin or company writes one point per line. Older text that is one paragraph is split into one point per sentence.
import { esc } from "./utils.js";

const BULLET = /^\s*(?:[-*\u2022\u00b7\u25aa\u25cf\u2023\u2013\u2014]+|\d+[.)])\s*/;

/** The points of a brief, as plain text. */
export function briefLines(text) {
  const lines = String(text || "").replace(/\r/g, "").split("\n").map((l) => l.replace(BULLET, "").trim()).filter(Boolean);
  if (lines.length > 1) return lines;
  // one block of text: start a new point after a full stop, ? or ! that is followed by a capital letter or "("
  // (written without a look-behind, which older iPhones cannot read)
  return (lines[0] || "").replace(/([.!?])\s+(?=[A-Z(])/g, "$1\n").split("\n").map((s) => s.trim()).filter(Boolean);
}

/** The list as HTML. `max` shows only the first points and ends with "+N more" (used on small shop cards). */
export function briefListHTML(text, { max = 0, cls = "" } = {}) {
  const all = briefLines(text);
  if (!all.length) return "";
  const shown = max && all.length > max ? all.slice(0, max) : all;
  const more = all.length - shown.length;
  return `<ul class="brief-list ${cls}" data-testid="brief-list">${shown.map((l) => `<li><mark class="brief-line">${esc(l)}</mark></li>`).join("")}${more > 0 ? `<li class="brief-more">+${more} more</li>` : ""}</ul>`;
}
