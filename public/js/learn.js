// Missed questions return each round until every question has been answered correctly.
import { h, clear, shuffle, announce, fill, focusMode } from "./dom.js";
import * as api from "./api.js";
import { learn as store, results } from "./store.js";
import { isAnswered, isCorrect } from "./grading.js";
import { renderQuestionBody, renderFeedback, renderPassage, questionSummaryText, sourceLine, workLayout } from "./question.js";
import { toolButtons, closeTools } from "./tools.js";
import { subjectName, kindTag } from "./common.js";

let cleanup = null;
export function teardown() {
  if (cleanup) cleanup();
  cleanup = null;
  closeTools();
}

function roundOrder(pool, ids, shuffled) {
  if (shuffled) return shuffle(ids);
  const included = new Set(ids);
  return pool.filter((id) => included.has(id));
}

export function setLearnOrder(test, shuffled) {
  const state = store.get(test);
  if (!state?.pool || state.fresh) {
    store.set(test, { fresh: true, subset: state?.subset, shuffled });
    return;
  }
  if (state.shuffled === shuffled) return;
  // Keep completed questions and any answer currently on screen in place.
  const keepCurrent = state.current?.revealed || state.current?.response != null;
  const offset = state.pos + (keepCurrent ? 1 : 0);
  const remaining = roundOrder(state.pool, state.queue.slice(offset), shuffled);
  state.queue = state.queue.slice(0, offset).concat(remaining);
  state.shuffled = shuffled;
  store.set(test, state);
}

function freshState(test, subset, shuffled = false) {
  const ids = test.questions.map((q) => q.id);
  const pool = subset && subset.length ? ids.filter((id) => subset.includes(id)) : ids;
  return { pool, subset: subset && subset.length ? pool : null, round: 1, shuffled, queue: roundOrder(pool, pool, shuffled), pos: 0, next: [], mastered: [], stats: {}, roundLog: {}, current: null, done: false, startedAt: new Date().toISOString() };
}

export async function learnPage(main, { kind, subject, id }) {
  teardown();
  const test = await api.test(kind, subject, id);
  let st = store.get(test);
  if (st?.pool && st.shuffled == null) {
    setLearnOrder(test, false);
    st = store.get(test);
  }
  if (!st || st.fresh || !Array.isArray(st.pool)) {
    st = freshState(test, st?.subset, st?.shuffled);
    store.set(test, st);
    return run(main, test, st);
  }
  // drop questions that no longer exist (test file edited)
  const known = new Set(test.questions.map((q) => q.id));
  for (const k of ["pool", "queue", "next", "mastered"]) st[k] = st[k].filter((x) => known.has(x));
  if (!st.pool.length) { st = freshState(test, null, st.shuffled); store.set(test, st); }
  return intro(main, test, st);
}

function intro(main, test, st) {
  fill(main, 
    h("div", { class: "crumbs" }, h("a", { href: "#/" }, "Subjects"), " › ", h("a", { href: `#/subject/${test.subject}` }, subjectName(test.subject)), " › Learn"),
    h("div", { class: "page-head" }, h("div", { class: "row" }, h("span", { class: "tag" }, "Learn mode"), kindTag(test.kind)), h("h1", {}, test.title)),
    h("section", { class: "card stack" },
      st.done ? h("p", {}, "You finished this set, getting every question right at least once.") : h("p", {}, `You're in round ${st.round}: ${st.mastered.length} of ${st.pool.length} questions learned.`),
      progress(st),
      h("div", { class: "row" },
        st.done ? null : h("button", { class: "btn primary", onclick: () => run(main, test, st) }, "Keep going"),
        h("button", { class: "btn", onclick: () => { const ns = freshState(test, null, st.shuffled); store.set(test, ns); run(main, test, ns); } }, `Start over with all ${test.questions.length} questions`),
        st.subset ? h("button", { class: "btn ghost", onclick: () => { const ns = freshState(test, st.subset, st.shuffled); store.set(test, ns); run(main, test, ns); } }, `Restart the ${st.subset.length} missed questions`) : null)),
    howItWorks(),
  );
}

function howItWorks() {
  return h("details", { class: "disclosure" }, h("summary", {}, "How Learn mode works"),
    h("ul", { class: "tight" },
      h("li", {}, "Each round follows test order unless you select shuffle. You get feedback after every question."),
      h("li", {}, "Every question you miss goes into the next round. Questions you get right are learned."),
      h("li", {}, "Rounds keep going, with only the misses, until every question is learned."),
      h("li", {}, "Your progress is saved in this browser, so you can stop and come back anytime.")));
}

