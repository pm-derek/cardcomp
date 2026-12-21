// Intake page, Part 1 (Derek, 2026-12-20: steps 1-5 of his 14-step batch intake). Runs in the extension page.
// Reads only, from TCGplayer: the Scan & Identify batch list, a batch's export and its not-identified count, through a
// background Seller Portal tab (the requests run there, as the page's own would; inAllowed in intake-core.js lists the
// only four). Writes only to the Pull Sheet (its web app, same URL + key as Price update): batchcheck writes nothing,
// batchsave replaces Batch Import after backing it up. Shown with textContent only.
(() => {
  const PORTAL = "https://sellerportal.tcgplayer.com/scan-identify";
  const STALE_MS = 15 * 60e3;
  const $ = (id) => document.getElementById(id);
  const get = (k) => new Promise((res) => chrome.storage.local.get(k, (x) => res(x || {})));
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const usd = (v) => "$" + (Number(v) || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const when = (iso) => new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  let S = { cfg: null, tab: null, batch: null, csv: "", cards: [], flags: [], unid: 0, at: 0, bins: {}, busy: false };

  document.querySelectorAll("button.q").forEach((b) => {
    b.setAttribute("aria-expanded", "false");
    b.onclick = () => { const h = $(b.dataset.help), on = h.hidden; h.hidden = !on; b.setAttribute("aria-expanded", String(on)); };
  });

  // ---- Pull Sheet ----
  async function sheet(body) {
    let r;
    try {
      r = await fetch(S.cfg.puUrl, { method: "POST", credentials: "include", redirect: "follow", cache: "no-store",
        headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify(Object.assign({ key: S.cfg.puKey }, body)) });
    } catch (e) { return { ok: false, why: "couldn't reach the Pull Sheet (" + e.message + ")" }; }
    const t = await r.text();
    try { return JSON.parse(t); } catch (_) {
      return { ok: false, why: "Google answered with a page, not the Pull Sheet (HTTP " + r.status + "): signed out of Google, several Google accounts in this Chrome, or the web app needs a New version deployed." };
    }
  }

  // ---- TCGplayer, through a background Seller Portal tab ----
  function portalTab() {
    if (S.tab) return new Promise((res) => chrome.tabs.get(S.tab, (t) => { if (chrome.runtime.lastError || !t) { S.tab = null; res(portalTab()); } else res(S.tab); }));
    return new Promise((res, rej) => {
      chrome.tabs.create({ url: PORTAL, active: false }, (tab) => {
        if (!tab) return rej(new Error("couldn't open the Seller Portal"));
        const stop = setTimeout(() => { chrome.tabs.onUpdated.removeListener(on); rej(new Error("the Seller Portal didn't load in 60 s")); }, 60000);
        function on(id, info, t) {
          if (id !== tab.id || info.status !== "complete") return;
          chrome.tabs.onUpdated.removeListener(on); clearTimeout(stop);
          if (!/^https:\/\/sellerportal\.tcgplayer\.com\/scan-identify/i.test(t.url || "")) { chrome.tabs.remove(tab.id); return rej(new Error("the Seller Portal went to " + (t.url || "another page") + " (signed out?)")); }
          S.tab = tab.id; res(tab.id);
        }
        chrome.tabs.onUpdated.addListener(on);
      });
    });
  }
  window.addEventListener("pagehide", () => { if (S.tab) chrome.tabs.remove(S.tab, () => void chrome.runtime.lastError); });

  /** One read from ql-api, run inside the Seller Portal tab. Refuses anything not in inAllowed. */
  async function ql(method, path, body) {
    const url = QL + path;
    if (!inAllowed(method, url)) throw new Error("not an allowed read: " + method + " " + path);
    const tabId = await portalTab();
    const out = await chrome.scripting.executeScript({ target: { tabId }, world: "MAIN", args: [{ method, url, body: body == null ? null : JSON.stringify(body) }],
      func: async (a) => {
        try {
          const r = await fetch(a.url, { method: a.method, credentials: "include", cache: "no-store",
            headers: a.body != null ? { "content-type": "application/json" } : {}, body: a.body != null ? a.body : undefined });
          return { status: r.status, text: await r.text() };
        } catch (e) { return { status: 0, text: String(e && e.message || e) }; }
      } });
    const r = out && out[0] && out[0].result;
    if (!r) throw new Error("the Seller Portal tab gave no answer");
    if (r.status === 401 || r.status === 403) throw new Error("TCGplayer refused (HTTP " + r.status + "): sign in to the Seller Portal in this Chrome, then try again");
    if (r.status !== 200) throw new Error("TCGplayer answered HTTP " + r.status + (r.status ? "" : " (" + r.text + ")"));
    return r.text;
  }
  const json = (t, what) => { try { return JSON.parse(t); } catch (_) { throw new Error(what + " wasn't readable"); } };

  // ---- step 1: batches ----
  $("list").onclick = async () => {
    $("list").disabled = true; $("lst").textContent = "Reading your batches…";
    try {
      const r = json(await ql("POST", "search/batch/summaries", { pageIndex: 0, pageSize: 15, sortBy: "CreatedAt", isAscending: false, filters: [] }), "the batch list");
      const list = (r && r.batchSummaries) || [];
      const tb = $("batches").tBodies[0]; tb.replaceChildren();
      for (const b of list) {
        if (!(Number(b.id) > 0)) continue;
        const tr = el("tr", "pickme");
        tr.append(el("td", "", String(b.name || b.id)), el("td", "", b.createdAt ? when(b.createdAt) : ""),
          el("td", "n", String(b.totalItemCount || 0)), el("td", "n" + (b.unidentifiedItemsCount ? " warn" : ""), String(b.unidentifiedItemsCount || 0)),
          el("td", "n", usd(b.totalPrice)));
        tr.onclick = () => { [...tb.rows].forEach((x) => x.classList.remove("on")); tr.classList.add("on"); pick({ id: Number(b.id), name: String(b.name || b.id) }); };
        tb.append(tr);
      }
      $("batches").hidden = !tb.rows.length;
      $("lst").textContent = tb.rows.length ? "Tap your batch." : "No batches found.";
    } catch (e) { $("lst").textContent = ""; $("lst").append(el("span", "err", e.message)); }
    $("list").disabled = false;
  };

  function pick(b) {
    S.batch = b;
    try { S.bins = (JSON.parse(localStorage.getItem("inBins") || "{}")[b.id]) || {}; } catch (_) { S.bins = {}; }
    $("fix").href = PORTAL + "/batch/" + b.id;
    read();
  }
  const binsSave = () => { try { const all = JSON.parse(localStorage.getItem("inBins") || "{}"); all[S.batch.id] = S.bins; localStorage.setItem("inBins", JSON.stringify(all)); } catch (_) { /* kept until the tab closes */ } };

  // ---- step 2: read + check ----
  async function read() {
    if (S.busy) return; S.busy = true;
    $("s2").hidden = false; $("s3").hidden = true; $("again").disabled = true; $("save").disabled = true;
    $("rst").textContent = "Reading batch " + S.batch.name + "…"; $("rst").className = "dim";
    try {
      const id = S.batch.id;
      const info = json(await ql("GET", "batch/" + id), "the batch");
      const text = await ql("POST", "search/batch/" + id + "/matched-items/export", { q: "" });
      const p = inParse(text);
      if (p.why) throw new Error("the export: " + p.why);
      $("rst").textContent = "Checking it in your Pull Sheet…";
      const r = await sheet({ op: "batchcheck", csv: text });
      if (!r.ok) throw new Error("the Pull Sheet: " + r.why);
      Object.assign(S, { csv: text, cards: p.cards, flags: r.flags || [], unid: Number(info.unidentifiedCount) || 0, at: Date.now() });
      // a bin choice for a card that is no longer bin 3 (or gone) is dropped
      const b3 = new Set(p.cards.filter((c) => c.bin === "3").map((c) => String(c.seq)));
      Object.keys(S.bins).forEach((k) => { if (!b3.has(String(k))) delete S.bins[k]; });
      $("rst").textContent = "Read " + new Date().toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }) + "."; $("rst").className = "ok";
      paint();
    } catch (e) { $("rst").textContent = e.message; $("rst").className = "err"; }
    $("again").disabled = false; S.busy = false;
  }
  $("again").onclick = () => S.batch && read();

  function paint() {
    const C = S.cards, by = {}; C.forEach((c) => { by[c.seq] = c; });
    $("bname").textContent = "Batch " + S.batch.name + " · " + C.length + " scans";
    const pos = inPositions(C, S.bins), tot = inTotals(C, S.bins);
    const b3 = C.filter((c) => c.bin === "3");
    const flags = S.flags.filter((f) => by[f.seq] && inBin(by[f.seq], S.bins) !== "out");   // undecided bin 3 cards show, to help decide
    const tile = (k, v) => { const t = el("div", "tile"); t.append(el("div", "k", k), el("div", "v", v)); return t; };
    $("tiles").replaceChildren(tile("Cards kept", String(tot.cards)), tile("Listing value", usd(tot.value)),
      tile("To look at", String(flags.length)), tile("Bin 3", String(b3.length)), tile("Not identified", String(S.unid)));
    const blk = inBlock(C, S.bins, S.unid);
    $("block").hidden = !blk; $("block").className = "callout" + (S.unid ? " stop" : ""); $("block").textContent = blk;

    // bin 3
    $("b3wrap").hidden = !b3.length; $("b3n").textContent = b3.length ? "(" + b3.length + ")" : "";
    const tb3 = $("b3").tBodies[0]; tb3.replaceChildren();
    for (const c of b3.slice().sort((a, b) => a.seq - b.seq)) {
      const tr = el("tr"), cell = el("td"), wrap = el("span", "pick");
      [["1", "Bin 1"], ["2", "Bin 2"], ["out", "Leave out"]].forEach(([v, t]) => {
        const lab = el("label", S.bins[c.seq] === v ? "on" : ""), r = el("input");
        r.type = "radio"; r.name = "b" + c.seq; r.checked = S.bins[c.seq] === v;
        r.onchange = () => { S.bins[c.seq] = v; binsSave(); paint(); };
        lab.append(r, document.createTextNode(t)); wrap.append(lab);
      });
      cell.append(wrap);
      tr.append(el("td", "n", String(c.seq)), el("td", "", c.name), el("td", "", c.set + " · " + c.num), el("td", "", c.cond + " " + c.printing),
        el("td", "n", usd(c.price)), cell);
      tb3.append(tr);
    }

    // to look at
    $("fln").textContent = "(" + flags.length + ")";
    const tf = $("flags").tBodies[0]; tf.replaceChildren();
    for (const f of flags) {
      const c = by[f.seq], bin = inBin(c, S.bins);
      const tr = el("tr");
      tr.append(el("td", "n", c.price ? usd(c.price) : "none"), el("td", bin ? "" : "warn", bin ? "Bin " + bin : "Bin 3 (choose)"), el("td", "n", pos[c.seq] ? "#" + pos[c.seq] : ""),
        el("td", "n", String(c.seq)), el("td", "", c.name), el("td", "", c.set + " · " + c.num), el("td", "", c.printing), el("td", "", c.cond),
        el("td", "warn", f.why));
      tf.append(tr);
    }
    if (!flags.length) { const tr = el("tr"), td = el("td", "dim", "Nothing to look at."); td.colSpan = 9; tr.append(td); tf.append(tr); }

    // step 3
    $("s3").hidden = false;
    $("savesum").textContent = blk ? "Can't save yet: " + blk
      : "Saves " + tot.cards + " card(s) to Batch Import" + (tot.out ? ", " + tot.out + " bin 3 left out" : "") + ". What Batch Import holds now is backed up first.";
    $("save").disabled = !!blk;
  }

  document.querySelectorAll("button[data-all]").forEach((b) => {
    b.onclick = () => { S.cards.filter((c) => c.bin === "3").forEach((c) => { S.bins[c.seq] = b.dataset.all; }); binsSave(); paint(); };
  });

  // ---- step 3: save ----
  $("save").onclick = async () => {
    const blk = inBlock(S.cards, S.bins, S.unid);
    if (blk) { $("sst").textContent = blk; $("sst").className = "err"; return; }
    if (Date.now() - S.at > STALE_MS) { $("sst").textContent = "Read more than 15 minutes ago: press Read again first (you may have fixed cards since)."; $("sst").className = "err"; return; }
    $("save").disabled = true; $("sst").textContent = "Writing Batch Import…"; $("sst").className = "dim";
    const r = await sheet({ op: "batchsave", csv: S.csv, bins: inSaveBins(S.cards, S.bins), batch: S.batch.name });
    if (!r.ok) { $("sst").textContent = "Not saved: " + r.why; $("sst").className = "err"; $("save").disabled = false; return; }
    $("sst").className = "ok";
    $("sst").textContent = "✓ Batch Import holds batch " + S.batch.name + ": " + r.rows + " scans" + (r.kept ? ", " + r.kept + " bin 3 kept" : "") +
      (r.left ? ", " + r.left + " bin 3 left out" : "") + (r.backedUp ? ". The " + r.backedUp + " row(s) it held are in Batch Import backup." : ".") +
      " Next: push to Staged in Scan & Identify.";
    $("save").disabled = false;
  };

  (async () => {
    S.cfg = await get(["puUrl", "puKey"]);
    if (!S.cfg.puUrl || !S.cfg.puKey) { $("setup").hidden = false; return; }
    $("flow").hidden = false;
  })();
})();
