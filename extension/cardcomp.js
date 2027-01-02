// Runs on the CardComp page. copyAmt() posts {type:"cardcomp-bid", amount} to its own window;
// forward it to the extension and post the result back so the tapped bid can say "Whatnot $X".
window.addEventListener("message", (e) => {
  if (e.source !== window || e.origin !== location.origin) return;
  const d = e.data;
  if (d && /^cardcomp-auto-(hello|config|match|outcome|read)$/.test(d.type || "")) { try { chrome.runtime.sendMessage(d, () => chrome.runtime.lastError); } catch (_) {} return; }   // RECOG app -> extension
  if (d && d.type === "cardcomp-auto-img") { try { chrome.runtime.sendMessage(d, (r) => window.postMessage(Object.assign({}, chrome.runtime.lastError ? { ok: false, why: chrome.runtime.lastError.message } : r, { type: "cardcomp-auto-img-ack", key: d.key, n: d.n }), location.origin)); } catch (_) {} return; }   // RECOG picture match (the reading's key / n win)
  if (d && d.type === "cardcomp-tcg-post") { try { chrome.runtime.sendMessage(d, (r) => window.postMessage(Object.assign({}, chrome.runtime.lastError ? { ok: false, err: chrome.runtime.lastError.message } : r, { type: "cardcomp-tcg-post-ack", req: d.req }), location.origin)); } catch (_) {} return; }   // Chinese copy prices
  if (d && d.type === "cardcomp-scout-live-get") { try { chrome.runtime.sendMessage(d, (r) => window.postMessage(Object.assign({}, chrome.runtime.lastError ? { ok: false } : r, { type: "cardcomp-scout-live-get-ack", req: d.req }), location.origin)); } catch (_) {} return; }   // SCOUT Live now list
  if (d && d.type === "cardcomp-scout-refresh") { try { chrome.runtime.sendMessage(d, (r) => window.postMessage(Object.assign({}, chrome.runtime.lastError ? { ok: false } : r, { type: "cardcomp-scout-refresh-ack", req: d.req }), location.origin)); } catch (_) {} return; }   // SCOUT Live now: Refresh
  if (d && d.type === "cardcomp-inv-get") { try { chrome.runtime.sendMessage(d, (r) => window.postMessage(Object.assign({}, chrome.runtime.lastError ? { ok: false } : r, { type: "cardcomp-inv-get-ack", req: d.req }), location.origin)); } catch (_) {} return; }   // listed copies (pricing-bg.js)
  if (d && d.type === "cardcomp-reads-get") { try { chrome.runtime.sendMessage(d, (r) => window.postMessage(Object.assign({}, chrome.runtime.lastError ? { ok: false, why: chrome.runtime.lastError.message } : r, { type: "cardcomp-reads-get-ack", req: d.req }), location.origin)); } catch (_) {} return; }   // confirm-wins queue: phone scans
  if (d && d.type === "cardcomp-purchases-save") { try { chrome.runtime.sendMessage(d, (r) => window.postMessage(Object.assign({}, chrome.runtime.lastError ? { ok: false, why: chrome.runtime.lastError.message } : r, { type: "cardcomp-purchases-save-ack", req: d.req }), location.origin)); } catch (_) {} return; }   // the Pull Sheet's purchases.csv
  if (d && d.type === "cardcomp-budget-get") { try { chrome.runtime.sendMessage(d, (r) => window.postMessage(Object.assign({}, chrome.runtime.lastError ? { ok: false, why: chrome.runtime.lastError.message } : r, { type: "cardcomp-budget-get-ack", req: d.req }), location.origin)); } catch (_) {} return; }   // GOALS monthly budget
  if (d && /^cardcomp-bidset-(get|save)$/.test(d.type || "")) { try { chrome.runtime.sendMessage(d, (r) => window.postMessage(Object.assign({}, chrome.runtime.lastError ? { ok: false, why: chrome.runtime.lastError.message } : r, { type: d.type + "-ack", req: d.req }), location.origin)); } catch (_) {} return; }   // BIDSET bid settings shared with the phone
  if (d && d.type === "cardcomp-locs-get") { try { chrome.runtime.sendMessage(d, (r) => window.postMessage(Object.assign({}, chrome.runtime.lastError ? { ok: false, why: chrome.runtime.lastError.message } : r, { type: "cardcomp-locs-get-ack", req: d.req }), location.origin)); } catch (_) {} return; }   // confirm-wins queue: uncosted stack cards
  if (d && d.type === "cardcomp-scan-pics") { try { chrome.runtime.sendMessage(d, (r) => window.postMessage(Object.assign({}, chrome.runtime.lastError ? { ok: false, why: chrome.runtime.lastError.message } : r, { type: "cardcomp-scan-pics-ack", req: d.req }), location.origin)); } catch (_) {} return; }   // confirm-wins queue: scan pictures
  if (d && d.type === "cardcomp-tcg-skus") { try { chrome.runtime.sendMessage(d, (r) => window.postMessage(Object.assign({}, chrome.runtime.lastError ? { ok: false, skus: {} } : r, { type: "cardcomp-tcg-skus-ack", req: d.req }), location.origin)); } catch (_) {} return; }   // purchases export
  if (d && d.type === "cardcomp-tcg-fast") { try { chrome.runtime.sendMessage(d, (r) => window.postMessage(Object.assign({}, chrome.runtime.lastError ? { ok: false, errs: [chrome.runtime.lastError.message] } : r, { type: "cardcomp-tcg-fast-ack", req: d.req }), location.origin)); } catch (_) {} return; }
  if (d && (d.type === "cardcomp-live-save" || d.type === "cardcomp-log-save" || d.type === "cardcomp-open-bg" || d.type === "cardcomp-scout-sellers")) { try { chrome.runtime.sendMessage(d, () => chrome.runtime.lastError); } catch (_) {} return; }
  if (d && d.type === "cardcomp-snapshot") { try { chrome.runtime.sendMessage(d, (r) => window.postMessage(Object.assign({ type: "cardcomp-snapshot-ack" }, chrome.runtime.lastError ? { ok: false, why: chrome.runtime.lastError.message } : r), location.origin)); } catch (_) {} return; }
  if (d && (d.type === "cardcomp-log-prune" || d.type === "cardcomp-log-read" || d.type === "cardcomp-log-export" || d.type === "cardcomp-log-edit")) {
    try { chrome.runtime.sendMessage(d, (r) => window.postMessage(Object.assign({ type: d.type + "-ack", req: d.req }, chrome.runtime.lastError ? { ok: false, why: chrome.runtime.lastError.message } : r), location.origin)); } catch (_) {}
    return;
  }
  if (d && d.type === "cardcomp-status") {
    try { chrome.runtime.sendMessage(d, (r) => { if (!chrome.runtime.lastError && r) window.postMessage({ type: "cardcomp-status-ack", whatnot: !!r.whatnot, store: !!r.store }, location.origin); }); } catch (_) {}
    return;
  }
  if (!d || (d.type !== "cardcomp-bid" && d.type !== "cardcomp-prebid")) return;
  try {
    chrome.runtime.sendMessage(d, (r) => {
      const err = chrome.runtime.lastError;
      window.postMessage({ type: d.type + "-ack", ok: !!(r && r.ok) && !err, why: err ? err.message : (r && r.why), listing: r && typeof r.listing === "string" ? r.listing.slice(0, 60) : "" }, location.origin);
    });
  } catch (_) {
    window.postMessage({ type: d.type + "-ack", ok: false, why: "extension reloaded, refresh CardComp" }, location.origin);
  }
});

// Hello, so CardComp can label the bid chips "this bid goes into Whatnot".
window.postMessage({ type: "cardcomp-ext-ready" }, location.origin);
chrome.runtime.onMessage.addListener((msg) => { if (msg && /^cardcomp-(tcg-price|lot|lot-end|prebid-state)$/.test(msg.type)) window.postMessage(msg, location.origin); });
chrome.runtime.onMessage.addListener((msg) => { if (msg && /^cardcomp-auto(-state|-adopt|-watch|-readack)?$/.test(msg.type)) window.postMessage(msg, location.origin); });   // RECOG extension -> app
