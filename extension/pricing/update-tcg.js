// Price update, phase 2: the parts that run INSIDE TCGplayer's Pricing page (store.tcgplayer.com/admin/pricing), injected by
// update.js with chrome.scripting (world MAIN) only after Derek's click and countdown on the Price update page. Each function is
// self-contained (chrome.scripting copies the function's source into the page). They use the page's own jQuery, Papa Parse and
// TCGplayer's own CSV converter (pricing-web-worker.js), so a row is turned into an update exactly as "Import to Staged" does.
// Calls (from TCGplayer's main-built.31401.js and Derek's capture, 2026-12-19): initializeexportcsv -> uploadexportcsv in
// batches of 750 -> finalizeexportcsv (= Import to Staged), rollbackexportcsv on a failure, movetolive scope 3 = this upload.
// Nothing here runs by itself: no listener, no timer. Every step checks the answer and stops at the first surprise.

/** Step 1, no writes: TCGplayer's converter reads the file. Returns { ok, list } (the staged-price objects) or { ok:false, why }. */
function puTcgConvert(a) {
  return new Promise((resolve) => {
    const done = (x) => { try { w && w.terminate(); } catch (_) { /* gone */ } clearTimeout(t); resolve(x); };
    let w = null;
    const t = setTimeout(() => done({ ok: false, why: "TCGplayer's converter didn't answer in 90 s" }), 90000);
    if (location.hostname !== "store.tcgplayer.com" || !/^\/admin\/pricing\/?$/i.test(location.pathname)) return done({ ok: false, why: "not the Seller Portal Pricing page (" + location.href + ")" });
    const cfg = window.config && window.config["pricing-settings"];
    if (!cfg) return done({ ok: false, why: "the Pricing page didn't load its settings (signed out?)" });
    if (cfg.type !== "Pricing") return done({ ok: false, why: "the page is in " + cfg.type + " mode, not Pricing" });
    if (cfg.isSecondChannelEnabled) return done({ ok: false, why: "your account has a second sales channel (My Store Price): this update doesn't handle it" });
    if (!window.Papa || !window.jQuery) return done({ ok: false, why: "the Pricing page's tools (Papa Parse, jQuery) are missing: TCGplayer changed the page" });
    const imported = [];
    let parsed = false;
    window.Papa.parse(a.csv, { header: true, skipEmptyLines: true, step: (row) => { imported.push(row); }, complete: () => { parsed = true; } });
    if (!parsed && !imported.length) return done({ ok: false, why: "TCGplayer's CSV reader read nothing" });
    try { w = new Worker("/admin/scripts/pricing/pricing-web-worker.js"); } catch (e) { return done({ ok: false, why: "couldn't start TCGplayer's converter: " + e.message }); }
    w.onerror = (e) => done({ ok: false, why: "TCGplayer's converter failed: " + (e.message || "error") });
    w.onmessage = (e) => {
      const d = e.data || {};
      if (d.message !== "processdone") return;
      let list;
      try { list = (d.content || []).map((x) => (typeof x === "string" ? JSON.parse(x) : x)); } catch (err) { return done({ ok: false, why: "TCGplayer's converter answered something unreadable" }); }
      done({ ok: true, list, rows: imported.length });
    };
    w.postMessage({ message: "process", content: imported, origin: cfg.type, settings: JSON.parse(JSON.stringify(cfg)) });
  });
}