function progress(st) {
  const pct = st.pool.length ? Math.round((st.mastered.length / st.pool.length) * 100) : 0;
  const bar = h("span");
  bar.style.width = pct + "%";
  return h("div", {},
    h("div", { class: "progress", role: "progressbar", "aria-valuemin": "0", "aria-valuemax": String(st.pool.length), "aria-valuenow": String(st.mastered.length), "aria-label": "Questions learned" }, bar),
    h("div", { class: "row small muted", style: { marginTop: ".3rem" } }, h("span", {}, `${st.mastered.length} learned`), h("span", { class: "spacer" }), h("span", {}, `${st.pool.length - st.mastered.length} to go`)));
}

function run(main, test, st) {
  teardown();
  const byId = new Map(test.questions.map((q) => [q.id, q]));
  let primary = null;
  const save = () => store.set(test, st);
  const onKey = (e) => {
    if (e.target.closest("input, textarea, select, dialog, .floating, .tutor-followup, .vocab-trigger") || e.altKey || e.ctrlKey || e.metaKey) return;
    const cur = st.current && byId.get(st.current.qid);
    if (cur && !st.current.revealed && (cur.type === "choice" || cur.type === "multi")) {
      const k = e.key.toUpperCase();
      const i = "ABCDEFGH".indexOf(k) >= 0 ? "ABCDEFGH".indexOf(k) : "12345678".indexOf(e.key);
      if (i >= 0 && i < cur.choices.length) { e.preventDefault(); main.querySelector(`.choice[data-index="${i}"]`)?.click(); return; }
    }
    if (e.key === "Enter" && primary && !primary.disabled && !e.target.closest("button")) { e.preventDefault(); primary.click(); }
  };
  document.addEventListener("keydown", onKey);
  cleanup = () => document.removeEventListener("keydown", onKey);

  function keepFocus() {
    const a = document.activeElement;
    const idx = a && a.closest && a.closest(".choice") ? a.closest(".choice").dataset.index : null;
    const sel = a && a.tagName === "SELECT" ? a.getAttribute("aria-label") : null;
    return () => {
      if (idx != null) main.querySelector(`.choice[data-index="${idx}"]`)?.focus({ preventScroll: true });
      else if (sel) main.querySelector(`select[aria-label="${sel}"]`)?.focus({ preventScroll: true });
    };
  }

  function render() {
    const restore = keepFocus();
    draw();
    restore();
  }

  function draw() {
    if (st.done) return renderDone();
    if (st.pos >= st.queue.length) return renderRoundEnd();
    const qid = st.queue[st.pos];
    const q = byId.get(qid);
    if (!q) { st.pos++; save(); return render(); }
    if (!st.current || st.current.qid !== qid) st.current = { qid, response: null, revealed: false };
    const cur = st.current;
    const passage = renderPassage(test, q);
    const actions = h("div", { class: "runner-actions" });
    const update = () => {
      clear(actions);
      if (!cur.revealed) {
        primary = h("button", { class: "btn primary", disabled: !isAnswered(q, cur.response), onclick: check }, "Check answer");
        actions.append(primary, h("button", { class: "btn ghost", onclick: () => { cur.response = null; check(); } }, "I don't know"));
      } else {
        primary = h("button", { class: "btn primary", onclick: advance }, st.pos + 1 >= st.queue.length ? "Finish round" : "Continue →");
        actions.append(primary);
        if (!isCorrect(q, cur.response)) actions.append(h("span", { class: "small muted note" }, "This one will come back next round."));
      }
    };
    const body = renderQuestionBody(test, q, {
      response: cur.response,
      revealed: cur.revealed,
      onChange: (v, o = {}) => { cur.response = v === "" ? null : v; save(); o.silent ? update() : render(); },
    });
    update();
    focusMode(true);
    const card = h("section", { class: "qcard" },
      h("div", { class: "qmeta" }, q.topic ? h("span", { class: "tag" }, q.topic) : null, (st.stats[qid]?.wrong || 0) > 0 ? h("span", { class: "tag warn" }, `Missed ${st.stats[qid].wrong}× before`) : null),
      body,
      cur.revealed ? renderFeedback(test, q, cur.response, { compact: false }) : null,
      actions,
      sourceLine(test, q));
    fill(main, h("div", { class: "runner" },
      h("div", { class: "runner-head" },
        h("div", { class: "runner-title" },
          h("h1", {}, test.title),
          h("a", { class: "btn ghost small", href: `#/subject/${test.subject}` }, "Save & exit")),
        h("div", { class: "runner-status" },
          h("span", { class: "tag" }, `Round ${st.round}`),
          h("span", { class: "counter" }, `${st.pos + 1} of ${st.queue.length}`),
          h("span", { class: "small muted" }, `${st.mastered.length}/${st.pool.length} learned`),
          h("span", { class: "spacer" }),
          toolButtons(test.subject))),
      h("div", { class: "learn-progress" }, progress(st)),
      workLayout(passage, card, { key: `learn/${test.id}/${qid}/${st.round}`, passageKey: `${test.id}/${q.passage}` })));
  }

  function check() {
    const cur = st.current;
    const q = byId.get(cur.qid);
    cur.revealed = true;
    const ok = isCorrect(q, cur.response);
    st.roundLog[cur.qid] = ok;
    if (ok) {
      if (!st.mastered.includes(cur.qid)) st.mastered.push(cur.qid);
    } else {
      st.stats[cur.qid] = { wrong: (st.stats[cur.qid]?.wrong || 0) + 1 };
      if (!st.next.includes(cur.qid)) st.next.push(cur.qid);
    }
    save();
    render();
    main.querySelector(".feedback")?.scrollIntoView({ block: "nearest", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    announce(ok ? "Correct" : "Not quite");
  }

  function advance() {
    st.pos++;
    st.current = null;
    save();
    render();
    window.scrollTo({ top: 0 });
    window.scrollTo({ top: 0 });
  }

  function renderRoundEnd() {
    const roundIds = st.queue;
    const right = roundIds.filter((id) => st.roundLog[id]).length;
    const missed = st.next.slice();
    if (!missed.length) {
      st.done = true;
      st.finishedAt = new Date().toISOString();
      save();
      results.add({ stamp: Date.now().toString(36), kind: test.kind, subject: test.subject, id: test.id, title: test.title, date: st.finishedAt, mode: "learn", rounds: st.round, correct: st.pool.length, total: st.pool.length, pct: 100, scaled: null, byTopic: {}, missed: [], responses: {} });
      return renderDone();
    }
    primary = h("button", { class: "btn primary big", onclick: nextRound }, `Start round ${st.round + 1} (${missed.length} question${missed.length === 1 ? "" : "s"})`);
    fill(main, h("div", { class: "runner" },
      h("section", { class: "card stack" },
        h("div", { class: "round-banner" }, h("span", { class: "round" }, `Round ${st.round} done`)),
        h("div", { class: "row" }, h("div", { class: "big-number" }, `${right}/${roundIds.length}`), h("div", {}, h("b", {}, "correct this round"), h("div", { class: "muted small" }, `${st.mastered.length} of ${st.pool.length} learned overall`))),
        progress(st),
        h("h2", {}, "Coming back next round"),
        h("ul", { class: "tight" }, missed.map((id) => h("li", {}, questionSummaryText(byId.get(id)).slice(0, 140) + "…"))),
        h("div", { class: "row" }, primary, h("a", { class: "btn ghost", href: `#/subject/${test.subject}` }, "Take a break")))));
  }

  function nextRound() {
    st.round++;
    st.queue = roundOrder(st.pool, st.next, st.shuffled);
    st.next = [];
    st.pos = 0;
    st.roundLog = {};
    st.current = null;
    save();
    render();
  }

  function renderDone() {
    primary = null;
    const tough = Object.entries(st.stats).sort((a, b) => b[1].wrong - a[1].wrong).slice(0, 5);
    fill(main, h("div", { class: "runner" },
      h("section", { class: "card stack" },
        h("h1", {}, "🎉 All learned!"),
        h("p", {}, `You answered all ${st.pool.length} questions correctly${st.round > 1 ? ` in ${st.round} rounds` : " on the first try"}.`),
        tough.length ? h("div", {}, h("h2", {}, "Toughest questions"), h("ul", { class: "tight" }, tough.map(([id, v]) => h("li", {}, `${questionSummaryText(byId.get(id) || { html: id }).slice(0, 120)}… (missed ${v.wrong}×)`)))) : null,
        h("div", { class: "row" },
          h("button", { class: "btn primary", onclick: () => { const ns = freshState(test, null, st.shuffled); store.set(test, ns); Object.assign(st, ns); render(); } }, "Learn the whole set again"),
          h("a", { class: "btn", href: `#/test/${test.kind}/${test.subject}/${test.id}` }, "Take it as a practice test"),
          h("a", { class: "btn ghost", href: `#/subject/${test.subject}` }, "Back to " + subjectName(test.subject))))));
  }

  render();
}
