/**
 * How your listings are priced against TCGplayer's market, by the kinds of card you act on (Derek, 2026-12-24: "a global
 * top-of-the-screen callout for what the current live percentages are ... as I'm pushing something else out, I can compare").
 * Facts only: it sets no price. Each number is the middle copy's price / market (a median, so one odd card can't move it).
 */
(function (root) {
  const MIX_LINES = ["Pokemon", "Pokemon Japan"];
  // The grid (Derek, 2026-12-25): who has the cheapest Direct price down the side, market price along the top. [key, name, what it holds]
  const MIX_COLS = [["a5", "All $5+", "a market price of $5 or more"], ["p1", "$1 to $5", "a market price from $1 up to $5"], ["p5", "$5 to $25", "a market price from $5 up to $25"],
    ["p25", "$25 to $75", "a market price from $25 up to $75"], ["p75", "$75+", "a market price of $75 or more"]];
  const MIX_ROWS = [["all", "All cards", "Every Pokemon card"], ["low", "Lowest Direct", "Your price is the lowest Direct price"],
    ["beat", "Beaten on Direct", "Another seller has a lower Direct price"], ["none", "No Direct price", "TCGplayer shows no Direct price, so you compete with regular listings"]];

  /** The cells ("row|column") one card counts in. Judged on the price given, so a card about to be sent is placed by its new price.
   *  was: today's price. When it is the lowest Direct price now, a raise says nothing about anyone else, so it isn't "beaten". */
  function mixCats(market, dl, price, was) {
    const cols = market >= 5 ? ["a5", market >= 75 ? "p75" : market >= 25 ? "p25" : "p5"] : market >= 1 ? ["p1"] : [];
    const row = !(dl > 0) ? "none" : price <= dl + 0.005 || Math.abs((was || 0) - dl) < 0.005 ? "low" : "beat";
    return cols.flatMap((c) => ["all|" + c, row + "|" + c]);
  }
  function mid(a) {   // [[ratio, copies]] -> the middle copy's ratio
    a.sort((x, y) => x[0] - y[0]);
    const all = a.reduce((t, x) => t + x[1], 0); let n = 0;
    for (let i = 0; i < a.length; i++) { n += a[i][1]; if (n === all / 2) return (a[i][0] + a[i + 1][0]) / 2; if (n > all / 2) return a[i][0]; }
    return null;
  }
  /**
   * items: [{ sku, line, market, dl, price, qty, was (today's price, for a price change), photo }] -> { v, cats: { "row|column": { n cards, q copies, pct, was } }, n, left }.
   * Left out and counted: photo listings (priced from other photo listings), cards with no market price, other games, sold out.
   */
  function mixOf(items) {
    const by = {}; let n = 0, left = 0;
    for (const i of items || []) {
      if (!(i.qty > 0)) continue;
      if (/^C-/i.test(String(i.sku)) || i.photo || !(i.market > 0) || !(i.price > 0) || !MIX_LINES.includes(String(i.line || "").trim())) { left++; continue; }
      n++;
      mixCats(i.market, i.dl, i.price, i.was).forEach((k) => {
        const b = by[k] = by[k] || { a: [], w: [], q: 0 };
        b.a.push([i.price / i.market, i.qty]); b.q += i.qty;
        if (i.was > 0) b.w.push([i.was / i.market, i.qty]);
      });
    }
    const cats = {};
    Object.keys(by).forEach((k) => { const b = by[k]; cats[k] = { n: b.a.length, q: b.q, pct: mid(b.a), was: b.w.length === b.a.length ? mid(b.w) : null }; });
    return { v: 2, cats, n, left };
  }
  /** Rows of a TCGplayer pricing export (update-core.js column order) -> items for mixOf. */
  function mixRows(rows) {
    const x = (v) => { const f = parseFloat(String(v == null ? "" : v).replace(/[$,]/g, "")); return isFinite(f) ? f : 0; };
    return (rows || []).map((r) => ({ sku: String(r[0]).trim(), line: r[1], market: x(r[8]), dl: x(r[9]), qty: x(r[12]), price: x(r[14]), photo: !!String(r[15] || "").trim() }));
  }
  /** Your Live listings as they would be after these price changes [{ sku, price }]. */
  function mixAfter(live, changes) {
    const to = {}; (changes || []).forEach((c) => { to[String(c.sku)] = c.price; });
    return mixOf((live || []).map((i) => (to[i.sku] > 0 ? Object.assign({}, i, { price: to[i.sku], was: i.price }) : i)));
  }
  const api = { MIX_COLS, MIX_ROWS, mixCats, mixOf, mixRows, mixAfter };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else Object.assign(root, api);
})(typeof self !== "undefined" ? self : this);
