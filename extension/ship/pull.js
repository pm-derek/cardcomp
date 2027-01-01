// Pull sheet page (Derek, 2026-12-22: "grabbing all my ready-to-ship normal orders from my order page and then providing me
// with the pull sheet to print"). One click: three reads from TCGplayer's order service through a background Seller Portal
// tab (pull-core.js builds the only requests there are; none marks anything shipped), the slips' text read here with pdf.js,
// then the Pull Sheet web app (same address + key as Price update) fills Sheet1 + Slip Text and sorts. The rows come back
// to print. Buyer names stay in this tab and the sheet: nothing is saved or logged. Shown with textContent only.
(() => {
  const PORTAL = "https://sellerportal.tcgplayer.com/orders";
  const $ = (id) => document.getElementById(id);
  const get = (k) => new Promise((res) => chrome.storage.local.get(k, (x) => res(x || {})));
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const nf = (n) => Number(n || 0).toLocaleString("en-US");
  let CFG = {}, TAB = null, BUSY = false, PDF = null, PDFURL = "", ANS = { prompts: {}, asks: {} }, JOB = null, SHIPURL = [];

  document.querySelectorAll("button.q").forEach((b) => {
    b.setAttribute("aria-expanded", "false");
    b.onclick = () => { const h = $(b.dataset.help), on = h.hidden; h.hidden = !on; b.setAttribute("aria-expanded", String(on)); };
  });
  const say = (t, cls) => { $("gst").className = cls || "dim"; $("gst").textContent = t; };

  // ---- Pull Sheet ----
  async function sheet(body) {
    let r; const t0 = Date.now();
    if (!PU_URL_RX.test(String(CFG.puUrl || ""))) return { ok: false, why: "the saved Pull Sheet address isn't a web app address: set it again on the Price update page" };
    try {
      r = await fetch(CFG.puUrl, { method: "POST", credentials: "include", redirect: "follow", cache: "no-store",
        headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify(Object.assign({ key: CFG.puKey }, body)) });
    } catch (e) { return { ok: false, why: "couldn't reach the Pull Sheet (" + e.message + ")" }; }
    const t = await r.text();
    try { return JSON.parse(t); } catch (_) {
      // a page after minutes is Google's time limit on the sheet's run, not a sign-in problem
      if (Date.now() - t0 >= 240000 && !/accounts\.google\.com|ServiceLogin|Sign in/i.test(t.slice(0, 4000))) return { ok: false, why: "Google stopped it at its time limit. Wait 2 minutes, then press Make my pull sheet again before you pull anything" };
      return { ok: false, why: "Google answered with a page, not the Pull Sheet (HTTP " + r.status + "): signed out of Google, or several Google accounts in this Chrome." };
    }
  }

  // ---- TCGplayer, through a background Seller Portal tab ----
  const okTab = (u) => /^https:\/\/sellerportal\.tcgplayer\.com\//i.test(u || "");
  function closeTab() { if (TAB) { const t = TAB; TAB = null; chrome.tabs.remove(t, () => void chrome.runtime.lastError); } }
  window.addEventListener("pagehide", closeTab);
  function portalTab() {
    return new Promise((res, rej) => {
      chrome.tabs.create({ url: PORTAL, active: false }, (tab) => {
        if (!tab) return rej(new Error("couldn't open the Seller Portal"));
        TAB = tab.id;
        const stop = setTimeout(() => { chrome.tabs.onUpdated.removeListener(on); rej(new Error("the Seller Portal didn't load in 60 s")); }, 60000);
        function on(id, info, t) {
          if (id !== tab.id || info.status !== "complete") return;
          chrome.tabs.onUpdated.removeListener(on); clearTimeout(stop);
          if (!okTab(t.url)) return rej(new Error("TCGplayer wants you to sign in: open the Seller Portal in this Chrome, sign in, then press the button again"));
          res(tab.id);
        }
        chrome.tabs.onUpdated.addListener(on);
      });
    });
  }
  async function inTab(func, args) {
    const out = await chrome.scripting.executeScript({ target: { tabId: TAB }, world: "MAIN", func, args: args || [] });
    return out && out[0] && out[0].result;
  }
  /** Your own seller key, as the Orders page itself reads it. */
  async function sellerKey() {
    for (let i = 0; i < 40; i++) {
      const k = await inTab(() => { try { return location.hostname === "sellerportal.tcgplayer.com" ? String(window.root.user.seller.sellerKey || "") : ""; } catch (_) { return ""; } });
      if (k) return k;
      await new Promise((r) => setTimeout(r, 500));
    }
    throw new Error("the Seller Portal didn't say which seller is signed in (signed out, or TCGplayer changed the page)");
  }
  /** One of the three reads. bin = the answer is a file (base64). */
  async function tcg(kind, a, bin) {
    const q = plReq(kind, a);
    const r = await inTab(async (x) => {
      try {
        if (location.hostname !== "sellerportal.tcgplayer.com") return { status: 0, text: "not the Seller Portal" };
        const r = await fetch(x.url, { method: "POST", credentials: "include", cache: "no-store", headers: { "content-type": "application/json", accept: "application/json, text/plain, */*" }, body: x.body });
        if (!x.bin || r.status !== 200) return { status: r.status, text: await r.text() };
        const b = new Uint8Array(await r.arrayBuffer()); let s = "";
        for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode.apply(null, b.subarray(i, i + 32768));
        return { status: 200, text: btoa(s) };
      } catch (e) { return { status: 0, text: String((e && e.message) || e) }; }
    }, [{ url: q.url, body: JSON.stringify(q.body), bin: !!bin }]);
    if (!r) throw new Error("the Seller Portal tab gave no answer");
    if (r.status === 401 || r.status === 403) throw new Error("TCGplayer refused (HTTP " + r.status + "): sign in to the Seller Portal in this Chrome, then try again");
    if (r.status !== 200) throw new Error("TCGplayer answered " + (r.status ? "HTTP " + r.status : "with an error (" + String(r.text).slice(0, 80) + ")"));
    return r.text;
  }

  // ---- packing slip PDF -> text of each page, lines as Ctrl+A / Ctrl+C gives them ----
  async function pdfPages(bytes) {
    const lib = await import("../vendor/pdfjs/pdf.min.js");
    lib.GlobalWorkerOptions.workerSrc = new URL("../vendor/pdfjs/pdf.worker.min.js", location.href).href;
    const task = lib.getDocument({ data: bytes, verbosity: 0 }), doc = await task.promise, out = [];
    try {
      for (let i = 1; i <= doc.numPages; i++) {
        const c = await (await doc.getPage(i)).getTextContent();
        out.push(c.items.map((x) => (x.str || "") + (x.hasEOL ? "\n" : "")).join(""));
      }
    } finally { await task.destroy(); }
    return out;
  }

  // ---- step 1 ----
  async function make() {
    if (BUSY) return; BUSY = true;
    $("go").disabled = true; $("ask").hidden = true; $("s2").hidden = true; ANS = { prompts: {}, asks: {} }; JOB = null; PDF = null;
    if (PDFURL) { URL.revokeObjectURL(PDFURL); PDFURL = ""; }
    try {
      say("Reading your Ready to Ship orders…");
      await portalTab();
      const key = await sellerKey();
      let list; try { list = JSON.parse(await tcg("search", { sellerKey: key })); } catch (e) { if (e instanceof SyntaxError) throw new Error("TCGplayer's order list wasn't readable"); throw e; }
      const o = plOrders(list);
      if (o.why) throw new Error(o.why + ". Nothing was changed.");
      if (!o.orders.length) { say("No regular orders are Ready to Ship right now."); return; }
      const n = o.orders.length, tz = -new Date().getTimezoneOffset() / 60;
      say("Getting the pull sheet and packing slips for " + n + " order" + (n === 1 ? "" : "s") + "…");
      const [csv, b64] = await Promise.all([tcg("pull", { orders: o.orders, tz }), tcg("slips", { orders: o.orders, tz }, true)]);
      closeTab();
      const cw = plCsvWhy(csv, o.orders);
      if (cw) throw new Error(cw + ". Nothing was changed: press the button again.");
      const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      if (String.fromCharCode.apply(null, bytes.subarray(0, 5)) !== "%PDF-") throw new Error("TCGplayer's packing slips weren't a PDF. Nothing was changed.");
      PDF = new Blob([bytes.slice()], { type: "application/pdf" });
      const s = plSlips(await pdfPages(bytes), o.orders);
      if (s.why) throw new Error(s.why + ". Nothing was changed: press the button again.");
      JOB = { at: Date.now(), orders: o.orders, csv, slips: s.text, slipOrder: s.order };
      await sort();
    } catch (e) { say(e.message, "err"); }
    finally { closeTab(); BUSY = false; $("go").disabled = false; }
  }

  async function sort() {
    say("Sorting " + JOB.orders.length + " orders in your Pull Sheet…");
    const r = await sheet({ op: "pullsheet", csv: JOB.csv, slips: JOB.slips, slipOrder: JOB.slipOrder, answers: ANS });
    // what the sheet already did (an old pull it marked shipped) is always said, whatever comes next
    const notes = (r.msgs || []).filter((m) => m.note).map((m) => (m.lines || []).join(" ")).join(" ");
    if (!r.ok) throw new Error("The Pull Sheet: " + (/^unknown request/.test(r.why) ? "its script doesn't have this step yet" : r.why) + (notes ? " " + notes : ""));
    if (r.state === "ask") { say((r.wrote ? "One more question before it can sort. Don't pull from Sheet2 yet:" : "One question first (nothing is changed yet):") + (notes ? " " + notes : ""), "warn"); ask(r.ask); return; }
    if (r.state !== "done") {
      const why = (r.msgs || []).filter((m) => !m.note).map((m) => [m.title].concat(m.lines || []).join(" ")).join(" ");
      throw new Error([why || "Stopped.", notes, r.wrote ? "Sheet1 holds the new pull but it isn't sorted: press the button again before you pull anything." : "Nothing was changed."].filter(Boolean).join(" "));
    }
    const w = plDoneWhy(r, JOB.orders);
    if (w) throw new Error(w + ". Look at Sheet2 before you print.");
    show(r);
  }

  function ask(a) {
    const box = $("ask"); box.replaceChildren(el("b", "", a.title));
    (a.lines || []).forEach((l) => box.append(el("div", "", l)));
    const bar = el("div", "bar");
    (a.options || []).forEach((o) => {
      const b = el("button", o === "YES" ? "main" : "", { YES: "Yes", NO: "No", CANCEL: "Cancel", OK: "OK" }[o] || o);
      b.onclick = async () => {
        if (BUSY || !JOB) return;
        if (Date.now() - JOB.at > 15 * 60000) { box.hidden = true; say("That question is more than 15 minutes old, so your orders may have changed. Press Make my pull sheet again.", "warn"); return; }
        BUSY = true; $("go").disabled = true; box.hidden = true;
        ANS.asks[a.id] = o;
        try { if (o === "CANCEL") say("Stopped. No new pull sheet was made.", "warn"); else await sort(); } catch (e) { say(e.message, "err"); }
        finally { BUSY = false; $("go").disabled = false; }
      };
      bar.append(b);
    });
    box.append(bar); box.hidden = false;
  }

  // ---- step 2 ----
  const pen = document.createElement("canvas").getContext("2d");
  const measure = (t, pt, bold) => { pen.font = (bold ? "700 " : "400 ") + pt * 96 / 72 + "px Arial"; return pen.measureText(t).width; };
  function show(r) {
    const t = $("pull"), c = plCols(r.head, r.rows, r.nums), fit = plFit(c.head, c.rows, measure, c.tails), nameAt = c.head.indexOf("Product Name");
    const sum = fit ? fit.widths.reduce((a, w) => a + w, 0) : 0;
    t.querySelector("colgroup").replaceChildren(...c.head.map((h, i) => { const e = el("col"); if (fit) e.style.width = (fit.widths[i] / sum * 100).toFixed(3) + "%"; return e; }));
    t.style.setProperty("--pt", (fit ? fit.pt : 9.5) + "pt");
    const cls = (h) => (["Batch", "Seq", "Slip"].indexOf(h) >= 0 ? "b" : "");
    const hr = el("tr"); c.head.forEach((h) => hr.append(el("th", "", h))); t.tHead.replaceChildren(hr);
    t.tBodies[0].replaceChildren(...c.rows.map((x, i) => { const tr = el("tr", r.shade && r.shade[i] ? "band" : ""); x.forEach((v, j) => {
        const tail = j === nameAt && c.tails && c.tails[i] ? c.tails[i] : "";
        if (!tail) { tr.append(el("td", cls(c.head[j]), v)); return; }
        const td = el("td", cls(c.head[j]), v.slice(0, v.length - tail.length)); td.append(el("b", "num", tail)); tr.append(td);
      }); return tr; }));
    const at = new Date().toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
    $("ptitle").textContent = "Pull sheet " + at + " · " + r.orders + " orders · " + r.cards + " cards";
    const tile = (k, v) => { const d = el("div", "tile"); d.append(el("div", "k", k), el("div", "v", v)); return d; };
    $("tiles").replaceChildren(tile("Orders", nf(r.orders)), tile("Cards", nf(r.cards)), tile("Rows", nf(r.rows.length)));
    if (fit) $("tiles").append(tile("Pages", nf(fit.pages)));
    ship(r.ship);
    $("msgs").replaceChildren();
    (r.msgs || []).forEach((m) => {
      if (m.note) { $("msgs").append(el("p", "note", (m.lines || []).join(" "))); return; }
      const c = el("div", "callout"); c.append(el("b", "", m.title || "From the sheet"));
      ((m.details || []).length ? m.details : m.lines || []).forEach((l) => c.append(el("div", "", l)));
      $("msgs").append(c);
    });
    PDFURL = URL.createObjectURL(PDF);
    $("s2").hidden = false;
    say("✓ " + r.orders + " orders, " + r.cards + " cards, sorted. It's in Sheet2 too.", "ok");
  }
  // ---- Pirate Ship: the same labels Ship (1)b makes, as files to upload. Nothing is bought or sent from here. ----
  function ship(s) {
    SHIPURL.forEach((u) => URL.revokeObjectURL(u)); SHIPURL = [];
    const box = $("ship"), x = plShip(s); box.replaceChildren();
    if (x.why) { box.append(el("p", "note", "No Pirate Ship file: " + x.why + ". In the Pull Sheet, Ship ①b Pirate Ship labels makes it.")); return; }
    if (!x.files.length && !x.look.length) { box.append(el("p", "note", "No order needs a Pirate Ship label (" + x.skipped + " stamp orders).")); return; }
    const bar = el("div", "bar"), day = new Date().toLocaleDateString("en-CA");
    x.files.forEach((f) => {
      const a = el("a", "btn", f.name + ": " + f.n + " label" + (f.n === 1 ? "" : "s")), u = URL.createObjectURL(new Blob([f.csv], { type: "text/csv" }));
      SHIPURL.push(u); a.href = u; a.download = f.name + " " + day + ".csv"; bar.append(a);
    });
    if (x.files.length) box.append(bar);
    x.look.forEach((l) => box.append(el("p", "note warn", l)));
    box.append(el("p", "note", x.skipped + " stamp order" + (x.skipped === 1 ? "" : "s") + " left out."));
  }
  $("prt").onclick = () => window.print();
  $("slp").onclick = () => { if (PDFURL) window.open(PDFURL, "_blank"); };
  $("go").onclick = make;

  get(["puUrl", "puKey"]).then((c) => { CFG = c; const on = !!(c.puUrl && c.puKey); $("setup").hidden = on; $("flow").hidden = !on; });
})();
