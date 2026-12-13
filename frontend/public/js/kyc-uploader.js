// One upload box for the three KYC documents (drug licence copy, GST certificate, IMA registration).
// Documents are added ONE AT A TIME (picking three files together is hard on a phone). Each added file shows a document
// type that can be changed. The type is guessed from the file name, otherwise it is the next type not yet added.
import { esc } from "./utils.js";

export const KYC_TYPES = [
  { name: "drug_license", label: "Drug licence copy", guess: /drug|licen[cs]e|\bdl\b/i },
  { name: "gst_doc", label: "GST certificate", guess: /gst/i },
  { name: "ima_reg", label: "IMA registration", guess: /ima|registration|council/i },
];
const ALLOWED = /\.(pdf|jpe?g|png)$/i;
const MAX_BYTES = 5 * 1024 * 1024;

const sizeText = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

/** The markup of the upload box. `prefix` makes the test ids unique ("register", "reupload"). */
export function kycUploaderHTML(prefix, intro = "Add your documents one at a time: drug licence copy, GST certificate and IMA registration. After you add a file, check the type shown next to it.") {
  return `
    <div class="kyc-uploader" data-kyc-uploader data-testid="${prefix}-kyc-uploader">
      <p class="cat-count">${esc(intro)}</p>
      <div><button type="button" class="btn btn-outline btn-sm" data-kyc-pick data-testid="${prefix}-kyc-pick-btn">Add a document</button>
        <input type="file" hidden accept=".pdf,.jpg,.jpeg,.png" data-kyc-input data-testid="${prefix}-kyc-input" /></div>
      <ul class="kyc-file-list" data-kyc-list data-testid="${prefix}-kyc-list"></ul>
      <p class="cat-count" data-kyc-status role="status" data-testid="${prefix}-kyc-status"></p>
    </div>`;
}

/** Makes the upload box inside `root` work. Returns controls to check the files and add them to a FormData. */
export function initKycUploader(root) {
  const box = root.querySelector("[data-kyc-uploader]");
  const input = box.querySelector("[data-kyc-input]");
  const list = box.querySelector("[data-kyc-list]");
  const status = box.querySelector("[data-kyc-status]");
  const pick = box.querySelector("[data-kyc-pick]");
  let items = []; // { file, type }

  const typeOf = (file, used) => {
    const byName = KYC_TYPES.find((t) => t.guess.test(file.name) && !used.has(t.name));
    return (byName || KYC_TYPES.find((t) => !used.has(t.name)))?.name || "";
  };

  function render() {
    list.innerHTML = items.map((it, i) => `
      <li class="kyc-file" data-testid="kyc-file-${i}">
        <span class="kyc-file-name">${esc(it.file.name)} <small>(${sizeText(it.file.size)})</small></span>
        <select data-kyc-type="${i}" aria-label="Document type for ${esc(it.file.name)}" data-testid="kyc-type-${i}">
          <option value="">Choose type</option>${KYC_TYPES.map((t) => `<option value="${t.name}" ${it.type === t.name ? "selected" : ""}>${t.label}</option>`).join("")}
        </select>
        <button type="button" class="kyc-remove" data-kyc-remove="${i}" aria-label="Remove ${esc(it.file.name)}">&times;</button>
      </li>`).join("");
    // which documents are in and which are still missing, and the button text that goes with it
    const have = KYC_TYPES.filter((t) => items.some((it) => it.type === t.name));
    const missing = KYC_TYPES.filter((t) => !have.includes(t));
    status.textContent = items.length ? `Added: ${have.map((t) => t.label).join(", ") || "none yet"}.${missing.length ? ` Not added yet: ${missing.map((t) => t.label).join(", ")}.` : " All three documents are added."}` : "";
    pick.textContent = !items.length ? "Add a document" : missing.length ? "Add another document" : "Add one more file";
  }

  box.querySelector("[data-kyc-pick]").addEventListener("click", () => input.click());
  input.addEventListener("change", () => {
    const used = new Set(items.map((it) => it.type).filter(Boolean));
    for (const file of input.files) {
      if (items.some((it) => it.file.name === file.name && it.file.size === file.size)) continue; // the same file twice
      const type = typeOf(file, used);
      if (type) used.add(type);
      items.push({ file, type });
    }
    input.value = ""; // so the same file can be chosen again after removing it
    render();
  });
  list.addEventListener("change", (e) => {
    const sel = e.target.closest("[data-kyc-type]");
    if (sel) items[Number(sel.dataset.kycType)].type = sel.value;
  });
  list.addEventListener("click", (e) => {
    const rm = e.target.closest("[data-kyc-remove]");
    if (rm) { items.splice(Number(rm.dataset.kycRemove), 1); render(); }
  });

  return {
    clear() { items = []; render(); },
    /** Returns an error message, or "" when the files are fine. `requireAll`: all three documents are needed. */
    validate(requireAll) {
      if (!items.length) return requireAll ? "Please attach all three documents: drug licence copy, GST certificate and IMA registration." : "Please choose at least one document.";
      if (items.length > KYC_TYPES.length) return "Please choose at most three files (one for each document type).";
      for (const { file, type } of items) {
        if (!ALLOWED.test(file.name)) return `${file.name}: only PDF, JPG or PNG files are allowed.`;
        if (file.size > MAX_BYTES) return `${file.name}: the file must be 5 MB or smaller.`;
        if (!type) return `Please choose the document type for ${file.name}.`;
      }
      const seen = new Set();
      for (const { type } of items) {
        if (seen.has(type)) return `Two files are marked as ${KYC_TYPES.find((t) => t.name === type).label}. Each document type can be used only once.`;
        seen.add(type);
      }
      if (requireAll) {
        const missing = KYC_TYPES.find((t) => !seen.has(t.name));
        if (missing) return `Please add the ${missing.label}.`;
      }
      return "";
    },
    /** Adds each file to the form data under its document type (drug_license, gst_doc, ima_reg). */
    appendTo(formData) { items.forEach(({ file, type }) => formData.append(type, file)); },
  };
}
