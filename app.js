/* Deal Radar frontend — fetch the published deals.json and render it.
   The frontend makes NO stock/discount decisions; it renders what the NAS
   crawler already decided. It only handles display: filtering, sorting,
   freshness, and the (read-only) notification status. */

const CFG = window.DEAL_RADAR_CONFIG || {};
const SIZE_LABELS = { medium: "Medium", "34x32": "34×32", short_34: "34 Shorts", shoe_12: "Size 12", one_size: "One size" };
const VERTICAL_LABELS = { apparel: "Clothes", gear: "Gear", electronics: "Tech", localllm: "Local LLM", storage: "Storage" };
// Display-only mirror of storage.GREAT_USD_PER_TB: the crawler already applied
// the $/TB rule; this only decides whether a card gets the "Great $/TB" marker.
const GREAT_USD_PER_TB = 100;
const LOCALLLM_LABELS = { apple: "Apple", nvidia: "NVIDIA", amd: "AMD", pc: "PC" };
const GARMENT_LABELS = {
  tee: "Tees",
  polo: "Polos",
  shirt: "Shirts",
  long_sleeve: "Long sleeve",
  quarter_zip: "Quarter zips",
  hoodie: "Hoodies",
  sweatshirt: "Sweatshirts",
  sweater: "Sweaters",
  outerwear: "Outerwear",
  shorts: "Shorts",
  pants: "Pants",
  joggers: "Joggers",
  footwear: "Shoes",
  hat: "Hats",
  accessory: "Accessories",
  other: "Other",
};
const GEAR_LABELS = {
  knife: "Knives",
  light: "Lights",
  flashlight: "Flashlights",
  cooler: "Coolers",
  drinkware: "Drinkware",
  hat: "Hats",
  case: "Cases",
  camp: "Camp",
  bag: "Bags",
  accessory: "Accessories",
  tech: "Tech",
  ssd: "SSD",
  laptop: "Laptops",
  desktop: "Desktops",
  display: "Displays",
  tablet: "Tablets",
  phone: "Phones",
  watch: "Watches",
  nas: "NAS",
  power: "Power",
  vacuum: "Robot vacuums",
  camera: "Camera gear",
  other: "Other",
};
const TRIAL_BRANDS = new Set(["Myles Apparel", "Straight Down", "Cuts", "Linksoul", "True Classic"]);
const TRIAL_PREF = "dealRadar.includeTrialBrands";
const DISABLED_BRANDS_PREF = "dealRadar.disabledBrands";
const DISABLED_SOURCES_PREF = "dealRadar.disabledSources";
const ENABLED_TRIAL_BRANDS_PREF = "dealRadar.enabledTrialBrands";
const HIDDEN_IDS_PREF = "dealRadar.hiddenIds";
const WATCHED_IDS_PREF = "dealRadar.watchedIds";
const WATCH_PINS_PREF = "dealRadar.exactWatches.v1";
const SEEN_IDS_PREF = "dealRadar.seenIds";
const LAST_OPEN_AT_PREF = "dealRadar.lastOpenAt";
const WATCHED_ONLY_PREF = "dealRadar.watchedOnly";
const NEW_ONLY_PREF = "dealRadar.newOnly";
const DROPS_ONLY_PREF = "dealRadar.dropsOnly";
const HUNTS_PREF = "dealRadar.targetHunts.v1";
const BRANDS_EXPANDED_PREF = "dealRadar.brandsExpanded";
const PRODUCTS_PREF = "dealRadar.hiddenProducts.v1";
const PHRASES_PREF = "dealRadar.hiddenPhrases.v1";
const pref = window.DealPreferences;

const DEFAULT_HUNTS = [
  { id: "hunt:cloudvista3", query: "Cloudvista 3", maxPrice: 110, label: "On Cloudvista 3", usdOnly: true },
  { id: "hunt:cloudvista2", query: "Cloudvista 2", maxPrice: 130, label: "On Cloudvista 2", usdOnly: true },
  { id: "hunt:cloudmonster3", query: "Cloudmonster 3", maxPrice: 110, label: "On Cloudmonster 3", usdOnly: true },
  { id: "hunt:cloudsurfer", query: "Cloudsurfer", maxPrice: 100, label: "On Cloudsurfer (Size 12)", usdOnly: true },
  { id: "hunt:jamesbrand", query: "The James Brand", maxPrice: null, label: "The James Brand" },
  { id: "hunt:switch2", query: "Switch 2", maxPrice: 60, label: "Nintendo Switch 2", usdOnly: true, excludeTerms: ["yolink", "in-wall", "light switch", "smart switch"] },
  { id: "hunt:ssd4tb", query: "4TB SSD", maxPrice: 280, label: "4TB NVMe / Portable SSD", vertical: "storage", minCapacityGb: 3800, usdOnly: true },
  { id: "hunt:llm128", query: "128GB", maxPrice: 4000, label: "128GB Local LLM Rig", vertical: "localllm", minRamGb: 128, usdOnly: true },
];

function loadHunts() {
  try {
    const raw = localStorage.getItem(HUNTS_PREF);
    if (!raw) return DEFAULT_HUNTS.map(h => ({ ...h }));
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return DEFAULT_HUNTS.map(h => ({ ...h }));
    const byId = new Map(DEFAULT_HUNTS.map(h => [h.id, h]));
    return parsed
      .filter(h => h && typeof h.id === "string" && typeof h.query === "string" && h.query.trim())
      .map(h => {
        // Upgrade older saved default hunts with Wave 10 typed constraints cleanly.
        const def = byId.get(h.id);
        return def ? { ...def, ...h, vertical: h.vertical ?? def.vertical, minRamGb: h.minRamGb ?? def.minRamGb, minCapacityGb: h.minCapacityGb ?? def.minCapacityGb, excludeTerms: h.excludeTerms ?? def.excludeTerms, usdOnly: h.usdOnly ?? def.usdOnly } : h;
      });
  } catch (_) {
    return DEFAULT_HUNTS.map(h => ({ ...h }));
  }
}

function saveHunts() {
  try { localStorage.setItem(HUNTS_PREF, JSON.stringify(state.hunts)); } catch (_) {}
}

const state = {
  data: null,
  searchQuery: "",
  searchTerms: [],
  brands: new Set(),
  vertical: "all",
  garment: "all",
  gearType: "all",
  size: "all",
  sort: "score",
  watchedOnly: localStorage.getItem(WATCHED_ONLY_PREF) === "1",
  newOnly: localStorage.getItem(NEW_ONLY_PREF) === "1",
  dropsOnly: localStorage.getItem(DROPS_ONLY_PREF) === "1",
  includeTrialBrands: localStorage.getItem(TRIAL_PREF) === "1",
  disabledBrands: loadSet(DISABLED_BRANDS_PREF),
  disabledSources: loadSet(DISABLED_SOURCES_PREF),
  enabledTrialBrands: loadSet(ENABLED_TRIAL_BRANDS_PREF),
  hiddenIds: loadSet(HIDDEN_IDS_PREF),
  watchedIds: loadSet(WATCHED_IDS_PREF),
  watchPins: loadWatchPins(),
  seenIds: loadSet(SEEN_IDS_PREF),
  newIds: new Set(),
  hiddenProducts: loadArray(PRODUCTS_PREF),
  hiddenPhrases: loadSet(PHRASES_PREF),
  hunts: loadHunts(),
  visibleLimit: 60,
  renderSignature: "",
  offerSignature: "",
  renderNow: null,
  usingSavedFeed: false,
  kickstarter: null,
  kickstarterMode: "best",
  onBoardFilter: "all",
  onBoardQuery: "",
  shoeBoardScope: "on",
  sourceHealthFilter: "all",
  expandedShoeGroups: new Set(),
};

const $ = (sel) => document.querySelector(sel);
const searchIndex = new WeakMap();
const brandNamesCache = new WeakMap();
const representativeCache = new WeakMap();
const siblingColorCounts = new WeakMap();
const offerValidity = window.OfferValidity;
const feedURL = CFG.DEALS_URL || "./deals.json";
const kickstarterURL = CFG.KICKSTARTER_URL || null;
const feedCacheKey = "dealRadar.lastGoodFeed:" + new URL(feedURL, location.href).href;
const feedCheckInterval = 15 * 60 * 1000;
let lastFeedCheck = null, feedRequest = null, controlsReady = false, capturedOpen = false;
const offerClock = offerValidity.createOfferClock({getFeed: () => state.data, now: () => Date.now(),
  setTimer: (fn, delay) => window.setTimeout(fn, delay), clearTimer: id => window.clearTimeout(id),
  isVisible: () => document.visibilityState !== "hidden",
  onTick: at => {
    refreshOfferViews(at, {force: false});
    if (Number.isFinite(at) && lastFeedCheck !== null &&
        (at < lastFeedCheck || at - lastFeedCheck >= feedCheckInterval)) checkFeed();
  }});

function decisionNow() { return state.renderNow === null ? Date.now() : state.renderNow; }
function refreshOfferViews(at = Date.now(), {force = true} = {}) {
  if (!state.data) return;
  const previous = state.renderNow;
  state.renderNow = at;
  try {
    renderFreshness(at);
    const signature = JSON.stringify(state.data.deals.map(d => [d.id, offerValidity.classifyOffer(d, state.data, at).state]));
    if (force || signature !== state.offerSignature) {
      const focused = document.activeElement;
      const focusKind = focused?.dataset?.focusKind;
      const focusKey = focused?.dataset?.focusKey;
      const focusGroup = focused?.dataset?.focusGroup;
      const group = focused?.parentElement?.id;
      const value = focused?.dataset?.value;
      const focusedCard = focused?.closest?.('.card');
      const offerId = focusedCard?.dataset.offerId;
      const comparisonId = focused?.dataset?.comparisonId;
      const action = focused?.dataset?.action;
      const menuOpen = focusedCard?.querySelector('.card-menu-button')?.getAttribute('aria-expanded') === 'true';
      const cardSelector = focused?.classList?.contains('card-menu-button') ? '.card-menu-button' : '.card-main';
      buildChips(at); renderBrandManager(at); renderPersonalLists(at);
      if (force || state.vertical !== 'macbook128') renderGrid(at);
      if (focusKind && focusKey != null) {
        [...document.querySelectorAll('[data-focus-kind]')].find(node => node.dataset.focusKind === focusKind
          && node.dataset.focusKey === focusKey && node.dataset.focusGroup === focusGroup)?.focus();
      } else if (group && value != null) {
        const container = document.getElementById(group);
        [...(container?.children || [])].find(node => node.dataset.value === value)?.focus();
      } else if (offerId) {
        const cards = [...document.querySelectorAll('.card')];
        const comparison = comparisonId && [...document.querySelectorAll('.comparison-link')]
          .find(node => node.dataset.comparisonId === comparisonId);
        const card = cards.find(node => node.dataset.offerId === (comparisonId || offerId)) ||
          cards.find(node => node.dataset.offerId === offerId);
        if (comparison) comparison.focus();
        else if (card) {
          if (menuOpen) { card.querySelector('.card-menu').hidden = false; card.querySelector('.card-menu-button').setAttribute('aria-expanded', 'true'); }
          (action ? [...card.querySelectorAll('[data-action]')].find(node => node.dataset.action === action) : card.querySelector(cardSelector))?.focus();
        } else { const count = $('#count'); count.tabIndex = -1; count.focus(); }
      }
    } else {
      // Text-only age refresh preserves card/menu/focus identity on heartbeats.
      for (const node of document.querySelectorAll('.price-checked')) {
        const checked = offerValidity.parseAbsoluteInstant(node.dataset.checked);
        if (checked !== null) node.textContent = `Price checked ${formatAge((at - checked) / 60000)}`;
      }
    }
    state.offerSignature = signature;
  } finally { state.renderNow = previous; }
}

init();

function init() {
  setupNotify();
  const brandFilter = $("#brand-filter");
  brandFilter.open = localStorage.getItem(BRANDS_EXPANDED_PREF) === "1";
  brandFilter.addEventListener("toggle", () => {
    localStorage.setItem(BRANDS_EXPANDED_PREF, brandFilter.open ? "1" : "0");
  });
  $("#feed-refresh").addEventListener("click", () => checkFeed(true));
  document.addEventListener('visibilitychange', () => offerClock.refresh());
  window.addEventListener('pageshow', () => offerClock.start());
  window.addEventListener('focus', () => offerClock.refresh());
  window.addEventListener('pagehide', () => offerClock.stop());
  checkFeed();
  offerClock.start();
}

function checkFeed(manual = false) {
  if (feedRequest) return feedRequest;
  lastFeedCheck = Date.now();
  const button = $("#feed-refresh");
  button.disabled = true;
  if (manual) $("#feed-refresh-status").textContent = "Checking…";
  feedRequest = readPublishedFeed(manual).finally(() => {
    button.disabled = false;
    feedRequest = null;
  });
  return feedRequest;
}

