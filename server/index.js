// GED Study local server. Serves the site and a small JSON API. Binds to 127.0.0.1 only.
import http from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { ROOT, SUBJECTS, listTests, loadTest, isValidRef, findQuestion } from "./content.js";
import * as ai from "./ai.js";
import { gradeAnswer } from "./grade.js";
import { tutorRequest, tutorReply } from "../public/js/tutor-core.js";

const PUBLIC = path.join(ROOT, "public");
const FONTS = path.join(ROOT, "node_modules", "@fontsource", "atkinson-hyperlegible", "files");
const MAX_BODY = 64 * 1024;

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".webmanifest": "application/manifest+json",
  ".png": "image/png",
  ".gif": "image/gif",
  ".jpg": "image/jpeg",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
};

const SECURITY_HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "X-Frame-Options": "DENY",
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Resource-Policy": "same-origin",
  "Content-Security-Policy":
    "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
};

function send(res, status, body, headers = {}) {
  res.writeHead(status, { ...SECURITY_HEADERS, ...headers });
  res.end(body);
}

function sendJson(res, status, obj) {
  send(res, status, JSON.stringify(obj), { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
}

// Only answer requests addressed to this machine by a loopback name. This blocks DNS-rebinding
// attacks, where a remote page points its own hostname at 127.0.0.1.
export function hostAllowed(host, port) {
  if (!host) return false;
  const allowed = new Set([`localhost:${port}`, `127.0.0.1:${port}`, `[::1]:${port}`]);
  return allowed.has(host.toLowerCase());
}

// State-changing requests must come from this site's own pages (blocks cross-site requests).
export function originAllowed(origin, host) {
  return Boolean(origin) && origin.toLowerCase() === `http://${String(host).toLowerCase()}`;
}

function readBody(req, maxBytes = MAX_BODY) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (c) => {
      size += c.length;
      if (size > maxBytes) {
        reject(ai.httpError(413, "Request too large"));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on("end", () => {
      try {
        resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : {});
      } catch {
        reject(ai.httpError(400, "Invalid JSON"));
      }
    });
    req.on("error", reject);
  });
}

async function serveStatic(res, urlPath) {
  let base = PUBLIC;
  let rel = urlPath;
  if (urlPath.startsWith("/fonts/")) {
    base = FONTS;
    rel = urlPath.slice("/fonts".length);
  }
  if (rel === "/" || rel === "") rel = "/index.html";
  let decoded;
  try {
    decoded = decodeURIComponent(rel);
  } catch {
    return send(res, 400, "Bad request");
  }
  if (decoded.includes("\0")) return send(res, 400, "Bad request");
  const file = path.resolve(base, "." + path.posix.normalize(decoded));
  if (file !== base && !file.startsWith(base + path.sep)) return send(res, 403, "Forbidden");
  const type = TYPES[path.extname(file).toLowerCase()];
  if (!type) return send(res, 404, "Not found");
  try {
    const data = await readFile(file);
    const cache = base === FONTS || file.startsWith(path.join(PUBLIC, "assets") + path.sep) ? "public, max-age=86400" : "no-cache";
    send(res, 200, data, { "Content-Type": type, "Cache-Control": cache });
  } catch (err) {
    if (err.code === "ENOENT" || err.code === "EISDIR") return send(res, 404, "Not found");
    throw err;
  }
}

