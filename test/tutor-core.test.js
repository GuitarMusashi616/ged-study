import { test } from "node:test";
import assert from "node:assert/strict";
import { tutorRequest, tutorReply, wrongNotes } from "../public/js/tutor-core.js";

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
