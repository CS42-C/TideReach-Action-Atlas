// Tidereach Offshore · Action Atlas — application shell
import * as THREE from "three";
import { loadData, filterState, filterActions, filterIncidents, filterAlerts, actionMetrics, health, HEALTH, fmt, esc, siteMatches, daysBetween } from "./data.js";
import { Engine, makeLabel } from "./engine.js";
import { createGlobe, latLon, BASIN_COLORS } from "./globe.js";
import { createFPSO } from "./models/fpso.js";
import { createBuilding } from "./models/building.js";
import { createDrawer, statusPill, levelPill, sevPill } from "./drawer.js";
import { renderIncidentsView, renderAnalyticsView, renderAboutView } from "./views.js";
import { tip } from "./charts.js";

const $ = (s) => document.querySelector(s);
const HEALTH_INTENSITY = { critical: 0.24, serious: 0.18, open: 0.1, clear: 0 };
const RESULT_COLORS = { Applicable: "#e76624", "Not applicable": "#8a96a3", Pending: "#fbb315" };

const state = {
  view: "atlas",
  level: "fleet",          // fleet | site
  siteId: null,
  areaKey: null,
  equipKey: null,
  arcsMode: null,          // null | 'recent' | alert_id
  labels: true,
};

let db, engine, globe, drawer;
const models = {};          // FPSO, GBS, HQ site models (built once, reused for every site of the type)
const worlds = {};

// ====================================================================== boot
async function boot() {
  db = await loadData("assets/data/atlas.json");
  $("#asof").innerHTML = `Data as of <b>${fmt.date(db.asof)}</b> · synthetic`;
  engine = new Engine($("#scene"), $("#labels"));
  globe = createGlobe(db, { onLabelClick: (id) => openSite(id) });
  worlds.globe = globe;
  drawer = createDrawer(db, app);

  engine.onPick = onPick;
  engine.onHover = onHover;
  buildFilters();
  bindTabs();
  enterGlobe(false);
  refresh();
  setTimeout(() => $("#loading").classList.add("is-done"), 250);
  window.__atlas = { db, engine, state, app };
}

// ====================================================================== app API (used by drawer and views)
const app = {
  openSite: (id) => { setView("atlas"); openSite(id); },
  openArea: (siteId, key) => { setView("atlas"); openSite(siteId, key); },
  openEquip: (siteId, key) => {
    setView("atlas");
    const eq = db.equipById.get(`${siteId}:${key}`);
    openSite(siteId, eq?.area_id.split(":")[1], key);
  },
  openAction: (id) => drawer.action(id),
  openIncident: (id) => drawer.incident(id),
  openAlert: (id) => drawer.alert(id),
  showAlertOnGlobe: (id) => showAlertOnGlobe(id),
  setView: (v) => setView(v),
  refresh: () => refresh(),
};

// ====================================================================== filters
function buildFilters() {
  const opts = {
    basin: [["all", "All basins"], ...db.basins.map((b) => [b.basin_id, b.name]), ["corporate", "Corporate (HQ & GBS)"]],
    siteType: [["all", "All site types"], ["FPSO", "FPSO"], ["GBS", "GBS centre"], ["HQ", "Headquarters"]],
    source: [["all", "All sources"], ...db.sources.map((s) => [s, s])],
    discipline: [["all", "All disciplines"], ...db.disciplines.map((d) => [d, d])],
    status: [["all", "All statuses"], ["open", "Open"], ["overdue", "Overdue"], ["closed", "Closed"]],
    period: [["all", "Jan 2024 to date"], ["2026", "2026"], ["2025", "2025"], ["2024", "2024"], ["last365", "Last 365 days"], ["last90", "Last 90 days"]],
  };
  const labels = { basin: "Basin", siteType: "Site type", source: "Action source", discipline: "Discipline", status: "Status", period: "Period (created / occurred)" };
  const host = $("#filters");
  host.innerHTML = Object.entries(opts).map(([k, list]) => `
    <div class="filter"><label for="f-${k}">${labels[k]}</label>
      <select id="f-${k}" data-key="${k}">${list.map(([v, t]) => `<option value="${v}">${esc(t)}</option>`).join("")}</select></div>`).join("")
    + `<button class="btn btn-ghost" id="f-reset">Reset filters</button>`;
  host.querySelectorAll("select").forEach((s) => s.addEventListener("change", () => {
    filterState[s.dataset.key] = s.value;
    if (s.dataset.key === "basin" && state.level === "fleet" && state.view === "atlas") focusBasin(s.value);
    refresh();
  }));
  $("#f-reset").addEventListener("click", () => {
    for (const k of Object.keys(filterState)) filterState[k] = "all";
    host.querySelectorAll("select").forEach((s) => (s.value = "all"));
    refresh();
  });
}

function syncFilterControls() {
  document.querySelectorAll("#filters select").forEach((s) => (s.value = filterState[s.dataset.key]));
}