async function readPublishedFeed(manual) {
  const previous = state.data;
  let incoming = null, error;
  try {
    // Let the browser revalidate the published file, including ETag/304 support.
    const res = await fetch(feedURL, { cache: "no-cache", signal: AbortSignal.timeout(10000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    if (!validFeed(data)) throw new Error("Invalid feed");
    incoming = data;
  } catch (err) { error = err; }

  // Another tab can accept a newer copy while this request is in flight.
  let cached = readCachedFeed(feedCacheKey);
  if (!incoming) {
    const idbCached = await loadFeedFromIDB(feedCacheKey);
    if (idbCached && (!cached || (idbCached.deals?.length || 0) >= (cached.deals?.length || 0) &&
        offerValidity.parseAbsoluteInstant(idbCached.generated_at) >= offerValidity.parseAbsoluteInstant(cached.generated_at))) {
      cached = idbCached;
    }
  }
  if (!controlsReady && cached) bindCachedWatches(cached);
  let chosen = incoming || previous || cached;
  for (const held of [previous, cached]) {
    if (held && chosen && offerValidity.parseAbsoluteInstant(held.generated_at) <= Date.now() &&
        offerValidity.parseAbsoluteInstant(held.generated_at) > offerValidity.parseAbsoluteInstant(chosen.generated_at)) chosen = held;
  }
  const status = $("#feed-refresh-status");
  if (!chosen) {
    $("#freshness").textContent = `could not load deals: ${error?.message || "Unavailable"}`;
    $("#freshness").classList.add("stale");
    status.textContent = "Refresh to retry.";
    return;
  }
  const changed = !previous || previous.generated_at !== chosen.generated_at ||
    (chosen !== previous && JSON.stringify(previous) !== JSON.stringify(chosen));
  state.usingSavedFeed = chosen !== incoming;
  if (changed) state.data = chosen;
  if (chosen === incoming) {
    if (changed) {
      saveFeedCache(feedCacheKey, incoming);
    }
    if (!capturedOpen) { captureNewSinceLastOpen(); capturedOpen = true; }
    else if (changed) {
      for (const row of rawConfiguredDeals()) {
        if (!state.seenIds.has(row.id)) state.newIds.add(row.id);
      }
    }
  }
  if (error) status.textContent = "Refresh failed. Showing saved deals.";
  else if (state.usingSavedFeed) status.textContent = "Kept a newer saved feed.";
  else if (changed && previous) {
    // The highest-ranked card can remain first even as the underlying feed changes.
    const oldIDs = new Set(previous.deals.map(d => d.id));
    const newIDs = new Set(chosen.deals.map(d => d.id));
    const added = [...newIDs].filter(id => !oldIDs.has(id)).length;
    const removed = [...oldIDs].filter(id => !newIDs.has(id)).length;
    status.textContent = `Updated deals. ${added} added · ${removed} removed.`;
  }
  else if (manual) status.textContent = previous ? "Checked. No newer feed." : "Loaded deals.";
  else status.textContent = "";

  if (!controlsReady) {
    setupFeedControls();
    controlsReady = true;
  }
  if (changed) {
    migrateHiddenProducts();
    renderSources();
    refreshOfferViews();
    offerClock.refresh();
  } else {
    renderFreshness();
  }
  if (kickstarterURL && (manual || !state.kickstarter)) loadKickstarterFeed();
}

async function loadKickstarterFeed() {
  if (!kickstarterURL) return;
  try {
    const res = await fetch(kickstarterURL, { cache: "no-cache", signal: AbortSignal.timeout(10000) });
    if (!res.ok) return;
    const data = await res.json();
    if (data && Array.isArray(data.projects)) {
      state.kickstarter = data;
      refreshOfferViews();
    }
  } catch (_) {}
}

function openKickstarterProjects(at = decisionNow()) {
  const list = state.kickstarter?.projects;
  if (!Array.isArray(list)) return [];
  return list
    .filter(p => {
      if (!p || typeof p !== "object") return false;
      if (pref.isExcludedKickstarter && pref.isExcludedKickstarter(p)) return false;
      const dl = offerValidity.parseAbsoluteInstant(p.deadline);
      if (dl === null || dl <= at) return false;
      if (!state.searchTerms.length) return true;
      const hay = pref.words([p.name, p.blurb, p.category].filter(Boolean).join(" "));
      return state.searchTerms.every(term => hay.includes(term));
    })
    .sort((a, b) => (offerValidity.parseAbsoluteInstant(a.deadline) || Infinity) - (offerValidity.parseAbsoluteInstant(b.deadline) || Infinity));
}

function kickstarterInterestScore(p) {
  const text = `${p.name || ""} ${p.blurb || ""} ${p.category || ""}`;
  let score = 0;
  if (/\b(titanium|knife|knives|edc|everyday carry|pocket tool|multitool|flashlight|lantern|pen)\b/i.test(text)) score += 35;
  if (/\b(espresso|coffee|grinder|pour[- ]?over|camp|camping|tent|sleeping|stove|grill|pizza)\b/i.test(text)) score += 30;
  if (/\b(3d print|laser|cnc|mini pc|nas|smart home|matter|zigbee|watch|mechanical|audio|dac|headphone|switch|handheld|gaming)\b/i.test(text)) score += 25;
  if (Number.isFinite(p.backers)) score += Math.min(20, Math.log10(Math.max(1, p.backers)) * 6);
  if (Number.isFinite(p.percent_funded) && p.percent_funded >= 200) score += 8;
  return score;
}

function formatLaunchedAgo(iso, at = decisionNow()) {
  const ts = offerValidity.parseAbsoluteInstant(iso);
  if (ts === null || ts > at) return null;
  const hrs = (at - ts) / 3600000;
  if (hrs < 24) return `Launched ${Math.max(1, Math.round(hrs))}h ago`;
  const days = Math.round(hrs / 24);
  return `Launched ${days}d ago`;
}

function isOnSize12(d) {
  return Boolean(d && (d.brand === "On" || d.brand === "On Inc.") && d.size_bucket === "shoe_12");
}

function isAnyShoeSize12(d) {
  return Boolean(d && d.size_bucket === "shoe_12");
}

function shoeModelKey(d) {
  if (isOnSize12(d)) return onShoeModelKey(d);
  const brand = String(d?.brand || "").trim();
  const brandPrefix = brand ? new RegExp("^" + brand.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\b[\\s\\-–—·]*", "i") : null;
  let raw = String(d?.title || "")
    .replace(/\b(?:men'?s?|mens|shoes?|sneakers?|boots?|loafers?|oxfords?|clearance|sale|final sale)\b/gi, " ")
    .replace(/\s*[-|–—]\s*(?:black|white|grey|gray|navy|blue|brown|tan|olive|green|red|khaki|beige|ivory|sand|stone|charcoal|espresso|cognac|ch\s+\w+).*$/i, "")
    .replace(/[()|\-–—]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (brandPrefix) raw = raw.replace(brandPrefix, "").trim();
  const short = raw.split(" ").slice(0, 4).join(" ");
  return short ? `${brand} · ${short}` : (brand || "Footwear");
}

function currencySymbol(deal) {
  const cur = String(deal?.currency || "").toUpperCase();
  if (cur === "EUR") return "€";
  if (cur === "GBP") return "£";
  return "$";
}

function fmtMoney(n, deal) {
  return currencySymbol(deal) + fmtPrice(n, deal);
}

function observedDrop(d, at = decisionNow()) {
  const rawPts = Array.isArray(d?.price_points) ? d.price_points : [];
  const points = rawPts
    .map(p => {
      if (Array.isArray(p) && p.length >= 2) {
        const price = Number(p[1]);
        const ts = Date.parse(String(p[0] || ""));
        return Number.isFinite(price) && price > 0 ? { ts: Number.isFinite(ts) ? ts : null, day: String(p[0] || ""), price } : null;
      }
      if (p && typeof p === "object") {
        const price = Number(p.price ?? p.p);
        const day = String(p.day ?? p.d ?? "");
        const ts = Date.parse(day);
        return Number.isFinite(price) && price > 0 ? { ts: Number.isFinite(ts) ? ts : null, day, price } : null;
      }
      return null;
    })
    .filter(Boolean);
  if (points.length < 2) return null;
  const prices = points.map(p => p.price);
  const current = Number.isFinite(d.sale_price) ? d.sale_price : prices[prices.length - 1];
  const high = Math.max(...prices);
  const low = Math.min(...prices);
  const flat = Math.abs(high - low) < 0.01;
  const dollars = Math.max(0, high - current);
  const pct = high > 0 ? Math.round((dollars / high) * 100) : 0;

  // Locate the most recent distinct price transition (ignore repeated flat tails)
  let prevPrice = null;
  let lastChangeTs = null;
  let lastChangeDay = "";
  for (let i = points.length - 1; i >= 1; i--) {
    if (Math.abs(points[i].price - points[i - 1].price) >= 0.01) {
      prevPrice = points[i - 1].price;
      lastChangeTs = points[i].ts;
      lastChangeDay = points[i].day;
      break;
    }
  }
  const latestDelta = prevPrice !== null ? current - prevPrice : 0;
  const latestDropPct = prevPrice && latestDelta < 0 ? Math.round((-latestDelta / prevPrice) * 100) : 0;
  const refNow = Number.isFinite(at) ? at : Date.now();
  const latestMoveDaysAgo = lastChangeTs !== null ? Math.max(0, (refNow - lastChangeTs) / 86400000) : null;
  const roseBack = !flat && current >= high - 0.01;
  const roseFromLow = !flat && current > low * 1.015;
  const recentRealDrop = !flat && latestDelta < -0.01 && latestDropPct >= 5 &&
    (latestMoveDaysAgo === null || latestMoveDaysAgo <= 7.5) && current <= low * 1.02;

  return {
    points, prices, high, low, current, dollars, pct, flat,
    days: d.history_days || 0,
    prevPrice, latestDelta, latestDropPct, latestMoveDaysAgo, lastChangeDay,
    roseBack, roseFromLow, recentRealDrop,
  };
}

function isRealDropOrLow(d, at = decisionNow()) {
  if (d.price_drop_percent >= 5 && Number.isFinite(d.previous_price) && d.previous_price > d.sale_price) return true;
  const obs = observedDrop(d, at);
  if (obs) {
    if (obs.flat) return false;
    if (obs.roseBack || obs.roseFromLow) return false;
    if (obs.recentRealDrop) return true;
    if (d.is_at_low && obs.days >= 14 && obs.current <= obs.low * 1.01 && obs.pct >= 10) return true;
    return false;
  }
  return Boolean(d.is_at_low && (d.history_days || 0) >= 14 && !isFlatPermanentMarkdown(d));
}

function sparklineMarkup(d, at = decisionNow()) {
  const obs = observedDrop(d, at);
  // Hide flat 2-point charts (3,660+ unchanged items) so only real price movement draws visual attention.
  if (!obs || obs.flat) return "";
  const W = 68, H = 20, pad = 2.5;
  const pts = obs.points.slice(-24);
  const span = obs.high - obs.low;
  const tsList = pts.map(p => p.ts);
  const haveDates = tsList.every(t => t !== null) && tsList[tsList.length - 1] > tsList[0];
  const minTs = haveDates ? tsList[0] : 0;
  const maxTs = haveDates ? tsList[tsList.length - 1] : pts.length - 1;
  const coords = pts.map((p, idx) => {
    const frac = haveDates
      ? (p.ts - minTs) / (maxTs - minTs)
      : (pts.length === 1 ? 0.5 : idx / (pts.length - 1));
    const x = pad + frac * (W - pad * 2);
    const y = span < 0.01 ? H / 2 : pad + (1 - (p.price - obs.low) / span) * (H - pad * 2);
    return [x, y];
  });
  const poly = coords.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
  const [lx, ly] = coords[coords.length - 1];
  const dropped = !obs.roseBack && !obs.roseFromLow && obs.current < obs.high - 0.01;
  const cls = dropped ? "spark-drop" : "spark-flat";
  const sym = currencySymbol(d);
  let label;
  if (dropped) {
    label = `↓ ${sym}${Math.round(obs.dollars)} from ${sym}${fmt(obs.high)}`;
  } else if (obs.roseBack) {
    label = `Back to ${fmtMoney(obs.current, d)}`;
  } else {
    label = `Up ${sym}${Math.round(obs.current - obs.low)} from low`;
  }
  const title = `Tracked range: ${sym}${fmt(obs.low)}–${sym}${fmt(obs.high)}${obs.days ? ` over ${obs.days}d` : ""}`;
  return `<div class="sparkline-row ${cls}" title="${escapeAttr(title)}">` +
    `<svg class="sparkline-svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" aria-hidden="true">` +
    `<polyline fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" points="${poly}" />` +
    `<circle cx="${lx.toFixed(1)}" cy="${ly.toFixed(1)}" r="2.2" fill="currentColor" /></svg>` +
    `<span class="sparkline-label">${escapeHtml(label)}</span></div>`;
}

function matchHunt(deal, hunt) {
  if (hunt.usdOnly && deal.currency && String(deal.currency).toUpperCase() !== "USD") return false;
  if (hunt.vertical && verticalOf(deal) !== hunt.vertical) return false;
  if (Number.isFinite(hunt.minRamGb) && (deal.ram_gb || 0) < hunt.minRamGb) return false;
  if (Number.isFinite(hunt.minCapacityGb) && (deal.capacity_gb || 0) < hunt.minCapacityGb) return false;
  const rawHay = [
    deal.brand,
    deal.source,
    deal.title,
    deal.color,
    deal.sku,
    onStyleCode(deal),
    isOnSize12(deal) ? onShoeModelKey(deal) : "",
    deal.ram_gb ? `${deal.ram_gb}gb` : "",
    deal.capacity_gb ? `${deal.capacity_gb >= 1000 ? Math.round(deal.capacity_gb / 1000) + "tb" : deal.capacity_gb + "gb"}` : "",
    VERTICAL_LABELS[verticalOf(deal)],
    gearTypeOf(deal),
  ].filter(Boolean).join(" ");
  if (Array.isArray(hunt.excludeTerms) && hunt.excludeTerms.length) {
    const lowHay = rawHay.toLowerCase();
    if (hunt.excludeTerms.some(ex => lowHay.includes(String(ex).toLowerCase()))) return false;
  }
  const terms = searchWords(hunt.query);
  if (!terms.length) return true;
  const hay = searchWords(rawHay);
  return terms.every(term => hay.some(w => w === term || (term.length > 1 && w.startsWith(term))));
}

function evaluateHunt(hunt, activeDeals) {
  const queryMatches = activeDeals
    .filter(d => matchHunt(d, hunt))
    .sort((a, b) => a.sale_price - b.sale_price || (b.stock_verified === true ? 1 : 0) - (a.stock_verified === true ? 1 : 0));
  const maxP = Number.isFinite(hunt.maxPrice) && hunt.maxPrice > 0 ? hunt.maxPrice : null;
  const hits = maxP === null ? queryMatches : queryMatches.filter(d => d.sale_price <= maxP);
  const nearestAbove = maxP !== null && !hits.length ? queryMatches[0] || null : null;

  let gapNote = null;
  if (!hits.length) {
    if (nearestAbove) {
      const over = nearestAbove.sale_price - maxP;
      gapNote = `Nearest live match is ${fmtMoney(nearestAbove.sale_price, nearestAbove)} at ${storeNameFor(nearestAbove)} (${currencySymbol(nearestAbove)}${over.toFixed(2)} above your $${fmt(maxP)} target).`;
    } else {
      const sources = state.data?.sources || [];
      const qNorm = pref.normalize(hunt.query);
      const matchedSrcs = sources.filter(s => qNorm && (pref.normalize(s.brand).includes(qNorm) || qNorm.includes(pref.normalize(s.brand))));
      if (matchedSrcs.length) {
        const summaries = matchedSrcs.slice(0, 3).map(s => {
          const why = s.status === "blocked"
            ? "blocked upstream"
            : (REASON_LABELS[s.reason] || s.reason || "0 matches right now");
          return `${s.brand} (${s.status} · ${why})`;
        });
        gapNote = `Tracked ${matchedSrcs.length === 1 ? "source" : "sources"}: ${summaries.join("; ")}.`;
      } else if (hunt.vertical === "storage" || /\b(ssd|nvme|tb)\b/i.test(hunt.query)) {
        const storageCount = activeDeals.filter(d => verticalOf(d) === "storage").length;
        gapNote = `Coverage note: ${storageCount} active storage ${storageCount === 1 ? "deal" : "deals"} in the current scan (none ≥4TB).`;
      } else if (hunt.vertical === "localllm") {
        const rigCount = activeDeals.filter(d => verticalOf(d) === "localllm").length;
        gapNote = `Coverage note: ${rigCount} active Local LLM ${rigCount === 1 ? "rig" : "rigs"} in the current scan.`;
      } else {
        gapNote = `No active offers match “${hunt.query}” in the latest scan.`;
      }
    }
  }
  return { hunt, hits, nearestAbove, gapNote };
}

function onShoeLane(d) {
  const t = String(d?.title || "").toLowerCase();
  if (/\b(cloudspike|spike|distance spike|sprint|track)\b/i.test(t)) return "track";
  if (/\b(trail|cloudultra|cloudvista|cloudventure|cloudrock|cloudhorizon|cloudsoma|hike|hiking|boot|boots|waterproof|lowa|salomon|merrell|lone\s+peak)\b/i.test(t)) return "trail";
  return "road";
}

function onShoeModelKey(d) {
  const raw = String(d?.title || "");
  const m = raw.match(/\b(cloud(?:monster\s*hyper|monster\s*\d|surfer\s*(?:max|next|trail(?:\s*\d)?|\d)|swift\s*\d(?:\s*(?:ad|all\s*day))?|runner\s*\d|flyer\s*\d|flow\s*\d|eclipse|stratus\s*\d|tilt|zone|nova\s*(?:form|x|\d)|ultra\s*\d|vista\s*\d|away\s*\d|pulse(?:\s*pro)?|soma|horizon|rock|spike\s*(?:citius\s*\d|1500m|10000m|xc)?|x\s*\d|5|6|boom\s*(?:max|strike|echo\s*\d)?))\b/i);
  let base;
  if (m) {
    base = m[1]
      .replace(/\s+/g, " ")
      .replace(/\ball\s*day\b/i, "AD")
      .trim()
      .replace(/\b\w/g, c => c.toUpperCase())
      .replace(/\bAd\b/g, "AD");
  } else {
    base = raw
      .replace(/\b(?:on\s+running|on|men'?s?|mens|running|shoes?|clearance|sale|for\s+men|waterproof|wide|all\s+day)\b/gi, " ")
      .replace(/\b3[a-z]{2}\d{8}\b/gi, " ")
      .replace(/[()|\-–—]/g, " ")
      .replace(/\s+/g, " ")
      .trim() || "On Running";
  }
  if (/\bwaterproof\b/i.test(raw) && !/\bwaterproof\b/i.test(base)) base += " Waterproof";
  if (/\bwide\b/i.test(raw) && !/\bwide\b/i.test(base)) base += " Wide";
  return base;
}

function onStyleCode(d) {
  for (const field of [d?.mpn, d?.sku, d?.title, d?.url]) {
    const m = String(field || "").match(/(?<![a-z0-9])(3[a-z]{2}\d{8})(?=(?:$|[^a-z0-9]|(?:\d{2,3}[a-z]?$)))/i);
    if (m) return m[1].toUpperCase();
  }
  return null;
}

function isFlatPermanentMarkdown(d) {
  if (Array.isArray(d.price_context) && d.price_context.some(line => /^Same price\b/i.test(String(line || "")))) {
    return true;
  }
  if ((d.history_days || 0) >= 14 && Number.isFinite(d.observed_high) && Number.isFinite(d.observed_low) &&
      Math.abs(d.observed_high - d.sale_price) < 0.01 && Math.abs(d.observed_low - d.sale_price) < 0.01) {
    return true;
  }
  return false;
}

function worthBuyingReason(d, at = decisionNow()) {
  if (d.condition === "used") return null;
  if (/\b(defective|factory\s+second|seconds\s*:)\b/i.test(d.title || "")) return null;
  if (d.currency && String(d.currency).toUpperCase() !== "USD") return null;
  const obs = observedDrop(d, at);
  if (d.price_drop_percent >= 10 && Number.isFinite(d.previous_price) && d.previous_price > d.sale_price) {
    return {
      tier: 1,
      pillar: "drop",
      reason: `Price dropped ${d.price_drop_percent}% since last check (was ${fmtMoney(d.previous_price, d)})`,
    };
  }
  if (obs && obs.recentRealDrop && obs.latestDropPct >= 10) {
    return {
      tier: 1,
      pillar: "drop",
      reason: `Recent drop: down ${currencySymbol(d)}${Math.round(-obs.latestDelta)} (-${obs.latestDropPct}%)`,
    };
  }
  if (isOnSize12(d) && d.sale_price < 120 && onShoeLane(d) !== "track") {
    const bits = ["On Size 12 under $120"];
    if (d.stock_verified === true) bits.push("Stock verified");
    else if (d.discount_percent >= 20) bits.push(`${d.discount_percent}% off list`);
    return { tier: 1, pillar: "on_shoes", reason: bits.join(" · ") };
  }
  const v = verticalOf(d);
  const pillarForVertical = ["electronics", "storage", "localllm"].includes(v) ? "tech" : (v === "gear" ? "gear" : "apparel");
  if (d.is_at_low && (d.history_days || 0) >= 14 && !isFlatPermanentMarkdown(d) && (!obs || (!obs.flat && !obs.roseBack && !obs.roseFromLow))) {
    const belowTyp = Number.isFinite(d.typical_price) && d.typical_price > d.sale_price * 1.05
      ? ` · typical ${fmtMoney(d.typical_price, d)}`
      : "";
    return {
      tier: 2,
      pillar: pillarForVertical,
      reason: `Lowest tracked price (${d.history_days}d)${belowTyp}`,
    };
  }
  if (v === "storage" && perTbOf(d) <= GREAT_USD_PER_TB) {
    return { tier: 2, pillar: "tech", reason: `Great $/TB ($${Math.round(perTbOf(d))}/TB)` };
  }
  // Require verified stock OR >=14d non-flat history below typical price for discount-only picks
  // so brand-new uncorroborated markdowns don't steal Worth Buying Today.
  const notFlat = !isFlatPermanentMarkdown(d) && (!obs || (!obs.flat && !obs.roseBack && !obs.roseFromLow));
  const belowTypical = (d.history_days || 0) >= 14 && Number.isFinite(d.typical_price) && d.typical_price > d.sale_price * 1.05;
  const hasRealEvidence = notFlat && (d.stock_verified === true || belowTypical);
  if (v === "gear" && (d.score || 0) >= 65 && d.discount_percent >= 35 && hasRealEvidence) {
    const suffix = d.stock_verified === true ? "Stock verified" : `Below ${fmtMoney(d.typical_price, d)} typical`;
    return { tier: 3, pillar: "gear", reason: `${d.discount_percent}% off · ${suffix}` };
  }
  if (["electronics", "localllm"].includes(v) && (d.score || 0) >= 55 && d.discount_percent >= 25 && hasRealEvidence) {
    const cond = d.condition === "open_box" ? "Open box" : d.condition === "refurbished" ? "Refurbished" : (d.stock_verified === true ? "Stock verified" : `Below ${fmtMoney(d.typical_price, d)} typical`);
    return { tier: 3, pillar: "tech", reason: `${d.discount_percent}% off · ${cond}` };
  }
  if (v === "apparel" && (d.score || 0) >= 85 && d.discount_percent >= 45 && hasRealEvidence) {
    const suffix = d.stock_verified === true ? "Stock verified" : `Below ${fmtMoney(d.typical_price, d)} typical`;
    return { tier: 4, pillar: "apparel", reason: `${d.discount_percent}% off · ${suffix}` };
  }
  return null;
}

function worthBuyingToday(deals, at = decisionNow(), maxPicks = 8) {
  const candidates = [];
  for (const d of deals) {
    if (!offerValidity.classifyOffer(d, state.data, at).isActive) continue;
    const info = worthBuyingReason(d, at);
    if (!info) continue;
    candidates.push({ deal: d, ...info });
  }
  if (!candidates.length) return [];

  // Prefer diversity across James's core pillars (drop, On Size 12, gear, tech, apparel)
  // with strictly max 1 pick per store so one retailer never dominates the top strip.
  const pillarOrder = ["drop", "on_shoes", "gear", "tech", "apparel"];
  const byPillar = new Map(pillarOrder.map(p => [p, []]));
  for (const c of candidates) {
    const bucket = byPillar.get(c.pillar) || byPillar.get("gear");
    bucket.push(c);
  }
  for (const rows of byPillar.values()) {
    rows.sort((a, b) =>
      a.tier - b.tier ||
      (b.deal.stock_verified === true ? 1 : 0) - (a.deal.stock_verified === true ? 1 : 0) ||
      (b.deal.score || 0) - (a.deal.score || 0) ||
      a.deal.sale_price - b.deal.sale_price
    );
  }

  const picks = [];
  const usedStores = new Set();
  const usedIds = new Set();
  for (let round = 0; round < 3 && picks.length < maxPicks; round++) {
    for (const pillar of pillarOrder) {
      if (picks.length >= maxPicks) break;
      const rows = byPillar.get(pillar) || [];
      const next = rows.find(c => {
        const s = pref.normalize(storeNameFor(c.deal));
        return !usedIds.has(c.deal.id) && (!s || !usedStores.has(s));
      });
      if (!next) continue;
      picks.push(next);
      usedIds.add(next.deal.id);
      const s = pref.normalize(storeNameFor(next.deal));
      if (s) usedStores.add(s);
    }
  }
  return picks;
}

function setupFeedControls() {
  setupBrowsing();
  setupTrialBrands();
  setupBrandManager();
  setupPersonalization();
  setupSearch();
  $("#sort").addEventListener("change", (e) => { state.sort = e.target.value; refreshOfferViews(); });
  $("#controls").hidden = false;
}

function readCachedFeed(key) {
  try {
    const feed = JSON.parse(localStorage.getItem(key));
    return validFeed(feed) ? feed : null;
  } catch (_) { return null; }
}

function validFeed(data) {
  return data && Array.isArray(data.deals) && Array.isArray(data.sources)
    && data.deals.every(d => d && typeof d.id === "string" && typeof d.title === "string" &&
      typeof d.brand === "string" && typeof d.url === "string" && typeof d.in_stock === "boolean" &&
      Number.isFinite(d.sale_price))
    && data.sources.every(s => s && typeof s.brand === "string" && typeof s.status === "string")
    && offerValidity.parseAbsoluteInstant(data.generated_at) !== null && Number.isFinite(data.stale_after_minutes)
    && data.stale_after_minutes > 0;
}

/* Search stays local to the downloaded feed and combines with the filters. */
function searchWords(text) {
  const aliases = { knives: "knife", rucksack: "backpack", daypack: "backpack" };
  return String(text || "")
    .replace(/[øØ]/g, "o")
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\bback\s+packs?\b/g, "backpack")
    .replace(/\b(\d+)\s+(tb|gb)\b/g, "$1$2")
    .replace(/\bcloud\s+(monster|surfer|vista|swift|runner|flyer|flow|eclipse|stratus|tilt|zone|nova|ultra|away|pulse|soma|horizon|rock|spike|boom|venture)\b/g, "cloud$1")
    .replace(/\b([a-z]{5,})(\d)\b/g, "$1 $2")
    .split(/[^a-z0-9]+/).filter(Boolean).map((word) => {
      const singular = word.length > 3 && word.endsWith("s") && !word.endsWith("ss")
        ? word.slice(0, -1) : word;
      return aliases[word] || aliases[singular] || singular;
    });
}

function matchesSearchText(text) {
  if (!state.searchTerms.length) return true;
  const words = searchWords(text);
  return state.searchTerms.every((term) => words.some((word) => word.startsWith(term)));
}

function searchedHardwareWatches() {
  return (state.data.hardware_watches || []).filter((w) =>
    matchesSearchText([w.source, w.title, "MacBook Pro laptop 16 inch 128 GB", w.display_finish].join(" ")));
}

function passesSearch(d) {
  if (!state.searchTerms.length) return true;
  let words = searchIndex.get(d);
  if (!words) {
    words = searchWords([d.brand, d.title, d.category,
      VERTICAL_LABELS[verticalOf(d)], garmentOf(d), labelForGarment(garmentOf(d)),
      gearTypeOf(d), labelForGear(gearTypeOf(d))].filter(Boolean).join(" "));
    searchIndex.set(d, words);
  }
  return state.searchTerms.every((term) => words.some((word) => word.startsWith(term)));
}

function setupSearch() {
  const input = $("#deal-search");
  const clear = $("#clear-search");
  const update = () => {
    state.searchQuery = input.value;
    state.searchTerms = searchWords(input.value);
    clear.hidden = !input.value;
    refreshOfferViews();
  };
  input.addEventListener("input", update);
  clear.addEventListener("click", () => { input.value = ""; update(); input.focus(); });
  $("#search-bar").hidden = false;
}

/* ---------- freshness / staleness ---------- */
function renderFreshness(at = decisionNow()) {
  const { generated_at, stale_after_minutes } = state.data;
  const absolute = offerValidity.parseAbsoluteInstant(generated_at);
  const el = $("#freshness");
  if (!Number.isFinite(at) || absolute === null || absolute > at) {
    el.classList.add('stale'); el.textContent = 'price information time unavailable';
    $('#generated').textContent = absolute === null ? 'Feed time unavailable' : `Scanned ${new Date(absolute).toLocaleString()}`;
    return;
  }
  const gen = new Date(generated_at);
  const ageMin = (at - gen.getTime()) / 60000;
  el.textContent = `checked ${formatAge(ageMin)}`;
  el.classList.toggle('stale', state.usingSavedFeed || ageMin > stale_after_minutes);
  if (ageMin > stale_after_minutes) {
    el.textContent = `data stale — last checked ${formatAge(ageMin)}`;
  }
  if (state.usingSavedFeed) el.textContent = 'saved deals — ' + el.textContent;
  $("#generated").textContent = `Scanned ${gen.toLocaleString([], {
    month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}`;
}

// A store that did not answer the latest crawl keeps its last cards for a while
// (backend carry.py); their price is from that earlier check, so say when.
function priceCheckedLine(d, at = decisionNow()) {
  const checked = Date.parse(d.checked_at);
  const gen = Date.parse(state.data && state.data.generated_at);
  if (!Number.isFinite(checked) || !Number.isFinite(gen) || gen - checked < 3600000) return "";
  return `<span class="watch-note price-checked" data-checked="${escapeAttr(d.checked_at)}">Price checked ${formatAge((at - checked) / 60000)}</span>`;
}

function formatAge(min) {
  if (min < 1) return "just now";
  if (min < 60) return `${Math.round(min)} min ago`;
  const h = min / 60;
  if (h < 24) return `${Math.round(h)} hr ago`;
  return `${Math.round(h / 24)} d ago`;
}

/* ---------- sources panel ---------- */
const REASON_LABELS = {
  no_compare_price: "no sale prices in feed — tracking baseline",
  zero_discounts: "no discounts meet this source’s threshold",
  zero_matching_sizes: "nothing in your sizes",
  zero_policy_matches: "nothing met this section’s rules",
  publisher_leads_held: "publisher posts held as leads",
  empty_feed: "feed returned nothing",
  over_price_cap: "nothing under the $/TB cap",
  robots: "blocked by robots.txt",
};

function renderSources() {
  const ul = $("#sources");
  ul.innerHTML = "";
  const sources = state.data.sources || [];
  const deals = state.data.deals || [];
  const liveBySrc = {};
  const verifiedBySrc = {};
  for (const d of deals) {
    const k = storeNameFor(d);
    liveBySrc[k] = (liveBySrc[k] || 0) + 1;
    if (d.stock_verified === true) verifiedBySrc[k] = (verifiedBySrc[k] || 0) + 1;
  }
  const liveCountOf = (s) => liveBySrc[s.brand] || 0;
  const isMutedSrc = (s) => state.disabledSources.has(s.brand) || state.disabledBrands.has(s.brand);
  const blocked = sources.filter(s => s.status === "blocked").length;
  const activeCount = sources.filter(s => liveCountOf(s) > 0 && !isMutedSrc(s)).length;
  const zeroCount = sources.filter(s => s.status !== "blocked" && s.status !== "stale" && liveCountOf(s) === 0).length;
  const mutedCount = sources.filter(isMutedSrc).length;
  $("#sources-summary").textContent = `${activeCount} active · ${sources.length} tracked${blocked ? ` · ${blocked} blocked` : ""}`;

  const filterHost = document.getElementById("source-health-filters");
  if (filterHost) {
    filterHost.innerHTML = "";
    for (const [key, label, n] of [
      ["all", "All", sources.length],
      ["active", "Delivering", activeCount],
      ["zero", "Zero-yield", zeroCount],
      ["blocked", "Blocked", blocked],
      ["muted", "Muted", mutedCount],
    ]) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "chip source-health-chip";
      btn.setAttribute("aria-pressed", String(state.sourceHealthFilter === key));
      btn.innerHTML = `${label}<span class="n">${n}</span>`;
      btn.addEventListener("click", () => { state.sourceHealthFilter = key; renderSources(); });
      filterHost.appendChild(btn);
    }
  }

  const query = pref.normalize($("#source-search").value);
  const filtered = sources
    .filter(src => {
      if (query && !pref.normalize(src.brand).includes(query)) return false;
      const muted = isMutedSrc(src);
      const liveN = liveCountOf(src);
      if (state.sourceHealthFilter === "active") return liveN > 0 && !muted;
      if (state.sourceHealthFilter === "zero") return src.status !== "blocked" && src.status !== "stale" && liveN === 0;
      if (state.sourceHealthFilter === "blocked") return src.status === "blocked";
      if (state.sourceHealthFilter === "muted") return muted;
      return true;
    })
    .sort((a, b) => liveCountOf(b) - liveCountOf(a) || a.brand.localeCompare(b.brand));

  for (const s of filtered) {
    const li = document.createElement("li");
    const muted = isMutedSrc(s);
    const liveN = liveCountOf(s);
    li.className = "source" + (s.status === "blocked" ? " is-blocked" : "") + (muted ? " is-muted" : "");
    const zeroHealthy = s.status !== "blocked" && liveN === 0;
    const dotClass = zeroHealthy ? "idle" : s.status;
    const reason = s.status === "stale" ? "cooldown skipped" : (liveN === 0 && s.reason ? REASON_LABELS[s.reason] || s.reason : "");
    const verN = verifiedBySrc[s.brand] || 0;
    const metaBits = [reason, verN > 0 ? `✓ ${verN} stock-verified` : "", muted ? "muted" : ""].filter(Boolean).join(" · ");
    li.innerHTML =
      `<span class="sdot ${dotClass}"></span>` +
      `<span class="sname">${escapeHtml(s.brand)}` +
        (metaBits ? `<span class="sreason">${escapeHtml(metaBits)}</span>` : "") +
      `</span>` +
      `<span class="scount">${s.status === "blocked" ? "blocked" : liveN}</span>` +
      `<button type="button" class="source-mute-btn">${muted ? "Restore" : "Mute"}</button>`;
    li.querySelector(".source-mute-btn").addEventListener("click", () => {
      if (muted) {
        setSourceVisible(s.brand, true, { alsoBrand: true });
      } else {
        setSourceVisible(s.brand, false, { alsoBrand: false });
        showUndo(`Removed store ${s.brand}`, () => setSourceVisible(s.brand, true, { alsoBrand: false }));
      }
    });
    ul.appendChild(li);
  }
}

/* ---------- filter chips ---------- */
function buildChips(at = decisionNow()) {
  const deals = configuredDeals(at).filter(passesSearch);
  const brandCounts = countBy(deals, (d) => d.brand);
  const defaultDeals = deals.filter((d) => isDefaultVisible(d) && passesItemFilters(d) &&
    (!state.brands.size || state.brands.has(d.brand)));
  const taxonomyDeals = defaultDeals.filter(passesTaxonomyFilters);
  const apparelDeals = taxonomyDeals.filter((d) => verticalOf(d) === "apparel");
  const sizeCounts = countBy(apparelDeals, (d) => d.size_bucket);
  const verticalCounts = countBy(defaultDeals, verticalOf);
  const garmentBase = defaultDeals.filter((d) => verticalOf(d) === "apparel");
  const gearBase = defaultDeals.filter((d) =>
    ["gear", "electronics", "localllm", "storage"].includes(state.vertical)
      ? verticalOf(d) === state.vertical
      : verticalOf(d) !== "apparel");
  const garmentCounts = countBy(garmentBase, garmentOf);
  const gearCounts = countBy(gearBase, gearTypeOf);

  // Brand: multi-select. Source names are merchant health identities, while a
  // multi-brand retailer's deals use the product vendor (for example, source
  // "Gazelle Sports" -> deal brand "On"). Include both or retailer deals would
  // be silently hidden and impossible to select. "All" clears the selection.
  const brandNames = [...configuredBrandNames()]
    .filter((b) => isBrandVisibleName(b) || state.brands.has(b))
    .sort((a, b) => (brandCounts[b] || 0) - (brandCounts[a] || 0) || a.localeCompare(b));
  buildBrandChips($("#brand-chips"),
    [["all", "All", defaultDeals.length, false],
      ...brandNames.map((b) => [b, b, brandCounts[b] || 0, TRIAL_BRANDS.has(b)])]);

  const ksOpen = openKickstarterProjects(at);
  // Evaluate Hunts against the same active visible pool used by renderHunts (independent of search/brand filter)
  const huntPool = configuredDeals(at).filter(d => isDefaultVisible(d) && offerValidity.classifyOffer(d, state.data, at).isActive);
  const onSize12Count = defaultDeals.filter(isOnSize12).length;
  const allShoes12Count = defaultDeals.filter(isAnyShoeSize12).length;
  const huntHitsCount = state.hunts.filter(h => evaluateHunt(h, huntPool).hits.length > 0).length;
  const verticalEntries = [
    ["all", "All", defaultDeals.length],
    ["hunts", "Hunts", huntHitsCount],
    ...(onSize12Count || allShoes12Count || state.vertical === "on12" ? [["on12", "Size 12 Board", onSize12Count || allShoes12Count]] : []),
    ...Object.entries(verticalCounts)
      .sort(([a], [b]) => verticalOrder(a) - verticalOrder(b))
      .map(([k, n]) => [k, VERTICAL_LABELS[k] || titleCase(k), n]),
    ...(ksOpen.length || state.vertical === "kickstarter" ? [["kickstarter", "Kickstarter", ksOpen.length]] : []),
    ["macbook128", "MacBook Pro 16″ · 128 GB", searchedHardwareWatches().length],
  ];
  buildFilterChips($("#vertical-chips"),
    verticalEntries,
    state.vertical,
    (value) => {
      state.vertical = value;
      state.garment = "all";
      state.gearType = "all";
      if (state.vertical !== "apparel") state.size = "all";
      if (value === "localllm") setSort("price-asc");
      else if (value === "storage") setSort("value-asc");
      else if (state.sort === "price-asc" || state.sort === "value-asc") setSort("score");
      refreshOfferViews();
    });

  const showGarments = state.vertical === "all" || state.vertical === "apparel";
  const watch = state.vertical === "macbook128" || state.vertical === "kickstarter" || state.vertical === "on12" || state.vertical === "hunts";
  const showGearTypes = !watch && (state.vertical === "all" || state.vertical !== "apparel");
  $("#brand-chips").closest(".control-group").hidden = watch;
  $("#new-filter").closest(".control-group").hidden = watch;
  $("#sort").closest(".control-group").hidden = watch;
  $("#size-group").hidden = state.vertical !== "all" && state.vertical !== "apparel";
  $("#garment-group").hidden = state.garment === 'all' && (!showGarments || Object.keys(garmentCounts).length === 0);
  $("#gear-group").hidden = state.gearType === 'all' && (!showGearTypes || Object.keys(gearCounts).length === 0);
  // "Best $/TB" only means something while portable SSDs are in view.
  const valueSort = $('#sort option[value="value-asc"]');
  if (valueSort) {
    valueSort.disabled = !verticalCounts.storage ||
      !(state.vertical === "all" || state.vertical === "storage");
  }
  buildFilterChips($("#garment-chips"),
    [["all", "All", garmentBase.length],
      ...Object.entries(garmentCounts)
        .sort((a, b) => b[1] - a[1] || labelForGarment(a[0]).localeCompare(labelForGarment(b[0])))
        .map(([k, n]) => [k, labelForGarment(k), n])],
    state.garment,
    (value) => {
      state.garment = value;
      if (value !== "all") state.vertical = "apparel";
      refreshOfferViews();
    });
  buildFilterChips($("#gear-chips"),
    [["all", "All", gearBase.length],
      ...Object.entries(gearCounts)
        .sort((a, b) => b[1] - a[1] || labelForGear(a[0]).localeCompare(labelForGear(b[0])))
        .map(([k, n]) => [k, labelForGear(k), n])],
    state.gearType,
    (value) => {
      state.gearType = value;
      if (value !== "all" && state.vertical === "apparel") state.vertical = "all";
      refreshOfferViews();
    });

  // Size: single-select (only four buckets).
  buildSizeChips($("#size-chips"),
    [["all", "All", apparelDeals.length], ...Object.entries(sizeCounts)
      .sort((a, b) => b[1] - a[1]).map(([k, n]) => [k, SIZE_LABELS[k] || k, n])]);
  updateQuickFilterButtons();
}

function buildBrandChips(container, entries) {
  updateBrandSelection();
  container.innerHTML = "";
  for (const [value, label, n, isTrial] of entries) {
    const btn = document.createElement("button");
    btn.className = "chip" + (isTrial ? " is-trial" : "");
    btn.dataset.value = value;
    const pressed = value === "all" ? state.brands.size === 0 : state.brands.has(value);
    btn.setAttribute("aria-pressed", String(pressed));
    btn.innerHTML = `${escapeHtml(label)}<span class="n">${n}</span>`;
    btn.addEventListener("click", () => {
      if (value === "all") state.brands.clear();
      else state.brands.has(value) ? state.brands.delete(value) : state.brands.add(value);
      refreshBrandPressed(container);
      updateBrandSelection();
      refreshOfferViews();
    });
    container.appendChild(btn);
  }
}

function updateBrandSelection() {
  $("#brand-selection").textContent = state.brands.size
    ? [...state.brands].sort().join(", ") : "All brands";
}

function refreshBrandPressed(container) {
  [...container.children].forEach((c) => {
    const value = c.dataset.value;
    const pressed = value === "all" ? state.brands.size === 0 : state.brands.has(value);
    c.setAttribute("aria-pressed", String(pressed));
  });
}

function buildFilterChips(container, entries, selected, select) {
  if (selected !== 'all' && !entries.some(([key]) => key === selected)) {
    const label = VERTICAL_LABELS[selected] || GARMENT_LABELS[selected] || GEAR_LABELS[selected] || titleCase(selected);
    entries = [...entries, [selected, label, 0]];
  }
  container.innerHTML = "";
  for (const [value, label, n] of entries) {
    const btn = document.createElement("button");
    btn.className = "chip";
    btn.dataset.value = value;
    btn.setAttribute("aria-pressed", String(selected === value));
    btn.innerHTML = `${escapeHtml(label)}<span class="n">${n}</span>`;
    btn.addEventListener("click", () => select(value));
    container.appendChild(btn);
  }
}

function buildSizeChips(container, entries) {
  if (state.size !== 'all' && !entries.some(([key]) => key === state.size)) entries = [...entries, [state.size, SIZE_LABELS[state.size] || state.size, 0]];
  container.innerHTML = "";
  for (const [value, label, n] of entries) {
    const btn = document.createElement("button");
    btn.className = "chip";
    btn.dataset.value = value;
    btn.setAttribute("aria-pressed", String(state.size === value));
    btn.innerHTML = `${escapeHtml(label)}<span class="n">${n}</span>`;
    btn.addEventListener("click", () => {
      state.size = value;
      [...container.children].forEach((c) => c.setAttribute("aria-pressed", "false"));
      btn.setAttribute("aria-pressed", "true");
      refreshOfferViews();
    });
    container.appendChild(btn);
  }
}

/* ---------- grid ---------- */
function renderHardwareWatch() {
  const grid = $("#grid");
  grid.innerHTML = "";
  $("#empty").hidden = true;
  const items = searchedHardwareWatches().sort((a, b) => a.price - b.price);
  $("#count").textContent = `${items.length} MacBook listings`;
  const section = document.createElement("section");
  section.className = "deal-section";
  section.innerHTML = `<div class="section-head"><h2>MacBook Pro 16″ · 128 GB</h2><span>${items.length}</span></div>
    <p class="watch-note">Available refurbished listings, including prices without a confirmed discount.</p>`;
  if (!items.length) section.innerHTML += '<p class="watch-note">No matching listings in the latest scan.</p>';
  const cards = document.createElement("div");
  cards.className = "section-grid";
  for (const w of items) {
    const article = document.createElement("article");
    article.className = "card is-gear";
    const specs = ["16-inch", "128 GB RAM", w.storage_gb ? `${w.storage_gb >= 1024 ? w.storage_gb / 1024 + " TB" : w.storage_gb + " GB"} SSD` : null, w.display_finish].filter(Boolean).join(" · ");
    article.innerHTML = `<a class="card-main" href="${escapeAttr(safeHttp(w.url) || "")}" target="_blank" rel="noopener">
      <div class="card-media">${imageTag(w)}<span class="badge ram">128 GB</span></div>
      <div class="card-body"><span class="card-brand">${escapeHtml(w.source)}</span>
      <span class="card-title">${escapeHtml(w.title)}</span><span class="card-kind">${escapeHtml(specs)}</span>
      <div class="price-row"><span class="price-now">$${fmt(w.price)}</span></div>
      <span class="watch-note">${w.list_price ? "Comparison price: $" + fmt(w.list_price) : "Discount unknown — no comparison price supplied"}</span></div></a>`;
    cards.appendChild(article);
  }
  section.appendChild(cards);
  grid.appendChild(section);
}

function formatKickstarterRemaining(ms) {
  if (ms <= 0) return "Ended";
  const mins = Math.max(1, Math.round(ms / 60000));
  if (mins < 60) return `${mins}m left`;
  const hours = Math.round(ms / 3600000);
  if (hours < 24) return `${hours}h left`;
  return `${Math.ceil(ms / 86400000)}d left`;
}

function hideSingleOffer(id) {
  const deal = rawConfiguredDeals().find(d => d.id === id);
  if (!deal) return;
  if (state.hiddenIds.has(id)) return;
  state.hiddenIds.add(id);
  saveHiddenProducts();
  refreshPersonalization();
  const storeName = storeNameFor(deal);
  showUndo(
    `Hidden ${deal.title} (${storeName})`,
    () => restoreDeal(id),
    storeName
      ? { label: `Mute ${storeName}`, action: () => removeStoreForDeal(deal, { alsoRestoreDealId: id }) }
      : null,
  );
}

function renderHunts(at = decisionNow()) {
  const grid = $("#grid");
  grid.innerHTML = "";
  $("#empty").hidden = true;
  const activeDeals = configuredDeals(at).filter(d =>
    isDefaultVisible(d) && offerValidity.classifyOffer(d, state.data, at).isActive
  );
  const evaluations = state.hunts.map(h => evaluateHunt(h, activeDeals));
  const hitCount = evaluations.filter(e => e.hits.length > 0).length;
  $("#count").textContent = `${hitCount} of ${evaluations.length} hunts hitting target`;

  const section = document.createElement("section");
  section.className = "deal-section hunts-board";
  section.innerHTML =
    `<div class="section-head">
       <h2>Target-Price Watchlist · My Hunts</h2>
       <span>${hitCount} hitting · ${evaluations.length} tracked</span>
     </div>
     <p class="watch-note">Live target-price hunts evaluated across all ${activeDeals.length.toLocaleString()} current deals. Hunts with zero matches show honest coverage status from tracked stores.</p>`;

  const form = document.createElement("form");
  form.className = "hunt-add-form";
  form.id = "hunt-add-form";
  form.innerHTML =
    `<input id="hunt-query-input" type="text" required maxlength="80" placeholder="Model or item — e.g. Cloudvista 3, Gozney, Hoka Clifton…" />
     <input id="hunt-max-input" type="number" min="1" step="0.01" placeholder="Max $ (optional)" />
     <button type="submit" class="hunt-add-btn">+ Add Hunt</button>
     <button type="button" id="hunt-reset-btn" class="hunt-reset-btn">Defaults</button>`;
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const q = (form.querySelector("#hunt-query-input")?.value || "").trim();
    const maxRaw = form.querySelector("#hunt-max-input")?.value;
    const maxPrice = maxRaw && Number(maxRaw) > 0 ? Number(maxRaw) : null;
    if (!q) return;
    state.hunts.unshift({ id: `hunt:${Date.now()}`, query: q, maxPrice, label: q, usdOnly: maxPrice !== null });
    saveHunts();
    refreshOfferViews();
  });
  form.querySelector("#hunt-reset-btn")?.addEventListener("click", () => {
    const previous = state.hunts.map(h => ({ ...h }));
    state.hunts = DEFAULT_HUNTS.map(h => ({ ...h }));
    saveHunts();
    refreshOfferViews();
    showUndo("Reset hunts to defaults", () => {
      state.hunts = previous;
      saveHunts();
      refreshOfferViews();
    });
  });
  section.appendChild(form);

  const list = document.createElement("div");
  list.className = "hunts-grid";
  const ordered = [...evaluations].sort((a, b) => (b.hits.length > 0 ? 1 : 0) - (a.hits.length > 0 ? 1 : 0) || b.hits.length - a.hits.length);
  for (const ev of ordered) {
    const { hunt, hits, nearestAbove, gapNote } = ev;
    const cardEl = document.createElement("article");
    cardEl.className = "hunt-card" + (hits.length ? " is-hit" : " is-waiting");
    const targetBadge = hunt.maxPrice ? `≤ $${fmtPrice(hunt.maxPrice)}` : "Any deal";
    const statusBadge = hits.length
      ? `<span class="hunt-status-hit">HIT · ${hits.length} ${hits.length === 1 ? "match" : "matches"}</span>`
      : `<span class="hunt-status-wait">WAITING</span>`;
    const rowsHtml = hits.slice(0, 5).map((o, idx) => {
      const href = safeHttp(o.url) || "";
      const verified = o.stock_verified === true ? `<span class="on-ver" title="Live stock rechecked">✓</span>` : "";
      return `<li class="on-offer-row${idx === 0 ? " is-best" : ""}">
        <a class="on-offer-link" href="${escapeAttr(href)}" target="_blank" rel="noopener">
          <span class="on-offer-store">${escapeHtml(storeNameFor(o))} ${verified}</span>
          <span class="on-offer-meta">${escapeHtml(o.title)}</span>
          <span class="on-offer-price">${fmtMoney(o.sale_price, o)}</span>
        </a>
        <button type="button" class="on-offer-hide" data-hide-id="${escapeAttr(o.id)}" aria-label="Hide ${escapeAttr(o.title)}">×</button>
      </li>`;
    }).join("");
    const nearestHtml = !hits.length && nearestAbove
      ? `<div class="hunt-nearest"><a href="${escapeAttr(safeHttp(nearestAbove.url) || "")}" target="_blank" rel="noopener">Open nearest match (${escapeHtml(storeNameFor(nearestAbove))} · ${fmtMoney(nearestAbove.sale_price, nearestAbove)}) →</a></div>`
      : "";
    cardEl.innerHTML =
      `<div class="hunt-head">
         <div class="hunt-title-wrap">
           <div class="hunt-pills">${statusBadge}<span class="hunt-target-pill">${escapeHtml(targetBadge)}</span></div>
           <h3>${escapeHtml(hunt.label || hunt.query)}</h3>
         </div>
         <button type="button" class="hunt-remove-btn" data-hunt-id="${escapeAttr(hunt.id)}" aria-label="Remove hunt ${escapeAttr(hunt.label || hunt.query)}">×</button>
       </div>
       ${hits.length ? `<ul class="on-offer-list">${rowsHtml}</ul>` : `<p class="hunt-gap-note">${escapeHtml(gapNote || "")}</p>${nearestHtml}`}`;
    cardEl.querySelectorAll(".on-offer-hide").forEach(btn => {
      btn.addEventListener("click", () => hideSingleOffer(btn.dataset.hideId));
    });
    cardEl.querySelector(".hunt-remove-btn")?.addEventListener("click", () => {
      const removed = { ...hunt };
      const idx = state.hunts.findIndex(h => h.id === hunt.id);
      state.hunts = state.hunts.filter(h => h.id !== hunt.id);
      saveHunts();
      refreshOfferViews();
      showUndo(`Removed hunt ${removed.label || removed.query}`, () => {
        state.hunts.splice(Math.max(0, idx), 0, removed);
        saveHunts();
        refreshOfferViews();
      });
    });
    list.appendChild(cardEl);
  }
  section.appendChild(list);
  grid.appendChild(section);
}

function matchesOnBoardQuery(deal, query) {
  const terms = searchWords(query);
  if (!terms.length) return true;
  const hay = searchWords([
    shoeModelKey(deal),
    deal.brand,
    deal.title,
    deal.color,
    deal.sku,
    onStyleCode(deal),
    storeNameFor(deal),
    isOnSize12(deal) ? onShoeLane(deal) : "footwear",
  ].filter(Boolean).join(" "));
  return terms.every(term => hay.some(w => w === term || (term.length > 1 && w.startsWith(term))));
}

function matchesOnFamilyFallback(deal, query) {
  const alphaTerms = searchWords(query).filter(t => /^[a-z]{3,}$/.test(t));
  if (!alphaTerms.length) return false;
  const hay = searchWords([shoeModelKey(deal), deal.brand, deal.title].filter(Boolean).join(" "));
  return alphaTerms.every(term => hay.some(w => w.startsWith(term)));
}

function renderOnBoard(at = decisionNow()) {
  const grid = $("#grid");
  grid.innerHTML = "";
  $("#empty").hidden = true;
  const activeBase = configuredDeals(at).filter(d =>
    isDefaultVisible(d) && passesSearch(d) && passesItemFilters(d) &&
    offerValidity.classifyOffer(d, state.data, at).isActive
  );
  const onOnlyDeals = activeBase.filter(isOnSize12);
  const allShoeDeals = activeBase.filter(isAnyShoeSize12);
  const isAllShoes = state.shoeBoardScope === "all";
  const allOn = isAllShoes ? allShoeDeals : onOnlyDeals;

  const query = state.onBoardQuery.trim();
  const under120Count = allOn.filter(d => d.sale_price < 120).length;
  const roadCount = allOn.filter(d => onShoeLane(d) === "road").length;
  const trailCount = allOn.filter(d => onShoeLane(d) === "trail").length;
  const trackCount = allOn.filter(d => onShoeLane(d) === "track").length;

  const laneFiltered = allOn.filter(d => {
    if (query) return true; // Model search spans all Size 12 prices/lanes so $124.95 Cloudvista 2 isn't hidden by Under $120.
    if (state.onBoardFilter === "under120") return d.sale_price < 120;
    if (state.onBoardFilter === "road") return onShoeLane(d) === "road";
    if (state.onBoardFilter === "trail") return onShoeLane(d) === "trail";
    if (state.onBoardFilter === "track") return onShoeLane(d) === "track";
    return true;
  });

  let filtered = query ? laneFiltered.filter(d => matchesOnBoardQuery(d, query)) : laneFiltered;
  let usedFamilyFallback = false;
  if (query && !filtered.length) {
    const family = allOn.filter(d => matchesOnFamilyFallback(d, query));
    if (family.length) {
      filtered = family;
      usedFamilyFallback = true;
    }
  }

  const boardLabel = isAllShoes ? "All Men’s Size 12 Shoes" : "On Running · Men’s Size 12";
  const filteredUnder120 = filtered.filter(d => d.sale_price < 120).length;
  $("#count").textContent = query
    ? `${filtered.length} Size 12 ${usedFamilyFallback ? "related" : "matches"} for “${query}”`
    : `${filtered.length} ${isAllShoes ? "Size 12 shoes" : "On Size 12"} · ${filteredUnder120} under $120`;

  const section = document.createElement("section");
  section.className = "deal-section on-board";
  section.innerHTML =
    `<div class="section-head">
       <h2>${boardLabel} Price Board</h2>
       <span>${filtered.length} offers · ${filteredUnder120} under $120</span>
     </div>
     <p class="watch-note">Search any exact model (Cloudvista 2, Cloudvista 3, Cloudmonster Hyper, Glycerin, Zerogrand) or toggle between On Running and all Men’s Size 12 shoes.</p>`;

  const scopeBar = document.createElement("div");
  scopeBar.className = "chips board-scope-bar";
  scopeBar.id = "shoe-board-scope";
  for (const [scopeKey, scopeLabel, count] of [
    ["on", "On Running Size 12", onOnlyDeals.length],
    ["all", "All Size 12 Shoes", allShoeDeals.length],
  ]) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "chip";
    btn.setAttribute("aria-pressed", String(state.shoeBoardScope === scopeKey));
    btn.innerHTML = `${scopeLabel}<span class="n">${count}</span>`;
    btn.addEventListener("click", () => {
      state.shoeBoardScope = scopeKey;
      state.onBoardFilter = "all";
      renderOnBoard(at);
    });
    scopeBar.appendChild(btn);
  }
  section.appendChild(scopeBar);

  // Inline model search bar inside the Shoe Size 12 Price Board
  const searchWrap = document.createElement("div");
  searchWrap.className = "on-board-search";
  const searchInput = document.createElement("input");
  searchInput.type = "search";
  searchInput.id = "on-board-search-input";
  searchInput.autocomplete = "off";
  searchInput.spellcheck = false;
  searchInput.placeholder = isAllShoes
    ? "Search any Size 12 shoe model or brand — Brooks Glycerin, Hoka, Cloudvista 2, Cole Haan…"
    : "Search model, color, or style code — e.g. Cloudvista 2, Cloudvista 3, Cloudmonster 3…";
  searchInput.value = state.onBoardQuery;
  searchInput.addEventListener("input", () => {
    state.onBoardQuery = searchInput.value;
    const pos = searchInput.selectionStart;
    renderOnBoard(at);
    const next = document.getElementById("on-board-search-input");
    if (next) {
      next.focus();
      if (pos !== null && typeof next.setSelectionRange === "function") next.setSelectionRange(pos, pos);
    }
  });
  searchWrap.appendChild(searchInput);
  if (state.onBoardQuery) {
    const clearBtn = document.createElement("button");
    clearBtn.type = "button";
    clearBtn.className = "on-board-search-clear";
    clearBtn.textContent = "Clear";
    clearBtn.addEventListener("click", () => {
      state.onBoardQuery = "";
      renderOnBoard(at);
      document.getElementById("on-board-search-input")?.focus();
    });
    searchWrap.appendChild(clearBtn);
  }
  section.appendChild(searchWrap);

  const filterBar = document.createElement("div");
  filterBar.className = "chips board-filters";
  filterBar.id = "on-board-filters";
  const modes = isAllShoes
    ? [["all", "All Size 12", allOn.length], ["under120", "Under $120", under120Count]]
    : [
        ["all", "All Size 12", allOn.length],
        ["under120", "Under $120", under120Count],
        ["road", "Road & Everyday", roadCount],
        ["trail", "Trail & Hike", trailCount],
        ["track", "Track Spikes", trackCount],
      ];
  for (const [key, label, count] of modes) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "chip";
    btn.setAttribute("aria-pressed", String(!query && state.onBoardFilter === key));
    btn.innerHTML = `${escapeHtml(label)}<span class="n">${count}</span>`;
    btn.addEventListener("click", () => {
      state.onBoardQuery = "";
      state.onBoardFilter = key;
      renderOnBoard(at);
    });
    filterBar.appendChild(btn);
  }
  section.appendChild(filterBar);

  // Quick-jump chips for every live model currently in stock (top 24 in All Shoes mode)
  const modelCounts = new Map();
  for (const d of allOn) {
    const m = shoeModelKey(d);
    modelCounts.set(m, (modelCounts.get(m) || 0) + 1);
  }
  if (modelCounts.size > 1) {
    const modelBar = document.createElement("div");
    modelBar.className = "chips on-model-chips";
    modelBar.id = "on-model-chips";
    const sortedModels = [...modelCounts.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, isAllShoes ? 24 : 40);
    for (const [modelName, count] of sortedModels) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "chip on-model-chip";
      const active = query.toLowerCase() === modelName.toLowerCase();
      btn.setAttribute("aria-pressed", String(active));
      btn.innerHTML = `${escapeHtml(modelName)}<span class="n">${count}</span>`;
      btn.addEventListener("click", () => {
        state.onBoardQuery = active ? "" : modelName;
        renderOnBoard(at);
      });
      modelBar.appendChild(btn);
    }
    section.appendChild(modelBar);
  }

  if (usedFamilyFallback) {
    const note = document.createElement("p");
    note.className = "on-board-fallback-note";
    note.textContent = `No exact Men’s Size 12 listings for “${query}” right now — showing closest available models in the same family:`;
    section.appendChild(note);
  }

  if (!filtered.length) {
    const p = document.createElement("p");
    p.className = "watch-note";
    p.textContent = query
      ? `No live Men’s Size 12 shoes match “${query}” right now.`
      : "No Men’s Size 12 shoes match this filter right now.";
    section.appendChild(p);
    grid.appendChild(section);
    return;
  }

  // Group by model family; also detect exact multi-store On style-code (3XX########) colorway matches.
  const groups = new Map();
  for (const d of filtered) {
    const model = shoeModelKey(d);
    const lane = onShoeLane(d);
    const key = `${lane}|${model.toLowerCase()}`;
    if (!groups.has(key)) groups.set(key, { key, model, lane, offers: [] });
    groups.get(key).offers.push(d);
  }
  const laneRank = { road: 0, trail: 1, track: 2 };
  const laneLabel = { road: "Road / Everyday", trail: "Trail / Hike", track: "Track Spike" };
  const sortedGroups = [...groups.values()].map(g => {
    g.offers.sort((a, b) => a.sale_price - b.sale_price || (b.stock_verified === true ? 1 : 0) - (a.stock_verified === true ? 1 : 0));
    g.minPrice = g.offers[0].sale_price;
    g.stores = new Set(g.offers.map(storeNameFor)).size;
    // Detect exact cross-store On MPN colorway match within this model group
    const byCode = new Map();
    for (const o of g.offers) {
      const code = onStyleCode(o);
      if (!code) continue;
      if (!byCode.has(code)) byCode.set(code, []);
      byCode.get(code).push(o);
    }
    let bestExact = null;
    for (const [code, rows] of byCode.entries()) {
      const uniqStores = new Set(rows.map(storeNameFor));
      if (uniqStores.size < 2) continue;
      const sorted = [...rows].sort((a, b) => a.sale_price - b.sale_price);
      const save = sorted[sorted.length - 1].sale_price - sorted[0].sale_price;
      if (!bestExact || save > bestExact.save) {
        bestExact = { code, save, low: sorted[0], high: sorted[sorted.length - 1] };
      }
    }
    g.exactMatch = bestExact;
    return g;
  }).sort((a, b) =>
    (a.minPrice < 120 ? 0 : 1) - (b.minPrice < 120 ? 0 : 1) ||
    laneRank[a.lane] - laneRank[b.lane] ||
    a.minPrice - b.minPrice ||
    b.stores - a.stores
  );

  const list = document.createElement("div");
  list.className = "on-board-grid";
  for (const g of sortedGroups) {
    const lead = g.offers[0];
    const highPrice = g.offers[g.offers.length - 1].sale_price;
    const spread = highPrice - g.minPrice;
    const expanded = state.expandedShoeGroups.has(g.key);
    const visibleOffers = expanded ? g.offers : g.offers.slice(0, 8);
    const cardEl = document.createElement("article");
    cardEl.className = "on-model-card";
    const rowsHtml = visibleOffers.map((o, idx) => {
      const href = safeHttp(o.url) || "";
      const code = onStyleCode(o);
      const colorText = [o.color, code].filter(Boolean).join(" · ");
      const verified = o.stock_verified === true ? `<span class="on-ver" title="Live stock rechecked">✓</span>` : "";
      return `<li class="on-offer-row${idx === 0 ? " is-best" : ""}">
        <a class="on-offer-link" href="${escapeAttr(href)}" target="_blank" rel="noopener">
          <span class="on-offer-store">${escapeHtml(storeNameFor(o))} ${verified}</span>
          <span class="on-offer-meta">${escapeHtml(colorText || o.size_label || "Size 12")}</span>
          <span class="on-offer-price">${fmtMoney(o.sale_price, o)}</span>
        </a>
        <button type="button" class="on-offer-hide" data-hide-id="${escapeAttr(o.id)}" aria-label="Hide ${escapeAttr(o.title)}">×</button>
      </li>`;
    }).join("");
    const spreadBadge = g.exactMatch && g.exactMatch.save >= 0.5
      ? `<span class="on-spread">Exact colorway (${escapeHtml(g.exactMatch.code)}): Save $${g.exactMatch.save.toFixed(2)} vs ${escapeHtml(storeNameFor(g.exactMatch.high))}</span>`
      : (g.stores > 1 && spread >= 1 ? `<span class="on-spread">Colorway spread: $${spread.toFixed(2)} across ${g.stores} stores</span>` : "");
    cardEl.innerHTML =
      `<div class="on-model-head">
         <div class="on-model-thumb">${imageTag(lead)}</div>
         <div class="on-model-title">
           <span class="on-lane-pill lane-${g.lane}">${laneLabel[g.lane]}</span>
           ${g.minPrice < 120 ? `<span class="on-u120-pill">Under $120</span>` : ""}
           <h3>${escapeHtml(g.model)}</h3>
           <div class="on-model-summary">
             <strong>From ${fmtMoney(g.minPrice, lead)}</strong>
             <span>${g.stores} ${g.stores === 1 ? "store" : "stores"} · ${g.offers.length} ${g.offers.length === 1 ? "pair" : "pairs"}</span>
             ${spreadBadge}
           </div>
         </div>
       </div>
       <ul class="on-offer-list">${rowsHtml}</ul>
       ${g.offers.length > 8 ? `<button type="button" class="on-expand-btn">${expanded ? "Show fewer" : `Show all ${g.offers.length} options`}</button>` : ""}`;
    cardEl.querySelectorAll(".on-offer-hide").forEach(btn => {
      btn.addEventListener("click", () => hideSingleOffer(btn.dataset.hideId));
    });
    cardEl.querySelector(".on-expand-btn")?.addEventListener("click", () => {
      if (state.expandedShoeGroups.has(g.key)) state.expandedShoeGroups.delete(g.key);
      else state.expandedShoeGroups.add(g.key);
      renderOnBoard(at);
    });
    list.appendChild(cardEl);
  }
  section.appendChild(list);
  grid.appendChild(section);
}

function renderWorthBuyingToday(deals, at = decisionNow()) {
  const picks = worthBuyingToday(deals, at, 8);
  if (picks.length < 2) return null;
  const section = document.createElement("section");
  section.className = "worth-today";
  section.id = "worth-today";
  section.setAttribute("aria-label", "Worth Buying Today");
  section.innerHTML =
    `<div class="section-head">
       <h2>Worth Buying Today</h2>
       <span>${picks.length} standout picks · max 1 per store</span>
     </div>
     <p class="watch-note">Evidence-first shortlist: real recent drops, On Size 12 under $120, verified stock and established tracked lows. Full catalog below.</p>`;
  const strip = document.createElement("div");
  strip.className = "worth-today-grid";
  for (const pick of picks) {
    const d = pick.deal;
    const href = safeHttp(d.url) || "";
    const storeName = storeNameFor(d);
    const el = document.createElement("article");
    el.className = "pick-card";
    el.dataset.pickId = d.id;
    const discLabel = d.discount_percent > 0 ? `-${d.discount_percent}%` : (d.brand === "On" && d.sale_price < 120 ? "Under $120" : "");
    el.innerHTML =
      `<a class="pick-main" href="${escapeAttr(href)}" target="_blank" rel="noopener">
         <div class="pick-media">${imageTag(d)}${discLabel ? `<span class="badge${d.discount_percent >= 50 ? " hot" : " ram"}">${escapeHtml(discLabel)}</span>` : ""}</div>
         <div class="pick-body">
           <span class="pick-reason">${escapeHtml(pick.reason)}</span>
           <span class="card-brand">${escapeHtml(d.source && pref.normalize(d.source) !== pref.normalize(d.brand) ? `${d.brand} · ${d.source}` : d.brand)}</span>
           <span class="card-title">${escapeHtml(d.title)}</span>
           <div class="price-row">
             <span class="price-now">${fmtMoney(d.sale_price, d)}</span>
             ${d.list_price > d.sale_price ? `<span class="price-was">${fmtMoney(d.list_price, d)}</span>` : ""}
           </div>
           ${sparklineMarkup(d, at)}
         </div>
       </a>
       <div class="pick-actions">
         <button type="button" class="pick-hide">Hide</button>
         <button type="button" class="pick-mute-store">Mute ${escapeHtml(storeName)}</button>
       </div>`;
    el.querySelector(".pick-hide").addEventListener("click", () => hideSingleOffer(d.id));
    el.querySelector(".pick-mute-store").addEventListener("click", () => removeStoreForDeal(d));
    strip.appendChild(el);
  }
  section.appendChild(strip);
  return section;
}

function renderKickstarter(at = decisionNow()) {
  const grid = $("#grid");
  grid.innerHTML = "";
  $("#empty").hidden = true;
  const rawItems = openKickstarterProjects(at);
  const items = [...rawItems];
  if (state.kickstarterMode === "newest") {
    items.sort((a, b) =>
      (offerValidity.parseAbsoluteInstant(b.launched_at) || 0) - (offerValidity.parseAbsoluteInstant(a.launched_at) || 0) ||
      (offerValidity.parseAbsoluteInstant(a.deadline) || Infinity) - (offerValidity.parseAbsoluteInstant(b.deadline) || Infinity)
    );
  } else if (state.kickstarterMode === "best") {
    items.sort((a, b) => kickstarterInterestScore(b) - kickstarterInterestScore(a) ||
      (b.backers || 0) - (a.backers || 0));
  }
  $("#count").textContent = `${items.length} Kickstarter ${items.length === 1 ? "project" : "projects"}`;
  const section = document.createElement("section");
  section.className = "deal-section";
  section.innerHTML = `<div class="section-head"><h2>Kickstarter · Launch Radar</h2><span>${items.length}</span></div>
    <p class="watch-note">Live tech, design &amp; EDC campaigns. Wallets, keyboards, phone cases, pet clutter and ended campaigns are filtered out.</p>`;
  const modeBar = document.createElement("div");
  modeBar.className = "chips board-filters";
  modeBar.id = "ks-mode-filters";
  for (const [key, label] of [["best", "Best for You"], ["newest", "Just Launched"], ["ending", "Ending Soon"]]) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "chip";
    btn.setAttribute("aria-pressed", String(state.kickstarterMode === key));
    btn.textContent = label;
    btn.addEventListener("click", () => { state.kickstarterMode = key; renderKickstarter(at); });
    modeBar.appendChild(btn);
  }
  section.appendChild(modeBar);
  if (!items.length) {
    const emptyP = document.createElement("p");
    emptyP.className = "watch-note";
    emptyP.textContent = "No live Kickstarter projects match right now.";
    section.appendChild(emptyP);
  }
  const cards = document.createElement("div");
  cards.className = "section-grid";
  for (const p of items) {
    const article = document.createElement("article");
    article.className = "card is-gear";
    const dl = offerValidity.parseAbsoluteInstant(p.deadline);
    const remaining = dl !== null ? formatKickstarterRemaining(dl - at) : null;
    const launched = formatLaunchedAgo(p.launched_at, at);
    const funded = Number.isFinite(p.percent_funded) ? `${p.percent_funded}% funded` : "";
    const meta = [p.category, funded, launched, remaining].filter(Boolean).join(" · ");
    article.innerHTML = `<a class="card-main" href="${escapeAttr(safeHttp(p.url) || "")}" target="_blank" rel="noopener">
      <div class="card-media">${imageTag({image: p.image, title: p.name})}${remaining ? `<span class="badge ram">${escapeHtml(remaining)}</span>` : ""}</div>
      <div class="card-body"><span class="card-brand">${escapeHtml(p.category || "Kickstarter")}</span>
      <span class="card-title">${escapeHtml(p.name)}</span>
      <span class="card-kind">${escapeHtml(meta)}</span>
      <span class="watch-note">${escapeHtml((p.blurb || "").slice(0, 140))}</span></div></a>`;
    cards.appendChild(article);
  }
  section.appendChild(cards);
  grid.appendChild(section);
}

function renderGrid(at = decisionNow()) {
  renderBrowsingContext();
  const signature = JSON.stringify([state.searchQuery, [...state.brands].sort(), state.vertical,
    state.garment, state.gearType, state.size, state.sort, state.newOnly, state.watchedOnly, state.dropsOnly]);
  if (signature !== state.renderSignature) { state.visibleLimit = 60; state.renderSignature = signature; }
  $("#pagination").hidden = true;
  if (state.vertical === "macbook128") { renderHardwareWatch(); return; }
  if (state.vertical === "kickstarter") { renderKickstarter(at); return; }
  if (state.vertical === "on12") { renderOnBoard(at); return; }
  if (state.vertical === "hunts") { renderHunts(at); return; }
  const grid = $("#grid");
  let deals = configuredDeals(at).filter((d) =>
    isBrandVisibleName(d.brand) &&
    passesSearch(d) &&
    passesItemFilters(d) &&
    passesTaxonomyFilters(d) &&
    (state.brands.size > 0 ? state.brands.has(d.brand) : true) &&
    passesSizeFilter(d));

  deals = sortDeals(deals, state.sort);
  const offerCount = deals.length;
  const unfilteredHome = state.sort === "score" && !state.searchQuery && !hasBrowseFilter();
  const comparisons = unfilteredHome
    ? consolidateOffers(deals, state.data, at) : new Map();
  if (comparisons.size) {
    const folded = new Set([...comparisons.values()].flat());
    // A group occupies the original position of its highest-scored member.
    deals = deals.flatMap(d => comparisons.has(d) ? [comparisons.get(d)[0]] : folded.has(d) ? [] : [d]);
  }
  if (unfilteredHome) deals = homeOrder(deals);
  const selectedComparisons = new Map([...comparisons.values()].map(offers => [offers[0], offers]));
  $("#count").textContent = `${deals.length} ${deals.length === 1 ? "deal" : "deals"}` +
    (comparisons.size ? ` · ${offerCount} offers` : "");

  grid.innerHTML = "";
  $("#empty").hidden = deals.length > 0;
  if (!deals.length) {
    $("#empty-sub").textContent = anyActiveFilter()
      ? "Nothing matches these filters right now."
      : "No current price information in the loaded feed. Check the retailer directly.";
    return;
  }

  if (unfilteredHome) {
    const worthSection = renderWorthBuyingToday(deals, at);
    if (worthSection) grid.appendChild(worthSection);
  }

  let offset = 0;
  const shown = deals.slice(0, state.visibleLimit);
  $("#pagination").hidden = deals.length <= 60;
  $("#shown-count").textContent = `Showing ${shown.length} of ${deals.length} deals`;
  $("#show-more").hidden = shown.length === deals.length;
  for (const section of dealSections(shown)) {
    const wrap = document.createElement("section");
    wrap.className = "deal-section";
    wrap.innerHTML =
      `<div class="section-head">
         <h2>${escapeHtml(section.title)}</h2>
         <span>${section.deals.length}</span>
       </div>`;
    const sectionGrid = document.createElement("div");
    sectionGrid.className = "section-grid";
    section.deals.forEach((d, i) => sectionGrid.appendChild(card(d, offset + i, at, selectedComparisons.get(d))));
    offset += section.deals.length;
    wrap.appendChild(sectionGrid);
    grid.appendChild(wrap);
  }
}

function comparisonIds(deal) {
  const ids = deal.comparison_offer_ids;
  if (!Array.isArray(ids) || ids.length < 2 || new Set(ids).size !== ids.length ||
      !ids.every(id => typeof id === "string" && id.trim() && id === id.trim()) || !ids.includes(deal.id)) return null;
  return [...ids].sort();
}

function comparisonHost(deal) {
  const href = safeHttp(deal.url);
  if (!href) return null;
  const url = new URL(href);
  if (url.protocol !== "https:" || url.port || url.hash || url.pathname.length <= 1) return null;
  const labels = url.hostname.split(".");
  const suffix = labels.at(-1);
  if (labels.length < 2 || !labels.every(label => /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(label)) ||
      !/^[a-z]{2,}$/.test(suffix) || ["local", "internal", "lan", "localhost"].includes(suffix)) return null;
  // Treat storefront subdomains as the same retailer, including common country-code namespaces.
  const countryNamespace = suffix.length === 2 && ["co", "com", "net", "org"].includes(labels.at(-2));
  return countryNamespace && labels.length < 3 ? null : labels.slice(countryNamespace ? -3 : -2).join(".");
}

const COMPARISON_SOURCE_KINDS = new Set(["shopify_json", "json_ld", "woo_store", "merchant_api", "scrape"]);

function hasComparisonEvidence(deal, feed) {
  const portable = (deal.identity_basis === "gtin" && deal.identity_confidence === "exact") ||
    (deal.identity_basis === "mpn" && deal.identity_confidence === "strong");
  const vertical = verticalOf(deal);
  const hasCondition = ["new", "open_box", "refurbished"].includes(deal.condition);
  const hasVariantFacts = {
    apparel: pref.words(deal.size_bucket || deal.size_label) && (deal.identity_basis !== "mpn" || pref.words(deal.color)),
    electronics: hasCondition,
    storage: hasCondition && Number.isFinite(deal.capacity_gb) && deal.capacity_gb > 0 && pref.words(deal.storage_format),
    localllm: Number.isFinite(deal.ram_gb) && deal.ram_gb > 0,
  };
  return typeof deal.source === "string" && deal.source.trim() &&
    deal.stock_basis == null && COMPARISON_SOURCE_KINDS.has(deal.source_kind) &&
    (deal.stock_verified == null || typeof deal.stock_verified === "boolean") &&
    deal.checked_at === feed.generated_at &&
    deal.price_scope === "variant" && deal.currency === "USD" &&
    Number.isFinite(deal.sale_price) && deal.sale_price > 0 &&
    portable && (hasVariantFacts[vertical] ?? true) &&
    typeof deal.canonical_variant_id === "string" && deal.canonical_variant_id.trim() &&
    deal.payable?.coupon?.required !== true && deal.payable?.membership?.required !== true;
}

function comparisonVariant(deal) {
  return JSON.stringify([
    deal.canonical_variant_id, deal.identity_basis, verticalOf(deal), deal.condition,
    deal.ram_gb, deal.capacity_gb, pref.words(deal.storage_format),
    pref.words(deal.size_bucket || deal.size_label), pref.words(deal.color),
  ]);
}

function consolidateOffers(deals, feed, at) {
  const comparisons = new Map();
  if (!deals.some(d => Array.isArray(d.comparison_offer_ids))) return comparisons;

  // Resolve against the raw feed so duplicate IDs and one-way links cannot
  // create groups, even if filtering or expiry hid a conflicting observation.
  const rawById = new Map();
  for (const row of feed.deals) rawById.set(row.id, rawById.has(row.id) ? null : row);
  const visible = new Set(deals);
  const processed = new Set();
  for (const deal of deals) {
    const ids = comparisonIds(deal);
    if (!ids || ids.length > rawById.size) continue;
    const key = JSON.stringify(ids);
    if (processed.has(key)) continue;
    processed.add(key);
    const members = ids.map(id => rawById.get(id));
    const variant = comparisonVariant(deal);
    if (!members.every(row => row && hasComparisonEvidence(row, feed) &&
        comparisonVariant(row) === variant &&
        JSON.stringify(comparisonIds(row)) === key)) continue;

    const sellers = new Set(members.map(row => pref.words(row.source).replace(/ /g, "")));
    const hosts = new Set(members.map(comparisonHost));
    if (sellers.has("") || sellers.size !== members.length || hosts.has(null) || hosts.size !== members.length) continue;
    const current = members.filter(row => visible.has(row) && offerValidity.classifyOffer(row, feed, at).isActive);
    if (current.length < 2) continue;
    current.sort((a, b) => a.sale_price - b.sale_price || a.source.localeCompare(b.source, "en-US") ||
      a.id.localeCompare(b.id, "en-US"));
    comparisons.set(deal, current);
  }
  return comparisons;
}

function setSort(mode) {
  state.sort = mode;
  const sel = $("#sort");
  if (sel) sel.value = mode;
}

// Home only, after eligibility, score ordering and exact-offer consolidation.
function homeTopic(deal) {
  const gear = deal.gear_type, title = deal.title || "";
  if (gear === "bike" || /\b(?:bikes?|bicycles?|cycling|e-bikes?|bikepacking|derailleurs?|cranksets?|handlebars?|wheelsets?)\b/i.test(title)) return "cycling";
  if ((deal.brand === "On" || deal.brand === "On Inc.") && deal.size_bucket === "shoe_12") return "on_shoes";
  const FANDOM_SOURCES = new Set([
    "Heroes & Villains", "RSVLTS", "2046 Print Shop", "Kurzgesagt US", "TheSciFi.Net",
    "Hero Within", "SnorgTees", "TeeFury", "Parks Project", "Retro-Futurism",
    "XKCD Store", "AstroTee", "STARtorialist", "Out of Print", "Bethesda Gear",
    "Machine56", "Engineered Labs", "Cognitive Surplus", "Curiosity Box", "MOVA Globes",
  ]);
  if (FANDOM_SOURCES.has(deal.source || deal.brand) || /\b(?:sci[ -]?fi|star (?:wars|trek)|starfleet|mandalorian|marvel(?: comics)?|middle[ -]earth|lord of the rings|dungeons (?:and|&) dragons|fallout|mass effect|halo infinite|the expanse|super mario|legend of zelda)\b/i.test(title)) return "fandom";
  if (["electronics", "storage", "localllm"].includes(deal.vertical) || ["tech", "optics", "game"].includes(gear)) return "tech";
  if (["camp", "cooler"].includes(gear)) return "camping";
  // Some older feeds labeled a whole store's workout clothing and weights as bags.
  if (gear === "bag" && /\b(?:backpacks?|daypacks?|ruck(?:sacks?|ers?)?|gr[0-3]|duff(?:el|le)s?|slings?|briefcases?|pouch(?:es)?|crossbody|totes?|carryall|messenger bags?)\b(?!\s+(?:plates?|weight|vest|carrier))/i.test(title)) return "edc";
  if (["edc", "light", "pen", "knife", "multitool"].includes(gear)) return "edc";
  return "other";
}

function collapseColorwaySiblings(deals) {
  const seen = new Map();
  const kept = [];
  for (const deal of deals) {
    const color = pref.normalize(deal.color);
    const source = pref.normalize(deal.source || deal.brand);
    if (!color || !source) {
      siblingColorCounts.set(deal, 0);
      kept.push(deal);
      continue;
    }
    const tkey = [
      source,
      pref.normalize(deal.brand),
      pref.normalize(deal.title),
      pref.normalize(deal.size_bucket || deal.size_label),
      pref.normalize(deal.condition),
    ].join("|");
    const entry = seen.get(tkey);
    if (entry && !entry.colors.has(color)) {
      entry.colors.add(color);
      siblingColorCounts.set(entry.rep, entry.colors.size - 1);
      continue;
    }
    if (!entry) {
      seen.set(tkey, { rep: deal, colors: new Set([color]) });
    }
    siblingColorCounts.set(deal, 0);
    kept.push(deal);
  }
  return kept;
}

function interleaveByBrand(rows) {
  const turns = new Map();
  return rows
    .map((deal, idx) => {
      const b = pref.normalize(deal.brand || deal.source);
      const t = turns.get(b) || 0;
      turns.set(b, t + 1);
      return { deal, t, idx };
    })
    .sort((a, b) => a.t - b.t || a.idx - b.idx)
    .map(item => item.deal);
}

function homeOrder(deals) {
  const collapsed = collapseColorwaySiblings(deals);
  const topics = ["on_shoes", "tech", "edc", "camping", "fandom", "other"];
  const buckets = new Map(topics.map(topic => [topic, []]));
  const bikes = [];
  collapsed.forEach((deal, position) => {
    const topic = homeTopic(deal);
    if (topic === "cycling") bikes.push({deal, position});
    else buckets.get(topic).push(deal);
  });
  for (const [topic, rows] of buckets.entries()) {
    if (rows.length > 1) buckets.set(topic, interleaveByBrand(rows));
  }
  const ordered = [];
  let bike = 0, lastBike = -1;
  const rounds = Math.max(0, ...[...buckets.values()].map(rows => rows.length));
  for (let turn = 0; turn < rounds; turn++) {
    for (const rows of buckets.values()) {
      if (turn >= rows.length) continue;
      ordered.push(rows[turn]);
      if (bike < bikes.length && ordered.length >= bikes[bike].position && ordered.length - lastBike > 8) {
        lastBike = ordered.length;
        ordered.push(bikes[bike++].deal);
      }
    }
  }
  while (bike < bikes.length) ordered.push(bikes[bike++].deal);
  return ordered;
}

function sortDeals(deals, mode) {
  const by = {
    score: (a, b) => (b.score || 0) - (a.score || 0) || b.discount_percent - a.discount_percent,
    discount: (a, b) => b.discount_percent - a.discount_percent || a.sale_price - b.sale_price,
    "price-asc": (a, b) => a.sale_price - b.sale_price,
    // Missing $/TB (non-storage) sorts last: Infinity - Infinity is NaN, so the
    // price tie-break decides among those.
    "value-asc": (a, b) => perTbOf(a) - perTbOf(b) || a.sale_price - b.sale_price,
    "price-desc": (a, b) => b.sale_price - a.sale_price,
    brand: (a, b) => a.brand.localeCompare(b.brand) || b.discount_percent - a.discount_percent,
  };
  return [...deals].sort(by[mode] || by.score);
}

/* Thumbnail through a free image proxy/CDN (weserv): resizes, re-encodes, and
   caches at the edge so a merchant CDN that hotlink-blocks or 404s a dead
   product doesn't leave a broken card. onerror falls back to the origin URL,
   then to an empty tile. */
function imageTag(d) {
  if (!d.image) return `<div class="card-img-empty" aria-hidden="true">No photo</div>`;
  const origin = escapeAttr(d.image);
  const proxied = "https://images.weserv.nl/?url=" +
    encodeURIComponent(d.image.replace(/^https?:\/\//, "")) + "&w=600&output=webp&we";
  return `<img src="${proxied}" alt="${escapeAttr(d.title)}" loading="lazy"
            data-origin="${origin}"
            onerror="if(this.dataset.origin){this.src=this.dataset.origin;this.removeAttribute('data-origin');}else{this.replaceWith(Object.assign(document.createElement('div'),{className:'card-img-empty',textContent:'No photo'}));}" />`;
}

/* The honest, decision-grade price line — observed history beats the merchant's
   gameable compare_at. Priority: at a real low > just dropped > usual price. */
function honestSignal(d) {
  // Plain-language history line from the crawler (pricing_context.py), when present.
  if (Array.isArray(d.price_context) && d.price_context.length) {
    const line = d.price_context[0];
    const good = /^(Lowest|Dropped|Within|\$)/.test(line);
    return { cls: good ? "is-low" : "is-typical", text: line };
  }
  if (d.is_at_low && (d.history_days || 0) >= 3)
    return { cls: "is-low", text: `Lowest in ${d.history_days}d` };
  if (d.price_drop_percent && d.previous_price)
    return { cls: "is-drop", text: `Dropped ${d.price_drop_percent}% since last check` };
  if (d.typical_price && d.typical_price > d.sale_price)
    return { cls: "is-typical", text: `usually $${fmt(d.typical_price)}` };
  return null;
}

const TRUST_REASON_LABELS = {
  structured_source: "structured merchant feed",
  listing_source: "merchant listing page",
  merchant_markdown: "merchant supplied original and sale prices",
  seller_list_price: "the “was” price is the seller’s own list price",
  tracked_price_baseline: "discount confirmed by tracked history",
  exact_variant_price: "price belongs to this exact variant",
  product_level_price: "product-level advertised price",
  identity_gtin: "global product identifier",
  identity_mpn: "manufacturer model number",
  identity_source_sku: "retailer SKU",
  identity_vendor_style: "brand and style identity",
  price_history_14d: "14+ days of price history",
  price_history_3d: "3+ days of price history",
  stock_rechecked: "stock rechecked before publication",
};

function trustLine(d) {
  const level = d.trust_level || "caution";
  const label = { verified: "Verified", high: "High confidence", medium: "Medium confidence",
                  caution: "Use caution" }[level] || "Use caution";
  const reasons = (d.trust_reasons || []).map((r) => TRUST_REASON_LABELS[r]).filter(Boolean);
  const title = reasons.length ? reasons.join(" · ") : "Detailed evidence arrives with schema v4";
  const score = Number.isInteger(d.trust_score) ? ` ${d.trust_score}` : "";
  return `<span class="trust-line ${escapeAttr(level)}" title="${escapeAttr(title)}">` +
    `<span aria-hidden="true">${level === "verified" ? "✓" : "◇"}</span> ` +
    `${escapeHtml(label)}${score}</span>`;
}

function comparisonAmount(value) {
  return value.toLocaleString("en-US", {style: "currency", currency: "USD"});
}

function comparisonMarkup(offers) {
  const entries = offers.map(offer => {
    const shipping = offer.payable?.shipping;
    const statedShipping = shipping?.state === "known" && Number.isFinite(shipping.value) && shipping.value >= 0 &&
      typeof shipping.provenance === "string" && shipping.provenance.trim();
    const shippingLabel = statedShipping ? `Shipping ${comparisonAmount(shipping.value)}` : "Shipping not stated";
    const stockLabel = offer.stock_verified === true ? "Stock rechecked" : "Retailer-listed stock";
    return `<li><a class="comparison-link" data-comparison-id="${escapeAttr(offer.id)}"
                 href="${escapeAttr(safeHttp(offer.url))}" target="_blank" rel="noopener">
          <span class="comparison-seller">${escapeHtml(offer.source)}</span>
          <span class="comparison-price">${comparisonAmount(offer.sale_price)}</span>
          <span class="comparison-evidence">${stockLabel} · ${shippingLabel}</span>
        </a></li>`;
  });
  return `<section class="card-comparison" aria-label="Compare retailers">
    <h3>${offers.length} retailers</h3>
    <p>Listed USD item prices</p>
    <ul>${entries.join("")}</ul>
    <p>Tax, fees and purchase terms at checkout.</p>
  </section>`;
}

function card(d, i, at = decisionNow(), comparisonOffers) {
  const article = document.createElement("article");
  const watched = isWatched(d);
  const isNew = state.newIds.has(d.id);
  article.className = "card" + (watched ? " is-watched" : "") + (isNew ? " is-new" : "") +
    (verticalOf(d) !== "apparel" ? " is-gear" : "") + (comparisonOffers ? " has-comparison" : "");
  article.style.animationDelay = `${Math.min(i * 28, 600)}ms`;
  const evidence = offerValidity.classifyOffer(d, state.data, at), active = evidence.isActive;
  if (!active) article.classList.add('is-inactive');
  article.dataset.offerId = d.id;
  const isFlatPrice = Array.isArray(d.price_context) && d.price_context.some(line => /^Same price\b/i.test(String(line || "")));
  const hot = active && d.discount_percent >= 50 && !isFlatPrice ? " hot" : "";
  const signal = active && !comparisonOffers ? honestSignal(d) : null;
  const signalLine = signal
    ? `<span class="card-signal ${signal.cls}">${escapeHtml(signal.text)}</span>` : "";
  const isRig = verticalOf(d) === "localllm";
  const isStorage = verticalOf(d) === "storage";
  const badge = comparisonOffers ? "" : !active ? '<span class="badge price-info-inactive">PRICE INFO INACTIVE</span>' : isRig && d.discount_percent === 0
    ? `<span class="badge ram">${escapeHtml(d.ram_gb ? d.ram_gb + "GB" : "")}</span>`
    : isStorage && d.discount_percent === 0
      ? `<span class="badge ram">${escapeHtml(d.size_label || "")}</span>`
      : d.discount_percent === 0
        ? (d.brand === "On" && d.sale_price < 120 ? '<span class="badge ram">Under $120</span>' : "")
        : `<span class="badge${hot}">-${d.discount_percent}%</span>`;
  const greatValue = active && isStorage && perTbOf(d) <= GREAT_USD_PER_TB;
  const conditionBadge = d.condition === "refurbished"
    ? `<span class="badge condition">Refurb</span>`
    : d.condition === "open_box"
      ? `<span class="badge condition">Open box</span>`
      : d.condition === "used"
        ? `<span class="badge condition">Used</span>`
        : "";
  const wasPrice = active && !comparisonOffers && d.list_price > d.sale_price
    ? `<span class="price-was">${fmtMoney(d.list_price, d)}</span>` : "";
  // Single cards can use existing affiliate links. Comparison links go
  // directly to the merchant URL for the exact listed quote.
  const affHref = safeHttp(d.affiliate_url);
  const useAffiliate = !comparisonOffers && affHref && (!(isRig || pref.exactOfferKey(d)) || carriesExactOfferURL(affHref, d.url));
  const outHref = useAffiliate ? affHref : safeHttp(d.url);
  const comparisonLabel = comparisonOffers ? ` aria-label="${escapeAttr(`Open ${d.title} at ${d.source}`)}"` : "";
  const cardMain = outHref
    ? `<a class="card-main" href="${escapeAttr(outHref)}" target="_blank" rel="${useAffiliate ? "noopener sponsored nofollow" : "noopener"}"${comparisonLabel}>`
    : `<a class="card-main">`;
  article.innerHTML =
    `${cardMain}
       <div class="card-media">
         ${imageTag(d)}
         ${badge}
         ${conditionBadge}
         <span class="size-pill">${escapeHtml(cardTypeLabel(d))}</span>
         <span class="item-markers">
           ${greatValue ? `<span class="marker great">Great $/TB</span>` : ""}
           ${active && !comparisonOffers && d.restocked ? `<span class="marker restock">Restocked</span>` : ""}
           ${active && !comparisonOffers && d.price_drop_percent ? `<span class="marker drop">↓ ${d.price_drop_percent}%</span>` : ""}
           ${active && isNew ? `<span class="marker new">New</span>` : ""}
           ${watched ? `<span class="marker watched">★</span>` : ""}
         </span>
       </div>
       <div class="card-body">
         <span class="card-brand">${escapeHtml(d.source && pref.normalize(d.source) !== pref.normalize(d.brand) ? `${d.brand} · ${d.source}` : d.brand)}</span>
         <span class="card-title">${escapeHtml(d.title)}</span>
         <span class="card-kind">${escapeHtml([d.color, cardKindLabel(d), (siblingColorCounts.get(d) || 0) > 0 ? `+${siblingColorCounts.get(d)} colors` : ""].filter(Boolean).join(" · "))}</span>
         ${comparisonOffers ? "" : trustLine(d)}
         ${d.price_scope === "product" ? '<span class="watch-note">Confirm price for selected size and color</span>' : ""}
         ${comparisonOffers ? "" : priceCheckedLine(d, at)}
         ${!active ? `<span class="price-info-state">${escapeHtml(evidence.message)}</span>` : ""}
         ${comparisonOffers ? "" : `<div class="price-row">
           <span class="price-now">${fmtMoney(d.sale_price, d)}</span>
           ${wasPrice}
           ${signalLine}
         </div>${active ? sparklineMarkup(d, at) : ""}`}
       </div>
     </a>
     ${comparisonOffers ? comparisonMarkup(comparisonOffers) : ""}
     <div class="card-actions">
       <button type="button" class="hide-product" aria-label="Hide ${escapeAttr(d.title)} and its variants" title="Hide this product and its colors">Hide</button>
       <button type="button" class="mute-store" aria-label="Remove store ${escapeAttr(storeNameFor(d))}" title="Remove all deals from ${escapeAttr(storeNameFor(d))}">Mute store</button>
       <button type="button" class="card-menu-button" aria-expanded="false"
               aria-label="Actions for ${escapeAttr(comparisonOffers ? `${d.title} at ${d.source}` : d.title)}">⋯</button>
       <div class="card-menu" hidden>
         ${d.brand === "Lululemon" ? '<a href="https://shop.lululemon.com/c/men-we-made-too-much/n18mhdznrqw" target="_blank" rel="noopener">Open men’s sale page</a>' : ""}
         <button type="button" data-action="watch">${watched ? "Unwatch" : "Watch this"}</button>
         <button type="button" data-action="hide">Remove this deal</button>
         <button type="button" data-action="hide-source">Remove store ${escapeHtml(storeNameFor(d))}</button>
         ${d.source && pref.normalize(d.source) !== pref.normalize(d.brand) ? `<button type="button" data-action="hide-brand">Hide brand ${escapeHtml(d.brand)}</button>` : ""}
         <button type="button" data-action="hide-phrase">Hide a word or phrase…</button>
       </div>
     </div>`;

  if (comparisonOffers) {
    article.addEventListener("click", (event) => {
      const link = event.target.closest?.(".comparison-link") || event.target.closest?.(".card-main");
      if (!link) return;
      const offer = link.dataset.comparisonId ? comparisonOffers.find(row => row.id === link.dataset.comparisonId) : d;
      const now = Date.now();
      if (!offer || !offerValidity.classifyOffer(offer, state.data, now).isActive) {
        event.preventDefault();
        refreshOfferViews(now);
      }
    });
  }
  const menuButton = article.querySelector(".card-menu-button");
  const menu = article.querySelector(".card-menu");
  menuButton.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    toggleCardMenu(menuButton, menu);
  });
  article.querySelector('[data-action="watch"]').addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    toggleWatched(d.id, d);
  });
  article.querySelector('[data-action="hide"]').addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    hideDeal(d.id);
  });
  article.querySelector(".hide-product").addEventListener("click", () => hideDeal(d.id));
  article.querySelector(".mute-store")?.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    removeStoreForDeal(d);
  });
  article.querySelector('[data-action="hide-source"]')?.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    removeStoreForDeal(d);
  });
  article.querySelector('[data-action="hide-brand"]')?.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    setBrandVisible(d.brand, false);
    showUndo(`Hidden brand ${d.brand}`, () => setBrandVisible(d.brand, true));
  });
  article.querySelector('[data-action="hide-phrase"]').addEventListener("click", () => {
    $("#preferences").showModal();
    $("#exclude-phrase").focus();
  });
  return article;
}

