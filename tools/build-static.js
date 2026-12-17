#!/usr/bin/env node
// Builds a static copy of the site into dist/ for GitHub Pages (or any static host).
// Practice tests, Learn mode, AI-generated tests and written prompts all work there;
// AI grading needs the local server (npm start) and is turned off in this build.
// Usage: node tools/build-static.js [outDir]
import { cp, mkdir, readFile, rm, writeFile, readdir } from "node:fs/promises";
import path from "node:path";
import { ROOT, listTests, loadTest, SUBJECTS } from "../server/content.js";

const OUT = path.resolve(ROOT, process.argv[2] || "dist");
const FONTS = path.join(ROOT, "node_modules", "@fontsource", "atkinson-hyperlegible", "files");
const FONT_FILES = ["400-normal", "400-italic", "700-normal", "700-italic"].map((v) => `atkinson-hyperlegible-latin-${v}.woff2`);

if (path.relative(ROOT, OUT).startsWith("..") || OUT === ROOT) throw new Error(`Refusing to build outside the project: ${OUT}`);

await rm(OUT, { recursive: true, force: true });
await cp(path.join(ROOT, "public"), OUT, { recursive: true });

await mkdir(path.join(OUT, "fonts"), { recursive: true });
const available = new Set(await readdir(FONTS));
for (const f of FONT_FILES) {
  if (!available.has(f)) throw new Error(`Missing font file ${f}. Run npm install first.`);
  await cp(path.join(FONTS, f), path.join(OUT, "fonts", f));
}

const tests = await listTests();
await mkdir(path.join(OUT, "data"), { recursive: true });
await writeFile(path.join(OUT, "data", "tests.json"), JSON.stringify({ subjects: SUBJECTS, tests }));
let n = 0;
for (const t of tests) {
  const data = await loadTest(t.kind, t.subject, t.id);
  if (!data) throw new Error(`Couldn't load ${t.kind}/${t.subject}/${t.id}`);
  const dir = path.join(OUT, "data", t.kind, t.subject);
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, `${t.id}.json`), JSON.stringify(data));
  n++;
}

const indexFile = path.join(OUT, "index.html");
const html = await readFile(indexFile, "utf8");
if (!html.includes('<meta name="ged-mode" content="server">')) throw new Error("index.html is missing the ged-mode meta tag");
await writeFile(indexFile, html.replace('<meta name="ged-mode" content="server">', '<meta name="ged-mode" content="static">'));
await writeFile(path.join(OUT, ".nojekyll"), "");

console.log(`Static site written to ${path.relative(ROOT, OUT) || "."}/ (${n} tests).`);
