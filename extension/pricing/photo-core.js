// CN / KR prices page: the parts with no page in them (tested in scripts/photoprice-check.js).
// Which listings: his photo listings ("C-" ids) whose own title says Chinese or Korean (Derek titles every one that way), never a
// graded copy. How a price is worked out is not here: the page only shows the list made in the private repo.
(function (root) {
  const PT = { oldMs: 48 * 3600e3, mineDays: 14, cut: 0.30, minPrice: 0.5, maxPrice: 2000 };
  const NOT_RAW = /\b(slab|graded|psa|cgc|bgs|sgc|ags)\b|\b(psa|cgc|bgs|sgc|ags|tag|ace)\s*\d|\b(miscut|misprint|error card|booster|etb)\b/i;
  const r2 = (x) => Math.round(x * 100) / 100, cents = (x) => Math.round(Number(x) * 100);

  /** "zh" | "ko" | "" from a listing's title; both named, graded, a box or an error card = "". */
  function ptLang(title) {
    const t = String(title || ""), z = /\bchinese\b/i.test(t), k = /\bkorean\b/i.test(t);
    if (z === k || NOT_RAW.test(t)) return "";
    return z ? "zh" : "ko";
  }

  /** photo-prices.json -> {readAt, by: {id: row}}, or null when anything in it can't be right. */
  function ptPrices(j, now) {
    if (!j || j.v !== 1 || !Array.isArray(j.rows) || !(Date.parse(j.readAt) > 0) || Date.parse(j.readAt) > (now || Date.now()) + 10 * 60e3 || j.rows.length > 500) return null;
    const by = {};
    for (const r of j.rows) {
      if (!r || !/^C-\d{1,12}$/.test(r.id) || by[r.id] || !(r.from > 0) || !/^(price|review)$/.test(r.kind)) return null;
      if (r.to != null && !(typeof r.to === "number" && r.to > 0 && r.to <= PT.maxPrice)) return null;
      const why = (Array.isArray(r.why) ? r.why : []).map((x) => String(x).slice(0, 160)).slice(0, 6);
      by[r.id] = { to: r.to == null ? null : r2(r.to), from: r2(r.from), kind: r.kind, why, base: String(r.base || "").slice(0, 160) };
    }
    return { readAt: j.readAt, by };
  }

  /** What he sent before: {id: {day, how}}, the newest per listing. */
  function ptSent(j) {
    const out = {};
    for (const run of (j && Array.isArray(j.runs) ? j.runs : [])) for (const r of (Array.isArray(run.rows) ? run.rows : []))
      if (!out[r[0]] || out[r[0]].at < run.at) out[r[0]] = { at: String(run.at || ""), how: r[3], p: Number(r[2]) };
    return out;
  }

  /**
   * Live export rows + the list -> one item per Chinese / Korean copy in stock. state "go": the list's price is filled in.
   * "look": waits for him (the list says review, the price changed since, a raise, a big cut, or a price he typed lately).
   * "same": nothing to change. "none": no price for it yet.
   */
  function ptItems(liveRows, prices, sent, now) {
    const out = [];
    for (const r of liveRows) {
      const id = String(r[0]).trim(), lang = ptLang(r[4]), qty = parseInt(r[12], 10) || 0, cur = Number(String(r[14]).replace(/[$,]/g, ""));
      if (!/^C-\d+$/.test(id) || !/^pokemon/i.test(String(r[1]).trim()) || !lang || qty < 1 || !(cur > 0)) continue;
      const it = { id, lang, name: r[3], set: r[2], title: r[4], cond: r[7], qty, cur: r2(cur), to: null, why: [], base: "", state: "none" };
      const p = prices && prices.by[id], s = sent && sent[id];
      if (p) {
        it.to = p.to; it.base = p.base; it.why = p.why.slice();
        const flag = (t) => { if (!it.why.includes(t)) it.why.push(t); };
        if (p.to != null && cents(p.to) !== cents(it.cur)) {
          if (cents(p.from) !== cents(it.cur)) flag("its price changed since this was worked out");
          if (p.to < PT.minPrice) { it.to = null; flag("under $0.50"); }
          if (p.to > it.cur) flag("a raise");
          if (p.to < it.cur * (1 - PT.cut)) flag("a cut over 30%");
          if (s && s.how === "mine" && cents(s.p) === cents(it.cur) && now - Date.parse(s.at) < PT.mineDays * 864e5) flag("you typed today's price on " + new Date(s.at).toLocaleDateString("en-US", { month: "short", day: "numeric" }));
          it.state = p.kind === "price" && !it.why.length ? "go" : "look";
        } else it.state = p.to == null ? "look" : "same";
      }
      out.push(it);
    }
    const o = { look: 0, go: 1, none: 2, same: 3 };
    return out.sort((a, b) => o[a.state] - o[b.state] || b.cur * b.qty - a.cur * a.qty);
  }

  /** A typed price: {p, far} or {why}. far = over 2x or under half of today's price: needs a yes. */
  function ptTyped(it, text) {
    const t = String(text == null ? "" : text).trim().replace(/^\$/, "").replace(/,/g, "");
    if (!/^\d+(\.\d{1,2})?$/.test(t)) return { why: "type a price like 12.99" };
    const p = r2(parseFloat(t));
    if (!(p >= PT.minPrice)) return { why: "at least $0.50" };
    if (p > PT.maxPrice) return { why: "over $" + PT.maxPrice.toLocaleString("en-US") };
    return { p, far: p > it.cur * 2 || p < it.cur * 0.5 };
  }

  /** picks: {id: {how: "keep"|"list"|"mine", t, sure}} -> what Apply sends. An old list sends nothing but typed prices. */
  function ptPlan(items, picks, stale) {
    const send = [], bad = [];
    for (const it of items) {
      const k = picks[it.id] || {}, how = k.how || (it.state === "go" && !stale ? "list" : "keep");
      if (how === "list") { if (it.to != null && !stale && cents(it.to) !== cents(it.cur)) send.push({ id: it.id, name: it.name, title: it.title, qty: it.qty, old: it.cur, nw: it.to, how: "rule" }); }
      else if (how === "mine") {
        const c = ptTyped(it, k.t);
        if (c.p == null || (c.far && !k.sure)) bad.push(it);
        else if (cents(c.p) !== cents(it.cur)) send.push({ id: it.id, name: it.name, title: it.title, qty: it.qty, old: it.cur, nw: c.p, how: "mine" });
      }
    }
    return { send, bad };
  }

  /**
   * Live after a send. done = new price, same copies. wait = old price still showing. more = MORE copies than before, which must
   * never happen. odd = gone or fewer copies: a sale, or the save did something else, so it is named and never counted as done.
   */
  function ptCheck(send, now) {
    const by = {}; now.forEach((x) => { by[x.id] = x; });
    const out = { done: [], wait: [], more: [], odd: [] };
    for (const s of send) {
      const x = by[s.id];
      if (!x || x.qty < s.qty) out.odd.push(s); else if (x.qty > s.qty) out.more.push(s);
      else if (cents(x.price) === cents(s.nw)) out.done.push(s); else out.wait.push(s);
    }
    return out;
  }

  const api = { PT, ptLang, ptPrices, ptSent, ptItems, ptTyped, ptPlan, ptCheck };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else Object.assign(root, api);
})(this);
