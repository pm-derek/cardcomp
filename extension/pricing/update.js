// Price update page (phase 1: propose only). Runs in the extension page itself, not the background worker: a Pull Sheet run
// can take minutes and a page keeps waiting where a worker may be stopped. Two reads, no writes to TCGplayer:
//  1. the Live pricing export, with your Seller Portal login (the same download as the 3-hourly price check)
//  2. your Pull Sheet's web app (deployed "Only myself", plus the key), which prices it and answers per card.
// Shown with textContent only. The upload file is built here from the export and the sheet's prices.
// Phase 2 (below, "Apply to TCGplayer") writes: only from its buttons here, after a countdown, through update-tcg.js.
(() => {
  const EXPORT_URL = "https://store.tcgplayer.com/Admin/Pricing/DownloadMyExportCSV?type=Pricing";
  const STALE_MS = 2 * 3600e3;
  const ROWS_SHOWN = 400;
  const $ = (id) => document.getElementById(id);
  const get = (k) => new Promise((res) => chrome.storage.local.get(k, (x) => res(x || {})));
  const set = (o) => new Promise((res) => chrome.storage.local.set(o, res));
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const usd = (v) => v == null ? "–" : (v < 0 ? "-$" : "$") + Math.abs(v).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const sgn = (v) => v == null ? "–" : (v > 0 ? "+" : v < 0 ? "-" : "") + "$" + Math.abs(v).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const usd0 = (v) => (v < 0 ? "-$" : "$") + Math.round(Math.abs(v)).toLocaleString("en-US");
  const when = (iso) => new Date(iso).toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  let S = { filter: "changes", last: null, tick: {}, mine: {}, open: {}, busy: false };
  // your calls on held cards and your prices, kept with the price update they belong to (lost on the next Read Live)
  const pickSave = () => { try { if (S.last) localStorage.setItem("puPick", JSON.stringify({ at: S.last.at, tick: S.tick, mine: S.mine })); } catch (_) { /* shown until the tab closes */ } };
  const pickLoad = () => {
    S.tick = {}; S.mine = {}; S.open = {};
    try { const k = JSON.parse(localStorage.getItem("puPick") || "null"); if (k && S.last && k.at === S.last.at) { S.tick = k.tick || {}; S.mine = k.mine || {}; } } catch (_) { /* none */ }
  };
  /** {sku: price} of your prices that count: valid, and confirmed when far from market. */
  function mineMap(items) {
    const by = {}, out = {}; items.forEach((i) => { by[i.sku] = i; });
    for (const sku of Object.keys(S.mine)) {
      const it = by[sku], m = S.mine[sku]; if (!it || !m) continue;
      const c = puMineCheck(it, m.t); if (c.p != null && (!c.far || m.sure)) out[sku] = c.p;
    }
    return out;
  }

  // "?" buttons: a tap (or Enter) opens the explanation under the step's title; the hover title says what it is
  document.querySelectorAll("button.q").forEach((b) => {
    b.setAttribute("aria-expanded", "false");
    b.onclick = () => { const h = $(b.dataset.help), on = h.hidden; h.hidden = !on; b.setAttribute("aria-expanded", String(on)); };
  });

  async function sheet(cfg, body) {
    let r;
    try {
      r = await fetch(cfg.puUrl, { method: "POST", credentials: "include", redirect: "follow", cache: "no-store",
        headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify(Object.assign({ key: cfg.puKey }, body)) });
    } catch (e) { return { ok: false, why: "couldn't reach the Pull Sheet (" + e.message + ")" }; }
    const t = await r.text();
    try { return JSON.parse(t); } catch (_) {
      return { ok: false, why: "Google answered with a page, not the Pull Sheet (HTTP " + r.status + "). Usually: signed out of Google in this Chrome, " +
        "signed in with several Google accounts (sign out of the others, or use a Chrome profile with only this one), or the web app isn't deployed as \"Only myself\" yet." };
    }
  }

  async function showSetup(msg) {
    const c = await get(["puUrl"]);
    $("setup").hidden = false; $("review").hidden = true;
    $("url").value = c.puUrl || ""; $("key").value = "";
    $("setst").textContent = msg || "";
  }

  $("save").onclick = async () => {
    const url = $("url").value.trim(), key = $("key").value.trim();
    if (!PU_URL_RX.test(url)) { $("setst").textContent = "That isn't a web app address (https://script.google.com/macros/s/.../exec)."; return; }
    if (!PU_KEY_RX.test(key)) { $("setst").textContent = "Paste the key exactly as the Pull Sheet shows it."; return; }
    $("save").disabled = true; $("setst").textContent = "Testing…";
    const r = await sheet({ puUrl: url, puKey: key }, { op: "ping" });
    $("save").disabled = false;
    if (!r.ok) { $("setst").textContent = "Didn't work: " + r.why; return; }
    await set({ puUrl: url, puKey: key });
    $("setst").textContent = "Connected to " + r.sheet + ".";
    load();
  };
  $("reconnect").onclick = (e) => { e.preventDefault(); showSetup(); };

  $("run").onclick = async () => {
    const cfg = await get(["puUrl", "puKey"]);
    $("run").disabled = true; $("csv").disabled = true;
    const say = (t) => { $("status").textContent = t; };
    try {
      say("Reading your Live export…");
      const tRead = Date.now();
      let text;
      try {
        const r = await fetch(EXPORT_URL, { credentials: "include", cache: "no-store" });
        if (!r.ok) throw new Error("HTTP " + r.status);
        text = await r.text();
      } catch (e) { say("Couldn't read the Live export: " + e.message + "."); return; }
      const ex = puExport(text);
      if (ex.why) { say("Couldn't use the export: " + ex.why + "."); return; }
      say("Pricing " + ex.rows.length.toLocaleString("en-US") + " cards in your Pull Sheet (a minute or two; keep this tab open)…");
      const t0 = Date.now();
      const resp = await sheet(cfg, { op: "propose", csv: text });
      if (!resp.ok) { say("The Pull Sheet didn't price it: " + resp.why); return; }
      // the age check runs on this computer's clock, never on a time the sheet's answer carries
      // where the time went (shown under the tiles): reading Live, the whole Pull Sheet call, and the sheet's own count of it
      const took = { read: Math.round((t0 - tRead) / 1000), sheet: Math.round((Date.now() - t0) / 1000), own: Number(resp.secs) || 0 };
      S.last = { at: new Date().toISOString(), text, resp, took }; S.tick = {}; S.mine = {}; S.open = {}; S.filter = "";
      try { localStorage.setItem("puLast", JSON.stringify(S.last)); } catch (_) { /* too big to keep: shown until the tab closes */ }
      pickSave();
      say("Done in " + Math.round((Date.now() - t0) / 1000) + " s.");
      paint();
    } finally { $("run").disabled = false; }
  };

  $("csv").onclick = () => {
    const L = S.last; if (!L) return;
    const ex = puExport(L.text), items = puJoin(ex.rows, L.resp);
    if (puBlock(L.resp, items)) return;
    const csv = puUploadCSV(ex.rows, items); if (!csv) return;
    const d = new Date(L.at), p = (x) => ("0" + x).slice(-2);
    const a = el("a"); a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    a.download = "Price update " + p(d.getMonth() + 1) + "-" + p(d.getDate()) + " " + p(d.getHours()) + p(d.getMinutes()) + ".csv";
    document.body.append(a); a.click(); a.remove();
  };

  /**
   * The choice under a card: held cards get Keep / Sheet $x / My price; any other change only My price (with "sheet's price"
   * to undo it). Your price is checked as you type: far from market (over 2x or under half) needs a tick before it counts.
   */
  function pickRow(it, held) {
    const box = el("div", "pick"), name = "pk" + it.sku, m = S.mine[it.sku];
    const cur = m ? "mine" : S.tick[it.sku] ? "sheet" : held ? "keep" : "sheet";
    const opt = (v, text) => {
      const lab = el("label", v === cur ? "on" : ""), r = el("input"); r.type = "radio"; r.name = name; r.value = v; r.checked = v === cur;
      r.onchange = () => {
        delete S.tick[it.sku];
        if (v === "sheet") { if (held) S.tick[it.sku] = 1; delete S.mine[it.sku]; delete S.open[it.sku]; }
        else if (v === "keep") delete S.mine[it.sku];
        else if (!S.mine[it.sku]) S.mine[it.sku] = { t: "" };
        pickSave(); paint();
        if (v === "mine") { const inp = document.querySelector('input.mine[data-sku="' + CSS.escape(it.sku) + '"]'); if (inp) inp.focus(); }
      };
      lab.append(r, document.createTextNode(text)); box.append(lab);
    };
    if (held) opt("keep", "Keep " + usd(it.cur));
    opt("sheet", (held ? "Sheet " : "Sheet's price ") + usd(it.nw));
    opt("mine", "My price");
    if (m) {
      const inp = el("input", "mine"); inp.type = "text"; inp.inputMode = "decimal"; inp.placeholder = "$"; inp.value = m.t || ""; inp.dataset.sku = it.sku;
      inp.setAttribute("aria-label", "Your price for " + it.name);
      const msg = el("span", "msg");
      const show = () => {
        msg.replaceChildren();
        const ck = puMineCheck(it, inp.value);
        if (!String(inp.value).trim()) { msg.append(el("span", "dim", held ? "not set: keeps " + usd(it.cur) : "not set: sheet's price")); return; }
        if (ck.why) { msg.append(el("span", "err", ck.why)); return; }
        if (Math.abs(ck.p - it.cur) < 0.005) { msg.append(el("span", "dim", "same as now: kept")); return; }
        if (ck.far) {
          const lab = el("label", "warn"), cb = el("input"); cb.type = "checkbox"; cb.checked = !!S.mine[it.sku].sure;
          cb.onchange = () => { S.mine[it.sku].sure = cb.checked; pickSave(); paintApply(); tr0(); };
          lab.append(cb, document.createTextNode(" " + Math.round(ck.p / ck.ref * 100) + "% of " + (ck.refIs === "market" ? "market " : "today's price ") + usd(ck.ref) + ": yes, " + usd(ck.p)));
          msg.append(lab);
        } else msg.append(el("span", "dim", Math.round(ck.p / (ck.ref || ck.p) * 100) + "% of " + (ck.refIs === "market" ? "market" : "now")));
      };
      const tr0 = () => { const tr = box.closest("tr"); if (tr) tr.className = Object.prototype.hasOwnProperty.call(mineMap([it]), it.sku) ? "decided" : ""; };
      inp.oninput = () => { S.mine[it.sku] = { t: inp.value, sure: false }; pickSave(); show(); paintApply(); tr0(); };
      inp.onchange = () => paint();   // on leaving the box: New / Change columns follow
      show(); box.append(inp, msg);
    }
    return box;
  }

  function paint() {
    const L = S.last, tiles = $("tiles"), tb = $("rows");
    tiles.replaceChildren(); tb.replaceChildren(); $("chips").replaceChildren(); $("stop").hidden = true; $("more").textContent = "";
    if (!L) { $("note").textContent = "No price update yet. Sign in to the Seller Portal in this Chrome, then press Read Live and price it."; $("csv").disabled = true; return; }
    const ex = puExport(L.text);
    if (ex.why) { $("note").textContent = "The saved export can't be read: " + ex.why + ". Run it again."; return; }
    const items = puJoin(ex.rows, L.resp), s = puSummary(items), block = puBlock(L.resp, items);
    const tile = (k, v, sub, cls) => { const t = el("div", "tile"); t.append(el("div", "k", k), el("div", "v " + (cls || ""), v)); if (sub) t.append(el("div", "s", sub)); tiles.append(t); };
    tile("Going up", String(s.up), sgn(s.upUsd) + " across copies", "up");
    tile("Going down", String(s.down), sgn(s.downUsd) + " across copies", "down");
    tile("Unchanged", String(s.same));
    tile("Listed value", usd0(s.after), "now " + usd0(s.before));
    tile("Changes with a Direct Low", String(s.direct));
    tile("Big moves", String(s.big), "25%+ and $1+, or $5+");
    if (L.resp.stop) {
      const b = $("stop"); b.hidden = false; b.replaceChildren(el("b", null, "The Pull Sheet would not build this upload. "), el("span", null, (L.resp.stop.lines || []).join(" ")));
      const ul = el("ul"); (L.resp.stop.list || []).slice(0, 12).forEach((x) => ul.append(el("li", "dim", x)));
      if ((L.resp.stop.count || 0) > 12) ul.append(el("li", "dim", "… and " + (L.resp.stop.count - 12) + " more"));
      b.append(ul);
    } else if (block) { const b = $("stop"); b.hidden = false; b.replaceChildren(el("b", null, "No upload file: "), el("span", null, block + ".")); }
    $("csv").disabled = !!block;
    const age = Date.now() - new Date(L.at).getTime();
    const bits = ["Priced " + when(L.at) + " by " + (L.resp.sheet || "your Pull Sheet") + ", " + s.cards.toLocaleString("en-US") + " cards in the export (" + s.listed.toLocaleString("en-US") + " in stock)."];
    if (L.took) bits.push("Took " + (L.took.read + L.took.sheet) + " s: " + L.took.read + " s reading Live, " + L.took.sheet + " s in the Pull Sheet" + (L.took.own ? " (" + L.took.own + " s of it pricing)" : "") + ".");
    if (age > STALE_MS) bits.push("This is " + Math.round(age / 3600e3) + " h old: prices and Direct Lows move, so run it again before uploading.");
    if ((L.resp.bigDrops || []).length) bits.push((L.resp.bigDrops.length) + " price(s) drop by more than half: look at them before uploading (Big moves).");
    bits.push("Your Pull Sheet now holds this export in Calculate!: Build upload there gives these same prices and writes the Price Log.");
    $("note").textContent = bits.join(" ");
    $("note").className = "note" + (age > STALE_MS ? " warn" : "");
    const heldAll = puFilter(items, "held"), mm = mineMap(items);
    const decided = (it) => !!S.tick[it.sku] || Object.prototype.hasOwnProperty.call(mm, it.sku);
    const open = heldAll.filter((i) => !decided(i)).length;
    if (!S.filter) S.filter = heldAll.length ? "held" : "changes";
    const needs = $("needs"); needs.replaceChildren(); needs.hidden = !heldAll.length || !!block;
    if (heldAll.length) {
      needs.append(el("span", null, open ? (open < heldAll.length ? open + " of " + heldAll.length : String(heldAll.length)) + " held back for you to decide. Until you do, they keep today's price; everything else goes as your sheet priced it."
        : "All " + heldAll.length + " held back cards decided."));
      if (S.filter !== "held") { const b = el("button", null, "Show held back"); b.onclick = () => { S.filter = "held"; paint(); }; needs.append(b); }
    }
    const nMine = Object.keys(mm).length;
    const chips = [["held", "Held back", heldAll.length, "Changes the page won't send unless you say so"], ["changes", "All changes", s.up + s.down + s.missing, "Every card whose price changes"],
      ["up", "Up", s.up], ["down", "Down", s.down], ["big", "Big moves", s.big, "25%+ and $1+, or $5+ a copy"], ["direct", "Has Direct Low", s.direct, "Changed cards that have a TCG Direct Low"],
      ["mine", "Your prices", nMine, "Cards you typed a price for"], ["all", "All cards", s.cards]];
    chips.forEach(([f, label, n, tip]) => {
      if ((f === "held" || f === "mine") && !n) return;
      const b = el("button", f === S.filter ? "on" : "", label + " " + n.toLocaleString("en-US")); b.dataset.f = f; if (tip) b.title = tip;
      b.onclick = () => { S.filter = f; paint(); }; $("chips").append(b);
    });
    const list = S.filter === "mine" ? puFilter(items, "changes").filter((i) => S.mine[i.sku]) : puFilter(items, S.filter);
    if (!list.length) { const tr = el("tr"); const td = el("td", "dim", "Nothing here."); td.colSpan = 9; tr.append(td); tb.append(tr); }
    list.slice(0, ROWS_SHOWN).forEach((it) => {
      const tr = el("tr", decided(it) ? "decided" : ""), c = el("td");
      c.append(el("div", null, it.name)); c.append(el("div", "dim", [it.set, it.num ? "#" + it.num : "", it.rarity].filter(Boolean).join(" · ")));
      const mp = mm[it.sku];
      tr.append(c, el("td", null, it.cond), el("td", "n", String(it.qty)), el("td", "n", usd(it.cur)));
      const nwTd = el("td", "n", usd(mp != null ? mp : it.nw));
      if (mp != null) nwTd.append(el("div", "dim", "sheet " + usd(it.nw)));
      const d = mp != null ? Math.round((mp - it.cur) * 100) / 100 : it.diff;
      const ch = el("td", "n " + (d > 0 ? "up" : d < 0 ? "down" : ""), d == null ? "–" : sgn(d));
      if (d != null && it.cur > 0 && Math.abs(d) >= 0.005) ch.append(el("div", "dim", (d > 0 ? "+" : "") + Math.round(d / it.cur * 100) + "%"));
      tr.append(nwTd, ch, el("td", "n", usd(it.market)), el("td", "n", usd(it.dl)));
      const w = el("td", null, it.why || it.route || "");
      const movable = (it.dir === "up" || it.dir === "down") && !/^C-/i.test(it.sku) && !it.photo && !it.missing && !it.mismatch;
      if (it.photo && it.dir !== "same") w.append(el("span", "tag warn", "photo listing: never sent"));
      else if (/^C-/i.test(it.sku) && it.dir !== "same") w.append(el("span", "tag warn", "custom listing: change by hand"));
      else if (it.hold && movable) { w.append(el("span", "tag warn", "held: " + it.hold)); w.append(pickRow(it, true)); }
      else if (movable) {
        if (S.open[it.sku] || S.mine[it.sku]) w.append(pickRow(it, false));
        else { const a = el("a", "mylink", "my price"); a.href = "#"; a.onclick = (e) => { e.preventDefault(); S.open[it.sku] = 1; S.mine[it.sku] = { t: "" }; paint(); }; w.append(a); }
      }
      if (it.missing) w.append(el("span", "tag warn", "no price"));
      if (it.mismatch) w.append(el("span", "tag warn", "sheet saw another price"));
      tr.append(w); tb.append(tr);
    });
    if (list.length > ROWS_SHOWN) $("more").textContent = "Showing the " + ROWS_SHOWN + " biggest of " + list.length.toLocaleString("en-US") + ". Apply and the upload file include every card.";
    paintApply();
  }

  // ---------------- Phase 2: apply on TCGplayer (Derek, 2026-12-19: stage AND Move to Live, after his review and a countdown) ----
  // Only these buttons start it: no message, alarm or other page can. Order, each step stopping the run on any surprise:
  //  Live re-read (a card whose price changed since the review is skipped) -> Staged must be empty -> TCGplayer's own converter
  //  reads the file in a background Pricing tab and must read exactly the reviewed prices -> [dry run ends here] -> old prices
  //  saved for undo -> Import to Staged (rolled back on any failure) -> Staged must hold exactly the update -> Move to Live
  //  (this upload only) -> Live re-read: which prices took.
  const STAGED_URL = "https://store.tcgplayer.com/Admin/Pricing/DownloadStagedInventoryExportCSV?type=Pricing";
  const PRICING_URL = "https://store.tcgplayer.com/admin/pricing";
  const COUNTDOWN = 5;
  let CD = null;   // countdown timer; a second tap cancels

  async function readText(url, what) {
    const r = await fetch(url, { credentials: "include", cache: "no-store" });
    if (!r.ok) throw new Error("couldn't read " + what + " (HTTP " + r.status + ")");
    return r.text();
  }
  async function readLive() { const ex = puExport(await readText(EXPORT_URL, "the Live export")); if (ex.why) throw new Error("the Live export: " + ex.why); return ex.rows; }
  async function readStaged() { return puStagedRows(await readText(STAGED_URL, "the Staged export")); }

  function pricingTab() {
    return new Promise((res, rej) => {
      chrome.tabs.create({ url: PRICING_URL, active: false }, (tab) => {
        if (!tab) return rej(new Error("couldn't open the Pricing page"));
        const stop = setTimeout(() => { chrome.tabs.onUpdated.removeListener(on); rej(new Error("the Pricing page didn't load in 60 s")); }, 60000);
        function on(id, info, t) {
          if (id !== tab.id || info.status !== "complete") return;
          chrome.tabs.onUpdated.removeListener(on); clearTimeout(stop);
          if (!/^https:\/\/store\.tcgplayer\.com\/admin\/pricing\/?(\?|#|$)/i.test(t.url || "")) { chrome.tabs.remove(tab.id); return rej(new Error("the Pricing page went to " + (t.url || "another page") + " (signed out?)")); }
          setTimeout(() => res(tab.id), 1500);   // its scripts finish setting up after load
        }
        chrome.tabs.onUpdated.addListener(on);
      });
    });
  }
  async function inPage(tabId, func, arg) {
    const out = await chrome.scripting.executeScript({ target: { tabId }, world: "MAIN", func, args: [arg] });
    const r = out && out[0] && out[0].result;
    if (!r) throw new Error("the Pricing page gave no answer");
    return r;
  }

  function job() {
    const L = S.last; if (!L) return null;
    const ex = puExport(L.text); if (ex.why) return null;
    const items = puJoin(ex.rows, L.resp), plan = puPlan(items, S.tick, mineMap(items));
    return { L, rows: ex.rows, items, plan, block: puApplyBlock(L, items, plan, Date.now()) };
  }

  function paintApply() {
    const box = $("apply"), J = job();
    if (!J) { box.hidden = true; return; }
    box.hidden = false;
    const up = J.plan.send.filter((i) => i.dir === "up"), dn = J.plan.send.filter((i) => i.dir === "down");
    const sum = (a) => a.reduce((t, i) => t + i.usd, 0);
    const sheetN = J.plan.send.filter((i) => !i.mine && !i.hold).length, yesN = J.plan.send.filter((i) => !i.mine && i.hold).length, mineN = J.plan.send.filter((i) => i.mine).length;
    const keepN = J.plan.held.length + J.plan.kept.length, nf = (n) => n.toLocaleString("en-US");
    $("aplan").replaceChildren();
    if (J.block) $("aplan").append(el("b", "err", "Can't apply: "), el("span", "err", J.block + "."));
    else $("aplan").append(document.createTextNode("Apply sends "), el("b", null, nf(J.plan.send.length) + " price changes"),
      document.createTextNode(": " + nf(up.length) + " up (" + sgn(Math.round(sum(up) * 100) / 100) + "), " + nf(dn.length) + " down (" + sgn(Math.round(sum(dn) * 100) / 100) + ") across the copies in stock."));
    const ul = $("asend"); ul.replaceChildren();
    const li = (t, cls) => ul.append(el("li", cls || "", t));
    if (!J.block || J.plan.send.length) {
      if (sheetN) li(nf(sheetN) + " as your sheet priced them");
      if (yesN) li(nf(yesN) + " held back that you chose to send at the sheet's price");
      if (mineN) li(nf(mineN) + " at your price");
    }
    if (keepN) li("Not sent: " + nf(keepN) + " keep today's price (" + (J.plan.held.length ? nf(J.plan.held.length) + " held back you haven't decided or kept" : "") + (J.plan.held.length && J.plan.kept.length ? ", " : "") + (J.plan.kept.length ? nf(J.plan.kept.length) + " where your price equals today's" : "") + ")", "dim");
    if (J.plan.photo.length) li("Not sent: " + nf(J.plan.photo.length) + " photo listing(s), never sent", "dim");
    if (J.plan.custom.length) li("Not sent: " + nf(J.plan.custom.length) + " custom listing(s), TCGplayer's import skips them, so change those by hand (" +
      J.plan.custom.slice(0, 3).map((i) => i.name + " " + usd(i.nw)).join(", ") + (J.plan.custom.length > 3 ? ", …" : "") + ")", "dim");
    if (!S.busy) { $("dry").disabled = !!J.block; $("go").disabled = !!J.block; $("run").disabled = false; }
    paintUndo(); paintRecheck();
  }

  // old prices live in this page's own storage (content scripts can reach chrome.storage.local, not this)
  const undoGet = () => { try { return JSON.parse(localStorage.getItem("puUndo") || "null"); } catch (_) { return null; } };
  const undoSet = (u) => { if (u) localStorage.setItem("puUndo", JSON.stringify(u)); else localStorage.removeItem("puUndo"); };
  async function paintUndo() {
    const u = undoGet();
    $("undo").hidden = !u || S.busy; $("undocsv").hidden = !u;
    if (u) $("undo").textContent = "Put back the " + u.rows.length.toLocaleString("en-US") + " old prices from " + when(u.at);
  }

  // each line of a run carries the seconds since the run's first line, so a slow step shows
  let LOG0 = 0;
  function log(t, cls) {
    if (!$("alog").children.length) LOG0 = Date.now();
    const li = el("li", cls || "", t), s = Math.round((Date.now() - LOG0) / 1000);
    if (s > 0) li.append(el("span", "dim", "  +" + s + " s"));
    $("alog").append(li);
  }
  // one run at a time: S.busy from the countdown's first second to the run's end (every button and repaint respects it), and
  // across tabs of this page a Web Lock ("pu-apply")
  function lockUI(on) { S.busy = on; ["run", "dry", "go", "undo", "csv", "recheck"].forEach((id) => { $(id).disabled = on; }); paintRecheck(); }
  window.addEventListener("beforeunload", (e) => { if (S.busy) { e.preventDefault(); e.returnValue = ""; } });

  // countdown on the button that started it; a second tap within it cancels
  function countdown(btn, label, then) {
    if (CD) { if (CD.btn !== btn) return; clearInterval(CD.t); CD.btn.textContent = CD.label; CD = null; lockUI(false); log("Cancelled. Nothing was sent."); paintApply(); return; }
    if (S.busy) return;
    lockUI(true); btn.disabled = false;
    let n = COUNTDOWN; btn.textContent = "Starting in " + n + " s: tap to cancel";
    CD = { btn, label, t: setInterval(() => {
      n--; if (n > 0) { btn.textContent = "Starting in " + n + " s: tap to cancel"; return; }
      clearInterval(CD.t); btn.textContent = label; CD = null; then();
    }, 1000) };
  }

  // after Move to Live: cards waiting to show on Live, logged to the Pull Sheet as they do
  const LIVE_WAIT = window.__puLiveWait || [8000, 10, 30000];   // first read after 8 s, then up to 10 more, 30 s apart
  const pendGet = () => { try { return JSON.parse(localStorage.getItem("puPend") || "null"); } catch (_) { return null; } };
  const pendSet = (p) => { if (p && p.rows.length) localStorage.setItem("puPend", JSON.stringify(p)); else localStorage.removeItem("puPend"); paintRecheck(); };
  function paintRecheck() {
    const p = pendGet();
    $("recheck").hidden = !p || S.busy;
    if (p) $("recheck").textContent = "Check Live again (" + p.rows.length.toLocaleString("en-US") + " not shown yet)";
  }
  /** Reads which waiting cards Live now shows, logs those to the Pull Sheet (holds and run counts with the first log), keeps the rest. */
  async function logTaken(liveRows) {
    const p = pendGet(); if (!p) return { took: 0, all: 0, left: 0 };
    const exp = {}; p.rows.forEach(([sku, , nw]) => { exp[sku] = nw; });
    const v = puVerifyLive(liveRows, exp), off = {}; v.off.forEach((o) => { off[o.sku] = 1; });
    const done = p.rows.filter((r) => !off[r[0]]), left = p.rows.filter((r) => off[r[0]]);
    const all = (p.all || p.rows.length);
    if (!left.length) { log("Done: all " + all.toLocaleString("en-US") + " new prices are Live.", "ok"); if (p.undo) undoSet(null); }
    if (done.length) {
      const first = !p.logged, run = first ? Object.assign({}, p.run, { notTaken: left.length }) : {};
      try {
        const r = await sheet(await get(["puUrl", "puKey"]), { op: "applied", done, undo: !!p.undo, holds: first ? p.holds : [], run });
        log(r.ok ? "Pull Sheet: " + r.logged : "The Pull Sheet didn't log these: " + r.why + " (prices are Live; nothing else is wrong).", r.ok ? "" : "warn");
      } catch (e) { log("The Pull Sheet didn't log these: " + e.message + " (prices are Live; nothing else is wrong).", "warn"); }
      pendSet(Object.assign({}, p, { rows: left, logged: true, all }));
    }
    if (left.length && !done.length && p.all == null) pendSet(Object.assign({}, p, { all }));
    return { took: all - left.length, all, left: left.length, off: v.off };
  }

  /**
   * One run. send: [{ sku, name, cur (price it was worked out from), nw (price to set) }]. dry: stop before any write.
   * undo: true for putting old prices back (then nothing new is saved for undo).
   */
  function applyRun(send, rows, dry, undo, plan) {
    lockUI(true);
    return navigator.locks.request("pu-apply", { ifAvailable: true }, async (lock) => {
      if (!lock) { log("Stopped: another Price update tab is applying right now. Nothing was sent.", "err"); lockUI(false); paintApply(); return; }
      await applyLocked(send, dry, undo, plan);
    });
  }
  async function applyLocked(send, dry, undo, plan) {
    $("alog").replaceChildren();
    let tabId = null, stagedId = 0, moved = false;
    // once an upload is finished in Staged, every stop says so: Move to Live there would still take it live
    const fail = (why) => { log("Stopped: " + why + (stagedId && !moved ? " Your update is in Staged (upload " + stagedId + "): on the Pricing page look at Staged, then Move to Live or Clear Staged yourself." : ""), "err"); };
    try {
      log("Reading Live again…");
      const live = await readLive();
      const rc = puRecheck(live, send);
      if (rc.changed.length) {
        log(rc.changed.length + " card(s) skipped: their Live price changed since the review (" + rc.changed.slice(0, 5).map((c) => c.it.name + " now " + usd(c.live)).join(", ") + (rc.changed.length > 5 ? ", …" : "") + ").", "warn");
      }
      if (!rc.keep.length) return fail("nothing left to change.");
      const expect = {}; rc.keep.forEach((i) => { expect[i.sku] = i.nw; });
      log("Checking Staged is empty…");
      const st = await readStaged();
      if (st.why) return fail(st.why + ".");
      if (st.rows.length) return fail("Staged already holds " + st.rows.length + " card(s). Move to Live would take those live too, so this stops. Move or clear them on the Pricing page, then try again.");
      log("Opening the Pricing page in a background tab…");
      tabId = await pricingTab();
      const csv = puSubsetCSV(live, expect), d = new Date(), p2 = (x) => ("0" + x).slice(-2);
      const filename = (undo ? "CardComp undo " : "CardComp price update ") + p2(d.getMonth() + 1) + "-" + p2(d.getDate()) + " " + p2(d.getHours()) + p2(d.getMinutes()) + ".csv";
      log("TCGplayer reads the " + rc.keep.length.toLocaleString("en-US") + " prices…");
      const cv = await inPage(tabId, puTcgConvert, { csv });
      if (!cv.ok) return fail(cv.why + ".");
      const probs = puCheckConverted(cv.list, expect);
      if (probs.length) return fail("TCGplayer read the file differently from the review, so nothing was sent: " + probs.join("; ") + ".");
      log("TCGplayer reads all " + cv.list.length.toLocaleString("en-US") + " exactly as reviewed.", "ok");
      if (dry) { log("Check only: nothing was sent to TCGplayer.", "ok"); return; }
      // old prices for undo: kept aside now, they become "Put back" only once this run reaches Live
      const pending = undo ? null : { v: 2, at: new Date().toISOString(), rows: rc.keep.map((i) => [i.sku, i.cur, i.nw, i.name]) };
      log("Importing to Staged…");
      const up = await inPage(tabId, puTcgUpload, { list: cv.list, filename });
      if (up.staged) stagedId = up.id;
      if (!up.ok) return fail(up.why + ".");
      stagedId = up.id;
      log("Staged " + up.count.toLocaleString("en-US") + " prices" + (up.messages.length ? " (TCGplayer said: " + up.messages.slice(0, 3).join("; ") + ")" : "") + ".");
      if (up.refused.length) {
        const nm = {}; rc.keep.forEach((i) => { nm[i.sku] = i.name; });
        log(up.refused.length + " card(s) TCGplayer refused (\"does not match product details\"), left at their old price: " + up.refused.slice(0, 5).map((id) => (nm[id] || id)).join(", ") + (up.refused.length > 5 ? ", …" : "") + ".", "warn");
        up.refused.forEach((id) => { delete expect[id]; });
      }
      log("Checking Staged holds exactly this update…");
      let mm = ["not read"];
      for (let i = 0; i < 4 && mm.length; i++) { if (i) await new Promise((r) => setTimeout(r, 3000)); mm = puStagedMatch(await readText(STAGED_URL, "the Staged export"), expect); }
      if (mm.length) return fail("Staged doesn't match the update, so it was NOT moved to Live: " + mm.join("; ") + ".");
      log("Moving to Live…");
      const mv = await inPage(tabId, puTcgMove, { id: up.id });
      if (!mv.ok) return fail(mv.why + ".");
      moved = true;
      if (pending) { undoSet(pending); log("Old prices saved (Put back / Download undo file)."); }
      log("Moved to Live: " + mv.res.update.toLocaleString("en-US") + " updated" + (mv.res.error.length ? ", " + mv.res.error.length + " error(s): " + mv.res.error.slice(0, 3).join("; ") : "") + (mv.res.warning.length ? ", warnings: " + mv.res.warning.slice(0, 3).join("; ") : "") + ".", mv.res.error.length ? "warn" : "ok");
      // what to log once it shows on Live: kept in this page's storage, so "Check Live again" can finish it later
      const went0 = {}; rc.keep.forEach((i) => { if (expect[i.sku] != null) went0[i.sku] = 1; });
      const holds = undo || !plan ? [] : plan.held.map((i) => [i.sku, i.cur, i.nw, i.hold, "held"])
        .concat(plan.kept.filter((i) => i.hold).map((i) => [i.sku, i.cur, i.nw, i.hold, "held"]))
        .concat(rc.keep.filter((i) => i.hold && went0[i.sku]).map((i) => [i.sku, i.cur, i.mine ? i.sheetNw : i.nw, i.hold, i.mine ? "your price" : "applied anyway"]));
      const run = { skipped: rc.changed.length, refused: up.refused.length, notTaken: 0,
        held: plan ? plan.held.length + plan.kept.filter((i) => i.hold).length : 0, forced: holds.filter((h) => h[4] === "applied anyway").length,
        mine: rc.keep.filter((i) => i.mine && went0[i.sku]).length,
        photo: plan ? plan.photo.length : 0, custom: plan ? plan.custom.length : 0 };
      pendSet({ at: new Date().toISOString(), undo: !!undo, rows: rc.keep.filter((i) => went0[i.sku]).map((i) => i.mine ? [i.sku, i.cur, expect[i.sku], "y"] : [i.sku, i.cur, expect[i.sku]]), holds, run });
      // TCGplayer's Live export can lag the move (Dec 20: 0 of 3,504 showed 8 s after "3,504 updated"): read it for up to 5 minutes
      log("Checking Live… (TCGplayer can take a few minutes to show moved prices)");
      await new Promise((r) => setTimeout(r, LIVE_WAIT[0]));
      for (let i = 0; ; i++) {
        const r = await logTaken(await readLive());
        if (!r.left || i >= LIVE_WAIT[1]) break;
        log("Live shows " + r.took.toLocaleString("en-US") + " of " + r.all.toLocaleString("en-US") + " so far…");
        await new Promise((res) => setTimeout(res, LIVE_WAIT[2]));
      }
    } catch (e) { fail(e.message + "."); }
    finally {
      if (tabId) chrome.tabs.remove(tabId, () => void chrome.runtime.lastError);
      lockUI(false); paintApply();
    }
  }

  $("dry").onclick = () => { const J = job(); if (!J || J.block || S.busy) return; applyRun(J.plan.send, J.rows, true, false); };
  const UNDO_OK = (r) => Array.isArray(r) && typeof r[0] === "string" && r[1] > 0 && r[1] <= PU_APPLY.maxPrice && r[2] > 0;
  $("go").onclick = () => {
    const J = job(); if (!CD && (!J || J.block || S.busy)) return;
    countdown($("go"), "Apply to TCGplayer", () => { const K = job(); if (!K || K.block) { lockUI(false); log("Stopped: " + (K ? K.block : "no review") + ".", "err"); paintApply(); return; } applyRun(K.plan.send, K.rows, false, false, K.plan); });
  };
  $("undo").onclick = async () => {
    const u = undoGet(); if (!u || (S.busy && !CD)) return;
    if (!u.rows.every(UNDO_OK)) { log("Stopped: the saved old prices don't look right (a $0 or missing price), so nothing was put back.", "err"); return; }
    // put back = set the old price where Live still shows the price this run set
    countdown($("undo"), $("undo").textContent, () => applyRun(u.rows.map(([sku, old, nw, name]) => ({ sku, cur: nw, nw: old, name })), null, false, true));
  };
  $("recheck").onclick = async () => {
    const p = pendGet(); if (!p || S.busy) return;
    lockUI(true); $("alog").replaceChildren();
    try {
      log("Reading Live…");
      const r = await logTaken(await readLive());
      if (r.left) log(r.took.toLocaleString("en-US") + " of " + r.all.toLocaleString("en-US") + " new prices are Live. " + r.left.toLocaleString("en-US") + " not yet: " + r.off.slice(0, 8).map((o) => o.sku + " wants " + usd(o.want) + ", Live " + usd(o.live)).join(", ") + (r.off.length > 8 ? ", …" : "") + ". Try again in a few minutes; if they never show, look at them on the Pricing page.", "warn");
    } catch (e) { log("Couldn't read Live: " + e.message + ".", "err"); }
    finally { lockUI(false); paintApply(); }
  };
  $("undocsv").onclick = async () => {
    const u = undoGet(); if (!u) return;
    let rows; try { rows = await readLive(); } catch (e) { log("Couldn't make the undo file: " + e.message + ".", "err"); return; }
    const old = {}; u.rows.forEach(([sku, o]) => { old[sku] = o; });
    const a = el("a"); a.href = URL.createObjectURL(new Blob([puSubsetCSV(rows, old)], { type: "text/csv" }));
    a.download = "Undo price update " + new Date(u.at).toISOString().slice(0, 16).replace(/[T:]/g, "-") + ".csv"; document.body.append(a); a.click(); a.remove();
  };

  async function load() {
    const c = await get(["puUrl", "puKey"]);
    if (!c.puUrl || !c.puKey) { showSetup(); return; }
    $("setup").hidden = true; $("review").hidden = false;
    try { S.last = JSON.parse(localStorage.getItem("puLast") || "null"); } catch (_) { S.last = null; }
    pickLoad(); S.filter = "";
    // a round applied with 0.9.51-0.9.52 that Live didn't show in time was never logged: its undo record (no v) lists it
    const u = undoGet();
    if (u && !u.v && !pendGet() && Date.now() - Date.parse(u.at) < 3 * 864e5 && Array.isArray(u.rows)) {
      pendSet({ at: u.at, undo: false, rows: u.rows.filter(UNDO_OK).map((r) => r.slice(0, 3)), holds: [], run: {} });
      undoSet(Object.assign({}, u, { v: 2 }));
    }
    paint(); paintRecheck();
  }
  load();
})();