/** Step 2, writes Staged: init, batches of 750 one at a time, finalize. Any failure rolls the upload back. -> { ok, id, count, messages } */
function puTcgUpload(a) {
  const $ = window.jQuery;
  const post = (url, data) => new Promise((res, rej) => {
    $.ajax({ type: "POST", url, data, dataType: "json", timeout: 120000 })
      .done((r) => res(r)).fail((x, s) => rej(new Error(url.split("/").pop() + ": " + (x && x.status ? "HTTP " + x.status : s || "failed"))));
  });
  if (location.hostname !== "store.tcgplayer.com" || !/^\/admin\/pricing\/?$/i.test(location.pathname)) return Promise.resolve({ ok: false, why: "not the Seller Portal Pricing page" });
  if (!$ || !Array.isArray(a.list) || !a.list.length) return Promise.resolve({ ok: false, why: "nothing to upload" });
  return (async () => {
    let id = 0;
    const rollback = async (why) => {
      if (id) { try { await post("/admin/pricing/rollbackexportcsv", { stagedPricingUploadId: id, type: "Pricing" }); return { ok: false, why: why + " (the upload was rolled back)", id }; } catch (_) { return { ok: false, why: why + ". Rolling it back also failed: open Staged on the Pricing page and clear it.", id, staged: true }; } }
      return { ok: false, why };
    };
    try {
      const init = await post("/admin/pricing/initializeexportcsv", { filename: a.filename, type: "Pricing" });
      id = init && init.StagedPricingUploadId;
      if (!id) return { ok: false, why: "TCGplayer didn't start the upload" };
      let count = 0; const messages = [], refused = []; let decom = 0;
      for (let i = 0; i < a.list.length; i += 750) {
        const chunk = a.list.slice(i, i + 750);
        const r = await post("/admin/pricing/uploadexportcsv", { data: chunk, stagedPricingUploadId: id, fileName: a.filename, type: "Pricing" });
        if (!r || r.Success !== true) return await rollback("TCGplayer refused batch " + (i / 750 + 1) + ((r && r.Messages && r.Messages.length) ? ": " + r.Messages.slice(0, 3).join("; ") : ""));
        const n = Number(r.SuccessfulProductCount) || 0;
        // a card TCGplayer names as "<id> does not match product details" is refused alone; any other shortfall stops the run
        const ids = {}; chunk.forEach((x) => { ids[String(x.ProductConditionId)] = 1; });
        const named = [];
        (r.Messages || []).forEach((m) => { messages.push(String(m)); const x = /^\s*(\S+)\s+does not match/i.exec(String(m)); if (x && ids[x[1]] && named.indexOf(x[1]) < 0) named.push(x[1]); });
        (r.DecommissionedProductErrors || []).forEach((x) => { decom += (x && x.Count) || 0; });
        if (n !== chunk.length - named.length) return await rollback("TCGplayer took " + n + " of " + chunk.length + " prices in batch " + (i / 750 + 1) + (r.Messages && r.Messages.length ? " (" + r.Messages.slice(0, 3).join("; ") + ")" : ", without saying why") + (decom ? ", " + decom + " retired product(s)" : ""));
        count += n; named.forEach((x) => refused.push(x));
      }
      const fin = await post("/admin/pricing/finalizeexportcsv", { stagedPricingUploadId: id, productCount: count, type: "Pricing" });
      if (!fin || (fin.success !== true && fin.Success !== true)) return await rollback("TCGplayer didn't finish the upload");
      return { ok: true, id, count, messages, refused };
    } catch (e) { return await rollback(e.message); }
  })();
}

/** Step 3, writes Live: Move to Live for this one upload (scope 3), the way the page's own dialog does. -> { ok, res } */
function puTcgMove(a) {
  const $ = window.jQuery;
  if (location.hostname !== "store.tcgplayer.com" || !/^\/admin\/pricing\/?$/i.test(location.pathname)) return Promise.resolve({ ok: false, why: "not the Seller Portal Pricing page", pre: true });
  if (!$ || !$.connection || !$.connection.pricingHub || !$.connection.hub) return Promise.resolve({ ok: false, why: "the page's Move to Live connection is missing: TCGplayer changed the page", pre: true });
  if (!(Number(a.id) > 0)) return Promise.resolve({ ok: false, why: "no upload to move", pre: true });
  return new Promise((resolve) => {
    const proxy = $.connection.pricingHub;
    proxy.client.onUpdate = proxy.client.onUpdate || function () {};
    proxy.client.onStatus = proxy.client.onStatus || function () {};
    let started = false;
    const go = () => {
      if (started) return; started = true;
      $.ajax({ type: "POST", url: "/admin/pricing/movetolive", dataType: "json", timeout: 600000,
        data: { scope: 3, connectionId: $.connection.hub.id, stagedPricingUploadId: a.id, type: "Pricing" } })
        .done((r) => { try { $.connection.hub.stop(); } catch (_) { /* fine */ } resolve({ ok: true, res: { success: (r && r.Success || []).length, warning: (r && r.Warning || []).slice(0, 20).map(String), error: (r && r.Error || []).slice(0, 20).map((x) => (typeof x === "string" ? x : JSON.stringify(x))), update: (r && r.Update || []).length } }); })
        .fail((x) => { try { $.connection.hub.stop(); } catch (_) { /* fine */ } resolve({ ok: false, status: (x && x.status) || 0, why: "Move to Live failed (" + (x && x.responseText ? String(x.responseText).slice(0, 120) : x && x.status ? "HTTP " + x.status : "no answer") + ")" }); });
    };
    // the page's own dialog starts the progress connection first and moves even when it fails (it only loses the progress bar)
    try { $.connection.hub.start().always(go); } catch (_) { go(); }
    setTimeout(go, 20000);
  });
}
