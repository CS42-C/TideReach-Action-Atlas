-- Tidereach Offshore · Action Atlas
-- Analysis queries against data/tidereach.db (SQLite 3.25+ for window functions).
-- The reporting date is the latest date in the data: 2026-12-18.

-- 1. Open and overdue actions by basin and discipline ------------------------------
SELECT  COALESCE(b.name, 'Corporate')                          AS basin,
        a.discipline,
        SUM(a.status IN ('On track', 'Overdue'))               AS open_actions,
        SUM(a.status = 'Overdue')                              AS overdue,
        ROUND(100.0 * SUM(a.status = 'Overdue')
              / NULLIF(SUM(a.status IN ('On track', 'Overdue')), 0), 1) AS overdue_pct
FROM    action a
JOIN    site   s ON s.site_id = a.site_id
LEFT JOIN basin b ON b.basin_id = s.basin_id
GROUP BY basin, a.discipline
HAVING  open_actions > 0
ORDER BY overdue DESC, open_actions DESC;

-- 2. Ageing of open actions --------------------------------------------------------
SELECT  CASE
          WHEN age <= 30  THEN '0-30 days'
          WHEN age <= 90  THEN '31-90 days'
          WHEN age <= 180 THEN '91-180 days'
          ELSE '180+ days'
        END                                AS age_bucket,
        COUNT(*)                           AS open_actions,
        SUM(status = 'Overdue')            AS overdue
FROM   (SELECT status, julianday('2026-12-18') - julianday(created_on) AS age
        FROM   action
        WHERE  status IN ('On track', 'Overdue'))
GROUP BY age_bucket
ORDER BY MIN(age);

-- 3. Site league table with ranking inside each basin ------------------------------
SELECT  k.basin_id,
        k.name,
        k.actions_open,
        k.actions_overdue,
        k.avg_days_to_close,
        RANK() OVER (PARTITION BY k.basin_id ORDER BY k.actions_overdue DESC, k.actions_open DESC) AS rank_in_basin
FROM    v_action_kpi_by_site k
WHERE   k.site_type = 'FPSO'
ORDER BY k.basin_id, rank_in_basin;

-- 4. Classification matrix with share of incidents and investigation duration ------
SELECT  i.actual_severity,
        i.potential_severity,
        i.investigation_level,
        COUNT(*)                                                         AS incidents,
        ROUND(100.0 * COUNT(*) / SUM(COUNT(*)) OVER (), 1)               AS pct_of_incidents,
        ROUND(AVG(julianday(v.completed_on) - julianday(v.started_on)), 1) AS avg_investigation_days
FROM    incident i
JOIN    investigation v ON v.incident_id = i.incident_id
GROUP BY i.actual_severity, i.potential_severity, i.investigation_level
ORDER BY i.actual_severity DESC, i.potential_severity DESC;

-- 5. Repeat failures: equipment models with incidents on more than one vessel ------
--    These are the cases a model-scoped flash alert is meant to catch.
SELECT  e.class_id,
        e.model,
        COUNT(DISTINCT i.site_id)          AS vessels_with_incidents,
        COUNT(*)                           AS incidents,
        SUM(i.potential_severity >= 3)     AS high_potential,
        GROUP_CONCAT(DISTINCT i.site_id)   AS vessels
FROM    incident  i
JOIN    equipment e ON e.equipment_id = i.equipment_id
WHERE   e.class_id IN (SELECT class_id FROM equipment GROUP BY class_id HAVING COUNT(DISTINCT model) > 1)
GROUP BY e.class_id, e.model
HAVING  vessels_with_incidents > 1
ORDER BY high_potential DESC, incidents DESC
LIMIT 15;

-- 6. Flash alert follow-through: how fast and how often receiving sites respond ----
SELECT  al.scope,
        COUNT(DISTINCT al.alert_id)                                         AS alerts,
        COUNT(*)                                                            AS checks,
        ROUND(AVG(julianday(r.assessed_on) - julianday(al.issued_on)), 1)   AS avg_days_to_assess,
        SUM(r.assessed_on > r.due_on)                                       AS assessed_late,
        SUM(r.result = 'Applicable')                                        AS applicable,
        ROUND(100.0 * SUM(r.result = 'Applicable')
              / NULLIF(SUM(r.result <> 'Pending'), 0), 1)                   AS applicable_pct
