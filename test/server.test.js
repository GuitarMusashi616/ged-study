import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

// Keep the tests away from the real settings file.
process.env.GED_DATA_DIR = await mkdtemp(path.join(os.tmpdir(), "ged-test-"));
const { createServer, hostAllowed, originAllowed } = await import("../server/index.js");

let server, port, base;
before(async () => {
  server = createServer({ port: 0 });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  port = server.address().port;
  // createServer checks the Host header against its configured port; recreate with the real one.
  server.close();
  server = createServer({ port });
  await new Promise((r) => server.listen(port, "127.0.0.1", r));
  base = `http://127.0.0.1:${port}`;
});
after(() => server.close());

test("Host header allowlist blocks DNS-rebinding style requests", () => {
  assert.equal(hostAllowed("localhost:5178", 5178), true);
  assert.equal(hostAllowed("127.0.0.1:5178", 5178), true);
  assert.equal(hostAllowed("evil.example:5178", 5178), false);
  assert.equal(hostAllowed(undefined, 5178), false);
});

test("Origin check only allows the app's own origin", () => {
  assert.equal(originAllowed("http://localhost:5178", "localhost:5178"), true);
  assert.equal(originAllowed("https://evil.example", "localhost:5178"), false);
  assert.equal(originAllowed(undefined, "localhost:5178"), false);
});

test("serves the app and the test catalog", async () => {
  const home = await fetch(base + "/");
  assert.equal(home.status, 200);
  assert.match(await home.text(), /GED Study/);
  const cat = await (await fetch(base + "/api/tests")).json();
  assert.ok(cat.tests.length >= 19);
  const t = await (await fetch(`${base}/api/test?kind=generated&subject=science&id=science-generated-1`)).json();
  assert.equal(t.questions.length, 28);
});

test("rejects path traversal and bad test references", async () => {
  for (const p of ["/../package.json", "/%2e%2e/package.json", "/..%2fpackage.json", "/js/../../server/index.js"]) {
    const r = await fetch(base + p);
    assert.notEqual(r.status, 200, p);
  }
  const r = await fetch(`${base}/api/test?kind=practice&subject=math&id=..%2F..%2Fpackage`);
  assert.equal(r.status, 400);
});

test("POST endpoints need a same-origin JSON request", async () => {
  const noOrigin = await fetch(base + "/api/grade", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
  assert.equal(noOrigin.status, 403);
  const evil = await fetch(base + "/api/ai/key", { method: "POST", headers: { "Content-Type": "application/json", Origin: "https://evil.example" }, body: "{}" });
  assert.equal(evil.status, 403);
  const form = await fetch(base + "/api/ai/config", { method: "POST", headers: { "Content-Type": "text/plain", Origin: base }, body: "{}" });
  assert.equal(form.status, 415);
});

test("AI status never exposes API keys", async () => {
  const st = await (await fetch(base + "/api/ai/status")).json();
  const s = JSON.stringify(st);
  assert.doesNotMatch(s, /sk-[A-Za-z0-9-]{12,}/);
  assert.ok(st.providers && st.providers.anthropic);
});

test("tutor checks the stored question and validates requests before calling a provider", async () => {
  const testUrl = "/api/test?kind=generated&subject=science&id=science-generated-1";
  const test = await (await fetch(base + testUrl)).json();
  const request = {
    kind: test.kind, subject: test.subject, testId: test.id, questionId: test.questions[0].id,
    task: "word", term: "energy", excerpt: "The energy in the system.",
  };
  const post = (body) => fetch(base + "/api/tutor", {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: base },
    body: JSON.stringify(body),
  });
  assert.equal((await post({ ...request, questionId: "missing" })).status, 404);
  assert.equal((await post({ ...request, term: "" })).status, 400);
  const unconfigured = await post(request);
  assert.equal(unconfigured.status, 409);
  assert.match((await unconfigured.json()).error, /Settings/);
});