/* ---------- notifications (read-only status) ---------- */
function setupNotify() {
  const topic = CFG.NTFY_TOPIC || "james-deals";
  const base = CFG.NTFY_BASE || "https://ntfy.sh";
  $("#notify-state").innerHTML = `Topic <b>${escapeHtml(topic)}</b>`;
  $("#notify-link").href = `${base}/${encodeURIComponent(topic)}`;
}

function setupTrialBrands() {
  const toggle = $("#trial-toggle");
  if (!toggle) return;
  toggle.checked = state.includeTrialBrands;
  toggle.addEventListener("change", () => {
    state.includeTrialBrands = toggle.checked;
    localStorage.setItem(TRIAL_PREF, state.includeTrialBrands ? "1" : "0");
    refreshBrandSettings();
  });
}

function setupBrandManager() {
  renderBrandManager();
  document.getElementById("brand-manager-search")?.addEventListener("input", () => renderBrandManager());
  $("#enable-all-brands")?.addEventListener("click", () => {
    state.disabledBrands.clear();
    state.disabledSources.clear();
    state.includeTrialBrands = true;
    localStorage.setItem(TRIAL_PREF, "1");
    saveSet(DISABLED_BRANDS_PREF, state.disabledBrands);
    saveSet(DISABLED_SOURCES_PREF, state.disabledSources);
    refreshBrandSettings();
  });
  $("#main-brands")?.addEventListener("click", () => {
    state.disabledBrands.clear();
    state.disabledSources.clear();
    state.enabledTrialBrands.clear();
    state.includeTrialBrands = false;
    state.brands.clear();
    localStorage.setItem(TRIAL_PREF, "0");
    saveSet(DISABLED_BRANDS_PREF, state.disabledBrands);
    saveSet(DISABLED_SOURCES_PREF, state.disabledSources);
    saveSet(ENABLED_TRIAL_BRANDS_PREF, state.enabledTrialBrands);
    refreshBrandSettings();
  });
}

