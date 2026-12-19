// AI grading for the web version (GitHub Pages), where there is no server. Two ways to connect:
//   claude-chat / chatgpt-chat - the student's own Claude or ChatGPT subscription. We open the
//       Claude or ChatGPT app with the grading request filled in; the student sends it and pastes
//       the reply back. (Neither company lets a website sign in to a subscription on your behalf.)
//   anthropic / openai / openrouter - the student's own API key. The browser calls the provider directly; the
//       key is kept in this browser only and is sent nowhere except that provider's API.
// The public API mirrors the local server's /api/ai/* endpoints so the Settings page can share code.
import { gradingRequest, chatPrompt, normalizeResult, emptyAnswerResult, parseJsonLoose, MAX_ANSWER_CHARS } from "./grade-core.js";

import { tutorRequest, tutorReply } from "./tutor-core.js";

const CFG_KEY = "gedai.config"; // not under "ged." so "Reset all progress" keeps the connection
let demoUrl = globalThis.document?.querySelector('meta[name="ged-demo-proxy"]')?.content || null;
const defaultProvider = () => demoUrl ? "openrouter" : null;
const keyName = (p) => `gedai.key.${p}`;

export const PROVIDERS = {
  "claude-chat": {
    label: "Claude subscription",
    via: "Claude app or claude.ai",
    kind: "chat",
    app: "Claude",
    url: "https://claude.ai/new",
    param: "q",
  },
  "chatgpt-chat": {
    label: "ChatGPT subscription",
    via: "ChatGPT app or chatgpt.com",
    kind: "chat",
    app: "ChatGPT",
    url: "https://chatgpt.com/",
    param: "q",
  },
  anthropic: {
    label: "Anthropic API key",
    via: "Claude API",
    kind: "key",
    keyPrefix: "sk-ant-",
    defaultModel: "claude-haiku-5-5",
    models: [
      { id: "claude-haiku-5-5", label: "Claude Haiku 5.5: fast and light (recommended)" },
      { id: "claude-sonnet-5-5", label: "Claude Sonnet 5.5" },
      { id: "claude-opus-5-5", label: "Claude Opus 5.5" },
      { id: "claude-fable-5-2", label: "Claude Fable 5.2 (most capable, priciest)" },
    ],
  },
  openai: {
    label: "OpenAI API key",
    via: "OpenAI API",
    kind: "key",
    keyPrefix: "sk-",
    defaultModel: "gpt-6-luna",
    models: [{ id: "gpt-6-luna", label: "gpt-6-luna: fast and light (recommended)" }],
  },
  openrouter: {
    label: "OpenRouter API key",
    via: "OpenRouter API",
    kind: "key",
    keyPrefix: "sk-or-v1-",
    defaultModel: "openai/gpt-4.1-mini",
    models: [{ id: "openai/gpt-4.1-mini", label: "GPT-4.1 Mini (default)" }],
  },
};

const MODEL_ID = /^[A-Za-z0-9._:\-\/]{1,80}$/;

function err(status, message) {
  const e = new Error(message);
  e.status = status;
  return e;
}

// ---------- storage (this browser only) ----------

function readCfg() {
  try {
    const c = JSON.parse(localStorage.getItem(CFG_KEY) || "{}");
    const provider = Object.hasOwn(c, "provider") ? c.provider : defaultProvider();
    return { provider: typeof provider === "string" ? provider : null, models: c.models && typeof c.models === "object" ? c.models : {} };
  } catch {
    return { provider: defaultProvider(), models: {} };
  }
}

function writeCfg(c) {
  try { localStorage.setItem(CFG_KEY, JSON.stringify(c)); } catch {}
}

function getKey(p) {
  try { return sessionStorage.getItem(keyName(p)) || localStorage.getItem(keyName(p)) || null; } catch { return null; }
}

function keyRemembered(p) {
  try { return Boolean(localStorage.getItem(keyName(p))); } catch { return false; }
}

function storeKey(p, key, remember) {
  try {
    localStorage.removeItem(keyName(p));
    sessionStorage.removeItem(keyName(p));
    if (key) (remember ? localStorage : sessionStorage).setItem(keyName(p), key);
  } catch {
    throw err(500, "This browser won't let the site save the key (private browsing?).");
  }
}

function maskKey(k) {
  if (!k) return null;
  return k.slice(0, Math.min(7, k.length - 4)) + "…" + k.slice(-4);
}

// ---------- status / config (same shape as the server's) ----------

