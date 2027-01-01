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

  /** One request, address and body built here so nothing else can be asked. The slips' format is always
   *  "LeftWindowedEnvelope" (TCGplayer's "Print #10 Left Window, untracked", the one Derek prints by hand: the address sits in
   *  the envelope's window above the fold line; "Default" does not). The two IMb formats mark every order shipped on
   *  TCGplayer: never those. -> { url, body } or throws. */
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
    return { url, body: kind === "pull" ? { orderNumbers: a.orders, timezoneOffset: tz } : { sortingType: "ByRelease", format: "LeftWindowedEnvelope", timezoneOffset: tz, orderNumbers: a.orders } };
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

  // ---- on paper ----
  const PL_DROP = ["Also", "Profit"];   // an older Pull Sheet script still sends them; Derek deleted both by hand every day
  /** The columns that print. Derek, 2027-01-01: the jump from a long name to the Number column is "too much of a jump for my
   *  eye", so the card number sits right behind the name in the same cell ("Pikachu 58/102"), bold, and the Number column is
   *  gone. The Pull Sheet now sends the name that way plus nums (the number behind each row's name); an older script still
   *  sends a Number column, which is folded in here. tails[k] = the part of row k's name cell to print bold, "" for none. */
  function plCols(head, rows, nums) {
    const iN = head.indexOf("Product Name"), iK = head.indexOf("Number");
    const join = iN >= 0 && iK >= 0;
    const keep = head.map((h, i) => i).filter((i) => PL_DROP.indexOf(head[i]) < 0 && !(join && i === iK));
    const given = !join && iN >= 0 && Array.isArray(nums) && nums.length === rows.length;
    const tails = [];
    const out = rows.map((r, k) => {
      const c = r.map((v) => String(v == null ? "" : v).trim());
      let tail = "";
      if (join && c[iK]) {
        const num = c[iK], low = c[iN].toLowerCase(), end = " - " + num.toLowerCase();
        if (low.endsWith(end)) { c[iN] = c[iN].slice(0, c[iN].length - end.length).trim(); tail = num; }
        else if (!new RegExp("(^|[^0-9a-z])" + num.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "($|[^0-9a-z])").test(low)) tail = num;
        if (tail) c[iN] = c[iN] + " " + tail;
      } else if (given) {
        const num = String(nums[k] == null ? "" : nums[k]).trim();
        if (num && num.length <= 24 && c[iN].length > num.length + 1 && c[iN].endsWith(" " + num)) tail = num;
      }
      tails.push(tail);
      return keep.map((i) => c[i]);
    });
    return { head: keep.map((i) => head[i]), rows: out, tails: join || given ? tails : null };
  }
  const PL_BOLD = ["Batch", "Seq", "Slip"];
  // Letter upright, .35 in margins, in CSS px; the same numbers as pull.css (@media print).
  // w: letter less the .35in page margins and the .3in kept clear on the left (Derek, 2027-01-01: "some of the numbers in the batch column are cut off")
  const PAPER = { w: 7.5 * 96, h: 10.3 * 96, padX: 4 * 96 / 72 + 1, padY: 5 * 96 / 72, lh: 1.25, head: 22, title: 20 };
  /** Column widths and font size for these rows (Derek, 2026-12-23: "manually change the size of columns so that I can have
   *  fewer pages printed while maintaining a good font size"). Short columns get what their longest value needs, Product
   *  Name and Set share the rest in the split that takes the fewest lines; then the largest of these font sizes that
   *  doesn't add a page. measure(text, pt, bold) -> px. -> { pt, widths (px), pages } */
  function plFit(head, rows, measure, tails) {
    const flex = [head.indexOf("Product Name"), head.indexOf("Set")];
    const at = (pt) => {
      const memo = new Map();
      const m = (t, b) => { const k = (b ? "b" : "n") + t; let v = memo.get(k); if (v == null) memo.set(k, v = measure(t, pt, b)); return v; };
      const lines = (t, px, b) => {
        const sp = m(" ", b); let n = 1, x = 0;
        for (const w of t.split(/\s+/)) { let c = m(w, b); if (x && x + sp + c <= px) { x += sp + c; continue; } if (x) n++; while (c > px) { n++; c -= px; } x = c; }
        return n;
      };
      // Derek, 2027-01-01: "the sequence column is a little bit too wide, and so is the slip column": a long value there wraps instead of widening the column
      const cap = (h) => (h === "Seq" ? 0.6 : h === "Slip" ? 0.8 : PL_BOLD.indexOf(h) >= 0 ? 1.1 : 1.25) * 96;
      const w = head.map((h, i) => Math.ceil(Math.min(cap(h), Math.max(measure(h, 8, true), ...rows.map((r) => m(r[i], PL_BOLD.indexOf(h) >= 0)))) + PAPER.padX));
      const other = head.map((h, i) => i).filter((i) => flex.indexOf(i) < 0);
      const fixed = other.map((i) => rows.map((r) => lines(r[i], w[i] - PAPER.padX, PL_BOLD.indexOf(head[i]) >= 0)));
      const base = rows.map((r, k) => Math.max(1, ...fixed.map((f) => f[k])));
      const lh = pt * 96 / 72 * PAPER.lh;
      // the number behind a name prints bold: measure those words bold, so the page count shown is what prints
      const nameLines = (r, k, px) => {
        const tail = tails && tails[k] ? tails[k] : "";
        if (!tail) return lines(r[flex[0]], px);
        const nm = r[flex[0]].slice(0, r[flex[0]].length - tail.length).trim();
        const sp = m(" ", false); let n = 1, x = 0;
        const put = (c) => { if (x && x + sp + c <= px) { x += sp + c; return; } if (x) n++; while (c > px) { n++; c -= px; } x = c; };
        for (const w of nm.split(/\s+/).filter(Boolean)) put(m(w, false));
        put(m(tail, true));
        return n;
      };
      const split = (a, b) => rows.map((r, k) => Math.max(base[k], flex[0] < 0 ? 1 : nameLines(r, k, a - PAPER.padX), flex[1] < 0 ? 1 : lines(r[flex[1]], b - PAPER.padX)));
      const room = PAPER.w - other.reduce((t, i) => t + w[i], 0);
      if (room < 200) return null;
      let best = null;
      if (flex[0] < 0 || flex[1] < 0) { const f = flex.find((i) => i >= 0); if (f != null) w[f] = room; best = split(room, room); }
      else {
        let tot = Infinity;
        for (let a = Math.round(room * 0.35); a <= room * 0.75; a += 6) { const l = split(a, room - a), t = l.reduce((x, y) => x + y, 0); if (t < tot) { tot = t; best = l; w[flex[0]] = a; w[flex[1]] = room - a; } }
      }
      let pages = 1, y = PAPER.title + PAPER.head;
      for (const n of best) { const h = n * lh + PAPER.padY + 0.5; if (y + h > PAPER.h) { pages++; y = PAPER.head; } y += h; }
      return { pt, widths: w, pages };
    };
    const small = at(9.5);
    if (!small) return null;
    for (const pt of [11.5, 11, 10.5, 10]) { const f = at(pt); if (f && f.pages <= small.pages) return f; }
    return small;
  }

  // ---- Pirate Ship ----
  /** The sheet's label files -> [{ name, n, csv }] or { why }. Only the columns Pirate Ship was mapped to, every row whole. */
  const PL_SHIP = ["Order ID", "Name", "Address 1", "Address 2", "City", "State", "Zip", "Country", "Weight (oz)", "Rubber Stamp 1", "Rubber Stamp 2"];
  const PL_KIND = { std: "Pirate Ship", sig: "Pirate Ship signature", pri: "Pirate Ship priority" };
  function plShip(s) {
    if (!s || !Array.isArray(s.files) || !Array.isArray(s.head) || s.head.join("|") !== PL_SHIP.join("|")) return { why: (s && s.why) || "the Pull Sheet sent no label files" };
    const q = (v) => '"' + String(v == null ? "" : v).replace(/[\r\n]+/g, " ").replace(/"/g, '""') + '"';
    const out = [];
    for (const f of s.files) {
      if (!f || !Object.prototype.hasOwnProperty.call(PL_KIND, f.kind) || !Array.isArray(f.rows) || !f.rows.length || !f.rows.every((r) => Array.isArray(r) && r.length === PL_SHIP.length)) return { why: "a label file wasn't readable" };
      const bad = f.rows.find((r) => !r[1] || !r[2] || !r[4] || !/^[A-Z]{2}$/.test(r[5]) || !/^\d{5}/.test(r[6]) || !(Number(r[8]) > 0));
      if (bad) return { why: "a label has no full address or weight (" + String(bad[0]).slice(0, 40) + ")" };
      out.push({ kind: f.kind, name: PL_KIND[f.kind], n: f.rows.length, csv: [PL_SHIP].concat(f.rows).map((r) => r.map(q).join(",")).join("\r\n") + "\r\n" });
    }
    return { files: out, look: (Array.isArray(s.look) ? s.look : []).map(String), skipped: Number(s.skipped) || 0 };
  }

  const api = { PL_API, PL_MAX, plReq, plOrders, plCsvWhy, plSlips, plDoneWhy, plCols, plFit, plShip };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else Object.assign(window, api);
})();