function setupPersonalization() {
  const toggleDrops = () => {
    state.dropsOnly = !state.dropsOnly;
    localStorage.setItem(DROPS_ONLY_PREF, state.dropsOnly ? "1" : "0");
    if (state.dropsOnly && ["macbook128", "kickstarter", "on12", "hunts"].includes(state.vertical)) {
      state.vertical = "all";
    }
    refreshPersonalization();
  };
  $("#drops-filter")?.addEventListener("click", toggleDrops);
  $("#drops-quick")?.addEventListener("click", toggleDrops);
  $("#new-filter")?.addEventListener("click", () => {
    state.newOnly = !state.newOnly;
    localStorage.setItem(NEW_ONLY_PREF, state.newOnly ? "1" : "0");
    refreshPersonalization();
  });
  $("#watched-filter")?.addEventListener("click", () => {
    state.watchedOnly = !state.watchedOnly;
    localStorage.setItem(WATCHED_ONLY_PREF, state.watchedOnly ? "1" : "0");
    refreshPersonalization();
  });
  $("#mark-all-seen")?.addEventListener("click", markAllSeen);
  $("#clear-hidden")?.addEventListener("click", () => {
    const previous = state.hiddenProducts.slice();
    const legacy = new Set(state.hiddenIds);
    state.hiddenProducts = [];
    state.hiddenIds.clear();
    saveHiddenProducts();
    refreshPersonalization();
    showUndo("Hidden products restored", () => {
      state.hiddenProducts = previous; state.hiddenIds = legacy;
      saveHiddenProducts(); refreshPersonalization();
    });
  });
  $("#clear-watched")?.addEventListener("click", () => {
    state.watchedIds.clear();
    state.watchPins.clear();
    saveSet(WATCHED_IDS_PREF, state.watchedIds);
    saveWatchPins();
    refreshPersonalization();
  });
  document.addEventListener("click", closeCardMenus);
  renderPersonalLists();
  updateQuickFilterButtons();
}

