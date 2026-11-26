// Purchase Order PDF (client details + itemised table + diagonal "Med-edge.in" watermark),
// plus download / share-on-WhatsApp helpers. Pro buyers get rates and GST; others get quantities only.
import { Pdf } from "./pdf-lite.js";

const NAVY = [13, 36, 71];
const TEAL = [19, 147, 139];
const GREY = [90, 100, 115];
const LIGHT = [236, 241, 247];
const M = 40; // page margin

const SELLER = {
  name: "Bihar Drugs Agency",
  lines: ["Khairat Ahmed Road, Near Mazar, Murarpur, Gaya, Bihar", "Phone: 09109236117", "Med-edge.in"],
};

/** Plain-text money for the PDF (the built-in font has no rupee sign). */
export const money = (n) => "Rs. " + Number(n || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function watermark(pdf) {
  // drawn first so the table stays fully readable on top of it
  pdf.text("Med-edge.in", pdf.width / 2 + 10, pdf.height / 2 + 40, { size: 84, bold: true, align: "center", angle: 45, color: [120, 135, 155], opacity: 0.14 });
}

function pageHeader(pdf, po, first) {
  watermark(pdf);
  pdf.rect(0, 0, pdf.width, 70, { fill: NAVY });
  pdf.text("PURCHASE ORDER", M, 44, { size: 22, bold: true, color: [255, 255, 255] });
  pdf.text(`PO No: ${po.refNo}`, pdf.width - M, 32, { size: 11, bold: true, align: "right", color: [255, 255, 255] });
  pdf.text(`Date: ${po.dateText}`, pdf.width - M, 48, { size: 10, align: "right", color: [220, 230, 245] });
  return first ? 92 : 90;
}

function tableColumns(pdf, withPrices) {
  const right = pdf.width - M;
  return withPrices
    ? [{ key: "n", label: "#", x: M, w: 22 }, { key: "product", label: "Product", x: M + 22, w: 188 }, { key: "company", label: "Company", x: M + 210, w: 90 },
      { key: "qty", label: "Qty", x: M + 300, w: 38, right: true }, { key: "rate", label: "Rate", x: M + 338, w: 62, right: true },
      { key: "gst", label: "GST %", x: M + 400, w: 38, right: true }, { key: "amount", label: "Amount", x: M + 438, w: right - (M + 438), right: true }]
    : [{ key: "n", label: "#", x: M, w: 26 }, { key: "product", label: "Product", x: M + 26, w: 240 }, { key: "company", label: "Company", x: M + 266, w: 140 },
      { key: "sub", label: "Sub-category", x: M + 406, w: 70 }, { key: "qty", label: "Qty", x: M + 476, w: right - (M + 476), right: true }];
}

function drawTableHead(pdf, cols, y) {
  pdf.rect(M, y, pdf.width - 2 * M, 20, { fill: NAVY });
  cols.forEach((c) => pdf.text(c.label, c.right ? c.x + c.w - 4 : c.x + 4, y + 14, { size: 9, bold: true, color: [255, 255, 255], align: c.right ? "right" : "left" }));
  return y + 20;
}

/**
 * po = { refNo, date (Date), buyer {buyer_name, firm_name, city, pin_code, phone, notes}, distributorName,
 *        items [{product_name, company_name, sub_category, qty}], quote (server quote or null) }
 * Returns { blob, filename }.
 */
export function buildPO(po) {
  const pdf = new Pdf();
  po.dateText = (po.date || new Date()).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
  const withPrices = !!po.quote;
  const priced = withPrices ? new Map(po.quote.lines.map((l) => [l.product_id, l])) : null;
  let y = pageHeader(pdf, po, true);

  // Seller (left) and client details (right)
  const colW = (pdf.width - 2 * M - 20) / 2;
  pdf.text("FROM / SUPPLIER", M, y + 10, { size: 8, bold: true, color: TEAL });
  pdf.text(SELLER.name, M, y + 26, { size: 12, bold: true, color: NAVY });
  SELLER.lines.forEach((l, i) => pdf.text(l, M, y + 40 + i * 12, { size: 9, color: GREY }));
  const bx = M + colW + 20;
  pdf.text("CLIENT DETAILS", bx, y + 10, { size: 8, bold: true, color: TEAL });
  const b = po.buyer;
  pdf.text(b.firm_name, bx, y + 26, { size: 12, bold: true, color: NAVY });
  const info = [`Contact: ${b.buyer_name}`, `Phone: ${b.phone}`, `City: ${b.city}  |  Delivery PIN: ${b.pin_code}`, ...(po.distributorName ? [`Supplied via: ${po.distributorName}`] : [])];
  info.forEach((l, i) => pdf.text(l, bx, y + 40 + i * 12, { size: 9, color: GREY }));
  y += 40 + Math.max(SELLER.lines.length, info.length) * 12 + 10;
  pdf.line(M, y, pdf.width - M, y, { color: LIGHT, width: 1 });
  y += 14;

  // Itemised table
  const cols = tableColumns(pdf, withPrices);
  y = drawTableHead(pdf, cols, y);
  po.items.forEach((it, i) => {
    const q = priced?.get(String(it.id));
    const nameLines = pdf.wrap(it.product_name, cols[1].w - 10, 9, true);
    const companyLines = pdf.wrap(it.company_name, cols[2].w - 8, 9);
    const rowH = Math.max(nameLines.length, companyLines.length, 1) * 12 + 8;
    if (y + rowH > pdf.height - 150) { // leave room for totals + footer; continue on a new page
      pdf.addPage();
      y = drawTableHead(pdf, cols, pageHeader(pdf, po, false));
    }
    const base = y + 14;
    pdf.text(String(i + 1), cols[0].x + 4, base, { size: 9, color: GREY });
    nameLines.forEach((l, k) => pdf.text(l, cols[1].x + 4, base + k * 12, { size: 9, bold: k === 0 }));
    companyLines.forEach((l, k) => pdf.text(l, cols[2].x + 4, base + k * 12, { size: 9, color: GREY }));
    if (withPrices) {
      const cell = (c, v) => pdf.text(v, c.x + c.w - 4, base, { size: 9, align: "right" });
      cell(cols[3], String(it.qty));
      cell(cols[4], q ? money(q.unit_price).replace("Rs. ", "") : "-");
      cell(cols[5], q ? `${q.gst_rate}%` : "-");
      cell(cols[6], q ? money(q.line_total).replace("Rs. ", "") : "-");
    } else {
      pdf.text(it.sub_category || "", cols[3].x + 4, base, { size: 8, color: GREY });
      pdf.text(String(it.qty), cols[4].x + cols[4].w - 4, base, { size: 9, bold: true, align: "right" });
    }
    y += rowH;
    pdf.line(M, y, pdf.width - M, y, { color: LIGHT, width: 0.6 });
  });

  // Totals
  const right = pdf.width - M;
  const totalQty = po.items.reduce((s, i) => s + i.qty, 0);
  const rowsNeeded = withPrices ? 3 + po.quote.gst_breakdown.length * 2 : 2;
  if (y + rowsNeeded * 16 + 120 > pdf.height - 60) { pdf.addPage(); y = pageHeader(pdf, po, false); }
  y += 18;
  const labelX = right - 190;
  const totalLine = (label, value, strong = false) => {
    pdf.text(label, labelX, y, { size: strong ? 11 : 9.5, bold: strong, color: strong ? NAVY : GREY });
    pdf.text(value, right - 4, y, { size: strong ? 11 : 9.5, bold: strong, align: "right", color: strong ? NAVY : [0, 0, 0] });
    y += strong ? 20 : 15;
  };
  totalLine("Products / Total quantity", `${po.items.length} / ${totalQty}`);
  if (withPrices) {
    const qt = po.quote;
    totalLine("Subtotal (before GST)", money(qt.subtotal));
    qt.gst_breakdown.forEach((g) => {
      totalLine(`CGST ${g.rate / 2}% on ${money(g.taxable)}`, money(g.cgst));
      totalLine(`SGST ${g.rate / 2}% on ${money(g.taxable)}`, money(g.sgst));
    });
    totalLine("Total GST", money(qt.total_gst));
    pdf.line(labelX - 8, y - 14, right, y - 14, { color: NAVY, width: 1 });
    totalLine("GRAND TOTAL", money(qt.grand_total), true);
    pdf.text("For supply within another state, IGST applies instead of CGST + SGST (same total GST).", M, y + 2, { size: 8, color: GREY });
    y += 14;
  } else {
    pdf.text("Rates and GST will be confirmed by Bihar Drugs Agency on acceptance of this order.", M, y + 2, { size: 8.5, color: GREY });
    y += 14;
  }
  if (b.notes) {
    y += 8;
    pdf.text("Delivery notes", M, y, { size: 9, bold: true, color: NAVY });
    pdf.wrap(b.notes, pdf.width - 2 * M, 9).slice(0, 6).forEach((l, k) => pdf.text(l, M, y + 13 + k * 12, { size: 9 }));
  }

  // Footer on the last page
  const fy = pdf.height - 44;
  pdf.line(M, fy - 10, pdf.width - M, fy - 10, { color: LIGHT, width: 1 });
  pdf.text("Computer-generated Purchase Order via Med-edge.in. Subject to stock availability and confirmation of rates.", M, fy + 4, { size: 8, color: GREY });
  pdf.text("Bihar Drugs Agency | Dedicated Medical Sutures Search & Supply Partner for Hospitals", M, fy + 16, { size: 8, color: GREY });

  const safe = String(po.refNo).replace(/[^A-Za-z0-9-]/g, "");
  return { blob: pdf.toBlob(), filename: `Purchase-Order-${safe}.pdf` };
}

export function downloadPO({ blob, filename }) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

/**
 * Share the PDF itself to WhatsApp where the device supports file sharing (most phones).
 * Elsewhere WhatsApp links cannot carry a file, so the PDF is downloaded and WhatsApp opens with a short
 * message: the buyer attaches the downloaded PDF there. Returns "shared" | "downloaded" | "cancelled".
 */
export async function sharePO(file, text, waUrl) {
  const f = new File([file.blob], file.filename, { type: "application/pdf" });
  if (navigator.canShare && navigator.canShare({ files: [f] })) {
    try {
      await navigator.share({ files: [f], text, title: file.filename });
      return "shared";
    } catch (err) {
      if (err && err.name === "AbortError") return "cancelled";
    }
  }
  downloadPO(file);
  if (waUrl) window.open(waUrl, "_blank", "noopener");
  return "downloaded";
}
