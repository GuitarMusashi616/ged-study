// Builds grading prompts from the question stored on disk (never from the browser), calls the
// configured model, and normalizes the result. The prompts and clean-up rules live in
// public/js/grade-core.js so the GitHub Pages build grades exactly the same way.
import { callModel, httpError } from "./ai.js";
import { findQuestion } from "./content.js";
import { MAX_ANSWER_CHARS, gradingRequest, emptyAnswerResult, normalizeResult } from "../public/js/grade-core.js";

export { MAX_ANSWER_CHARS };
export { buildWrittenPrompt, buildEssayPrompt } from "../public/js/grade-core.js";

export async function gradeAnswer({ kind, subject, testId, questionId, answer }) {
  if (typeof answer !== "string") throw httpError(400, "Missing answer");
  if (answer.length > MAX_ANSWER_CHARS) throw httpError(413, `Answers are limited to ${MAX_ANSWER_CHARS.toLocaleString()} characters`);
  const found = await findQuestion(kind, subject, testId, questionId);
  if (!found) throw httpError(404, "Question not found");
  const { question: q, passage } = found;
  if (q.type !== "essay" && q.type !== "written") throw httpError(400, "That question isn't a typed-answer question");
  if (!answer.trim()) return emptyAnswerResult(q);

  const { system, user, schema } = gradingRequest(q, passage, answer);
  const r = await callModel(system, user, schema);
  return normalizeResult(q, r.data, { provider: r.provider, model: r.model });
}