function renderBrandManager(at = decisionNow()) {
  const root = $("#brand-manager");
  if (!root || !state.data) return;
  const deals = configuredDeals(at);
  const counts = {};
  for (const d of deals) {
    counts[d.brand] = (counts[d.brand] || 0) + 1;
    if (d.source && d.source !== d.brand) counts[d.source] = (counts[d.source] || 0) + 1;
  }
  const filterText = pref.normalize(document.getElementById("brand-manager-search")?.value || "");
  const brands = [...configuredBrandNames()]
    .filter((name) => !filterText || pref.normalize(name).includes(filterText))
    .sort((a, b) => (counts[b] || 0) - (counts[a] || 0) || a.localeCompare(b));
  root.innerHTML = "";
  for (const brand of brands) {
    const row = document.createElement("div");
    row.className = "brand-toggle-row";
    const visible = isBrandVisibleName(brand) && !state.disabledSources.has(brand);
    row.innerHTML =
      `<label class="brand-toggle-main">
         <input type="checkbox" ${visible ? "checked" : ""} />
         <span>
           <span class="brand-toggle-name">${escapeHtml(brand)}</span>
           ${TRIAL_BRANDS.has(brand) ? `<span class="brand-toggle-tag">trial</span>` : ""}
           <span class="brand-toggle-meta">${counts[brand] || 0} deals</span>
         </span>
       </label>
       <button type="button" class="brand-toggle-remove" ${visible ? "" : "disabled"}>Remove</button>`;
    const input = row.querySelector("input"), remove = row.querySelector("button");
    input.dataset.focusKind = 'brand-toggle'; input.dataset.focusKey = brand;
    remove.dataset.focusKind = 'brand-remove'; remove.dataset.focusKey = brand;
    input.addEventListener("change", (e) => {
      if (e.target.checked) state.disabledSources.delete(brand);
      saveSet(DISABLED_SOURCES_PREF, state.disabledSources);
      setBrandVisible(brand, e.target.checked);
    });
    remove.addEventListener("click", () => {
      setBrandVisible(brand, false);
      showUndo(`Removed ${brand}`, () => setBrandVisible(brand, true));
    });
    root.appendChild(row);
  }
}

