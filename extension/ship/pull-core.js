// Pull sheet page: the rules, no network and no page. Tested by scripts/pullsheet-check.js.
(() => {
  const PL_API = "https://order-management-api.tcgplayer.com/orders/";
  const PL_Q = "?api-version=2.0";
  // The only three requests this page may make to TCGplayer, all of them reads the Orders page makes itself. Everything
  // else on that service changes something (status-updates, ship-no-tracking, tracking, buyer/block, documents/export).
  const PL_PATHS = { search: "search", pull: "pull-sheets/export", slips: "packing-slips/export" };
  const PL_MAX = 500;
  const PL_ORDER = /^[0-9A-F]{6,10}-[0-9A-F]{4,8}-[0-9A-F]{4,8}$/i;
  const PL_KEY = /^[0-9A-Za-z-]{4,40}$/;
  const squash = (s) => String(s == null ? "" : s).toLowerCase().replace(/[^a-z]/g, "");

  /** One request, address and body built here so nothing else can be asked. The slips' format is always "Default": the two
   *  IMb formats mark every order shipped on TCGplayer. -> { url, body } or throws. */
  function plReq(kind, a) {
    if (!Object.prototype.hasOwnProperty.call(PL_PATHS, kind)) throw new Error("not an allowed read");
    const url = PL_API + PL_PATHS[kind] + PL_Q;
    if (kind === "search") {
      if (!PL_KEY.test(String(a.sellerKey || ""))) throw new Error("no seller key");
      return { url, body: { searchRange: "LastThreeMonths", filters: { sellerKey: a.sellerKey, orderStatuses: ["ReadyToShip"], fulfillmentTypes: ["Normal"] },
        sortBy: [{ sortingType: "orderDate", direction: "descending" }], from: 0, size: PL_MAX } };
    }
    if (!Array.isArray(a.orders) || !a.orders.length || a.orders.length > PL_MAX || !a.orders.every((o) => PL_ORDER.test(o))) throw new Error("no readable order numbers");
    const tz = Number.isFinite(a.tz) ? a.tz : 0;
    return { url, body: kind === "pull" ? { orderNumbers: a.orders, timezoneOffset: tz } : { sortingType: "ByRelease", format: "Default", timezoneOffset: tz, orderNumbers: a.orders } };
  }

  /** TCGplayer's order list -> { orders: [number, newest first] } or { why }. Only Ready to Ship, regular orders, all of them. */
  function plOrders(r) {
    if (r && r.totalOrders > PL_MAX) return { why: r.totalOrders + " orders are Ready to Ship and this page takes " + PL_MAX + " at most: make this one by hand" };
    if (!r || !Array.isArray(r.orders) || !Number.isInteger(r.totalOrders)) return { why: "TCGplayer's order list wasn't readable" };
    if (r.totalOrders !== r.orders.length) return { why: "TCGplayer says " + r.totalOrders + " orders but handed over " + r.orders.length };
    const orders = [];
    for (const o of r.orders) {
      const id = String((o && o.orderNumber) || "");
      if (!PL_ORDER.test(id)) return { why: "an order number wasn't readable" };
      if (orders.indexOf(id) >= 0) return { why: "order " + id + " came twice" };
      if (squash(o.orderFulfillment) !== "normal") return { why: "order " + id + " isn't a regular order (" + String(o.orderFulfillment || "no kind given").slice(0, 30) + ")" };
      if (["readytoship", "presaleshippable"].indexOf(squash(o.orderStatus)) < 0) return { why: "order " + id + " isn't Ready to Ship (" + String(o.orderStatus || "no status given").slice(0, 30) + ")" };
      orders.push(id);
    }
    return { orders };
  }

  const same = (a, b) => a.length === b.length && a.slice().sort().join() === b.slice().sort().join();

  /** The pull sheet file must be for exactly these orders. -> "" or why. (The Pull Sheet checks its cards again.) */
  function plCsvWhy(csv, orders) {
    const t = String(csv || "").replace(/^\uFEFF/, "").trim();
    if (!/^"?Product Line"?,"?Product Name"?,/.test(t)) return "TCGplayer's pull sheet wasn't a pull sheet file";
    const foot = t.split(/\r?\n/).pop();
    if (!/^"?Orders Contained in Pull Sheet/i.test(foot)) return "the pull sheet is cut off (its last row is missing)";
    const got = foot.match(/[0-9A-F]{6,10}-[0-9A-F]{4,8}-[0-9A-F]{4,8}/gi) || [];
    return same(got, orders) ? "" : "the pull sheet has " + got.length + " orders, the order list " + orders.length + " (or not the same ones)";
  }

  /** Text of each slip page -> { text, order (as printed, first page first) } or { why }: every page read, every order's
   *  pages together and complete, and exactly these orders. */
  function plSlips(pages, orders) {
    const order = []; let want = 0, at = 0;
    for (let i = 0; i < pages.length; i++) {
      const m = String(pages[i]).match(/^Order Number:\s*(\S+)\s+Page\s+(\d+)\s+of\s+(\d+)\s*$/m);
      if (!m) return { why: "page " + (i + 1) + " of the packing slips wasn't readable" };
      const p = +m[2], n = +m[3];
      if (at === want) { if (p !== 1 || order.indexOf(m[1]) >= 0) return { why: "the packing slip pages are out of order at page " + (i + 1) }; order.push(m[1]); want = n; at = 1; }
      else { at++; if (m[1] !== order[order.length - 1] || p !== at || n !== want) return { why: "the packing slip pages are out of order at page " + (i + 1) }; }
    }
    if (!order.length || at !== want) return { why: "the packing slips are cut off" };
    if (!same(order, orders)) return { why: "the packing slips have " + order.length + " orders, the order list " + orders.length + " (or not the same ones)" };
    return { text: pages.join("\n"), order };
  }

  /** The sheet's answer must be the pull asked for. -> "" or why. */
  function plDoneWhy(r, orders) {
    if (!Array.isArray(r.head) || !r.head.length || !Array.isArray(r.rows) || !r.rows.length || !r.rows.every((x) => Array.isArray(x) && x.length === r.head.length)) return "the sorted pull sheet wasn't readable";
    return r.orders === orders.length ? "" : "the Pull Sheet sorted " + r.orders + " orders, not " + orders.length;
  }

  const api = { PL_API, PL_MAX, plReq, plOrders, plCsvWhy, plSlips, plDoneWhy };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else Object.assign(window, api);
})();
