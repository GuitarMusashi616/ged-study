#!/usr/bin/env node
// Validates every test file: content/practice, generated-tests, content/written.
// Usage: node tools/validate.js [--quiet] [files...]
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SUBJECTS = ["math", "rla", "science", "social-studies"];
const DIRS = { practice: "content/practice", generated: "generated-tests", written: "content/written" };
const ID_RE = /^[a-z0-9][a-z0-9-]{0,100}$/;
const QID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,80}$/;

function unsafeHtml(html) {
  const s = String(html);
  if (/<\s*(script|iframe|object|embed|style|link|meta|form)\b/i.test(s)) return "contains a disallowed tag";
  if (/\son[a-z]+\s*=/i.test(s)) return "contains an event-handler attribute";
  if (/javascript:/i.test(s)) return "contains a javascript: URL";
  const imgs = [...s.matchAll(/<img[^>]*\bsrc="([^"]*)"/gi)].map((m) => m[1]);
  for (const src of imgs) if (!/^\/assets\/[A-Za-z0-9/_.-]+$/.test(src)) return `image src "${src}" must be under /assets/`;
  return null;
}

export function validateTest(data, { kind, subject, id }) {
  const errors = [];
  const warnings = [];
  const err = (m) => errors.push(m);
  if (!data || typeof data !== "object") return { errors: ["not a JSON object"], warnings };
  if (!data.title) err("missing title");
  if (!Array.isArray(data.questions) || !data.questions.length) err("questions must be a non-empty array");
  if (data.passages != null && (typeof data.passages !== "object" || Array.isArray(data.passages))) err("passages must be an object");
  for (const [pid, p] of Object.entries(data.passages || {})) {
    if (typeof p !== "string" || !p.trim()) err(`passage ${pid} is empty`);
    const u = unsafeHtml(p);
    if (u) err(`passage ${pid} ${u}`);
  }
  if (kind === "generated") {
    if (!data.generatedBy) warnings.push("generatedBy is missing");
    if (data.subject && data.subject !== subject) err(`subject "${data.subject}" doesn't match folder "${subject}"`);
  }
  const seen = new Set();
  const letters = {};
  (data.questions || []).forEach((q, i) => {
    const where = `question ${i + 1}${q && q.id ? ` (${q.id})` : ""}`;
    const e = (m) => err(`${where}: ${m}`);
    if (!q || typeof q !== "object") return e("not an object");
    if (!q.id || !QID_RE.test(q.id)) e("missing or invalid id");
    if (seen.has(q.id)) e("duplicate id");
    seen.add(q.id);
    if (typeof q.html !== "string" || !q.html.trim()) e("missing html");
    const u = unsafeHtml(q.html);
    if (u) e(`html ${u}`);
    if (q.passage && !(data.passages && data.passages[q.passage])) e(`passage "${q.passage}" not found`);
    if (kind !== "written" && !q.topic) e("missing topic");

    if (kind === "written") {
      if (q.type === "written") {
        if (!Array.isArray(q.rubric) || q.rubric.length < 2) e("rubric needs at least 2 levels");
        else if (q.maxScore !== q.rubric.length - 1) e("maxScore must equal rubric levels - 1");
      } else if (q.type === "essay") {
        if (!Array.isArray(q.traits) || q.traits.length !== 3) e("essay needs 3 traits");
        if (!q.passage) e("essay needs a passage");
      } else e(`type must be written or essay, got ${q.type}`);
      if (!Array.isArray(q.keyPoints) || !q.keyPoints.length) e("missing keyPoints");
      if (!q.modelAnswer) e("missing modelAnswer");
      return;
    }

    if (typeof q.explanation !== "string" || q.explanation.trim().length < 15) e("missing or too-short explanation");
    switch (q.type) {
      case "choice":
      case "multi": {
        if (!Array.isArray(q.choices) || q.choices.length < 2 || q.choices.length > 6) { e("choices must have 2-6 items"); break; }
        q.choices.forEach((c, k) => {
          if (typeof c !== "string" || !c.trim()) e(`choice ${k + 1} is empty`);
          const uc = unsafeHtml(c);
          if (uc) e(`choice ${k + 1} ${uc}`);
        });
        const norm = q.choices.map((c) => String(c).replace(/<(?!img)[^>]+>/g, "").replace(/\s+/g, " ").trim().toLowerCase());
        if (new Set(norm).size !== norm.length && !q.screenshot) e("duplicate choices");
        if (q.type === "choice") {
          if (!Number.isInteger(q.answer) || q.answer < 0 || q.answer >= q.choices.length) e("answer must be a valid choice index");
          else letters[q.answer] = (letters[q.answer] || 0) + 1;
        } else {
          if (!Array.isArray(q.answer) || !q.answer.length) e("multi answer must be a non-empty array");
          else {
            if (new Set(q.answer).size !== q.answer.length) e("multi answer has duplicates");
            if (q.answer.some((a) => !Number.isInteger(a) || a < 0 || a >= q.choices.length)) e("multi answer index out of range");
            if (q.answer.length === q.choices.length) e("multi answer can't be every choice");
          }
        }
        if (q.wrong != null) {
          for (const k of Object.keys(q.wrong)) {
            const n = Number(k);
            if (!Number.isInteger(n) || n < 0 || n >= q.choices.length) e(`wrong note key ${k} is not a choice index`);
            else if (q.type === "choice" ? n === q.answer : q.answer.includes(n)) e(`wrong note given for the correct choice ${k}`);
          }
        }
        break;
      }
      case "number": {
        const ans = Array.isArray(q.answer) ? q.answer : [q.answer];
        if (!ans.length || ans.some((a) => typeof a !== "number" || !Number.isFinite(a))) e("number answer must be a finite number");
        if (q.tolerance != null && !(q.tolerance >= 0)) e("tolerance must be >= 0");
        break;
      }
      case "dropdown": {
        if (!Array.isArray(q.blanks) || !q.blanks.length) { e("dropdown needs blanks"); break; }
        q.blanks.forEach((b, k) => {
          if (!q.html.includes(`[[${k + 1}]]`)) e(`html is missing placeholder [[${k + 1}]]`);
          if (!Array.isArray(b.options) || b.options.length < 2) e(`blank ${k + 1} needs at least 2 options`);
          else if (!Number.isInteger(b.answer) || b.answer < 0 || b.answer >= b.options.length) e(`blank ${k + 1} answer out of range`);
          else if (new Set(b.options).size !== b.options.length) e(`blank ${k + 1} has duplicate options`);
        });
        const extra = [...q.html.matchAll(/\[\[(\d+)\]\]/g)].map((m) => Number(m[1])).filter((n) => n > q.blanks.length);
        if (extra.length) e(`placeholder [[${extra[0]}]] has no blank`);
        break;
      }
      default:
        e(`unknown type "${q.type}"`);
    }
    if (q.chart) {
      const c = q.chart;
      if (!["bar", "line", "scatter"].includes(c.type)) e("chart.type must be bar, line or scatter");
      else if (c.type === "scatter") {
        if (!Array.isArray(c.points) || !c.points.every((p) => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite))) e("scatter chart needs points [[x,y],...]");
      } else if (!Array.isArray(c.labels) || !Array.isArray(c.series) || !c.series.every((s) => Array.isArray(s.values) && s.values.length === c.labels.length && s.values.every(Number.isFinite))) {
        e("chart series values must match labels and be numbers");
      }
    }
  });
  if (kind === "generated") {
    const total = Object.values(letters).reduce((a, b) => a + b, 0);
    const max = Math.max(0, ...Object.values(letters));
    if (total >= 10 && max / total > 0.4) warnings.push(`answer letters are unbalanced: ${JSON.stringify(Object.fromEntries(Object.entries(letters).map(([k, v]) => ["ABCDEF"[k], v])))}`);
  }
  return { errors, warnings };
}

