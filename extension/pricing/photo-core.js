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

  /** His own photo of the copy. The export's Photo URL is only the picture's name: the picture itself is under 55x75/ with .jpg, as
   *  TCGplayer's own Pricing page builds it. Only from TCGplayer's picture address; anything else = "". */
  const ptPhoto = (u) => { const m = /^https:\/\/static\.tcgplayer\.com\/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})(?:\.jpg)?$/i.exec(String(u || "").trim()); return m ? "https://static.tcgplayer.com/55x75/" + m[1] + ".jpg" : ""; };
  /** The card's page on TCGplayer, on photo listings in his copy's condition. */
  const ptLink = (pid, cond) => { const c = /^(Near Mint|Lightly Played|Moderately Played|Heavily Played|Damaged)\b/i.exec(String(cond || ""));
    return pid ? "https://www.tcgplayer.com/product/" + pid + "?ListingType=custom" + (c ? "&Condition=" + encodeURIComponent(c[1]) : "") + "&page=1" : ""; };

  /** "**CHINESE** NM Mew SIR 129/103" -> {name: "Mew SIR 129/103", cond: "NM"}: the page shows the language as its own mark. */
  function ptTitle(title, fallback) {
    let t = String(title || "").replace(/\*+/g, " ").replace(/\b(chinese|korean)\b/i, " ").replace(/\s+/g, " ").trim(), cond = "";
    const m = /^(NM|LP|MP|HP|DMG|MINT|SEALED)\b\s*/i.exec(t); if (m) { cond = m[1].toUpperCase(); t = t.slice(m[0].length); }
    return { name: t || String(fallback || ""), cond };
  }

  /** The reasons, the one that matters most first: the row shows that one, the rest open on a tap. */
  const WEIGHT = [/^loses /, /title says/, /changed since/, /you typed/, /nobody else/, /no recent sales/, /well (over|under)/, /only one copy/, /^under /, /a raise/, /a cut/, /./];
  const ptWhy = (why) => why.map((t, i) => [WEIGHT.findIndex((rx) => rx.test(t)), i, t]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map((x) => x[2]);

  /** photo-prices.json -> {readAt, by: {id: row}}, or null when anything in it can't be right. */
  function ptPrices(j, now) {
    if (!j || j.v !== 1 || !Array.isArray(j.rows) || !(Date.parse(j.readAt) > 0) || Date.parse(j.readAt) > (now || Date.now()) + 10 * 60e3 || j.rows.length > 500) return null;
    const by = {}, id = (x) => (/^\d{1,12}$/.test(x) ? String(x) : "");   // a product page's number
    for (const r of j.rows) {
      if (!r || !/^C-\d{1,12}$/.test(r.id) || by[r.id] || !(r.from > 0) || !/^(price|review)$/.test(r.kind)) return null;
      if (r.to != null && !(typeof r.to === "number" && r.to > 0 && r.to <= PT.maxPrice)) return null;
      const why = (Array.isArray(r.why) ? r.why : []).map((x) => String(x).slice(0, 160).trim()).filter(Boolean).slice(0, 6);
      const num = (x) => (typeof x === "number" && x > 0 && x < 1e6 ? x : null);   // shown beside the card only, never sent
      by[r.id] = { to: r.to == null ? null : r2(r.to), from: r2(r.from), kind: r.kind, why, base: String(r.base || "").slice(0, 160),
        low: num(r.low), sellers: r.sellers === 0 ? 0 : num(r.sellers), rate: num(r.rate), rateFrom: String(r.rateFrom || "").slice(0, 40),
        away: r.away === true, pid: id(r.pid), pages: (Array.isArray(r.pages) ? r.pages : []).filter((g) => g && /^(English|Japanese)$/.test(g.page)).slice(0, 2)
          .map((g) => ({ page: g.page, pid: id(g.pid), low: num(g.low), sellers: num(g.sellers) || 0, rate: num(g.rate), n: num(g.n) })) };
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
      const it = { id, lang, name: r[3], set: r[2], title: r[4], cond: r[7], qty, cur: r2(cur), to: null, why: [], base: "", state: "none", photo: ptPhoto(r[15]) };
      const p = prices && prices.by[id], s = sent && sent[id];
      if (p) {
        it.to = p.to; it.base = p.base; it.why = p.why.slice(); it.facts = { low: p.low, sellers: p.sellers, rate: p.rate, rateFrom: p.rateFrom, away: p.away, pid: p.pid, pages: p.pages };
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
    return { p, far: ptFar(it, p) };
  }
  const ptFar = (it, p) => p > it.cur * 2 || p < it.cur * 0.5;   // typed or suggested: needs a yes

  /** picks: {id: {how: "keep"|"list"|"mine", t, sure}} -> what Apply sends. An old list sends nothing but typed prices. */
  function ptPlan(items, picks, stale) {
    const send = [], bad = [];
    for (const it of items) {
      const k = picks[it.id] || {}, how = k.how || (it.state === "go" && !stale ? "list" : "keep");
      if (how === "list" && it.to != null && !stale && ptFar(it, it.to) && !k.sure) bad.push(it);
      else if (how === "list") { if (it.to != null && !stale && cents(it.to) !== cents(it.cur)) send.push({ id: it.id, name: it.name, title: it.title, qty: it.qty, old: it.cur, nw: it.to, how: "rule" }); }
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

  const api = { PT, ptLang, ptPrices, ptSent, ptItems, ptTyped, ptPlan, ptCheck, ptPhoto, ptLink, ptTitle, ptWhy, ptFar };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else Object.assign(root, api);
})(this);
