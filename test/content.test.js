import { test } from "node:test";
import assert from "node:assert/strict";
import { validateAll, validateTest } from "../tools/validate.js";
import { listTests, loadTest, isValidRef } from "../server/content.js";

test("every test file passes validation", async () => {
  const res = await validateAll();
  assert.ok(res.length >= 19, "expected practice, generated and written sets");
  const bad = res.filter((r) => r.errors.length).map((r) => `${r.file}: ${r.errors.join("; ")}`);
  assert.deepEqual(bad, []);
});

test("AI-generated tests cover every subject and say who made them", async () => {
  const gen = (await listTests()).filter((t) => t.kind === "generated");
  for (const s of ["math", "rla", "science", "social-studies"]) {
    assert.ok(gen.some((t) => t.subject === s), `no generated test for ${s}`);
  }
  for (const t of gen) {
    assert.ok(t.generatedBy, `${t.id} is missing generatedBy`);
    assert.ok(t.createdAt, `${t.id} is missing createdAt`);
  }
});

test("generated questions all have explanations and in-range answer keys", async () => {
  const gen = (await listTests()).filter((t) => t.kind === "generated");
  for (const meta of gen) {
    const t = await loadTest("generated", meta.subject, meta.id);
    for (const q of t.questions) {
      const where = `${meta.id}/${q.id}`;
      assert.ok(q.explanation && q.explanation.length > 20, `${where} needs an explanation`);
      if (q.type === "choice") assert.ok(q.answer >= 0 && q.answer < q.choices.length, where);
      if (q.type === "multi") assert.ok(q.answer.every((a) => a >= 0 && a < q.choices.length) && new Set(q.answer).size === q.answer.length, where);
      if (q.type === "dropdown") for (const b of q.blanks) assert.ok(b.answer >= 0 && b.answer < b.options.length, where);
      if (q.type === "number") assert.ok([].concat(q.answer).every(Number.isFinite), where);
    }
  }
});

test("validator rejects unsafe or broken questions", () => {
  const base = { id: "x", title: "X", generatedBy: "test", questions: [] };
  const q = (extra) => ({ ...base, questions: [{ id: "q1", type: "choice", topic: "T", html: "<p>Q</p>", choices: ["a", "b"], answer: 0, explanation: "Choice A is right because it matches the question exactly.", ...extra }] });
  const ref = { kind: "generated", subject: "math", id: "x" };
  assert.equal(validateTest(q({}), ref).errors.length, 0);
  assert.ok(validateTest(q({ html: "<p>hi</p><script>alert(1)</script>" }), ref).errors.length);
  assert.ok(validateTest(q({ html: '<img src="x" onerror="alert(1)">' }), ref).errors.length);
  assert.ok(validateTest(q({ html: '<img src="https://evil.example/x.png">' }), ref).errors.length);
  assert.ok(validateTest(q({ answer: 5 }), ref).errors.length);
  assert.ok(validateTest(q({ passage: "missing" }), ref).errors.length);
});

test("test references are restricted to known kinds, subjects and safe ids", () => {
  assert.equal(isValidRef("practice", "math", "math-released-a"), true);
  assert.equal(isValidRef("practice", "math", "../../package"), false);
  assert.equal(isValidRef("secrets", "math", "x"), false);
  assert.equal(isValidRef("practice", "__proto__", "x"), false);
  assert.equal(isValidRef("practice", "math", "_template"), false);
});
