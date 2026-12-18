"""Builds and executes notebooks/eda.ipynb from data/tidereach.db."""
from pathlib import Path

import nbformat as nbf
from nbclient import NotebookClient

ROOT = Path(__file__).resolve().parent.parent
nb = nbf.v4.new_notebook()
md, code = nbf.v4.new_markdown_cell, nbf.v4.new_code_cell

nb.cells = [
    md("""# Tidereach Offshore · Exploratory analysis

Incidents, flash alerts and actions across a fictional FPSO fleet: 14 vessels in three basins, four GBS centres and the Oslo headquarters.
All data is synthetic and comes from `data/generate.py` (seed 42, reporting date 18 December 2026).

The notebook follows the same questions as the Action Atlas:

1. How large is the action backlog, how old is it, and where does it sit?
2. How are incidents classified, and how long do investigations take at each level?
3. Do flash alerts reach the right installations, and do those installations respond in time?
4. Does the data respect the rules the process depends on?"""),
    code("""import sqlite3
from pathlib import Path

import matplotlib.pyplot as plt
import numpy as np
import pandas as pd

DB = Path("..") / "data" / "tidereach.db"
con = sqlite3.connect(DB)
ASOF = pd.Timestamp("2026-12-18")

def q(sql, **params):
    return pd.read_sql_query(sql, con, params=params)

# Validated categorical palette (light mode) and status colours
BLUE, ORANGE, AQUA = "#257de0", "#f47230", "#00b894"
CRITICAL, GOOD, GREY = "#dc3c3d", "#0aac23", "#9aa4ae"
BASIN = {"Americas South": BLUE, "Atlantic": ORANGE, "Asia Pacific": AQUA, "Corporate": "#666666"}

plt.rcParams.update({
    "figure.dpi": 110, "axes.spines.top": False, "axes.spines.right": False,
    "axes.grid": True, "grid.color": "#e7e7e7", "axes.edgecolor": "#c2c2c2",
    "axes.titleweight": "bold", "axes.titlesize": 11, "font.size": 9.5,
})"""),
    md("## 1. Size of the data"),
    code("""tables = ["site", "equipment", "person", "incident", "investigation", "alert", "alert_recipient", "action"]
pd.DataFrame({"rows": [q(f"SELECT COUNT(*) AS n FROM {t}").n[0] for t in tables]}, index=tables)"""),
    md("## 2. Action backlog\n\nOpen and overdue actions at each month end, reconstructed from creation and closure dates. Overdue uses the current due date, so postponed actions count as on track until their new date passes."),
    code("""acts = q("SELECT a.*, s.site_type, s.basin_id FROM action a JOIN site s USING(site_id)",)
for c in ["created_on", "closed_on", "due_on", "original_due_on"]:
    acts[c] = pd.to_datetime(acts[c])

month_ends = pd.date_range("2024-01-31", ASOF, freq="ME").append(pd.DatetimeIndex([ASOF]))
backlog = pd.DataFrame([{
    "month_end": me,
    "open": ((acts.created_on <= me) & ~(acts.closed_on <= me)).sum(),
    "overdue": ((acts.created_on <= me) & ~(acts.closed_on <= me) & (acts.due_on < me)).sum(),
} for me in month_ends])

fig, ax = plt.subplots(figsize=(9, 3.2))
ax.plot(backlog.month_end, backlog.open, color=BLUE, lw=2, label="Open")
ax.plot(backlog.month_end, backlog.overdue, color=CRITICAL, lw=2, label="Overdue")
for col, c in [("open", BLUE), ("overdue", CRITICAL)]:
    ax.annotate(col.capitalize(), (backlog.month_end.iloc[-1], backlog[col].iloc[-1]), xytext=(6, 0), textcoords="offset points", va="center", color="#191919")
ax.set_title("Open and overdue actions at month end")
ax.set_ylim(0)
plt.show()
backlog.tail(3)"""),
    code("""ageing = q(open((Path("..") / "data" / "queries.sql")).read().split(";")[1])
ageing"""),
    md("Most overdue actions are old: everything older than 180 days that is still open is overdue. The backlog problem is a tail of stuck actions, not a flood of new ones."),
    code("""league = q("SELECT name, basin_id, actions_open, actions_overdue, avg_days_to_close FROM v_action_kpi_by_site ORDER BY actions_overdue DESC")
league["on_track"] = league.actions_open - league.actions_overdue
top = league.head(12).iloc[::-1]
fig, ax = plt.subplots(figsize=(8, 4.2))
ax.barh(top.name, top.on_track, color=BLUE, label="On track", height=0.6)
ax.barh(top.name, top.actions_overdue, left=top.on_track, color=CRITICAL, label="Overdue", height=0.6)
for y, (o, d) in enumerate(zip(top.actions_open, top.actions_overdue)):
    ax.text(o + 0.5, y, f"{o} open · {d} overdue", va="center", fontsize=8.5, color="#191919")
ax.set_title("Open actions by site, sites with most overdue first")
ax.legend(loc="lower right", frameon=False)
ax.grid(axis="y", visible=False)
plt.show()"""),
    md("## 3. Incidents, classification and investigation"),
    code("""inc = q("SELECT i.*, v.started_on, v.completed_on, v.root_cause FROM incident i JOIN investigation v USING(incident_id)")
m = pd.crosstab(inc.actual_severity, inc.potential_severity).reindex(index=[4, 3, 2, 1], columns=[1, 2, 3, 4], fill_value=0)
mask = np.array([[p < a for p in m.columns] for a in m.index])
level = {(1,1):"L1",(1,2):"L1",(1,3):"L2",(1,4):"L3",(2,2):"L2",(2,3):"L2",(2,4):"L3",(3,3):"L3",(3,4):"L4",(4,4):"L4"}

fig, ax = plt.subplots(figsize=(5.2, 4))
data = np.ma.array(m.values, mask=mask)
cmap = plt.get_cmap("Blues").copy(); cmap.set_bad("#f3f3f3")
ax.imshow(data, cmap=cmap, vmin=0, vmax=m.values.max() * 1.1)
for i, a in enumerate(m.index):
    for j, p in enumerate(m.columns):
        if p >= a:
            v = m.loc[a, p]
            ax.text(j, i, f"{level[(a, p)]}\\n{v}", ha="center", va="center", fontsize=9,
                    color="white" if v > m.values.max() * 0.55 else "#191919")
ax.set_xticks(range(4), [f"P{p}" for p in m.columns]); ax.set_yticks(range(4), [f"A{a}" for a in m.index])
ax.set_xlabel("Potential severity"); ax.set_ylabel("Actual severity"); ax.grid(False)
ax.set_title("Classification matrix: incidents and investigation level")
plt.show()

share = (inc.potential_severity > inc.actual_severity).mean()
print(f"{share:.0%} of incidents had a potential severity above the actual outcome.")"""),
    code("""inc["days"] = (pd.to_datetime(inc.completed_on) - pd.to_datetime(inc.started_on)).dt.days
inc.groupby("investigation_level").agg(incidents=("incident_id", "count"), open=("completed_on", lambda s: s.isna().sum()),
    median_days=("days", "median"), p90_days=("days", lambda s: s.quantile(0.9))).round(1)"""),
    md("## 4. Flash alerts\n\nAn alert scoped to an equipment model only reaches vessels carrying that model. If the targeting works, model-scoped alerts should reach fewer vessels and be found applicable more often than class-wide or practice alerts."),
    code("""alerts = q(open((Path("..") / "data" / "queries.sql")).read().split(";")[5])
alerts"""),
    code("""rec = q("SELECT al.scope, r.result FROM alert_recipient r JOIN alert al USING(alert_id)")
tab = pd.crosstab(rec.scope, rec.result, normalize="index")[["Applicable", "Not applicable", "Pending"]]
fig, ax = plt.subplots(figsize=(8, 2.4))
left = np.zeros(len(tab))
for col, c in zip(tab.columns, [ORANGE, GREY, "#f2a600"]):
    ax.barh(tab.index, tab[col], left=left, color=c, label=col, height=0.55, edgecolor="white", linewidth=2)
    for y, (l, v) in enumerate(zip(left, tab[col])):
        if v > 0.06: ax.text(l + v / 2, y, f"{v:.0%}", ha="center", va="center", color="white" if col != "Pending" else "#0b0b0b", fontsize=8.5)
    left += tab[col].values
ax.set_xlim(0, 1); ax.xaxis.set_major_formatter(lambda x, _: f"{x:.0%}")
ax.legend(ncols=3, loc="upper center", bbox_to_anchor=(0.5, 1.35), frameon=False)
ax.set_title("Applicability check results by alert scope", pad=28); ax.grid(axis="y", visible=False)
plt.show()"""),
    code("""repeat = q(open((Path("..") / "data" / "queries.sql")).read().split(";")[4])
repeat.head(8)"""),
    md("## 5. Data quality\n\nEvery rule the process relies on, checked against the database. All counts should be zero."),
    code("""q(open((Path("..") / "data" / "queries.sql")).read().split(";")[9])"""),
    md("## 6. Key figures"),
    code("""open_ = acts.status.isin(["On track", "Overdue"])
od = acts.status == "Overdue"
closed = acts[acts.status == "Closed"]
print(f"Open actions: {open_.sum()} ({od.sum()} overdue, {od.sum() / open_.sum():.0%} of open)")
print(f"Median days to close: {(closed.closed_on - closed.created_on).dt.days.median():.0f}")
print(f"Actions postponed at least once: {(acts.postponements > 0).mean():.0%}")
worst = league.iloc[0]
print(f"Most overdue actions: {worst['name']} ({worst.actions_overdue} of {worst.actions_open} open)")
m_scope = alerts.set_index("scope")
print(f"Applicable rate, model-scoped alerts: {m_scope.loc['Equipment model', 'applicable_pct']}% "
      f"vs practice alerts: {m_scope.loc['Practice', 'applicable_pct']}%")"""),
]
nb.metadata["kernelspec"] = {"name": "python3", "display_name": "Python 3", "language": "python"}
out = ROOT / "notebooks" / "eda.ipynb"
NotebookClient(nb, timeout=180, kernel_name="python3", resources={"metadata": {"path": str(out.parent)}}).execute()
nbf.write(nb, out)
print("wrote", out)
