// Lightweight SVG charts with a shared hover tooltip. One y-axis per chart, thin marks,
// recessive grid, values in text inks.

const NS = "http://www.w3.org/2000/svg";
const tipEl = () => document.getElementById("tip");

export const tip = {
  show(html, e) {
    const t = tipEl();
    t.innerHTML = html;
    t.classList.add("is-on");
    tip.move(e);
  },
  move(e) {
    const t = tipEl();
    const pad = 14;
    let x = e.clientX + pad, y = e.clientY + pad;
    const r = t.getBoundingClientRect();
    if (x + r.width > window.innerWidth - 8) x = e.clientX - r.width - pad;
    if (y + r.height > window.innerHeight - 8) y = e.clientY - r.height - pad;
    t.style.left = `${x}px`;
    t.style.top = `${y}px`;
  },
  hide() { tipEl().classList.remove("is-on"); },
};

// Dark-mode sequential blue: near zero recedes into the surface, high values get lighter
export const SEQ = ["#0f2a47", "#0e3d7e", "#0f4a96", "#1757ac", "#1b64be", "#2370cd", "#257de0", "#338ced", "#519ced", "#6aabf1", "#84b9f3", "#9dc8f7"];
export function seqColor(v, max) {
  if (!v) return "#152230";
  const i = Math.min(SEQ.length - 1, Math.max(0, Math.round((v / max) * (SEQ.length - 1))));
  return SEQ[i];
}
export const seqInk = (v, max) => (v / max > 0.66 ? "#0b0b0b" : "#e9eef3");

function el(tag, attrs = {}, parent) {
  const n = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  if (parent) parent.appendChild(n);
  return n;
}

function niceMax(v) {
  if (v <= 0) return 1;
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  const m = v / p;
  const n = m <= 1 ? 1 : m <= 2 ? 2 : m <= 2.5 ? 2.5 : m <= 5 ? 5 : 10;
  return n * p;
}

function frame(host, width, height, m) {
  host.innerHTML = "";
  const svg = el("svg", { viewBox: `0 0 ${width} ${height}`, role: "img" }, host);
  const g = el("g", { transform: `translate(${m.l},${m.t})` }, svg);
  return { svg, g, w: width - m.l - m.r, h: height - m.t - m.b };
}

function yAxis(g, w, h, max, ticks = 4, fmt = (v) => v.toLocaleString("en-GB")) {
  for (let i = 0; i <= ticks; i++) {
    const v = (max / ticks) * i;
    const y = h - (v / max) * h;
    el("line", { x1: 0, x2: w, y1: y, y2: y, class: i === 0 ? "axis-line" : "grid-line" }, g);
    const t = el("text", { x: -8, y: y + 3.5, "text-anchor": "end", class: "num" }, g);
    t.textContent = fmt(v);
  }
}

function xLabels(g, cats, x, h, every = 1, fmt = (c) => c) {
  cats.forEach((c, i) => {
    if (i % every) return;
    const t = el("text", { x: x(i), y: h + 16, "text-anchor": "middle" }, g);
    t.textContent = fmt(c);
  });
}

const rr = (x, y, w, h, r) => {
  // rounded top corners only, anchored to the baseline
  r = Math.min(r, w / 2, h);
  if (h <= 0) return "";
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
};

export function legend(series) {
  return `<div class="chart-legend">${series.map((s) => `<span><i class="sw" style="background:${s.color}"></i>${s.name}</span>`).join("")}</div>`;
}