export async function status() {
  const c = readCfg();
  const providers = {};
  for (const [id, p] of Object.entries(PROVIDERS)) {
    if (p.kind === "chat") providers[id] = { ...p, ready: true };
    else {
      const k = getKey(id);
      const demo = id === "openrouter" && !k && Boolean(demoUrl);
      providers[id] = { ...p, keySet: Boolean(k), keyHint: maskKey(k), remembered: keyRemembered(id), demo, ready: Boolean(k) || demo, model: demo ? p.defaultModel : c.models[id] || p.defaultModel };
    }
  }
  const active = c.provider && providers[c.provider]?.ready ? c.provider : null;
  return { static: true, provider: c.provider, active, connected: Boolean(active), providers };
}

export async function configure(provider, model) {
  const c = readCfg();
  if (provider !== undefined) {
    if (provider !== null && !Object.hasOwn(PROVIDERS, provider)) throw err(400, "Unknown provider");
    c.provider = provider;
  }
  if (model !== undefined) {
    const p = provider ?? c.provider;
    if (!p || PROVIDERS[p].kind !== "key") throw err(400, "Choose an API-key provider first");
    if (typeof model !== "string" || !MODEL_ID.test(model)) throw err(400, "Invalid model name");
    c.models[p] = model;
  }
  writeCfg(c);
  return status();
}

export async function setKey(provider, key, { remember = true } = {}) {
  const p = PROVIDERS[provider];
  if (!p || p.kind !== "key") throw err(400, "Keys are only used for the API-key providers");
  const c = readCfg();
  if (!key) {
    storeKey(provider, null);
    if (c.provider === provider) c.provider = null;
  } else {
    key = String(key).trim();
    if (key.length > 400 || /\s/.test(key) || key.length < 20) throw err(400, "That doesn't look like an API key");
    if (!key.startsWith(p.keyPrefix)) throw err(400, `${p.label}s start with "${p.keyPrefix}". Check that you pasted the right key.`);
    storeKey(provider, key, remember);
    c.provider = provider;
  }
  writeCfg(c);
  return status();
}

// ---------- direct API calls ----------

const ANTHROPIC = "https://api.anthropic.com/v1";
const OPENAI = "https://api.openai.com/v1";
const OPENROUTER = "https://openrouter.ai/api/v1";
const FALLBACK_MODELS = new Set(["claude-opus-5-5", "claude-sonnet-5-5", "claude-fable-5-2", "claude-opus-5"]);
const TIMEOUT_MS = 120_000;

function anthropicHeaders(key, extra = {}) {
  return {
    "x-api-key": key,
    "anthropic-version": "2023-06-01",
    // Required for calls made from a web page. Safe here: it's the student's own key in their own browser.
    "anthropic-dangerous-direct-browser-access": "true",
    ...extra,
  };
}

