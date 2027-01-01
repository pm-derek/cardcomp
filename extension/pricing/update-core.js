// Price update page, the parts with no page or network (tested by scripts/pricecheck-check.js section 6).
// Derek, 2026-12-19: "repricing automated through the CardComp extension ... show me the proposed changes". Plan A, phase 1:
// propose only. The page reads the Live export, the Pull Sheet prices it (its web app, the same checks as Build upload) and
// this joins the answer to the export, sums it up and builds the same upload file the Upload tab gives. Nothing here writes
// to TCGplayer.
(function (root) {
  const PU_HEAD = ["TCGplayer Id", "Product Line", "Set Name", "Product Name", "Title", "Number", "Rarity", "Condition",
    "TCG Market Price", "TCG Direct Low", "TCG Low Price With Shipping", "TCG Low Price", "Total Quantity", "Add to Quantity",
    "TCG Marketplace Price", "Photo URL"];
  const PU_URL_RX = /^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]{20,}\/exec$/;
  const PU_KEY_RX = /^[A-Za-z0-9]{32,128}$/;
  // a "big move" to look at before uploading: 25%+ and $1+ a copy, or $5+ a copy either way
  const PU_BIG = { pct: 0.25, usd: 1, usdAlone: 5 };

  /** CSV text -> rows of cells (quotes, doubled quotes, CRLF, a leading BOM). */
  function puCSV(text) {
    const rows = []; let row = [], cell = "", q = false;
    const s = String(text || "").replace(/^\uFEFF/, "");
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      if (q) { if (c === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
      else if (c === '"') q = true;
      else if (c === ",") { row.push(cell); cell = ""; }
      else if (c === "\n" || c === "\r") { if (c === "\r" && s[i + 1] === "\n") i++; row.push(cell); rows.push(row); row = []; cell = ""; }
      else cell += c;
    }
    if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
    return rows;
  }

  /** The Live export -> { rows } (16 cells each, export order), or { why } when it isn't one (signed out: a login page). */
  function puExport(text) {
    const all = puCSV(text);
    if (!all.length) return { why: "the export was empty" };
    const head = all[0].map((h) => String(h).trim());
    if (PU_HEAD.some((h, i) => head[i] !== h)) return { why: /<html|<!doctype/i.test(String(text).slice(0, 500)) ? "signed out of the Seller Portal (got a web page, not the export)" : "not a TCGplayer pricing export" };
    const rows = all.slice(1).filter((r) => r.some((c) => String(c).trim() !== "")).map((r) => PU_HEAD.map((h, i) => (r[i] == null ? "" : String(r[i]))));
    if (!rows.length) return { why: "the export has no cards" };
    if (rows.some((r) => (parseInt(r[13], 10) || 0) > 0)) return { why: "that is a staged export: price updates use the Live export" };
    return { rows };
  }

  const num = (v) => { const x = parseFloat(String(v == null ? "" : v).replace(/[$,]/g, "")); return isFinite(x) ? x : null; };
  const r2 = (x) => Math.round(x * 100) / 100;

  /**
   * Export rows + the Pull Sheet's answer -> one item per card. A card the sheet didn't price, or whose "current price"
   * differs from the export's (the sheet saw another export), is marked so the page can refuse the file.
   */
  function puJoin(rows, resp) {
    const by = {};
    for (const x of (resp && resp.rows) || []) by[String(x[0])] = x;
    return rows.map((r) => {
      const sku = String(r[0]).trim(), a = by[sku], cur = num(r[14]), qty = num(r[12]) || 0;
      const nw = a && typeof a[1] === "number" ? a[1] : null;
      const it = { sku, line: r[1], set: r[2], name: r[3], num: r[5], rarity: r[6], cond: r[7], market: num(r[8]), dl: num(r[9]),
        low: num(r[11]), qty, cur, nw, route: a ? a[3] || "" : "", why: a ? a[4] || "" : "" };
      it.missing = !a || nw == null;
      it.mismatch = !!a && a[2] != null && cur != null && Math.abs(Number(a[2]) - cur) >= 0.005;
      it.diff = nw != null && cur != null ? r2(nw - cur) : null;
      it.pct = it.diff != null && cur > 0 ? it.diff / cur : null;
      it.usd = it.diff != null ? r2(it.diff * qty) : 0;   // what the change is worth across the copies you have listed
      it.dir = it.diff == null ? "" : it.diff > 0.004 ? "up" : it.diff < -0.004 ? "down" : "same";
      // the sheet's Why never names Direct: a card with a TCG Direct Low is one where your Direct price matters
      it.direct = it.dl != null && it.dl > 0;
      it.big = it.dir !== "same" && it.diff != null && (Math.abs(it.diff) >= PU_BIG.usdAlone || (Math.abs(it.pct || 0) >= PU_BIG.pct && Math.abs(it.diff) >= PU_BIG.usd));
      // photo listings (Chinese / Korean copies, special conditions): priced by hand from other photo listings; the sheet
      // keeps their price, and the extension never sends one (Derek, 2026-12-19: "we should ignore them")
      it.photo = String(r[15] || "").trim() !== "";
      // held back unless ticked (apply only): the sheet's own "check:" rows (cheapest listing far over market), a raise
      // that only follows the cheapest listing while that listing is your own copy (each round would ratchet it up:
      // Gengar Skyridge LP $663.99 -> $1,065.99 over 6 rounds on a flat $569 market), and big moves
      const own = it.dir === "up" && /matches cheapest listing/i.test(it.why) && it.low != null && it.cur != null && Math.abs(it.low - it.cur) < 0.011;
      // only cards in stock are held (Derek, 2026-12-20: "only focus on cards with qty >= 1"): a sold-out listing can't
      // sell at a wrong price, and intake prices it again when copies come back, so it goes as the sheet priced it
      it.hold = (it.dir !== "up" && it.dir !== "down") || !(qty > 0) ? "" : own ? "your own copy is the cheapest listing" : /^check:/i.test(it.why) ? "the sheet says check" : it.big ? "big move" : "";
      return it;
    });
  }

  /** Totals over the items (listed copies only for $). */
  function puSummary(items) {
    const s = { cards: items.length, listed: 0, up: 0, down: 0, same: 0, upUsd: 0, downUsd: 0, before: 0, after: 0, direct: 0, big: 0, missing: 0, mismatch: 0 };
    for (const it of items) {
      if (it.missing) s.missing++;
      if (it.mismatch) s.mismatch++;
      if (it.dir === "up") { s.up++; s.upUsd += it.usd; } else if (it.dir === "down") { s.down++; s.downUsd += it.usd; } else if (it.dir === "same") s.same++;
      if (it.dir !== "same" && it.dir !== "" && it.direct) s.direct++;
      if (it.big) s.big++;
      if (it.qty > 0) { s.listed++; s.before += (it.cur || 0) * it.qty; s.after += (it.nw == null ? it.cur || 0 : it.nw) * it.qty; }
    }
    ["upUsd", "downUsd", "before", "after"].forEach((k) => { s[k] = r2(s[k]); });
    return s;
  }

  /** Filter for the review table: changes (default), up, down, big, direct, all. Changes sorted by $ across copies, then %. */
  function puFilter(items, f) {
    const pick = { all: () => true, up: (i) => i.dir === "up", down: (i) => i.dir === "down", big: (i) => i.big, held: (i) => !!i.hold && !i.photo && !/^C-/i.test(i.sku),
      direct: (i) => i.direct && i.dir !== "same", changes: (i) => i.dir === "up" || i.dir === "down" || i.missing || i.mismatch }[f] || ((i) => i.dir === "up" || i.dir === "down" || i.missing || i.mismatch);
    return items.filter(pick).sort((a, b) => (Number(b.missing || b.mismatch) - Number(a.missing || a.mismatch)) ||
      (Math.abs(b.usd) - Math.abs(a.usd)) || (Math.abs(b.diff || 0) - Math.abs(a.diff || 0)));
  }

  /** Why the upload file can't be made, or "" (the sheet stopped, a card has no price, or the sheet saw another export). */
  function puBlock(resp, items) {
    if (!resp || !resp.ok) return "no price update from the Pull Sheet";
    if (resp.stop) return "the Pull Sheet stopped: " + (resp.stop.lines || []).join(" ");
    const miss = items.filter((i) => i.missing).length, mm = items.filter((i) => i.mismatch).length;
    if (miss) return miss + " card(s) got no price from the Pull Sheet";
    if (mm) return mm + " card(s) show another current price in the Pull Sheet than in this export (another export was pasted since?): run it again";
    return "";
  }

  /** The upload file: the export's rows and order with TCG Marketplace Price replaced, like the Pull Sheet's Upload tab. */
  function puUploadCSV(rows, items) {
    const q = (v) => (/[",\r\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v);
    const nw = {}; items.forEach((i) => { nw[i.sku] = i.nw; });
    const out = [PU_HEAD.map(q).join(",")];
    for (const r of rows) {
      const c = r.slice(), p = nw[String(r[0]).trim()];
      if (p == null) return null;
      c[14] = p.toFixed(2);
      out.push(c.map((v) => q(String(v))).join(","));
    }
    return out.join("\r\n") + "\r\n";
  }

  // ---- Phase 2: apply on TCGplayer (Derek, 2026-12-19: "Do both after my approval": stage, then Move to Live) ----
  // Every check here fails closed: anything unexpected stops the run before the next write, and says why.
  const PU_APPLY = { maxRows: 6000, maxPrice: 50000, staleMs: 2 * 3600e3 };
  const PU_BREAK = { value: 0.08, cards: 0.4 };   // first guesses: stop a run that drops 8%+ of listed value or 40%+ of cards
  const priceKey = (v) => { const x = num(v); return x == null ? null : Math.round(x * 100); };   // cents, so 0.1 + 0.2 never misleads

  /**
   * A price Derek typed for one card ("your price", 2026-12-20: "maybe I want to apply a custom change"). Returns the price
   * in cents-exact dollars, or why it can't be used. far = more than 2x or under half of the card's market (else its current
   * price): the page then wants a second "yes" before it counts.
   */
  function puMineCheck(it, text) {
    const t = String(text == null ? "" : text).trim().replace(/^\$/, "").replace(/,/g, "");
    if (!/^\d+(\.\d{1,2})?$/.test(t)) return { why: "type a price like 12.99" };
    const p = r2(parseFloat(t));
    if (!(p > 0)) return { why: "a price over $0" };
    if (p > PU_APPLY.maxPrice) return { why: "over $" + PU_APPLY.maxPrice.toLocaleString("en-US") };
    const ref = it.market > 0 ? it.market : it.cur, far = ref > 0 && (p > ref * 2 || p < ref * 0.5);
    return { p, far, ref: ref > 0 ? ref : null, refIs: it.market > 0 ? "market" : "now" };
  }

  /**
   * Which changes go: every up / down, except held ones not ticked (held) and prices that can't be right (blocked).
   * mine {sku: price}: your price for that card, sent in place of the sheet's (held or not); equal to today's price = keep it.
   * reviewed (puReviewed): cards whose price you approved in a review; the sheet's price never replaces it unless ticked.
   */
  function puPlan(items, ticked, mine, reviewed) {
    const t = ticked || {}, m = mine || {}, rv = reviewed || {}, has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
    const send = [], held = [], blocked = [], custom = [], photo = [], kept = [];
    for (const it of items) {
      // a card the sheet leaves alone goes only with a price of yours
      if (it.dir !== "up" && it.dir !== "down" && !(it.dir === "same" && has(m, it.sku))) continue;
      // custom listings ("C-4381748"): TCGplayer's import skips them without a word (Derek's full upload, 2026-12-19:
      // 48 C- rows, none counted), so they are left out and listed for a hand update
      if (/^C-/i.test(it.sku)) { custom.push(it); continue; }
      if (it.photo) { photo.push(it); continue; }
      if (it.missing || it.mismatch || !(it.nw > 0) || it.nw > PU_APPLY.maxPrice || !(it.cur > 0) || !it.sku) { blocked.push(it); continue; }
      const mp = has(m, it.sku) ? Number(m[it.sku]) : null;
      if (mp != null) {
        if (!(mp > 0) || mp > PU_APPLY.maxPrice) { blocked.push(it); continue; }
        if (Math.abs(mp - it.cur) < 0.005) { if (it.dir !== "same") kept.push(it); continue; }
        const diff = r2(mp - it.cur);
        send.push(Object.assign({}, it, { nw: mp, mine: true, sheetNw: it.nw, diff, usd: r2(diff * (it.qty || 0)), pct: it.cur > 0 ? diff / it.cur : null, dir: diff > 0 ? "up" : "down" }));
        continue;
      }
      // reviewed card with no price that counts (already Live, moved since, or not confirmed yet): today's price stays
      if (has(rv, it.sku) && !t[it.sku]) { kept.push(Object.assign({}, it, rv[it.sku].curve ? { curve: true } : { reviewed: true })); continue; }
      if (it.hold && !t[it.sku]) { held.push(it); continue; }
      send.push(it);
    }
    return { send, held, blocked, custom, photo, kept };
  }

  /**
   * Prices you approved in a review (approved.json in the private cardcomp-data repo): {v:1, rows:[[sku, price, price it was
   * approved from, "YYYY-MM-DD"]]} -> {sku: {p, was, day}}, or null when the file isn't one. One bad row refuses the file: a
   * half-read list would leave the other cards to the sheet without a word. Rows over PU_REVIEW_DAYS old are marked
   * old: still shown as reviewed, but the sheet prices those cards again.
   */
  const PU_REVIEW_DAYS = 30, PU_REVIEW_MAX = 100;
  function puApproved(j, now) {
    if (!j || j.v !== 1 || !Array.isArray(j.rows) || j.rows.length > PU_REVIEW_MAX) return null;
    const out = {}, okP = (p) => typeof p === "number" && p > 0 && p <= PU_APPLY.maxPrice && Math.abs(p * 100 - Math.round(p * 100)) < 1e-6;
    for (const r of j.rows) {
      if (!Array.isArray(r) || !/^\d{1,12}$/.test(String(r[0])) || !okP(r[1]) || !okP(r[2]) || !/^\d{4}-\d\d-\d\d$/.test(String(r[3]))) return null;
      const sku = String(r[0]), at = Date.parse(r[3] + "T12:00:00Z");
      if (!(at > 0) || at > now + 2 * 864e5 || Object.prototype.hasOwnProperty.call(out, sku)) return null;
      out[sku] = { p: r[1], was: r[2], day: r[3], old: now - at > PU_REVIEW_DAYS * 864e5 };
    }
    for (const k of Object.keys(out)) if (!out[k].old) delete out[k].old;
    return out;
  }

  /**
   * Where each approved card stands: "fill" (Live still shows the price it was approved from), "live" (already at the approved
   * price), "old" (review over PU_REVIEW_DAYS ago) or "moved" (Live shows another price, so the approval is out of date and is not filled in). Sold-out cards count too:
   * the sheet moving one would leave the approval out of date when a copy comes back.
   */
  function puReviewed(items, appr) {
    const out = {};
    for (const it of items) {
      const a = appr && Object.prototype.hasOwnProperty.call(appr, it.sku) ? appr[it.sku] : null;
      if (!a || it.photo || it.missing || it.mismatch || !(it.cur > 0)) continue;
      out[it.sku] = Object.assign({ state: a.old ? "old" : priceKey(it.cur) === priceKey(a.p) ? "live" : priceKey(it.cur) === priceKey(a.was) ? "fill" : "moved" }, a);
    }
    return out;
  }

  /**
   * The new-card price curve's list (price-curve/curve.json in the private repo, worked out there; no pricing rule here):
   * {v:1, at, why, on:[sku], rows:[[sku, new, price it was worked out from, days listed, lowest share of market]]} -> {at, why,
   * on:{sku:1}, rows}, or null. over: rows of the same kind that wait for his tick, one by one (dear cards); they come back with ask.
   * when anything in it is off. on = every card on the curve: the sheet's price doesn't go to those unless ticked.
   */
  const PU_CURVE = { maxOn: 5000, maxRows: 400, staleMs: 24 * 3600e3, maxPrice: 150, tick: 75, over: 1.3, under: 0.89, cut: 0.15, up: 0.15,   // outer limits, whatever the list says
    auto: 0.015, week: 0.04, young: 30 };   // with no one looking: of the listed value in a day and in 7 days; drops on newer cards with no Direct price wait for him
  // The List at table: a starting % of market per Direct position and price range (list-at.json in the private repo). base = the usual
  // number, typed = yours; each box moves its own cards by typed / base. curve_rule.py and the Pull Sheet hold the same 10% limit.
  const PU_LIST = { rows: ["low", "beat", "none"], cols: ["1", "5", "25", "75"], daily: ["5", "25", "75"], max: 0.10 };
  /** list-at.json -> { base, typed }, whole %, or null when anything is odd. */
  function puListAt(j) {
    if (!j || !j.base || !j.typed || (j.v != null && j.v !== 1)) return null;
    const out = { base: {}, typed: {} };
    for (const k of ["base", "typed"]) for (const r of PU_LIST.rows) { out[k][r] = {}; for (const c of PU_LIST.cols) {
      const v = (j[k][r] || {})[c]; if (!Number.isInteger(v) || v < 50 || v > 200) return null; out[k][r][c] = v; } }
    return PU_LIST.rows.every((r) => PU_LIST.cols.every((c) => puListIn(out.base[r][c], out.typed[r][c]))) ? out : null;
  }
  /** Whether a typed % is within reach of the usual one. */
  const puListIn = (base, v) => Number.isInteger(v) && Math.abs(v / base - 1) <= PU_LIST.max + 1e-9;
  /** Two tables that price alike in these columns. A list from before the table (null) = the usual numbers. */
  function puListSame(a, b, cols) {
    const x = (t, r, c) => (t ? t.typed[r][c] / t.base[r][c] : 1);
    return PU_LIST.rows.every((r) => (cols || PU_LIST.cols).every((c) => Math.abs(x(a, r, c) - x(b, r, c)) < 1e-9));
  }
  function puCurve(j, now) {
    if (!j || j.v !== 1 || !Array.isArray(j.on) || !Array.isArray(j.rows) || j.on.length > PU_CURVE.maxOn || j.rows.length > PU_CURVE.maxRows || (j.over != null && !(Array.isArray(j.over) && j.over.length <= PU_CURVE.maxRows))) return null;
    const at = Date.parse(j.at), okP = (p) => typeof p === "number" && p > 0 && p <= 50000 && Math.abs(p * 100 - Math.round(p * 100)) < 1e-6;
    if (!(at > 0) || at > now + 3600e3) return null;
    const on = {}, seen = {}, rows = [];
    for (const s of j.on) { if (!/^\d{1,12}$/.test(String(s))) return null; on[String(s)] = 1; }
    const nRows = j.rows.length;
    for (const [n, r] of j.rows.concat(j.over || []).entries()) {
      if (!Array.isArray(r) || !on[String(r[0])] || seen[r[0]] || !okP(r[1]) || !okP(r[2]) || !Number.isInteger(r[3]) || r[3] < 0 || !(r[4] >= PU_CURVE.under && r[4] <= 1.5)) return null;
      seen[r[0]] = 1; rows.push({ sku: String(r[0]), p: r[1], was: r[2], age: r[3], floor: r[4], ask: n >= nRows });
    }
    return { at: new Date(at).toISOString(), why: String(j.why || "").slice(0, 160), on, rows, listAt: j.list == null ? null : puListAt(j.list) || "odd", plan: /^[0-9a-f]{12}$/.test(j.plan) ? j.plan : "", soft: puSoft(j.soft, on), look: puLook(j.look, on) };
  }
  /** {sku: why it waits for his tick, in words}, from the list. Only words on the page: which cards wait is over. */
  function puLook(a, on) {
    const out = {};
    for (const r of Array.isArray(a) ? a.slice(0, PU_CURVE.maxRows) : []) if (Array.isArray(r) && on[r[0]] === 1 && Array.isArray(r[7])) out[r[0]] = r[7].slice(0, 5).map((w) => String(w).slice(0, 60)).join(", ");
    return out;
  }
  /** {sku: recent high} of cards whose market is 10 to 20% under it. Only words in the e-mail after an automatic run: an odd one is left out, never a stop. */
  function puSoft(o, on) {
    const out = {};
    if (o && typeof o === "object" && !Array.isArray(o)) for (const k of Object.keys(o)) if (on[k] === 1 && typeof o[k] === "number" && o[k] > 0 && o[k] <= 50000) out[k] = o[k];
    return out;
  }
  /**
   * Which of the curve's steps go, each checked against Live as read now, whatever the list says: the card in stock at the price
   * the step was worked out from, no cut over 15%, nothing over 1.3x or far under market, a raise over 15% only while his own
   * price is the lowest Direct price. A card with a reviewed price, or one whose price was put back (back: {sku: 1}), stays out.
   * ask: the steps on dear cards (marked in the list, or market over PU_CURVE.tick on Live now, whatever the list says): they pass the
   * same checks and go only when he ticks them (puCurvePick), never by themselves.
   * -> { send, ask, skip: [[item, why]], stop: "" | why nothing goes, quiet: true when the stop needs no one }
   */
  function puCurvePlan(rows, curve, reviewed, now, back) {
    const by = {}, send = [], ask = [], skip = [], rv = reviewed || {}, bk = back || {}, has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
    let before = 0;
    for (const r of rows) { by[String(r[0]).trim()] = r; const p = num(r[14]), q = num(r[12]) || 0; if (p > 0 && q > 0) before += p * q; }
    const out = (stop, quiet) => ({ send: stop ? [] : send, ask: stop ? [] : ask, skip, before, stop: stop || "", quiet: !!quiet });
    if (now - Date.parse(curve.at) > PU_CURVE.staleMs) return out("the curve's list is over a day old (keep Chrome open so CardComp can read your prices)");
    if (curve.why) return out(curve.why + ": it looks incomplete, so nothing goes until the next read agrees");
    for (const c of curve.rows) {
      const r = by[c.sku];
      if (!r) { skip.push([{ sku: c.sku, name: "card " + c.sku, cur: c.was, nw: c.p }, "not on Live now"]); continue; }
      const cur = num(r[14]), market = num(r[8]), dl = num(r[9]), qty = num(r[12]) || 0;
      const it = { sku: c.sku, line: r[1], name: r[3], set: r[2], num: r[5], cond: r[7], market, dl, qty, cur, nw: c.p, age: c.age, hold: "",
        diff: r2(c.p - (cur || 0)), usd: r2((c.p - (cur || 0)) * qty), dir: c.p > cur ? "up" : "down" };
      const why = !(qty > 0) ? "sold out" : String(r[15] || "").trim() ? "photo listing" : has(rv, c.sku) ? "reviewed price" : has(bk, c.sku) ? "you put its price back"
        : priceKey(cur) !== priceKey(c.was) ? "its price changed since" : !(market > 0) ? "no market price now"
        : priceKey(cur) === priceKey(c.p) ? "already there" : it.dir === "up" && c.p > PU_CURVE.maxPrice ? "over $" + PU_CURVE.maxPrice
        : it.dir === "down" && c.p < market * c.floor - 0.011 ? "too far under market"   // a raise on its way back up to the floor may still be under it
         : it.dir === "down" && c.p < cur * (1 - PU_CURVE.cut) ? "cut over 15%"
        : it.dir === "up" && c.p > market * PU_CURVE.over ? "too far over market"
        : it.dir === "up" && c.p > cur * (1 + PU_CURVE.up) + 0.011 && !(dl > 0 && Math.abs(dl - cur) < 0.005) ? "raise over 15% without the lowest Direct price" : "";
      if (why) skip.push([it, why]); else (c.ask || Math.max(market, cur) > PU_CURVE.tick ? ask : send).push(it);
    }
    if (!send.length && !ask.length) return out("no steps due", true);
    return out(puTooMuch(send, before));
  }
  /** Why these steps are more than the curve may take off the listed value in a day, or "". */
  function puTooMuch(send, before) {
    const down = send.reduce((t, i) => t + (i.dir === "down" ? -i.usd : 0), 0);
    return before > 0 && down > before * PU_AUTO.value ? "today's steps take $" + Math.round(down).toLocaleString("en-US") + " (" + Math.round(down / before * 100) + "%) off your listed value, more than the curve may in a day (" + Math.round(PU_AUTO.value * 100) + "%)" : "";
  }
  /**
   * What may go with no one looking (Derek, 2026-12-31: "make sure that we don't accidentally do something that causes something to sell
   * for a stupid low price"). seen: the mark of the percentages he last pressed Send with. week: what rounds by themselves took off in 7 days.
   * Drops under PU_CURVE.young days with no Direct price stay out: the Pricing page leaves those unticked for him too.
   * -> { send, left, down, stop }
   */
  function puCurveAlone(cv, plan, seen, week) {
    const mild = (i) => i.dir === "down" && !(i.dl > 0) && i.age < PU_CURVE.young, send = cv.send.filter((i) => !mild(i));
    const down = r2(send.reduce((t, i) => t + (i.dir === "down" ? -i.usd : 0), 0)), pc = (x) => Math.round(x * 1000) / 10 + "%";
    const stop = !plan || plan !== seen ? "your price percentages changed since you last pressed Send here, so look this list over and press Send once"
      : down > cv.before * PU_CURVE.auto ? "today's steps take $" + Math.round(down).toLocaleString("en-US") + " off your listed value, more than " + pc(PU_CURVE.auto) + " in a day: look them over and press Send yourself"
      : week + down > cv.before * PU_CURVE.week ? "rounds by themselves have taken over " + pc(PU_CURVE.week) + " off your listed value in 7 days with this one: look the steps over and press Send yourself" : "";
    return { send, left: cv.send.length - send.length, down, stop };
  }
  /**
   * What an automatic run did, for the e-mail the Sales Tracker sends him (Derek, 2026-12-31: "the most important high-level information, as well as
   * flags for things that might be a little bit of a risky change"). Words and numbers only: it decides nothing.
   * o: { kind: "curve" | "full", res, why, mid: it stopped after it had begun to send, before: listed value, items: what was to go, sent: [[sku, old, new]]
   * that went, wait: cards left for him, soft }. -> { at, kind, state, why, mid, n, up, upUsd, down, downUsd, value, wait, risky, cards: [[name, cond, old, new, market, copies, flags]] }
   */
  function puRunMail(o, now) {
    const by = {}; (o.items || []).forEach((i) => { by[i.sku] = i; });
    const soft = o.soft || {}, all = (o.sent || []).map(([sku, was, nw]) => {
      const i = by[sku] || { name: "card " + sku }, q = i.qty > 0 ? i.qty : 1, m = i.market > 0 ? i.market : 0, cut = was > nw ? (was - nw) / was : 0, fl = [];
      // a cut that still leaves the price 5%+ over market can't sell too low: only the ones that end near or under market are pointed at
      const near = !m || nw <= m * 1.05, drop = (was - nw) * q;
      if (cut && !m) fl.push("no market price to check against");
      if (near && cut >= 0.1 && drop >= 0.75) fl.push("cut " + Math.round(cut * 100) + "%");
      if (near && cut && drop >= 10) fl.push("$" + Math.round((was - nw) * q) + " off in all");
      if (m && nw < m * 0.975 && (m - nw) * q >= 0.75) fl.push(Math.round((1 - nw / m) * 100) + "% under market");
      if (cut && Object.prototype.hasOwnProperty.call(soft, sku) && m && m < soft[sku]) fl.push("its market fell " + Math.round((1 - m / soft[sku]) * 100) + "% lately");
      if (((nw > 4.995 && nw < 5.195) || (nw > 49.995 && nw < 51.995)) && !(i.dl > 0 && Math.max(nw, was) <= i.dl + 0.005) && !(i.dl > 0 && Math.abs(i.dl - was) < 0.005)) fl.push("just over a fee step");
      return { usd: r2((nw - was) * q), row: [(i.name || "") + (i.num && !String(i.name).includes(i.num) ? " " + i.num : ""), i.cond || "", was, nw, m, q, fl] };
    });
    const sum = (a) => r2(a.reduce((t, x) => t + x.usd, 0)), up = all.filter((x) => x.usd > 0), down = all.filter((x) => x.usd < 0), risky = all.filter((x) => x.row[6].length);
    // the flagged ones first, most dollars first; then the biggest of the rest, so a quiet day still shows what moved
    const big = (a) => a.slice().sort((x, y) => Math.abs(y.usd) - Math.abs(x.usd)), cards = big(risky).slice(0, 12).concat(big(all.filter((x) => !x.row[6].length)).slice(0, 5));
    return { at: new Date(now).toISOString(), kind: o.kind === "full" ? "full" : "curve", state: /^sent/.test(o.res) ? "sent" : /^nothing/.test(o.res) ? "nothing" : "stopped", why: String(o.why || "").slice(0, 300), mid: o.mid === true,
      n: all.length, up: up.length, upUsd: sum(up), down: down.length, downUsd: sum(down), value: Math.round(o.before || 0), wait: o.wait || 0, risky: risky.length, cards: cards.map((x) => x.row) };
  }
  /** What Send takes: the everyday steps plus the dear cards he ticked (tick: {sku: true}). -> { send, stop } */
  function puCurvePick(cv, tick) {
    const t = tick || {}, send = cv.send.concat((cv.ask || []).filter((i) => Object.prototype.hasOwnProperty.call(t, i.sku) && t[i.sku] === true));
    return { send, stop: puTooMuch(send, cv.before) };
  }

  /**
   * The list the Pricing page handed over (Derek, 2026-12-28: "accumulate changes and then create the price update").
   * plan: { v:1, id, at, kind: "save" | "back", rows: [[sku, price it was worked out from, new price, market then, floor share, 1 = ticked one by one]], over: $ a card needs that tick from }.
   * Every card is checked against Live as read now, whatever the page said. took: what its sends took off the listed value in the
   * last 7 days, in $. recent: {sku: 1} moved in the last 6 days. A put back ("back") may raise a price as far as it was.
   * -> { send, skip: [[item, why]], stop: "" | why nothing goes, before, down }
   */
  const PU_CON = { fresh: 30 * 60e3, cut: 0.15, up: 0.15, over: 1.3, under: 0.89, drift: 0.1, value: 0.08, week: 0.08, cards: 0.4, spare: 30 * 864e5 };
  function puConsolePlan(rows, plan, reviewed, now, took, recent) {
    const by = {}, send = [], skip = [], rv = reviewed || {}, has = (o, k) => Object.prototype.hasOwnProperty.call(o, k), seen = {};
    const okP = (p) => typeof p === "number" && p > 0 && p <= PU_APPLY.maxPrice && Math.abs(p * 100 - Math.round(p * 100)) < 1e-6;
    let before = 0, live = 0;
    for (const r of rows) { by[String(r[0]).trim()] = r; const p = num(r[14]), q = num(r[12]) || 0; if (p > 0 && q > 0) { before += p * q; live++; } }
    const out = (stop) => ({ send: stop ? [] : send, skip, before, stop: stop || "", down: r2(send.reduce((t, i) => t + (i.dir === "down" ? -i.usd : 0), 0)) });
    if (!plan || plan.v !== 1 || !Array.isArray(plan.rows) || !plan.rows.length || plan.rows.length > PU_APPLY.maxRows || !/^(save|back)$/.test(plan.kind) || !(plan.at > 0))
      return out("the list from the Pricing page can't be read: make it again there");
    if (now - plan.at > PU_CON.fresh || plan.at > now + 60e3) return out("this list is over 30 minutes old: make it again on the Pricing page");
    const back = plan.kind === "back";
    for (const c of plan.rows) {
      const sku = Array.isArray(c) ? String(c[0]) : "";
      if (!/^\d{1,12}$/.test(sku) || seen[sku] || !okP(c[1]) || !okP(c[2]) || !(c[3] > 0) || !(c[4] >= PU_CON.under && c[4] <= 1)) return out("the list from the Pricing page has a row that can't be right");
      seen[sku] = 1;
    }
    for (const c of plan.rows) {
      const sku = String(c[0]), r = by[sku];
      if (!r) { skip.push([{ sku, name: "card " + sku, cur: c[1], nw: c[2] }, "not on Live now"]); continue; }
      const cur = num(r[14]), market = num(r[8]), dl = num(r[9]), qty = num(r[12]) || 0, nw = c[2];
      const it = { sku, line: r[1], name: r[3], set: r[2], num: r[5], cond: r[7], market, dl, qty, cur, nw, hold: "", diff: r2(nw - (cur || 0)), usd: r2((nw - (cur || 0)) * qty), dir: nw > cur ? "up" : "down" };
      const why = !(qty > 0) ? "sold out" : String(r[15] || "").trim() ? "photo listing" : priceKey(cur) === priceKey(nw) ? "already there" : priceKey(cur) !== priceKey(c[1]) ? "its price changed since"
        : has(rv, sku) ? "reviewed price" : !(market > 0) ? "no market price now" : Math.abs(market / c[3] - 1) >= PU_CON.drift ? "its market moved 10% or more since"
        : it.dir === "down" && nw < cur * (1 - PU_CON.cut) - 0.004 ? "cut over 15%" : it.dir === "down" && nw < market * c[4] - 0.011 ? "under your floor now"
        : back ? "" : has(recent || {}, sku) ? "changed less than 6 days ago" : !(plan.over > 0) || (Math.max(market, cur) > plan.over && c[5] !== 1) ? "went over your one-by-one limit, tick it on the Pricing page"
        : it.dir === "up" && nw > cur * (1 + PU_CON.up) + 0.011 ? "raise over 15%" : it.dir === "up" && nw > market * PU_CON.over + 0.011 ? "too far over market" : "";
      if (why) skip.push([it, why]); else send.push(it);
    }
    if (!send.length) return out("none of these cards can change now");
    const down = send.reduce((t, i) => t + (i.dir === "down" ? -i.usd : 0), 0), pc = (x) => Math.round(x / before * 100) + "%", big = (x) => "$" + Math.round(x).toLocaleString("en-US");
    if (down > before * PU_CON.value) return out("this takes " + big(down) + " (" + pc(down) + ") off your listed value, more than one update may (" + Math.round(PU_CON.value * 100) + "%)");
    if (down + (took > 0 ? took : 0) > before * PU_CON.week && down > 0) return out("with the last 7 days this takes " + big(down + took) + " (" + pc(down + took) + ") off your listed value, more than a week may (" + Math.round(PU_CON.week * 100) + "%)");
    if (live >= 200 && send.filter((i) => i.dir === "down").length > live * PU_CON.cards) return out("more than " + Math.round(PU_CON.cards * 100) + "% of your cards would go down in one update");
    return out("");
  }

  /** Why the reviewed proposal can't be applied, or "". */
  function puApplyBlock(L, items, plan, now) {
    const b = puBlock(L && L.resp, items);
    if (b) return b;
    if (!L || now - new Date(L.at).getTime() > PU_APPLY.staleMs) return "this price update is over 2 hours old: run Read Live and price it again";
    if (plan.blocked.length) return plan.blocked.length + " change(s) have a price that can't be right (none, $0 or over $" + PU_APPLY.maxPrice.toLocaleString("en-US") + ")";
    if (!plan.send.length) return "nothing to change";
    if (plan.send.length > PU_APPLY.maxRows) return plan.send.length + " changes is more than one run takes (" + PU_APPLY.maxRows + ")";
    // circuit breaker: a wrong Pricing tab setting (a markup typed 0.5) would move thousands of cards each under the big-move
    // line. Derek's real round, 2026-12-19: 1,516 of 10,341 cards down (15%).
    const before = items.reduce((t, i) => t + (i.cur > 0 && i.qty > 0 ? i.cur * i.qty : 0), 0);
    const downUsd = plan.send.reduce((t, i) => t + (i.dir === "down" ? -i.usd : 0), 0);
    const downN = plan.send.filter((i) => i.dir === "down").length;
    if (before > 0 && downUsd > before * PU_BREAK.value) return "these changes take $" + Math.round(downUsd).toLocaleString("en-US") + " (" + Math.round(downUsd / before * 100) + "%) off your listed value in one run, more than " + Math.round(PU_BREAK.value * 100) + "%: look at the Pricing tab's settings first";
    if (items.length >= 200 && downN > items.length * PU_BREAK.cards) return downN.toLocaleString("en-US") + " of " + items.length.toLocaleString("en-US") + " cards go down in one run, more than " + Math.round(PU_BREAK.cards * 100) + "%: look at the Pricing tab's settings first";
    return "";
  }

  /**
   * A round with no one looking (Derek, 2026-12-22: "autonomously make that update without my intervention but if there's any
   * risk tag me in"). Never more than a round on the page would send with nothing ticked and nothing typed: the sheet's own
   * price for cards that are not held, not reviewed, not photo or custom listings. On top of that, cuts a person would want
   * to see wait for one (first guesses, tighter than the page's): a card in stock cut 15%+ and $1+, or cut to 10%+ under
   * TCGplayer's market. The circuit breaker is half the page's. Anything that stops the page stops this too.
   * -> { send, wait: [[item, why]], stop: "" | why nothing was sent, quiet: true when the stop needs no one }
   */
  const PU_AUTO = { cutPct: 0.15, cutUsd: 1, underMkt: 0.9, underUsd: 0.5, value: 0.04, cards: 0.2, gapMs: 20 * 3600e3, week: 0.08, gone: 0.5 };
  function puAutoPlan(L, items, reviewed, now) {
    const plan = puPlan(items, {}, {}, reviewed || {});
    const wait = plan.held.map((i) => [i, i.hold]), send = [];
    for (const it of plan.send) {
      const drop = it.dir === "down" ? r2(it.cur - it.nw) : 0, cut = it.qty > 0 ? drop : 0, n = Math.max(1, it.qty || 0);
      if (it.mine || it.hold) { wait.push([it, it.hold || "your price"]); continue; }   // can't happen with nothing ticked or typed
      if (cut >= PU_AUTO.cutUsd && cut >= it.cur * PU_AUTO.cutPct) { wait.push([it, "cut of " + Math.round(cut / it.cur * 100) + "%"]); continue; }
      if (!(it.qty > 0) && drop >= PU_AUTO.cutUsd && drop >= it.cur * PU_AUTO.gone) { wait.push([it, "cut of " + Math.round(drop / it.cur * 100) + "% (sold out)"]); continue; }
      if (cut * n >= PU_AUTO.underUsd && it.market > 0 && it.nw < it.market * PU_AUTO.underMkt) { wait.push([it, "new price is " + Math.round((1 - it.nw / it.market) * 100) + "% under market"]); continue; }
      send.push(it);
    }
    const out = (stop, quiet) => ({ send: stop ? [] : send, wait, stop: stop || "", quiet: !!quiet, plan });
    const block = puApplyBlock(L, items, Object.assign({}, plan, { send }), now);
    if (block === "nothing to change") return out(block, true);
    if (block) return out(block);
    const before = items.reduce((t, i) => t + (i.cur > 0 && i.qty > 0 ? i.cur * i.qty : 0), 0);
    const downUsd = send.reduce((t, i) => t + (i.dir === "down" ? -i.usd : 0), 0), downN = send.filter((i) => i.dir === "down").length;
    if (before > 0 && downUsd > before * PU_AUTO.value) return out("these changes take $" + Math.round(downUsd).toLocaleString("en-US") + " (" + Math.round(downUsd / before * 100) + "%) off your listed value, more than a round by itself may (" + Math.round(PU_AUTO.value * 100) + "%)");
    if (items.length >= 200 && downN > items.length * PU_AUTO.cards) return out(downN.toLocaleString("en-US") + " of " + items.length.toLocaleString("en-US") + " cards go down, more than a round by itself may (" + Math.round(PU_AUTO.cards * 100) + "%)");
    return out("");
  }

  /** A file of only the rows in prices {sku: price}: export rows and order, Add to Quantity 0, the price replaced. */
  function puSubsetCSV(rows, prices) {
    const q = (v) => (/[",\r\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v);
    const out = [PU_HEAD.map(q).join(",")];
    for (const r of rows) {
      const sku = String(r[0]).trim();
      if (!Object.prototype.hasOwnProperty.call(prices, sku)) continue;
      const c = r.slice(); c[13] = "0"; c[14] = Number(prices[sku]).toFixed(2);
      out.push(c.map((v) => q(String(v))).join(","));
    }
    return out.join("\r\n") + "\r\n";
  }

  /** Live right before applying: keep a change only while Live still shows the price it was worked out from. */
  function puRecheck(liveRows, send, field) {
    const now = {}; for (const r of liveRows) now[String(r[0]).trim()] = r[14];
    const keep = [], changed = [];
    for (const it of send) {
      const was = field ? it[field] : it.cur, live = now[it.sku];
      if (live == null) changed.push({ it, live: null });
      else if (priceKey(live) !== priceKey(was)) changed.push({ it, live: num(live) });
      else keep.push(it);
    }
    return { keep, changed };
  }

  /** Staged must be empty before a run (Move to Live would take anything else in it live too). */
  function puStagedRows(text) {
    const all = puCSV(text);
    if (!all.length) return { why: "the Staged export was empty (not even a header)" };
    const head = all[0].map((h) => String(h).trim());
    if (head[0] !== "TCGplayer Id" || head.indexOf("TCG Marketplace Price") < 0)
      return { why: /<html|<!doctype/i.test(String(text).slice(0, 500)) ? "signed out of the Seller Portal (got a web page)" : "the Staged export isn't one" };
    const pi = head.indexOf("TCG Marketplace Price");
    const rows = all.slice(1).filter((r) => r.some((c) => String(c).trim() !== "")).map((r) => [String(r[0]).trim(), r[pi]]);
    return { rows };
  }

  /** What TCGplayer's own converter made of the file must be exactly the prices reviewed: same cards, same prices, valid. */
  function puCheckConverted(list, expect) {
    const p = [], seen = {}, want = Object.keys(expect);
    if (!Array.isArray(list)) return ["TCGplayer's converter gave nothing back"];
    if (list.length !== want.length) p.push("TCGplayer read " + list.length + " row(s), the file has " + want.length);
    for (const x of list) {
      const id = String(x && x.ProductConditionId != null ? x.ProductConditionId : "").trim();
      if (!Object.prototype.hasOwnProperty.call(expect, id)) { p.push("TCGplayer read a card that isn't in the update (" + id + ")"); continue; }
      if (seen[id]) p.push("card " + id + " twice"); seen[id] = 1;
      if (priceKey(x.MyPrice) !== priceKey(expect[id])) p.push("card " + id + ": TCGplayer read $" + x.MyPrice + ", the update says $" + Number(expect[id]).toFixed(2));
      if (x.isPriceValid !== true && x.isPriceValid !== "true") p.push("card " + id + ": TCGplayer says the price isn't valid");
      if ((num(x.AddToQuantity) || 0) !== 0) p.push("card " + id + ": would add quantity");
    }
    for (const id of want) if (!seen[id]) p.push("card " + id + " missing from what TCGplayer read");
    return p.slice(0, 12).concat(p.length > 12 ? ["… and " + (p.length - 12) + " more"] : []);
  }

  /** After staging: Staged must hold exactly the reviewed cards at the reviewed prices, nothing else. */
  function puStagedMatch(text, expect) {
    const st = puStagedRows(text);
    if (st.why) return [st.why];
    const p = [], seen = {};
    for (const [id, price] of st.rows) {
      if (!Object.prototype.hasOwnProperty.call(expect, id)) { p.push("Staged holds a card that isn't in the update (" + id + ")"); continue; }
      if (seen[id]) { p.push("card " + id + " is staged twice"); continue; }
      seen[id] = 1;
      if (priceKey(price) !== priceKey(expect[id])) p.push("card " + id + " is staged at $" + price + ", the update says $" + Number(expect[id]).toFixed(2));
    }
    const miss = Object.keys(expect).filter((id) => !seen[id]);
    if (miss.length) p.push(miss.length + " card(s) of the update are not in Staged");
    return p.slice(0, 12).concat(p.length > 12 ? ["… and " + (p.length - 12) + " more"] : []);
  }

  /** After Move to Live: which cards show the new price, which don't. */
  function puVerifyLive(liveRows, expect) {
    const now = {}; for (const r of liveRows) now[String(r[0]).trim()] = r[14];
    const off = [];
    let ok = 0;
    for (const id of Object.keys(expect)) { if (priceKey(now[id]) === priceKey(expect[id])) ok++; else off.push({ sku: id, want: expect[id], live: num(now[id]) }); }
    return { ok, off };
  }

  const api = { PU_CON, puConsolePlan, PU_CURVE, PU_LIST, puListAt, puListIn, puListSame, puCurve, puCurvePlan, puCurveAlone, puRunMail, puCurvePick, puApproved, puReviewed, puMineCheck, PU_HEAD, PU_URL_RX, PU_KEY_RX, PU_BIG, PU_APPLY, PU_BREAK, PU_AUTO, puAutoPlan, puCSV, puExport, puJoin, puSummary, puFilter, puBlock, puUploadCSV,
    puPlan, puApplyBlock, puSubsetCSV, puRecheck, puStagedRows, puCheckConverted, puStagedMatch, puVerifyLive };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else Object.assign(root, api);
})(this);
