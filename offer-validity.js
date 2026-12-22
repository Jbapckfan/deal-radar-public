/* Pure price-evidence functions plus an injected view clock; no network/storage. */
(function (root) {
  'use strict';
  const absoluteISO = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d+))?)?(Z|[+-]\d{2}:\d{2})$/;
  const messages = {
    current: 'Available at last check · store stock unverified',
    expired: 'Stale price information — check retailer',
    stale: 'Stale price information — check retailer',
    unknown: 'Price information unverified — check retailer',
    unavailable: 'Unavailable at last check',
    noFeed: 'No feed loaded',
  };

  function parseAbsoluteInstant(raw) {
    if (typeof raw !== 'string') return null;
    const match = absoluteISO.exec(raw);
    if (!match || match[0].length !== raw.length) return null;
    const [year, month, day, hour, minute] = match.slice(1, 6).map(Number);
    const second = Number(match[6] || 0);
    const fraction = match[7] ? Number('0.' + match[7]) : 0;
    const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
    const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
    if (year < 1 || month < 1 || month > 12 || day < 1 || day > days[month - 1] ||
        hour > 23 || minute > 59 || second > 59) return null;
    const zone = match[8];
    const zoneHour = zone === 'Z' ? 0 : Number(zone.slice(1, 3));
    const zoneMinute = zone === 'Z' ? 0 : Number(zone.slice(4, 6));
    if (zoneHour > 23 || zoneMinute > 59) return null;
    const offset = (zoneHour * 60 + zoneMinute) * (zone[0] === '-' ? -1 : 1);
    // Proleptic Gregorian civil days, avoiding Date.parse's calendar rollover
    // and Date.UTC's special handling of years 0..99.
    const adjustedYear = year - (month <= 2 ? 1 : 0);
    const era = Math.floor(adjustedYear / 400);
    const yoe = adjustedYear - era * 400;
    const doy = Math.floor((153 * (month + (month > 2 ? -3 : 9)) + 2) / 5) + day - 1;
    const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
    const epochDays = era * 146097 + doe - 719468;
    return (epochDays * 86400 + hour * 3600 + minute * 60 + second - offset * 60) * 1000 + fraction * 1000;
  }

  function decision(state, deal) {
    return {state, isActive: state === 'current',
      message: state === 'current' && deal?.stock_verified === true ? 'Stock rechecked' : messages[state]};
  }

  function classifyOffer(deal, feed, nowMs) {
    if (feed == null) return decision('noFeed', deal);
    if (deal?.in_stock === false || deal?.stock_verified === false) return decision('unavailable', deal);
    if (!deal || typeof deal !== 'object' || !Number.isFinite(nowMs)) return decision('unknown', deal);
    const expiry = deal.valid_until == null ? null : parseAbsoluteInstant(deal.valid_until);
    if (deal.valid_until != null && expiry === null) return decision('unknown', deal);
    if (expiry !== null && expiry <= nowMs) return decision('expired', deal);
    const ttl = feed.stale_after_minutes;
    const generated = parseAbsoluteInstant(feed.generated_at), checked = parseAbsoluteInstant(deal.checked_at);
    if (typeof ttl !== 'number' || !Number.isFinite(ttl) || ttl <= 0 ||
        generated === null || checked === null || generated > nowMs || checked > nowMs || deal.in_stock !== true)
      return decision('unknown', deal);
    if (nowMs - generated > ttl * 60000 || nowMs - checked > ttl * 60000) return decision('stale', deal);
    return decision('current', deal);
  }

  function nextBoundary(feed, nowMs) {
    if (!Array.isArray(feed?.deals) || !Number.isFinite(nowMs)) return null;
    let next = null;
    for (const deal of feed.deals) {
      if (!classifyOffer(deal, feed, nowMs).isActive) continue;
      const ttl = feed.stale_after_minutes * 60000;
      // Age == TTL is still fresh; first millisecond beyond it is stale.
      const boundaries = [parseAbsoluteInstant(deal.checked_at) + ttl + 1,
        parseAbsoluteInstant(feed.generated_at) + ttl + 1];
      if (deal.valid_until != null) boundaries.push(parseAbsoluteInstant(deal.valid_until));
      for (const value of boundaries) {
        if (Number.isFinite(value) && value > nowMs && (next === null || value < next)) next = value;
      }
    }
    return next;
  }
  // View-scoped clock with injected scheduling; it never fetches or writes data.
  function createOfferClock({getFeed, now, setTimer, clearTimer, isVisible, onTick}) {
    let running = false, timer = null;
    function cancel() { if (timer !== null) { clearTimer(timer); timer = null; } }
    function refresh() {
      cancel();
      if (!running || !isVisible()) return;
      const at = now();
      onTick(at);
      if (!running || !isVisible() || !Number.isFinite(at)) return;
      const boundary = nextBoundary(getFeed(), at);
      const delay = boundary === null ? 60000 : Math.min(60000, Math.max(0, boundary - at));
      timer = setTimer(refresh, delay);
    }
    return {start() { running = true; refresh(); }, refresh,
      stop() { running = false; cancel(); }};
  }
  const api = {parseAbsoluteInstant, classifyOffer, nextBoundary, createOfferClock};
  if (typeof module !== 'undefined') module.exports = api;
  else root.OfferValidity = api;
})(typeof window === 'undefined' ? globalThis : window);