function storeNameFor(deal) {
  return (deal && (deal.source || deal.brand)) || "";
}

function setSourceVisible(source, visible, { alsoBrand = false } = {}) {
  if (!source) return;
  if (visible) {
    state.disabledSources.delete(source);
    if (alsoBrand) {
      state.disabledBrands.delete(source);
      if (TRIAL_BRANDS.has(source)) state.enabledTrialBrands.add(source);
    }
  } else {
    state.disabledSources.add(source);
    if (alsoBrand) {
      state.disabledBrands.add(source);
      state.enabledTrialBrands.delete(source);
      state.brands.delete(source);
    }
  }
  saveSet(DISABLED_SOURCES_PREF, state.disabledSources);
  if (alsoBrand) {
    saveSet(DISABLED_BRANDS_PREF, state.disabledBrands);
    saveSet(ENABLED_TRIAL_BRANDS_PREF, state.enabledTrialBrands);
  }
  refreshBrandSettings();
}

function removeStoreForDeal(deal, { alsoRestoreDealId = null } = {}) {
  const storeName = storeNameFor(deal);
  if (!storeName) return;
  // Disable only the merchant store (source), never nuking another retailer's
  // listings of the same brand (e.g. removing Topo Designs keeps Kaviso's Topo).
  setSourceVisible(storeName, false, { alsoBrand: false });
  showUndo(`Removed store ${storeName}`, () => {
    setSourceVisible(storeName, true, { alsoBrand: false });
    if (alsoRestoreDealId) restoreDeal(alsoRestoreDealId);
  });
}

