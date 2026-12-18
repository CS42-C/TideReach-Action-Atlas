// Incidents & alerts, Analytics and About views.
import { filterActions, filterIncidents, filterAlerts, actionMetrics, fmt, esc, daysBetween, parseDate, filterState, siteMatches } from "./data.js";
import { groupedBars, lineChart, hBars, heatmap, legend, seqColor, seqInk } from "./charts.js";
import { statusPill, levelPill, sevPill } from "./drawer.js";
import { BASIN_COLORS } from "./globe.js";

const LEVEL_BY_CELL = {
  "1-1": "L1", "1-2": "L1", "1-3": "L2", "1-4": "L3", "2-2": "L2", "2-3": "L2", "2-4": "L3", "3-3": "L3", "3-4": "L4", "4-4": "L4",
};
const SEV = ["", "Minor", "Moderate", "Serious", "Major"];
const RESULT_COLORS = { Applicable: "#e76624", "Not applicable": "#8a96a3", Pending: "#fbb315" };
const viewState = { cell: null, category: "all", incLimit: 60 };

function card(title, hint, body, { id, span, table } = {}) {
  return `<div class="card ${span ? "span-2" : ""}">
    <div class="card-head"><div><h4>${title}</h4>${hint ? `<div class="hint">${hint}</div>` : ""}</div>
    ${table ? `<button class="btn btn-ghost table-toggle" data-table="${id}">Table</button>` : ""}</div>
    ${body}
    ${table ? `<div class="table-wrap" id="tbl-${id}" hidden>${table}</div>` : ""}</div>`;
}

function bindTables(host) {
  host.querySelectorAll("[data-table]").forEach((b) => b.addEventListener("click", () => {
    const t = host.querySelector(`#tbl-${b.dataset.table}`);
    t.hidden = !t.hidden;
    b.classList.toggle("is-on", !t.hidden);
  }));
}

