// Practice-test runner (real and AI-generated tests) and the results page.
import { h, clear, fmtDuration, announce, fill, focusMode, shuffle } from "./dom.js";
import { setLearnOrder } from "./learn.js";
import * as api from "./api.js";
import { prefs, sessions, results, learn as learnStore } from "./store.js";
import { isAnswered, isCorrect, summarize, scoreBand, responseLabel, answerLabel } from "./grading.js";
import { renderQuestionBody, renderFeedback, renderPassage, questionSummaryText, sourceLine, workLayout } from "./question.js";
import { toolButtons, closeTools } from "./tools.js";
import { subjectName, kindTag, go } from "./common.js";

let cleanup = null;
export function teardown() {
  if (cleanup) cleanup();
  cleanup = null;
  closeTools();
}

export async function practicePage(main, { kind, subject, id }) {
  const test = await api.test(kind, subject, id);
  const saved = sessions.get(test);
  if (saved && !saved.finished) return startScreen(main, test, saved);
  return startScreen(main, test, null);
}

function startScreen(main, test, saved) {
  const p = prefs.get();
  let feedback = saved?.feedback || p.feedback;
  let timed = saved ? Boolean(saved.timeLimitMs) : p.timer;
  const qs = test.questions;
  const best = results.best(test);
  const minutes = test.timeMinutes;
  const shuffleInput = h("input", { type: "checkbox" });
  const learnInput = h("input", { type: "checkbox", onchange: () => {
    const learning = learnInput.checked;
    feedbackCard.hidden = practiceOptions.hidden = learning;
    start.textContent = learning ? "Start Learn mode" : startLabel;
  } });
  const startLabel = saved ? "Start a new attempt" : "Start test";
  const start = h("button", { class: "btn primary big", onclick: () => {
    if (learnInput.checked) {
      setLearnOrder(test, shuffleInput.checked);
      go(`#/learn/${test.kind}/${test.subject}/${test.id}`);
      return;
    }
    sessions.clear(test);
    runTest(main, test, newSession(test, feedback, timed, shuffleInput.checked));
  } }, startLabel);
  const feedbackCard = h("section", { class: "card" },
    h("h2", {}, "Feedback"),
    h("div", { class: "choice-toggle", role: "radiogroup" },
      radio("fb", "instant", feedback === "instant", "Tell me right away", "See if you got it right, and why, after each question. Your score updates as you go.", () => (feedback = "instant")),
      radio("fb", "end", feedback === "end", "Save feedback for the end", "Like the real test: no right/wrong until you finish. Then you see your score and every explanation.", () => (feedback = "end"))));
  const practiceOptions = h("div", {},
    h("label", { class: "switch" }, h("input", { type: "checkbox", checked: timed, onchange: (e) => (timed = e.target.checked) }), minutes ? `Show a ${minutes}-minute countdown` : "Show a timer"),
    h("p", { class: "small muted", style: { marginTop: ".6rem" } }, "The timer is only a guide; you can keep working after time runs out."),
    test.subject === "math" ? h("p", { class: "small muted" }, "A calculator and the formula sheet are available during the test.") : null,
    h("p", { class: "small muted kbd-hint" }, "Keyboard: press A–E to choose, Enter to check or go on, ← → to move."));
  fill(main, 
    h("div", { class: "crumbs" }, h("a", { href: "#/" }, "Subjects"), " › ", h("a", { href: `#/subject/${test.subject}` }, subjectName(test.subject))),
    h("div", { class: "page-head" },
      h("div", { class: "row" }, kindTag(test.kind)),
      h("h1", {}, test.title),
      h("p", {}, test.description),
      h("div", { class: "row small muted" },
        h("span", {}, `${qs.length} questions`), minutes ? h("span", {}, `· ${minutes} minutes on the real test section`) : null,
        best ? h("span", {}, `· Best score so far: ${best.pct}%`) : null)),
    saved ? h("div", { class: "callout info", style: { marginBottom: "1rem" } },
      h("p", {}, h("b", {}, "You have a test in progress. "), `${Object.keys(saved.responses).length} of ${qs.length} answered.`),
      h("div", { class: "row" },
        h("button", { class: "btn primary", onclick: () => runTest(main, test, saved) }, "Resume"),
        h("button", { class: "btn", onclick: () => { sessions.clear(test); startScreen(main, test, null); } }, "Start over"))) : null,
    h("div", { class: "grid cols-2" },
      h("section", { class: "card test-options" },
        h("h2", {}, "Test options"),
        h("label", { class: "switch" }, shuffleInput, "Shuffle question order"),
        h("label", { class: "switch" }, learnInput, "Learn mode"),
        h("details", { class: "disclosure" },
          h("summary", {}, "How Learn mode works"),
          h("p", { class: "small" }, "Get feedback after each question. Repeat only the questions you missed until you get them all right. Each round follows test order unless you turn on shuffle.")),
        practiceOptions),
      feedbackCard),
    h("div", { class: "row", style: { marginTop: "1.4rem" } }, start),
  );
}

