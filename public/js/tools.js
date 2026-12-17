// On-screen calculator (a simplified scientific calculator in the spirit of the TI-30XS
// allowed on the GED) and the GED Mathematical Reasoning formula sheet.
import { h, clear } from "./dom.js";

// ---------- safe expression evaluator (no eval) ----------
const FUNCS = { sqrt: Math.sqrt, abs: Math.abs, sin: (x) => Math.sin((x * Math.PI) / 180), cos: (x) => Math.cos((x * Math.PI) / 180), tan: (x) => Math.tan((x * Math.PI) / 180), log: Math.log10, ln: Math.log };

export function tokenize(src) {
  const s = src.replace(/×/g, "*").replace(/÷/g, "/").replace(/−/g, "-").replace(/√/g, "sqrt").replace(/π/g, "pi");
  const out = [];
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (/\s/.test(c)) { i++; continue; }
    const num = s.slice(i).match(/^(\d+\.?\d*|\.\d+)(e[-+]?\d+)?/i);
    if (num) { out.push({ t: "num", v: Number(num[0]) }); i += num[0].length; continue; }
    const id = s.slice(i).match(/^[a-z]+/i);
    if (id) {
      const w = id[0].toLowerCase();
      if (w === "pi") out.push({ t: "num", v: Math.PI });
      else if (w === "ans") out.push({ t: "ans" });
      else if (FUNCS[w]) out.push({ t: "fn", v: w });
      else throw new Error("Unknown: " + w);
      i += w.length;
      continue;
    }
    if ("+-*/^()%!".includes(c)) { out.push({ t: "op", v: c }); i++; continue; }
    throw new Error("Unexpected " + c);
  }
  return out;
}

export function evaluate(src, ans = 0) {
  const toks = tokenize(src).map((t) => (t.t === "ans" ? { t: "num", v: ans } : t));
  let pos = 0;
  const peek = () => toks[pos];
  const take = () => toks[pos++];
  function expr() {
    let v = term();
    while (peek() && peek().t === "op" && "+-".includes(peek().v)) v = take().v === "+" ? v + term() : v - term();
    return v;
  }
  function term() {
    let v = unary();
    for (;;) {
      const p = peek();
      if (p && p.t === "op" && "*/".includes(p.v)) {
        take();
        const r = unary();
        v = p.v === "*" ? v * r : v / r;
      } else if (p && (p.t === "num" || p.t === "fn" || (p.t === "op" && p.v === "("))) {
        v *= unary(); // implicit multiplication: 2(3), 2pi, 3sqrt(4)
      } else return v;
    }
  }
  function unary() {
    const p = peek();
    if (p && p.t === "op" && (p.v === "-" || p.v === "+")) { take(); const v = unary(); return p.v === "-" ? -v : v; }
    return power();
  }
  function power() {
    let b = postfix();
    if (peek() && peek().t === "op" && peek().v === "^") { take(); return b ** unary(); }
    return b;
  }
  function postfix() {
    let v = atom();
    while (peek() && peek().t === "op" && (peek().v === "%" || peek().v === "!")) {
      const o = take().v;
      if (o === "%") v = v / 100;
      else {
        if (v < 0 || v > 170 || !Number.isInteger(v)) throw new Error("Bad factorial");
        let f = 1;
        for (let k = 2; k <= v; k++) f *= k;
        v = f;
      }
    }
    return v;
  }
  function atom() {
    const t = take();
    if (!t) throw new Error("Incomplete");
    if (t.t === "num") return t.v;
    if (t.t === "fn") {
      const a = peek() && peek().v === "(" ? atom() : postfix();
      return FUNCS[t.v](a);
    }
    if (t.t === "op" && t.v === "(") {
      const v = expr();
      if (peek() && peek().v === ")") take();
      return v;
    }
    throw new Error("Syntax error");
  }
  const v = expr();
  if (pos < toks.length) throw new Error("Syntax error");
  if (!Number.isFinite(v)) throw new Error("Math error");
  return v;
}

function fmt(v) {
  if (Math.abs(v) >= 1e12 || (Math.abs(v) < 1e-9 && v !== 0)) return v.toExponential(6);
  return String(Math.round(v * 1e10) / 1e10);
}

