// Intake, Part 2: the one call that runs INSIDE TCGplayer's Pricing page for intake and not for a price update: Clear Staged,
// the page's own "Clear Staged" button (POST /admin/pricing/clearstagedinventory type=Pricing, from Derek's capture of
// batch 81, 2026-12-21). intake.js injects it with chrome.scripting (world MAIN) only after his click and countdown, and only
// after it has checked that Staged holds exactly this batch (the cards, copies and prices it just read) and saved a copy of
// it. Self-contained: chrome.scripting copies the function's source into the page. No listener, no timer.

/** Clears Staged. -> { ok } or { ok:false, why } */
function inTcgClear() {
  const $ = window.jQuery;
  if (location.hostname !== "store.tcgplayer.com" || !/^\/admin\/pricing\/?$/i.test(location.pathname)) return Promise.resolve({ ok: false, why: "not the Seller Portal Pricing page" });
  if (!$) return Promise.resolve({ ok: false, why: "the Pricing page's tools (jQuery) are missing: TCGplayer changed the page" });
  return new Promise((resolve) => {
    $.ajax({ type: "POST", url: "/admin/pricing/clearstagedinventory", data: { type: "Pricing" }, timeout: 120000 })
      .done(() => resolve({ ok: true }))
      .fail((x, s) => resolve({ ok: false, why: "Clear Staged failed (" + (x && x.status ? "HTTP " + x.status : s || "no answer") + ")" }));
  });
}