function simpleTable(headers, rows) {
  return `<table class="tbl"><thead><tr>${headers.map((h) => `<th>${h}</th>`).join("")}</tr></thead><tbody>
    ${rows.map((r) => `<tr>${r.map((c) => `<td class="num">${c}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
}

// ====================================================================== incidents & alerts
export function renderIncidentsView(host, db, app) {
  const incs = filterIncidents(db).filter((i) => db.siteById.get(i.site_id).site_type === "FPSO");
  const ids = new Set(incs.map((i) => i.incident_id));
  const invs = db.investigations.filter((v) => ids.has(v.incident_id));
  const incActs = db.actions.filter((a) => a.source === "Incident" && ids.has(a.source_ref));
  const alerts = filterAlerts(db);
  const alertIds = new Set(alerts.map((a) => a.alert_id));
  const rec = db.recipients.filter((r) => alertIds.has(r.alert_id));
  const alertActs = db.actions.filter((a) => a.source === "Flash alert" && alertIds.has(a.source_ref));
  const openInc = incActs.filter((a) => a.status === "On track" || a.status === "Overdue").length;
  const cnt = (arr, f) => arr.filter(f).length;

  // matrix
  const cells = {};
  for (const i of incs) { const k = `${i.actual_severity}-${i.potential_severity}`; cells[k] = (cells[k] || 0) + 1; }
  const maxCell = Math.max(1, ...Object.values(cells));
  let matrix = `<div class="matrix"><div class="hdr">Actual ↓ / Potential →</div>${[1, 2, 3, 4].map((p) => `<div class="hdr">P${p}<br>${SEV[p]}</div>`).join("")}`;
  for (const a of [4, 3, 2, 1]) {
    matrix += `<div class="hdr">A${a}<br>${SEV[a]}</div>`;
    for (const p of [1, 2, 3, 4]) {
      const k = `${a}-${p}`;
      if (p < a) { matrix += `<div class="cell na" title="Potential can never be lower than actual"></div>`; continue; }
      const v = cells[k] || 0;
      matrix += `<div class="cell ${viewState.cell === k ? "is-sel" : ""}" data-cell="${k}" style="background:${seqColor(v, maxCell)};color:${v ? seqInk(v, maxCell) : "var(--text-muted)"}">
        ${levelPill(LEVEL_BY_CELL[k])}<b class="num">${v}</b></div>`;
    }
  }
  matrix += `</div><div class="hint" style="margin:10px 0 0">L1 supervisor review · L2 site investigation team · L3 basin-led root cause analysis · L4 Group HSE-led, independent lead. Click a cell to filter the list.</div>`;

  // investigation performance
  const lv = ["L1", "L2", "L3", "L4"].map((l) => {
    const done = invs.filter((v) => v.level === l && v.completed_on);
    return {
      label: l, value: done.length ? done.reduce((s, v) => s + daysBetween(v.started_on, v.completed_on), 0) / done.length : 0,
      open: invs.filter((v) => v.level === l && !v.completed_on).length, n: invs.filter((v) => v.level === l).length,
    };
  });
  const rcMap = new Map();
  for (const v of invs) if (v.root_cause) rcMap.set(v.root_cause, (rcMap.get(v.root_cause) || 0) + 1);
  const rcs = [...rcMap].sort((a, b) => b[1] - a[1]).map(([label, value]) => ({ label, value, color: "#338ced" }));

  // incident list
  let list = incs.slice();
  if (viewState.cell) { const [a, p] = viewState.cell.split("-").map(Number); list = list.filter((i) => i.actual_severity === a && i.potential_severity === p); }
  if (viewState.category !== "all") list = list.filter((i) => i.category === viewState.category);
  list.sort((a, b) => b.occurred_on.localeCompare(a.occurred_on));
  const categories = [...new Set(incs.map((i) => i.category))].sort();

  // alerts by scope
  const scopes = ["Equipment model", "Equipment class", "Practice"];
  const scopeItems = scopes.map((s) => {
    const r = rec.filter((x) => db.alertById.get(x.alert_id).scope === s);
    const segs = ["Applicable", "Not applicable", "Pending"].map((k) => ({ name: k, value: cnt(r, (x) => x.result === k), color: RESULT_COLORS[k] }));
    return { label: s, value: r.length, segments: segs, n: alerts.filter((a) => a.scope === s).length };
  });
  const assessed = rec.filter((r) => r.assessed_on);
  const avgAssess = assessed.length ? assessed.reduce((s, r) => s + daysBetween(db.alertById.get(r.alert_id).issued_on, r.assessed_on), 0) / assessed.length : null;
  const lateAssess = assessed.filter((r) => daysBetween(r.due_on, r.assessed_on) > 0).length;

  const step = (k, n, l) => `<div class="lc-step"><div class="k">${k}</div><div class="n num">${n}</div><div class="l">${l}</div></div>`;
  host.innerHTML = `
    <div class="grid" style="margin-top:2px">
      ${card("From incident to prevention", "How the selected incidents moved through classification, investigation, corrective actions and flash alerts to other installations.",
        `<div class="lifecycle">
          ${step("Incidents", fmt.int(incs.length), `${cnt(incs, (i) => i.potential_severity > i.actual_severity)} with potential above actual`)}
          ${step("Classified", `${cnt(incs, (i) => i.investigation_level === "L3" || i.investigation_level === "L4")}`, "at L3 or L4 (formal root cause analysis)")}
          ${step("Investigated", fmt.int(cnt(invs, (v) => v.completed_on)), `${cnt(invs, (v) => !v.completed_on)} investigations still open`)}
          ${step("Corrective actions", fmt.int(incActs.length), `${openInc} open on the origin sites`)}
          ${step("Flash alerts", fmt.int(alerts.length), `sent to ${fmt.int(rec.length)} installations`)}
          ${step("Applicability", `${cnt(rec, (r) => r.result === "Applicable")}`, `applicable · ${cnt(rec, (r) => r.result === "Pending")} pending · ${fmt.int(alertActs.length)} preventive actions`)}
        </div>`)}
    </div>
    <div class="grid cols-2" style="margin-top:14px">
      ${card("Classification matrix", "Each incident is scored on actual and potential severity (1 to 4). The cell sets the investigation path.", matrix)}
      ${card("Investigation performance", "Average days from start to completion, by investigation level.",
        `<div class="chart" id="ch-inv"></div><div class="hint" style="margin-top:12px">Root causes of completed investigations</div><div class="chart" id="ch-rc"></div>`)}
    </div>
    <div class="grid cols-2" style="margin-top:14px">
      ${card("Flash alert applicability", `Checks per receiving installation, by alert scope. Average ${fmt.dec(avgAssess, 0)} days to assess; ${lateAssess} checks closed after the 30 day due date.`,
        `${legend(Object.entries(RESULT_COLORS).map(([name, color]) => ({ name, color })))}<div class="chart" id="ch-scope"></div>`)}
      ${card("Why alerts reach fewer sites than the fleet", "Alerts scoped to an equipment model only go to vessels carrying that model. Average recipients per alert:",
        `<div class="chart" id="ch-reach"></div>`)}
    </div>
    <div class="grid" style="margin-top:14px">
      ${card(`Incidents <span class="meta" style="font-weight:400">· ${list.length} shown</span>`, "",
        `<div style="display:flex;gap:8px;margin-bottom:10px;flex-wrap:wrap">
          <select class="btn" id="inc-cat"><option value="all">All categories</option>${categories.map((c) => `<option ${viewState.category === c ? "selected" : ""}>${esc(c)}</option>`).join("")}</select>
          ${viewState.cell ? `<button class="btn is-on" id="inc-cell">Cell A${viewState.cell.split("-")[0]} / P${viewState.cell.split("-")[1]} ×</button>` : ""}
        </div>
        <div class="table-wrap"><table class="tbl"><thead><tr><th>Date</th><th>Incident</th><th>Installation</th><th>Category</th><th>Severity</th><th>Level</th><th>Status</th><th>Alert</th></tr></thead><tbody>
        ${list.slice(0, viewState.incLimit).map((i) => {
          const al = db.alertByIncident.get(i.incident_id);
          return `<tr class="click" data-incident="${i.incident_id}"><td class="num">${fmt.date(i.occurred_on)}</td><td><div class="clip">${esc(i.title)}</div><div class="mono">${i.incident_id}</div></td>
          <td>${esc(db.siteById.get(i.site_id).name)}</td><td>${esc(i.category)}</td><td>${sevPill(i.actual_severity, i.potential_severity)}</td><td>${levelPill(i.investigation_level)}</td>
          <td>${esc(i.status)}</td><td class="mono">${al ? al.alert_id : ""}</td></tr>`;
        }).join("")}</tbody></table></div>
        ${list.length > viewState.incLimit ? `<button class="btn" id="inc-more" style="margin-top:10px">Show more</button>` : ""}`)}
      ${card("Flash alerts", "Click an alert to see each installation's applicability check, or show it on the globe.",
        `<div class="table-wrap"><table class="tbl"><thead><tr><th>Issued</th><th>Alert</th><th>Origin</th><th>Scope</th><th>Sent to</th><th>Applicable</th><th>Not applicable</th><th>Pending</th></tr></thead><tbody>
        ${alerts.slice().sort((a, b) => b.issued_on.localeCompare(a.issued_on)).map((al) => {
          const r = db.recipientsByAlert.get(al.alert_id) || [];
          return `<tr class="click" data-alert="${al.alert_id}"><td class="num">${fmt.date(al.issued_on)}</td>
          <td><div class="clip">${esc(al.title.replace("Flash: ", ""))}</div><div class="mono">${al.alert_id}${al.model ? " · " + esc(al.model) : ""}</div></td>
          <td>${esc(db.siteById.get(db.incidentById.get(al.incident_id).site_id).name)}</td><td>${esc(al.scope)}</td>
          <td class="num">${r.length}</td><td class="num">${cnt(r, (x) => x.result === "Applicable")}</td><td class="num">${cnt(r, (x) => x.result === "Not applicable")}</td>
          <td class="num">${cnt(r, (x) => x.result === "Pending") || ""}</td></tr>`;
        }).join("")}</tbody></table></div>`)}
    </div>`;

  hBars(host.querySelector("#ch-inv"), {
    items: lv.map((l) => ({ ...l, color: "#338ced" })), labelW: 60, valueFmt: (v) => `${fmt.dec(v, 0)} d`,
    tipHtml: (it) => `<b>${it.label}</b><br>${it.n} investigations · ${it.open} open<br>Average ${fmt.dec(it.value, 0)} days`,
  });
  hBars(host.querySelector("#ch-rc"), { items: rcs, labelW: 170 });
  hBars(host.querySelector("#ch-scope"), {
    items: scopeItems, labelW: 130,
    tipHtml: (it) => `<b>${it.label}</b><br>${it.n} alerts · ${it.value} checks<br>${it.segments.map((s) => `<span class="k"><i class="sw" style="background:${s.color}"></i> ${s.name}</span> <b>${s.value}</b>`).join("<br>")}`,
  });
  hBars(host.querySelector("#ch-reach"), {
    items: scopeItems.map((s) => ({ label: s.label, value: s.n ? s.value / s.n : 0, color: "#338ced" })), labelW: 130,
    valueFmt: (v) => fmt.dec(v, 1),
    tipHtml: (it) => `<b>${it.label}</b><br>${fmt.dec(it.value, 1)} installations per alert, out of 13 possible`,
  });

  host.querySelectorAll("[data-cell]").forEach((n) => n.addEventListener("click", () => {
    viewState.cell = viewState.cell === n.dataset.cell ? null : n.dataset.cell;
    renderIncidentsView(host, db, app);
  }));
  host.querySelector("#inc-cell")?.addEventListener("click", () => { viewState.cell = null; renderIncidentsView(host, db, app); });
  host.querySelector("#inc-cat").addEventListener("change", (e) => { viewState.category = e.target.value; renderIncidentsView(host, db, app); });
  host.querySelector("#inc-more")?.addEventListener("click", () => { viewState.incLimit += 100; renderIncidentsView(host, db, app); });
  host.querySelectorAll("[data-incident]").forEach((n) => n.addEventListener("click", () => app.openIncident(n.dataset.incident)));
  host.querySelectorAll("[data-alert]").forEach((n) => n.addEventListener("click", () => app.openAlert(n.dataset.alert)));
}

// ====================================================================== analytics
function months(db) {
  const out = [];
  const d = parseDate(db.meta.start);
  const end = parseDate(db.asof);
  while (d <= end) { out.push(d.toISOString().slice(0, 7)); d.setUTCMonth(d.getUTCMonth() + 1); }
  return out;
}
const monthEnd = (ym) => { const d = parseDate(ym + "-01"); d.setUTCMonth(d.getUTCMonth() + 1); d.setUTCDate(0); return d.toISOString().slice(0, 10); };

export function renderAnalyticsView(host, db, app) {
  const acts = filterActions(db);
  // Backlog charts ignore the status and period filters: they show the state at each month end
  const histActs = filterActions(db, {}, { ...filterState, status: "all", period: "all" });
  const ms = months(db);
  const created = ms.map((m) => acts.filter((a) => a.created_on.startsWith(m)).length);
  const closed = ms.map((m) => acts.filter((a) => a.status === "Closed" && a.closed_on.startsWith(m)).length);
  const openAt = [], overdueAt = [];
  for (const m of ms) {
    const me = monthEnd(m) > db.asof ? db.asof : monthEnd(m);
    let o = 0, od = 0;
    for (const a of histActs) {
      if (a.created_on > me) continue;
      if (a.closed_on && a.closed_on <= me) continue;
      o++;
      if (a.due_on < me) od++;
    }
    openAt.push(o); overdueAt.push(od);
  }

  // by site
  const bySite = db.sites.filter((s) => siteMatches(db, s)).map((s) => {
    const m = actionMetrics(db, acts.filter((a) => a.site_id === s.site_id));
    return { label: s.name.replace("Tidereach Group ", ""), value: m.open, m, site: s };
  }).sort((a, b) => b.m.overdue - a.m.overdue || b.value - a.value);
  bySite.forEach((it) => { it.segments = [{ name: "On track", value: it.m.onTrack, color: "#338ced" }, { name: "Overdue", value: it.m.overdue, color: "#dc3c3d" }]; });

  // by source
  const srcMap = new Map();
  for (const a of acts) srcMap.set(a.source, (srcMap.get(a.source) || 0) + 1);
  const bySource = [...srcMap].sort((a, b) => b[1] - a[1]).map(([label, value]) => ({ label, value, color: "#338ced" }));

  // basin x discipline heatmap (open actions)
  const groups = [...db.basins.map((b) => ({ id: b.basin_id, name: b.name })), { id: null, name: "Corporate" }];
  const openActs = acts.filter((a) => a.status === "On track" || a.status === "Overdue");
  const discs = [...new Set(openActs.map((a) => a.discipline))].sort();
  const hm = groups.map((g) => discs.map((d) => openActs.filter((a) => a.discipline === d && (db.siteById.get(a.site_id).basin_id ?? null) === g.id).length));

  // avg days to close by quarter and basin
  const quarters = [];
  for (const m of ms) { const q = `${m.slice(0, 4)} Q${Math.floor((+m.slice(5, 7) - 1) / 3) + 1}`; if (!quarters.includes(q)) quarters.push(q); }
  const qOf = (d) => `${d.slice(0, 4)} Q${Math.floor((+d.slice(5, 7) - 1) / 3) + 1}`;
  const closeSeries = groups.map((g, gi) => {
    const values = quarters.map((q) => {
      const c = acts.filter((a) => a.status === "Closed" && qOf(a.closed_on) === q && (db.siteById.get(a.site_id).basin_id ?? null) === g.id);
      return c.length >= 5 ? c.reduce((s, a) => s + daysBetween(a.created_on, a.closed_on), 0) / c.length : null;
    });
    return { name: g.name, color: g.id ? BASIN_COLORS[g.id] : "#c6d2de", values };
  }).filter((s) => s.values.some((v) => v != null));

  host.innerHTML = `
    <div class="grid cols-2" style="margin-top:2px">
      ${card("Actions created and closed per month", "Selection follows the filters above.",
        `${legend([{ name: "Created", color: "#338ced" }, { name: "Closed", color: "#e76624" }])}<div class="chart" id="ch-flow"></div>`,
        { id: "flow", span: true, table: simpleTable(["Month", "Created", "Closed"], ms.map((m, i) => [fmt.month(m), created[i], closed[i]])) })}
      ${card("Open and overdue actions at month end", "Backlog over time, using current due dates. Tracking starts in January 2024, so the backlog builds up over the first months. Ignores the status and period filters.",
        `<div class="chart" id="ch-backlog"></div>`,
        { id: "backlog", table: simpleTable(["Month", "Open", "Overdue"], ms.map((m, i) => [fmt.month(m), openAt[i], overdueAt[i]])) })}
      ${card("Average days to close, by quarter", "Quarters with fewer than five closures are left out. Tracking starts in January 2024, so the first quarters only contain quick closures and read low.",
        `<div class="chart" id="ch-close"></div>`,
        { id: "close", table: simpleTable(["Quarter", ...closeSeries.map((s) => s.name)], quarters.map((q, i) => [q, ...closeSeries.map((s) => (s.values[i] == null ? "–" : fmt.dec(s.values[i], 0)))])) })}
      ${card("Open actions by site", "On track and overdue. Click a site to open it on the atlas.",
        `${legend([{ name: "On track", color: "#338ced" }, { name: "Overdue", color: "#dc3c3d" }])}<div class="chart" id="ch-site"></div>`)}
      ${card("Actions by source", "Where actions come from, in the current selection.", `<div class="chart" id="ch-source"></div>`)}
      ${card("Open actions by basin and discipline", "Darker cells are lower counts.", `<div class="chart" id="ch-heat"></div>`, { span: true })}
    </div>`;

  const every = Math.ceil(ms.length / 12);
  groupedBars(host.querySelector("#ch-flow"), {
    categories: ms, series: [{ name: "Created", color: "#338ced", values: created }, { name: "Closed", color: "#e76624", values: closed }],
    labelEvery: every, xFmt: fmt.month, tipTitle: fmt.month, height: 230,
  });
  lineChart(host.querySelector("#ch-backlog"), {
    categories: ms, series: [{ name: "Open", color: "#338ced", values: openAt }, { name: "Overdue", color: "#dc3c3d", values: overdueAt }],
    labelEvery: Math.ceil(ms.length / 6), xFmt: fmt.month, tipTitle: fmt.month, height: 230,
  });
  lineChart(host.querySelector("#ch-close"), {
    categories: quarters, series: closeSeries, labelEvery: 2, height: 230, valueFmt: (v) => `${fmt.dec(v, 0)} days`,
  });
  hBars(host.querySelector("#ch-site"), {
    items: bySite, labelW: 150, rowH: 22,
    tipHtml: (it) => `<b>${esc(it.label)}</b><br>Open <b>${it.m.open}</b> · overdue <b>${it.m.overdue}</b><br>Avg ${fmt.dec(it.m.avgClose, 0)} days to close`,
    onClick: (it) => app.openSite(it.site.site_id),
  });
  hBars(host.querySelector("#ch-source"), { items: bySource, labelW: 170 });
  heatmap(host.querySelector("#ch-heat"), {
    rows: groups.map((g) => g.name), cols: discs, values: hm, labelW: 120,
    tipHtml: (r, c, v) => `<b>${esc(r)}</b> · ${esc(c)}<br>${v} open actions`,
  });
  bindTables(host);
}

// ====================================================================== about
export function renderAboutView(host, db) {
  const nInc = db.incidents.length, nAct = db.actions.length, nAl = db.alerts.length;
  host.innerHTML = `<div class="about">
    <h2>About the Action Atlas</h2>
    <p>The Action Atlas follows safety and compliance actions across a fictional FPSO operator, Tidereach Offshore, from the globe down to a single piece of equipment. It brings together two things that usually live in separate tools: the incident and flash alert workflow, and the action tracker that follows every resulting action to closure.</p>
    <h3>The process it models</h3>
    <ol>
      <li><b>Incident.</b> Logged on the installation where it happened, linked to the area and, where relevant, the equipment involved.</li>
      <li><b>Classification.</b> Scored on actual severity and on potential severity, each from 1 (minor) to 4 (major). Potential can never be lower than actual. A dropped rigging bucket can be actual 1 and potential 4.</li>
      <li><b>Investigation path.</b> The pair of scores sets the level, from a supervisor review on board (L1) to a root cause analysis led by Group HSE with an independent lead (L4).</li>
      <li><b>Corrective actions.</b> Created on the origin installation once the investigation is complete. L3 and L4 incidents also get an immediate containment action.</li>
      <li><b>Flash alert.</b> Every incident with potential 3 or 4 is reviewed for an alert. An alert goes only to installations that carry the same equipment model, the same equipment class, or (for a practice) the whole fleet, across basins.</li>
      <li><b>Applicability check.</b> Each receiving installation has 30 days to confirm whether the risk exists on board. Applicable checks open preventive actions; non-applicable checks are closed with a justification.</li>
    </ol>
    <h3>The company</h3>
    <p>${db.sites.filter((s) => s.site_type === "FPSO").length} FPSOs in three basins (Americas South, Atlantic, Asia Pacific), four Global Business Services centres (Kraków, Bogotá, Kuala Lumpur, Cape Town) and headquarters in Oslo. All FPSOs share one standard topside layout; equipment models vary by vessel, which is what drives alert distribution. Offices carry their own actions from internal audits, control testing, management reviews and external audits.</p>
    <h3>Data</h3>
    <p>All data is synthetic, generated by <code>data/generate.py</code> with a fixed seed: ${fmt.int(nInc)} incidents, ${fmt.int(nAl)} flash alerts, ${fmt.int(db.recipients.length)} applicability checks and ${fmt.int(nAct)} actions between ${fmt.date(db.meta.start)} and ${fmt.date(db.asof)}. Company, vessels, people and equipment manufacturers are invented. The relational model is in <code>data/schema.sql</code> and the same data ships as a SQLite database and CSV files.</p>
    <h3>How to read it</h3>
    <ul>
      <li>Colour on the globe and on each site shows action health: red for several overdue actions, orange for some overdue, blue for open and on track, grey for nothing open.</li>
      <li>Pin height on the globe grows with the number of open actions.</li>
      <li>The filters apply to every view. Period filters on creation date for actions and occurrence date for incidents.</li>
    </ul>
  </div>`;
}
