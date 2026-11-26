// Order selection ("cart") saved per browser in localStorage.
// Fires a `cart:change` event on document whenever it changes.

const KEY = "medEdgeOrder";

function load() {
  try {
    return JSON.parse(localStorage.getItem(KEY)) || {};
  } catch {
    return {};
  }
}

let items = load();

function save() {
  localStorage.setItem(KEY, JSON.stringify(items));
  document.dispatchEvent(new CustomEvent("cart:change"));
}

export const cart = {
  get: (id) => items[id],
  all: () => Object.values(items),
  count: () => Object.keys(items).length,
  totalQty: () => Object.values(items).reduce((sum, i) => sum + i.qty, 0),

  /** Add (or update qty of) a product. */
  add(product, qty) {
    if (!product) return;
    items[product.id] = {
      id: product.id,
      product_name: product.product_name,
      company_name: product.company_name,
      sub_category: product.sub_category,
      image_url_1: product.image_url_1,
      mrp_price: product.mrp_price,
      qty,
    };
    save();
  },
  setQty(id, qty) {
    if (!items[id]) return;
    items[id].qty = qty;
    save();
  },
  remove(id) {
    delete items[id];
    save();
  },
  clear() {
    items = {};
    save();
  },
};