function radio(name, value, checked, title, desc, onpick) {
  return h("label", {}, h("input", { type: "radio", name, value, checked, onchange: onpick }), h("span", {}, h("b", {}, title), h("small", {}, desc)));
}

function newSession(test, feedback, timed, shuffled) {
  const ids = test.questions.map((q) => q.id);
  return {
    shuffled,
    order: shuffled ? shuffle(ids) : ids,
    index: 0,
    responses: {},
    checked: {},
    flagged: {},
    feedback,
    elapsedMs: 0,
    timeLimitMs: timed && test.timeMinutes ? test.timeMinutes * 60_000 : timed ? null : undefined,
    timerOn: timed,
    reviewing: false,
  };
}

function runTest(main, test, s) {
  teardown();
  const byId = new Map(test.questions.map((q) => [q.id, q]));
  const qs = s.order.map((id) => byId.get(id)).filter(Boolean);
  let tickStart = performance.now();
  const save = () => {
    s.elapsedMs += performance.now() - tickStart;
    tickStart = performance.now();
    sessions.set(test, s);
  };
  const timerEl = h("span", { class: "timer", role: "timer", "aria-live": "off" });
  const updateTimer = () => {
    const elapsed = s.elapsedMs + (performance.now() - tickStart);
    if (!s.timerOn) { timerEl.hidden = true; return; }
    if (s.timeLimitMs) {
      const left = s.timeLimitMs - elapsed;
      if (left >= 0) timerEl.replaceChildren(fmtDuration(left), h("span", { class: "hide-xs" }, " left"));
      else timerEl.textContent = `Time's up (+${fmtDuration(-left)})`;
      timerEl.classList.toggle("low", left < 5 * 60_000);
    } else timerEl.textContent = fmtDuration(elapsed);
  };
  const interval = setInterval(updateTimer, 1000);
  const onKey = (e) => keyHandler(e);
  document.addEventListener("keydown", onKey);
  const onHide = () => save();
  window.addEventListener("pagehide", onHide);
  cleanup = () => { clearInterval(interval); document.removeEventListener("keydown", onKey); window.removeEventListener("pagehide", onHide); save(); };

  let actionPrimary = null; // the button Enter triggers

  function scoreChip() {
    const checkedIds = Object.keys(s.checked);
    const right = checkedIds.filter((id) => isCorrect(byId.get(id), s.responses[id])).length;
    const pct = checkedIds.length ? Math.round((right / checkedIds.length) * 100) : 0;
    return h("span", { class: "score-chip", title: "Correct so far" }, `${right} / ${checkedIds.length}`, h("span", { class: "hide-sm" }, " correct"), h("span", { class: "pct" }, checkedIds.length ? `${pct}%` : ""));
  }

  function bubbleStrip() {
    return h("nav", { class: "bubbles", "aria-label": "Questions" }, qs.map((q, i) => {
      let cls = "bubble";
      const answered = isAnswered(q, s.responses[q.id]);
      if (s.feedback === "instant" && s.checked[q.id]) cls += isCorrect(q, s.responses[q.id]) ? " correct" : " incorrect";
      else if (answered) cls += " answered";
      if (i === s.index && !s.reviewing) cls += " current";
      if (s.flagged[q.id]) cls += " flagged";
      const state = s.feedback === "instant" && s.checked[q.id] ? (isCorrect(q, s.responses[q.id]) ? "correct" : "incorrect") : answered ? "answered" : "not answered";
      return h("button", { type: "button", class: cls, "aria-label": `Question ${i + 1}, ${state}${s.flagged[q.id] ? ", flagged" : ""}`, "aria-current": i === s.index && !s.reviewing ? "step" : null, onclick: () => { s.index = i; s.reviewing = false; save(); render(); } }, i + 1);
    }));
  }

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
    if (s.reviewing) return renderReview();
    const q = qs[s.index];
    const revealed = s.feedback === "instant" && Boolean(s.checked[q.id]);
    const resp = s.responses[q.id];
    const passage = renderPassage(test, q);
    const setResp = (v, o = {}) => {
      if (revealed) return;
      if (v == null || (Array.isArray(v) && !v.length) || v === "") delete s.responses[q.id];
      else s.responses[q.id] = v;
      sessions.set(test, s);
      if (o.silent) updateActions();
      else render();
    };
    const body = renderQuestionBody(test, q, { response: resp, revealed, onChange: setResp });
    const actions = h("div", { class: "runner-actions" }); // stays pinned to the bottom on phones
    const more = h("div", { class: "runner-more" });
    const fbSlot = h("div");
    if (revealed) fbSlot.append(renderFeedback(test, q, resp));
    const last = s.index === qs.length - 1;

    function updateActions() {
      clear(actions);
      clear(more);
      const answered = isAnswered(q, s.responses[q.id]);
      if (s.feedback === "instant") {
        if (!revealed) {
          actionPrimary = h("button", { class: "btn primary", disabled: !answered, onclick: () => { s.checked[q.id] = true; save(); render(); showFeedback(); announce(isCorrect(q, s.responses[q.id]) ? "Correct" : "Incorrect"); } }, "Check answer");
          actions.append(actionPrimary, h("button", { class: "btn ghost", onclick: () => { s.checked[q.id] = true; save(); render(); showFeedback(); } }, h("span", { class: "hide-sm" }, "Skip and show answer"), h("span", { class: "show-sm" }, "Show answer")));
        } else {
          const allDone = qs.every((x) => s.checked[x.id]);
          actionPrimary = last || allDone
            ? h("button", { class: "btn primary", onclick: () => (allDone ? finish() : (s.reviewing = true, render())) }, allDone ? "See my results" : "Finish")
            : h("button", { class: "btn primary", onclick: () => move(1) }, "Next question →");
          actions.append(actionPrimary);
        }
      } else {
        actions.append(h("button", { class: "btn", disabled: s.index === 0, onclick: () => move(-1) }, "← Previous"));
        actionPrimary = last
          ? h("button", { class: "btn primary", onclick: () => { s.reviewing = true; save(); render(); } }, "Review & submit")
          : h("button", { class: "btn primary", onclick: () => move(1) }, answered ? "Next →" : "Skip →");
        actions.append(actionPrimary);
        more.append(
          h("button", { class: "btn ghost small", "aria-pressed": String(Boolean(s.flagged[q.id])), onclick: () => { s.flagged[q.id] ? delete s.flagged[q.id] : (s.flagged[q.id] = true); save(); render(); } }, s.flagged[q.id] ? "⚑ Flagged" : "⚐ Flag for review"));
      }
      more.append(h("span", { class: "spacer" }), h("button", { class: "btn ghost small", onclick: () => { s.reviewing = true; render(); window.scrollTo({ top: 0 }); } }, s.feedback === "instant" ? "End test early" : "Review all questions"));
    }
    updateActions();

    focusMode(true);
    const card = h("section", { class: "qcard", "aria-labelledby": "qnum" },
      h("div", { class: "qmeta" }, h("b", { id: "qnum" }, `Question ${s.index + 1}`), q.topic ? h("span", { class: "tag" }, q.topic) : null, q.calculator === false && test.subject === "math" ? h("span", { class: "tag warn" }, "No calculator") : null),
      body, fbSlot, actions, more, sourceLine(test, q));
    fill(main,
      h("div", { class: "runner" },
        runnerHead(h("span", { class: "counter" }, h("span", { class: "hide-sm" }, "Question "), `${s.index + 1} of ${qs.length}`),
          s.feedback === "instant" ? scoreChip() : h("span", { class: "tag hide-sm" }, "Feedback at the end")),
        bubbleStrip(),
        workLayout(passage, card, { key: `${test.id}/${q.id}`, passageKey: `${test.id}/${q.passage}` })));
    centerBubble();
    updateTimer();
  }

  // Title + "Save & exit" on the first line; question count, score, timer and tools on the
  // second. On phones the whole header stays pinned to the top of the screen.
  function runnerHead(counter, chip) {
    return h("div", { class: "runner-head" },
      h("div", { class: "runner-title" },
        h("h1", {}, test.title),
        h("button", { class: "btn ghost small", onclick: () => { save(); go(`#/subject/${test.subject}`); } }, "Save & exit")),
      h("div", { class: "runner-status" }, counter, chip, h("span", { class: "spacer" }), timerEl, toolButtons(test.subject)));
  }

  // Keep the current question's bubble in view in the one-row strip used on phones.
  function centerBubble() {
    const strip = main.querySelector(".bubbles");
    const cur = strip && strip.querySelector(".bubble.current");
    if (cur && strip.scrollWidth > strip.clientWidth) strip.scrollLeft = cur.offsetLeft - strip.clientWidth / 2 + cur.offsetWidth / 2;
  }

  // After checking an answer, make sure the right/wrong explanation is on screen.
  function showFeedback() {
    const fb = main.querySelector(".feedback");
    if (fb) fb.scrollIntoView({ block: "nearest", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }

  function move(d) {
    s.index = Math.max(0, Math.min(qs.length - 1, s.index + d));
    save();
    render();
    window.scrollTo({ top: 0 });
  }

  function renderReview() {
    const unanswered = qs.filter((q) => !isAnswered(q, s.responses[q.id]));
    const flagged = qs.filter((q) => s.flagged[q.id]);
    const instant = s.feedback === "instant";
    const unchecked = qs.filter((q) => !s.checked[q.id]);
    actionPrimary = null;
    focusMode(true);
    fill(main, 
      h("div", { class: "runner" },
        runnerHead(h("span", { class: "counter" }, "Review"), null),
        bubbleStrip(),
        h("section", { class: "card" },
          h("h2", {}, instant ? "End the test?" : "Ready to submit?"),
          instant
            ? h("p", {}, unchecked.length ? `${unchecked.length} question${unchecked.length === 1 ? "" : "s"} not checked yet. Unchecked questions count as wrong.` : "You've checked every question.")
            : h("p", {}, `You answered ${qs.length - unanswered.length} of ${qs.length}. ${unanswered.length ? `${unanswered.length} unanswered (they count as wrong; there's no penalty for guessing on the GED).` : ""}`),
          flagged.length ? h("p", {}, `Flagged for review: ${flagged.map((q) => qs.indexOf(q) + 1).join(", ")}`) : null,
          h("p", { class: "small muted" }, "Tap any bubble above to go back to that question."),
          h("div", { class: "row" },
            h("button", { class: "btn primary", onclick: finish }, instant ? "End test & see results" : "Submit test"),
            h("button", { class: "btn", onclick: () => { s.reviewing = false; const firstOpen = qs.findIndex((q) => !isAnswered(q, s.responses[q.id])); if (firstOpen >= 0) s.index = firstOpen; render(); } }, unanswered.length ? "Go to first unanswered" : "Back to questions")))));
    updateTimer();
  }

  function finish() {
    save();
    const sum = summarize(qs, s.responses);
    const stamp = Date.now().toString(36);
    results.add({
      stamp,
      kind: test.kind,
      subject: test.subject,
      id: test.id,
      title: test.title,
      date: new Date().toISOString(),
      mode: "test",
      feedback: s.feedback,
      shuffled: s.shuffled,
      durationMs: Math.round(s.elapsedMs),
      responses: s.responses,
      ...sum,
    });
    sessions.clear(test);
    teardown();
    go(`#/results/${stamp}`);
  }

  function keyHandler(e) {
    if (e.target.closest("input, textarea, select, dialog, .floating, .tutor-followup, .vocab-trigger") || e.altKey || e.ctrlKey || e.metaKey) return;
    const q = qs[s.index];
    if (!q || s.reviewing) return;
    const revealed = s.feedback === "instant" && s.checked[q.id];
    const k = e.key.toUpperCase();
    if ((q.type === "choice" || q.type === "multi") && !revealed) {
      const i = "ABCDEFGH".indexOf(k) >= 0 ? "ABCDEFGH".indexOf(k) : "12345678".indexOf(e.key);
      if (i >= 0 && i < q.choices.length) {
        e.preventDefault();
        main.querySelector(`.choice[data-index="${i}"]`)?.click();
        return;
      }
    }
    if (e.key === "Enter" && actionPrimary && !actionPrimary.disabled && !e.target.closest("button")) {
      e.preventDefault();
      actionPrimary.click();
    } else if (e.key === "ArrowRight" && (s.feedback === "end" || s.checked[q.id])) move(1);
    else if (e.key === "ArrowLeft") move(-1);
  }

  render();
  window.scrollTo({ top: 0 });
}

// ---------- results ----------

export async function resultsPage(main, stamp) {
  const r = results.get(stamp);
  if (!r) {
    fill(main, h("div", { class: "empty" }, h("p", {}, "That result isn't saved in this browser."), h("a", { class: "btn", href: "#/progress" }, "See your progress")));
    return;
  }
  let test = null;
  try {
    test = await api.test(r.kind, r.subject, r.id);
  } catch {}
  const band = scoreBand(r.scaled);
  const ringColor = band.key === "fail" ? "var(--bad)" : band.key === "pass" ? "var(--good)" : "var(--accent)";
  const byId = test ? new Map(test.questions.map((q) => [q.id, q])) : new Map();
  const reviewQs = test ? test.questions : [];
  const ring = h("div", { class: "ring", style: { "--ring-color": ringColor } }, h("div", {}, h("div", {}, h("b", {}, `${r.correct}/${r.total}`), h("span", { class: "muted small" }, `${r.pct}% correct`))));
  ring.style.setProperty("--p", String(r.pct));

  const filter = { value: "missed" };
  const list = h("div", { class: "review-list" });
  function drawList() {
    clear(list);
    const items = reviewQs.filter((q) => filter.value === "all" || !isCorrect(q, r.responses[q.id]));
    if (!items.length) list.append(h("p", { class: "muted" }, "Nothing missed. Every answer was correct! 🎉"));
    items.forEach((q) => {
      const i = test.questions.indexOf(q);
      const ok = isCorrect(q, r.responses[q.id]);
      const det = h("details", { class: "review-item " + (ok ? "good" : "bad") },
        h("summary", {}, h("span", { class: "qnum" }, `${i + 1}.`), h("span", { "aria-hidden": "true" }, ok ? "✓" : "✗"), h("span", { class: "qsummary" }, questionSummaryText(q)),
          h("span", { class: "small muted" }, `You: ${responseLabel(q, r.responses[q.id])} · Answer: ${answerLabel(q)}`)));
      det.addEventListener("toggle", () => {
        if (det.open && !det.querySelector(".rbody")) {
          const passage = renderPassage(test, q);
          det.append(h("div", { class: "rbody" },
            passage ? h("details", { class: "disclosure" }, h("summary", {}, "Show passage"), passage) : null,
            renderQuestionBody(test, q, { response: r.responses[q.id], revealed: true, onChange: () => {} }),
            renderFeedback(test, q, r.responses[q.id])));
        }
      });
      list.append(det);
    });
  }

  const missedCount = r.missed.length;
  fill(main, 
    h("div", { class: "crumbs" }, h("a", { href: "#/" }, "Subjects"), " › ", h("a", { href: `#/subject/${r.subject}` }, subjectName(r.subject)), " › Results"),
    h("section", { class: "card result-hero" },
      ring,
      h("div", {},
        h("h1", {}, r.title),
        h("p", { class: "muted" }, `${new Date(r.date).toLocaleString()}${r.durationMs ? " · took " + fmtDuration(r.durationMs) : ""}`),
        h("p", {}, h("span", { class: "band " + band.key }, `Estimated GED score ≈ ${r.scaled}`), " ", h("span", { class: "small muted" }, band.label)),
        h("p", { class: "small muted" }, "This is a rough readiness estimate, not an official score. The GED doesn't publish a raw-to-scaled conversion, and practice questions differ from the real exam. 145 passes; 165+ is College Ready."),
        h("div", { class: "row" },
          missedCount ? h("button", { class: "btn primary", onclick: () => drillMissed(r) }, `Drill the ${missedCount} I missed (Learn mode)`) : null,
          h("a", { class: "btn", href: `#/test/${r.kind}/${r.subject}/${r.id}` }, "Retake test"),
          h("a", { class: "btn ghost", href: `#/subject/${r.subject}` }, "Back to " + subjectName(r.subject))))),
    h("section", { class: "section" },
      h("h2", {}, "By topic"),
      h("div", { class: "card bars" }, Object.entries(r.byTopic).map(([t, v]) => {
        const pct = Math.round((v.correct / v.total) * 100);
        const bar = h("span");
        bar.style.width = pct + "%";
        return h("div", { class: "bar-row" }, h("span", {}, t), h("div", { class: "bar", role: "img", "aria-label": `${pct}%` }, bar), h("span", { class: "small" }, `${v.correct}/${v.total}`));
      }))),
    test ? h("section", { class: "section" },
      h("div", { class: "row" }, h("h2", { style: { margin: 0 } }, "Review answers"), h("span", { class: "spacer" }),
        h("label", { class: "switch" }, h("input", { type: "checkbox", onchange: (e) => { filter.value = e.target.checked ? "all" : "missed"; drawList(); } }), "Show all questions, not just missed")),
      h("p", { class: "small muted" }, "Open a question to see the right answer and the explanation."),
      list) : h("p", { class: "muted" }, "The test file for this result is no longer available, so answers can't be reviewed."),
  );
  if (test) drawList();
}

function drillMissed(r) {
  const t = { kind: r.kind, subject: r.subject, id: r.id };
  learnStore.set(t, { subset: r.missed.slice(), fresh: true, shuffled: Boolean(r.shuffled) });
  go(`#/learn/${r.kind}/${r.subject}/${r.id}`);
}