// ---------- floating calculator ----------
let calcEl = null;

export function toggleCalculator() {
  if (calcEl) { calcEl.remove(); calcEl = null; return; }
  let expr = "";
  let ans = 0;
  let shown = "0";
  const exprEl = h("div", { class: "expr", "aria-live": "off" });
  const valEl = h("div", { class: "val", "aria-live": "polite" }, "0");
  const update = () => { exprEl.textContent = expr || " "; valEl.textContent = shown; };
  const press = (k) => {
    if (k === "AC") { expr = ""; shown = "0"; }
    else if (k === "⌫") expr = expr.slice(0, -1);
    else if (k === "=") {
      if (!expr) return;
      try { ans = evaluate(expr, ans); shown = fmt(ans); expr = ""; }
      catch (e) { shown = e.message; }
    } else if (k === "x²") expr += "^2";
    else if (k === "xʸ") expr += "^";
    else if (k === "√") expr += "√(";
    else if (k === "(−)") expr += "-";
    else if (k === "1/x") expr = expr ? `1/(${expr})` : "1/";
    else if (k === "ans") expr += "ans";
    else expr += k;
    if (k !== "=" && k !== "AC") {
      try { shown = expr ? fmt(evaluate(expr, ans)) : "0"; } catch { /* incomplete while typing */ }
    }
    update();
  };
  const keys = [
    ["AC", "fn"], ["⌫", "fn"], ["(", "op"], [")", "op"], ["÷", "op"],
    ["x²", "fn"], ["7", "num"], ["8", "num"], ["9", "num"], ["×", "op"],
    ["xʸ", "fn"], ["4", "num"], ["5", "num"], ["6", "num"], ["−", "op"],
    ["√", "fn"], ["1", "num"], ["2", "num"], ["3", "num"], ["+", "op"],
    ["π", "fn"], ["0", "num"], [".", "num"], ["(−)", "fn"], ["=", "eq"],
    ["%", "fn"], ["1/x", "fn"], ["ans", "fn"], ["!", "fn"], ["^", "fn"],
  ];
  const pad = h("div", { class: "calc-keys" }, keys.map(([k, c]) => h("button", { type: "button", class: c, onclick: () => press(k), "aria-label": k === "⌫" ? "Delete" : k === "(−)" ? "Negative" : k }, k)));
  const onKey = (e) => {
    if (!calcEl || !calcEl.contains(document.activeElement)) return;
    const map = { Enter: "=", "=": "=", Backspace: "⌫", Escape: "AC", "*": "×", "/": "÷", "-": "−" };
    const k = map[e.key] || (/^[0-9.+()^%!]$/.test(e.key) ? e.key : null);
    if (k) { e.preventDefault(); press(k); }
  };
  const head = h("div", { class: "floating-head" }, h("b", {}, "Calculator"), h("span", { class: "small muted" }, "drag to move"), h("button", { class: "icon-btn", type: "button", "aria-label": "Close calculator", onclick: () => toggleCalculator() }, "✕"));
  calcEl = h("section", { class: "floating", "aria-label": "Calculator", tabindex: "-1", onkeydown: onKey },
    head,
    h("div", { class: "calc" }, h("div", { class: "calc-display" }, exprEl, valEl), pad,
      h("p", { class: "small muted", style: { margin: 0 } }, "Type on your keyboard too. Trig uses degrees.")));
  draggable(calcEl, head);
  document.getElementById("float-root").append(calcEl);
  calcEl.focus();
}

function draggable(box, handle) {
  let sx, sy, ox, oy;
  handle.addEventListener("pointerdown", (e) => {
    if (e.target.closest("button")) return;
    const r = box.getBoundingClientRect();
    sx = e.clientX; sy = e.clientY; ox = r.left; oy = r.top;
    handle.setPointerCapture(e.pointerId);
  });
  handle.addEventListener("pointermove", (e) => {
    if (sx == null) return;
    const x = Math.max(0, Math.min(window.innerWidth - 80, ox + e.clientX - sx));
    const y = Math.max(0, Math.min(window.innerHeight - 40, oy + e.clientY - sy));
    Object.assign(box.style, { left: x + "px", top: y + "px", right: "auto", bottom: "auto" });
  });
  handle.addEventListener("pointerup", () => (sx = null));
}

