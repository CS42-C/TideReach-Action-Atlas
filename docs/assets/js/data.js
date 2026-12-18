// Data layer: loads the compact export, rebuilds objects and indexes, and computes metrics.

const DAY = 86400000;

function expand(block) {
  const { cols, rows } = block;
  return rows.map((r) => {
    const o = {};
    for (let i = 0; i < cols.length; i++) o[cols[i]] = r[i];
    return o;
  });
}

function groupBy(arr, key) {
  const m = new Map();
  for (const x of arr) {
    const k = typeof key === "function" ? key(x) : x[key];
    if (!m.has(k)) m.set(k, []);
    m.get(k).push(x);
  }
  return m;
}

export const parseDate = (s) => (s ? new Date(s + "T00:00:00Z") : null);
export const daysBetween = (a, b) => Math.round((parseDate(b) - parseDate(a)) / DAY);

export async function loadData(url) {
  const raw = await (await fetch(url)).json();
  const db = {
    meta: raw.meta,
    asof: raw.meta.asof,
    basins: raw.basins,
    sites: raw.sites,
    areas: expand(raw.areas),
    classes: raw.classes,
    equipment: expand(raw.equipment),
    people: raw.people,
    incidents: expand(raw.incidents),
    investigations: expand(raw.investigations),
    alerts: expand(raw.alerts),
    recipients: expand(raw.recipients),
    actions: expand(raw.actions),
  };
  db.siteById = new Map(db.sites.map((s) => [s.site_id, s]));
  db.basinById = new Map(db.basins.map((b) => [b.basin_id, b]));
  db.areaById = new Map(db.areas.map((a) => [a.area_id, a]));
  db.areasBySite = groupBy(db.areas, "site_id");
  db.equipById = new Map(db.equipment.map((e) => [e.equipment_id, e]));
  db.equipBySite = groupBy(db.equipment, "site_id");
  db.equipByArea = groupBy(db.equipment, "area_id");
  db.incidentById = new Map(db.incidents.map((i) => [i.incident_id, i]));
  db.invByIncident = new Map(db.investigations.map((i) => [i.incident_id, i]));
  db.alertById = new Map(db.alerts.map((a) => [a.alert_id, a]));
  db.alertByIncident = new Map(db.alerts.map((a) => [a.incident_id, a]));
  db.recipientsByAlert = groupBy(db.recipients, "alert_id");
  db.recipientsBySite = groupBy(db.recipients, "site_id");
  db.actionsBySource = groupBy(db.actions.filter((a) => a.source_ref), "source_ref");
  db.disciplines = [...new Set(db.actions.map((a) => a.discipline))].sort();
  db.sources = [...new Set(db.actions.map((a) => a.source))].sort();
  db.person = (id) => {
    const p = db.people[id];
    return p ? { name: p[0], role: p[1], department: p[2] } : { name: "Unknown", role: "", department: "" };
  };
  return db;
}

// ---------------------------------------------------------------- filters

export const filterState = {
  basin: "all",
  siteType: "all",
  source: "all",
  discipline: "all",
  status: "all",
  period: "all",
};

function inPeriod(dateStr, period, asof) {
  if (period === "all") return true;
  if (period === "last90") return daysBetween(dateStr, asof) <= 90;
  if (period === "last365") return daysBetween(dateStr, asof) <= 365;
  return dateStr.startsWith(period);
}

export function siteMatches(db, site, f = filterState) {
  if (f.basin !== "all") {
    if (f.basin === "corporate") { if (site.site_type === "FPSO") return false; }
    else if (site.basin_id !== f.basin) return false;
  }
  if (f.siteType !== "all" && site.site_type !== f.siteType) return false;
  return true;
}

export function filterActions(db, scope = {}, f = filterState) {
  const out = [];
  for (const a of db.actions) {
    if (scope.siteId && a.site_id !== scope.siteId) continue;
    if (scope.areaId && a.area_id !== scope.areaId) continue;
    if (scope.equipmentId && a.equipment_id !== scope.equipmentId) continue;
    if (scope.areaPrefix && !a.area_id.startsWith(scope.areaPrefix)) continue;
    if (!scope.ignoreSite && !siteMatches(db, db.siteById.get(a.site_id), f)) continue;
    if (f.source !== "all" && a.source !== f.source) continue;
    if (f.discipline !== "all" && a.discipline !== f.discipline) continue;
    if (!inPeriod(a.created_on, f.period, db.asof)) continue;
    if (f.status === "open" && !(a.status === "On track" || a.status === "Overdue")) continue;
    if (f.status === "overdue" && a.status !== "Overdue") continue;
    if (f.status === "closed" && a.status !== "Closed") continue;
    out.push(a);
  }
  return out;
}

export function filterIncidents(db, scope = {}, f = filterState) {
  return db.incidents.filter((i) => {
    if (scope.siteId && i.site_id !== scope.siteId) return false;
    if (scope.areaId && i.area_id !== scope.areaId) return false;
    if (scope.equipmentId && i.equipment_id !== scope.equipmentId) return false;
    if (!siteMatches(db, db.siteById.get(i.site_id), f)) return false;
    if (!inPeriod(i.occurred_on, f.period, db.asof)) return false;
    return true;
  });
}

export function filterAlerts(db, f = filterState) {
  return db.alerts.filter((al) => {
    const inc = db.incidentById.get(al.incident_id);
    if (!siteMatches(db, db.siteById.get(inc.site_id), { ...f, siteType: "all" })) return false;
    return inPeriod(al.issued_on, f.period, db.asof);
  });
}

// ---------------------------------------------------------------- metrics

export function actionMetrics(db, actions) {
  let open = 0, overdue = 0, closed = 0, cancelled = 0, postponed = 0, closeDays = 0, highOpen = 0;
  for (const a of actions) {
    if (a.status === "On track" || a.status === "Overdue") {
      open++;
      if (a.priority === "High") highOpen++;
    }
    if (a.status === "Overdue") overdue++;
    if (a.status === "Closed") { closed++; closeDays += daysBetween(a.created_on, a.closed_on); }
    if (a.status === "Cancelled") cancelled++;
    if (a.postponements > 0) postponed++;
  }
  return {
    total: actions.length, open, overdue, closed, cancelled, postponed, highOpen,
    onTrack: open - overdue,
    avgClose: closed ? closeDays / closed : null,
    overdueShare: open ? overdue / open : 0,
  };
}

// Health of a site, area or equipment from its open actions
export function health(m) {
  if (m.overdue >= 6 || (m.overdue >= 2 && m.overdueShare >= 0.5)) return "critical";
  if (m.overdue > 0) return "serious";
  if (m.open > 0) return "open";
  return "clear";
}

export const HEALTH = {
  critical: { color: "#dc3c3d", label: "Overdue actions, attention needed" },
  serious: { color: "#f18a59", label: "Some actions overdue" },
  open: { color: "#338ced", label: "Open actions, all on track" },
  clear: { color: "#5b6b7b", label: "No open actions" },
};

export const fmt = {
  int: (n) => (n == null ? "–" : Math.round(n).toLocaleString("en-GB")),
  dec: (n, d = 1) => (n == null ? "–" : n.toLocaleString("en-GB", { minimumFractionDigits: d, maximumFractionDigits: d })),
  pct: (n) => (n == null ? "–" : `${Math.round(n * 100)}%`),
  date: (s) => {
    if (!s) return "–";
    const d = parseDate(s);
    return d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" });
  },
  month: (s) => parseDate(s + "-01").toLocaleDateString("en-GB", { month: "short", year: "2-digit", timeZone: "UTC" }),
};

export function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
