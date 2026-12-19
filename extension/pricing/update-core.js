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
    const pick = { all: () => true, up: (i) => i.dir === "up", down: (i) => i.dir === "down", big: (i) => i.big,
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

  const api = { PU_HEAD, PU_URL_RX, PU_KEY_RX, PU_BIG, puCSV, puExport, puJoin, puSummary, puFilter, puBlock, puUploadCSV };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else Object.assign(root, api);
})(this);