export function closeTools() {
  if (calcEl) { calcEl.remove(); calcEl = null; }
}

// ---------- formula sheet ----------
const SHEET = [
  ["Area", [["Parallelogram", "A = bh"], ["Trapezoid", "A = ½h(b₁ + b₂)"], ["Triangle", "A = ½bh"], ["Circle", "A = πr²"], ["Rectangle", "A = lw"]]],
  ["Perimeter & circles", [["Rectangle", "P = 2l + 2w"], ["Circumference", "C = 2πr  or  C = πd"], ["π", "≈ 3.14"]]],
  ["Surface area (SA) & volume (V)", [
    ["Rectangular / right prism", "SA = ph + 2B    V = Bh"],
    ["Cylinder", "SA = 2πrh + 2πr²    V = πr²h"],
    ["Pyramid", "SA = ½ps + B    V = ⅓Bh"],
    ["Cone", "SA = πrs + πr²    V = ⅓πr²h"],
    ["Sphere", "SA = 4πr²    V = ⁴⁄₃πr³"],
    ["Key", "p = perimeter of base, B = area of base, s = slant height"],
  ]],
  ["Data", [["Mean", "sum of values ÷ number of values"], ["Median", "middle value of an odd number of ordered values, or the mean of the two middle values of an even number"]]],
  ["Algebra", [
    ["Slope of a line", "m = (y₂ − y₁) / (x₂ − x₁)"],
    ["Slope-intercept form", "y = mx + b"],
    ["Point-slope form", "y − y₁ = m(x − x₁)"],
    ["Standard form of a quadratic", "y = ax² + bx + c"],
    ["Quadratic formula", "x = (−b ± √(b² − 4ac)) / 2a"],
    ["Pythagorean theorem", "a² + b² = c²"],
    ["Simple interest", "I = prt  (p = principal, r = rate, t = time)"],
  ]],
  ["Also on the official sheet", [["Distance", "d = rt (distance = rate × time)"], ["Total cost", "total cost = (number of units) × (price per unit)"]]],
];

export function showFormulaSheet() {
  let dlg = document.getElementById("formula-sheet");
  if (!dlg) {
    dlg = h("dialog", { class: "sheet", id: "formula-sheet", "aria-labelledby": "fs-title" },
      h("div", { class: "sheet-head" }, h("h2", { id: "fs-title" }, "Mathematical Reasoning formula sheet"), h("button", { class: "icon-btn", type: "button", "aria-label": "Close", onclick: () => dlg.close() }, "✕")),
      h("div", { class: "sheet-body" },
        h("p", { class: "small muted" }, "The GED math test gives you a formula sheet like this one. You need to know which formula to use; you don't need to memorize them."),
        h("div", { class: "formula-grid" }, SHEET.map(([title, rows]) => h("div", {}, h("h3", {}, title), h("dl", {}, rows.flatMap(([a, b]) => [h("dt", {}, a), h("dd", {}, b.split(/\s{3,}/).map((line) => h("span", { class: "fline" }, line)))])))))));
    dlg.addEventListener("click", (e) => { if (e.target === dlg) dlg.close(); });
    document.body.append(dlg);
  }
  dlg.showModal();
}

export function toolButtons(subject) {
  if (subject !== "math" && subject !== "science") return null;
  return h("span", { class: "row" },
    h("button", { class: "btn small tool-btn", type: "button", onclick: toggleCalculator, title: "Calculator", "aria-label": "Calculator" }, h("span", { "aria-hidden": "true" }, "🧮"), h("span", { class: "lbl" }, "Calculator")),
    subject === "math" ? h("button", { class: "btn small tool-btn", type: "button", onclick: showFormulaSheet, title: "Formula sheet", "aria-label": "Formula sheet" }, h("span", { "aria-hidden": "true" }, "📐"), h("span", { class: "lbl" }, "Formula sheet")) : null);
}

export { clear };
