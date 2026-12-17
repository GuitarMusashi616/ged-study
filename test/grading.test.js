import { test } from "node:test";
import assert from "node:assert/strict";
import { parseNumber, isAnswered, isCorrect, estimateScaled, scoreBand, summarize } from "../public/js/grading.js";
import { evaluate } from "../public/js/tools.js";

test("parseNumber handles the formats students type", () => {
  assert.equal(parseNumber("42"), 42);
  assert.equal(parseNumber("-7"), -7);
  assert.equal(parseNumber("−7"), -7); // Unicode minus
  assert.equal(parseNumber("3/4"), 0.75);
  assert.equal(parseNumber("1 1/2"), 1.5);
  assert.equal(parseNumber("$1,250.50"), 1250.5);
  assert.equal(parseNumber("25%"), 25);
  assert.equal(parseNumber("  12 cm "), 12);
  assert.equal(parseNumber(""), null);
  assert.equal(parseNumber(null), null);
  assert.equal(parseNumber("abc"), null);
});

test("isCorrect: choice, multi, number, dropdown", () => {
  assert.equal(isCorrect({ type: "choice", answer: 2 }, 2), true);
  assert.equal(isCorrect({ type: "choice", answer: 2 }, 1), false);
  assert.equal(isCorrect({ type: "multi", answer: [0, 3] }, [3, 0]), true);
  assert.equal(isCorrect({ type: "multi", answer: [0, 3] }, [0]), false);
  assert.equal(isCorrect({ type: "multi", answer: [0, 3] }, [0, 1, 3]), false);
  assert.equal(isCorrect({ type: "number", answer: 0.875 }, "7/8"), true);
  assert.equal(isCorrect({ type: "number", answer: [12, 12.0] }, "12"), true);
  assert.equal(isCorrect({ type: "number", answer: 149, tolerance: 2 }, "150"), true);
  assert.equal(isCorrect({ type: "number", answer: 149, tolerance: 2 }, "152"), false);
  assert.equal(isCorrect({ type: "dropdown", blanks: [{ answer: 1 }, { answer: 0 }] }, [1, 0]), true);
  assert.equal(isCorrect({ type: "dropdown", blanks: [{ answer: 1 }, { answer: 0 }] }, [1, null]), false);
});

test("isAnswered requires a complete response", () => {
  assert.equal(isAnswered({ type: "choice" }, undefined), false);
  assert.equal(isAnswered({ type: "choice" }, 0), true);
  assert.equal(isAnswered({ type: "multi" }, []), false);
  assert.equal(isAnswered({ type: "number" }, " "), false);
  assert.equal(isAnswered({ type: "dropdown", blanks: [{}, {}] }, [0, null]), false);
  assert.equal(isAnswered({ type: "dropdown", blanks: [{}, {}] }, [0, 2]), true);
});

test("estimateScaled maps percent to the 100–200 scale monotonically", () => {
  assert.equal(estimateScaled(0), 100);
  assert.equal(estimateScaled(62), 145);
  assert.equal(estimateScaled(100), 200);
  let prev = 0;
  for (let p = 0; p <= 100; p++) {
    const s = estimateScaled(p);
    assert.ok(s >= prev, `not monotonic at ${p}%`);
    prev = s;
  }
  assert.equal(scoreBand(144).key, "fail");
  assert.equal(scoreBand(145).key, "pass");
  assert.equal(scoreBand(170).key, "cr");
});

test("summarize counts correct answers by topic", () => {
  const qs = [
    { id: "a", type: "choice", topic: "Civics", answer: 0 },
    { id: "b", type: "choice", topic: "Civics", answer: 1 },
    { id: "c", type: "number", topic: "Economics", answer: 25 },
  ];
  const r = summarize(qs, { a: 0, b: 0, c: "25%" });
  assert.equal(r.correct, 2);
  assert.equal(r.total, 3);
  assert.deepEqual(r.byTopic.Civics, { correct: 1, total: 2 });
});

test("calculator evaluates safely", () => {
  assert.equal(evaluate("2+3*4"), 14);
  assert.equal(evaluate("sqrt(16)+2^3"), 12);
  assert.ok(Math.abs(evaluate("π*3^2*10") - 282.743) < 0.001);
  assert.equal(evaluate("(−8)−(−3)"), -5);
  assert.throws(() => evaluate("alert(1)"));
  assert.throws(() => evaluate("constructor"));
});