async function listFiles() {
  const files = [];
  for (const [kind, dir] of Object.entries(DIRS)) {
    for (const subject of SUBJECTS) {
      let names = [];
      try { names = await readdir(path.join(ROOT, dir, subject)); } catch (e) { if (e.code !== "ENOENT") throw e; }
      for (const n of names) if (n.endsWith(".json") && !n.startsWith("_")) files.push({ kind, subject, id: n.slice(0, -5), file: path.join(ROOT, dir, subject, n) });
    }
  }
  return files;
}

export async function validateAll() {
  const out = [];
  for (const f of await listFiles()) {
    let data = null;
    let errors = [], warnings = [];
    if (!ID_RE.test(f.id)) errors.push("file name must be lowercase letters, digits and dashes");
    try {
      data = JSON.parse(await readFile(f.file, "utf8"));
      const r = validateTest(data, f);
      errors.push(...r.errors);
      warnings.push(...r.warnings);
    } catch (e) {
      errors.push("invalid JSON: " + e.message);
    }
    out.push({ ...f, count: data?.questions?.length || 0, errors, warnings });
  }
  return out;
}

if (import.meta.url === pathToFileURL(process.argv[1] || "").href) {
  const quiet = process.argv.includes("--quiet");
  const res = await validateAll();
  let bad = 0;
  for (const r of res) {
    const rel = path.relative(ROOT, r.file);
    if (r.errors.length) {
      bad++;
      console.log(`✗ ${rel}`);
      r.errors.forEach((e) => console.log("    error: " + e));
    } else if (!quiet) console.log(`✓ ${rel} (${r.count} questions)`);
    r.warnings.forEach((w) => console.log("    warning: " + w));
  }
  console.log(`\n${res.length} files, ${res.reduce((a, r) => a + r.count, 0)} questions, ${bad} with errors.`);
  process.exit(bad ? 1 : 0);
}