// ====================================================================== tabs & views
function bindTabs() {
  document.querySelectorAll(".tab").forEach((t) => t.addEventListener("click", () => setView(t.dataset.view)));
}
function setView(v) {
  state.view = v;
  document.querySelectorAll(".tab").forEach((t) => t.classList.toggle("is-active", t.dataset.view === v));
  document.querySelectorAll(".view").forEach((s) => s.classList.toggle("is-active", s.id === `view-${v}`));
  engine.paused = v !== "atlas";
  $("#filters").style.display = v === "about" ? "none" : "";
  $("#kpis").style.display = v === "about" ? "none" : "";
  refresh();
}

// ====================================================================== refresh
function refresh() {
  renderKPIs();
  if (state.view === "atlas") {
    if (state.level === "fleet") { updateGlobe(); renderFleetPanel(); }
    else { updateSiteTint(); renderSitePanel(); }
    renderCrumbs();
    renderSceneTools();
    renderLegend();
  } else if (state.view === "incidents") renderIncidentsView($("#view-incidents"), db, app);
  else if (state.view === "analytics") renderAnalyticsView($("#view-analytics"), db, app);
  else if (state.view === "about") renderAboutView($("#view-about"), db);
}

function renderKPIs() {
  const acts = filterActions(db);
  const m = actionMetrics(db, acts);
  const incs = filterIncidents(db);
  const underInv = incs.filter((i) => i.status === "Under investigation").length;
  const hp = incs.filter((i) => i.potential_severity > i.actual_severity).length;
  const alerts = filterAlerts(db);
  const ids = new Set(alerts.map((a) => a.alert_id));
  const rec = db.recipients.filter((r) => ids.has(r.alert_id));
  const pending = rec.filter((r) => r.result === "Pending");
  const latePending = pending.filter((r) => daysBetween(r.due_on, db.asof) > 0).length;
  const k = (label, value, sub, alert = false) => `<div class="kpi${alert ? " is-alert" : ""}"><div class="kpi-label">${label}</div><div class="kpi-value num">${value}</div><div class="kpi-sub">${sub}</div></div>`;
  $("#kpis").innerHTML = [
    k("Open actions", fmt.int(m.open), `${fmt.int(m.highOpen)} high priority`),
    k("Overdue", fmt.int(m.overdue), `${fmt.pct(m.overdueShare)} of open actions`, m.overdue > 0),
    k("Avg days to close", fmt.dec(m.avgClose, 0), `${fmt.int(m.closed)} actions closed`),
    k("Postponed", fmt.int(m.postponed), `${fmt.pct(m.total ? m.postponed / m.total : 0)} of actions, at least once`),
    k("Incidents", fmt.int(incs.length), `${underInv} under investigation`),
    k("Potential above actual", fmt.pct(incs.length ? hp / incs.length : 0), `${fmt.int(hp)} incidents could have been worse`),
    k("Flash alert checks pending", fmt.int(pending.length), `${latePending} past the 30 day due date`, latePending > 0),
  ].join("");
}

// ====================================================================== globe level
function siteStates() {
  const states = new Map();
  const bySite = new Map();
  for (const a of filterActions(db, { ignoreSite: true })) {
    if (!bySite.has(a.site_id)) bySite.set(a.site_id, []);
    bySite.get(a.site_id).push(a);
  }
  let maxOpen = 1;
  const ms = new Map();
  for (const s of db.sites) {
    const m = actionMetrics(db, bySite.get(s.site_id) || []);
    ms.set(s.site_id, m);
    maxOpen = Math.max(maxOpen, m.open);
  }
  for (const s of db.sites) {
    const m = ms.get(s.site_id);
    const h = health(m);
    const match = siteMatches(db, s);
    states.set(s.site_id, {
      color: HEALTH[h].color,
      height: 0.025 + 0.085 * Math.sqrt(m.open / maxOpen),
      text: m.open ? `${m.open} open${m.overdue ? ` · ${m.overdue} overdue` : ""}` : "",
      dim: !match,
      hidden: !match,
      m,
    });
  }
  return states;
}

function updateGlobe() {
  const st = siteStates();
  globe.setSiteStates(st);
  globe._states = st;
  if (state.arcsMode) drawArcs();
}

function drawArcs() {
  let list = [];
  const pos = (id) => db.siteById.get(id);
  if (state.arcsMode === "recent") {
    for (const al of db.alerts) {
      if (daysBetween(al.issued_on, db.asof) > 90) continue;
      const inc = db.incidentById.get(al.incident_id);
      if (!siteMatches(db, pos(inc.site_id), { ...filterState, siteType: "all" })) continue;
      (db.recipientsByAlert.get(al.alert_id) || []).forEach((r, i) =>
        list.push({ from: pos(inc.site_id), to: pos(r.site_id), color: RESULT_COLORS[r.result], delay: i * 0.07 }));
    }
  } else if (state.arcsMode) {
    const al = db.alertById.get(state.arcsMode);
    const inc = db.incidentById.get(al.incident_id);
    (db.recipientsByAlert.get(al.alert_id) || []).forEach((r, i) =>
      list.push({ from: pos(inc.site_id), to: pos(r.site_id), color: RESULT_COLORS[r.result], delay: i * 0.09 }));
  }
  globe.showArcs(list);
}

