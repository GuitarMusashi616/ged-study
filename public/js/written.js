// Written (typed-answer) mode. Answers are graded by the AI the user connected in Settings,
// against the scoring guide and model answer stored with each question.
import { h, clear, sanitize, fmtDuration, fmtDate, fill, focusMode } from "./dom.js";
import * as api from "./api.js";
import { written as store } from "./store.js";
import { renderPassage, sourceLine, workLayout } from "./question.js";
import { toolButtons, closeTools } from "./tools.js";
import { subjectName, SUBJECT_INFO, SUBJECT_ORDER, errorBox } from "./common.js";

let cleanup = null;
export function teardown() {
  if (cleanup) cleanup();
  cleanup = null;
  closeTools();
}

async function aiStatus() {
  try {
    return await api.ai.status();
  } catch {
    return { connected: false };
  }
}

function connectBanner(st) {
  if (st.connected) {
    const p = st.providers[st.active];
    return h("div", { class: "callout info" }, h("p", {}, h("b", {}, "AI grading is on. "), `Graded by ${p.label} (${p.model}). `, h("a", { href: "#/settings" }, "Change")));
  }
  if (st.static) {
    return h("div", { class: "callout info" },
      h("p", {}, h("b", {}, "AI grading isn't available on the web version. "), "You can still write answers and compare them with the model answer and scoring guide. To have an AI grade your answers with your Claude or ChatGPT subscription or an API key, run GED Study on your own computer."),
      h("a", { class: "btn small", href: api.REPO_URL + "#run-it-on-your-computer", target: "_blank", rel: "noopener" }, "How to run it locally"));
  }
  return h("div", { class: "callout warn" },
    h("p", {}, h("b", {}, "Connect an AI to get your answers graded. "), "Use your Claude or ChatGPT subscription, or an API key. Until then you can still write answers and compare them with the model answer yourself."),
    h("a", { class: "btn small", href: "#/settings" }, "Connect in Settings"));
}

export async function writtenHome(main) {
  const [cat, st] = await Promise.all([api.catalog(), aiStatus()]);
  const sets = cat.tests.filter((t) => t.kind === "written");
  fill(main, 
    h("div", { class: "page-head" }, h("h1", {}, "Written answers"), h("p", {}, "Practice the explaining the GED asks for: constructed responses in every subject plus full extended-response essays. Type your answer and an AI grades it against the official-style scoring guide and a model answer, then tells you what you got right and what was missing.")),
    connectBanner(st),
    h("div", { class: "grid cols-2 section" }, SUBJECT_ORDER.flatMap((s) => sets.filter((t) => t.subject === s).map((t) =>
      h("a", { class: "card subject-card", href: `#/written/${t.subject}/${t.id}`, dataset: { subject: t.subject } },
        h("div", { class: "subject-icon", "aria-hidden": "true" }, SUBJECT_INFO[t.subject].icon),
        h("h3", {}, t.title),
        h("p", {}, t.description),
        h("div", { class: "stat-row" }, h("span", {}, h("b", {}, t.count), "prompts"), t.types.essay ? h("span", {}, h("b", {}, t.types.essay), "essays") : null))))));
}

export async function writtenSet(main, { subject, id }) {
  const [test, st] = await Promise.all([api.test("written", subject, id), aiStatus()]);
  const shorts = test.questions.filter((q) => q.type === "written");
  const essays = test.questions.filter((q) => q.type === "essay");
  const row = (q, i) => {
    const saved = store.get(subject, id, q.id);
    const last = saved.attempts?.[0];
    return h("a", { href: `#/written/${subject}/${id}/${q.id}` },
      h("span", { class: "qtitle" }, q.type === "essay" ? h("b", {}, q.title) : `${i + 1}. ${plain(q.html).slice(0, 150)}${plain(q.html).length > 150 ? "…" : ""}`, h("small", {}, q.topic)),
      last ? h("span", { class: "tag " + (last.score === last.maxScore ? "real" : last.score === 0 ? "bad" : "warn") }, `${last.score}/${last.maxScore}`) : saved.draft ? h("span", { class: "tag" }, "Draft") : null);
  };
  fill(main, 
    h("div", { class: "crumbs" }, h("a", { href: "#/written" }, "Written"), " › ", subjectName(subject)),
    h("div", { class: "page-head" }, h("h1", {}, test.title), h("p", {}, test.description), h("p", { class: "small muted" }, test.provenance)),
    connectBanner(st),
    essays.length ? h("section", { class: "section" }, h("h2", {}, "Extended response essays ", h("span", { class: "tag" }, "45 min each")), h("div", { class: "qlist" }, essays.map(row))) : null,
    h("section", { class: "section" }, h("h2", {}, "Short answers"), h("div", { class: "qlist" }, shorts.map(row))));
}

function plain(html) {
  const d = document.createElement("div");
  d.append(sanitize(html));
  return d.textContent.replace(/\s+/g, " ").trim();
}

