// Price update page (phase 1: propose only). Runs in the extension page itself, not the background worker: a Pull Sheet run
// can take minutes and a page keeps waiting where a worker may be stopped. Two reads, no writes to TCGplayer:
//  1. the Live pricing export, with your Seller Portal login (the same download as the 3-hourly price check)
//  2. your Pull Sheet's web app (deployed "Only myself", plus the key), which prices it and answers per card.
// Shown with textContent only. The upload file is built here from the export and the sheet's prices.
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
  let S = { filter: "changes", last: null };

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
      S.last = { at: resp.at || new Date().toISOString(), text, resp };
      try { localStorage.setItem("puLast", JSON.stringify(S.last)); } catch (_) { /* too big to keep: shown until the tab closes */ }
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
    if (age > STALE_MS) bits.push("This is " + Math.round(age / 3600e3) + " h old: prices and Direct Lows move, so run it again before uploading.");
    if ((L.resp.bigDrops || []).length) bits.push((L.resp.bigDrops.length) + " price(s) drop by more than half: look at them before uploading (Big moves).");
    bits.push("Your Pull Sheet now holds this export in Calculate!: Build upload there gives these same prices and writes the Price Log.");
    $("note").textContent = bits.join(" ");
    $("note").className = "note" + (age > STALE_MS ? " warn" : "");
    const chips = [["changes", "Changes", s.up + s.down + s.missing], ["up", "Up", s.up], ["down", "Down", s.down], ["big", "Big moves", s.big], ["direct", "Has Direct Low", s.direct], ["all", "All cards", s.cards]];
    chips.forEach(([f, label, n]) => { const b = el("button", f === S.filter ? "on" : "", label + " " + n.toLocaleString("en-US")); b.onclick = () => { S.filter = f; paint(); }; $("chips").append(b); });
    const list = puFilter(items, S.filter);
    if (!list.length) { const tr = el("tr"); const td = el("td", "dim", "Nothing here."); td.colSpan = 9; tr.append(td); tb.append(tr); }
    list.slice(0, ROWS_SHOWN).forEach((it) => {
      const tr = el("tr"), c = el("td");
      c.append(el("div", null, it.name)); c.append(el("div", "dim", [it.set, it.num ? "#" + it.num : "", it.rarity].filter(Boolean).join(" · ")));
      tr.append(c, el("td", null, it.cond), el("td", "n", String(it.qty)), el("td", "n", usd(it.cur)), el("td", "n", usd(it.nw)));
      const ch = el("td", "n " + (it.dir === "up" ? "up" : it.dir === "down" ? "down" : ""), it.diff == null ? "–" : sgn(it.diff));
      if (it.pct != null && it.dir !== "same") ch.append(el("div", "dim", (it.pct > 0 ? "+" : "") + Math.round(it.pct * 100) + "%"));
      tr.append(ch, el("td", "n", usd(it.market)), el("td", "n", usd(it.dl)));
      const w = el("td", null, it.why || it.route || "");
      if (it.big) w.append(el("span", "tag warn", "big move"));
      if (it.missing) w.append(el("span", "tag warn", "no price"));
      if (it.mismatch) w.append(el("span", "tag warn", "sheet saw another price"));
      tr.append(w); tb.append(tr);
    });
    if (list.length > ROWS_SHOWN) $("more").textContent = "Showing the " + ROWS_SHOWN + " biggest of " + list.length.toLocaleString("en-US") + ". The upload file has every card.";
  }

  async function load() {
    const c = await get(["puUrl", "puKey"]);
    if (!c.puUrl || !c.puKey) { showSetup(); return; }
    $("setup").hidden = true; $("review").hidden = false;
    try { S.last = JSON.parse(localStorage.getItem("puLast") || "null"); } catch (_) { S.last = null; }
    paint();
  }
  load();
})();
