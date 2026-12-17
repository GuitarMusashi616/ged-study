import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { gradingRequest, chatPrompt, normalizeResult, parseJsonLoose, looksLikeGrade, emptyAnswerResult } from "../public/js/grade-core.js";

const rla = JSON.parse(await readFile(new URL("../content/written/rla/written-rla.json", import.meta.url), "utf8"));
const essay = rla.questions.find((q) => q.type === "essay");
const short = rla.questions.find((q) => q.type === "written");
const passageOf = (q) => (q.passage ? rla.passages[q.passage] : null);

test("grading requests include the scoring guide, model answer and the student's answer", () => {
  const r = gradingRequest(short, passageOf(short), "My answer here.");
  assert.match(r.user, /<scoring_levels/);
  assert.match(r.user, /<model_answer>/);
  assert.match(r.user, /<student_answer>\nMy answer here\.\n<\/student_answer>/);
  assert.equal(r.schema.required.includes("score"), true);
  const e = gradingRequest(essay, passageOf(essay), "One two three.");
  assert.match(e.user, /word_count="3"/);
  assert.deepEqual(e.schema.required, ["traits", "feedback", "strengths", "improvements"]);
});

test("chat prompt is self-contained and asks for the JSON shape", () => {
  const p = chatPrompt(short, passageOf(short), "My answer.");
  assert.match(p, /<grading_instructions>/);
  assert.match(p, /Reply with only a JSON object/);
  assert.match(p, /"missing"/);
  assert.match(chatPrompt(essay, passageOf(essay), "x"), /"traits"/);
});

test("pasted replies parse with code fences or extra text", () => {
  assert.deepEqual(parseJsonLoose('Here you go:\n```json\n{"score": 2, "level": "x"}\n```'), { score: 2, level: "x" });
  assert.throws(() => parseJsonLoose("no json here"));
  assert.throws(() => parseJsonLoose("{not: valid}"));
});

test("results are clamped and cleaned whatever the model returns", () => {
  const r = normalizeResult(short, { score: 99, level: "ignored", feedback: 5, strengths: ["good", 3, ""], missing: "nope" }, { model: "m" });
  assert.equal(r.score, short.maxScore);
  assert.equal(r.level, short.rubric.find((x) => x.points === short.maxScore).label);
  assert.equal(r.feedback, "5");
  assert.deepEqual(r.strengths, ["good"]);
  assert.deepEqual(r.missing, []);
  const e = normalizeResult(essay, { traits: [{ trait: 2, score: 5 }, { trait: 1, score: -1 }], feedback: "f" }, null);
  assert.deepEqual(e.traits.map((t) => t.score), [0, 2, 0]);
  assert.equal(e.score, 2);
  assert.equal(e.maxScore, 6);
  assert.equal(normalizeResult(short, null).score, 0);
});

test("looksLikeGrade rejects replies that aren't grades", () => {
  assert.equal(looksLikeGrade(short, { score: 1 }), true);
  assert.equal(looksLikeGrade(short, { hello: 1 }), false);
  assert.equal(looksLikeGrade(essay, { traits: [] }), false);
  assert.equal(looksLikeGrade(essay, { traits: [{ trait: 1, score: 1 }] }), true);
  assert.equal(emptyAnswerResult(essay).traits.length, 3);
});
