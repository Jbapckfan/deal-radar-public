/* Optional Discover index and explicit, same-origin store search. No owner-feed state. */
(function () {
  const PAGE_SIZE = 30;
  const PHOTO_CDNS = new Set(["cdn.shopify.com", "store.storeimages.cdn-apple.com", "store.storeimages.apple.com",
    "img.itch.zone", "cdn-ext.fanatical.com", "cdn.bsky.app", "cdn.mos.cms.futurecdn.net", "9to5toys.com", "cdn-shop.adafruit.com", "d.dlnws.com",
    "shared.fastly.steamstatic.com", "cdn.cloudflare.steamstatic.com", "images.gog-statics.com", "images.greenmangaming.com", "sttc.gamersgate.com",
    "cdn.allyouplay.com", "cdn.fanatical.com", "cdn1.epicgames.com", "www.indiegalacdn.com"]);
  const DAY_MS = 86400000;
  const SPOTLIGHT_LANES = new Map([["tech", "Tech"], ["games", "Video games"], ["cool", "Cool finds"],
    ["edc", "Everyday carry"], ["camping", "Camping"], ["fandom", "Sci-fi & fandom"]]);
  const INTEREST_LABELS = new Map([...SPOTLIGHT_LANES, ["cycling", "Cycling"]]);
  const interestModes = new Map([
    ["edc", "edc"], ["edc gear", "edc"], ["everyday carry", "edc"], ["camping", "camping"],
    ["camping gear", "camping"], ["sci fi", "fandom"], ["sci fi gear", "fandom"],
    ["sci fi clothing", "fandom"], ["nerdy gear", "fandom"], ["fan gear", "fandom"], ["fandom", "fandom"],
    ["gadgets", "tech"], ["maker tech", "tech"], ["cycling", "cycling"], ["bikes", "cycling"], ["bike parts", "cycling"],
  ]);
  const SPOTLIGHT_STATES = new Map([
    ["new", ["New to Spotlight", 0]], ["price_drop", ["Price dropped", 0]],
    ["baseline", ["First scan baseline", 1]], ["unchanged", ["Seen before", 2]],
    ["current", ["Current promotion", 2]], ["archive", ["Earlier scan", 3]],
  ]);
  const SOURCE_LABELS = new Map([
    ["api", "API response"], ["feed", "Feed response"], ["scrape", "Storefront response"],
    ["ok", "Search completed"], ["blocked", "Blocked"], ["stale", "Stale"],
    ["partial", "Partial catalog response"], ["unconfirmed_catalog", "Merchant catalog unconfirmed"],
    ["not_attempted", "Not attempted"], ["held", "Held"], ["error", "Unavailable"],
    ["rate_limited", "Rate limited"], ["timeout", "Search timed out"], ["cooldown", "Cooling down"],
    ["disabled", "Disabled"], ["crawl_delay", "Store pacing limit"], ["unavailable", "Unavailable"],
    ["invalid_response", "Unreadable catalog"], ["response_too_large", "Catalog response too large"],
    ["disabled", "Disabled"], ["unavailable", "Unavailable"], ["cooldown", "Waiting to retry"],
    ["rate_limited", "Rate limited"], ["crawl_delay", "Waiting for crawl interval"],
    ["invalid_response", "Unrecognized response"], ["response_too_large", "Response exceeded scan limits"],
  ]);
  // Static copy of deal_radar.pinned_searches.RULES for standalone reports.
  const PIN_RULES = [
    {
      "label": "pocket thermal camera",
      "must": [
        "\\b(?:thermal (?:imaging )?(?:camera|imager)|infrared (?:thermal )?imager|flir c5)\\b",
        "\\b(?:pocket\\w*|compact|flir c5)\\b"
      ],
      "reject": "\\b(?:cases?|pouches|holsters?|mounts?|replacement|protectors?)\\b"
    },
    {
      "label": "USB-C soldering iron",
      "must": [
        "\\b(?:soldering (?:iron|pen)|pinecil)\\b",
        "\\b(?:usb (?:type )?c|type c|pinecil)\\b"
      ],
      "reject": "\\b(?:tips?|cables?|holders?|stands?|cases?|sleeves?|replacement|power suppl\\w*|adapters?)\\b"
    },
    {
      "label": "mini PC with dual 2.5 GbE",
      "models": [
        "minisforum nab6 lite",
        "minisforum um890 pro"
      ],
      "must": [
        "\\b(?:mini (?:pc|computer|desktop)|minipc|nuc)\\b",
        "\\b(?:(?:dual |two |2\\s*x\\s*|2 ports? )(?:(?:port|lan|ethernet) )?2\\.5\\s*g(?:be|b(?:ps|it)?|igabit|ig)?\\b|2\\.5\\s*g(?:be|b(?:ps|it)?|igabit|ig)?\\s*(?:(?:ethernet|lan|rj45|ports?)\\s*)*(?:x\\s*2|dual ports?))\\b"
      ],
      "reject": "\\b(?:mounts?|brackets?|cases?|adapters?|docks?)\\b"
    },
    {
      "label": "portable OLED monitor",
      "must": [
        "\\b(?:portable|travel)\\b",
        "\\b(?:oled|amoled)\\b",
        "\\b(?:monitors?|displays?|screens?)\\b"
      ],
      "reject": "\\b(?:cases?|covers?|sleeves?|stands?|replacement|protectors?|modules?|development boards?)\\b|^(?!.*\\bmonitor\\b).*\\b(?:laptops?|tablets?)\\b"
    },
    {
      "label": "rechargeable camp lantern",
      "models": [
        "alpenglow family pack",
        "alpenglow multipack",
        "luci original 3 pack"
      ],
      "must": [
        "\\b(?:lanterns?|alpenglow (?:mini|250|500))\\b",
        "\\b(?:rechargeable|usb (?:c |powered )?(?:re)?charg\\w*|alpenglow (?:mini|250|500))\\b",
        "\\b(?:camp\\w*|outdoors?|backpacking|alpenglow (?:mini|250|500))\\b"
      ],
      "reject": "\\b(?:cases?|hooks?|replacement|stands?|batteries|chargers?|shades?)\\b"
    },
    {
      "label": "two-person tent under $250",
      "must": [
        "\\btents?\\b",
        "\\b(?:(?:2|two) (?:person|people|man)|2p|(?:sleeps|capacity) (?:2|two))\\b"
      ],
      "reject": "^(?!.*\\btent\\s+(?:with|and|\\+|&|w/)\\s+(?:an? |included )?footprint\\b).*\\bfootprints?\\b|\\b(?:replacement|groundsheets?|ground cloth|stuff sacks?|tent bags?|stakes?|tent poles?|repair kits?)\\b"
    },
    {
      "label": "Stellaris DLC under $10",
      "subject": "^stellaris\\b",
      "must": [
        "\\b(?:dlc|downloadable content|expansion|(?:species|story|scenario) pack|species portrait|apocalypse|federations|megacorp|nemesis|overlord|galactic paragons|astral planes|the machine age|cosmic storms|biogenesis|shadows of the shroud|nomads|willpower|anniversary portraits)\\b"
      ],
      "reject": "\\b(?:subscription|ghost signal|galaxy command|nexus|board game|soundtrack|base game|starter edition)\\b|^stellaris[: ]+(?:utopia|synthetic dawn|humanoids)\\b"
    },
    {
      "label": "embroidered sci-fi jacket",
      "must": [
        "\\bembroider\\w*\\b",
        "\\b(?:jackets?|bombers?)\\b",
        "\\b(?:sci ?fi|science fiction|star wars|star trek|starfleet|mandalorian|boba fett|darth vader|rogue one|andor|fallout|vault tec|nuka cola|mass effect|n7|blade runner|cyberpunk|doctor who|gundam|stargate|battlestar galactica)\\b"
      ],
      "reject": "\\b(?:patch sets?|(?:jacket|bomber) patch(?:es)?|iron on|sew on|patch for|sewing patterns?)\\b"
    }
  ];
  const OTHER_SITES = [
    ["Micro Center (Overland Park, KS)", "https://www.microcenter.com/site/brands/open-box.aspx?storeid=191", "https://www.microcenter.com/search/search_results.aspx?storeid=191", "Ntt"],
    ["Target", "https://www.target.com/", "https://www.target.com/s", "searchTerm"],
    ["Best Buy", "https://www.bestbuy.com/", "https://www.bestbuy.com/site/searchpage.jsp", "st"],
    ["Walmart", "https://www.walmart.com/", "https://www.walmart.com/search", "q"],
    ["Slickdeals", "https://slickdeals.net/", "https://slickdeals.net/newsearch.php", "q"],
    ["DealNews", "https://www.dealnews.com/", "https://www.dealnews.com/search.html", "search"],
  ];
  const instant = window.OfferValidity.parseAbsoluteInstant;
  const get = id => document.getElementById(id);
  const pageURL = new URL(location.href);
  const indexURL = new URL("./search-index.json", pageURL);
  const liveURL = configuredLiveURL(window.DEAL_RADAR_CONFIG?.LIVE_SEARCH_URL);
  const dateFormatter = new Intl.DateTimeFormat(undefined, {
    year: "numeric", month: "short", day: "numeric", hour: "numeric", minute: "2-digit",
  });
  const dayFormatter = new Intl.DateTimeFormat(undefined, {year: "numeric", month: "short", day: "numeric"});
  const priceFormatters = new Map();
  const queryInput = get("discover-query");
  const budgetInput = get("discover-max-usd");
  const kindInput = get("discover-kind");
  const categoryInput = get("discover-category");
  const liveButton = get("discover-live");
  const discoverButton = get("discover-view-button");
  const radarButton = get("radar-view-button");
  let savedIndex = null;
  let indexState = "idle";
  let liveSearch = null;
  let liveSpotlight = null;
  let spotlightTimer = null;
  let renderedSpotlight = "";
  let renderedPinned = null;
  let limit = PAGE_SIZE;
  let openedOnce = false;
  let renderedCoverage = "";
  let renderedExternalQuery = null;
  let renderedCategories = "";
  let categorySources = [];
  let resultSources = [];
  let combinedOffers = [];
  const pinButtons = new Map();
  const pinnedSearches = new Map();
  for (const rule of PIN_RULES) {
    const key = pinText(parseQuery(rule.label).text);
    pinnedSearches.set(key, {subject: new RegExp(rule.subject || ""), reject: new RegExp(rule.reject),
      required: rule.must.map(term => new RegExp(term)), models: new Set(rule.models || [])});
    const button = document.createElement("button");
    button.type = "button";
    button.className = "discover-action";
    button.textContent = rule.label;
    button.setAttribute("aria-pressed", "false");
    button.addEventListener("click", () => {
      queryInput.value = rule.label;
      budgetInput.value = "";
      kindInput.value = "";
      categoryInput.value = "";
      updateSearch();
    });
    get("discover-pins").appendChild(button);
    pinButtons.set(rule.label, button);
  }

  discoverButton.addEventListener("click", () => switchView(true));
  radarButton.addEventListener("click", () => switchView(false));
  get("discover-form").addEventListener("submit", event => event.preventDefault());
  queryInput.addEventListener("input", updateSearch);
  budgetInput.addEventListener("input", updateSearch);
  kindInput.addEventListener("change", () => { limit = PAGE_SIZE; render(); });
  categoryInput.addEventListener("change", () => { limit = PAGE_SIZE; render(); });
  get("discover-reload").addEventListener("click", loadIndex);
  let onlinePhotos = false;
  const onlinePhotoButton = get("discover-online-photos");
  onlinePhotoButton.addEventListener("click", () => { onlinePhotos = true; render(); });
  liveButton.addEventListener("click", searchStores);
  get("discover-more").addEventListener("click", () => { limit += PAGE_SIZE; render(); });
  window.addEventListener("focus", () => { if (!get("discover-view").hidden) render(); });

  function configuredLiveURL(raw) {
    if (typeof raw !== "string" || !raw.trim()) return null;
    try {
      const target = new URL(raw, pageURL);
      return ["https:", "http:"].includes(target.protocol) && target.origin === pageURL.origin &&
        !target.username && !target.password && !target.hash ? target : null;
    } catch { return null; }
  }

  function switchView(discover) {
    get("radar-view").hidden = discover;
    get("radar-header").hidden = discover;
    get("radar-tagline").hidden = discover;
    get("radar-footer").hidden = discover;
    get("discover-view").hidden = !discover;
    radarButton.setAttribute("aria-pressed", String(!discover));
    discoverButton.setAttribute("aria-pressed", String(discover));
    if (!discover) {
      window.clearTimeout(spotlightTimer);
      spotlightTimer = null;
      return;
    }
    if (!openedOnce && !queryInput.value) queryInput.value = get("deal-search").value;
    openedOnce = true;
    if (indexState === "idle") loadIndex();
    else render();
  }

  async function fetchIndex(url, timeout) {
    const response = await fetch(url, {
      cache: "no-store", credentials: "same-origin", redirect: "error", signal: AbortSignal.timeout(timeout),
    });
    if (!response.ok) throw new Error("Index unavailable");
    return normalizeIndex(await response.json());
  }

  async function loadIndex() {
    if (indexState === "loading") return;
    indexState = "loading";
    render();
    try {
      const embedded = get("discover-snapshot");
      savedIndex = embedded?.textContent ? normalizeIndex(JSON.parse(embedded.textContent), true) : await fetchIndex(indexURL, 10000);
      indexState = "ready";
    } catch { indexState = "unavailable"; }
    render();
  }

  async function searchStores() {
    const filters = currentFilters();
    if (!liveURL || !filters.canSearchStores || liveSearch?.state === "loading") return;
    const url = new URL(liveURL);
    url.searchParams.set("q", filters.query.forStore);
    if (filters.maxUSD === null) url.searchParams.delete("max_usd");
    else url.searchParams.set("max_usd", String(filters.maxUSD));
    const request = {key: filters.liveKey, state: "loading", index: null};
    liveSearch = request;
    limit = PAGE_SIZE;
    render();
    try {
      request.index = await fetchIndex(url, 45000);
      request.state = "ready";
      if (isBroadBrowse(filters) && request.index.spotlight !== null &&
          (!liveSpotlight || liveSpotlight.generatedAt <= request.index.generatedAt)) liveSpotlight = request.index;
    } catch { request.state = "unavailable"; }
    if (liveSearch === request) render();
  }

  function updateSearch() {
    limit = PAGE_SIZE;
    for (const [label, button] of pinButtons) {
      button.setAttribute("aria-pressed", String(queryInput.value === label));
    }
    if (liveSearch && liveSearch.key !== currentFilters().liveKey) liveSearch = null;
    render();
  }

  function safeListingURL(raw) {
    if (typeof raw !== "string" || !/^https:\/\/[^/\\]/i.test(raw) || /[\u0000-\u0020\u007f\\]/.test(raw)) return null;
    try {
      const url = new URL(raw);
      const suffix = url.hostname.split(".").at(-1);
      if (!url.port && !url.username && !url.password && url.hostname.includes(".") &&
          /^[a-z]{2,}$/.test(suffix) && !["localhost", "local", "internal", "lan"].includes(suffix)) return url.href;
    } catch { /* Reject malformed URLs. */ }
    return null;
  }

  function shopCatalogLink(raw, canonical, variant) {
    const href = safeListingURL(raw);
    if (!href || !/^\d+$/.test(variant) || /^https:\/\/[^/?#]*:/i.test(raw)) return null;
    const target = new URL(href);
    const listing = new URL(canonical);
    const allowed = new Set(["variant", "_gsid", "utm_source", "utm_medium", "utm_campaign"]);
    const params = target.searchParams;
    if (target.origin !== listing.origin || target.pathname !== listing.pathname ||
        !/^\/products\/[a-z0-9][a-z0-9_-]*\/?$/i.test(target.pathname) || target.hash ||
        listing.searchParams.getAll("variant").length !== 1 || listing.searchParams.get("variant") !== variant ||
        params.get("variant") !== variant || !params.get("_gsid") ||
        [...params.keys()].some(key => !allowed.has(key) || params.getAll(key).length !== 1)) return null;
    return href;
  }

  function productPhotoURL(raw, listing) {
    const value = safeListingURL(raw);
    if (!value) return null;
    const host = new URL(value).hostname;
    if (host === "www.indiegalacdn.com") {
      const url = new URL(value);
      const params = url.searchParams;
      if (url.pathname !== "/get_store_img" || url.hash || [...params].length !== 2 ||
          params.get("s") !== "medium" || !/^store-img_game\/games\/medium\/[A-Za-z0-9_-]+\.jpg$/.test(params.get("img") || "")) return null;
      return value;
    }
    if (host === "video.bsky.app") {
      return /^https:\/\/video\.bsky\.app\/watch\/did%3Aplc%3A[a-z2-7]{24}\/b[a-z2-7]{45,90}\/thumbnail\.jpg$/.test(value) ? value : null;
    }
    const merchant = new URL(listing).hostname.replace(/^www\./, "");
    return PHOTO_CDNS.has(host) || host.replace(/^www\./, "") === merchant ? value : null;
  }

  function sizedPhoto(origin) {
    const url = new URL(origin);
    if (url.hostname === "cdn.shopify.com") {
      const width = Number(url.searchParams.get("width"));
      if (width > 0 && width <= 440) return origin;
      url.searchParams.set("width", "440");
    } else if (["store.storeimages.cdn-apple.com", "store.storeimages.apple.com"].includes(url.hostname)) {
      const w = Number(url.searchParams.get("wid"));
      const h = Number(url.searchParams.get("hei"));
      if (!Number.isSafeInteger(w) || !Number.isSafeInteger(h) || Math.min(w, h) <= 0 || Math.max(w, h) <= 440) return origin;
      const scale = 440 / Math.max(w, h);
      url.searchParams.set("wid", String(Math.max(1, Math.round(w * scale))));
      url.searchParams.set("hei", String(Math.max(1, Math.round(h * scale))));
    } else return origin;
    return url.href;
  }

  function words(text) {
    return typeof text === "string"
      ? text.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
        .replace(/(\d+)[\s-]+(tb|gb|mb|oz|inch)\b/g, "$1$2").match(/[a-z0-9]+/g) || []
      : [];
  }

  function pinText(text) {
    return text.normalize("NFKC").toLowerCase().replace(/×/g, "x").replace(/[\s_\-\u2010-\u2015]+/g, " ").trim();
  }

  function gtin(value) {
    if (typeof value !== "string") return null;
    const digits = value.replace(/[\s-]/g, "");
    if (!/^\d+$/.test(digits) || ![8, 12, 13, 14].includes(digits.length) || !/[1-9]/.test(digits)) return null;
    const total = [...digits].reverse().reduce((sum, digit, i) => sum + Number(digit) * (i % 2 ? 3 : 1), 0);
    return total % 10 === 0 ? digits.padStart(14, "0") : null;
  }

  function parseQuery(raw) {
    const cleaned = raw.trim().slice(0, 160);
    const budget = /(?:^|\s+)(under|below|less than|up to|at most|max)\s+\$?\s*(\d+(?:\.\d{1,2})?|\.\d{1,2})\s*$/i.exec(cleaned);
    const termsOnly = budget ? cleaned.slice(0, budget.index).trim() : cleaned;
    const inlineCents = budget ? cents(Number(budget[2])) - (/^(under|below|less than)$/i.test(budget[1]) ? 1 : 0) : null;
    const prefix = /^(upc|gtin|ean|sku|mpn|model)(?:\s*[:=]\s*|\s+)/i.exec(termsOnly);
    const field = prefix ? prefix[1].toLowerCase().replace(/^(upc|ean)$/, "gtin") : "";
    const text = prefix ? termsOnly.slice(prefix[0].length).trim() : termsOnly;
    const terms = words(text);
    return {raw: termsOnly, forStore: field ? `${field}:${text}` : text, field, text, terms,
      model: terms.join(""), gtin: gtin(text), inlineCents};
  }

  function cents(value) { return Math.round((value + Number.EPSILON) * 100); }

  function priceValue(value) {
    return typeof value === "number" && value >= 0 && Number.isSafeInteger(cents(value)) ? value : null;
  }

  function currentFilters() {
    const query = parseQuery(queryInput.value);
    const budget = budgetInput.value.trim();
    const budgetCents = budget ? cents(Number(budget)) : null;
    const maxCents = Math.min(budgetCents ?? Infinity, query.inlineCents ?? Infinity);
    const maxUSD = maxCents === Infinity ? null : maxCents / 100;
    const badBudget = Boolean(budgetInput.validity?.badInput ||
      (budget && (!/^(?:\d+(?:\.\d{0,2})?|\.\d{1,2})$/.test(budget) || !Number.isSafeInteger(budgetCents))) ||
      (query.inlineCents !== null && (!Number.isSafeInteger(query.inlineCents) || query.inlineCents < 0)));
    const canSearchStores = !badBudget && (!query.raw || Boolean(query.model));
    return {query, maxUSD, badBudget, canSearchStores, kind: kindInput.value, category: categoryInput.value,
      liveKey: JSON.stringify([query.forStore, maxUSD, !!badBudget])};
  }

  function identifier(raw) {
    const terms = words(raw);
    return {terms, model: terms.join("")};
  }

  function matchesIdentifier(query, id) {
    return id.model === query.model &&
      (id.terms.length === 1 || query.terms.length === 1 || id.terms.join(" ") === query.terms.join(" "));
  }

  function normalizeOffer(raw, generatedAt, photoFor, publisherBrand = null) {
    if (!raw || !["retailer_listing", "publisher_lead"].includes(raw.kind) ||
        ![raw.id, raw.title, raw.source].every(value => typeof value === "string" && value.trim())) return null;
    if (raw.kind === "publisher_lead" && raw.source === "Tom’s Hardware" && !publisherBrand) return null;
    const url = safeListingURL(raw.url);
    const observedAt = instant(raw.observed_at);
    if (!url || observedAt === null || observedAt > generatedAt) return null;
    const variantPhoto = productPhotoURL(raw.image, url);
    const modelPhoto = !variantPhoto && raw.kind === "retailer_listing" ? productPhotoURL(raw.model_image, url) : null;
    const originalPhoto = variantPhoto || modelPhoto;
    const thumb = variantPhoto ? productPhotoURL(raw.image_thumbnail, url) : null;
    const optionPairs = raw.options && typeof raw.options === "object" && !Array.isArray(raw.options)
      ? Object.entries(raw.options).filter(([name, value]) => name && typeof value === "string" && value.trim()).sort() : [];
    const price = priceValue(raw.price);
    const listPrice = priceValue(raw.list_price);
    const currency = typeof raw.currency === "string" && /^[A-Z]{3}$/.test(raw.currency) ? raw.currency : null;
    const category = typeof raw.category === "string" ? raw.category.trim() : "";
    const retailers = Array.isArray(raw.retailers) ? raw.retailers.filter(r => typeof r === "string") : [];
    const commonTerms = [raw.vendor, raw.search_aliases, raw.source, ...retailers, raw.category, raw.sku, raw.mpn,
      raw.gtin, raw.variant_id, ...optionPairs.flat()].flatMap(words);
    const comparisonOptions = optionPairs.map(([key, value]) => [words(key).join(" "), words(value).join(" ")]);
    const validUntil = instant(raw.valid_until);
    const productURL = new URL(url);
    const variantParams = productURL.searchParams.getAll("variant");
    const merchantVariant = raw.kind === "retailer_listing" && productURL.pathname.startsWith("/products/") &&
      /^\d+$/.test(raw.variant_id) && (raw.sku == null || typeof raw.sku === "string") &&
      variantParams.length === 1 && variantParams[0] === raw.variant_id
      ? JSON.stringify([raw.source.trim().toLowerCase(), productURL.hostname.replace(/^www\./, ""), raw.variant_id,
        (raw.sku || "").trim().toLowerCase()]) : null;
    if (merchantVariant) productURL.searchParams.delete("variant");
    const productKey = JSON.stringify([raw.kind, raw.source, productURL.href]);
    let interest = INTEREST_LABELS.has(raw.interest) ? raw.interest : category.toLowerCase();
    if (!raw.interest) {
      const title = raw.title.replace(/\bspeeder bikes?\b/gi, "speeder");
      if (["bike", "bikes", "cycling"].includes(interest) ||
          /\b(?:bicycl\w*|bikes?|e[- ]?bikes?|e[- ]?mtb|cycling|cranksets?|derailleurs?|chainrings?|panniers?|handlebars?)\b/i.test(title)) interest = "cycling";
    }
    const titles = merchantVariant && Array.isArray(raw.alias_titles)
      ? [raw.title, ...raw.alias_titles.filter(value => typeof value === "string" && value.length <= 280)] : [raw.title];
    const names = [...new Set(titles)].map(title => {
      const titleTerms = words(title);
      const terms = new Set([...titleTerms, ...commonTerms]);
      return {titleTerms, pinTitle: pinText(title), terms, textTerms: [...terms].filter(term => /^[a-z]+$/.test(term))};
    });
    return {
      id: raw.id, title: raw.title, source: raw.source, kind: raw.kind, publisherBrand, merchantVariant,
      url: (merchantVariant && shopCatalogLink(raw.shop_catalog_url, url, raw.variant_id)) || url,
      aliasIDs: merchantVariant && Array.isArray(raw.alias_ids)
        ? raw.alias_ids.filter(id => typeof id === "string" && /^listing_[a-f0-9]{24}$/.test(id) && id !== raw.id) : [],
      ...photoFor(originalPhoto, thumb, modelPhoto ? raw.model_image : raw.image), originalPhoto,
      modelPhoto: Boolean(modelPhoto),
      catalogMarkdown: raw.discount_basis === "shopify_catalog_compare_at" && Number.isFinite(raw.discount_percent)
        && raw.discount_percent > 0 && raw.discount_percent < 100 ? raw.discount_percent : null,
      observedAt, observedISO: raw.observed_at, publishedAt: instant(raw.published_at), price, listPrice, currency,
      sku: identifier(raw.sku), mpn: identifier(raw.mpn), variant: identifier(raw.variant_id), gtin: gtin(raw.gtin),
      publishedHome: raw.origin === "published_home", homeQuoteUntil: instant(raw.observation_valid_until),
      reportedUSD: raw.source === "DealNews" && raw.kind === "publisher_lead" && raw.publisher_currency === "USD" &&
        typeof raw.publisher_price_text === "string" && /^\d{1,9}(?:\.\d{1,2})?$/.test(raw.publisher_price_text)
        ? Number(raw.publisher_price_text) : null,
      retailers, previousObservation: raw.previous_observation === true,
      category, interest, productKey, categoryKey: words(category).join(" "), options: optionPairs,
      names, pinDetails: pinText([category, ...optionPairs.flat()].join(" ")),
      available: raw.available, stockRechecked: raw.stock_rechecked === true, priceScope: raw.price_scope,
      validityKnown: raw.valid_until == null || validUntil !== null, validUntil, validUntilISO: raw.valid_until,
      key: JSON.stringify([raw.kind, url, comparisonOptions.length ? comparisonOptions : raw.variant_id || null]),
    };
  }

  function normalizeIndex(raw, portable = false) {
    const generatedAt = instant(raw?.generated_at);
    if (raw?.schema_version !== 1 || !Array.isArray(raw.sources) || !Array.isArray(raw.offers) ||
        generatedAt === null || generatedAt > Date.now()) throw new Error("Invalid discovery index");
    const photoFor = (origin, thumbnail, rawURL) => {
      if (!origin) return {};
      if (!portable) return {photo: thumbnail || sizedPhoto(origin)};
      const thumb = raw.photos?.[rawURL];
      if (typeof thumb !== "string" || thumb.length >= 256000 ||
          !/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/=]+$/.test(thumb)) {
        const requested = raw.missing_photos?.[rawURL];
        return requested && (requested === rawURL || requested === thumbnail) ? {onlinePhoto: thumbnail || origin} : {};
      }
      return {photo: thumb, savedPhotoAt: instant(raw.photo_captured_at?.[rawURL])};
    };
    const counts = new Map();
    for (const offer of raw.offers) counts.set(offer?.id, (counts.get(offer?.id) || 0) + 1);
    const toms = raw.sources.find(s => s?.name === "Tom’s Hardware");
    const brand = toms?.publisher_homepage === "https://www.tomshardware.com/" &&
      typeof toms.publisher_logo === "string" && toms.publisher_logo.length < 65536 &&
      /^data:image\/png;base64,iVBORw0KGgo[A-Za-z0-9+/=]+$/.test(toms.publisher_logo)
      ? {home: toms.publisher_homepage, logo: toms.publisher_logo} : null;
    const priceHistory = normalizePriceHistory(raw.price_history, generatedAt);
    const dated = offer => {
      if (offer) offer.history = priceHistory ? priceHistory.forOffer(offer) : null;
      return offer;
    };
    const offers = raw.offers.filter(offer => counts.get(offer?.id) === 1)
      .map(offer => dated(normalizeOffer(offer, generatedAt, photoFor, offer?.source === "Tom’s Hardware" ? brand : null))).filter(Boolean);
    const sources = raw.sources.filter(source => typeof source?.name === "string" && source.name.trim() &&
      typeof source.status === "string" && Number.isSafeInteger(source.count) && source.count >= 0);
    const retail = offers.filter(offer => offer.kind === "retailer_listing");
    const products = new Set(retail.map(offer => offer.productKey)).size;
    const previous = new Set(retail.filter(o => o.previousObservation).map(o => o.productKey)).size;
    const catalogSummary = `${products} merchant products${previous ? " (" + previous + " last seen earlier)" : ""} · ${retail.length - products} additional options · ${offers.length - retail.length} publisher leads`;
    const snapshotCount = value => !raw.query && raw.max_usd == null && Number.isSafeInteger(value) && value >= 0 ? value : null;
    return {generatedAt, offers, sources, catalogSummary, freshDeals: snapshotCount(raw.browse_counts?.fresh_deals_24h),
      newDeals: snapshotCount(raw.browse_counts?.new_deals_24h), hasMissingPhotos: portable && offers.some(o => o.onlinePhoto), spotlight: normalizeSpotlight(raw.spotlight, generatedAt, photoFor, dated),
      standing: normalizeSpotlight(raw.current_picks, generatedAt, photoFor, dated) || [],
      pinnedChanges: normalizePinnedChanges(raw.pinned_changes, generatedAt, dated),
      priceHistory: priceHistory && priceHistory.totals(offers),
      truncated: raw.truncated === true,
      omitted: Number.isSafeInteger(raw.omitted_offers) && raw.omitted_offers > 0 ? raw.omitted_offers : 0};
  }

  function normalizeSpotlight(rows, generatedAt, photoFor, dated) {
    if (!Array.isArray(rows)) return null;
    const seen = new Set();
    const spotlight = [];
    for (const raw of rows) {
      if (raw?.kind !== "retailer_listing" || !SPOTLIGHT_LANES.has(raw.lane) ||
          raw.novelty === "archive" || !SPOTLIGHT_STATES.has(raw.novelty) ||
          typeof raw.reason !== "string" || !raw.reason.trim()) continue;
      const offer = dated(normalizeOffer(raw, generatedAt, photoFor));
      if (!offer || offer.price === null || (offer.price === 0 && raw.lane !== "games") ||
          offer.available === false || seen.has(offer.key)) continue;
      const previousPrice = priceValue(raw.previous_price);
      const hasDrop = previousPrice !== null && cents(previousPrice) > cents(offer.price);
      const novelty = raw.novelty === "price_drop" && raw.previous_price != null && !hasDrop ? "unchanged" : raw.novelty;
      seen.add(offer.key);
      spotlight.push({...offer, lane: raw.lane, novelty, reason: raw.reason.trim(),
        previousPrice: novelty === "price_drop" && hasDrop ? previousPrice : null});
    }
    return spotlight;
  }

  // Comparison of exact pinned-search offers produced by deal_radar.pinned_changes.
  function normalizePinnedChanges(raw, generatedAt, dated) {
    if (!raw || raw.schema_version !== 1 || !["first_run", "compared", "unavailable"].includes(raw.state)) return null;
    const labels = new Set(PIN_RULES.map(rule => rule.label));
    const count = value => Number.isSafeInteger(value) && value >= 0 ? value : 0;
    const cards = (rows, accept) => {
      const seen = new Set();
      const list = [];
      for (const row of Array.isArray(rows) ? rows : []) {
        if (row?.kind !== "retailer_listing" || !labels.has(row.pin) ||
            typeof row.reason !== "string" || !row.reason.trim()) continue;
        const offer = dated(normalizeOffer(row, generatedAt, () => ({})));
        if (!offer || seen.has(row.pin + offer.key)) continue;
        const previousAt = instant(row.previous_observed_at);
        const card = {...offer, pin: row.pin, reason: row.reason.trim(), lastSeen: row.last_seen === true,
          previousPrice: priceValue(row.previous_price), previousISO: previousAt === null ? null : row.previous_observed_at,
          previousAt, previousAvailable: row.previous_available};
        // A listing this scan did not return has no observation from this scan to describe.
        if (card.lastSeen) card.history = null;
        if (!accept(card)) continue;
        seen.add(row.pin + offer.key);
        list.push(card);
      }
      return list;
    };
    const usd = card => card.currency === "USD" && card.price !== null;
    const earlier = card => card.previousAt !== null && card.previousAt < card.observedAt;
    return {
      state: raw.state, previousAt: instant(raw.previous_checked_at),
      basis: typeof raw.basis === "string" ? raw.basis.slice(0, 400) : "",
      drops: cards(raw.price_drops, card => usd(card) && earlier(card) && card.available !== false &&
        card.previousPrice !== null && cents(card.previousPrice) > cents(card.price)),
      added: cards(raw.new_products, card => card.available === true),
      restocks: cards(raw.restocks, card => card.available === true && card.previousAvailable === false && earlier(card)),
      unverified: cards(raw.unverified, () => true)
        .map(card => ({...card, available: null, previousObservation: false, publishedHome: false})),
      omitted: Object.values(raw.omitted && typeof raw.omitted === "object" ? raw.omitted : {}).reduce((sum, n) => sum + count(n), 0),
      pins: (Array.isArray(raw.pins) ? raw.pins : []).filter(pin => labels.has(pin?.label)).map(pin => ({
        label: pin.label, checked: pin.checked === true, matches: count(pin.matches), drops: count(pin.price_drops),
        added: count(pin.new_products), restocks: count(pin.restocks), unverified: count(pin.unverified),
        baseline: count(pin.baseline), untracked: count(pin.untracked),
        failed: Array.isArray(pin.sources_not_completed) ? pin.sources_not_completed.filter(s => typeof s === "string").slice(0, 80) : [],
      })),
    };
  }

  // Dated observations of one exact merchant option produced by deal_radar.price_history.
  function normalizePriceHistory(raw, generatedAt) {
    if (!raw || raw.schema_version !== 1 || !["recorded", "unavailable"].includes(raw.state) ||
        !raw.offers || typeof raw.offers !== "object" || Array.isArray(raw.offers)) return null;
    const count = value => Number.isSafeInteger(value) && value >= 0 ? value : null;
    const stamp = iso => {
      const at = instant(iso);
      return at !== null && at <= generatedAt ? {iso, at} : null;
    };
    const stock = value => typeof value === "boolean" ? value : null;
    const entries = new Map();
    for (const [id, item] of Object.entries(raw.offers)) {
      const price = priceValue(item?.price);
      const currency = typeof item?.currency === "string" && /^[A-Z]{3}$/.test(item.currency) ? item.currency : null;
      const total = count(item?.observations);
      const days = count(item?.days);
      const span = count(item?.span_days);
      const first = stamp(item?.first_at);
      const last = stamp(item?.last_at);
      const sameCount = count(item?.same_price?.observations);
      const sameDays = count(item?.same_price?.days);
      if (price === null || !currency || !total || !days || days > total || span === null || span < days ||
          !first || !last || first.at > last.at || sameCount === null || sameDays === null ||
          sameCount > total || sameDays > Math.min(days, sameCount)) continue;
      const listed = (Array.isArray(item.history) ? item.history.slice(0, 40) : []).map(row => {
        const when = Array.isArray(row) ? stamp(row[0]) : null;
        const value = Array.isArray(row) ? priceValue(row[1]) : null;
        return when && value !== null ? {...when, price: value, available: stock(row[2])} : null;
      }).filter(Boolean);
      const lowerAt = stamp(item.lower?.at);
      const lowerPrice = priceValue(item.lower?.price);
      entries.set(id, {
        price, currency, total, days, unobserved: span - days, first, last, sameCount, sameDays, listed,
        omitted: Math.max(0, total - listed.length),
        level: days === 1 ? "single" : item.evidence === "repeated" ? "repeated" : "limited",
        lower: lowerAt && lowerPrice !== null && cents(lowerPrice) < cents(price)
          ? {...lowerAt, price: lowerPrice, available: stock(item.lower.available)} : null,
        note: ["cached", "publisher_feed", "expired_quote", "conflict"].includes(item.note) ? item.note : null,
      });
    }
    const untracked = new Set((Array.isArray(raw.untracked_sources) ? raw.untracked_sources : [])
      .filter(name => typeof name === "string"));
    return {
      // The history describes one exact quote. A card showing any other amount or currency gets none.
      forOffer(offer) {
        if (offer.kind !== "retailer_listing") return null;
        const entry = entries.get(offer.id);
        if (entry && offer.price !== null && offer.currency === entry.currency &&
            cents(offer.price) === cents(entry.price)) return entry;
        return untracked.has(offer.source) ? {optedOut: true} : null;
      },
      // Count only the histories that are attached to a listing in these results.
      totals(offers) {
        const shown = offers.map(offer => offer.history).filter(entry => entry && !entry.optedOut);
        return {saved: raw.state === "recorded", options: shown.length,
          repeated: shown.filter(entry => entry.days > 1).length, lower: shown.filter(entry => entry.lower).length};
      },
    };
  }

  function historyMarkup(offer) {
    const history = offer.history;
    if (!history) return "";
    if (history.optedOut) {
      return `<details class="discover-history"><summary>Price history not kept</summary>
        <p>${html(offer.source)} opts out of saved history, so its prices are not stored or compared.</p></details>`;
    }
    const money = value => html(amount(value, history.currency));
    const when = stamp => `<time datetime="${html(stamp.iso)}">${html(dateLabel(stamp.at))}</time>`;
    const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
    const observedDays = plural(history.days, "observed day", "observed days");
    const headline = history.days === 1 && history.sameDays === 1 ? "one observed day so far"
      : history.sameDays ? `${money(history.price)} on ${history.sameDays} of ${observedDays}`
      : `${money(history.price)} not observed at the store yet`;
    const current = history.sameDays
      ? `This exact option was observed at ${money(history.price)} on ${history.sameDays} of ${observedDays} (${plural(history.sameCount, "dated store observation", "dated store observations")} at this price).`
      : `No saved store observation of this exact option quotes ${money(history.price)}.`;
    const lower = history.lower
      ? `Last lower price: ${money(history.lower.price)}, observed ${when(history.lower)}${history.lower.available === false ? " · the store reported it unavailable then" : ""}.`
      : history.days > 1 ? "No lower price was observed on those days." : "Nothing earlier to compare with yet.";
    const label = {single: "Single observation", limited: "Limited evidence", repeated: "Repeated sample"}[history.level];
    const range = history.days > 1 ? ` between ${when(history.first)} and ${when(history.last)}` : ` (${when(history.first)})`;
    const gaps = history.unobserved
      ? ` ${plural(history.unobserved, "day in between has", "days in between have")} no observation.` : "";
    const note = {
      cached: "This card repeats an earlier saved observation. It was not counted again.",
      publisher_feed: "This card comes from the published Deal Radar feed. It was not counted as a store observation.",
      expired_quote: "This quote had expired when the scan finished, so it was not counted.",
      conflict: "The store returned conflicting amounts for this option in this scan, so it was not counted.",
    }[history.note];
    const rows = history.listed.map(row => `<li>${when(row)} · ${money(row.price)} · ${
      row.available === true ? "reported available" : row.available === false ? "reported unavailable" : "stock not stated"}</li>`).join("");
    return `<details class="discover-history"><summary>Price history · ${headline}${history.lower ? " · lower price seen " + html(dayFormatter.format(history.lower.at)) : ""}</summary>
      <p>${current}</p>
      <p>${lower}</p>
      <p>${label}: ${plural(history.total, "observation", "observations")} on ${plural(history.days, "day", "days")}${range}.${gaps} Observed days are a sample, not continuous monitoring. The price on other days is unknown.</p>
      ${note ? `<p>${note}</p>` : ""}
      ${rows ? `<ul>${rows}</ul>` : ""}
      ${history.omitted ? `<p>${plural(history.omitted, "earlier observation", "earlier observations")} not listed.</p>` : ""}
    </details>`;
  }

  function renderHistoryStatus(liveIndex) {
    const status = get("discover-history-status");
    if (!status) return;
    const index = [liveIndex, savedIndex].filter(candidate => candidate?.priceHistory)
      .sort((a, b) => b.generatedAt - a.generatedAt)[0];
    status.hidden = !index;
    if (!index) return;
    const history = index.priceHistory;
    status.textContent = history.saved
      ? `Price history · ${history.options} exact options in this scan · ${history.repeated} seen on two or more observed days · ${history.lower} with an earlier lower price · Open “Price history” on a result for its dates. Observed days are a sample, not continuous monitoring.`
      : "Price history · Saved history was unavailable, so only this scan’s observations are shown.";
  }

  function pinnedCard(card, label, fresh) {
    const options = card.options.filter(([name]) => name !== "Product details").map(([name, value]) => `${name} ${value}`).join(" · ");
    const when = (iso, ms) => `<time datetime="${html(iso)}">${html(dateLabel(ms))}</time>`;
    const lines = [];
    if (card.price !== null) {
      const now = card.lastSeen ? "Last seen price" : card.previousPrice !== null ? "New price" : "Price";
      lines.push(`<strong>${html(now + " " + amount(card.price, card.currency))}</strong><span>Observed ${when(card.observedISO, card.observedAt)}</span>`);
    } else lines.push(`<span>Price unknown · observed ${when(card.observedISO, card.observedAt)}</span>`);
    if (card.previousPrice !== null && card.previousAt !== null) {
      lines.push(`<span>Old price ${html(amount(card.previousPrice, card.currency))} · observed ${when(card.previousISO, card.previousAt)}</span>`);
    } else if (card.previousAt !== null) {
      lines.push(`<span>Earlier observation ${when(card.previousISO, card.previousAt)}</span>`);
    }
    const stock = card.lastSeen ? "Availability not verified" : stockEvidence(card);
    return `<li class="spotlight-card${fresh ? " spotlight-card-fresh" : ""}">
      <div class="spotlight-labels"><span>${html(card.pin)}</span><span>${label}</span></div>
      <h4><a href="${html(card.url)}" target="_blank" rel="noopener noreferrer">${html(card.title)}</a></h4>
      <p>${html(card.source)}${options ? " · " + html(options) : ""}</p>
      <p class="spotlight-price">${lines.join("")}</p>
      <p class="spotlight-reason">${html(card.reason)}</p>
      <p>${stock}</p>
      ${historyMarkup(card)}
      <p><a class="discover-pinned-link" href="${html(card.url)}" target="_blank" rel="noopener noreferrer">Open at ${html(card.source)}</a></p>
    </li>`;
  }

  function renderPinnedChanges(liveIndex) {
    const index = [liveIndex, savedIndex].filter(candidate => candidate?.pinnedChanges)
      .sort((a, b) => b.generatedAt - a.generatedAt)[0];
    const section = get("discover-pinned-changes");
    if (!section) return;
    section.hidden = !index;
    if (!index || renderedPinned === index) return;
    renderedPinned = index;
    const changes = index.pinnedChanges;
    const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
    const totals = [plural(changes.drops.length, "price drop", "price drops"), `${changes.added.length} newly seen`,
      plural(changes.restocks.length, "confirmed restock", "confirmed restocks"),
      `${changes.unverified.length} availability unverified`].join(" · ");
    const baseline = changes.pins.reduce((sum, pin) => sum + pin.baseline, 0);
    const scanned = "This scan " + dateLabel(index.generatedAt);
    get("discover-pinned-summary").textContent = changes.state === "compared"
      ? `${scanned}${changes.previousAt === null ? "" : " · compared with the check on " + dateLabel(changes.previousAt)} · ${totals}` +
        (baseline ? ` · ${baseline} first recorded for later comparison` : "") + (changes.omitted ? ` · ${changes.omitted} more not shown` : "")
      : changes.state === "first_run"
        ? `${scanned} · First comparison baseline recorded. Changes appear after the next check. ${changes.unverified.length} availability unverified.`
        : `${scanned} · Local history was unavailable, so nothing was compared. ${changes.unverified.length} availability unverified.`;
    const group = (title, cards, label, fresh) => cards.length
      ? `<h4 class="discover-pinned-group">${title}</h4><ul>${cards.map(card => pinnedCard(card, label, fresh)).join("")}</ul>` : "";
    const pins = changes.pins.map(pin => `<p><strong>${html(pin.label)}</strong> · ${pin.checked
      ? [`${pin.matches} matching now`, plural(pin.drops, "price drop", "price drops"), `${pin.added} newly seen`,
        plural(pin.restocks, "confirmed restock", "confirmed restocks"), `${pin.unverified} unverified`,
        pin.baseline ? `${pin.baseline} first recorded` : "", pin.untracked ? `${pin.untracked} from sources without saved history` : "",
        pin.failed.length ? "Source checks not completed: " + html(pin.failed.join(", ")) : ""].filter(Boolean).join(" · ")
      : "Not part of this search"}</p>`).join("");
    get("discover-pinned-results").innerHTML =
      group("Price drops", changes.drops, "Price dropped", true) +
      group("Newly seen", changes.added, "Newly seen", true) +
      group("Confirmed restocks", changes.restocks, "Restock confirmed", true) +
      (changes.unverified.length ? `<details><summary>Availability not verified (${changes.unverified.length})</summary>
        <ul>${changes.unverified.map(card => pinnedCard(card, "Unverified", false)).join("")}</ul></details>` : "") +
      `<details><summary>Each pinned search</summary>${pins}<p>${html(changes.basis)}</p></details>`;
  }

  function matchRank(offer, query, now) {
    if (!query.model) return !query.raw ? 0 : -1;
    if (!query.field) {
      const mode = query.terms.join(" ");
      const pin = pinnedSearches.get(pinText(query.text));
      if (pin) return offer.names.some(({pinTitle}) => {
        const evidence = pinTitle + " " + offer.pinDetails;
        return pin.subject.test(pinTitle) && !pin.reject.test(pinTitle) &&
          (pin.models.has(pinTitle) || pin.required.every(term => term.test(evidence)));
      }) ? 1 : -1;
      if (["free games", "free video games", "game giveaways", "free pc games"].includes(mode)) {
        return (mode !== "free pc games" || offer.options.some(([k,v]) => k === "Platform" && /\b(?:Windows|Linux|macOS|Steam|GOG)\b/i.test(v))) &&
          offer.kind === "retailer_listing" && offer.categoryKey === "video games" &&
          offer.price === 0 && offer.listPrice > 0 && offer.validUntil > now && usableQuote(offer, now) &&
          !offer.options.some(([k]) => k === "Offer type") ? 1 : -1;
      }
      if (["steam", "steam games", "steam deals", "steam game deals"].includes(mode)) {
        return offer.categoryKey === "video games" && usableQuote(offer, now) &&
          offer.options.some(([k, v]) => k === "Platform" && /^Steam(?:$|\s*·)/i.test(v)) ? 1 : -1;
      }
      if (mode === "sci fi clothing") {
        const wearable = /\b(?:shirts?|t[ -]?shirts?|tees?|hoodies?|crewneck|crew neck|sweatshirts?|sweaters?|jackets?|bombers?|jerseys?|pullovers?|flannels?|pants|joggers?|shorts|skirts?|dress(?:es)?|polo|costumes?|robes?|cardigans?|button.down|socks|hats?|beanies?|caps?)\b/i;
        return offer.interest === "fandom" && wearable.test(offer.title) ? 1 : -1;
      }
      if (interestModes.has(mode)) return offer.interest === interestModes.get(mode) ? 1 : -1;
      if (["tech", "tech deals"].includes(mode)) return offer.interest === "tech" || ["electronics", "storage"].includes(offer.categoryKey) ? 1 : -1;
      if (["games", "video games", "game deals", "video game deals"].includes(mode)) return offer.categoryKey === "video games" ? 1 : -1;
      if (mode === "cool finds") return ["edc", "camping", "fandom", "cool", "gear", "optics", "outdoors", "kitchen"].includes(offer.interest) ? 1 : -1;
    }
    const gtinMatch = query.gtin && offer.gtin === query.gtin;
    const skuMatch = matchesIdentifier(query, offer.sku);
    const modelMatch = matchesIdentifier(query, offer.mpn);
    if (query.field === "gtin") return gtinMatch ? 2 : -1;
    if (query.field === "sku") return skuMatch ? 2 : -1;
    if (query.field === "mpn") return modelMatch ? 2 : -1;
    if (skuMatch || modelMatch || gtinMatch || (!query.field && matchesIdentifier(query, offer.variant))) return 2;
    if (query.field === "model") return offer.names.some(name =>
      query.terms.every(word => name.titleTerms.includes(word))) ? 1 : -1;
    return offer.names.some(name => query.terms.every(word => name.terms.has(word) ||
      (/^[a-z]{3,}$/.test(word) && name.textTerms.some(term => term.startsWith(word))))) ? 1 : -1;
  }

  function usableQuote(offer, now) {
    return offer.validityKnown && (!offer.publishedHome || offer.homeQuoteUntil > now) &&
      (offer.validUntil === null || offer.validUntil > now);
  }

  function isBroadBrowse(filters) {
    return !filters.query.raw && filters.maxUSD === null && !filters.badBudget && !filters.category && !filters.kind;
  }

  function renderSpotlight(filters, now) {
    window.clearTimeout(spotlightTimer);
    spotlightTimer = null;
    const index = [liveSpotlight, savedIndex].filter(candidate => candidate?.spotlight != null)
      .sort((a, b) => b.generatedAt - a.generatedAt)[0];
    const tiles = [];
    let nextBoundary = Infinity;
    if (index && isBroadBrowse(filters) && !get("discover-view").hidden &&
        Number.isFinite(now) && index.generatedAt <= now) {
      const activeLanes = new Set(index.spotlight.filter(o => usableQuote(o, now) && now - o.observedAt <= DAY_MS).map(o => o.lane));
      const cards = [...index.spotlight, ...index.standing.filter(o => !activeLanes.has(o.lane))];
      for (const offer of cards) {
        if (!usableQuote(offer, now)) continue;
        const archiveAt = offer.observedAt + DAY_MS + 1;
        const novelty = now >= archiveAt ? "archive" : offer.novelty;
        const [label, rank] = SPOTLIGHT_STATES.get(novelty);
        tiles.push({rank, markup: spotlightMarkup(offer, label, novelty)});
        if (archiveAt > now) nextBoundary = Math.min(nextBoundary, archiveAt);
        if (offer.validUntil !== null) nextBoundary = Math.min(nextBoundary, offer.validUntil);
      }
    }
    get("discover-spotlight").hidden = tiles.length === 0;
    const markup = tiles.sort((a, b) => a.rank - b.rank).map(tile => tile.markup).join("");
    if (markup !== renderedSpotlight) {
      get("discover-spotlight-results").innerHTML = markup;
      renderedSpotlight = markup;
    }
    if (Number.isFinite(nextBoundary)) {
      spotlightTimer = window.setTimeout(() => renderSpotlight(currentFilters(), Date.now()),
        Math.min(Math.ceil(nextBoundary - now), 2147483647));
    }
  }

  // The product title is already the accessible link. A failed image collapses independently.
  get("discover-view").addEventListener("error", event => {
    const img = event.target;
    if (!img.classList?.contains("discover-photo")) return;
    const original = img.dataset.original;
    if (original) {
      delete img.dataset.original;
      img.src = original;
    } else img.hidden = true;
  }, true);

  function photoNote(offer) {
    const notes = [];
    if (offer.modelPhoto) notes.push(offer.source === "High Point Scientific"
      ? "Retailer model photo · actual unit may differ" : "Model photo · finish may vary");
    if (offer.savedPhotoAt != null) notes.push("Photo saved " + html(dateLabel(offer.savedPhotoAt)));
    return notes.length ? `<p>${notes.join(" · ")}</p>` : "";
  }

  function photoMarkup(offer) {
    const photo = offer.photo || (onlinePhotos && offer.onlinePhoto);
    if (photo) {
      const fallback = photo.startsWith("https:") && offer.originalPhoto !== photo
        ? ` data-original="${html(offer.originalPhoto)}"` : "";
      return `<img class="discover-photo" src="${html(photo)}"${fallback} alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">`;
    }
    if (offer.originalPhoto) return `<a class="discover-photo-link" href="${html(offer.originalPhoto)}" target="_blank" rel="noopener noreferrer" aria-label="View product photo for ${html(offer.title)}">View product photo</a>`;
    return "";
  }

  function spotlightMarkup(offer, label, novelty) {
    const price = amount(offer.price, offer.currency);
    const free = offer.price === 0 ? ` · ${novelty === "archive" ? "Free promotion at capture" : "Free promotion"} · check terms` : "";
    const prior = novelty !== "archive" && offer.previousPrice !== null
      ? `<span>Prior captured price ${html(amount(offer.previousPrice, offer.currency))}</span>` : "";
    const expiry = offer.validUntil === null ? "" : `<p>Offer ends <time datetime="${html(offer.validUntilISO)}">${html(dateLabel(offer.validUntil))}</time></p>`;
    const details = offer.options.filter(([k]) => ["Platform","Memory","Storage","Offer type"].includes(k))
      .map(([k,v]) => k === "Platform" || k === "Offer type" ? v : `${k} ${v}`).join(" · ");
    const reason = novelty === "archive" ? "Earlier recorded offer. Check the original listing for today’s terms." : offer.reason;
    const featured = novelty === "new" || novelty === "price_drop" ? " spotlight-card-fresh" : "";
    return `<li class="spotlight-card${featured}">
      ${photoMarkup(offer)}
      ${photoNote(offer)}
      <div class="spotlight-labels"><span>${SPOTLIGHT_LANES.get(offer.lane)}</span><span>${label}</span></div>
      <h4><a href="${html(offer.url)}" target="_blank" rel="noopener noreferrer">${html(offer.title)}</a></h4>
      <p>${html(offer.source)} · Retailer listing${details ? " · " + html(details) : ""}</p>
      <p class="spotlight-price"><strong>${html(price)}</strong>${free}${prior}</p>
      <p class="spotlight-reason">${html(reason)}</p>
      <p>Captured <time datetime="${html(offer.observedISO)}">${html(dateLabel(offer.observedAt))}</time> · ${stockEvidence(offer)}</p>
      ${expiry}
      ${novelty === "archive" ? "" : historyMarkup(offer)}
    </li>`;
  }

  function publisherSource(offer) {
    if (!offer.publisherBrand) return html(offer.source);
    return `<a href="${html(offer.publisherBrand.home)}" target="_blank" rel="noopener noreferrer">
      <img class="discover-publisher-logo" src="${html(offer.publisherBrand.logo)}" alt="${html(offer.source)}"></a>`;
  }

  function renderEditorial(filters, now, liveIndex) {
    const rows = [];
    if (isBroadBrowse(filters)) {
      const eligible = searchOffers(liveIndex).filter(offer => offer.kind === "publisher_lead" &&
        ["electronics", "video games"].includes(offer.categoryKey) && usableQuote(offer, now) &&
        offer.publishedAt !== null && offer.publishedAt <= now && now - offer.publishedAt < 3 * DAY_MS)
        .sort((a, b) => b.publishedAt - a.publishedAt);
      const tech = eligible.filter(o => o.categoryKey === "electronics").slice(0, 3);
      const games = eligible.filter(o => o.categoryKey === "video games").slice(0, 3);
      for (let i = 0; i < Math.max(tech.length, games.length); i++) {
        if (tech[i]) rows.push(tech[i]);
        if (games[i]) rows.push(games[i]);
      }
    }
    get("discover-editorial").hidden = !rows.length;
    const list = get("discover-editorial-results");
    const markup = rows.map(offer => `<li>${photoMarkup(offer)}<div><a href="${html(offer.url)}" target="_blank" rel="noopener noreferrer">${html(offer.title)}</a>
      <span>${publisherSource(offer)} · posted ${html(dateLabel(offer.publishedAt))}</span>${photoNote(offer)}</div></li>`).join("");
    if (list.innerHTML !== markup) list.innerHTML = markup;
  }

  function searchOffers(liveIndex) {
    if (resultSources[0] === savedIndex && resultSources[1] === liveIndex) return combinedOffers;
    resultSources = [savedIndex, liveIndex];
    const unique = new Map();
    const newest = liveIndex && (!savedIndex || liveIndex.generatedAt >= savedIndex.generatedAt) ? liveIndex : savedIndex;
    const replaced = new Map();
    if (liveIndex && savedIndex) {
      for (const offer of newest.offers) {
        for (const id of offer.aliasIDs) {
          const key = offer.merchantVariant + id;
          replaced.set(key, Math.max(replaced.get(key) ?? -Infinity, offer.observedAt));
        }
      }
    }
    // Preserve the producer's spread across stores while preferring the newer observation of each listing.
    for (const index of [liveIndex, savedIndex]) {
      for (const offer of index?.offers || []) {
        if (index !== newest && offer.merchantVariant &&
            replaced.get(offer.merchantVariant + offer.id) >= offer.observedAt) continue;
        const previous = unique.get(offer.key);
        if (!previous || previous.observedAt < offer.observedAt) unique.set(offer.key, offer);
      }
    }
    combinedOffers = [...unique.values()];
    return combinedOffers;
  }

  // The shortlist is tab-local. Do not send queries, write history or
  // group by product name. Distinct sizes and finishes can be compared.
  const picks = new Map();
  const choices = new Map();
  const sheet = get("compare-sheet");
  function identity(o) {
    return JSON.stringify([o.source, o.key, o.sku.model, o.variant.model]);
  }
  function compareButton(offer) {
    if (offer.kind !== "retailer_listing" || offer.history?.optedOut) return "";
    const id = identity(offer);
    choices.set(id, offer);
    const on = picks.has(id);
    return `<button type="button" class="compare-pick" data-compare="${html(id)}" aria-pressed="${on}">${on ? "Selected ✓" : "+ Compare"}</button>`;
  }

  function comparisonQuote(o, now) {
    if (!usableQuote(o, now)) return o.validityKnown ? "Expired" : "Validity unknown";
    if (o.previousObservation || now - o.observedAt > DAY_MS || now < o.observedAt) return "Earlier observation";
    if (o.available !== true) return o.available === false ? "Unavailable" : "Stock unverified";
    if (o.priceScope === "product") return "Product price only";
    if (!o.currency || o.price === null) return "Price or currency unknown";
    return "";
  }
  function renderComparison() {
    const count = picks.size;
    get("compare-bar").hidden = !count;
    get("compare-status").textContent = count === 1 ? "1 selected · Pick another option" : count + " selected";
    if (!count && sheet.open) sheet.close();
    if (!count) { get("compare-list").innerHTML = ""; return; }
    const now = Date.now(), groups = new Map(), {maxUSD, badBudget} = currentFilters();
    for (const o of picks.values()) {
      if (comparisonQuote(o, now)) continue;
      const group = groups.get(o.currency) || {low: Infinity, count: 0};
      group.low = Math.min(group.low, cents(o.price)); group.count++;
      groups.set(o.currency, group);
    }
    get("compare-list").innerHTML = [...picks].map(([id,o]) => {
      const reason = comparisonQuote(o, now);
      const price = o.price === null ? "Price unknown" : amount(o.price, o.currency);
      const group = groups.get(o.currency);
      const diff = !reason && group?.count > 1 ? cents(o.price) - group.low : null;
      const label = reason || (diff === null ? "Captured price" : diff === 0 ? "Lowest selected" : amount(diff / 100, o.currency) + " more");
      const gap = !reason && !badBudget && maxUSD !== null && o.currency === "USD" ? cents(maxUSD) - cents(o.price) : null;
      const options = o.options.map(([name,value]) => name + " · " + value);
      return `<article>
        <button type="button" data-drop="${html(id)}" aria-label="Remove ${html(o.title)}">Remove</button>
        ${photoMarkup(o)}
        <strong>${html(o.source)}</strong>
        <a href="${html(o.url)}" data-offer-id="${html(o.id)}" target="_blank" rel="noopener noreferrer">${html(o.title)}</a>
        <p>${html(options.join(" / ") || "No option specified")}</p>
        <b>${html(price)}</b>
        <span class="comparison-basis" data-ranked="${diff === 0}">${html(label)}</span>
        ${gap === null ? "" : `<p>${gap === 0 ? "At budget" : amount(Math.abs(gap)/100,"USD") + (gap < 0 ? " over budget" : " under budget")}</p>`}
        <p>${html(stockEvidence(o))} · ${html(dateLabel(o.observedAt))}</p>
        ${photoNote(o)}${historyMarkup(o)}
      </article>`;
    }).join("");
  }
  function syncPicks() {
    for (const button of document.querySelectorAll("[data-compare]")) {
      const selected = picks.has(button.dataset.compare);
      button.setAttribute("aria-pressed", String(selected));
      button.textContent = selected ? "Selected ✓" : "+ Compare";
    }
    renderComparison();
  }
  get("discover-results").addEventListener("click", event => {
    const key = event.target.dataset?.compare;
    if (!choices.has(key)) return;
    if (picks.has(key)) picks.delete(key);
    else picks.set(key, choices.get(key));
    syncPicks();
  });
  get("compare-list").addEventListener("click", event => {
    if (!picks.delete(event.target.dataset?.drop)) return;
    syncPicks();
    if (sheet.open) get("compare-close").focus();
    else queryInput.focus();
  });
  get("compare-clear").addEventListener("click", () => { picks.clear(); syncPicks(); queryInput.focus(); });
  get("compare-open").addEventListener("click", () => { renderComparison(); if (picks.size) sheet.showModal(); });
  get("compare-close").addEventListener("click", () => sheet.close());

  function renderResults(filters, now, liveIndex) {
    choices.clear();
    // Ignore display filters when refreshing an exact selection.
    for (const offer of searchOffers(liveIndex)) {
      if (!picks.size) break;
      const key = identity(offer), old = picks.get(key);
      if (offer.history?.optedOut) picks.delete(key);
      else if (old && offer.observedAt >= old.observedAt) picks.set(key, offer);
    }
    renderComparison();
    const exact = [];
    const other = [];
    const broad = isBroadBrowse(filters);
    for (const offer of searchOffers(liveIndex)) {
      if (broad && offer.interest === "cycling") continue;
      if (window.DealPreferences?.isExcludedAudienceOrGearClothing?.({
        title: offer.title, category: offer.category, url: offer.url,
        sku: offer.sku, size_label: offer.options?.Size || offer.options?.size || "",
        vertical: offer.categoryKey === "gear" ? "gear" : "apparel",
      })) continue;
      if (filters.badBudget || (filters.kind && filters.kind !== offer.kind) ||
          (filters.category && filters.category !== offer.categoryKey && filters.category !== "interest/" + offer.interest)) continue;
      if (filters.maxUSD !== null && (offer.previousObservation || !(offer.currency === "USD" && offer.price !== null) ||
          !usableQuote(offer, now) || cents(offer.price) > cents(filters.maxUSD))) continue;
      const rank = matchRank(offer, filters.query, now);
      if (rank === 2) exact.push(offer);
      else if (rank >= 0) other.push(offer);
    }
    let matching = [...exact, ...other];
    const options = new Map();
    const terms = filters.query.terms.join(" ");
    if (!filters.query.raw || (!filters.query.field && (pinnedSearches.has(pinText(filters.query.text)) || interestModes.has(terms) ||
        ["tech", "tech deals", "video games", "game deals", "games", "cool finds"].includes(terms)))) {
      const representatives = [];
      for (const offer of matching) {
        if (offer.kind !== "retailer_listing") { representatives.push(offer); continue; }
        const group = options.get(offer.productKey);
        if (group) group.push(offer);
        else { options.set(offer.productKey, [offer]); representatives.push(offer); }
      }
      // Choose the whole photographed variant so its displayed price, link and options still agree.
      matching = representatives.map(offer => {
        const group = options.get(offer.productKey);
        return group?.find(r => r.photo && !r.previousObservation) || group?.find(r => r.photo) || offer;
      }).sort((a,b) => Number(Boolean(b.photo)) - Number(Boolean(a.photo)));
    }
    const count = get("discover-count");
    const showing = Math.min(matching.length, limit);
    count.textContent = ((!savedIndex && !liveIndex) || filters.badBudget) ? "" : showing < matching.length
      ? `Showing ${showing} of ${matching.length} results`
      : matching.length ? `${matching.length} ${matching.length === 1 ? "result" : "results"}` : "No matches in the available search results.";
    get("discover-results").innerHTML = matching.slice(0, limit).map(offer => resultMarkup(offer, now, options.get(offer.productKey))).join("");
    get("discover-more").hidden = showing === matching.length;
  }

  function optionLinks(group, now) {
    if (!group || group.length < 2) return "";
    const links = group.map(o => {
      const label = o.options.map(([k,v]) => k + " " + v).join(" · ") || o.sku?.model || o.title;
      const quote = !o.previousObservation && usableQuote(o, now) && o.price !== null && o.currency ? " · " + amount(o.price, o.currency) : "";
      // Each option has its own history. Say only what was observed for this one.
      const seen = quote && o.history && !o.history.optedOut && o.history.days > 1
        ? ` · at this price on ${o.history.sameDays} of ${o.history.days} observed days` + (o.history.lower
          ? ` · lower ${amount(o.history.lower.price, o.history.currency)} seen ${dayFormatter.format(o.history.lower.at)}` : "") : "";
      return `<li>${compareButton(o)} <a href="${html(o.url)}" target="_blank" rel="noopener noreferrer">${html(label + quote)}</a>${html(seen)}</li>`;
    });
    return `<details><summary>${group.length} listed options</summary><ul>${links.join("")}</ul></details>`;
  }

  function resultMarkup(offer, now, group) {
    const publisher = offer.kind === "publisher_lead";
    const evidence = publisher ? "Publisher lead" : offer.publishedHome ? "Deal Radar Home listing" : "Retailer listing";
    let price = "Price unknown";
    let reference = "";
    if (!offer.validityKnown) price = "Quote validity unknown";
    else if (!usableQuote(offer, now)) price = "Quote expired";
    else if (offer.price !== null) {
      const basis = publisher ? "Reported price" : offer.previousObservation ? "Last seen price" : offer.priceScope === "product" ? "Product-level price" : "Captured item price";
      price = `${basis} ${amount(offer.price, offer.currency)}`;
      if (!publisher && offer.listPrice > offer.price) {
        const discount = Math.round((1 - offer.price / offer.listPrice) * 100);
        if (discount > 0) reference = offer.currency
          ? `Retailer list price ${amount(offer.listPrice, offer.currency)} · ${discount}% below list`
          : `${discount}% below retailer list price · currency unknown`;
      }
    }
    if (publisher && offer.reportedUSD !== null && usableQuote(offer, now)) {
      price = "DealNews reported " + amount(offer.reportedUSD, "USD");
    }
    if (!publisher && !reference && offer.catalogMarkdown && usableQuote(offer, now)) reference = `Retailer catalog markdown · ${offer.catalogMarkdown}% below list`;
    const summary = [offer.category, ...(publisher ? offer.retailers : []), ...offer.options.map(([name, value]) => `${name} ${value}`)].filter(Boolean).join(" · ");
    return `<li class="discover-result">
      ${photoMarkup(offer)}
      <div class="discover-result-copy">
        <p class="discover-result-source">${publisherSource(offer)} <span>${evidence}</span></p>
        <a href="${html(offer.url)}" target="_blank" rel="noopener noreferrer">${html(offer.title)}</a>
        ${summary ? `<p>${html(summary)}</p>` : ""}
        ${optionLinks(group, now)}
        ${historyMarkup(offer)}
        ${photoNote(offer)}
        <p><time datetime="${html(offer.observedISO)}">${html(dateLabel(offer.observedAt))}</time> · ${stockEvidence(offer)}</p>
      </div>
      <div class="discover-result-price">${html(price)}
        ${reference ? `<span>${html(reference)}</span>` : ""}
        ${compareButton(offer)}
      </div>
    </li>`;
  }

  function stockEvidence(offer) {
    if (offer.previousObservation) return "Earlier observation · Stock unverified on refresh";
    if (offer.publishedHome) return usableQuote(offer, Date.now())
      ? "Published Home feed · listed as available at capture" : "Published Home observation expired";
    if (offer.kind === "publisher_lead") return "Check price and stock with the retailer";
    if (offer.available === false) return offer.stockRechecked
      ? "Stock rechecked · unavailable at capture" : "Retailer reported unavailable";
    if (offer.available === true) return offer.stockRechecked
      ? "Stock rechecked at capture" : "Retailer reported available at capture";
    return "Stock unverified";
  }

  function dateLabel(ms) {
    return dateFormatter.format(ms);
  }

  function amount(price, currency) {
    if (!currency) return `${price.toFixed(2)} · currency unknown`;
    if (!priceFormatters.has(currency)) priceFormatters.set(currency, new Intl.NumberFormat("en-US", {
      style: "currency", currency, currencyDisplay: currency === "USD" ? "symbol" : "code",
    }));
    return priceFormatters.get(currency).format(price);
  }

  function coverageMarkup(sources, name) {
    return sources.map(source => {
      const status = SOURCE_LABELS.get(source.status) || "Unknown status";
      const limited = [source.previous_count > 0 ? ` · ${source.previous_count} last seen earlier` : "", source.incomplete === true ? " · Partial source results" : "",
        Number.isSafeInteger(source.omitted) && source.omitted > 0 ? ` · ${source.omitted} omitted` : ""].join("");
      const feeds = source.name === "DealNews" && Array.isArray(source.feeds) ? source.feeds.map(feed => {
        const allowed = {"https://www.dealnews.com/c142/Electronics/?rss=1":"Electronics",
                         "https://www.dealnews.com/c175/Electronics/Gadgets/?rss=1":"Gadgets"};
        return Object.hasOwn(allowed, feed?.url) ? ` · <a href="${html(feed.url)}" target="_blank" rel="noopener noreferrer">${allowed[feed.url]} RSS</a>` : "";
      }).join("") : "";
      return `<li><strong>${html(source.name)}</strong> · ${name} · ${status} · ${source.count} ${source.count === 1 ? "result" : "results"}${limited}${feeds}</li>`;
    }).join("");
  }

  function renderCategories(liveIndex) {
    if (categorySources[0] === savedIndex && categorySources[1] === liveIndex) return;
    categorySources = [savedIndex, liveIndex];
    const categories = new Map();
    for (const offers of [savedIndex?.offers || [], liveIndex?.offers || []]) {
      for (const offer of offers) {
        if (INTEREST_LABELS.has(offer.interest) && offer.interest !== offer.categoryKey) {
          categories.set("interest/" + offer.interest, INTEREST_LABELS.get(offer.interest));
        }
        if (INTEREST_LABELS.has(offer.categoryKey)) {
          categories.set("interest/" + offer.categoryKey, INTEREST_LABELS.get(offer.categoryKey));
        } else if (offer.categoryKey && !categories.has(offer.categoryKey)) {
          categories.set(offer.categoryKey, offer.category);
        }
      }
    }
    const sorted = [...categories].sort((a, b) => a[1].localeCompare(b[1]));
    const markup = '<option value="">All categories</option>' +
      sorted.map(([key, label]) => `<option value="${html(key)}">${html(label)}</option>`).join("");
    if (markup !== renderedCategories) {
      const selected = categoryInput.value;
      categoryInput.innerHTML = markup;
      categoryInput.value = categories.has(selected) ? selected : "";
      categoryInput.disabled = categories.size === 0;
      renderedCategories = markup;
    }
  }

  function render() {
    const now = Date.now();
    const liveIndex = liveSearch?.index;
    renderCategories(liveIndex);
    const filters = currentFilters();
    const summary = index => {
      if (!isBroadBrowse(filters)) return index.catalogSummary;
      const parts = ["Entire catalog", index.catalogSummary];
      if (index.freshDeals !== null) parts.push("At capture, " + index.freshDeals + " distinct deals checked in the last 24h with stock, price and photo");
      if (index.newDeals !== null) parts.push(index.newDeals + " first seen after the initial scan in the last 24h");
      return parts.join(" · ");
    };
    onlinePhotoButton.hidden = onlinePhotos || !savedIndex?.hasMissingPhotos;
    const indexStatus = get("discover-index-status");
    if (savedIndex) {
      const older = !Number.isFinite(now) || now < savedIndex.generatedAt || now - savedIndex.generatedAt > DAY_MS;
      const bounded = savedIndex.truncated ? (savedIndex.omitted ? ` · ${savedIndex.omitted} offers omitted` : " · Results limited") : "";
      indexStatus.textContent = `${older ? "Older snapshot" : "Search index"} · ${dateLabel(savedIndex.generatedAt)} · ${summary(savedIndex)}${bounded}`;
    } else indexStatus.textContent = indexState === "unavailable" ? "Search index unavailable." : "Loading search index…";
    get("discover-reload").hidden = indexState !== "unavailable";

    const budget = get("discover-budget-status");
    budget.hidden = !filters.badBudget;
    budget.textContent = filters.badBudget ? "Enter a nonnegative USD price with up to two decimal places." : "";
    liveButton.hidden = !liveURL;
    liveButton.textContent = filters.query.text ? "Search stores now" : "Browse store sales";
    liveButton.disabled = !filters.canSearchStores || liveSearch?.state === "loading";
    const liveStatus = get("discover-live-status");
    liveStatus.hidden = !liveSearch;
    liveStatus.textContent = liveSearch?.state === "loading" ? "Searching stores…" :
      liveIndex ? `Store search finished · ${dateLabel(liveIndex.generatedAt)} · ${summary(liveIndex)}${liveIndex.truncated ? " · Results limited" : ""}` :
      liveSearch ? "Store search unavailable." : "";
    const coverage = get("discover-coverage");
    const coverageRows = coverageMarkup(liveIndex?.sources || [], "Store search") + coverageMarkup(savedIndex?.sources || [], "Index");
    coverage.hidden = !coverageRows;
    if (coverageRows !== renderedCoverage) {
      get("discover-sources").innerHTML = coverageRows;
      renderedCoverage = coverageRows;
    }

    renderResults(filters, now, liveIndex);
    renderSpotlight(filters, now);
    renderPinnedChanges(liveIndex);
    renderHistoryStatus(liveIndex);
    renderEditorial(filters, now, liveIndex);
    if (filters.query.text !== renderedExternalQuery) {
      get("discover-links").innerHTML = OTHER_SITES.map(([site, homepage, searchURL, param]) => {
        const url = new URL(filters.query.text ? searchURL : homepage);
        if (filters.query.text) url.searchParams.set(param, filters.query.text);
        return `<li><a href="${html(url.href)}" target="_blank" rel="noopener noreferrer">${site}</a></li>`;
      }).join("");
      renderedExternalQuery = filters.query.text;
    }
  }

  if (get("discover-snapshot")?.textContent) {
    radarButton.hidden = true;
    switchView(true);
  } else if (window.DEAL_RADAR_CONFIG?.OPEN_DISCOVER) {
    switchView(true);
  }

  function html(value) {
    return String(value).replace(/[&<>"']/g, char => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"})[char]);
  }
})();
