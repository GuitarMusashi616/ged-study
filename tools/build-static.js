#!/usr/bin/env node
// Builds a static copy of the site into dist/ for GitHub Pages (or any static host).
// Everything works there. AI grading runs in the browser: with the student's own API key
// (sent only to Anthropic, OpenAI, or OpenRouter) or by handing the request to their Claude/ChatGPT app.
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
const demoKey = process.env.OPENROUTER_DEMO_API_KEY?.trim() || "";
if (demoKey && !/^sk-or-v1-[A-Za-z0-9_-]{11,391}$/.test(demoKey)) {
  throw new Error("OPENROUTER_DEMO_API_KEY is not a valid OpenRouter key");
}
// The demo credential is deliberately public in the generated static page.
const demoMeta = demoKey ? `\n  <meta name="ged-openrouter-demo-key" content="${demoKey}">` : "";
if (!html.includes('<meta name="ged-mode" content="server">')) throw new Error("index.html is missing the ged-mode meta tag");
if (!html.includes('<meta charset="utf-8">')) throw new Error("index.html is missing the charset meta tag (the security policy goes after it)");
// GitHub Pages can't send security headers, so set the policy in the page. The only outside
// hosts the page may talk to are the AI APIs, which limits where an API key could ever go.
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data:",
  "font-src 'self'",
  "connect-src 'self' https://api.anthropic.com https://api.openai.com https://openrouter.ai",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
].join("; ");
await writeFile(indexFile, html
  .replace('<meta name="ged-mode" content="server">', `<meta name="ged-mode" content="static">${demoMeta}`)
  .replace('<meta charset="utf-8">', `<meta charset="utf-8">\n  <meta http-equiv="Content-Security-Policy" content="${CSP}">\n  <meta name="referrer" content="no-referrer">`));
await writeFile(path.join(OUT, ".nojekyll"), "");

console.log(`Static site written to ${path.relative(ROOT, OUT) || "."}/ (${n} tests).`);