function setBrandVisible(brand, visible) {
  if (visible) {
    state.disabledBrands.delete(brand);
    state.disabledSources.delete(brand);
    if (TRIAL_BRANDS.has(brand)) state.enabledTrialBrands.add(brand);
  } else {
    state.disabledBrands.add(brand);
    state.enabledTrialBrands.delete(brand);
    state.brands.delete(brand);
  }
  saveSet(DISABLED_BRANDS_PREF, state.disabledBrands);
  saveSet(DISABLED_SOURCES_PREF, state.disabledSources);
  saveSet(ENABLED_TRIAL_BRANDS_PREF, state.enabledTrialBrands);
  refreshBrandSettings();
}

function refreshBrandSettings() {
  for (const brand of [...state.brands]) {
    if (!isBrandVisibleName(brand)) state.brands.delete(brand);
  }
  const toggle = $("#trial-toggle");
  if (toggle) toggle.checked = state.includeTrialBrands;
  renderSources();
  refreshOfferViews();
}

function toggleCardMenu(button, menu) {
  const opening = menu.hidden;
  closeCardMenus();
  menu.hidden = !opening;
  button.setAttribute("aria-expanded", String(opening));
}

function closeCardMenus() {
  document.querySelectorAll(".card-menu").forEach((menu) => { menu.hidden = true; });
  document.querySelectorAll(".card-menu-button").forEach((button) => {
    button.setAttribute("aria-expanded", "false");
  });
}

function hideDeal(id) {
  const deal = rawConfiguredDeals().find(d => d.id === id);
  if (!deal) return;
  if (state.hiddenProducts.some(record => pref.matchesProduct(deal, record))) return;
  const record = { id, title: deal.title, brand: deal.brand, keys: pref.keys(deal) };
  state.hiddenProducts.push(record);
  saveHiddenProducts();
  refreshPersonalization();
  const storeName = storeNameFor(deal);
  showUndo(
    `Removed ${deal.title}`,
    () => restoreDeal(record.id),
    storeName
      ? { label: `Remove ${storeName}`, action: () => removeStoreForDeal(deal, { alsoRestoreDealId: record.id }) }
      : null,
  );
}

function restoreDeal(id) {
  const record = state.hiddenProducts.find(r => r.id === id);
  if (record) {
    state.hiddenProducts = state.hiddenProducts.filter(r => r.id !== id);
    for (const d of retainedConfiguredDeals()) if (pref.matchesProduct(d, record)) state.hiddenIds.delete(d.id);
  }
  state.hiddenIds.delete(id);
  saveHiddenProducts();
  refreshPersonalization();
}

function loadWatchPins() {
  return new Map(loadArray(WATCH_PINS_PREF).filter(pair => Array.isArray(pair) && pair.length === 2 &&
    pair.every(v => typeof v === "string")));
}
function saveWatchPins() {
  if (state.watchPins.size) localStorage.setItem(WATCH_PINS_PREF, JSON.stringify([...state.watchPins]));
  else if (localStorage.getItem(WATCH_PINS_PREF) !== null) localStorage.removeItem(WATCH_PINS_PREF);
}
function reloadWatches() {
  state.watchedIds = loadSet(WATCHED_IDS_PREF);
  state.watchPins = loadWatchPins();
}
function hasPins(id) {
  for (const origin of state.watchPins.values()) if (origin === id) return true;
  return false;
}
function isWatched(deal) {
  if (!state.watchedIds.size) return false;
  const anchor = state.watchPins.get(pref.exactOfferKey(deal));
  return (anchor !== undefined && state.watchedIds.has(anchor)) ||
    (state.watchedIds.has(deal.id) && !hasPins(deal.id));
}
function bindCachedWatches(feed) {
  reloadWatches();
  let changed = false;
  for (const id of state.watchedIds) {
    if (hasPins(id)) continue;
    const rows = feed.deals.filter(row => row.id === id);
    const key = rows.length === 1 && pref.exactOfferKey(rows[0]);
    if (key && !state.watchPins.has(key)) { state.watchPins.set(key, id); changed = true; }
  }
  if (changed) saveWatchPins();
}
function removeWatched(id, key) {
  if (key) state.watchPins.delete(key);
  if (!hasPins(id)) state.watchedIds.delete(id);
  saveSet(WATCHED_IDS_PREF, state.watchedIds);
  saveWatchPins();
}
function toggleWatched(id, deal) {
  reloadWatches();
  deal ??= retainedConfiguredDeals().find(row => row.id === id);
  const key = deal && pref.exactOfferKey(deal);
  const anchor = state.watchPins.get(key);
  if (anchor !== undefined && state.watchedIds.has(anchor)) {
    removeWatched(anchor, key);
  } else if (state.watchedIds.has(id) && !hasPins(id)) {
    removeWatched(id);
  } else {
    if (key) state.watchPins.set(key, id);
    saveWatchPins();
    state.watchedIds.add(id);
    saveSet(WATCHED_IDS_PREF, state.watchedIds);
  }
  refreshPersonalization();
}

function markAllSeen() {
  state.newIds.clear();
  state.seenIds = new Set(rawConfiguredDeals().map((d) => d.id));
  state.newOnly = false;
  saveSet(SEEN_IDS_PREF, state.seenIds);
  localStorage.setItem(LAST_OPEN_AT_PREF, new Date().toISOString());
  localStorage.setItem(NEW_ONLY_PREF, "0");
  refreshPersonalization();
}

function refreshPersonalization() {
  closeCardMenus();
  refreshOfferViews();
}

function updateQuickFilterButtons() {
  const newButton = $("#new-filter");
  const watchedButton = $("#watched-filter");
  const dropsButton = $("#drops-filter");
  const dropsQuick = $("#drops-quick");
  const dropsTotal = String(itemCount(isRealDropOrLow));
  if (dropsButton) {
    dropsButton.setAttribute("aria-pressed", String(state.dropsOnly));
    const el = $("#drops-count");
    if (el) el.textContent = dropsTotal;
  }
  if (dropsQuick) {
    dropsQuick.setAttribute("aria-pressed", String(state.dropsOnly));
    const el = $("#drops-quick-count");
    if (el) el.textContent = dropsTotal;
  }
  if (!newButton || !watchedButton) return;
  newButton.setAttribute("aria-pressed", String(state.newOnly));
  watchedButton.setAttribute("aria-pressed", String(state.watchedOnly));
  $("#new-count").textContent = String(itemCount((d) => state.newIds.has(d.id)));
  $("#watched-count").textContent = String(itemCount(isWatched));
}

function renderPersonalLists(at = decisionNow()) {
  renderPreferenceRows($("#hidden-items"), [
    ...state.hiddenProducts.map(record => ({id:record.id, label:`${record.brand} · ${record.title}`})),
    ...[...state.hiddenIds].filter(id => !state.hiddenProducts.some(r => r.id === id))
      .map(id => ({id, label:`Saved item (${id})`}))
  ], restoreDeal, "No hidden products.");
  renderPreferenceRows($("#excluded-phrases"), [...state.hiddenPhrases].map(id => ({id, label:`Phrase: ${id}`})), id => {
    state.hiddenPhrases.delete(id); saveSet(PHRASES_PREF, state.hiddenPhrases); refreshPersonalization();
  });
  const hiddenStoreRows = [
    ...[...state.disabledSources].map(id => ({ id: "source:" + id, label: `Store: ${id}` })),
    ...[...state.disabledBrands]
      .filter(id => !state.disabledSources.has(id))
      .map(id => ({ id: "brand:" + id, label: `Brand: ${id}` })),
  ];
  renderPreferenceRows($("#hidden-brands"), hiddenStoreRows, id => {
    if (id.startsWith("source:")) {
      const name = id.slice(7);
      setSourceVisible(name, true, { alsoBrand: true });
    } else {
      setBrandVisible(id.slice(6), true);
    }
  });
  const watchedEntries = currentWatchedDeals();
  renderItemList($("#watched-items"), watchedEntries, {
    empty: "No watched items.",
    action: "Unwatch",
    handler: (id, key) => {
      reloadWatches();
      removeWatched(id, key);
      refreshPersonalization();
    }, at,
  });
  const hiddenCount = $("#hidden-total");
  const watchedTotal = $("#watched-total");
  if (hiddenCount) hiddenCount.textContent = String(state.hiddenProducts.length +
    [...state.hiddenIds].filter(id => !state.hiddenProducts.some(r => r.id === id)).length);
  if (watchedTotal) watchedTotal.textContent = String(watchedEntries.length);
}

function renderItemList(root, entries, { empty, action, handler, at = decisionNow() }) {
  if (!root) return;
  root.innerHTML = "";
  if (!entries.length) {
    const p = document.createElement("p");
    p.className = "item-list-empty";
    p.textContent = empty;
    root.appendChild(p);
    return;
  }
  for (const { id, key, deal } of entries) {
    const row = document.createElement("div");
    row.className = "item-row";
    const title = deal ? deal.title : id;
    const evidence = deal ? offerValidity.classifyOffer(deal, state.data, at) : null;
    const meta = deal
      ? `${deal.brand} · ${SIZE_LABELS[deal.size_bucket] || deal.size_label} · $${fmt(deal.sale_price)}${evidence.isActive ? '' : ' · ' + evidence.message}`
      : "Not in current feed";
    row.innerHTML =
      `<span class="item-row-text">
         <span class="item-row-title">${escapeHtml(title)}</span>
         <span class="item-row-meta">${escapeHtml(meta)}</span>
       </span>
       <button type="button">${escapeHtml(action)}</button>`;
    const button = row.querySelector("button");
    button.dataset.focusKind = 'item-action'; button.dataset.focusGroup = root.id; button.dataset.focusKey = id;
    button.addEventListener("click", () => handler(id, key));
    root.appendChild(row);
  }
}

