// AI grading for typed answers. Four ways to connect:
//   claude-cli  - the user's Claude subscription through the locally installed Claude Code CLI
//   codex-cli   - the user's ChatGPT subscription through the locally installed Codex CLI
//   anthropic   - an Anthropic API key (official @anthropic-ai/sdk)
//   openai      - an OpenAI API key (official openai SDK)
// Keys live only in data/settings.json (gitignored, mode 600) and are never sent to the browser.
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile, rename } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import Anthropic from "@anthropic-ai/sdk";
import OpenAI from "openai";
import { ROOT } from "./content.js";

const DATA_DIR = process.env.GED_DATA_DIR || path.join(ROOT, "data");
const SETTINGS_FILE = path.join(DATA_DIR, "settings.json");
const CLI_TIMEOUT_MS = 180_000;

export const PROVIDERS = {
  "claude-cli": {
    label: "Claude subscription",
    via: "Claude Code CLI (claude)",
    defaultModel: "haiku",
    models: [
      { id: "haiku", label: "Haiku: fast and light (recommended)" },
      { id: "sonnet", label: "Sonnet: stronger, slower" },
      { id: "opus", label: "Opus: strongest, slowest" },
    ],
  },
  "codex-cli": {
    label: "ChatGPT subscription",
    via: "Codex CLI (codex)",
    defaultModel: "gpt-6-luna",
    models: [{ id: "gpt-6-luna", label: "gpt-6-luna: fast and light (recommended)" }],
  },
  anthropic: {
    label: "Anthropic API key",
    via: "Claude API",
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
    defaultModel: "gpt-6-luna",
    models: [{ id: "gpt-6-luna", label: "gpt-6-luna: fast and light (recommended)" }],
  },
};

// ---------- settings ----------

const DEFAULT_SETTINGS = { provider: null, models: {}, keys: {} };

export async function readSettings() {
  try {
    const s = JSON.parse(await readFile(SETTINGS_FILE, "utf8"));
    return { ...DEFAULT_SETTINGS, ...s, models: { ...(s.models || {}) }, keys: { ...(s.keys || {}) } };
  } catch (err) {
    if (err.code === "ENOENT") return structuredClone(DEFAULT_SETTINGS);
    throw err;
  }
}

async function writeSettings(s) {
  await mkdir(DATA_DIR, { recursive: true, mode: 0o700 });
  const tmp = SETTINGS_FILE + ".tmp";
  await writeFile(tmp, JSON.stringify(s, null, 2), { mode: 0o600 });
  await chmod(tmp, 0o600);
  await rename(tmp, SETTINGS_FILE);
}

function maskKey(k) {
  if (!k) return null;
  return k.slice(0, Math.min(7, k.length - 4)) + "…" + k.slice(-4);
}

// ---------- CLI helpers ----------

function findBinary(name) {
  const dirs = (process.env.PATH || "").split(path.delimiter);
  dirs.push(path.join(os.homedir(), ".local", "bin"), "/usr/local/bin", "/opt/homebrew/bin");
  for (const d of dirs) {
    if (!d) continue;
    const p = path.join(d, name);
    if (existsSync(p)) return p;
  }
  return null;
}

// Environment for subscription CLIs: drop API-key variables so the CLI uses the signed-in
// subscription instead of silently billing an API key, and drop variables that would make a
// nested Claude Code think it runs inside another session.
function cliEnv(provider) {
  const env = { ...process.env };
  for (const k of Object.keys(env)) {
    if (provider === "claude-cli" && (k.startsWith("ANTHROPIC_") || k.startsWith("CLAUDECODE") || k === "CLAUDE_CODE_ENTRYPOINT")) delete env[k];
    if (provider === "codex-cli" && (k === "OPENAI_API_KEY" || k === "CODEX_API_KEY")) delete env[k];
  }
  env.NO_COLOR = "1";
  return env;
}

function run(bin, args, { input = "", env, cwd, timeout = CLI_TIMEOUT_MS } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { env, cwd, stdio: ["pipe", "pipe", "pipe"] });
    let out = "", err = "";
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error(`${path.basename(bin)} timed out after ${Math.round(timeout / 1000)}s`));
    }, timeout);
    child.stdout.on("data", (d) => { out += d; if (out.length > 5e6) child.kill("SIGKILL"); });
    child.stderr.on("data", (d) => { err += d; if (err.length > 1e6) err = err.slice(-1e5); });
    child.on("error", (e) => { clearTimeout(timer); reject(e); });
    child.on("close", (code) => { clearTimeout(timer); resolve({ code, out, err }); });
    child.stdin.on("error", () => {});
    child.stdin.end(input);
  });
}

