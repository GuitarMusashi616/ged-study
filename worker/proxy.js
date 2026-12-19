import { gradingRequest, MAX_ANSWER_CHARS, parseJsonLoose } from "../public/js/grade-core.js";
import { tutorRequest } from "../public/js/tutor-core.js";

const origin = "https://guitarmusashi616.github.io";
const headers = {
  "Access-Control-Allow-Origin": origin,
  "Access-Control-Allow-Methods": "POST",
  "Access-Control-Allow-Headers": "Content-Type",
  "Cache-Control": "no-store",
};
const reply = (status, data = {}) => Response.json(data, { status, headers });

function promptFor({ action, kind, subject, testId, questionId, answer, input }, catalog) {
  if (action === "test") return {
    system: "Answer in JSON.", user: "Return ok=true and sum = 17 + 25.",
    schema: { type: "object", properties: { ok: { type: "boolean" }, sum: { type: "integer" } },
      required: ["ok", "sum"], additionalProperties: false },
  };
  const test = catalog.find(t => t.kind === kind && t.subject === subject && t.id === testId);
  const q = test?.questions.find(q => q.id === questionId);
  if (!q) return;
  const passage = q.passage ? test.passages?.[q.passage] : null;
  if (action === "tutor") return tutorRequest(q, passage, input);
  if (action === "grade" && ["written", "essay"].includes(q.type) &&
      typeof answer === "string" && answer.trim() && answer.length <= MAX_ANSWER_CHARS) {
    return gradingRequest(q, passage, answer);
  }
}

export async function handle(req, env, catalog) {
  if (req.headers.get("Origin") !== origin || new URL(req.url).pathname !== "/") return reply(403);
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers });
  if (req.method !== "POST") return reply(405);
  if (req.headers.get("Content-Type") !== "application/json") return reply(415);
  if (!env.OPENROUTER_API_KEY) return reply(503);
  const ip = req.headers.get("CF-Connecting-IP") || "unknown";
  if (!(await env.LIMIT.limit({ key: ip })).success) return reply(429);
  let prompt;
  try {
    const reader = req.body.getReader();
    const decoder = new TextDecoder();
    let raw = "", bytes = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.length;
      if (bytes > 131072) return reply(413);
      raw += decoder.decode(value, { stream: true });
    }
    prompt = promptFor(JSON.parse(raw + decoder.decode()), catalog);
  } catch { return reply(400); }
  if (!prompt) return reply(400);
  const { system, user, schema } = prompt;
  try {
    const response = await fetch("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST", redirect: "manual", signal: AbortSignal.timeout(90000),
      headers: { Authorization: `Bearer ${env.OPENROUTER_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "openai/gpt-4.1-mini", max_tokens: 2500,
        messages: [{ role: "system", content: system }, { role: "user", content: user }],
        response_format: { type: "json_schema", json_schema: { name: "grade", schema, strict: true } },
        provider: { require_parameters: true },
      }),
    });
    if (!response.ok) return reply([401, 402, 403].includes(response.status) ? 503 : response.status === 429 ? 429 : 502);
    const data = await response.json();
    return reply(200, { result: parseJsonLoose(data.choices[0].message.content) });
  } catch { return reply(502); }
}
