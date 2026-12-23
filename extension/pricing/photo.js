// CN / KR prices page (Derek, 2026-12-23: "I feel like we can automate that. I don't need to do that by hand"). Reads the Live export
// (his Seller Portal login) and the price list from the private repo, shows them, and on his Apply sends each price through
// photo-tcg.js in a background Pricing tab: one card, checked on Live, then the rest. Writes only from its own buttons, after a
// countdown, sharing the "pu-apply" lock with Price update and Intake. No message listener. Shown with textContent only.
(() => {
  const EXPORT_URL = "https://store.tcgplayer.com/Admin/Pricing/DownloadMyExportCSV?type=Pricing", PRICING_URL = "https://store.tcgplayer.com/admin/pricing";
  const REPO = "https://api.github.com/repos/pm-derek/cardcomp-data/contents/price-review/";
  const WAIT = window.__ptWait || { every: 6000, tries: 30, gap: 400 };   // Live can lag a save: up to 3 minutes
  const COUNTDOWN = window.__ptCount || 5;
  const $ = (id) => document.getElementById(id);
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const usd = (v) => "$" + Number(v).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const get = (k) => new Promise((res) => chrome.storage.local.get(k, (x) => res(x || {})));
  const when = (iso) => new Date(iso).toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  const S = { items: [], picks: {}, stale: true, at: 0, busy: false, needRead: false };
  let CD = null;

  $("q1").onclick = () => { const on = $("h1").hidden; $("h1").hidden = !on; $("q1").setAttribute("aria-expanded", String(on)); };
  const status = (t, cls) => { $("status").className = cls || "dim"; $("status").textContent = t; };

  /** A file of the private repo: {j, sha} | {none:true} | {why}. */
  async function repoGet(file, tok) {
    const r = await fetch(REPO + file + "?ref=main", { headers: { Authorization: "Bearer " + tok, Accept: "application/vnd.github+json" }, cache: "no-store" });
    if (r.status === 404) return { none: true };
    if (!r.ok) return { why: "GitHub answered " + r.status };
    const o = await r.json();
    try { return { j: JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(String(o.content).replace(/\s/g, "")), (c) => c.charCodeAt(0)))), sha: o.sha }; } catch (_) { return { why: "the file can't be read" }; }
  }
  async function readLive() {
    const r = await fetch(EXPORT_URL, { credentials: "include", cache: "no-store" });
    if (!r.ok) throw new Error("couldn't read your Live listings (HTTP " + r.status + ")");
    const ex = puExport(await r.text()); if (ex.why) throw new Error("your Live listings: " + ex.why);
    return ex.rows;
  }

  async function load() {
    if (S.busy) return;
    S.needRead = false; S.items = []; S.picks = {}; $("tbl").hidden = true; $("apply").hidden = true; $("again").disabled = true; status("Reading your listings…");
    try {
      const tok = (await get(["ghToken"])).ghToken;
      if (!tok) throw new Error("no GitHub key saved on the Home page");
      // a run cut off by a closed tab: file its record first, so typed prices keep their protection
      const cut = await navigator.locks.request("pu-apply", { ifAvailable: true }, async (lk) => { let R = null; try { R = JSON.parse(localStorage.getItem("ptRun") || "null"); } catch (_) { /* unreadable */ }
        if (!lk || !R || !R.rows || !R.rows.length) return null; if (!(await record(R))) localStorage.removeItem("ptRun"); return R; });
      if (cut && !$("alog").childElementCount) log("The run from " + when(cut.at) + " didn't finish here. It had got to " + cut.rows[cut.rows.length - 1][4] + ", which may or may not have changed. The prices below are today's.", "warn");
      const [live, pf, sf] = await Promise.all([readLive(), repoGet("photo-prices.json", tok), repoGet("photo-applied.json", tok)]);
      if (pf.why) throw new Error("the price list: " + pf.why);
      if (pf.none && (await repoGet("photo-watch.json", tok)).none) throw new Error("your GitHub key can't read the private data. Check it on the Home page");
      const prices = pf.none ? null : ptPrices(pf.j);
      if (!pf.none && !prices) throw new Error("the price list has a row that can't be right, so nothing is filled in");
      if (sf.why) throw new Error("your earlier prices: " + sf.why);
      S.items = ptItems(live, prices, ptSent(sf.j), Date.now()); S.at = Date.now();
      S.stale = !prices || Date.now() - Date.parse(prices.readAt) > PT.oldMs;
      const n = (s) => S.items.filter((i) => i.state === s).length;
      if (!S.items.length) status("No photo listing titled Chinese or Korean is in stock.", "warn");
      else if (!prices) status(S.items.length + " listings found. There's no price list yet: leave Chrome open about 10 minutes, then press Read again. You can still type prices.", "warn");
      else if (S.stale) status("The listings were last read " + when(prices.readAt) + ", too old to price from. Leave Chrome open about 10 minutes, then press Read again. You can still type prices.", "warn");
      else status("✓ " + S.items.length + " listings, prices read " + when(prices.readAt) + ": " + n("go") + " ready, " + n("look") + " need you, " + n("same") + " already right" + (n("none") ? ", " + n("none") + " not priced yet" : "") + ".", "ok");
      paint();
    } catch (e) { status("Stopped: " + e.message + ".", "err"); }
    $("again").disabled = false;
  }

  function paint() {
    const body = $("rows"); body.replaceChildren();
    for (const it of S.items) {
      const tr = el("tr"), k = S.picks[it.id] || {}, how = k.how || (it.state === "go" && !S.stale ? "list" : "keep");
      const c = el("td"); c.append(el("div", "nm", it.title.replace(/\*+/g, "").trim()), el("div", "dim", it.name + " · " + it.set));
      const canList = it.to != null && !S.stale && it.state !== "same", nw = how === "list" ? it.to : how === "mine" ? ptTyped(it, k.t).p : null;
      const nt = el("td", "n nw"); if (nw != null) nt.append(el("span", nw < it.cur ? "down" : "up", usd(nw))); else nt.append(el("span", "dim", "–"));
      const call = el("td", "call"), seg = el("div", "seg");
      const opt = (v, label, on) => { const l = el("label", on ? "on" : "", ""), i = el("input"); i.type = "radio"; i.name = "p" + it.id; i.checked = on; i.disabled = S.busy || S.needRead;
        i.onchange = () => { S.picks[it.id] = Object.assign({}, S.picks[it.id], { how: v }); paint(); }; l.append(i, document.createTextNode(label)); seg.append(l); };
      opt("keep", "Keep", how === "keep"); if (canList) opt("list", "List " + usd(it.to), how === "list"); opt("mine", "My price", how === "mine");
      if (how === "mine") {
        const inp = el("input", "mine"); inp.type = "text"; inp.inputMode = "decimal"; inp.value = k.t || ""; inp.placeholder = "0.00"; inp.disabled = S.busy; inp.setAttribute("aria-label", "Your price for " + it.name);
        inp.onchange = () => { S.picks[it.id] = { how: "mine", t: inp.value, sure: false }; paint(); }; seg.append(inp);
      }
      call.append(seg);
      if (how === "mine" && k.t) {
        const c1 = ptTyped(it, k.t);
        if (c1.why) call.append(el("span", "msg err", c1.why));
        else if (c1.far) { const l = el("label", "", ""), i = el("input"); i.type = "checkbox"; i.checked = !!k.sure; i.disabled = S.busy; i.onchange = () => { S.picks[it.id].sure = i.checked; paint(); }; l.append(i, document.createTextNode("yes, " + usd(c1.p) + " (today " + usd(it.cur) + ")")); call.append(l); }
      }
      const note = it.state === "none" ? "new here: not matched to TCGplayer's pages yet" : it.state === "same" ? "already at the list's price" : [it.base].concat(it.why).filter(Boolean).join(" · ");
      if (note) call.append(el("span", "msg " + (it.state === "look" ? "warn" : "dim"), note));
      tr.append(c, el("td", "n", String(it.qty)), el("td", "n", usd(it.cur)), nt, call); body.append(tr);
    }
    $("tbl").hidden = !S.items.length; $("apply").hidden = !S.items.length;
    const P = ptPlan(S.items, S.picks, S.stale), sum = (f) => P.send.reduce((t, s) => t + f(s) * s.qty, 0);
    $("plan").textContent = P.bad.length ? "Finish the price you're typing for " + P.bad.map((b) => b.name).slice(0, 3).join(", ") + "." : P.send.length
      ? "Sends " + P.send.length + " price" + (P.send.length === 1 ? "" : "s") + ": those copies go from " + usd(sum((s) => s.old)) + " to " + usd(sum((s) => s.nw)) + "." : "Nothing to send.";
    if (S.needRead) $("plan").textContent = "Press Read again before sending anything else: the prices above are from before this run.";
    if (!S.busy) $("go").disabled = !!P.bad.length || !P.send.length || S.needRead; paintUndo();
  }

  const undoGet = () => { try { return JSON.parse(localStorage.getItem("ptUndo") || "null"); } catch (_) { return null; } };
  function paintUndo() { const u = undoGet(); $("undo").hidden = !u || !u.rows.length || S.busy || S.needRead; if (u) $("undo").textContent = "Fill in the " + u.rows.length + " old price" + (u.rows.length === 1 ? "" : "s") + " from " + when(u.at); }
  $("undo").onclick = () => {   // fills them in as "My price": they go only with Apply, like any other
    const u = undoGet(); if (!u || S.busy || S.needRead) return;
    S.items.forEach((it) => { S.picks[it.id] = { how: "keep" }; });
    u.rows.forEach((r) => { S.picks[r[0]] = { how: "mine", t: Number(r[1]).toFixed(2), sure: true }; }); paint();
  };

  const log = (t, cls) => $("alog").append(el("li", cls || "", t));
  const OLD = 30 * 60e3, tooOld = () => Date.now() - S.at > OLD;
  function lock(on) { S.busy = on; ["go", "again"].forEach((id) => { $(id).disabled = on; }); paint(); }
  window.addEventListener("beforeunload", (e) => { if (S.busy) { e.preventDefault(); e.returnValue = ""; } });

  $("go").onclick = () => {
    if (CD) { clearInterval(CD); CD = null; $("go").textContent = "Apply to TCGplayer"; lock(false); log("Cancelled. Nothing was sent."); return; }
    if (S.busy || S.needRead) return;
    const P = ptPlan(S.items, S.picks, S.stale); if (!P.send.length || P.bad.length) return;
    $("alog").replaceChildren();
    if (tooOld()) { log("This page read your listings over 30 minutes ago. Press Read again first. Nothing was sent.", "warn"); return; }
    P.send.sort((a, b) => a.old * a.qty - b.old * b.qty);   // the one checked first is the smallest one
    lock(true); $("go").disabled = false;
    let n = COUNTDOWN; const say = () => { $("go").textContent = "Sending in " + n + " s: tap to cancel"; }; say();
    CD = setInterval(() => { if (--n > 0) return say(); clearInterval(CD); CD = null; $("go").textContent = "Apply to TCGplayer"; $("go").disabled = true; run(P.send); }, 1000);
  };

  function pricingTab() {
    return new Promise((res, rej) => {
      chrome.tabs.create({ url: PRICING_URL, active: false }, (tab) => {
        if (!tab) return rej(new Error("couldn't open the Pricing page"));
        const stop = setTimeout(() => { chrome.tabs.onUpdated.removeListener(on); chrome.tabs.remove(tab.id, () => void chrome.runtime.lastError); rej(new Error("the Pricing page didn't load in 60 s")); }, 60000);
        function on(id, info, t) {
          if (id !== tab.id || info.status !== "complete") return;
          chrome.tabs.onUpdated.removeListener(on); clearTimeout(stop);
          if (!/^https:\/\/store\.tcgplayer\.com\/admin\/pricing\/?(\?|#|$)/i.test(t.url || "")) { chrome.tabs.remove(tab.id); return rej(new Error("the Pricing page asked for a sign-in")); }
          setTimeout(() => res(tab.id), 1500);
        }
        chrome.tabs.onUpdated.addListener(on);
      });
    });
  }
  async function inPage(tabId, func, arg) {
    const out = await chrome.scripting.executeScript({ target: { tabId }, world: "MAIN", func, args: [arg] }), r = out && out[0] && out[0].result;
    if (!r) throw new Error("the Pricing page gave no answer");
    return r;
  }
  /** Reads Live until every one shows its new price, or the time is up. More copies than before stops everything. */
  async function settle(tabId, sent) {
    let c = { done: [], wait: sent, more: [], odd: [] };
    for (let i = 0; i < WAIT.tries; i++) {
      await sleep(i ? WAIT.every : Math.min(WAIT.every, 1500));
      const r = await inPage(tabId, ptTcgRead, {}); if (!r.ok) throw new Error(r.why);
      c = ptCheck(sent, r.items); if (c.more.length || !c.wait.length) break;
    }
    if (c.more.length) throw new Error("TCGplayer now shows MORE copies than before on " + c.more.map((s) => s.name + " (" + s.id + ")").join(", ") + ". Check the quantity there now");
    return c;
  }

  const run = (send) => navigator.locks.request("pu-apply", { ifAvailable: true }, async (lk) => {
    if (!lk) { log("Stopped: a Price update or Intake tab is sending right now. Nothing was sent.", "err"); lock(false); return; }
    let tabId = null, maybe = null, firstOk = false, checked = false; const sent = [], skipped = [], at = new Date().toISOString();
    // written BEFORE each save, so a closed tab or a lost answer still leaves the old price and the record behind (ptRun, ptUndo)
    const keep = (extra) => { const l = sent.concat(extra || []);
      localStorage.setItem("ptRun", JSON.stringify({ at, rows: l.map((s) => [s.id, s.old, s.nw, s.how, s.name]) }));
      if (l.length) localStorage.setItem("ptUndo", JSON.stringify({ at, rows: l.map((s) => [s.id, s.old, s.nw]) })); };
    const before = localStorage.getItem("ptUndo");
    const unkeep = () => { keep(); if (!sent.length) { if (before) localStorage.setItem("ptUndo", before); else localStorage.removeItem("ptUndo"); } };
    const finalCheck = async () => {
      const c = await settle(tabId, sent); checked = true;
      if (c.wait.length) log("Not showing yet: " + c.wait.map((s) => s.name).join(", ") + ". Press Read again in a few minutes.", "warn");
      if (c.odd.length) log("Check on TCGplayer: " + c.odd.map((s) => s.name).join(", ") + " is gone or shows fewer copies (a sale, or a problem).", "warn");
      log((c.done.length ? "✓ " : "") + c.done.length + " of " + sent.length + (sent.length === 1 ? " price is" : " prices are") + " live, with the same copies as just before each save.", c.done.length === sent.length ? "ok" : "");
    };
    try {
      if (tooOld()) throw new Error("this page read your listings over 30 minutes ago");
      log("Opening the Pricing page in a background tab…"); tabId = await pricingTab();
      const r0 = await inPage(tabId, ptTcgRead, {}); if (!r0.ok) throw new Error(r0.why);
      const by = {}; r0.items.forEach((x) => { by[x.id] = x; });
      if (!send.some((s) => by[s.id])) throw new Error("TCGplayer's search shows none of these listings, so this page can't be sure what it would change");
      const one = async (s) => {
        if (tooOld()) throw new Error("this took over 30 minutes (did the computer sleep?)");
        if (by[s.id]) s.qty = Math.min(s.qty, by[s.id].qty);
        keep(s); let r;
        try { r = await inPage(tabId, ptTcgSave, { id: s.id, title: s.title, qty: s.qty, old: s.old, nw: s.nw }); } catch (e) { r = { ok: false, sent: true, why: "the Pricing tab gave no answer" }; }
        if (r.ok) { s.qty = r.qty; sent.push(s); return true; }
        if (r.sent) { maybe = s; throw new Error(r.why + " on " + s.name); }
        unkeep();
        if (r.skip) { skipped.push(s); log("Skipped " + s.name + ": " + r.why + ".", "warn"); return false; }
        throw new Error(s.name + ": " + r.why);
      };
      let i = 0; while (i < send.length && !(await one(send[i++])));
      if (!sent.length) throw new Error("every listing was skipped");
      const f = sent[0];
      log("Sent the first one: " + f.name + " " + usd(f.old) + " to " + usd(f.nw) + ". Checking it on TCGplayer…");
      const c1 = await settle(tabId, sent); checked = true;
      if (c1.odd.length) throw new Error(f.name + " is gone or shows fewer copies right after the save. It may have just sold, or the save did something else: check it on TCGplayer before sending the rest");
      if (c1.wait.length) throw new Error("TCGplayer doesn't show the first price yet, so the rest wait. Press Read again in a few minutes: if " + f.name + " shows " + usd(f.nw) + ", Apply again for the rest");
      firstOk = true; log("The first one is right: new price, same copies.", "ok");
      for (; i < send.length; i++) { await sleep(WAIT.gap); checked = false; await one(send[i]); }
      if (sent.length > 1) { log("Sent " + sent.length + ". Checking them all on TCGplayer…"); await finalCheck(); } else log("✓ Done: 1 price is live.", "ok");
      log("If one of these cards sold in the last few minutes, check that TCGplayer took that copy off.", "dim");
    } catch (e) {
      const left = send.filter((s) => sent.indexOf(s) < 0 && skipped.indexOf(s) < 0 && s !== maybe);
      log("Stopped: " + e.message + "." + (maybe ? " " + maybe.name + " may or may not have changed (" + usd(maybe.old) + " to " + usd(maybe.nw) + "): look at it on TCGplayer." : "") +
        (sent.length ? " Sent: " + sent.map((s) => s.name).join(", ") + "." : maybe ? "" : " Nothing was sent.") + (left.length && (sent.length || maybe) ? " Not sent: " + left.map((s) => s.name).join(", ") + "." : ""), "err");
      if (firstOk && !checked && tabId) { try { await finalCheck(); } catch (_) { log("The ones sent couldn't be checked: press Read again to see their prices.", "warn"); } }
    }
    if (tabId) { try { await inPage(tabId, ptTcgRead, { restore: true }); } catch (_) { /* only the remembered filter */ } try { chrome.tabs.remove(tabId, () => void chrome.runtime.lastError); } catch (_) { /* already closed */ } }
    if (sent.length || maybe) {
      keep(maybe); const why = await record(JSON.parse(localStorage.getItem("ptRun")));
      if (why) log("The record of this run wasn't saved (" + why + "). It is tried again next time you open this page. Your prices are not affected.", "warn"); else localStorage.removeItem("ptRun");
      S.needRead = true; log("Press Read again to see today's prices.", "dim");
    } else localStorage.removeItem("ptRun");
    lock(false);
  });

  /** photo-applied.json in the private repo: what was sent, for the next price list. Returns why it failed, or "". */
  async function record(R) {
    try {
      const tok = (await get(["ghToken"])).ghToken;
      for (let i = 0; i < 2; i++) {
        const g = await repoGet("photo-applied.json", tok); if (g.why) return g.why;
        const runs = (g.j && Array.isArray(g.j.runs) ? g.j.runs : []).filter((x) => x.at !== R.at).concat([{ at: R.at, rows: R.rows.map((r) => r.slice(0, 4)) }]).slice(-200);
        const body = { message: "Photo listing prices sent", branch: "main", content: btoa(JSON.stringify({ v: 1, runs })) }; if (g.sha) body.sha = g.sha;
        const p = await fetch(REPO + "photo-applied.json", { method: "PUT", headers: { Authorization: "Bearer " + tok, "Content-Type": "application/json" }, body: JSON.stringify(body) });
        if (p.ok) return ""; if (p.status !== 409 && p.status !== 422) return "GitHub " + p.status;
      }
      return "GitHub conflict";
    } catch (e) { return e.message; }
  }
  $("again").onclick = load;
  load();
})();
