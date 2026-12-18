-- Tidereach Offshore · Action Atlas
-- Relational model for incidents, investigations, alerts and actions across a global FPSO fleet.
-- All data is synthetic.

PRAGMA foreign_keys = ON;

CREATE TABLE basin (
    basin_id        TEXT PRIMARY KEY,          -- AMS, ATL, APAC
    name            TEXT NOT NULL,
    sub_basins      TEXT NOT NULL              -- comma separated, e.g. "Santos,Campos"
);

CREATE TABLE site (
    site_id         TEXT PRIMARY KEY,          -- e.g. ALD, GBS-KRK, HQ-OSL
    name            TEXT NOT NULL,
    site_type       TEXT NOT NULL CHECK (site_type IN ('HQ','GBS','FPSO')),
    basin_id        TEXT REFERENCES basin(basin_id),   -- NULL for HQ and GBS
    sub_basin       TEXT,
    country         TEXT NOT NULL,
    city_or_field   TEXT NOT NULL,
    lat             REAL NOT NULL,
    lon             REAL NOT NULL,
    first_oil_year  INTEGER,                   -- FPSO only
    pob             INTEGER                    -- persons on board / headcount
);

-- Rooms (HQ, GBS) and zones (FPSO) are both "areas": the clickable parts of a site model.
CREATE TABLE area (
    area_id         TEXT PRIMARY KEY,          -- e.g. ALD:comp, GBS-KRK:finance
    site_id         TEXT NOT NULL REFERENCES site(site_id),
    area_key        TEXT NOT NULL,             -- key shared with the 3D model
    name            TEXT NOT NULL,
    area_kind       TEXT NOT NULL CHECK (area_kind IN ('zone','room')),
    floor           INTEGER,                   -- rooms only
    department      TEXT NOT NULL              -- owning department
);

CREATE TABLE equipment_class (
    class_id        TEXT PRIMARY KEY,          -- e.g. CRANE
    name            TEXT NOT NULL,
    discipline      TEXT NOT NULL
);

-- One row per physical item on a vessel. The model column drives alert distribution.
CREATE TABLE equipment (
    equipment_id    TEXT PRIMARY KEY,          -- e.g. ALD:CR-01
    site_id         TEXT NOT NULL REFERENCES site(site_id),
    area_id         TEXT NOT NULL REFERENCES area(area_id),
    equip_key       TEXT NOT NULL,             -- key shared with the 3D model
    tag             TEXT NOT NULL,             -- plant tag, e.g. 73-CR-001
    name            TEXT NOT NULL,
    class_id        TEXT NOT NULL REFERENCES equipment_class(class_id),
    model           TEXT NOT NULL,             -- manufacturer model / variant
    install_year    INTEGER
);

CREATE TABLE person (
    person_id       TEXT PRIMARY KEY,
    full_name       TEXT NOT NULL,
    role            TEXT NOT NULL,
    site_id         TEXT NOT NULL REFERENCES site(site_id),
    department      TEXT NOT NULL,
    email           TEXT NOT NULL
);

-- Severity scales: 1 Minor, 2 Moderate, 3 Serious, 4 Major.
-- Potential severity can never be lower than actual severity.
CREATE TABLE incident (
    incident_id         TEXT PRIMARY KEY,      -- INC-ALD-2025-0012
    site_id             TEXT NOT NULL REFERENCES site(site_id),
    area_id             TEXT NOT NULL REFERENCES area(area_id),
    equipment_id        TEXT REFERENCES equipment(equipment_id),
    occurred_on         TEXT NOT NULL,         -- ISO date
    reported_by         TEXT REFERENCES person(person_id),
    category            TEXT NOT NULL,
    title               TEXT NOT NULL,
    description         TEXT NOT NULL,
    actual_severity     INTEGER NOT NULL CHECK (actual_severity BETWEEN 1 AND 4),
    potential_severity  INTEGER NOT NULL CHECK (potential_severity BETWEEN 1 AND 4),
    investigation_level TEXT NOT NULL CHECK (investigation_level IN ('L1','L2','L3','L4')),
    alert_review        INTEGER NOT NULL DEFAULT 0,   -- 1 when potential >= 3
    status              TEXT NOT NULL CHECK (status IN ('Under investigation','Actions in progress','Closed')),
    CHECK (potential_severity >= actual_severity)
);