FROM    alert al
JOIN    alert_recipient r ON r.alert_id = al.alert_id
GROUP BY al.scope;

-- 7. Preventive actions created by alerts, and whether they closed ----------------
SELECT  a.site_id,
        COUNT(*)                                   AS alert_actions,
        SUM(a.status = 'Closed')                   AS closed,
        SUM(a.status = 'Overdue')                  AS overdue,
        ROUND(AVG(CASE WHEN a.status = 'Closed'
                  THEN julianday(a.closed_on) - julianday(a.created_on) END), 1) AS avg_days_to_close
FROM    action a
WHERE   a.source = 'Flash alert'
GROUP BY a.site_id
ORDER BY overdue DESC, alert_actions DESC;

-- 8. Postponement behaviour by owner department ------------------------------------
SELECT  a.owner_department,
        COUNT(*)                                              AS actions,
        SUM(a.postponements > 0)                              AS postponed,
        ROUND(100.0 * SUM(a.postponements > 0) / COUNT(*), 1) AS postponed_pct,
        ROUND(AVG(julianday(a.due_on) - julianday(a.original_due_on)), 1) AS avg_days_added
FROM    action a
GROUP BY a.owner_department
ORDER BY postponed_pct DESC;

-- 9. Monthly created vs closed with a rolling three month closure ratio ------------
WITH months AS (
    SELECT substr(created_on, 1, 7) AS ym, COUNT(*) AS created
    FROM   action GROUP BY ym
), closures AS (
    SELECT substr(closed_on, 1, 7) AS ym, COUNT(*) AS closed
    FROM   action WHERE status = 'Closed' GROUP BY ym
)
SELECT  m.ym,
        m.created,
        COALESCE(c.closed, 0) AS closed,
        ROUND(1.0 * SUM(COALESCE(c.closed, 0)) OVER w / SUM(m.created) OVER w, 2) AS closure_ratio_3m
FROM    months m
LEFT JOIN closures c ON c.ym = m.ym
WINDOW  w AS (ORDER BY m.ym ROWS BETWEEN 2 PRECEDING AND CURRENT ROW)
ORDER BY m.ym;

-- 10. Data quality checks: every rule the model relies on --------------------------
SELECT 'potential below actual'        AS rule, COUNT(*) AS violations FROM incident WHERE potential_severity < actual_severity
UNION ALL
SELECT 'level does not match matrix', COUNT(*) FROM incident
 WHERE investigation_level <> CASE
         WHEN actual_severity = 1 AND potential_severity <= 2 THEN 'L1'
         WHEN actual_severity = 1 AND potential_severity = 3  THEN 'L2'
         WHEN actual_severity = 2 AND potential_severity <= 3 THEN 'L2'
         WHEN potential_severity = 4 AND actual_severity <= 2 THEN 'L3'
         WHEN actual_severity = 3 AND potential_severity = 3  THEN 'L3'
         ELSE 'L4' END
UNION ALL
SELECT 'model alert sent to a vessel without the model', COUNT(*)
  FROM alert_recipient r JOIN alert al ON al.alert_id = r.alert_id
  LEFT JOIN equipment e ON e.equipment_id = r.equipment_id
 WHERE al.scope = 'Equipment model' AND (e.model IS NULL OR e.model <> al.model)
UNION ALL
SELECT 'alert sent back to the origin vessel', COUNT(*)
  FROM alert_recipient r JOIN alert al ON al.alert_id = r.alert_id
  JOIN incident i ON i.incident_id = al.incident_id
 WHERE r.site_id = i.site_id
UNION ALL
SELECT 'closed action without close date', COUNT(*) FROM action WHERE status = 'Closed' AND closed_on IS NULL
UNION ALL
SELECT 'overdue action not past due', COUNT(*) FROM action WHERE status = 'Overdue' AND due_on >= '2026-12-18';