function showAlertOnGlobe(id) {
  setView("atlas");
  state.arcsMode = id;
  if (state.level !== "fleet") enterGlobe(true);
  const al = db.alertById.get(id);
  const inc = db.incidentById.get(al.incident_id);
  const s = db.siteById.get(inc.site_id);
  engine.flyTo(latLon(s.lat, s.lon, 2.6), new THREE.Vector3(), 1300, true);
  refresh();
}

function focusBasin(basinId) {
  if (basinId === "all" || basinId === "corporate") {
    if (basinId === "corporate") engine.flyTo(latLon(30, 20, 2.9), new THREE.Vector3(), 1200, true);
    return;
  }
  const c = globe.basinCentres[basinId].centre;
  engine.flyTo(c.clone().multiplyScalar(2.3), new THREE.Vector3(), 1200, true);
}

function enterGlobe(animate = true) {
  const go = () => {
    state.level = "fleet";
    state.siteId = state.areaKey = state.equipKey = null;
    engine.setWorld(globe);
    refresh();
  };
  if (!animate) return go();
  transition(go);
}

function transition(fn) {
  const f = $("#fade");
  f.classList.add("is-on");
  setTimeout(() => { fn(); setTimeout(() => f.classList.remove("is-on"), 60); }, 280);
}

// ====================================================================== site level
function modelFor(site) {
  if (models[site.site_type]) return models[site.site_type];
  let model;
  if (site.site_type === "FPSO") model = createFPSO();
  else {
    const rooms = db.areasBySite.get(site.site_id).map((a) => ({ key: a.area_key, name: a.name, floor: a.floor }));
    // Seats shown per room: a visual cue for team size, capped so rooms stay readable
    const head = {};
    for (const a of db.areasBySite.get(site.site_id)) {
      head[a.area_key] = site.site_type === "GBS" ? ({ finance: 12, proc: 8, hr: 8, it: 8, doc: 4, train: 4 }[a.area_key] ?? 6)
        : ({ exec: 4, legal: 6, audit: 6, hse: 8, eng: 8, opx: 6 }[a.area_key] ?? 4);
    }
    model = createBuilding(site.site_type, rooms, head);
  }
  models[site.site_type] = model;
  worlds[site.site_type] = siteWorld(model);
  return model;
}

const MAIN_FPSO_LABELS = new Set(["turret", "m_sep", "m_comp", "m_gas", "m_water", "m_chem", "power", "utilities", "flare", "offloading"]);

function siteWorld(model) {
  const labels = [];
  for (const [key, anchor] of model.zoneAnchors) {
    const name = model.kit.zoneGroups.get(key).userData.pick.name;
    const short = name.replace(/^Module (\d) · /, "M$1 · ");
    const el = makeLabel(`<span class="dot"></span>${esc(short)}<small></small>`, "", () => {
      openSite(state.siteId, key);
    });
    labels.push({ el, pos: anchor.clone(), key, main: model.kind !== "FPSO" || MAIN_FPSO_LABELS.has(key) });
  }
  const world = {
    scene: model.scene, pickables: model.kit.pickables, labels, camera: model.camera, model,
    hoverPick: null,
    hover(pick) { world.hoverPick = pick; updateSiteTint(); },
    update(t) {
      model.animate(t);
      for (const l of labels) {
        const sel = state.areaKey === l.key;
        const hov = world.hoverPick && (world.hoverPick.key === l.key || world.hoverPick.zone === l.key);
        l.hidden = !(sel || hov || (state.labels && l.main));
        l.el.classList.toggle("is-sel", sel);
      }
    },
  };
  for (const g of model.kit.equipGroups.values()) model.kit.pickables.push(g);
  return world;
}

function openSite(siteId, areaKey = null, equipKey = null) {
  const site = db.siteById.get(siteId);
  if (!site) return;
  const sameSite = state.level === "site" && state.siteId === siteId;
  const go = () => {
    modelFor(site);
    const world = worlds[site.site_type];
    state.level = "site";
    state.siteId = siteId;
    state.areaKey = areaKey;
    state.equipKey = equipKey;
    state.arcsMode = null;
    globe.clearArcs();
    if (!sameSite) engine.setWorld(world);
    refresh();
    if (areaKey) focusArea(areaKey, equipKey);
  };
  if (sameSite) go(); else transition(go);
}