async function handleApi(req, res, url) {
  const p = url.pathname;
  const method = req.method;

  if (method === "GET" && p === "/api/tests") {
    return sendJson(res, 200, { subjects: SUBJECTS, tests: await listTests() });
  }
  if (method === "GET" && p === "/api/test") {
    const kind = url.searchParams.get("kind");
    const subject = url.searchParams.get("subject");
    const id = url.searchParams.get("id");
    if (!isValidRef(kind, subject, id)) return sendJson(res, 400, { error: "Invalid test reference" });
    const test = await loadTest(kind, subject, id);
    if (!test) return sendJson(res, 404, { error: "Test not found" });
    return sendJson(res, 200, test);
  }
  if (method === "GET" && p === "/api/ai/status") return sendJson(res, 200, await ai.status());
  if (method === "GET" && p === "/api/ai/login") return sendJson(res, 200, { login: ai.currentLogin() });
  if (method === "GET" && p === "/api/ai/models") {
    return sendJson(res, 200, { models: await ai.listModels(url.searchParams.get("provider")) });
  }

  if (method !== "POST") return sendJson(res, 404, { error: "Not found" });
  if (!originAllowed(req.headers.origin, req.headers.host)) return sendJson(res, 403, { error: "Cross-origin request blocked" });
  if (!/^application\/json\b/i.test(req.headers["content-type"] || "")) return sendJson(res, 415, { error: "Use application/json" });
  const body = await readBody(req, p === "/api/tutor" ? 144 * 1024 : MAX_BODY);

  switch (p) {
    case "/api/ai/config":
      return sendJson(res, 200, await ai.configure({ provider: body.provider, model: body.model }));
    case "/api/ai/key":
      return sendJson(res, 200, await ai.setKey({ provider: body.provider, key: body.key }));
    case "/api/ai/test":
      return sendJson(res, 200, await ai.testConnection());
    case "/api/ai/login/start":
      return sendJson(res, 200, { login: await ai.startLogin(body.provider) });
    case "/api/ai/login/code":
      return sendJson(res, 200, { login: ai.submitLoginCode(body.code) });
    case "/api/ai/login/cancel":
      return sendJson(res, 200, { login: ai.cancelLogin() });
    case "/api/tutor": {
      if (!body || typeof body !== "object") throw ai.httpError(400, "Invalid study help request.");
      const found = await findQuestion(body.kind, body.subject, body.testId, body.questionId);
      if (!found) throw ai.httpError(404, "Question not found");
      const { system, user, schema } = tutorRequest(found.question, found.passage, body);
      const { data } = await ai.callModel(system, user, schema);
      return sendJson(res, 200, tutorReply(schema, data));
    }
    case "/api/grade":
      return sendJson(res, 200, await gradeAnswer({
        kind: body.kind || "written",
        subject: body.subject,
        testId: body.testId,
        questionId: body.questionId,
        answer: body.answer,
      }));
    default:
      return sendJson(res, 404, { error: "Not found" });
  }
}

export function createServer({ port }) {
  return http.createServer(async (req, res) => {
    try {
      if (!hostAllowed(req.headers.host, port)) return send(res, 421, "Misdirected request: open this site at http://localhost:" + port);
      const url = new URL(req.url, `http://${req.headers.host}`);
      if (url.pathname.startsWith("/api/")) return await handleApi(req, res, url);
      if (req.method !== "GET" && req.method !== "HEAD") return send(res, 405, "Method not allowed");
      return await serveStatic(res, url.pathname);
    } catch (err) {
      const status = Number.isInteger(err.status) ? err.status : 500;
      if (status >= 500 && !err.status) console.error(err);
      if (res.headersSent) return res.end();
      if (req.url.startsWith("/api/")) return sendJson(res, status, { error: status === 500 && !err.status ? "Server error" : err.message });
      return send(res, status, "Server error");
    }
  });
}

if (import.meta.url === pathToFileURL(process.argv[1] || "").href) {
  const port = Number(process.env.PORT) || 5178;
  const host = process.env.HOST || "127.0.0.1";
  if (!["127.0.0.1", "localhost", "::1"].includes(host)) {
    console.error("Refusing to listen on a non-loopback address: AI keys and sign-ins are exposed to anyone who can reach this server.");
    process.exit(1);
  }
  createServer({ port }).listen(port, host, () => {
    console.log(`GED Study is running at http://localhost:${port}`);
  });
}
