import test from "node:test";
import assert from "node:assert/strict";

test("an unavailable proxy stops advertising a connected demo", async (t) => {
  const original = Object.getOwnPropertyDescriptor(globalThis, "document");
  t.after(() => {
    if (original) Object.defineProperty(globalThis, "document", original);
    else delete globalThis.document;
  });
  globalThis.document = { querySelector: () => ({ content: "https://demo.example.org" }) };
  t.mock.method(globalThis, "fetch", async () => Response.json({ error: { message: "User not found." } }, { status: 503 }));
  const ai = await import("../public/js/browser-ai.js?demo");
  assert.equal((await ai.status()).active, "openrouter");
  await assert.rejects(ai.testConnection(), /shared demo is unavailable/);
  assert.equal((await ai.status()).connected, false);
});

import { handle } from "../worker/proxy.js";
import { listTests, loadTest } from "../server/content.js";

const origin = "https://guitarmusashi616.github.io";
const proxy = "https://demo.example.org";
const env = { OPENROUTER_API_KEY: "server-only", LIMIT: { limit: async () => ({ success: true }) } };
function post(body, site = origin) {
  return new Request(proxy, { method: "POST", headers: { Origin: site, "Content-Type": "application/json" }, body: JSON.stringify(body) });
}

test("proxy blocks unrelated sites, arbitrary prompts, large bodies and excessive use", async () => {
  assert.equal((await handle(post({}, "https://example.com"), env, [])).status, 403);
  assert.equal((await handle(post({ messages: [] }), env, [])).status, 400);
  assert.equal((await handle(post("x".repeat(131073)), env, [])).status, 413);
  const blocked = { ...env, LIMIT: { limit: async () => ({ success: false }) } };
  assert.equal((await handle(post({ action: "test" }), blocked, [])).status, 429);
});

test("browser sends study requests without credentials and Worker uses its own key", async t => {
  globalThis.document = { querySelector: () => ({ content: proxy }) };
  t.after(() => { delete globalThis.document; });
  const ai = await import("../public/js/browser-ai.js?integration");
  const catalog = await Promise.all((await listTests()).map(t => loadTest(t.kind, t.subject, t.id)));
  let result;
  t.mock.method(globalThis, "fetch", async (url, options) => {
    if (url === proxy) {
      assert.equal(new Headers(options.headers).has("Authorization"), false);
      assert.equal(options.body.includes("server-only"), false);
      return handle(post(JSON.parse(options.body)), env, catalog);
    }
    assert.equal(url, "https://openrouter.ai/api/v1/chat/completions");
    assert.equal(options.headers.Authorization, "Bearer server-only");
    assert.equal(JSON.parse(options.body).model, "openai/gpt-4.1-mini");
    return Response.json({ choices: [{ message: { content: JSON.stringify(result) } }] });
  });
  result = { ok: true, sum: 42 };
  assert.equal((await ai.testConnection()).ok, true);
  const exam = catalog.find(t => t.questions.some(q => q.type === "written"));
  result = { score: 0, feedback: "Try again.", strengths: [], missing: [] };
  await ai.grade(exam, exam.questions.find(q => q.type === "written"), "My answer");
  const study = catalog.find(t => t.questions.some(q => q.type === "choice"));
  result = { english: "Produce", vietnamese: "Sản xuất" };
  await ai.tutor(study, study.questions.find(q => q.type === "choice"), { task: "word", term: "yield", excerpt: "They yield fruit." });
});