async function scratchDir() {
  return mkdtemp(path.join(os.tmpdir(), "ged-grader-"));
}

async function claudeStatus() {
  const bin = findBinary("claude");
  if (!bin) return { installed: false, loggedIn: false };
  try {
    const r = await run(bin, ["auth", "status", "--json"], { env: cliEnv("claude-cli"), timeout: 20_000 });
    const j = JSON.parse(r.out);
    return {
      installed: true,
      loggedIn: Boolean(j.loggedIn),
      method: j.authMethod || null,
      plan: j.subscriptionType || j.planTier || null,
      subscription: j.authMethod === "claude.ai",
    };
  } catch {
    return { installed: true, loggedIn: false };
  }
}

async function codexStatus() {
  const bin = findBinary("codex");
  if (!bin) return { installed: false, loggedIn: false };
  try {
    const r = await run(bin, ["login", "status"], { env: cliEnv("codex-cli"), timeout: 20_000 });
    const text = (r.out + r.err).trim();
    const loggedIn = r.code === 0 && /logged in/i.test(text) && !/not logged in/i.test(text);
    return { installed: true, loggedIn, method: /chatgpt/i.test(text) ? "ChatGPT" : loggedIn ? "API key" : null, subscription: /chatgpt/i.test(text) };
  } catch {
    return { installed: true, loggedIn: false };
  }
}

async function codexModels() {
  try {
    const home = process.env.CODEX_HOME || path.join(os.homedir(), ".codex");
    const j = JSON.parse(await readFile(path.join(home, "models_cache.json"), "utf8"));
    const list = (j.models || []).filter((m) => m.slug && !/review|auto/.test(m.slug) && m.visibility !== "hide");
    if (!list.length) return null;
    return list.map((m) => ({
      id: m.slug,
      label: `${m.display_name || m.slug}${m.description ? ": " + m.description : ""}${m.slug === "gpt-6-luna" ? " (recommended)" : ""}`,
    }));
  } catch {
    return null;
  }
}

// ---------- status / config ----------

export async function status() {
  const s = await readSettings();
  const [claude, codex, cxModels] = await Promise.all([claudeStatus(), codexStatus(), codexModels()]);
  const providers = {
    "claude-cli": { ...PROVIDERS["claude-cli"], ...claude, ready: claude.loggedIn },
    "codex-cli": { ...PROVIDERS["codex-cli"], ...codex, models: cxModels || PROVIDERS["codex-cli"].models, ready: codex.loggedIn },
    anthropic: { ...PROVIDERS.anthropic, keySet: Boolean(s.keys.anthropic), keyHint: maskKey(s.keys.anthropic), ready: Boolean(s.keys.anthropic) },
    openai: { ...PROVIDERS.openai, keySet: Boolean(s.keys.openai), keyHint: maskKey(s.keys.openai), ready: Boolean(s.keys.openai) },
  };
  for (const [id, p] of Object.entries(providers)) p.model = s.models[id] || p.defaultModel;
  const active = s.provider && providers[s.provider]?.ready ? s.provider : null;
  return { provider: s.provider, active, connected: Boolean(active), providers, login: loginState() };
}

export async function configure({ provider, model }) {
  const s = await readSettings();
  if (provider !== undefined) {
    if (provider !== null && !Object.hasOwn(PROVIDERS, provider)) throw httpError(400, "Unknown provider");
    s.provider = provider;
  }
  if (model !== undefined) {
    const p = provider ?? s.provider;
    if (!p) throw httpError(400, "Choose a provider first");
    if (typeof model !== "string" || !/^[A-Za-z0-9._:\-\/]{1,80}$/.test(model)) throw httpError(400, "Invalid model name");
    s.models[p] = model;
  }
  await writeSettings(s);
  return status();
}

