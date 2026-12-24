// CN / KR prices, the parts that run INSIDE TCGplayer's Pricing page (world MAIN), injected by photo.js only after Derek's click
// and countdown. TCGplayer's CSV import skips photo listings, so a price goes the way the page's own Save button sends it
// (main-built.31401.js, updateInventory): productsearch lists the photo listings, updateinventory saves one.
// updateinventory also carries the listing's quantity, so the listing is read again right before each save and its own number
// goes back unchanged. One listing per call. No listener, no timer; never Staged, never Clear, never Move to Live.

/** His photo listings as Live holds them now. a.restore: also puts the page's last search back (TCGplayer remembers filters). */
function ptTcgRead(a) {
  const $ = window.jQuery, cfg = window.config && window.config["pricing-settings"];
  if (location.hostname !== "store.tcgplayer.com" || !/^\/admin\/pricing\/?$/i.test(location.pathname)) return Promise.resolve({ ok: false, why: "not the Seller Portal Pricing page (signed out?)" });
  if (!$ || !cfg || cfg.type !== "Pricing" || !cfg.searchParams) return Promise.resolve({ ok: false, why: "the Pricing page didn't load its settings (signed out, or TCGplayer changed the page)" });
  if (cfg.isSecondChannelEnabled) return Promise.resolve({ ok: false, why: "your account has a second sales channel: this page doesn't handle it" });
  const search = (model) => new Promise((res, rej) => { $.ajax({ type: "POST", url: "/admin/pricing/productsearch", data: { model, type: "Pricing" }, dataType: "json", timeout: 60000 }).done(res).fail((x) => rej(new Error("TCGplayer's search: " + (x && x.status ? "HTTP " + x.status : "no answer")))); });
  const base = { SearchValue: "", OnlyMyPrices: true, LanguageId: 0, SetNameId: 0, IsStaged: false, NewSearch: false, ListingType: 1, StockType: 1,
    SelectedConditions: [0], SelectedPrintings: [0], SelectedRarities: [0], PriceRangeOption: 2, PriceRangeFrom: "", PriceRangeTo: "" };
  return (async () => {
    const items = [];
    try {
      for (const cat of [3, 85]) {   // Pokemon, Pokemon Japan
        for (let page = 1, pages = 1; page <= pages && page <= 10; page++) {
          const r = await search(Object.assign({}, base, { CategoryId: cat, Page: page, ItemsPerPage: 250 }));
          if (!r || r.HasError || !Array.isArray(r.ItemsOnCurrentPage)) return { ok: false, why: "TCGplayer's search gave no list" };
          pages = Number(r.TotalPageCount) || 1;
          for (const x of r.ItemsOnCurrentPage) {
            if (x.StorePriceCustomId == null) continue;
            const pr = (x.Prices || []).filter((p) => p.ChannelId === 0)[0];
            items.push({ id: "C-" + x.StorePriceCustomId, title: String(x.Title || ""), price: pr ? Number(pr.Price) : null, qty: Number(x.Quantity) || 0 });
          }
        }
      }
      if (a && a.restore) {
        const p = cfg.searchParams;
        try { await search({ SearchValue: p.searchValue || "", OnlyMyPrices: !!p.onlyMyPrices, CategoryId: p.categoryId, LanguageId: p.selectedLanguage, SetNameId: p.setNameId, IsStaged: false, Page: 1, ItemsPerPage: 25, NewSearch: false,
          ListingType: p.listingType || 0, StockType: p.stockType || 0, SelectedConditions: p.selectedConditions || [0], SelectedPrintings: p.selectedPrintings || [0], SelectedRarities: p.selectedRarities || [0], PriceRangeOption: 2, PriceRangeFrom: p.priceRangeFrom || "", PriceRangeTo: p.priceRangeTo || "" }); } catch (_) { /* only the remembered filter */ }
      }
      return { ok: true, items };
    } catch (e) { return { ok: false, why: e.message }; }
  })();
}