async function call(url, opt, who) {
  let res;
  try {
    res = await fetch(url, { ...opt, referrerPolicy: "no-referrer", credentials: "omit", signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (e) {
    if (e?.name === "TimeoutError") throw err(504, `${who} took too long to answer. Try again.`);
    throw err(503, `Couldn't reach ${who}. Check your internet connection and try again.`);
  }
  let data = null;
  try { data = await res.json(); } catch {}
  return { res, data };
}

function apiMessage(data) {
  const m = data?.error?.message || data?.message || "";
  return String(m).slice(0, 300);
}

async function callAnthropic(key, model, system, user, schema) {
  const fallback = FALLBACK_MODELS.has(model);
  const body = {
    model,
    max_tokens: 4000,
    system,
    messages: [{ role: "user", content: user }],
    output_config: { format: { type: "json_schema", schema }, effort: "low" },
    ...(fallback ? { fallbacks: "default" } : {}),
  };
  const { res, data } = await call(`${ANTHROPIC}/messages`, {
    method: "POST",
    headers: anthropicHeaders(key, { "content-type": "application/json", ...(fallback ? { "anthropic-beta": "server-side-fallback-2026-07-01" } : {}) }),
    body: JSON.stringify(body),
  }, "Anthropic");
  if (!res.ok) {
    const msg = apiMessage(data);
    if (res.status === 401) throw err(401, "Anthropic rejected the API key. Check it in Settings.");
    if (res.status === 403) throw err(403, "This Anthropic key can't use that model.");
    if (res.status === 404) throw err(400, `Model "${model}" was not found. Pick another model in Settings.`);
    if (res.status === 429) throw err(429, "Anthropic rate limit hit. Wait a moment and try again.");
    if (res.status === 529) throw err(503, "Anthropic is overloaded right now. Try again in a minute.");
    if (res.status === 400) throw err(400, `Anthropic: ${msg || "bad request"}`);
    throw err(502, `Anthropic API error ${res.status}${msg ? ": " + msg : ""}`);
  }
  if (data?.stop_reason === "refusal") throw err(422, "The model declined to grade this answer.");
  if (data?.stop_reason === "max_tokens") throw err(502, "The grader's reply was cut off. Try again.");
  const text = (data?.content || []).filter((b) => b.type === "text").map((b) => b.text).join("");
  return parseJsonLoose(text);
}

// OpenAI's error replies for a bad key on POST endpoints leave out the CORS header, so the
// browser only sees a network failure. The models list does answer readably, so ask it why.
async function diagnoseOpenAI(key, original) {
  try {
    const { res } = await call(`${OPENAI}/models`, { headers: { authorization: `Bearer ${key}` } }, "OpenAI");
    if (res.status === 401) return err(401, "OpenAI rejected the API key. Check it in Settings.");
    if (res.status === 429) return err(429, "OpenAI rate limit or quota hit. Wait a moment and try again.");
  } catch {}
  return original;
}

async function callOpenAI(key, model, system, user, schema) {
  let res, data;
  try {
    ({ res, data } = await call(`${OPENAI}/responses`, {
      method: "POST",
      headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
      body: JSON.stringify({ model, instructions: system, input: user, text: { format: { type: "json_schema", name: "grade", schema, strict: true } } }),
    }, "OpenAI"));
  } catch (e) {
    throw e.status === 503 ? await diagnoseOpenAI(key, e) : e;
  }
  if (!res.ok) {
    const msg = apiMessage(data);
    if (res.status === 401) throw err(401, "OpenAI rejected the API key. Check it in Settings.");
    if (res.status === 404) throw err(400, `Model "${model}" isn't available to this key. Pick another model in Settings.`);
    if (res.status === 429) throw err(429, "OpenAI rate limit or quota hit. Wait a moment and try again.");
    if (res.status === 400) throw err(400, `OpenAI: ${msg || "bad request"}`);
    throw err(502, `OpenAI API error ${res.status}${msg ? ": " + msg : ""}`);
  }
  const parts = [];
  for (const item of data?.output || []) {
    if (item.type !== "message") continue;
    for (const c of item.content || []) {
      if (c.type === "refusal") throw err(422, "The model declined to grade this answer.");
      if (c.type === "output_text") parts.push(c.text);
    }
  }
  if (!parts.length && data?.status === "incomplete") throw err(502, "The grader's reply was cut off. Try again.");
  return parseJsonLoose(parts.join(""));
}

async function callDemo(payload) {
  const { res, data } = await call(demoUrl, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload),
  }, "Shared demo");
  if (res.status === 429) throw err(429, "The shared demo is busy. Try again in a minute.");
  if (res.status === 503) demoUrl = null;
  if (!res.ok || !data?.result) throw err(res.status, "The shared demo is unavailable. Try again or choose another provider in Settings.");
  return data.result;
}

function demoQuestion(test, question) {
  return { kind: test.kind, subject: test.subject, testId: test.id, questionId: question.id };
}

async function callOpenRouter(key, model, system, user, schema) {
  const { res, data } = await call(`${OPENROUTER}/chat/completions`, {
    method: "POST",
    headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
    body: JSON.stringify({
      model,
      messages: [{ role: "system", content: system }, { role: "user", content: user }],
      response_format: { type: "json_schema", json_schema: { name: "grade", schema, strict: true } },
      provider: { require_parameters: true },
    }),
  }, "OpenRouter");
  if (!res.ok || data?.error) {
    if (res.status === 401) throw err(401, "OpenRouter rejected your API key. Check it in Settings.");
    if (res.status === 402) throw err(402, "Check your OpenRouter credits and API key spending limit.");
    if (res.status === 404) throw err(404, "No OpenRouter endpoint is available for this model and request. Pick another model in Settings.");
    if (res.status === 429) throw err(429, "OpenRouter rate limit hit. Wait a moment and try again.");
    throw err(res.ok ? 502 : res.status, `OpenRouter: ${apiMessage(data) || `request failed (${res.status})`}`);
  }
  const choice = data?.choices?.[0];
  if (choice?.message?.refusal || choice?.finish_reason === "content_filter") throw err(422, "The model declined to grade this answer.");
  if (choice?.finish_reason === "length") throw err(502, "The grader's reply was cut off. Try again.");
  return parseJsonLoose(choice?.message?.content || "");
}

const callProvider = { anthropic: callAnthropic, openai: callOpenAI, openrouter: callOpenRouter };

async function callModel(system, user, schema, payload) {
  const c = readCfg();
  const provider = c.provider;
  const p = PROVIDERS[provider];
  if (!p) throw err(409, "Connect an AI in Settings.");
  if (p.kind !== "key") throw err(409, `${p.label} grading happens in the ${p.app} app.`);
  const key = getKey(provider);
  if (provider === "openrouter" && !key && demoUrl) {
    return { provider, model: p.defaultModel, data: await callDemo(payload) };
  }
  if (!key) throw err(409, `Add your ${p.label} in Settings.`);
  const model = c.models[provider] || p.defaultModel;
  const data = await callProvider[provider](key, model, system, user, schema);
  return { provider, model, data };
}

export async function listModels(provider) {
  const key = getKey(provider);
  if (!key) throw err(409, "Save a key first.");
  if (provider === "anthropic") {
    const { res, data } = await call(`${ANTHROPIC}/models?limit=100`, { headers: anthropicHeaders(key) }, "Anthropic");
    if (!res.ok) throw err(res.status, res.status === 401 ? "Anthropic rejected the API key." : `Couldn't list models (${res.status}).`);
    return { models: (data?.data || []).map((m) => ({ id: m.id, label: m.display_name || m.id })) };
  }
  if (provider === "openai") {
    const { res, data } = await call(`${OPENAI}/models`, { headers: { authorization: `Bearer ${key}` } }, "OpenAI");
    if (!res.ok) throw err(res.status, res.status === 401 ? "OpenAI rejected the API key." : `Couldn't list models (${res.status}).`);
    const ids = (data?.data || []).map((m) => m.id).filter((id) => /^(gpt|o\d)/.test(id) && !/audio|realtime|image|tts|transcribe|search/.test(id));
    return { models: ids.sort().map((id) => ({ id, label: id })) };
  }
  if (provider === "openrouter") {
    const { res, data } = await call(`${OPENROUTER}/models`, { headers: { authorization: `Bearer ${key}` } }, "OpenRouter");
    if (res.status === 401) throw err(401, "OpenRouter rejected your API key. Check it in Settings.");
    if (!res.ok) throw err(res.status, `Couldn't list models (${res.status}).`);
    const models = (data?.data || [])
      .filter((m) => MODEL_ID.test(m.id) && m.supported_parameters?.includes("structured_outputs"))
      .map((m) => ({ id: m.id, label: m.name || m.id }))
      .sort((a, b) => a.label.localeCompare(b.label));
    return { models };
  }
  throw err(400, "Unknown provider");
}

export async function testConnection() {
  const schema = { type: "object", properties: { ok: { type: "boolean" }, sum: { type: "integer" } }, required: ["ok", "sum"], additionalProperties: false };
  const t0 = Date.now();
  const r = await callModel("You are a connection test. Reply with JSON only.", "Return ok=true and sum = 17 + 25.", schema, { action: "test" });
  return { ok: r.data.ok === true && r.data.sum === 42, provider: r.provider, model: r.model, ms: Date.now() - t0 };
}

// Grade with an API key. `test` is the already-loaded test JSON.
export async function grade(test, q, answer) {
  if (typeof answer !== "string") throw err(400, "Missing answer");
  if (answer.length > MAX_ANSWER_CHARS) throw err(413, `Answers are limited to ${MAX_ANSWER_CHARS.toLocaleString()} characters`);
  if (!answer.trim()) return emptyAnswerResult(q);
  const passage = q.passage && test.passages ? test.passages[q.passage] : null;
  const { system, user, schema } = gradingRequest(q, passage, answer);
  const r = await callModel(system, user, schema, { action: "grade", ...demoQuestion(test, q), answer });
  return normalizeResult(q, r.data, { provider: r.provider, model: r.model });
}

// ---------- subscription hand-off ----------

const MAX_URL = 7000; // longer prefilled links get cut off or rejected; then the student pastes instead

export function handoff(provider, test, q, answer) {
  const p = PROVIDERS[provider];
  if (!p || p.kind !== "chat") throw err(400, "Unknown subscription provider");
  const passage = q.passage && test.passages ? test.passages[q.passage] : null;
  const prompt = chatPrompt(q, passage, answer);
  return chatLink(p, prompt);
}

function chatLink(p, prompt) {
  const prefilled = `${p.url}?${p.param}=${encodeURIComponent(prompt)}`;
  const fits = prefilled.length <= MAX_URL;
  return { prompt, url: fits ? prefilled : p.url, prefilled: fits, app: p.app };
}

export async function tutor(test, question, input) {
  const passage = question.passage ? test.passages?.[question.passage] : null;
  const { system, user, schema } = tutorRequest(question, passage, input);
  const provider = PROVIDERS[readCfg().provider];
  if (provider?.kind === "chat") {
    const shape = Object.fromEntries(schema.required.map((key) => [key, "..."]));
    const prompt = `${system}\n\n${user}\n\nReply with only a JSON object in this shape: ${JSON.stringify(shape)}`;
    return { handoff: chatLink(provider, prompt), schema };
  }
  const { data } = await callModel(system, user, schema, { action: "tutor", ...demoQuestion(test, question), input });
  return tutorReply(schema, data);
}
