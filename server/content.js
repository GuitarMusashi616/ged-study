// Loads test files from disk. Three kinds, each stored as <dir>/<subject>/<id>.json:
//   practice  -> content/practice     (released NAEP questions matched to the GED blueprint)
//   generated -> generated-tests      (AI-generated tests written by Claude, see generated-tests/README.md)
//   written   -> content/written      (typed-answer questions graded by AI)
import { readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export const KINDS = {
  practice: path.join(ROOT, "content", "practice"),
  generated: path.join(ROOT, "generated-tests"),
  written: path.join(ROOT, "content", "written"),
};

export const SUBJECTS = {
  math: "Mathematical Reasoning",
  rla: "Reasoning Through Language Arts",
  science: "Science",
  "social-studies": "Social Studies",
};

const ID_RE = /^[a-z0-9][a-z0-9-]{0,100}$/;

export function isValidRef(kind, subject, id) {
  return Object.hasOwn(KINDS, kind) && Object.hasOwn(SUBJECTS, subject) && typeof id === "string" && ID_RE.test(id);
}

function fileFor(kind, subject, id) {
  if (!isValidRef(kind, subject, id)) return null;
  const base = path.join(KINDS[kind], subject);
  const file = path.join(base, id + ".json");
  // ID_RE already forbids separators and dots; this is a second guard.
  if (path.dirname(file) !== base) return null;
  return file;
}

export async function loadTest(kind, subject, id) {
  const file = fileFor(kind, subject, id);
  if (!file) return null;
  try {
    const data = JSON.parse(await readFile(file, "utf8"));
    if (data.id !== id) data.id = id;
    data.kind = kind;
    data.subject = subject;
    return data;
  } catch (err) {
    if (err.code === "ENOENT") return null;
    throw err;
  }
}

function summarize(kind, subject, id, data, mtime) {
  const qs = Array.isArray(data.questions) ? data.questions : [];
  const types = {};
  for (const q of qs) types[q.type] = (types[q.type] || 0) + 1;
  return {
    id,
    kind,
    subject,
    title: String(data.title || id),
    description: String(data.description || ""),
    count: qs.length,
    types,
    timeMinutes: Number(data.timeMinutes) || null,
    createdAt: data.createdAt || (kind === "generated" ? mtime.toISOString() : null),
    generatedBy: data.generatedBy || null,
    difficulty: data.difficulty || null,
  };
}

export async function listTests() {
  const out = [];
  for (const [kind, dir] of Object.entries(KINDS)) {
    for (const subject of Object.keys(SUBJECTS)) {
      let names = [];
      try {
        names = await readdir(path.join(dir, subject));
      } catch (err) {
        if (err.code !== "ENOENT") throw err;
      }
      for (const name of names.sort()) {
        if (!name.endsWith(".json") || name.startsWith("_")) continue;
        const id = name.slice(0, -5);
        if (!ID_RE.test(id)) continue;
        const file = path.join(dir, subject, name);
        try {
          const [raw, st] = await Promise.all([readFile(file, "utf8"), stat(file)]);
          out.push(summarize(kind, subject, id, JSON.parse(raw), st.mtime));
        } catch (err) {
          out.push({ id, kind, subject, title: id, error: `Could not read ${kind}/${subject}/${name}: ${err.message}` });
        }
      }
    }
  }
  return out;
}

export async function findQuestion(kind, subject, testId, questionId) {
  const test = await loadTest(kind, subject, testId);
  if (!test) return null;
  const q = (test.questions || []).find((x) => x.id === questionId);
  if (!q) return null;
  const passage = q.passage && test.passages ? test.passages[q.passage] : null;
  return { test, question: q, passage };
}