/** One listing: read it, compare with the review, save the price. -> {ok} | {ok:false, skip, why} (nothing sent) | {ok:false, sent:true, why}. */
function ptTcgSave(a) {
  const $ = window.jQuery, cfg = window.config && window.config["pricing-settings"], c = (x) => Math.round(Number(x) * 100);
  if (location.hostname !== "store.tcgplayer.com" || !/^\/admin\/pricing\/?$/i.test(location.pathname) || !$ || !cfg || cfg.type !== "Pricing" || cfg.isSecondChannelEnabled) return Promise.resolve({ ok: false, why: "not the Seller Portal Pricing page" });
  if (!/^C-\d+$/.test(a.id) || !(a.nw >= 0.5) || !(a.nw <= 2000) || !/\b(chinese|korean)\b/i.test(a.title) || /\b(psa|cgc|bgs|sgc|tag|ace)\s*\d|graded|slab/i.test(a.title)) return Promise.resolve({ ok: false, why: "not a Chinese or Korean photo listing, or not a usable price" });
  const post = (url, data, json) => new Promise((res, rej) => { $.ajax(Object.assign({ type: "POST", url, data, timeout: 60000 }, json ? { dataType: "json" } : { dataType: "text" })).done(res).fail((x) => rej(new Error(url.split("/").pop() + ": " + (x && x.status ? "HTTP " + x.status : "no answer")))); });
  return (async () => {
    let sent = false;
    try {
      let x = null, twice = false;
      for (const cat of [3, 85]) for (let page = 1, pages = 1; !x && page <= pages && page <= 10; page++) {
        const r = await post("/admin/pricing/productsearch", { model: { SearchValue: "", OnlyMyPrices: true, CategoryId: cat, LanguageId: 0, SetNameId: 0, IsStaged: false, Page: page, ItemsPerPage: 250, NewSearch: false, ListingType: 1, StockType: 1,
          SelectedConditions: [0], SelectedPrintings: [0], SelectedRarities: [0], PriceRangeOption: 2, PriceRangeFrom: "", PriceRangeTo: "" }, type: "Pricing" }, true);
        if (!r || r.HasError || !Array.isArray(r.ItemsOnCurrentPage)) return { ok: false, why: "TCGplayer's search gave no list" };
        pages = Number(r.TotalPageCount) || 1;
        const hit = r.ItemsOnCurrentPage.filter((y) => "C-" + y.StorePriceCustomId === a.id);
        if (hit.length > 1) twice = true;
        x = hit[0] || null;
      }
      if (twice) return { ok: false, why: "TCGplayer lists it twice" };
      if (!x) return { ok: false, skip: true, why: "not in stock any more" };
      const pr = (x.Prices || []).filter((p) => p.ChannelId === 0);
      if (pr.length !== 1 || !x.ProductId || !x.ProductConditionId || !x.ConditionId || !x.CategoryName || typeof x.Quantity !== "number") return { ok: false, why: "TCGplayer's answer looks different from what this page knows" };
      if (String(x.Title || "").trim() !== String(a.title).trim()) return { ok: false, skip: true, why: "its title changed since the review" };
      if (c(pr[0].Price) !== c(a.old)) return { ok: false, skip: true, why: "its price changed since the review" };
      if (x.Quantity < 1 || x.Quantity !== Math.floor(x.Quantity) || x.Quantity > a.qty) return { ok: false, skip: true, why: "its copies changed since the review" };
      if (Number(x.AddQty) || (pr[0].StagedPrice && c(pr[0].StagedPrice) !== c(pr[0].Price))) return { ok: false, skip: true, why: "it has a change waiting in Staged" };
      sent = true;
      await post("/admin/pricing/updateinventory", { productQuantityPrices: [{ ProductId: x.ProductId, ProductName: x.ProductName, AddToQuantity: 0, ConditionQuantityPrices: [{
        ProductConditionId: x.ProductConditionId, ConditionId: x.ConditionId, ChannelId: 0, CategoryName: x.CategoryName, Quantity: x.Quantity, Price: Number(a.nw), ExistingQuantity: 0,
        StorePriceCustomId: x.StorePriceCustomId, ReserveQuantity: Number(pr[0].ReserveQuantity) || 0 }] }], type: "Pricing", isStaged: false });
      return { ok: true, qty: x.Quantity };
    } catch (e) { return { ok: false, sent, why: e.message }; }
  })();
}