export async function setKey({ provider, key }) {
  if (provider !== "anthropic" && provider !== "openai") throw httpError(400, "Keys are only used for the anthropic and openai providers");
  const s = await readSettings();
  if (!key) {
    delete s.keys[provider];
    if (s.provider === provider) s.provider = null;
  } else {
    if (typeof key !== "string" || key.length > 400 || /\s/.test(key.trim()) || key.trim().length < 20) throw httpError(400, "That doesn't look like an API key");
    s.keys[provider] = key.trim();
    s.provider = provider;
  }
  await writeSettings(s);
  return status();
}

export async function listModels(provider) {
  const s = await readSettings();
  if (provider === "anthropic" && s.keys.anthropic) {
    const client = new Anthropic({ apiKey: s.keys.anthropic, authToken: null });
    const ids = [];
    for await (const m of client.models.list({ limit: 100 })) ids.push({ id: m.id, label: m.display_name || m.id });
    return ids;
  }
  if (provider === "openai" && s.keys.openai) {
    const client = new OpenAI({ apiKey: s.keys.openai });
    const ids = [];
    for await (const m of client.models.list()) if (/^(gpt|o\d)/.test(m.id) && !/audio|realtime|image|tts|transcribe|search/.test(m.id)) ids.push({ id: m.id, label: m.id });
    return ids.sort((a, b) => a.id.localeCompare(b.id));
  }
  if (provider === "codex-cli") return (await codexModels()) || PROVIDERS["codex-cli"].models;
  if (Object.hasOwn(PROVIDERS, provider)) return PROVIDERS[provider].models;
  throw httpError(400, "Unknown provider");
}

export function httpError(status, message) {
  const e = new Error(message);
  e.status = status;
  return e;
}

// ---------- calling a model for structured JSON ----------

async function callClaudeCli(model, system, user, schema) {
  const bin = findBinary("claude");
  if (!bin) throw httpError(400, "Claude Code CLI not found. Install it from https://claude.com/claude-code and sign in.");
  const cwd = await scratchDir();
  try {
    const args = [
      "-p",
      "--model", model,
      "--tools", "",
      "--restricted",
      "--strict-mcp-config",
      "--setting-sources", "",
      "--disable-slash-commands",
      "--no-session-persistence",
      "--output-format", "json",
      "--json-schema", JSON.stringify(schema),
      "--system-prompt", system,
    ];
    const r = await run(bin, args, { input: user, env: cliEnv("claude-cli"), cwd });
    let j;
    try {
      j = JSON.parse(r.out.trim().split("\n").filter(Boolean).pop() || "");
    } catch {
      throw httpError(502, `Claude CLI returned no JSON. ${tail(r.err || r.out)}`);
    }
    if (j.is_error || !j.structured_output) {
      const msg = j.result || j.error || j.subtype || "unknown error";
      if (/log ?in|auth|credential/i.test(String(msg))) throw httpError(401, "Claude CLI is not signed in. Use Settings → Connect to sign in.");
      throw httpError(502, `Claude CLI error: ${tail(String(msg))}`);
    }
    return j.structured_output;
  } finally {
    rm(cwd, { recursive: true, force: true }).catch(() => {});
  }
}

async function callCodexCli(model, system, user, schema) {
  const bin = findBinary("codex");
  if (!bin) throw httpError(400, "Codex CLI not found. Install it (npm i -g @openai/codex) and sign in with ChatGPT.");
  const cwd = await scratchDir();
  try {
    const schemaFile = path.join(cwd, "schema.json");
    const outFile = path.join(cwd, "out.json");
    await writeFile(schemaFile, JSON.stringify(schema));
    const work = path.join(cwd, "work");
    await mkdir(work);
    const args = [
      "exec",
      "--ephemeral",
      "--ignore-user-config",
      "--ignore-rules",
      "--skip-git-repo-check",
      "-s", "read-only",
      "--color", "never",
      "-C", work,
      "--output-schema", schemaFile,
      "-o", outFile,
      "-m", model,
      "-",
    ];
    const prompt = `${system}\n\nDo not run commands or read files; everything you need is below. Reply only with the JSON object.\n\n${user}`;
    const r = await run(bin, args, { input: prompt, env: cliEnv("codex-cli"), cwd: work });
    let text = "";
    try {
      text = await readFile(outFile, "utf8");
    } catch {
      const msg = tail(r.err || r.out);
      if (/log ?in|auth|unauthori[sz]ed|401/i.test(msg)) throw httpError(401, "Codex CLI is not signed in. Use Settings → Connect to sign in with ChatGPT.");
      throw httpError(502, `Codex CLI error: ${msg}`);
    }
    return parseJsonLoose(text);
  } finally {
    rm(cwd, { recursive: true, force: true }).catch(() => {});
  }
}

