// Small DOM helpers and the HTML sanitizer used for every piece of question content.

export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === "class") el.className = v;
    else if (k === "text") el.textContent = v;
    else if (k === "html") el.append(sanitize(v));
    else if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === "dataset") Object.assign(el.dataset, v);
    else if (k === "style" && typeof v === "object") Object.assign(el.style, v);
    else if (v === true) el.setAttribute(k, "");
    else el.setAttribute(k, String(v));
  }
  append(el, children);
  return el;
}

function append(el, children) {
  for (const c of children.flat(Infinity)) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
}

export function clear(el) {
  while (el.firstChild) el.firstChild.remove();
  return el;
}

// Replace an element's contents. Like h(), nested arrays are flattened and null/false skipped.
export function fill(el, ...children) {
  clear(el);
  append(el, children);
  return el;
}

const ALLOWED = new Set([
  "div", "span", "p", "br", "b", "strong", "i", "em", "u", "sup", "sub", "small", "table", "thead", "tbody", "tfoot",
  "tr", "td", "th", "caption", "ul", "ol", "li", "img", "blockquote", "pre", "code", "h3", "h4", "h5", "section", "hr",
  "math", "mrow", "mi", "mn", "mo", "mfrac", "msup", "msub", "msqrt", "mroot", "mtext", "mspace", "mtable", "mtr", "mtd",
  "mstyle", "mfenced", "munder", "mover", "munderover", "msubsup", "menclose", "mpadded", "semantics", "annotation",
]);
const ATTRS = {
  img: ["src", "alt", "width", "height"],
  td: ["colspan", "rowspan"],
  th: ["colspan", "rowspan", "scope"],
  ol: ["start", "type"],
  mo: ["stretchy", "form", "fence", "separator"],
  mfrac: ["linethickness"],
  mstyle: ["displaystyle", "mathvariant"],
  mi: ["mathvariant"],
  menclose: ["notation"],
  math: ["display"],
};
const CLASS_OK = /^(naep-[a-z_]+|essay-source|byline|frac|num|den|blank|nowrap|center|underline|answer-line)$/;
const DROP_WITH_CONTENT = new Set(["script", "style", "iframe", "object", "embed", "template", "noscript", "svg", "video", "audio", "form", "input", "button", "textarea", "select", "link", "meta"]);

// Allow-list sanitizer: anything not listed is unwrapped (text kept) or dropped (scripts etc.).
export function sanitize(html) {
  const doc = new DOMParser().parseFromString(`<body>${String(html ?? "")}</body>`, "text/html");
  const frag = document.createDocumentFragment();
  for (const n of [...doc.body.childNodes]) {
    const c = cleanNode(n);
    if (c) frag.append(c);
  }
  return frag;
}

function cleanNode(n) {
  if (n.nodeType === Node.TEXT_NODE) return document.createTextNode(n.nodeValue);
  if (n.nodeType !== Node.ELEMENT_NODE) return null;
  const tag = n.localName;
  if (DROP_WITH_CONTENT.has(tag)) return null;
  const kids = [...n.childNodes].map(cleanNode).filter(Boolean);
  if (!ALLOWED.has(tag)) {
    const f = document.createDocumentFragment();
    f.append(...kids);
    return f;
  }
  const isMath = n.namespaceURI === "http://www.w3.org/1998/Math/MathML";
  const el = isMath ? document.createElementNS("http://www.w3.org/1998/Math/MathML", tag) : document.createElement(tag);
  for (const a of ATTRS[tag] || []) {
    const v = n.getAttribute(a);
    if (v == null) continue;
    if (tag === "img" && a === "src") {
      if (!/^\/assets\/[A-Za-z0-9/_.-]+$/.test(v) || v.includes("..")) continue;
      // Content stores site-absolute "/assets/…"; load it relative to the page so the
      // static build also works from a subpath (e.g. username.github.io/ged-study/).
      el.setAttribute(a, v.slice(1));
      continue;
    }
    el.setAttribute(a, v);
  }
  const cls = (n.getAttribute("class") || "").split(/\s+/).filter((c) => CLASS_OK.test(c));
  if (cls.length) el.setAttribute("class", cls.join(" "));
  if (tag === "img") {
    el.setAttribute("loading", "lazy");
    if (!el.hasAttribute("alt")) el.setAttribute("alt", "");
    if (!el.getAttribute("src")) return null;
  }
  el.append(...kids);
  return el;
}

export function textOf(html) {
  const frag = sanitize(html);
  const d = document.createElement("div");
  d.append(frag);
  d.querySelectorAll("img").forEach((i) => i.replaceWith(i.alt ? ` [${i.alt}] ` : " [image] "));
  d.querySelectorAll("p, div, li, br, tr, td, th, h3, h4, h5, blockquote").forEach((el) => el.after(" "));
  return d.textContent.replace(/\s+/g, " ").trim();
}

export function fmtDate(iso) {
  try {
    // A bare "YYYY-MM-DD" is parsed as UTC midnight, which shows as the day before in the
    // Americas. Treat it as a local calendar date instead.
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || "");
    const d = m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : new Date(iso);
    return d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
  } catch {
    return "";
  }
}

export function fmtDuration(ms) {
  const s = Math.max(0, Math.round(ms / 1000));
  const hh = Math.floor(s / 3600), mm = Math.floor((s % 3600) / 60), ss = s % 60;
  return (hh ? hh + ":" + String(mm).padStart(2, "0") : mm) + ":" + String(ss).padStart(2, "0");
}

export function announce(msg) {
  let live = document.getElementById("live-region");
  if (!live) {
    live = h("div", { id: "live-region", class: "visually-hidden", "aria-live": "polite" });
    document.body.append(live);
  }
  live.textContent = "";
  setTimeout(() => (live.textContent = msg), 30);
}

export function shuffle(arr, rand = Math.random) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export const LETTERS = "ABCDEFGH";

// "Focus mode" hides the phone tab bar while a test, Learn round or written prompt is open,
// so the answer buttons can sit at the bottom of the screen. Reset on every route change.
export function focusMode(on) {
  document.body.classList.toggle("focus-mode", Boolean(on));
}

export const isNarrow = () => window.matchMedia("(max-width: 900px)").matches;