function focusArea(key, equipKey) {
  const model = models[db.siteById.get(state.siteId).site_type];
  const g = equipKey ? model.kit.equipGroups.get(equipKey) : model.kit.zoneGroups.get(key);
  if (!g) return;
  const box = new THREE.Box3().setFromObject(g);
  const c = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3()).length();
  const dir = engine.camera.position.clone().sub(engine.controls.target).normalize();
  dir.y = Math.max(dir.y, 0.55);
  dir.normalize();
  const dist = Math.max(model.kind === "FPSO" ? 8 : 10, size * 1.9);
  engine.flyTo(c.clone().add(dir.multiplyScalar(dist)), c, 900);
}

function areaMetrics(siteId) {
  const acts = filterActions(db, { siteId, ignoreSite: true });
  const byArea = new Map(), byEquip = new Map();
  for (const a of acts) {
    const k = a.area_id.split(":")[1];
    if (!byArea.has(k)) byArea.set(k, []);
    byArea.get(k).push(a);
    if (a.equipment_id) {
      const e = a.equipment_id.split(":")[1];
      if (!byEquip.has(e)) byEquip.set(e, []);
      byEquip.get(e).push(a);
    }
  }
  const areaM = new Map(), equipM = new Map();
  for (const a of db.areasBySite.get(siteId)) areaM.set(a.area_key, actionMetrics(db, byArea.get(a.area_key) || []));
  for (const e of db.equipBySite.get(siteId) || []) equipM.set(e.equip_key, actionMetrics(db, byEquip.get(e.equip_key) || []));
  return { acts, areaM, equipM };
}

function updateSiteTint() {
  if (state.level !== "site") return;
  const site = db.siteById.get(state.siteId);
  const model = models[site.site_type];
  const world = worlds[site.site_type];
  if (!model) return;
  const { areaM } = areaMetrics(state.siteId);
  const hmap = new Map();
  for (const [k, m] of areaM) {
    const h = health(m);
    hmap.set(k, { color: h === "clear" ? null : HEALTH[h].color, intensity: HEALTH_INTENSITY[h] });
  }
  const hp = world.hoverPick;
  model.kit.applyTint({
    health: hmap,
    hoverZone: hp?.type === "zone" ? hp.key : hp?.zone,
    hoverEquip: hp?.type === "equip" ? hp.key : null,
    selZone: state.equipKey ? null : state.areaKey,
    selEquip: state.equipKey,
    healthIntensity: areaM.has("hull") ? { hull: Math.min(0.12, HEALTH_INTENSITY[health(areaM.get("hull"))]) } : {},
  });
  for (const l of world.labels) {
    const m = areaM.get(l.key);
    const h = m ? health(m) : "clear";
    l.el.querySelector(".dot").style.background = HEALTH[h].color;
    l.el.querySelector("small").textContent = m && m.open ? `${m.open} open${m.overdue ? ` · ${m.overdue} overdue` : ""}` : "";
  }
}

// ====================================================================== picking
function onPick(pick) {
  if (!pick) return;
  if (state.level === "fleet" && pick.type === "site") return openSite(pick.key);
  if (state.level === "site") {
    if (pick.type === "zone") { state.areaKey = pick.key; state.equipKey = null; focusArea(pick.key); }
    if (pick.type === "equip") { state.areaKey = pick.zone; state.equipKey = pick.key; focusArea(pick.zone, pick.key); }
    refresh();
  }
}

function onHover(pick, e) {
  if (!pick || !e) return tip.hide();
  if (pick.type === "site") {
    const s = db.siteById.get(pick.key);
    const m = globe._states?.get(pick.key)?.m;
    const where = s.site_type === "FPSO" ? `${s.sub_basin} · ${s.country}` : `${s.city_or_field}, ${s.country}`;
    tip.show(`<b>${esc(s.name)}</b><br><span class="k">${s.site_type} · ${esc(where)}</span><br>
      ${m ? `Open <b class="num">${m.open}</b> · Overdue <b class="num">${m.overdue}</b>` : ""}<br><span class="k">Click to open the ${s.site_type === "FPSO" ? "vessel" : "building"}</span>`, e);
    return;
  }
  const site = db.siteById.get(state.siteId);
  const { areaM, equipM } = areaMetrics(state.siteId);
  if (pick.type === "equip") {
    const eq = db.equipById.get(`${state.siteId}:${pick.key}`);
    const m = equipM.get(pick.key);
    tip.show(`<b>${esc(eq?.name ?? pick.key)}</b><br><span class="k">${esc(eq?.tag ?? "")} · ${esc(eq?.model ?? "")}</span><br>Open <b class="num">${m?.open ?? 0}</b> · Overdue <b class="num">${m?.overdue ?? 0}</b>`, e);
  } else {
    const area = db.areaById.get(`${state.siteId}:${pick.key}`);
    const m = areaM.get(pick.key);
    tip.show(`<b>${esc(area?.name ?? pick.key)}</b><br><span class="k">${esc(area?.department ?? "")}${site.site_type !== "FPSO" ? ` · floor ${area?.floor}` : ""}</span><br>Open <b class="num">${m?.open ?? 0}</b> · Overdue <b class="num">${m?.overdue ?? 0}</b>`, e);
  }
}