export async function writtenQuestion(main, { subject, id, qid }) {
  teardown();
  const [test, st] = await Promise.all([api.test("written", subject, id), aiStatus()]);
  const q = test.questions.find((x) => x.id === qid);
  if (!q) {
    fill(main, errorBox(new Error("Question not found")));
    return;
  }
  const idx = test.questions.indexOf(q);
  const nextQ = test.questions[idx + 1];
  const saved = store.get(subject, id, qid);
  const isEssay = q.type === "essay";
  let busy = false;

  const ta = h("textarea", { id: "answer", "aria-label": "Your answer", spellcheck: "true", placeholder: isEssay ? "Write your essay here. Plan first: pick the better-supported side, gather evidence from both passages, then write an introduction, body paragraphs and a conclusion." : "Type your answer here…" });
  ta.value = saved.draft || "";
  const wc = h("span", { class: "wordcount" });
  const countWords = () => { const n = ta.value.trim() ? ta.value.trim().split(/\s+/).length : 0; wc.textContent = `${n} word${n === 1 ? "" : "s"}${isEssay ? " (strong GED essays are usually 300–600 words)" : ""}`; };
  countWords();
  let saveT = null;
  ta.addEventListener("input", () => {
    countWords();
    clearTimeout(saveT);
    saveT = setTimeout(() => { const s = store.get(subject, id, qid); s.draft = ta.value; store.set(subject, id, qid, s); }, 400);
  });

  // essay timer
  let timerEl = null, interval = null;
  if (isEssay) {
    const limit = (q.timeMinutes || 45) * 60_000;
    let started = saved.timerStart || null;
    timerEl = h("span", { class: "timer" }, `${q.timeMinutes || 45}:00`);
    const tick = () => {
      if (!started) return;
      const left = limit - (Date.now() - started);
      timerEl.textContent = left >= 0 ? `${fmtDuration(left)} left` : `Time's up (+${fmtDuration(-left)})`;
      timerEl.classList.toggle("low", left < 5 * 60_000);
    };
    const startBtn = h("button", { class: "btn small", onclick: () => { started = Date.now(); const s = store.get(subject, id, qid); s.timerStart = started; store.set(subject, id, qid, s); startBtn.remove(); tick(); } }, "Start 45-minute timer");
    timerEl = h("span", { class: "row" }, timerEl, started ? null : startBtn);
    interval = setInterval(tick, 1000);
    tick();
  }
  cleanup = () => { clearInterval(interval); clearTimeout(saveT); const s = store.get(subject, id, qid); s.draft = ta.value; store.set(subject, id, qid, s); };

  const resultSlot = h("div");
  const answerKey = h("div");
  const gradeBtn = h("button", { class: "btn primary", disabled: !st.connected, title: st.connected ? "" : st.static ? "Run the app on your computer to use AI grading" : "Connect an AI in Settings first" }, st.connected ? "Submit for AI grading" : st.static ? "AI grading: local app only" : "AI grading: connect in Settings");
  const showKeyBtn = h("button", { class: "btn ghost" }, "Show model answer");
  gradeBtn.addEventListener("click", async () => {
    if (busy) return;
    if (!ta.value.trim()) { ta.focus(); return; }
    busy = true;
    gradeBtn.disabled = true;
    fill(resultSlot, h("div", { class: "grade-card" }, h("span", { class: "spinner" }), " Grading your answer… this usually takes 5–20 seconds."));
    try {
      const r = await api.grade(subject, id, qid, ta.value);
      const s = store.get(subject, id, qid);
      s.attempts = [{ ...r, date: new Date().toISOString(), answer: ta.value }, ...(s.attempts || [])].slice(0, 10);
      s.draft = ta.value;
      store.set(subject, id, qid, s);
      fill(resultSlot, gradeCard(q, r));
      showKey();
      resultSlot.scrollIntoView({ behavior: "smooth", block: "start" });
    } catch (e) {
      fill(resultSlot, h("div", { class: "callout bad" }, h("p", {}, h("b", {}, "Couldn't grade: "), e.message), e.status === 409 || e.status === 401 ? h("a", { class: "btn small", href: "#/settings" }, "Open Settings") : null));
    } finally {
      busy = false;
      gradeBtn.disabled = false;
    }
  });
  function showKey() {
    showKeyBtn.remove();
    fill(answerKey, keyPanel(q));
  }
  showKeyBtn.addEventListener("click", showKey);

  const passage = renderPassage(test, q);
  focusMode(true);
  fill(main, 
    h("div", { class: "crumbs" }, h("a", { href: "#/written" }, "Written"), " › ", h("a", { href: `#/written/${subject}/${id}` }, subjectName(subject)), " › ", isEssay ? "Essay" : `Question ${idx + 1}`),
    h("div", { class: "runner-head", style: { marginBottom: "1rem" } },
      h("h1", {}, isEssay ? q.title : `Written answer ${idx + 1}`),
      h("span", { class: "tag" }, q.topic),
      h("span", { class: "spacer" }), timerEl, toolButtons(subject)),
    workLayout(passage,
      h("section", { class: "qcard" },
        h("div", { class: "stem" }, sanitize(q.html)),
        h("div", { class: "answer-box" + (isEssay ? " essay" : "") }, ta),
        h("div", { class: "runner-actions static" }, gradeBtn, showKeyBtn, h("span", { class: "spacer" }), wc),
        st.connected ? null : st.static
          ? h("p", { class: "small muted" }, "AI grading works when you ", h("a", { href: api.REPO_URL + "#run-it-on-your-computer", target: "_blank", rel: "noopener" }, "run GED Study on your computer"), ". Use “Show model answer” to check yourself.")
          : h("p", { class: "small muted" }, h("a", { href: "#/settings" }, "Connect Claude, ChatGPT, or an API key"), " to turn on AI grading."),
        resultSlot,
        answerKey,
        saved.attempts?.length ? h("details", { class: "disclosure" }, h("summary", {}, `Past attempts (${saved.attempts.length})`),
          h("ul", { class: "tight" }, saved.attempts.map((a) => h("li", {}, `${fmtDate(a.date)}: ${a.score}/${a.maxScore}${a.level ? " (" + a.level + ")" : ""}`)))) : null,
        sourceLine(test, q),
        h("div", { class: "row", style: { marginTop: "1rem" } },
          h("a", { class: "btn ghost", href: `#/written/${subject}/${id}` }, "← All prompts"),
          nextQ ? h("a", { class: "btn", href: `#/written/${subject}/${id}/${nextQ.id}` }, "Next prompt →") : null)),
      { key: `written/${id}/${qid}`, passageKey: `written/${id}/${q.passage || qid}`, labels: isEssay ? ["Sources", "Your essay"] : ["Passage", "Your answer"] }));
}