CREATE TABLE investigation (
    investigation_id    TEXT PRIMARY KEY,
    incident_id         TEXT NOT NULL UNIQUE REFERENCES incident(incident_id),
    level               TEXT NOT NULL,
    lead_person_id      TEXT REFERENCES person(person_id),
    lead_unit           TEXT NOT NULL,         -- Site, Basin management, Group HSE
    started_on          TEXT NOT NULL,
    completed_on        TEXT,
    root_cause          TEXT,
    status              TEXT NOT NULL CHECK (status IN ('Open','Completed'))
);

CREATE TABLE alert (
    alert_id            TEXT PRIMARY KEY,      -- FLASH-2025-007
    incident_id         TEXT NOT NULL REFERENCES incident(incident_id),
    issued_on           TEXT NOT NULL,
    scope               TEXT NOT NULL CHECK (scope IN ('Equipment model','Equipment class','Practice')),
    class_id            TEXT REFERENCES equipment_class(class_id),
    model               TEXT,
    title               TEXT NOT NULL,
    summary             TEXT NOT NULL
);

-- One row per receiving site: the applicability check.
CREATE TABLE alert_recipient (
    alert_id            TEXT NOT NULL REFERENCES alert(alert_id),
    site_id             TEXT NOT NULL REFERENCES site(site_id),
    equipment_id        TEXT REFERENCES equipment(equipment_id),
    due_on              TEXT NOT NULL,
    result              TEXT NOT NULL CHECK (result IN ('Pending','Applicable','Not applicable')),
    assessed_on         TEXT,
    justification       TEXT,
    PRIMARY KEY (alert_id, site_id)
);

CREATE TABLE action (
    action_id           TEXT PRIMARY KEY,
    source              TEXT NOT NULL,         -- Incident, Flash alert, Internal audit, ...
    source_ref          TEXT,                  -- incident_id, alert_id or audit reference
    site_id             TEXT NOT NULL REFERENCES site(site_id),
    area_id             TEXT NOT NULL REFERENCES area(area_id),
    equipment_id        TEXT REFERENCES equipment(equipment_id),
    discipline          TEXT NOT NULL,
    owner_department    TEXT NOT NULL,
    finding             TEXT NOT NULL,
    description         TEXT NOT NULL,
    actionee_id         TEXT NOT NULL REFERENCES person(person_id),
    priority            TEXT NOT NULL CHECK (priority IN ('High','Medium','Low')),
    created_on          TEXT NOT NULL,
    original_due_on     TEXT NOT NULL,
    due_on              TEXT NOT NULL,
    postponements       INTEGER NOT NULL DEFAULT 0,
    closed_on           TEXT,
    status              TEXT NOT NULL CHECK (status IN ('On track','Overdue','Closed','Cancelled'))
);

CREATE INDEX ix_action_site     ON action(site_id);
CREATE INDEX ix_action_status   ON action(status);
CREATE INDEX ix_action_source   ON action(source, source_ref);
CREATE INDEX ix_incident_site   ON incident(site_id, occurred_on);
CREATE INDEX ix_equipment_model ON equipment(class_id, model);

-- Reporting views ---------------------------------------------------------

CREATE VIEW v_action_kpi_by_site AS
SELECT  s.site_id,
        s.name,
        s.site_type,
        s.basin_id,
        COUNT(*)                                              AS actions_total,
        SUM(a.status IN ('On track','Overdue'))               AS actions_open,
        SUM(a.status = 'Overdue')                             AS actions_overdue,
        ROUND(AVG(CASE WHEN a.status = 'Closed'
                  THEN julianday(a.closed_on) - julianday(a.created_on) END), 1) AS avg_days_to_close,
        SUM(a.postponements)                                  AS postponements
FROM    action a
JOIN    site   s ON s.site_id = a.site_id
GROUP BY s.site_id;

CREATE VIEW v_severity_matrix AS
SELECT  actual_severity, potential_severity, investigation_level, COUNT(*) AS incidents
FROM    incident
GROUP BY actual_severity, potential_severity, investigation_level;

CREATE VIEW v_alert_applicability AS
SELECT  al.alert_id,
        al.scope,
        al.class_id,
        al.model,
        COUNT(*)                                   AS recipients,
        SUM(r.result = 'Applicable')               AS applicable,
        SUM(r.result = 'Not applicable')           AS not_applicable,
        SUM(r.result = 'Pending')                  AS pending,
        ROUND(AVG(CASE WHEN r.assessed_on IS NOT NULL
                  THEN julianday(r.assessed_on) - julianday(al.issued_on) END), 1) AS avg_days_to_assess
FROM    alert al
JOIN    alert_recipient r ON r.alert_id = al.alert_id
GROUP BY al.alert_id;
