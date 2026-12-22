/* Stable, local product exclusions shared by the dashboard and its tests. */
(function (root) {
  const normalize = value => String(value || "").normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "").toLowerCase().trim().replace(/\s+/g, " ");
  function keys(deal) {
    const result = [];
    if (deal.canonical_product_id) result.push("canonical:" + deal.canonical_product_id);
    try {
      const url = new URL(deal.url);
      if (/^https?:$/.test(url.protocol)) result.push("url:" + normalize(deal.brand) + "|" +
        normalize(url.hostname.replace(/^www\./, "") + url.pathname.replace(/\/+$/, "")));
    } catch (_) {}
    // Some shops give each color its own URL and SKU. Exact brand + displayed
    // product name intentionally hides those repetitions too (never fuzzy).
    if (normalize(deal.title)) result.push("title:" + normalize(deal.brand) + "|" + normalize(deal.title));
    return result;
  }
  const words = value => normalize(value).replace(/[^a-z0-9]+/g, " ").trim().replace(/\s+/g, " ");
  function matchesPhrase(deal, phrase) {
    const needle = words(phrase);
    if (!needle) return false;
    const text = words([deal.title, deal.category, deal.garment, deal.gear_type].filter(Boolean).join(" "));
    return (" " + text + " ").includes(" " + needle + " ");
  }
  function matchesProduct(deal, record) {
    const current = keys(deal);
    return (record.keys || []).some(key => current.includes(key));
  }
  const optionNames = new Set(["sku", "skuid", "variant", "pid", "asin"]);
  const selectors = new Set([...optionNames, "seller", "smid", "condition", "size", "color"]);
  const keyCache = new WeakMap();
  function exactOfferKey(d) {
    if (keyCache.has(d)) return keyCache.get(d);
    let key = null;
    if (typeof d.sku === "string" && d.sku.trim() &&
        d.source_kind !== "deal_site" && d.source_kind !== "community") {
      try {
        const url = new URL(d.url);
        const query = [...url.searchParams].filter(([k]) => !k.toLowerCase().startsWith("utm_"));
        const bound = query.some(([k, v]) => optionNames.has(k.toLowerCase()) && v);
        const exact = d.price_scope === "variant" || (d.price_scope == null && bound);
        if (exact && /^https?:$/.test(url.protocol) && !url.username && !url.password && !url.hash &&
            query.every(([k]) => selectors.has(k.toLowerCase()))) {
          const parts = url.pathname.split("/").filter(Boolean);
          const marker = parts.findLastIndex(p => ["p", "product", "products", "dp", "item"].includes(p));
          const storefront = parts.slice(0, marker < 0 ? -1 : marker);
          // Preserve the order of repeated selectors. Save only recognized public offer fields.
          query.sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
          key = JSON.stringify([url.origin, storefront, query, d.source ?? "", d.vendor ?? "", d.brand ?? "",
            d.sku, d.condition ?? "", bound ? "" : d.size_label ?? "", bound ? "" : d.color ?? ""]);
        }
      } catch (_) { /* An unbound URL cannot identify a redirected SKU. */ }
    }
    keyCache.set(d, key);
    return key;
  }

  function representatives(rows, parseTime) {
    const groups = new Map(), omitted = new Set();
    for (const row of rows) {
      const key = exactOfferKey(row);
      if (!key) continue;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(row);
    }
    for (const group of groups.values()) {
      if (group.length < 2) continue;
      group.forEach(row => omitted.add(row));
      const times = group.map(row => parseTime(row.checked_at));
      const dated = times.filter(t => t !== null);
      const newest = dated.length ? dated.reduce((max, time) => Math.max(max, time)) : null;
      const latest = group.filter((row, i) => times[i] === newest);
      const facts = row => JSON.stringify([row.sale_price, row.list_price, row.discount_percent, row.currency,
        row.in_stock, row.stock_verified, row.valid_until, row.payable]);
      const first = facts(latest[0]);
      // An undated copy can corroborate; it cannot outrank or contradict the newest check.
      if (group.some((row, i) => (times[i] === null || times[i] === newest) && facts(row) !== first)) continue;
      const rank = row => JSON.stringify([row.id, row.url, row.title]);
      omitted.delete(latest.reduce((best, row) => rank(row) < rank(best) ? row : best));
    }
    return rows.filter(row => !omitted.has(row));
  }

  const excludedDemo = /\b(women['’]?s?|womens|womenswear|woman['’]?s?|ladies|lady['’]?s?|wmns|wmn|w['’]s|female|maternity|girls?|girl['’]?s?|kids?|kid['’]?s?|youth|toddler|boys?|boy['’]?s?|baby(?!\s+banter)|infant|junior|juniors?|big\s+kids?|little\s+kids?|grade\s+school|preschool)\b|\(\s*(?:gs|td|ps)\s*\)/i;
  const excludedUrlDemo = /(?:^|[/_-])(womens?|woman|ladies|wmns|wmn|girls?|kids?|youth|toddler|boys?|baby(?![_-]banter)|infant|juniors?|maternity|petite)(?:[/_-]|$)/i;
  const excludedWomenGarment = /\b(?:bras?|bralettes?|sports?\s+bras?|bikinis?|tankinis?|swimsuits?|swim\s+tops?|skirts?|skorts?|leggings?|bodysuits?|unitards?|crop\s+tops?|blouses?|rompers?|jumpsuits?|tunics?|camisoles?|capris?|peplums?|babydolls?|maternity|sundress(?:es)?|slip\s+dress(?:es)?|wrap\s+dress(?:es)?|maxi\s+dress(?:es)?|midi\s+dress(?:es)?|mini\s+dress(?:es)?|shirt\s+dress(?:es)?|sweater\s+dress(?:es)?|polo\s+dress(?:es)?|golf\s+dress(?:es)?|tennis\s+dress(?:es)?|stilettos?|kitten\s+heels?|ballet\s+flats?|mary\s+janes?|slingbacks?|handbags?|purses?|wristlets?|dress(?:es)?(?![\s-]*(?:shirts?|pants?|trousers?|sweatpants?|shoes?|socks?|belts?|boots?|oxfords?|loafers?|derb(?:y|ies)|tartan|casual|blue|navy|black|grey|gray|white|khaki|chino|watch|code|up|down|ing)))\b/i;
  const excludedSkuPrefix = /^(?:WMN|WM-|WS-|WNS|WOM|W\d{4,}\b)/i;
  const excludedSizeLabel = /^(?:w['’]?s?\s*[-]?\s*(?:xxs|xs|s|m|l|xl|xxl|\d{1,2}(?:\.5)?)|w\d{1,2}(?:\.5)?|female|women'?s?|womens|ladies|girls?|kids?|youth|\d{1,2}(?:\.5)?\s*(?:gs|td|ps|y))$|\b(?:tall|petite|husky)\b/i;
  const excludedFit = /\b(?:tall|petite|husky)\b|big\s*&?\s*(?:and\s+)?tall/i;
  const excludedOwnerOptOut = /\b(?:wallets?|bifolds?|trifolds?|card\s*holders?|cardholders?|money\s*clips?|keyboards?|keycaps?|sunglasses|eyeglasses|reading\s+glasses|magsafe\s+(?:phone\s+)?cases?|snap\s+cases?|phone\s+cases?|iphone\s+(?:\d+\s+)?(?:pro\s+)?(?:max\s+)?(?:plus\s+)?(?:mini\s+)?cases?|airpods?\s+(?:pro\s+)?cases?|earbuds?\s+cases?|galaxy\s+s\d+\s+cases?|pixel\s+\d+\s+cases?)\b|(?<!for\s)\bimac\b|(?<!for\s)\bmacbook\s*air\b|\b(?:studio|pro)\s*display\s*xdr\b|\bmac(?:book)?\b.*\bintel\b/i;
  const mensSignal = /\bmen'?s?\b|\bmens\b|\bmale\b/i;
  const gearFootwear = /\b(boots?|shoes?|sneakers?|sandals?|loafers?|oxfords?|clogs?|moccasins?|footwear|slippers?)\b/i;
  const gearClothing = /\b(?:dress(?:es)?|jackets?|coats?|parkas?|anoraks?|raincoats?|windbreakers?|pants?|workpants?|sweatpants?|trousers?|jeans|leggings?|tights?|joggers?|shorts?|sweatshorts?|boardshorts?|skirts?|skorts?|shirts?|t-?shirts?|tees?|polos?|henleys?|flannels?|blouses?|tunics?|hoodies?|hoody|sweaters?|sweatshirts?|cardigans?|pullovers?|fleeces?|quarter[- ]?zips?|1\/4[- ]?zips?|half[- ]?zips?|1\/2[- ]?zips?|q[- ]?zips?|mock[- ]?necks?|tank\s+tops?|crop\s+tops?|crew\s+tops?|base\s*layers?|bibs?|overalls?|rompers?|jumpsuits?|bodysuits?|unitards?|capris?|bras?|bralettes?|bikinis?|tankinis?|swimsuits?|swim\s+trunks?|underwear|boxers?|briefs?|socks?|gloves?|mittens?|(?<!weight\s)(?<!weighted\s)(?<!life\s)(?<!hydration\s)(?<!tactical\s)(?<!safety\s)vests?)\b(?!\s*(?:garment\s+)?(?:bags?|carriers?|cases?|covers?|hangers?|kits?|organi[sz]ers?|storage|shoes?|boots?|pockets?|straps?|packs?)\b)/i;
  const gearBagSafe = /\b(?:bag|pack|carrier|case|cover|kit|organizer|storage|weight\s+vest)\b/i;

  function urlPath(raw) {
    const clean = String(raw || "").split("?")[0].split("#")[0];
    try { return new URL(clean).pathname; } catch (_) { return clean; }
  }

  function isExcludedAudienceOrGearClothing(deal) {
    if (!deal || typeof deal !== "object") return false;
    const title = String(deal.title || "");
    const category = String(deal.category || "");
    const path = urlPath(deal.url);
    const pathWords = path.replace(/[/_\-]+/g, " ");
    const sizeLabel = String(deal.size_label || "").trim();
    const sku = String(deal.sku || "").trim();
    const haystack = [title, category, pathWords, sizeLabel].join(" ");
    if (excludedDemo.test(haystack) || excludedUrlDemo.test(path)) return true;
    if (excludedWomenGarment.test(title + " " + pathWords)) return true;
    if (excludedFit.test(title)) return true;
    if (excludedOwnerOptOut.test(title)) return true;
    if (sizeLabel && excludedSizeLabel.test(sizeLabel)) return true;
    if (sku && excludedSkuPrefix.test(sku) && !mensSignal.test(title + " " + pathWords)) return true;
    if ((deal.vertical || "apparel") === "gear") {
      if (gearFootwear.test(title) || gearClothing.test(title)) return true;
      if (gearClothing.test(pathWords) && !gearBagSafe.test(pathWords)) return true;
    }
    return false;
  }

  function isExcludedKickstarter(project) {
    if (!project || typeof project !== "object") return false;
    const text = String(project.name || "") + " " + String(project.blurb || "");
    return excludedDemo.test(text) || excludedWomenGarment.test(text) || excludedOwnerOptOut.test(text);
  }

  const api = { normalize, keys, words, matchesPhrase, matchesProduct, exactOfferKey, representatives, isExcludedAudienceOrGearClothing, isExcludedKickstarter };
  if (typeof module !== "undefined") module.exports = api;
  else root.DealPreferences = api;
})(typeof window === "undefined" ? globalThis : window);