const FALLBACK_MODELS = new Set(["claude-opus-5-5", "claude-sonnet-5-5", "claude-fable-5-2", "claude-opus-5"]);

async function callAnthropic(apiKey, model, system, user, schema) {
  const client = new Anthropic({ apiKey, authToken: null, maxRetries: 2, timeout: 120_000 });
  const params = {
    model,
    max_tokens: 4000,
    system,
    messages: [{ role: "user", content: user }],
    output_config: { format: { type: "json_schema", schema }, effort: "low" },
  };
  let resp;
  try {
    resp = FALLBACK_MODELS.has(model)
      ? await client.beta.messages.create({ ...params, betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" })
      : await client.messages.create(params);
  } catch (err) {
    if (err instanceof Anthropic.AuthenticationError) throw httpError(401, "Anthropic rejected the API key. Check it in Settings.");
    if (err instanceof Anthropic.PermissionDeniedError) throw httpError(403, "This Anthropic key can't use that model.");
    if (err instanceof Anthropic.NotFoundError) throw httpError(400, `Model "${model}" was not found. Pick another model in Settings.`);
    if (err instanceof Anthropic.RateLimitError) throw httpError(429, "Anthropic rate limit hit. Wait a moment and try again.");
    if (err instanceof Anthropic.BadRequestError) throw httpError(400, `Anthropic: ${err.message}`);
    if (err instanceof Anthropic.APIError) throw httpError(502, `Anthropic API error ${err.status ?? ""}: ${err.message}`);
    throw err;
  }
  if (resp.stop_reason === "refusal") throw httpError(422, "The model declined to grade this answer.");
  if (resp.stop_reason === "max_tokens") throw httpError(502, "The grader's reply was cut off. Try again.");
  const text = resp.content.filter((b) => b.type === "text").map((b) => b.text).join("");
  return parseJsonLoose(text);
}

async function callOpenAI(apiKey, model, system, user, schema) {
  const client = new OpenAI({ apiKey, maxRetries: 2, timeout: 120_000 });
  let resp;
  try {
    resp = await client.responses.create({
      model,
      instructions: system,
      input: user,
      text: { format: { type: "json_schema", name: "grade", schema, strict: true } },
    });
  } catch (err) {
    if (err instanceof OpenAI.AuthenticationError) throw httpError(401, "OpenAI rejected the API key. Check it in Settings.");
    if (err instanceof OpenAI.NotFoundError) throw httpError(400, `Model "${model}" isn't available to this key. Pick another model in Settings.`);
    if (err instanceof OpenAI.RateLimitError) throw httpError(429, "OpenAI rate limit or quota hit. Wait a moment and try again.");
    if (err instanceof OpenAI.APIError) throw httpError(502, `OpenAI API error ${err.status ?? ""}: ${err.message}`);
    throw err;
  }
  return parseJsonLoose(resp.output_text);
}

function parseJsonLoose(text) {
  const t = String(text || "").trim();
  try {
    return JSON.parse(t);
  } catch {
    const m = t.match(/\{[\s\S]*\}/);
    if (m) return JSON.parse(m[0]);
    throw httpError(502, "The grader did not return valid JSON. Try again.");
  }
}

function tail(s) {
  const t = String(s || "").trim().split("\n").filter(Boolean).slice(-3).join(" ");
  return t.length > 400 ? t.slice(-400) : t;
}

export async function callModel(system, user, schema) {
  const s = await readSettings();
  const provider = s.provider;
  if (!provider) throw httpError(409, "Connect an AI provider in Settings to use AI grading.");
  const model = s.models[provider] || PROVIDERS[provider].defaultModel;
  switch (provider) {
    case "claude-cli": return { provider, model, data: await callClaudeCli(model, system, user, schema) };
    case "codex-cli": return { provider, model, data: await callCodexCli(model, system, user, schema) };
    case "anthropic":
      if (!s.keys.anthropic) throw httpError(409, "Add your Anthropic API key in Settings.");
      return { provider, model, data: await callAnthropic(s.keys.anthropic, model, system, user, schema) };
    case "openai":
      if (!s.keys.openai) throw httpError(409, "Add your OpenAI API key in Settings.");
      return { provider, model, data: await callOpenAI(s.keys.openai, model, system, user, schema) };
    default:
      throw httpError(409, "Unknown provider in settings.");
  }
}

export async function testConnection() {
  const schema = { type: "object", properties: { ok: { type: "boolean" }, sum: { type: "integer" } }, required: ["ok", "sum"], additionalProperties: false };
  const t0 = Date.now();
  const r = await callModel("You are a connection test. Reply with JSON only.", "Return ok=true and sum = 17 + 25.", schema);
  return { ok: r.data.ok === true && r.data.sum === 42, provider: r.provider, model: r.model, ms: Date.now() - t0 };
}

// ---------- sign-in flows for the subscription CLIs ----------
// One login at a time. The CLI prints a sign-in URL (and for Codex a one-time code); the UI shows
// it, and for Claude the user pastes back the code shown after signing in.

let login = null;

function loginState() {
  if (!login) return null;
  return { provider: login.provider, state: login.state, url: login.url, code: login.code, needsCode: login.needsCode, message: login.message };
}

export async function startLogin(provider) {
  if (provider !== "claude-cli" && provider !== "codex-cli") throw httpError(400, "Sign-in is only for the subscription providers");
  cancelLogin();
  const bin = findBinary(provider === "claude-cli" ? "claude" : "codex");
  if (!bin) throw httpError(400, `${provider === "claude-cli" ? "Claude Code" : "Codex"} CLI is not installed.`);
  const args = provider === "claude-cli" ? ["auth", "login", "--claudeai"] : ["login", "--device-auth"];
  const env = { ...cliEnv(provider), BROWSER: "true" }; // don't try to open a browser on the server; the UI links to it
  const child = spawn(bin, args, { env, stdio: ["pipe", "pipe", "pipe"] });
  const me = { provider, child, state: "starting", url: null, code: null, needsCode: provider === "claude-cli", message: "", buf: "" };
  login = me;
  const onData = (d) => {
    me.buf = (me.buf + d.toString()).slice(-20000);
    const clean = me.buf.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, "");
    const url = clean.match(/https:\/\/[^\s"'<>]+/);
    if (url && !me.url) me.url = url[0];
    const code = provider === "codex-cli" && clean.match(/\b([A-Z0-9]{4}-[A-Z0-9]{4,5})\b/);
    if (code) me.code = code[1];
    if (me.url && me.state === "starting") me.state = "waiting";
  };
  child.stdout.on("data", onData);
  child.stderr.on("data", onData);
  child.stdin.on("error", () => {});
  child.on("error", (e) => { me.state = "error"; me.message = e.message; });
  child.on("close", async (code) => {
    if (login !== me) return;
    const st = provider === "claude-cli" ? await claudeStatus() : await codexStatus();
    if (st.loggedIn) {
      me.state = "done";
      me.message = "Signed in.";
      const s = await readSettings();
      s.provider = provider;
      await writeSettings(s);
    } else if (me.state !== "cancelled") {
      me.state = "error";
      me.message = `Sign-in did not finish (exit ${code}). ${tail(me.buf.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, ""))}`;
    }
  });
  me.timer = setTimeout(() => { if (login === me && me.state !== "done") cancelLogin("Sign-in timed out."); }, 10 * 60_000);
  // wait briefly for the URL so the first response can include it
  for (let i = 0; i < 40 && !me.url && me.state === "starting"; i++) await new Promise((r) => setTimeout(r, 250));
  return loginState();
}

export function submitLoginCode(code) {
  if (!login || login.state !== "waiting") throw httpError(409, "No sign-in is waiting for a code");
  if (typeof code !== "string" || !code.trim() || code.length > 2000 || /[\r\n]/.test(code.trim())) throw httpError(400, "Paste the code shown after signing in");
  login.child.stdin.write(code.trim() + "\n");
  login.state = "verifying";
  return loginState();
}

export function cancelLogin(message = "Sign-in cancelled.") {
  if (!login) return null;
  const l = login;
  clearTimeout(l.timer);
  if (l.state !== "done") {
    l.state = "cancelled";
    l.message = message;
  }
  try { l.child.kill("SIGTERM"); } catch {}
  return loginState();
}

export function currentLogin() {
  return loginState();
}
