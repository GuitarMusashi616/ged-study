// Renders the simple chart specs used in generated questions as accessible inline SVG.
// spec: { type: "bar"|"line"|"scatter", title, xLabel, yLabel, labels: [..], series: [{ name, values: [..] }],
//         points: [[x, y], ...] (scatter), yMin, yMax, yStep }
import { h } from "./dom.js";

const NS = "http://www.w3.org/2000/svg";
const COLORS = ["#2f55c9", "#d0632b", "#1c8a63", "#8a3fb8"];

function s(tag, attrs = {}, text) {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v != null) el.setAttribute(k, String(v));
  if (text != null) el.textContent = String(text);
  return el;
}

function niceStep(range, target = 5) {
  const raw = range / target;
  const mag = 10 ** Math.floor(Math.log10(raw || 1));
  const n = raw / mag;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * mag;
}

function fmt(v) {
  return Math.abs(v) >= 10000 ? v.toLocaleString() : String(Math.round(v * 1000) / 1000);
}

export function renderChart(spec) {
  // On phones, draw on a narrower canvas so the text isn't shrunk to an unreadable size.
  const narrow = typeof window !== "undefined" && window.matchMedia && window.matchMedia("(max-width: 640px)").matches;
  const W = narrow ? 360 : 600, H = narrow ? 300 : 340;
  const m = { l: narrow ? 52 : 64, r: narrow ? 10 : 18, t: spec.title ? 34 : 14, b: spec.xLabel ? 62 : 44 };
  const pw = W - m.l - m.r, ph = H - m.t - m.b;
  const series = spec.series || [];
  const isScatter = spec.type === "scatter";
  const allY = isScatter ? (spec.points || []).map((p) => p[1]) : series.flatMap((x) => x.values);
  let yMin = spec.yMin ?? Math.min(0, ...allY);
  let yMax = spec.yMax ?? Math.max(...allY);
  const step = spec.yStep || niceStep(yMax - yMin);
  yMax = Math.ceil(yMax / step) * step;
  yMin = Math.floor(yMin / step) * step;
  const Y = (v) => m.t + ph - ((v - yMin) / (yMax - yMin || 1)) * ph;

  const svg = s("svg", { viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": spec.title || "Chart" });
  if (spec.title) svg.append(s("text", { x: W / 2, y: 20, "text-anchor": "middle", class: "title" }, spec.title));
  for (let v = yMin; v <= yMax + 1e-9; v += step) {
    svg.append(s("line", { x1: m.l, x2: W - m.r, y1: Y(v), y2: Y(v), class: "grid" }));
    svg.append(s("text", { x: m.l - 8, y: Y(v) + 4, "text-anchor": "end" }, fmt(v)));
  }
  svg.append(s("line", { x1: m.l, x2: m.l, y1: m.t, y2: m.t + ph, class: "axis" }));
  svg.append(s("line", { x1: m.l, x2: W - m.r, y1: m.t + ph, y2: m.t + ph, class: "axis" }));
  if (spec.yLabel) svg.append(s("text", { x: 16, y: m.t + ph / 2, "text-anchor": "middle", transform: `rotate(-90 16 ${m.t + ph / 2})` }, spec.yLabel));
  if (spec.xLabel) svg.append(s("text", { x: m.l + pw / 2, y: H - 10, "text-anchor": "middle" }, spec.xLabel));

  if (isScatter) {
    const xs = spec.points.map((p) => p[0]);
    let xMin = spec.xMin ?? Math.min(...xs), xMax = spec.xMax ?? Math.max(...xs);
    const xStep = spec.xStep || niceStep(xMax - xMin);
    xMin = Math.floor(xMin / xStep) * xStep;
    xMax = Math.ceil(xMax / xStep) * xStep;
    const X = (v) => m.l + ((v - xMin) / (xMax - xMin || 1)) * pw;
    for (let v = xMin; v <= xMax + 1e-9; v += xStep) svg.append(s("text", { x: X(v), y: m.t + ph + 18, "text-anchor": "middle" }, fmt(v)));
    for (const [x, y] of spec.points) svg.append(s("circle", { cx: X(x), cy: Y(y), r: 4.5, fill: COLORS[0], "fill-opacity": 0.85 }));
  } else {
    const labels = spec.labels || [];
    const n = labels.length;
    const band = pw / Math.max(n, 1);
    labels.forEach((lab, i) => {
      const x = m.l + band * (i + 0.5);
      const t = s("text", { x, y: m.t + ph + 18, "text-anchor": "middle" });
      // Wrap a label onto two lines when it's wider than its slot (about 6.5px per character).
      const words = String(lab).split(" ");
      if (String(lab).length * 6.5 > band * 0.95 && words.length > 1) {
        const half = Math.ceil(words.length / 2);
        [words.slice(0, half).join(" "), words.slice(half).join(" ")].forEach((line, k) => t.append(s("tspan", { x, dy: k ? 13 : 0 }, line)));
      } else t.textContent = lab;
      svg.append(t);
    });
    if (spec.type === "line") {
      series.forEach((se, k) => {
        const pts = se.values.map((v, i) => [m.l + band * (i + 0.5), Y(v)]);
        svg.append(s("polyline", { points: pts.map((p) => p.join(",")).join(" "), fill: "none", stroke: COLORS[k % 4], "stroke-width": 2.5 }));
        pts.forEach(([x, y]) => svg.append(s("circle", { cx: x, cy: y, r: 4, fill: COLORS[k % 4] })));
      });
    } else {
      const k = series.length || 1;
      const bw = Math.min(46, (band * 0.72) / k);
      series.forEach((se, j) => {
        se.values.forEach((v, i) => {
          const x = m.l + band * (i + 0.5) - (bw * k) / 2 + j * bw;
          svg.append(s("rect", { x, y: Math.min(Y(v), Y(0)), width: bw - 2, height: Math.abs(Y(0) - Y(v)), fill: COLORS[j % 4], rx: 2 }));
        });
      });
    }
    if (series.length > 1) {
      series.forEach((se, j) => {
        const x = m.l + 10 + j * (narrow ? 120 : 150);
        svg.append(s("rect", { x, y: H - 26, width: 12, height: 12, fill: COLORS[j % 4], rx: 2 }));
        svg.append(s("text", { x: x + 18, y: H - 16, class: "legend" }, se.name));
      });
    }
  }

  // text alternative: the same data as a table
  const table = h("table", {},
    h("thead", {}, h("tr", {}, isScatter ? [h("th", {}, spec.xLabel || "x"), h("th", {}, spec.yLabel || "y")] : [h("th", {}, spec.xLabel || ""), ...series.map((x) => h("th", {}, x.name || spec.yLabel || "Value"))])),
    h("tbody", {}, isScatter
      ? spec.points.map((p) => h("tr", {}, h("td", {}, fmt(p[0])), h("td", {}, fmt(p[1]))))
      : (spec.labels || []).map((lab, i) => h("tr", {}, h("td", {}, lab), ...series.map((x) => h("td", {}, fmt(x.values[i])))))));
  return h("figure", { class: "chart" }, svg, h("details", { class: "small" }, h("summary", {}, "Show data as a table"), table));
}