// ====================================================================== crumbs, tools, legend
function renderCrumbs() {
  const parts = [`<button data-c="fleet">Fleet</button>`];
  if (state.level === "site") {
    const s = db.siteById.get(state.siteId);
    if (s.basin_id) parts.push(`<span>›</span><button data-c="basin">${esc(db.basinById.get(s.basin_id).name)}</button>`);
    else parts.push(`<span>›</span><button data-c="basin">Corporate</button>`);
    parts.push(`<span>›</span><button data-c="site">${esc(s.name)}</button>`);
    if (state.areaKey) parts.push(`<span>›</span><button data-c="area">${esc(db.areaById.get(`${s.site_id}:${state.areaKey}`)?.name)}</button>`);
    if (state.equipKey) parts.push(`<span>›</span><button data-c="equip">${esc(db.equipById.get(`${s.site_id}:${state.equipKey}`)?.tag)}</button>`);
  }
  const host = $("#crumbs");
  host.innerHTML = parts.join("");
  host.querySelectorAll("button").forEach((b) => b.addEventListener("click", () => {
    const c = b.dataset.c;
    if (c === "fleet") { enterGlobe(true); }
    if (c === "basin") {
      const s = db.siteById.get(state.siteId);
      filterState.basin = s.basin_id || "corporate";
      syncFilterControls();
      enterGlobe(true);
      setTimeout(() => focusBasin(filterState.basin), 350);
    }
    if (c === "site") { state.areaKey = state.equipKey = null; engine.flyTo(worlds[db.siteById.get(state.siteId).site_type].camera.position, worlds[db.siteById.get(state.siteId).site_type].camera.target, 900); refresh(); }
    if (c === "area") { state.equipKey = null; focusArea(state.areaKey); refresh(); }
  }));
}

function renderSceneTools() {
  const host = $("#scene-tools");
  if (state.level === "fleet") {
    host.innerHTML = `<button class="btn ${state.arcsMode === "recent" ? "is-on" : ""}" id="t-arcs">Flash alerts · last 90 days</button>
      ${state.arcsMode && state.arcsMode !== "recent" ? `<button class="btn is-on" id="t-clear">${esc(state.arcsMode)} ×</button>` : ""}
      <button class="btn" id="t-home">Reset view</button>`;
    $("#t-arcs").onclick = () => { state.arcsMode = state.arcsMode === "recent" ? null : "recent"; if (!state.arcsMode) globe.clearArcs(); refresh(); };
    $("#t-home").onclick = () => engine.flyTo(globe.camera.position, new THREE.Vector3(), 1200, true);
    const c = $("#t-clear");
    if (c) c.onclick = () => { state.arcsMode = null; globe.clearArcs(); refresh(); };
  } else {
    const w = worlds[db.siteById.get(state.siteId).site_type];
    host.innerHTML = `<button class="btn ${state.labels ? "is-on" : ""}" id="t-labels">Labels</button>
      <button class="btn" id="t-reset">Reset view</button><button class="btn" id="t-globe">Back to globe</button>`;
    $("#t-labels").onclick = () => { state.labels = !state.labels; renderSceneTools(); };
    $("#t-reset").onclick = () => { engine.flyTo(w.camera.position, w.camera.target, 900); };
    $("#t-globe").onclick = () => enterGlobe(true);
  }
}

function renderLegend() {
  const h = (k) => `<div class="row"><span class="sw round" style="background:${HEALTH[k].color}"></span>${HEALTH[k].label}</div>`;
  let html = h("critical") + h("serious") + h("open") + h("clear");
  if (state.level === "fleet") {
    html += `<div class="row" style="margin-top:4px;color:var(--text-muted)">⬡ FPSO · ■ GBS · ◆ HQ · pin height = open actions</div>`;
    if (state.arcsMode) html += `<div class="row" style="margin-top:4px">${Object.entries(RESULT_COLORS).map(([k, c]) => `<span class="sw" style="background:${c}"></span>${k}`).join(" &nbsp;")}</div>`;
  } else {
    html += `<div class="row" style="margin-top:4px;color:var(--text-muted)">Click an area or a piece of equipment</div>`;
  }
  $("#legend").innerHTML = html;
}

// ====================================================================== panels
const miniKpis = (m) => `<div class="mini-kpis">
  <div class="mini-kpi"><b class="num">${fmt.int(m.open)}</b><span>Open</span></div>
  <div class="mini-kpi ${m.overdue ? "is-alert" : ""}"><b class="num">${fmt.int(m.overdue)}</b><span>Overdue</span></div>
  <div class="mini-kpi"><b class="num">${fmt.dec(m.avgClose, 0)}</b><span>Avg days to close</span></div></div>`;

