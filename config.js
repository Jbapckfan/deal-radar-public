// Runtime config. Production and local dashboards use their sibling feed; this
// falls back to ./deals.json. A directly opened dashboard reads the public feed.
// Override DEALS_URL at deploy time (or via a
// generated config.js) without rebuilding the app.
window.DEAL_RADAR_CONFIG = {
  DEALS_URL: window.location.protocol === "file:"
    ? "https://raw.githubusercontent.com/Jbapckfan/deal-radar-public/main/deals.json" : "./deals.json",
  KICKSTARTER_URL: window.location.protocol === "file:"
    ? "https://raw.githubusercontent.com/Jbapckfan/deal-radar-public/main/kickstarter.json" : "./kickstarter.json",
  SOURCE_MANAGER_URL: "http://100.70.109.113:8087/manage-sources",
  NTFY_TOPIC: "james-deals",
  NTFY_BASE: "https://ntfy.sh",
};
