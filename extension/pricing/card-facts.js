// PRICECHECK: the numbers beside a card wherever Derek decides a price (2026-12-30: "market, lowest listed, median of 3 lowest listed, last sale,
// median of last sale"; 2027-01-01: "Let's treat that as a persistent way of giving data on cards so that you can bring it over here as well").
// One place works them out: the Pricing page and the Price update page both use this file, and a later page should too. Display only: nothing
// here decides or sends a price. The reads are facts-bg.js. Which number is gold follows private cut-offs (console.json, facts).
const CF = (() => {
  const c2 = (v) => Math.round(v * 100) / 100, usd = (v) => (v < 0 ? "-$" : "$") + Math.abs(v).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const med = (a) => { const s = a.slice().sort((x, y) => x - y), h = s.length >> 1; return s.length % 2 ? s[h] : c2((s[h - 1] + s[h]) / 2); };
  const dshort = (t) => new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric" });
  const NOID = "Not matched to a TCGplayer page, so only market is known";
  // what a sale leaves after TCGplayer's fees and postage: netRegular and netDirect in index.html, and console-check compares them
  const keeps=(s,d)=>d?s<2.5?s/2:s-1.12-Math.min(.0895*s,75)-.025*s-.15-.008*s:s-Math.min(.1075*s,75)-.025*(s+(s<5?1.49:0))*1.07-.3-(s>=50?6.18:.97)-(s>=250?4:0)+(s<5?1.49:0);
  /** f = facts-bg.js's answer for this card, price = his, F = the cut-offs. -> {low, three, last, mid: {v, s, n}, lead, why, bad}. retry = what he can press when TCGplayer did not answer. */
  function look(f, price, F, retry) {
    const o = {}; if (f.none) return { why: NOID };
    const a = f.asks, s = f.sales, own = (x) => Math.abs(x[2] - price) < 0.005;
    if (a && a.length) { o.low = { v: a[0][0], s: a.some((x) => x[0] == a[0][0] && own(x)) ? "maybe yours" : "" }; if (a.length >= 3) o.three = { v: med(a.slice(0, 3).map((x) => x[0])) }; }
    if (s && s.length) { o.last = { v: s[0][0], s: dshort(s[0][1]) }; o.mid = { v: med(s.map((x) => x[0])), n: s.length, cut: f.cut }; }
    if (!a || !s) { o.why = "TCGplayer didn't answer for all of these. " + (retry || "Close and open the list to try again"); o.bad = 1; }
    else if (F) {
      const rec = s.filter((x) => Date.now() - x[1] <= F.days * 864e5).length, near = a.length ? new Set(a.filter((x) => x[1] && x[0] <= a[0][0] * F.near && !own(x)).map((x) => x[1])).size : 0;
      if (rec >= F.sales) { o.lead = "mid"; o.why = `Sells often: ${rec >= 5 ? "5+" : rec} sales in ${F.days} days`; }
      else if (near >= F.sellers && o.three) { o.lead = "three"; o.why = `Few recent sales, but ${near} other sellers ask about the same`; }
      else o.why = "Too few sales or sellers to be a strong guide";
    } else o.why = "Which number matters most couldn't be read";
    return o;
  }
  /** [address, words]: the product page once TCGplayer said that product holds the SKU, else a search, so it can't open a wrong card. cond: "Near Mint Holofoil". */
  function link(pid, name, cond, print, lang) {
    const q = new URLSearchParams();
    if (!/^\d+$/.test(pid || "")) { q.set("q", String(name).replace(/\s*\(.*?\)/g, "")); return ["https://www.tcgplayer.com/search/all/product?" + q, "Search TCGplayer"]; }
    if (lang === "custom") q.set("ListingType", "custom");
    else { const m = /^(Near Mint|Lightly Played|Moderately Played|Heavily Played|Damaged)\s*(.*)$/.exec(cond || ""); if (m) { q.set("Condition", m[1]); const v = print || m[2]; if (v) q.set("Printing", v); } q.set("Language", lang); }
    q.set("page", "1"); return [`https://www.tcgplayer.com/product/${pid}?${q}`, "Open on TCGplayer"];
  }

  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  /**
   * The boxes of one card, drawn into e as text. c: {name, cond, lang, cur, nw, market, dl, qty}; f: facts-bg.js's answer, or null while it is read (wait) or when
   * there is none to ask for (gone = why, when it is not "not matched"); retry = see look; paid: {v, n, of} or null, with paidWhy for the empty box.
   */
  function draw(e, c, f, F, wait, paid, paidWhy, retry, gone) {
    const o = f ? look(f, c.cur, F, retry) : wait ? {} : { why: gone || NOID }; if (c.dl > 0 && Math.abs(c.dl - c.cur) >= 0.005 && Math.abs(c.nw - c.dl + 0.01) < 0.005) { o.lead = "dir"; o.dir = { v: c.dl }; o.why = ""; }   // 1 cent under Direct: Direct set it
    const no = wait ? "…" : "–", jp = c.lang === "Japanese", L = o.lead && o[o.lead], d = L ? Math.round((c.nw / L.v - 1) * 100) : 0;
    const mine = c.dl > 0 && Math.abs(c.dl - c.cur) < 0.005, off = c2(c.nw - c.dl), viaD = !jp && c.dl > 0 && c.nw <= c.dl + 0.004 && /^(Near Mint|Lightly)/.test(c.cond), net = paid ? keeps(c.nw, viaD) - paid.v : 0;
    const box = (k, h, v, a, b, cls, empty) => { const x = el("span", "f" + (o.lead === k ? " lead" : "") + (v ? "" : " no")); x.append(el("i", "h", h), el("b", "", v ? usd(v) : empty || "–"), el("i", "", a || "\u00a0"), el("i", cls || "", b || "\u00a0")); return x; };
    const m = o.mid, g = o.three || o.low, fw = el("span", "fw"), say = el("span"), [u, ut] = link(f && f.pid, c.name, c.cond.replace(/\s*-\s*(Japanese|Chinese|Korean).*$/, ""), f && f.print, c.lang), a = el("a", "", ut + " ↗");
    if (wait) say.textContent = "Reading TCGplayer…";
    else { if (o.lead === "dir") say.textContent = "New price is 1 cent under the lowest Direct price."; else if (L) say.append("New price is ", el("b", "", d ? `${Math.abs(d)}% ${d > 0 ? "above" : "below"}` : "level with"), " gold. "); if (o.why) say.append(o.why + "."); }
    a.href = u; a.target = "_blank"; a.rel = "noopener noreferrer"; fw.append(say, a);
    e.replaceChildren(
      box("mid", "Sells for", m && m.v, m ? m.n > 1 ? `Median, ${m.n} sales` : m.cut ? "1 recent sale" : "Only 1 sale" : wait || o.bad || !f || f.none ? "" : "No sales found", o.last ? `Last ${usd(o.last.v)}, ${o.last.s}` : "", "", no),
      box("dir", "Lowest on Direct", c.dl, c.dl > 0 ? mine ? "Yours" : "Another seller" : "None right now", c.dl > 0 && !mine ? off < 0 ? `New: ${usd(-off)} under` : off > 0 ? `New: ${usd(off)} over` : "Same as new price" : "", c.dl > 0 && !mine && off ? off < 0 ? "up" : "dn" : ""),
      box("mkt", "Market", c.market, c.market > 0 ? `New is ${Math.round(c.nw / c.market * 100)}%` : "Unknown"),
      box("three", g && !o.three ? "Lowest listed" : "Others ask", g && g.v, o.three ? "Median, 3 lowest" : g ? "Under 3 listed" : wait || o.bad || !f || f.none ? "" : "None found", o.three ? `Lowest ${usd(o.low.v)}${o.low.s ? ", yours?" : ""}` : g && o.low.s ? "Maybe yours" : "", "", no),
      box("paid", "You paid", paid && paid.v, paid ? paid.of > 1 ? paid.n < paid.of ? `Known for ${paid.n} of ${paid.of}` : `Average of ${paid.of}` : "" : paidWhy || "Not recorded", paid ? `${net < 0 ? "Loses" : "Makes"} ~${usd(Math.abs(net))}${paid.of > 1 ? " each" : ""}` : "", paid ? net < 0 ? "dn" : "up" : ""), fw);
    if (paid) e.querySelectorAll(".f")[4].title = `After fees and postage, as a ${viaD ? "Direct" : "regular"} sale at the new price`;
  }

  /** Reads the cards in view one at a time; scrolled past = not asked for. done(sku) when one is there. Three failures in a row pause it. hold() = not now (a send is running). */
  function reader(root, ids, done, hold) {
    const got = new Map(), view = new Set(); let eye = null, busy = false, bad = 0;
    const can = (i) => Object.prototype.hasOwnProperty.call(ids(), i) && Array.isArray(ids()[i]) && ids()[i].length > 0;
    const put = (i, f) => { got.set(i, f); done(i); };
    function pump() {
      if (busy || (hold && hold())) return; const i = [...view].find((x) => !got.has(x) && can(x)); if (!i) return;
      if (bad > 2) { view.forEach((v) => { if (!got.has(v) && can(v)) put(v, { errs: ["paused"] }); }); return; }
      busy = true;
      const end = (f) => { busy = false; bad = f.errs.length && !f.none ? bad + 1 : 0; put(i, f); pump(); };
      try { chrome.runtime.sendMessage({ type: "cardcomp-pf-get", sku: i, pids: ids()[i] }, (r) => { const no = chrome.runtime.lastError; end(!no && r && Array.isArray(r.errs) ? r : { errs: ["no answer"] }); }); } catch (_) { end({ errs: ["no answer"] }); }
    }
    return { got, can, pump,
      /** The boxes on screen now: call after each redraw. */
      watch() { if (eye) eye.disconnect(); view.clear(); eye = new IntersectionObserver((es) => { es.forEach((e) => (e.isIntersecting ? view.add(e.target.dataset.fx) : view.delete(e.target.dataset.fx))); pump(); }, { rootMargin: "150px" }); root.querySelectorAll("[data-fx]").forEach((e) => eye.observe(e)); },
      /** A new list: what failed is asked again. */
      again() { bad = 0; got.forEach((f, i) => { if (f.errs.length && !f.none) got.delete(i); }); } };
  }
  return { med, dshort, keeps, look, link, draw, reader, NOID };
})();
if (typeof module !== "undefined" && module.exports) module.exports = CF;