function actionsTable(list, limit = 40) {
  const sorted = list.slice().sort((a, b) => {
    const rank = (x) => ({ Overdue: 0, "On track": 1, Closed: 2, Cancelled: 3 }[x.status]);
    return rank(a) - rank(b) || (a.status === "Closed" ? b.closed_on.localeCompare(a.closed_on) : a.due_on.localeCompare(b.due_on));
  });
  if (!sorted.length) return `<div class="empty">No actions match the filters.</div>`;
  return `<table class="tbl"><thead><tr><th>Action</th><th>Due</th><th>Status</th></tr></thead><tbody>
    ${sorted.slice(0, limit).map((a) => `<tr class="click" data-action="${a.action_id}">
      <td><div class="clip" style="max-width:190px" title="${esc(a.description)}">${esc(a.description)}</div><div class="mono">${a.action_id} · ${esc(a.source)}</div></td>
      <td class="num">${fmt.date(a.due_on)}</td><td>${statusPill(a.status)}</td></tr>`).join("")}
  </tbody></table>${sorted.length > limit ? `<div class="empty">Showing ${limit} of ${sorted.length}. Open actions first.</div>` : ""}`;
}

function incidentRows(list, limit = 6) {
  if (!list.length) return `<div class="empty">No incidents in the selected period.</div>`;
  return `<div class="list">${list.slice().sort((a, b) => b.occurred_on.localeCompare(a.occurred_on)).slice(0, limit).map((i) => `
    <div class="row-item" data-incident="${i.incident_id}"><div><div class="t">${esc(i.title)}</div><div class="s">${fmt.date(i.occurred_on)} · ${esc(i.status)}</div></div>
    <div class="r">${sevPill(i.actual_severity, i.potential_severity)} ${levelPill(i.investigation_level)}</div></div>`).join("")}</div>`;
}

function bindPanel(host) {
  host.querySelectorAll("[data-action]").forEach((n) => n.addEventListener("click", () => drawer.action(n.dataset.action)));
  host.querySelectorAll("[data-incident]").forEach((n) => n.addEventListener("click", () => drawer.incident(n.dataset.incident)));
  host.querySelectorAll("[data-alert]").forEach((n) => n.addEventListener("click", () => drawer.alert(n.dataset.alert)));
  host.querySelectorAll("[data-site]").forEach((n) => n.addEventListener("click", () => openSite(n.dataset.site)));
  host.querySelectorAll("[data-area]").forEach((n) => n.addEventListener("click", () => {
    state.areaKey = n.dataset.area; state.equipKey = null; focusArea(state.areaKey); refresh();
  }));
  host.querySelectorAll("[data-equip]").forEach((n) => n.addEventListener("click", () => {
    state.equipKey = n.dataset.equip; focusArea(state.areaKey, state.equipKey); refresh();
  }));
  host.querySelectorAll("[data-basin]").forEach((n) => n.addEventListener("click", () => {
    filterState.basin = filterState.basin === n.dataset.basin ? "all" : n.dataset.basin;
    syncFilterControls();
    focusBasin(filterState.basin);
    refresh();
  }));
}

