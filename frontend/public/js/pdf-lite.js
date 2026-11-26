// Tiny dependency-free PDF writer (A4, built-in Helvetica fonts) used for the Purchase Order.
// Coordinates are in points from the TOP-LEFT corner (y grows downwards). Text must be Latin-1:
// anything else is replaced with "?" (the rupee sign is written as "Rs." by the caller).

// Helvetica / Helvetica-Bold character widths (1/1000 em) for ASCII 32..126
const W_REG = [278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584];
const W_BOLD = [278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,975,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,611,333,278,333,584,556,333,556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500,389,280,389,584];

const PAGE_W = 595.28;
const PAGE_H = 841.89;

const clean = (s) => String(s ?? "").replace(/[\r\n\t]+/g, " ").replace(/[^\x20-\x7E\xA0-\xFF]/g, "?");
const num = (n) => (Math.round(n * 100) / 100).toString();
const rgb = (c = [0, 0, 0]) => c.map((v) => num(v / 255)).join(" ");

function pdfString(s) {
  // ASCII-only output: parentheses/backslash escaped, high Latin-1 bytes as octal escapes
  let out = "";
  for (const ch of clean(s)) {
    const code = ch.charCodeAt(0);
    if (ch === "(" || ch === ")" || ch === "\\") out += "\\" + ch;
    else if (code > 126) out += "\\" + code.toString(8).padStart(3, "0");
    else out += ch;
  }
  return `(${out})`;
}

export class Pdf {
  constructor() {
    this.pages = [];
    this.opacities = new Set();
    this.addPage();
  }

  get width() { return PAGE_W; }
  get height() { return PAGE_H; }

  addPage() {
    this.pages.push([]);
    return this.pages.length;
  }

  get ops() { return this.pages[this.pages.length - 1]; }

  /** Width of `str` in points. */
  measure(str, size, bold = false) {
    const table = bold ? W_BOLD : W_REG;
    let w = 0;
    for (const ch of clean(str)) {
      const c = ch.charCodeAt(0);
      w += c >= 32 && c <= 126 ? table[c - 32] : 556;
    }
    return (w * size) / 1000;
  }

  /** Greedy word wrap into lines no wider than maxWidth. */
  wrap(str, maxWidth, size, bold = false) {
    const lines = [];
    let line = "";
    for (const word of clean(str).split(" ")) {
      let w = word;
      while (this.measure(w, size, bold) > maxWidth && w.length > 1) { // very long word: hard split
        let cut = w.length - 1;
        while (cut > 1 && this.measure(w.slice(0, cut), size, bold) > maxWidth) cut -= 1;
        if (line) { lines.push(line); line = ""; }
        lines.push(w.slice(0, cut));
        w = w.slice(cut);
      }
      const test = line ? `${line} ${w}` : w;
      if (!line || this.measure(test, size, bold) <= maxWidth) line = test;
      else { lines.push(line); line = w; }
    }
    if (line) lines.push(line);
    return lines.length ? lines : [""];
  }

  /** opts: size, bold, align (left|right|center), color [r,g,b], angle (degrees, counter-clockwise), opacity 0..1 */
  text(str, x, y, { size = 10, bold = false, align = "left", color = [0, 0, 0], angle = 0, opacity = 1 } = {}) {
    const w = this.measure(str, size, bold);
    const shift = align === "right" ? -w : align === "center" ? -w / 2 : 0;
    const rad = (angle * Math.PI) / 180;
    const cos = Math.cos(rad), sin = Math.sin(rad);
    const px = x + shift * cos;
    const py = PAGE_H - y + shift * sin;
    const gs = this._gs(opacity);
    this.ops.push(`q${gs ? ` /${gs} gs` : ""} BT /${bold ? "F2" : "F1"} ${num(size)} Tf ${rgb(color)} rg ${num(cos)} ${num(sin)} ${num(-sin)} ${num(cos)} ${num(px)} ${num(py)} Tm ${pdfString(str)} Tj ET Q`);
  }

  line(x1, y1, x2, y2, { width = 0.5, color = [0, 0, 0] } = {}) {
    this.ops.push(`q ${num(width)} w ${rgb(color)} RG ${num(x1)} ${num(PAGE_H - y1)} m ${num(x2)} ${num(PAGE_H - y2)} l S Q`);
  }

  rect(x, y, w, h, { fill = null, stroke = null, width = 0.5 } = {}) {
    const paint = fill && stroke ? "B" : fill ? "f" : "S";
    this.ops.push(`q ${fill ? `${rgb(fill)} rg ` : ""}${stroke || !fill ? `${rgb(stroke || [0, 0, 0])} RG ${num(width)} w ` : ""}${num(x)} ${num(PAGE_H - y - h)} ${num(w)} ${num(h)} re ${paint} Q`);
  }

  _gs(opacity) {
    if (opacity >= 1) return "";
    this.opacities.add(opacity);
    return `GS${Math.round(opacity * 100)}`;
  }

  /** The finished PDF as a string of ASCII characters. */
  build() {
    const objs = []; // objs[i] is object number i + 1
    const add = (body) => { objs.push(body); return objs.length; };
    const catalog = add(""), pagesRoot = add("");
    const f1 = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
    const f2 = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>");
    const gsDict = [...this.opacities].map((o) => `/GS${Math.round(o * 100)} << /Type /ExtGState /ca ${o} /CA ${o} >>`).join(" ");
    const resources = `<< /Font << /F1 ${f1} 0 R /F2 ${f2} 0 R >>${gsDict ? ` /ExtGState << ${gsDict} >>` : ""} >>`;
    const kids = this.pages.map((ops) => {
      const stream = ops.join("\n");
      const content = add(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
      return add(`<< /Type /Page /Parent ${pagesRoot} 0 R /MediaBox [0 0 ${num(PAGE_W)} ${num(PAGE_H)}] /Resources ${resources} /Contents ${content} 0 R >>`);
    });
    objs[catalog - 1] = `<< /Type /Catalog /Pages ${pagesRoot} 0 R >>`;
    objs[pagesRoot - 1] = `<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(" ")}] /Count ${kids.length} >>`;
    let out = "%PDF-1.4\n";
    const offsets = [];
    objs.forEach((body, i) => { offsets.push(out.length); out += `${i + 1} 0 obj\n${body}\nendobj\n`; });
    const xref = out.length;
    out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`;
    out += `trailer\n<< /Size ${objs.length + 1} /Root ${catalog} 0 R >>\nstartxref\n${xref}\n%%EOF`;
    return out;
  }

  toBlob() {
    return new Blob([this.build()], { type: "application/pdf" });
  }
}