// Grouped vertical bars over categories (e.g. months)
export function groupedBars(host, { categories, series, height = 240, labelEvery = 1, xFmt, tipTitle = (c) => c }) {
  const width = Math.max(560, host.clientWidth || 700);
  const m = { l: 44, r: 10, t: 10, b: 26 };
  const { g, w, h } = frame(host, width, height, m);
  const max = niceMax(Math.max(1, ...series.flatMap((s) => s.values)));
  yAxis(g, w, h, max);
  const band = w / categories.length;
  const inner = Math.min(band * 0.8, 26 * series.length);
  const bw = Math.max(2, (inner - 2 * (series.length - 1)) / series.length);
  const x = (i) => i * band + band / 2;
  categories.forEach((c, i) => {
    series.forEach((s, j) => {
      const v = s.values[i];
      const bh = (v / max) * h;
      const bx = x(i) - inner / 2 + j * (bw + 2);
      el("path", { d: rr(bx, h - bh, bw, bh, Math.min(4, bw / 2)), fill: s.color }, g);
    });
    const hit = el("rect", { x: i * band, y: 0, width: band, height: h, class: "hit" }, g);
    hit.addEventListener("mousemove", (e) => tip.show(
      `<b>${tipTitle(c)}</b><br>${series.map((s) => `<span class="k"><i class="sw" style="background:${s.color}"></i> ${s.name}</span> <b class="num">${s.values[i].toLocaleString("en-GB")}</b>`).join("<br>")}`, e));
    hit.addEventListener("mouseleave", tip.hide);
  });
  xLabels(g, categories, x, h, labelEvery, xFmt);
}

// Multi-line chart with crosshair and direct end labels
export function lineChart(host, { categories, series, height = 240, labelEvery = 1, xFmt, yFmt, tipTitle = (c) => c, valueFmt }) {
  const width = Math.max(560, host.clientWidth || 700);
  const m = { l: 44, r: 96, t: 12, b: 26 };
  const { g, w, h } = frame(host, width, height, m);
  const vals = series.flatMap((s) => s.values.filter((v) => v != null));
  const max = niceMax(Math.max(1, ...vals));
  yAxis(g, w, h, max, 4, yFmt);
  const x = (i) => (categories.length === 1 ? w / 2 : (i / (categories.length - 1)) * w);
  const y = (v) => h - (v / max) * h;
  const vf = valueFmt || ((v) => v.toLocaleString("en-GB"));
  const ends = [];
  for (const s of series) {
    let d = "";
    s.values.forEach((v, i) => { if (v == null) return; d += `${d ? "L" : "M"}${x(i)},${y(v)}`; });
    el("path", { d, fill: "none", stroke: s.color, "stroke-width": 2, "stroke-linejoin": "round", "stroke-linecap": "round" }, g);
    const li = s.values.length - 1 - [...s.values].reverse().findIndex((v) => v != null);
    if (li >= 0 && li < s.values.length) ends.push({ s, y: y(s.values[li]), x: x(li) });
  }
  // direct labels at line ends, nudged apart
  ends.sort((a, b) => a.y - b.y);
  for (let i = 1; i < ends.length; i++) if (ends[i].y - ends[i - 1].y < 13) ends[i].y = ends[i - 1].y + 13;
  for (const e of ends) {
    el("circle", { cx: e.x, cy: y(e.s.values[e.s.values.length - 1] ?? 0), r: 3, fill: e.s.color }, g);
    const t = el("text", { x: w + 8, y: e.y + 4, class: "ink" }, g);
    t.textContent = e.s.name;
  }
  const cross = el("line", { y1: 0, y2: h, stroke: "#5b6b7b", "stroke-dasharray": "3 3", opacity: 0 }, g);
  const dots = series.map((s) => el("circle", { r: 4, fill: s.color, stroke: "#111b26", "stroke-width": 2, opacity: 0 }, g));
  const hit = el("rect", { x: 0, y: 0, width: w, height: h, class: "hit" }, g);
  hit.addEventListener("mousemove", (e) => {
    const r = hit.getBoundingClientRect();
    const i = Math.max(0, Math.min(categories.length - 1, Math.round(((e.clientX - r.left) / r.width) * (categories.length - 1))));
    cross.setAttribute("x1", x(i)); cross.setAttribute("x2", x(i)); cross.setAttribute("opacity", 1);
    series.forEach((s, j) => {
      const v = s.values[i];
      dots[j].setAttribute("opacity", v == null ? 0 : 1);
      if (v != null) { dots[j].setAttribute("cx", x(i)); dots[j].setAttribute("cy", y(v)); }
    });
    tip.show(`<b>${tipTitle(categories[i])}</b><br>${series.map((s) => `<span class="k"><i class="sw" style="background:${s.color}"></i> ${s.name}</span> <b class="num">${s.values[i] == null ? "–" : vf(s.values[i])}</b>`).join("<br>")}`, e);
  });
  hit.addEventListener("mouseleave", () => { cross.setAttribute("opacity", 0); dots.forEach((d) => d.setAttribute("opacity", 0)); tip.hide(); });
  xLabels(g, categories, x, h, labelEvery, xFmt);
}

