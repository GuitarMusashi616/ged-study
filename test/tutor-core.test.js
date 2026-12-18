import { test } from "node:test";
import assert from "node:assert/strict";
import { tutorRequest, tutorReply, wrongNotes, phraseRange } from "../public/js/tutor-core.js";

const question = {
  type: "choice",
  html: "<p>What does <em>yield</em> mean in the passage?</p>",
  choices: ["Produce", "Give way", "Carry"],
  answer: 0,
  explanation: "The plants produce fruit.",
  wrong: { 1: "The plants are growing. They are not moving aside." },
  chart: { rows: [2, 4, 6] },
};
const passage = "<p>These trees yield fruit each fall.</p>";

test("word help sends the selected usage and excludes the answer key before feedback", () => {
  const { user, schema } = tutorRequest(question, passage, {
    task: "word", term: "yield", excerpt: "These trees yield fruit each fall.", response: 1,
  });
  const prompt = JSON.parse(user);
  assert.equal(prompt.term, "yield");
  assert.match(prompt.excerpt, /yield fruit/);
  assert.equal(prompt.context.passageHtml, passage);
  assert.equal(prompt.context.correctAnswer, undefined);
  assert.equal(prompt.context.studentAnswer, undefined);
  assert.equal(prompt.context.feedbackHtml, undefined);
  assert.deepEqual(schema.required, ["english", "vietnamese"]);
  assert.throws(() => tutorReply(schema, { english: "To produce." }), { status: 502 });
});

test("word help from feedback includes the explanation the learner can see", () => {
  const { user } = tutorRequest(question, passage, {
    task: "word", term: "growing", excerpt: question.wrong[1], response: 1, fromFeedback: true,
  });
  assert.deepEqual(JSON.parse(user).context.feedbackForSelectedChoices, [["B", question.wrong[1]]]);
});

test("a follow-up keeps the full study context and earlier questions and replies", () => {
  const history = [{ ask: "Why isn’t it B?", answer: "Yield has more than one meaning." }];
  const { user } = tutorRequest(question, passage, {
    task: "followup", response: 1, ask: "How can I tell which meaning it has?", history,
  });
  const { context, latestQuestion, history: sentHistory } = JSON.parse(user);
  assert.equal(context.questionHtml, question.html);
  assert.equal(context.passageHtml, passage);
  assert.deepEqual(context.answerChoicesHtml, question.choices);
  assert.deepEqual(context.chart, question.chart);
  assert.equal(context.studentAnswer, "B");
  assert.equal(context.correctAnswer, "A");
  assert.equal(context.feedbackHtml, question.explanation);
  assert.deepEqual(context.feedbackForSelectedChoices, [["B", question.wrong[1]]]);
  assert.equal(latestQuestion, "How can I tell which meaning it has?");
  assert.deepEqual(sentHistory, history);
});

test("multi-answer feedback includes only selected incorrect choices", () => {
  const question = { type: "multi", answer: [0, 2], wrong: { 0: "A", 1: "B", 3: "D" } };
  assert.deepEqual(wrongNotes(question, [0, 3]), [["D", "D"]]);
});

test("phrase selection includes all intervening words and works in either direction", () => {
  const text = "Some stem cells can renew themselves.";
  const first = { word: "stem", index: 5 };
  const last = { word: "cells", index: 10 };
  const expected = { start: 5, end: 15, term: "stem cells" };
  assert.deepEqual(phraseRange(text, first, last), expected);
  assert.deepEqual(phraseRange(text, last, first), expected);
  const longText = "Some stem " + "very ".repeat(20) + "unusual cells.";
  assert.equal(phraseRange(longText, first, { word: "cells", index: longText.indexOf("cells") }), null);
});

const lookup = {
  term: "stem cells",
  excerpt: "Stem cells can develop into different kinds of cells.",
  english: "Stem cells can become specialized cells, such as blood cells.",
  vietnamese: "Tế bào gốc có thể trở thành tế bào chuyên biệt.",
};

test("word follow-ups retain the lookup and history without sharing unrevealed answers", () => {
  const history = [{ ask: "What can they become?", answer: "Some can become blood cells." }];
  const { user, schema } = tutorRequest(question, passage, {
    task: "word-followup", response: 0, lookup, ask: "What does specialized mean?", history,
  });
  const prompt = JSON.parse(user);
  assert.deepEqual(prompt.lookup, lookup);
  assert.deepEqual(prompt.history, history);
  assert.equal(prompt.latestQuestion, "What does specialized mean?");
  assert.equal(prompt.context.correctAnswer, undefined);
  assert.equal(prompt.context.feedbackHtml, undefined);
  assert.deepEqual(schema.required, ["answer"]);
});

test("lookups from a generated explanation include the parent lookup", () => {
  const { user } = tutorRequest(question, passage, {
    task: "word", term: "specialized cells", excerpt: lookup.english, sourceLookup: lookup,
  });
  const prompt = JSON.parse(user);
  assert.equal(prompt.term, "specialized cells");
  assert.deepEqual(prompt.sourceExplanation, lookup);
  assert.equal(prompt.context.correctAnswer, undefined);
});

test("context questions use the material and history without giving the tutor answers", () => {
  const history = [{ ask: "Which trees?", answer: "Fruit trees." }];
  for (const type of ["choice", "written", "essay"]) {
    const item = { ...question, type, modelAnswer: "secret", keyPoints: ["secret"] };
    const { user, schema } = tutorRequest(item, passage, {
      task: "context-followup", history, ask: "When do they bear fruit?", response: 1, fromFeedback: true,
    });
    const prompt = JSON.parse(user);
    assert.equal(prompt.context.passageHtml, passage);
    assert.equal(prompt.context.questionHtml, question.html);
    assert.deepEqual(prompt.history, history);
    assert.deepEqual(schema.required, ["answer"]);
    assert.doesNotMatch(user, /secret|correctAnswer|feedbackHtml|studentAnswer/);
  }
});

test("written material supports vocabulary help without practice feedback", () => {
  for (const type of ["written", "essay"]) {
    const item = { type, html: "Explain the passage." };
    const input = { task: "word", term: "yield", excerpt: "trees yield fruit" };
    assert.deepEqual(tutorRequest(item, passage, input).schema.required, ["english", "vietnamese"]);
    assert.throws(() => tutorRequest(item, passage, { ...input, fromFeedback: true }), { status: 400 });
  }
});

test("written feedback conversations use the graded submission, comments and scoring criteria", () => {
  const input = {
    task: "written-followup", answer: "Fruit trees grow.".repeat(100),
    feedback: "1/2 — Explain when the fruit appears.", ask: "Which detail did I miss?",
    history: [{ ask: "How did I do?", answer: "You earned one point." }],
  };
  for (const type of ["written", "essay"]) {
    const item = { type, html: "Explain the harvest.", [type === "essay" ? "traits" : "rubric"]: ["Evidence"] };
    const { user, schema } = tutorRequest(item, passage, input);
    const { context, history } = JSON.parse(user);
    assert.equal(context.studentAnswer, input.answer);
    assert.equal(context.gradingFeedback, input.feedback);
    assert.equal(context.passageHtml, passage);
    assert.deepEqual(context.scoringGuide, ["Evidence"]);
    assert.deepEqual(history, input.history);
    assert.deepEqual(schema.required, ["answer"]);
    for (const invalid of [{ feedback: "" }, { answer: "" }, { answer: "x".repeat(20001) }]) {
      assert.throws(() => tutorRequest(item, passage, { ...input, ...invalid }), { status: 400 });
    }
  }
  assert.throws(() => tutorRequest(question, passage, input), { status: 400 });
});