/* ---------- helpers ---------- */
function isSourceVisibleName(source) {
  if (!source) return true;
  if (state.disabledSources.has(source)) return false;
  if (state.disabledBrands.has(source)) return false;
  return true;
}
function isDefaultVisible(deal) {
  return isBrandVisibleName(deal.brand) && isSourceVisibleName(deal.source);
}
function isBrandVisibleName(brand) {
  if (!configuredBrandNames().has(brand)) return false;
  if (state.disabledBrands.has(brand)) return false;
  if (TRIAL_BRANDS.has(brand)) {
    return state.includeTrialBrands || state.enabledTrialBrands.has(brand);
  }
  return true;
}
function configuredBrandNames() {
  if (!state.data) return new Set();
  const cached = brandNamesCache.get(state.data);
  if (cached) return cached;
  const sourceBrands = (state.data?.sources || []).map((s) => s.brand);
  const dealBrands = (state.data?.deals || []).map((d) => d.brand);
  const names = new Set([...sourceBrands, ...dealBrands]);
  brandNamesCache.set(state.data, names);
  return names;
}
function rawConfiguredDeals() {
  return retainedConfiguredDeals().filter(d => d.in_stock === true);
}
function retainedConfiguredDeals() {
  const configured = configuredBrandNames();
  if (!state.data) return [];
  if (!representativeCache.has(state.data)) {
    representativeCache.set(state.data, pref.representatives(state.data.deals, offerValidity.parseAbsoluteInstant)
      .filter(d => configured.size === 0 || configured.has(d.brand)));
  }
  return representativeCache.get(state.data);
}
function configuredDeals(at = decisionNow()) {
  return rawConfiguredDeals().filter((d) => offerValidity.classifyOffer(d, state.data, at).isActive &&
    !(pref.isExcludedAudienceOrGearClothing && pref.isExcludedAudienceOrGearClothing(d)) &&
    isSourceVisibleName(d.source) &&
    !state.hiddenIds.has(d.id) &&
    !state.hiddenProducts.some(record => pref.matchesProduct(d, record)) &&
    ![...state.hiddenPhrases].some(phrase => pref.matchesPhrase(d, phrase)));
}
function passesItemFilters(deal) {
  if (state.watchedOnly && !isWatched(deal)) return false;
  if (state.newOnly && !state.newIds.has(deal.id)) return false;
  if (state.dropsOnly && !isRealDropOrLow(deal)) return false;
  return true;
}
function passesTaxonomyFilters(deal) {
  const vertical = verticalOf(deal);
  if (state.vertical !== "all" && vertical !== state.vertical) return false;
  if (state.garment !== "all" && garmentOf(deal) !== state.garment) return false;
  if (state.gearType !== "all" && gearTypeOf(deal) !== state.gearType) return false;
  return true;
}
function passesSizeFilter(deal) {
  if (state.size === "all") return true;
  if (verticalOf(deal) !== "apparel") return true;
  return deal.size_bucket === state.size;
}
function itemCount(predicate) {
  return configuredDeals().filter((d) => isBrandVisibleName(d.brand) && passesSearch(d) && predicate(d)).length;
}
function verticalOf(deal) {
  return deal.vertical || "apparel";
}
function garmentOf(deal) {
  return deal.garment || deal.category || "other";
}
function gearTypeOf(deal) {
  if (deal.gear_type) return deal.gear_type;
  if (verticalOf(deal) === "electronics") return "tech";
  if (verticalOf(deal) === "localllm") return "pc";
  if (verticalOf(deal) === "storage") return "ssd";
  return "other";
}
function labelForGarment(value) {
  return GARMENT_LABELS[value] || titleCase(value);
}
function labelForGear(value) {
  return GEAR_LABELS[value] || LOCALLLM_LABELS[value] || titleCase(value);
}
function verticalOrder(value) {
  return { apparel: 0, gear: 1, electronics: 2, localllm: 3, storage: 4 }[value] ?? 9;
}
function cardTypeLabel(deal) {
  if (verticalOf(deal) === "apparel") {
    const raw = String(deal.size_label || "").trim();
    if (deal.size_bucket === "shoe_12" && /\b(?:wide|w|ee|2e|4e|d|m)\b/i.test(raw)) return `Size ${raw}`;
    return SIZE_LABELS[deal.size_bucket] || deal.size_label;
  }
  if (verticalOf(deal) === "localllm") return labelForGear(gearTypeOf(deal));
  if (verticalOf(deal) === "storage") return deal.size_label || labelForGear(gearTypeOf(deal));
  return cardKindLabel(deal);
}
function cardKindLabel(deal) {
  if (verticalOf(deal) === "apparel") return labelForGarment(garmentOf(deal));
  if (verticalOf(deal) === "localllm") return deal.ram_gb ? `${deal.ram_gb}GB memory` : "Local LLM rig";
  if (verticalOf(deal) === "electronics") return labelForGear(gearTypeOf(deal));
  if (verticalOf(deal) === "storage") {
    const kind = labelForGear(gearTypeOf(deal));
    return Number.isFinite(perTbOf(deal)) ? `$${fmtPerTb(perTbOf(deal))}/TB · ${kind}` : kind;
  }
  return labelForGear(gearTypeOf(deal));
}
function perTbOf(deal) {
  const v = Number(deal.usd_per_tb);
  return deal.usd_per_tb != null && Number.isFinite(v) ? v : Infinity;
}
/* Whole dollars without decimals ($120), anything else as cents ($82.50). */
function fmtPerTb(n) {
  const cents = Math.round(n * 100);
  return cents % 100 === 0 ? String(cents / 100) : (cents / 100).toFixed(2);
}
function sortRigsByPrice(deals) {
  return [...deals].sort((a, b) => a.sale_price - b.sale_price);
}
function dealSections(deals) {
  if (state.vertical !== "all") {
    // Storage is not forced here: the Storage chip selects "Best $/TB" and the
    // sort dropdown stays in control, so other sorts keep working in that view.
    const ordered = state.vertical === "localllm" ? sortRigsByPrice(deals) : deals;
    return [{ title: VERTICAL_LABELS[state.vertical] || titleCase(state.vertical), deals: ordered }];
  }
  return [{title: state.searchQuery ? "Search results" : "Your finds", deals}];
}
function currentHiddenDeals() {
  const byId = dealMap(retainedConfiguredDeals());
  return [...state.hiddenIds].sort().map((id) => ({ id, deal: byId.get(id) || null }));
}
function currentWatchedDeals() {
  const rows = retainedConfiguredDeals();
  const byId = dealMap(rows);
  const byKey = new Map(rows.map(row => [pref.exactOfferKey(row), row]));
  const entries = [];
  for (const id of [...state.watchedIds].sort()) {
    if (!hasPins(id)) entries.push({id, deal: byId.get(id) || null});
  }
  for (const [key, id] of state.watchPins) {
    if (state.watchedIds.has(id)) entries.push({id, key, deal: byKey.get(key) || null});
  }
  return entries;
}
function dealMap(deals) {
  return new Map(deals.map((d) => [d.id, d]));
}
function captureNewSinceLastOpen() {
  const currentIds = new Set(rawConfiguredDeals().map((d) => d.id));
  state.newIds = new Set([...currentIds].filter((id) => !state.seenIds.has(id)));
  state.seenIds = currentIds;
  saveSet(SEEN_IDS_PREF, state.seenIds);
  localStorage.setItem(LAST_OPEN_AT_PREF, new Date().toISOString());
}
function loadSet(key) {
  try {
    return new Set(JSON.parse(localStorage.getItem(key) || "[]"));
  } catch {
    return new Set();
  }
}
function saveSet(key, set) {
  try { localStorage.setItem(key, JSON.stringify([...set].sort())); } catch (_) {}
}
function countBy(arr, fn) {
  return arr.reduce((acc, x) => { const k = fn(x); acc[k] = (acc[k] || 0) + 1; return acc; }, {});
}
function hasBrowseFilter() {
  return state.searchTerms.length > 0 || state.brands.size > 0 || state.size !== "all" ||
    state.watchedOnly || state.newOnly || state.dropsOnly ||
    state.vertical !== "all" || state.garment !== "all" || state.gearType !== "all";
}
function anyActiveFilter() {
  return hasBrowseFilter() || state.disabledBrands.size > 0 || state.disabledSources.size > 0 || state.hiddenIds.size > 0;
}
function titleCase(s) {
  return String(s || "")
    .replace(/[_-]+/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}
function fmt(n) { return Number(n).toLocaleString(undefined, { maximumFractionDigits: 0 }); }
function fmtPrice(n) {
  const val = Number(n);
  if (!Number.isFinite(val)) return "—";
  if (Math.abs(val - Math.round(val)) > 0.001) {
    return val.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  return fmt(val);
}
function loadFeedFromIDB(key) {
  return new Promise((resolve) => {
    try {
      if (typeof indexedDB === "undefined") { resolve(null); return; }
      const req = indexedDB.open("dealRadarCacheDB", 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains("feeds")) req.result.createObjectStore("feeds");
      };
      req.onerror = () => resolve(null);
      req.onsuccess = () => {
        try {
          const tx = req.result.transaction("feeds", "readonly");
          const getReq = tx.objectStore("feeds").get(key);
          getReq.onsuccess = () => resolve(validFeed(getReq.result) ? getReq.result : null);
          getReq.onerror = () => resolve(null);
        } catch (_) { resolve(null); }
      };
    } catch (_) { resolve(null); }
  });
}
function saveFeedToIDB(key, feed) {
  try {
    if (typeof indexedDB === "undefined") return;
    const req = indexedDB.open("dealRadarCacheDB", 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains("feeds")) req.result.createObjectStore("feeds");
    };
    req.onsuccess = () => {
      try {
        const tx = req.result.transaction("feeds", "readwrite");
        tx.objectStore("feeds").put(feed, key);
      } catch (_) {}
    };
  } catch (_) {}
}
function saveFeedCache(key, feed) {
  saveFeedToIDB(key, feed);
  try {
    localStorage.setItem(key, JSON.stringify(feed));
    return;
  } catch (_) {}
  // Balanced multi-vertical fallback when full 9MB feed exceeds ~5MB localStorage quota:
  // keeps On Size 12, Storage, Local LLM, top Gear, top Tech, and top Apparel (never 100% apparel!).
  try {
    const rawDeals = feed.deals || [];
    const pick = (pred, cap) => rawDeals.filter(pred).sort((a, b) => (b.score || 0) - (a.score || 0)).slice(0, cap);
    const seen = new Set();
    const balanced = [];
    for (const d of [
      ...pick(isOnSize12, 120),
      ...pick(d => verticalOf(d) === "storage" || verticalOf(d) === "localllm", 40),
      ...pick(d => verticalOf(d) === "gear", 160),
      ...pick(d => verticalOf(d) === "electronics", 160),
      ...pick(d => verticalOf(d) === "apparel", 160),
    ]) {
      if (seen.has(d.id)) continue;
      seen.add(d.id);
      const copy = { ...d };
      delete copy.price_points;
      delete copy.trust_reasons;
      balanced.push(copy);
    }
    localStorage.setItem(key, JSON.stringify({ ...feed, deals: balanced }));
  } catch (_) {}
}
function escapeHtml(s) { return String(s).replace(/[&<>"']/g, (c) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }
function escapeAttr(s) { return escapeHtml(s); }
// Only ever render http(s) URLs as an href — never a javascript:/data: scheme
// from the generated feed (defense-in-depth; mirrors the /try safeHttp helper).
// The built-in affiliate wrappers carry the entire selected merchant URL in a single parameter.
function carriesExactOfferURL(affiliate, merchant) {
  if (affiliate === merchant) return true;
  try {
    const url = new URL(affiliate);
    const param = {"go.redirectingat.com": "url", "redirect.viglink.com": "u"}[url.hostname];
    const destinations = param ? url.searchParams.getAll(param) : [];
    return destinations.length === 1 && destinations[0] === merchant;
  } catch { return false; }
}

function safeHttp(url) {
  if (typeof url !== "string" || !/^https?:\/\/[^/\\]/i.test(url) || /[\u0000-\u0020\u007f\\]/.test(url)) return null;
  try {
    const parsed = new URL(url);
    return parsed.hostname && !parsed.username && !parsed.password ? url : null;
  } catch { return null; }
}

/* Product family exclusions survive feed/SKU changes without broad title matching. */
function loadArray(key) {
  try { const value = JSON.parse(localStorage.getItem(key) || "[]"); return Array.isArray(value) ? value : []; }
  catch (_) { return []; }
}
function saveHiddenProducts() {
  localStorage.setItem(PRODUCTS_PREF, JSON.stringify(state.hiddenProducts));
  saveSet(HIDDEN_IDS_PREF, state.hiddenIds);
}
function migrateHiddenProducts() {
  for (const deal of rawConfiguredDeals()) {
    if (state.hiddenIds.has(deal.id)) {
      if (!state.hiddenProducts.some(record => pref.matchesProduct(deal, record)))
        state.hiddenProducts.push({id:deal.id, title:deal.title, brand:deal.brand, keys:pref.keys(deal)});
      state.hiddenIds.delete(deal.id);
    }
  }
  saveHiddenProducts();
}
function renderPreferenceRows(root, rows, restore, empty = "") {
  root.replaceChildren();
  if (!rows.length) { root.textContent = empty; return; }
  for (const {id, label} of rows) {
    const row = document.createElement("div"); row.className = "item-row";
    const text = document.createElement("span"); text.className = "item-row-text"; text.textContent = label;
    const button = document.createElement("button"); button.type = "button"; button.textContent = "Restore";
    button.dataset.focusKind = "restore-action"; button.dataset.focusGroup = root.id; button.dataset.focusKey = id;
    button.addEventListener("click", () => restore(id)); row.append(text, button); root.append(row);
  }
}
let undoAction, undoSecondaryAction, undoTimer;
function showUndo(message, action, secondary = null) {
  undoAction = action;
  undoSecondaryAction = secondary && typeof secondary.action === "function" ? secondary.action : null;
  if (undoTimer) { clearTimeout(undoTimer); undoTimer = null; }
  $("#undo-message").textContent = message;
  const secondaryBtn = document.getElementById("undo-store-action");
  if (secondaryBtn) {
    if (undoSecondaryAction && secondary.label) {
      secondaryBtn.textContent = secondary.label;
      secondaryBtn.hidden = false;
    } else {
      secondaryBtn.textContent = "";
      secondaryBtn.hidden = true;
    }
  }
  $("#undo-toast").hidden = false;
  undoTimer = window.setTimeout(() => {
    $("#undo-toast").hidden = true;
    undoAction = null;
    undoSecondaryAction = null;
    undoTimer = null;
  }, 7000);
}
function resetBrowsing() {
  state.brands.clear(); state.vertical = state.garment = state.gearType = state.size = "all";
  state.searchQuery = ""; state.searchTerms = []; state.newOnly = state.watchedOnly = state.dropsOnly = false;
  localStorage.setItem(NEW_ONLY_PREF, "0"); localStorage.setItem(WATCHED_ONLY_PREF, "0"); localStorage.setItem(DROPS_ONLY_PREF, "0");
  $("#deal-search").value = ""; $("#clear-search").hidden = true;
  setSort("score"); refreshOfferViews();
}
function setupBrowsing() {
  const dialog = $("#preferences");
  $("#open-preferences").addEventListener("click", () => dialog.showModal());
  $("#close-preferences").addEventListener("click", () => dialog.close());
  $("#source-search").addEventListener("input", renderSources);
  $("#reset-filters").addEventListener("click", resetBrowsing);
  $("#show-more").addEventListener("click", () => {
    const oldCount = $("#grid").querySelectorAll(".card").length;
    state.visibleLimit += 60; refreshOfferViews();
    $("#grid").querySelectorAll(".card-main")[oldCount]?.focus({preventScroll:true});
  });
  $("#lulu-quick").addEventListener("click", () => {
    resetBrowsing(); state.brands.add("Lululemon"); state.vertical = "apparel";
    refreshOfferViews();
  });
  $("#exclude-form").addEventListener("submit", event => {
    event.preventDefault();
    const input = $("#exclude-phrase"); const phrase = pref.words(input.value);
    if (!phrase) { input.setCustomValidity("Enter a word or phrase."); input.reportValidity(); return; }
    if (state.hiddenPhrases.has(phrase)) return;
    state.hiddenPhrases.add(phrase); saveSet(PHRASES_PREF, state.hiddenPhrases); input.value = "";
    refreshPersonalization();
    dialog.close();
    showUndo(`Hidden phrase: ${phrase}`, () => {
      state.hiddenPhrases.delete(phrase); saveSet(PHRASES_PREF, state.hiddenPhrases); refreshPersonalization();
    });
  });
  $("#exclude-phrase").addEventListener("input", event => event.target.setCustomValidity(""));
  $("#undo-action").addEventListener("click", () => {
    if (undoTimer) { clearTimeout(undoTimer); undoTimer = null; }
    const action = undoAction; undoAction = null; undoSecondaryAction = null; $("#undo-toast").hidden = true; action?.();
  });
  document.getElementById("undo-store-action")?.addEventListener("click", () => {
    if (undoTimer) { clearTimeout(undoTimer); undoTimer = null; }
    const action = undoSecondaryAction; undoSecondaryAction = null; action?.();
  });
  $("#dismiss-undo").addEventListener("click", () => {
    if (undoTimer) { clearTimeout(undoTimer); undoTimer = null; }
    $("#undo-toast").hidden = true; undoAction = null; undoSecondaryAction = null;
  });
  const managerURL = safeHttp(CFG.SOURCE_MANAGER_URL) || "http://100.70.109.113:8087/manage-sources";
  document.querySelectorAll(".add-source").forEach(link => { link.href = managerURL; });
}
function renderBrowsingContext() {
  const values = [state.searchQuery ? `“${state.searchQuery}”` : "", [...state.brands].join(", "),
    state.vertical !== "all" ? (VERTICAL_LABELS[state.vertical] || (state.vertical === "on12" ? "Size 12 Board" : state.vertical === "hunts" ? "Hunts" : state.vertical === "kickstarter" ? "Kickstarter" : "MacBook 128 GB")) : "",
    state.garment !== "all" ? labelForGarment(state.garment) : "",
    state.gearType !== "all" ? labelForGear(state.gearType) : "",
    state.size !== "all" ? SIZE_LABELS[state.size] : "", state.dropsOnly ? "Drops & Lows" : "", state.newOnly ? "New" : "", state.watchedOnly ? "Watched" : ""].filter(Boolean);
  $("#active-filters").textContent = values.length ? values.join(" · ") : "In stock, in your sizes. Hide a product to skip every color.";
  $("#filter-summary").textContent = values.length ? `(${values.length} active)` : "";
  $("#reset-filters").hidden = !values.length;
  const lulu = state.brands.size === 1 && state.brands.has("Lululemon");
  $("#lulu-quick").setAttribute("aria-pressed", String(lulu));
  $("#lulu-sizes").hidden = !lulu;
  if (lulu) {
    const deals = configuredDeals().filter(d => d.brand === "Lululemon" && passesSearch(d) && passesItemFilters(d));
    const entries = [["all", "All my sizes", deals.length], ["medium", "Medium", deals.filter(d => d.size_bucket === "medium").length],
      ["34x32", "Pants · 34×32", deals.filter(d => d.size_bucket === "34x32").length],
      ["short_34", "Shorts · 34", deals.filter(d => d.size_bucket === "short_34").length],
      ["shoe_12", "Shoes · 12", deals.filter(d => d.size_bucket === "shoe_12").length]];
    buildFilterChips($("#lulu-sizes"), entries, state.size, value => {
      state.size = value; state.garment = state.gearType = "all"; state.vertical = "apparel"; refreshOfferViews();
    });
  }
}