function renderFleetPanel() {
  const st = globe._states;
  const host = $("#panel");
  const basinCard = (b) => {
    const sites = db.sites.filter((s) => s.basin_id === b.basin_id);
    const acts = filterActions(db, { ignoreSite: true }).filter((a) => sites.some((s) => s.site_id === a.site_id));
    const m = actionMetrics(db, acts);
    const sel = filterState.basin === b.basin_id;
    return `<div class="card basin-card" data-basin="${b.basin_id}" style="${sel ? "border-color:var(--accent)" : ""}">
      <div class="top"><div class="name"><span class="sw" style="background:${BASIN_COLORS[b.basin_id]}"></span>${esc(b.name)}</div><span class="meta">${sites.length} FPSOs</span></div>
      <div class="sub">${esc(b.sub_basins.replace(/,/g, " · ").replace("Guyana-Suriname", "Guyana–Suriname"))}</div>
      <div class="figs"><span>Open <b class="num">${m.open}</b></span><span>Overdue <b class="num ${m.overdue ? "bad" : ""}">${m.overdue}</b></span><span>Avg close <b class="num">${fmt.dec(m.avgClose, 0)}</b> d</span></div></div>`;
  };
  const corp = db.sites.filter((s) => s.site_type !== "FPSO");
  const corpM = actionMetrics(db, filterActions(db, { ignoreSite: true }).filter((a) => corp.some((s) => s.site_id === a.site_id)));
  const ranked = db.sites.filter((s) => siteMatches(db, s)).map((s) => ({ s, m: st.get(s.site_id).m }))
    .sort((a, b) => b.m.overdue - a.m.overdue || b.m.open - a.m.open);
  const maxOpen = Math.max(1, ...ranked.map((r) => r.m.open));
  const recentAlerts = filterAlerts(db).slice().sort((a, b) => b.issued_on.localeCompare(a.issued_on)).slice(0, 5);

  host.innerHTML = `
    <h2>Fleet overview</h2>
    <div class="meta">Tidereach Offshore operates ${db.sites.filter((s) => s.site_type === "FPSO").length} FPSOs in three basins, supported by four GBS centres and the Oslo headquarters.</div>
    <h3>Basins</h3>
    ${db.basins.map(basinCard).join("")}
    <div class="card basin-card" data-basin="corporate" style="${filterState.basin === "corporate" ? "border-color:var(--accent)" : ""}">
      <div class="top"><div class="name"><span class="sw" style="background:#c6d2de"></span>Corporate</div><span class="meta">HQ + 4 GBS</span></div>
      <div class="sub">Oslo · Kraków · Bogotá · Kuala Lumpur · Cape Town</div>
      <div class="figs"><span>Open <b class="num">${corpM.open}</b></span><span>Overdue <b class="num ${corpM.overdue ? "bad" : ""}">${corpM.overdue}</b></span><span>Avg close <b class="num">${fmt.dec(corpM.avgClose, 0)}</b> d</span></div></div>
    <h3>Sites by overdue actions</h3>
    <div class="list">${ranked.map(({ s, m }) => `
      <div class="row-item" data-site="${s.site_id}">
        <div><div class="t"><span class="sw round" style="background:${HEALTH[health(m)].color};margin-right:6px"></span>${esc(s.name)}</div>
        <div class="s">${s.site_type === "FPSO" ? `${esc(s.sub_basin)} · ${esc(s.country)}` : `${esc(s.city_or_field)} · ${s.site_type}`}</div></div>
        <div class="r bar-cell"><span class="num"><b>${m.open}</b> open · <b>${m.overdue}</b> overdue</span>
          <span style="width:60px;display:flex;gap:2px"><span class="hbar" style="width:${(m.onTrack / maxOpen) * 60}px"></span><span class="hbar bad" style="width:${(m.overdue / maxOpen) * 60}px"></span></span></div>
      </div>`).join("")}</div>
    <h3>Latest flash alerts</h3>
    <div class="list">${recentAlerts.map((al) => {
      const rec = db.recipientsByAlert.get(al.alert_id) || [];
      const pend = rec.filter((r) => r.result === "Pending").length;
      return `<div class="row-item" data-alert="${al.alert_id}"><div><div class="t">${esc(al.title.replace("Flash: ", ""))}</div>
        <div class="s">${al.alert_id} · ${fmt.date(al.issued_on)} · from ${esc(db.siteById.get(db.incidentById.get(al.incident_id).site_id).name)}</div></div>
        <div class="r">${rec.length} sites${pend ? `<br>${statusPill("Pending")} ${pend}` : ""}</div></div>`;
    }).join("") || `<div class="empty">No flash alerts in the selected period.</div>`}</div>
    ${state.arcsMode && state.arcsMode !== "recent" ? `<h3>On the globe</h3><div class="card">${esc(db.alertById.get(state.arcsMode).title)}<div class="chips"><button class="btn" data-alert="${state.arcsMode}">Open alert</button></div></div>` : ""}`;
  bindPanel(host);
}

