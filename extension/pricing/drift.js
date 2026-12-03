// Price check page: shows what pricing-bg.js found in the last Live export read. Nothing leaves the browser.
(() => {
  const $ = (id) => document.getElementById(id);
  const post = (m) => new Promise((res) => { try { chrome.runtime.sendMessage(m, (r) => { void chrome.runtime.lastError; res(r || null); }); } catch (_) { res(null); } });
  const usd = (v) => v == null ? "–" : "$" + (Math.round(v * 100) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const usd0 = (v) => "$" + Math.round(v || 0).toLocaleString("en-US");
  const pct = (v) => v == null ? "–" : (v > 0 ? "+" : "") + Math.round(v * 100) + "%";
  const when = (ms) => ms ? new Date(ms).toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "never";
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

  function paint(r) {
    const last = r && r.last, opt = (r && r.opt) || {};
    $("thr").value = String(opt.thr || 0.15);
    const tiles = $("tiles"); tiles.replaceChildren();
    const tile = (k, v) => { const t = el("div", "tile"); t.append(el("div", "k", k), el("div", "v", v)); tiles.append(t); };
    if (!last || !last.at) {
      $("note").textContent = last && last.error ? "Couldn't read the export: " + last.error + "." : "No check yet. Press Check now while signed in to the Seller Portal.";
      $("note").className = "note" + (last && last.error ? " err" : "");
      $("rows").replaceChildren();
      return;
    }
    const t = last.totals || {};
    tile("Alarm", "Sales Tracker, Reprice tab");
    tile("Undercut on Direct", String(t.undercut || 0));
    tile("To gain on Direct", usd0(t.gain || 0));
    tile("Market moves", String(last.count));
    tile("$ off across them", usd0(last.usd));
    tile("Listed SKUs", last.listed.toLocaleString("en-US") + " (" + (last.copies || 0).toLocaleString("en-US") + " copies)");
    tile("Listed value", usd0(last.value));
    const bits = ["Last read " + when(last.at) + "."];
    if (last.error) bits.push("The newest try failed (" + when(last.tried) + "): " + last.error + ".");
    if (last.first) bits.push("This was the first read: it remembers today's market for every price, so moves show from the next read on. Under-market cards show now.");
    bits.push("“Market then” = the market when CardComp first saw your current price. $ off = how far the market moved × copies, or how far under market you are × copies.");
    $("note").textContent = bits.join(" ");
    $("note").className = "note" + (last.error ? " err" : "");
    const tb = $("rows"); tb.replaceChildren();
    if (!last.flags.length) { const tr = el("tr"); const td = el("td", "dim", "Nothing to reprice."); td.colSpan = 10; tr.append(td); tb.append(tr); return; }
    for (const f of last.flags) {
      const tr = el("tr");
      const c = el("td"); c.append(el("div", null, f.name)); c.append(el("div", "dim", [f.set, f.num ? "#" + f.num : "", f.rarity].filter(Boolean).join(" · ")));
      tr.append(c, el("td", null, f.cond), el("td", "n", String(f.qty)), el("td", "n", usd(f.price)), el("td", "n", usd(f.m0)), el("td", "n", usd(f.market)));
      const mv = el("td", "n " + (f.move > 0 ? "up" : f.move < 0 ? "down" : ""), pct(f.move)); tr.append(mv);
      tr.append(el("td", "n", usd(f.directLow)), el("td", "n", usd(f.usd)));
      const why = el("td");
      for (const w of f.why) why.append(el("span", "tag " + w, w === "up" ? "market up" : w === "down" ? "market down" : w === "under" ? "under market" : "check first"));
      if (f.since) why.append(el("span", "dim", " priced " + f.since));
      tr.append(why);
      tb.append(tr);
    }
  }

  async function load() { paint(await post({ type: "cardcomp-pc-get" })); }
  $("run").onclick = async () => {
    $("run").disabled = true; $("status").textContent = "Reading your Live export…";
    const r = await post({ type: "cardcomp-pc-run" });
    $("status").textContent = r && r.ok ? "Done." : "Didn't work: " + ((r && r.why) || "no reply from the extension") + ".";
    $("run").disabled = false;
    load();
  };
  $("thr").onchange = async () => { await post({ type: "cardcomp-pc-opt", thr: Number($("thr").value) }); $("status").textContent = "Saved: applies from the next check."; };
  load();
})();
