// Thin client for the local server API.
// In the static build (GitHub Pages) there is no server: tests are read from prebuilt JSON
// files under data/, and AI grading runs in the browser (see browser-ai.js).
import * as browserAi from "./browser-ai.js";

export const STATIC = document.querySelector('meta[name="ged-mode"]')?.content === "static";

async function req(method, url, body) {
  const opt = { method, headers: {} };
  if (body !== undefined) {
    opt.headers["Content-Type"] = "application/json";
    opt.body = JSON.stringify(body);
  }
  let res;
  try {
    res = await fetch(url, opt);
  } catch {
    throw new Error(STATIC ? "Couldn't load data. Check your internet connection and reload." : "Can't reach the GED Study server. Is it still running? (npm start)");
  }
  let data = null;
  try {
    data = await res.json();
  } catch {}
  if (!res.ok) {
    const e = new Error((data && data.error) || (res.status === 404 ? "Not found" : `Request failed (${res.status})`));
    e.status = res.status;
    throw e;
  }
  return data;
}

const enc = encodeURIComponent;

let catalogPromise = null;
export function catalog(force = false) {
  if (force || !catalogPromise) catalogPromise = req("GET", STATIC ? "data/tests.json" : "api/tests").catch((e) => { catalogPromise = null; throw e; });
  return catalogPromise;
}

const testCache = new Map();
export async function test(kind, subject, id) {
  const key = `${kind}/${subject}/${id}`;
  if (!testCache.has(key)) {
    const p = req("GET", STATIC ? `data/${enc(kind)}/${enc(subject)}/${enc(id)}.json` : `api/test?kind=${enc(kind)}&subject=${enc(subject)}&id=${enc(id)}`);
    testCache.set(key, p);
    p.catch(() => testCache.delete(key));
  }
  return testCache.get(key);
}

export const ai = STATIC
  ? {
      status: browserAi.status,
      configure: browserAi.configure,
      setKey: browserAi.setKey,
      models: browserAi.listModels,
      test: browserAi.testConnection,
    }
  : {
      status: () => req("GET", "api/ai/status"),
      configure: (provider, model) => req("POST", "api/ai/config", { provider, model }),
      setKey: (provider, key) => req("POST", "api/ai/key", { provider, key }),
      models: (provider) => req("GET", `api/ai/models?provider=${enc(provider)}`),
      test: () => req("POST", "api/ai/test", {}),
      loginStart: (provider) => req("POST", "api/ai/login/start", { provider }),
      loginCode: (code) => req("POST", "api/ai/login/code", { code }),
      loginCancel: () => req("POST", "api/ai/login/cancel", {}),
      loginState: () => req("GET", "api/ai/login"),
    };

// Grade a typed answer. The server looks the question up itself; in the static build the
// browser grades with the already-loaded test.
export const grade = (subject, testId, questionId, answer, { test, question } = {}) =>
  STATIC ? browserAi.grade(test, question, answer) : req("POST", "api/grade", { kind: "written", subject, testId, questionId, answer });

// Subscription hand-off (static build only): the grading request to open in Claude or ChatGPT.
export const handoff = browserAi.handoff;

// Where to send people who want the full app (AI grading). Shown on the static site.
export const REPO_URL = "https://github.com/GuitarMusashi616/ged-study";

export function tutor(test, question, input) {
  if (STATIC) return browserAi.tutor(test, question, input);
  return req("POST", "api/tutor", {
    kind: test.kind, subject: test.subject, testId: test.id, questionId: question.id, ...input,
  });
}