function renderSitePanel() {
  const site = db.siteById.get(state.siteId);
  const host = $("#panel");
  const { acts, areaM, equipM } = areaMetrics(site.site_id);
  const isFPSO = site.site_type === "FPSO";

  if (state.equipKey) {
    const eq = db.equipById.get(`${site.site_id}:${state.equipKey}`);
    const eqActs = acts.filter((a) => a.equipment_id === eq.equipment_id);
    const m = equipM.get(state.equipKey);
    const incs = filterIncidents(db, { siteId: site.site_id, equipmentId: eq.equipment_id });
    const rec = (db.recipientsBySite.get(site.site_id) || []).filter((r) => r.equipment_id === eq.equipment_id)
      .sort((a, b) => b.due_on.localeCompare(a.due_on));
    const cls = db.classes[eq.class_id];
    host.innerHTML = `
      <div class="meta">${esc(site.name)} · ${esc(db.areaById.get(eq.area_id).name)}</div>
      <h2>${esc(eq.name)}</h2>
      <div class="chips"><span class="chip">${esc(eq.tag)}</span><span class="chip">${esc(eq.model)}</span><span class="chip">${esc(cls[0])}</span><span class="chip">${esc(cls[1])}</span></div>
      ${miniKpis(m)}
      <h3>Incidents on this equipment</h3>${incidentRows(incs)}
      <h3>Flash alerts received for this equipment</h3>
      <div class="list">${rec.slice(0, 6).map((r) => `<div class="row-item" data-alert="${r.alert_id}"><div><div class="t">${esc(db.alertById.get(r.alert_id).title.replace("Flash: ", ""))}</div>
        <div class="s">${r.alert_id} · due ${fmt.date(r.due_on)}</div></div><div class="r">${statusPill(r.result)}</div></div>`).join("") || `<div class="empty">None. Alerts are only sent where the equipment class or model matches.</div>`}</div>
      <h3>Actions</h3>${actionsTable(eqActs)}`;
    return bindPanel(host);
  }

  if (state.areaKey) {
    const area = db.areaById.get(`${site.site_id}:${state.areaKey}`);
    const m = areaM.get(state.areaKey);
    const areaActs = acts.filter((a) => a.area_id === area.area_id);
    const eqs = db.equipByArea.get(area.area_id) || [];
    const incs = filterIncidents(db, { siteId: site.site_id, areaId: area.area_id });
    host.innerHTML = `
      <div class="meta">${esc(site.name)}</div>
      <h2>${esc(area.name)}</h2>
      <div class="chips"><span class="chip">${esc(area.department)}</span>${area.floor != null ? `<span class="chip">Floor ${area.floor}</span>` : ""}${eqs.length ? `<span class="chip">${eqs.length} equipment items</span>` : ""}</div>
      ${miniKpis(m)}
      ${eqs.length ? `<h3>Equipment</h3><div class="list">${eqs.map((e) => {
        const em = equipM.get(e.equip_key);
        return `<div class="row-item" data-equip="${e.equip_key}"><div><div class="t"><span class="sw round" style="background:${HEALTH[health(em)].color};margin-right:6px"></span>${esc(e.name)}</div>
        <div class="s">${esc(e.tag)} · ${esc(e.model)}</div></div><div class="r"><b>${em.open}</b> open · <b>${em.overdue}</b> overdue</div></div>`;
      }).join("")}</div>` : ""}
      ${isFPSO ? `<h3>Incidents</h3>${incidentRows(incs)}` : ""}
      <h3>Actions</h3>${actionsTable(areaActs)}`;
    return bindPanel(host);
  }

  const m = actionMetrics(db, acts);
  const areas = db.areasBySite.get(site.site_id).slice().sort((a, b) => {
    const ma = areaM.get(a.area_key), mb = areaM.get(b.area_key);
    return mb.overdue - ma.overdue || mb.open - ma.open || a.name.localeCompare(b.name);
  });
  const incs = isFPSO ? filterIncidents(db, { siteId: site.site_id }) : [];
  const rec = isFPSO ? (db.recipientsBySite.get(site.site_id) || []).slice().sort((a, b) => b.due_on.localeCompare(a.due_on)) : [];
  const pend = rec.filter((r) => r.result === "Pending");
  const where = isFPSO ? `FPSO · ${site.city_or_field}, ${site.country} · first oil ${site.first_oil_year} · POB ${site.pob}`
    : `${site.site_type === "HQ" ? "Headquarters" : "Global Business Services centre"} · ${site.city_or_field}, ${site.country} · ${site.pob} staff`;
  host.innerHTML = `
    <h2>${esc(site.name)}</h2>
    <div class="meta">${esc(where)}</div>
    <div class="chips">${site.basin_id ? `<span class="chip" style="border-color:${BASIN_COLORS[site.basin_id]}">${esc(db.basinById.get(site.basin_id).name)}</span>` : `<span class="chip">Corporate</span>`}</div>
    ${miniKpis(m)}
    <h3>${isFPSO ? "Areas and modules" : "Rooms (one department each)"}</h3>
    <div class="list">${areas.map((a) => {
      const am = areaM.get(a.area_key);
      return `<div class="row-item" data-area="${a.area_key}"><div><div class="t"><span class="sw round" style="background:${HEALTH[health(am)].color};margin-right:6px"></span>${esc(a.name)}</div>
        <div class="s">${esc(a.department)}${a.floor != null ? ` · floor ${a.floor}` : ""}</div></div><div class="r"><b>${am.open}</b> open · <b>${am.overdue}</b> overdue</div></div>`;
    }).join("")}</div>
    ${isFPSO ? `<h3>Recent incidents</h3>${incidentRows(incs)}
      <h3>Flash alerts received</h3>
      <div class="list">${(pend.length ? pend : rec).slice(0, 6).map((r) => `<div class="row-item" data-alert="${r.alert_id}"><div><div class="t">${esc(db.alertById.get(r.alert_id).title.replace("Flash: ", ""))}</div>
        <div class="s">${r.alert_id} · due ${fmt.date(r.due_on)}</div></div><div class="r">${statusPill(r.result)}</div></div>`).join("") || `<div class="empty">No alerts received.</div>`}</div>` : ""}
    <h3>Actions</h3>${actionsTable(acts, 25)}`;
  bindPanel(host);
}

boot().catch((e) => {
  console.error(e);
  $("#loading").innerHTML = `<span>Could not load the data. Serve the <code>docs</code> folder over HTTP (see README).</span>`;
});