function gradeCard(q, r) {
  const pct = r.maxScore ? r.score / r.maxScore : 0;
  const cls = pct >= 0.99 ? "real" : pct === 0 ? "bad" : "warn";
  return h("section", { class: "grade-card", "aria-live": "polite" },
    h("div", { class: "grade-score" },
      h("span", { class: "pts" }, `${r.score} / ${r.maxScore}`),
      r.level ? h("span", { class: "tag " + cls }, r.level) : h("span", { class: "tag " + cls }, r.type === "essay" ? "Essay score" : "Score"),
      r.gradedBy ? h("span", { class: "small muted" }, `graded by ${r.gradedBy.model}`) : null),
    h("p", {}, r.feedback),
    r.type === "essay" ? h("table", { class: "trait-table" },
      h("thead", {}, h("tr", {}, h("th", {}, "Trait"), h("th", {}, "Score"), h("th", {}, "Comment"))),
      h("tbody", {}, r.traits.map((t) => h("tr", {}, h("td", {}, `${t.trait}. ${t.name}`), h("td", { class: "tscore" }, `${t.score}/2`), h("td", {}, t.comment))))) : null,
    r.strengths?.length ? h("div", {}, h("b", {}, "What you did well"), h("ul", { class: "tight" }, r.strengths.map((x) => h("li", {}, x)))) : null,
    (r.missing?.length || r.improvements?.length) ? h("div", {}, h("b", {}, r.type === "essay" ? "How to improve" : "Missing or incorrect"), h("ul", { class: "tight" }, (r.missing || r.improvements).map((x) => h("li", {}, x)))) : null,
    r.type === "essay" ? h("p", { class: "small muted" }, "On the real GED the essay is scored 0–6 and counts double within the RLA score. AI scoring is an estimate.") : h("p", { class: "small muted" }, "AI grading is a study aid and can make mistakes. Compare with the model answer below."));
}

function keyPanel(q) {
  return h("section", { class: "stack", style: { marginTop: "1rem" } },
    h("h3", {}, q.type === "essay" ? "What a strong essay does" : "Model answer"),
    h("div", { class: "model-answer" }, q.modelAnswer),
    h("details", { class: "disclosure", open: true }, h("summary", {}, q.type === "essay" ? "Checklist" : "Key points graders look for"), h("ul", { class: "tight" }, q.keyPoints.map((k) => h("li", {}, k)))),
    q.rubric ? h("details", { class: "disclosure" }, h("summary", {}, "Scoring guide"), h("ul", { class: "tight" }, q.rubric.map((r) => h("li", {}, h("b", {}, `${r.points} – ${r.label}: `), r.description)))) : null,
    q.traits ? h("details", { class: "disclosure" }, h("summary", {}, "GED essay rubric (3 traits, 0–2 each)"), q.traits.map((t) => h("div", {}, h("b", {}, `Trait ${t.trait}: ${t.name}`), h("ul", { class: "tight" }, t.levels.map((l) => h("li", {}, l)))))) : null);
}
