// Logic test of the brief bullet points. Run:  node tools/brief_logic_test.mjs
import { fileURLToPath } from "node:url";
import path from "node:path";
const dir = path.dirname(fileURLToPath(import.meta.url));
globalThis.document = globalThis.document || {};   // utils.js is written for the browser
const { briefLines, briefListHTML } = await import(path.join(dir, "../frontend/public/js/brief.js"));
let bad = 0;
const eq = (name, got, want) => { const ok = JSON.stringify(got) === JSON.stringify(want); if (!ok) { bad++; console.log("FAIL", name, JSON.stringify(got), "wanted", JSON.stringify(want)); } else console.log("PASS", name); };

eq("one point per line", briefLines("Coated braided suture\nRetains strength for 3 weeks\nViolet"), ["Coated braided suture", "Retains strength for 3 weeks", "Violet"]);
eq("bullets and numbers typed by the writer are removed", briefLines("- First\n• Second\n* Third\n1. Fourth\n2) Fifth\n– Sixth"), ["First", "Second", "Third", "Fourth", "Fifth", "Sixth"]);
eq("blank lines and Windows line ends are ignored", briefLines("A\r\n\r\n  \r\nB\r\n"), ["A", "B"]);
eq("one paragraph becomes one point per sentence", briefLines("Coated braided absorbable suture. Retains tensile strength for about three weeks. Suitable for soft tissue approximation!"), ["Coated braided absorbable suture.", "Retains tensile strength for about three weeks.", "Suitable for soft tissue approximation!"]);
eq("a decimal or size is not split", briefLines("Length 2.5 cm and USP 2-0 needle."), ["Length 2.5 cm and USP 2-0 needle."]);
eq("a sentence followed by a bracket starts a new point", briefLines("Sterile pack. (Single use only)"), ["Sterile pack.", "(Single use only)"]);
eq("empty or missing text gives no points", [briefLines(""), briefLines(null), briefLines(undefined), briefLines("   \n  ")], [[], [], [], []]);
eq("empty text gives no HTML", briefListHTML(""), "");
const html = briefListHTML("A\nB\nC\nD\nE", { max: 3 });
eq("max keeps the first points and says how many more", [(html.match(/<mark/g) || []).length, html.includes("+2 more")], [3, true]);
eq("no '+ more' when everything fits", briefListHTML("A\nB", { max: 3 }).includes("more"), false);
const evil = briefListHTML('<img src=x onerror=alert(1)>\n"quoted" & <b>bold</b>');
eq("text from users cannot become HTML", [evil.includes("<img"), evil.includes("<b>"), evil.includes("&lt;img"), evil.includes("&amp;")], [false, false, true, true]);
eq("each point is a highlighted list item", /<li><mark class="brief-line">A<\/mark><\/li>/.test(briefListHTML("A")), true);
console.log(bad ? `${bad} FAILED` : "\nAll brief logic checks passed.");
process.exit(bad ? 1 : 0);
