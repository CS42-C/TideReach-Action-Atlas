// Detail drawer for actions, incidents and flash alerts.
import { fmt, esc, daysBetween } from "./data.js";

const LEVEL_TEXT = {
  L1: "Supervisor review on board",
  L2: "Site investigation team",
  L3: "Formal root cause analysis led by basin management",
  L4: "Formal root cause analysis led by Group HSE, independent lead",
};
const SEV_TEXT = { 1: "Minor", 2: "Moderate", 3: "Serious", 4: "Major" };

export function statusPill(s) {
  return `<span class="status st-${s.replace(/ /g, "-")}"><i></i>${s}</span>`;
}
export function levelPill(l) { return `<span class="lvl ${l}">${l}</span>`; }
export function sevPill(a, p) { return `<span class="sev"><span title="Actual severity">A${a}</span><span title="Potential severity">P${p}</span></span>`; }

export function createDrawer(db, app) {
  const drawer = document.getElementById("drawer");
  const body = document.getElementById("drawer-body");
  document.getElementById("drawer-close").addEventListener("click", close);
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") close(); });

  function open(html) {
    body.innerHTML = html;
    drawer.classList.add("is-open");
    drawer.setAttribute("aria-hidden", "false");
    body.scrollTop = 0;
    body.querySelectorAll("[data-go]").forEach((n) => n.addEventListener("click", () => {
      const [kind, id] = n.dataset.go.split("|");
      if (kind === "action") action(id);
      if (kind === "incident") incident(id);
      if (kind === "alert") alert(id);
      if (kind === "site") { close(); app.openSite(id); }
      if (kind === "area") { close(); const [s, k] = id.split(":"); app.openArea(s, k); }
      if (kind === "equip") { close(); const [s, k] = id.split(":"); app.openEquip(s, k); }
      if (kind === "globe") { close(); app.showAlertOnGlobe(id); }
    }));
  }
  function close() {
    drawer.classList.remove("is-open");
    drawer.setAttribute("aria-hidden", "true");
  }

  const siteName = (id) => db.siteById.get(id)?.name ?? id;
  const go = (kind, id, text) => `<span class="link" data-go="${kind}|${esc(id)}">${esc(text)}</span>`;

  function actionRows(list) {
    if (!list.length) return `<div class="empty">No actions.</div>`;
    return `<table class="tbl"><thead><tr><th>Action</th><th>Description</th><th>Due</th><th>Status</th></tr></thead><tbody>
      ${list.map((a) => `<tr class="click" data-go="action|${a.action_id}"><td class="mono">${a.action_id}</td><td>${esc(a.description)}</td><td class="num">${fmt.date(a.due_on)}</td><td>${statusPill(a.status)}</td></tr>`).join("")}
    </tbody></table>`;
  }

  function action(id) {
    const a = db.actions.find((x) => x.action_id === id);
    if (!a) return;
    const p = db.person(a.actionee_id);
    const area = db.areaById.get(a.area_id);
    const eq = a.equipment_id ? db.equipById.get(a.equipment_id) : null;
    let sourceLink = esc(a.source_ref || "–");
    if (a.source === "Incident") sourceLink = go("incident", a.source_ref, a.source_ref);
    if (a.source === "Flash alert") sourceLink = go("alert", a.source_ref, a.source_ref);
    const age = a.closed_on ? `${daysBetween(a.created_on, a.closed_on)} days to close` : `${daysBetween(a.created_on, db.asof)} days open`;
    open(`
      <div class="kicker">Action · ${esc(a.source)}</div>
      <h2>${esc(a.description)}</h2>
      <p class="desc">${esc(a.finding)}</p>
      <dl class="fields">
        <dt>Action ID</dt><dd class="num">${a.action_id}</dd>
        <dt>Status</dt><dd>${statusPill(a.status)} <span class="meta">· ${age}</span></dd>
        <dt>Priority</dt><dd>${a.priority}</dd>
        <dt>Source</dt><dd>${esc(a.source)} · ${sourceLink}</dd>
        <dt>Site</dt><dd>${go("site", a.site_id, siteName(a.site_id))}</dd>
        <dt>Area</dt><dd>${go("area", a.area_id, area?.name ?? a.area_id)}</dd>
        <dt>Equipment</dt><dd>${eq ? go("equip", eq.equipment_id, `${eq.tag} · ${eq.name}`) + `<div class="meta">${esc(eq.model)}</div>` : "–"}</dd>
        <dt>Discipline</dt><dd>${esc(a.discipline)}</dd>
        <dt>Owner department</dt><dd>${esc(a.owner_department)}</dd>
        <dt>Actionee</dt><dd>${esc(p.name)}<div class="meta">${esc(p.role)}</div></dd>
        <dt>Created</dt><dd class="num">${fmt.date(a.created_on)}</dd>
        <dt>Original due</dt><dd class="num">${fmt.date(a.original_due_on)}</dd>
        <dt>Current due</dt><dd class="num">${fmt.date(a.due_on)}</dd>
        <dt>Postponements</dt><dd class="num">${a.postponements}</dd>
        <dt>Closed</dt><dd class="num">${fmt.date(a.closed_on)}</dd>
      </dl>`);
  }

  function incident(id) {
    const i = db.incidentById.get(id);
    if (!i) return;
    const inv = db.invByIncident.get(id);
    const acts = (db.actionsBySource.get(id) || []).slice().sort((a, b) => a.created_on.localeCompare(b.created_on));
    const al = db.alertByIncident.get(id);
    const area = db.areaById.get(i.area_id);
    const eq = i.equipment_id ? db.equipById.get(i.equipment_id) : null;
    const reporter = db.person(i.reported_by);
    const lead = inv ? db.person(inv.lead_person_id) : null;
    const openActs = acts.filter((a) => a.status === "On track" || a.status === "Overdue").length;

    let alertStep;
    if (al) {
      const rec = db.recipientsByAlert.get(al.alert_id) || [];
      const app_ = rec.filter((r) => r.result === "Applicable").length;
      const na = rec.filter((r) => r.result === "Not applicable").length;
      const pend = rec.filter((r) => r.result === "Pending").length;
      alertStep = `<li class="${pend ? "warn" : "done"}"><div class="step">Flash alert issued<span class="when">${fmt.date(al.issued_on)}</span></div>
        <div class="what">${go("alert", al.alert_id, al.alert_id)} · ${esc(al.scope)}. Sent to ${rec.length} installations: ${app_} applicable, ${na} not applicable, ${pend} pending.</div></li>`;
    } else if (i.potential_severity >= 3) {
      alertStep = `<li><div class="step">Flash alert review</div><div class="what">Reviewed for a flash alert (potential ${i.potential_severity}). Cause judged specific to this installation, no alert issued.</div></li>`;
    } else {
      alertStep = `<li><div class="step">Flash alert review</div><div class="what">Not required: potential severity below 3.</div></li>`;
    }

    open(`
      <div class="kicker">Incident · ${esc(i.category)}</div>
      <h2>${esc(i.title)}</h2>
      <div class="chips">${sevPill(i.actual_severity, i.potential_severity)} ${levelPill(i.investigation_level)} <span class="chip">${esc(i.status)}</span></div>
      <dl class="fields">
        <dt>Incident ID</dt><dd class="num">${i.incident_id}</dd>
        <dt>Occurred</dt><dd class="num">${fmt.date(i.occurred_on)}</dd>
        <dt>Site</dt><dd>${go("site", i.site_id, siteName(i.site_id))}</dd>
        <dt>Area</dt><dd>${go("area", i.area_id, area?.name ?? "")}</dd>
        <dt>Equipment</dt><dd>${eq ? go("equip", eq.equipment_id, `${eq.tag} · ${eq.name}`) + `<div class="meta">${esc(eq.model)}</div>` : "–"}</dd>
        <dt>Reported by</dt><dd>${esc(reporter.name)}<div class="meta">${esc(reporter.role)}</div></dd>
      </dl>
      <h3 style="margin:22px 0 0;font-size:13px">Lifecycle</h3>
      <ul class="timeline">
        <li class="done"><div class="step">Incident reported<span class="when">${fmt.date(i.occurred_on)}</span></div>
          <div class="what">Logged on ${esc(siteName(i.site_id))}, ${esc(area?.name ?? "")}.</div></li>
        <li class="done"><div class="step">Classified</div>
          <div class="what">Actual ${i.actual_severity} (${SEV_TEXT[i.actual_severity]}), potential ${i.potential_severity} (${SEV_TEXT[i.potential_severity]}). The matrix sets ${levelPill(i.investigation_level)}: ${LEVEL_TEXT[i.investigation_level]}.</div></li>
        <li class="${inv?.status === "Completed" ? "done" : "warn"}"><div class="step">Investigation<span class="when">${inv ? fmt.date(inv.started_on) + (inv.completed_on ? " → " + fmt.date(inv.completed_on) : " → open") : ""}</span></div>
          <div class="what">${inv ? `Led by ${esc(lead.name)} (${esc(lead.role)}, ${esc(inv.lead_unit)}).` : ""} ${inv?.root_cause ? `Root cause: <b>${esc(inv.root_cause)}</b>.` : "In progress."}</div></li>
        <li class="${acts.length && !openActs ? "done" : acts.length ? "warn" : ""}"><div class="step">Corrective actions</div>
          <div class="what">${acts.length} actions on ${esc(siteName(i.site_id))}, ${openActs} open.</div></li>
        ${alertStep}
      </ul>
      ${actionRows(acts)}`);
  }

  function alert(id) {
    const al = db.alertById.get(id);
    if (!al) return;
    const inc = db.incidentById.get(al.incident_id);
    const rec = (db.recipientsByAlert.get(id) || []).slice().sort((a, b) => a.result.localeCompare(b.result));
    const acts = db.actionsBySource.get(id) || [];
    const bySite = new Map();
    for (const a of acts) { if (!bySite.has(a.site_id)) bySite.set(a.site_id, []); bySite.get(a.site_id).push(a); }
    const counts = { Applicable: 0, "Not applicable": 0, Pending: 0 };
    for (const r of rec) counts[r.result]++;
    open(`
      <div class="kicker">Flash alert · ${esc(al.scope)}</div>
      <h2>${esc(al.title)}</h2>
      <p class="desc">${esc(al.summary)}</p>
      <div style="margin-top:12px"><button class="btn is-on" data-go="globe|${al.alert_id}">Show on globe</button></div>
      <dl class="fields">
        <dt>Alert ID</dt><dd class="num">${al.alert_id}</dd>
        <dt>Issued</dt><dd class="num">${fmt.date(al.issued_on)}</dd>
        <dt>Origin</dt><dd>${go("site", inc.site_id, siteName(inc.site_id))} · ${go("incident", inc.incident_id, inc.incident_id)}</dd>
        <dt>Equipment class</dt><dd>${al.class_id ? esc(db.classes[al.class_id][0]) : "Practice, all installations"}</dd>
        <dt>Model</dt><dd>${esc(al.model || "Any")}</dd>
        <dt>Applicability</dt><dd>${statusPill("Applicable")} ${counts.Applicable} &nbsp; ${statusPill("Not applicable")} ${counts["Not applicable"]} &nbsp; ${statusPill("Pending")} ${counts.Pending}</dd>
      </dl>
      <h3 style="margin:22px 0 8px;font-size:13px">Applicability checks</h3>
      <table class="tbl"><thead><tr><th>Installation</th><th>Result</th><th>Assessed</th><th>Outcome</th></tr></thead><tbody>
        ${rec.map((r) => {
          const sa = bySite.get(r.site_id) || [];
          const late = r.assessed_on ? daysBetween(r.due_on, r.assessed_on) > 0 : daysBetween(r.due_on, db.asof) > 0;
          return `<tr><td>${go("site", r.site_id, siteName(r.site_id))}</td><td>${statusPill(r.result)}</td>
          <td class="num">${fmt.date(r.assessed_on)}${late ? ` <span class="meta" title="After the 30 day due date">late</span>` : ""}</td>
          <td>${r.result === "Applicable" ? sa.map((a) => go("action", a.action_id, a.action_id) + " " + statusPill(a.status)).join("<br>") : esc(r.justification || (r.result === "Pending" ? `Due ${fmt.date(r.due_on)}` : ""))}</td></tr>`;
        }).join("")}
      </tbody></table>`);
  }

  return { action, incident, alert, close };
}