// Horizontal bars, optionally segmented (2px surface gap between segments)
export function hBars(host, { items, rowH = 24, labelW = 150, valueFmt = (v) => v.toLocaleString("en-GB"), onClick, tipHtml }) {
  const width = Math.max(420, host.clientWidth || 520);
  const height = items.length * rowH + 8;
  const m = { l: labelW, r: 52, t: 4, b: 4 };
  const { g, w } = frame(host, width, height, m);
  const max = Math.max(1, ...items.map((it) => it.value));
  items.forEach((it, i) => {
    const y = i * rowH;
    const label = el("text", { x: -10, y: y + rowH / 2 + 4, "text-anchor": "end", class: "ink" }, g);
    label.textContent = it.label;
    const segs = it.segments || [{ value: it.value, color: it.color || "#338ced" }];
    let x = 0;
    const bh = Math.min(14, rowH - 8);
    segs.forEach((s, k) => {
      const sw = (s.value / max) * w;
      if (sw <= 0) return;
      const last = k === segs.length - 1 || segs.slice(k + 1).every((n) => !n.value);
      const width = Math.max(1, sw - (last ? 0 : 2));
      const r = last ? Math.min(4, width / 2) : 0;
      const yy = y + (rowH - bh) / 2;
      const d = `M${x},${yy}H${x + width - r}Q${x + width},${yy} ${x + width},${yy + r}V${yy + bh - r}Q${x + width},${yy + bh} ${x + width - r},${yy + bh}H${x}Z`;
      el("path", { d, fill: s.color }, g);
      x += sw;
    });
    const v = el("text", { x: (it.value / max) * w + 6, y: y + rowH / 2 + 4, class: "num" }, g);
    v.textContent = valueFmt(it.value);
    const hit = el("rect", { x: -labelW, y, width: w + labelW + 40, height: rowH, class: "hit" }, g);
    if (onClick) { hit.style.cursor = "pointer"; hit.addEventListener("click", () => onClick(it)); }
    hit.addEventListener("mousemove", (e) => tip.show(tipHtml ? tipHtml(it) : `<b>${it.label}</b><br>${valueFmt(it.value)}`, e));
    hit.addEventListener("mouseleave", tip.hide);
  });
}

// Heatmap grid (rows x cols) on the sequential ramp
export function heatmap(host, { rows, cols, values, cellH = 30, labelW = 130, tipHtml, onClick }) {
  const width = Math.max(480, host.clientWidth || 640);
  const headH = 64;
  const height = rows.length * cellH + headH + 4;
  const m = { l: labelW, r: 4, t: headH, b: 4 };
  const { g, w } = frame(host, width, height, m);
  const cw = w / cols.length;
  const max = Math.max(1, ...values.flat());
  cols.forEach((c, j) => {
    const t = el("text", { x: j * cw + cw / 2, y: -8, "text-anchor": "start", transform: `rotate(-38 ${j * cw + cw / 2} -8)` }, g);
    t.textContent = c;
  });
  rows.forEach((r, i) => {
    const t = el("text", { x: -10, y: i * cellH + cellH / 2 + 4, "text-anchor": "end", class: "ink" }, g);
    t.textContent = r;
    cols.forEach((c, j) => {
      const v = values[i][j];
      const rect = el("rect", { x: j * cw + 1, y: i * cellH + 1, width: cw - 2, height: cellH - 2, rx: 4, fill: seqColor(v, max) }, g);
      if (v) {
        const tt = el("text", { x: j * cw + cw / 2, y: i * cellH + cellH / 2 + 4, "text-anchor": "middle", class: "num" }, g);
        tt.textContent = v;
        tt.style.fill = seqInk(v, max);
      }
      rect.addEventListener("mousemove", (e) => tip.show(tipHtml ? tipHtml(r, c, v) : `<b>${r}</b> · ${c}<br>${v}`, e));
      rect.addEventListener("mouseleave", tip.hide);
      if (onClick) { rect.style.cursor = "pointer"; rect.addEventListener("click", () => onClick(r, c, v)); }
    });
  });
}
