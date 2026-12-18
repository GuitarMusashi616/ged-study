// Renders one question (all supported item types) and its feedback panel.
import { h, sanitize, LETTERS } from "./dom.js";
import { contextHelp, followupHelp, wordHelp } from "./tutor.js";
import { wrongNotes } from "./tutor-core.js";
import { renderChart } from "./chart.js";
import { isCorrect, isAnswered, answerLabel } from "./grading.js";

export function renderPassage(test, q) {
  if (!q.passage || !test.passages || !test.passages[q.passage]) return null;
  const label = q.type === "essay" ? "Sources" : "Passage";
  const html = test.passages[q.passage];
  return h("article", { class: "passage", tabindex: "0", "aria-label": label },
    contextHelp(test, q, label, html), sanitize(html));
}

// Lays out a question card next to its passage. On phones and narrow tablets the two can't
// sit side by side, so instead of a cramped scroll box we show "Passage | Question" tabs.
// The first question of a new passage opens on the passage; later ones open on the question.
// The chosen tab survives re-renders of the same question (e.g. after picking an answer).
let lastPassageKey = null;
let viewState = { key: null, view: "question" };
const VIEWS = ["passage", "question"];
export function workLayout(passage, card, { key, passageKey, labels = ["Passage", "Question"] } = {}) {
  if (!passage) return h("div", { class: "work" }, card);
  if (viewState.key !== key) viewState = { key, view: passageKey !== lastPassageKey ? "passage" : "question" };
  lastPassageKey = passageKey;
  const work = h("div", { class: `work has-passage view-${viewState.view}` });
  const btns = VIEWS.map((v, i) => h("button", { type: "button", role: "tab", "aria-selected": String(viewState.view === v), onclick: () => setView(v) }, labels[i]));
  const tabs = h("div", { class: "ptabs", role: "tablist", "aria-label": "Switch between the passage and the question" }, btns);
  function setView(v) {
    viewState.view = v;
    VIEWS.forEach((x, i) => { work.classList.toggle(`view-${x}`, x === v); btns[i].setAttribute("aria-selected", String(x === v)); });
    // bring the tabs back into view (below the sticky test header) after switching
    if (tabs.getBoundingClientRect().top < 110) tabs.scrollIntoView({ block: "start" });
  }
  passage.append(h("div", { class: "passage-next" }, h("button", { type: "button", class: "btn primary", onclick: () => setView("question") }, `Go to ${labels[1].toLowerCase()} →`)));
  work.append(passage, card);
  return h("div", { class: "work-wrap" }, tabs, work);
}

function typeHint(q) {
  if (q.type === "multi") return h("p", { class: "multi-hint" }, `Select ${q.answer.length === 1 ? "one answer" : "all that apply"}${q.selectCount ? ` (choose ${q.selectCount})` : ""}.`);
  return null;
}

// opts: { response, revealed, onChange(newResponse) }
export function renderQuestionBody(test, q, opts) {
  const { response, revealed, onChange } = opts;
  const parts = [];
  if (q.type !== "dropdown") parts.push(h("div", { class: "stem" }, sanitize(q.html)));
  if (q.chart) parts.push(renderChart(q.chart));
  parts.push(typeHint(q));

  if (q.type === "choice" || q.type === "multi") {
    const multi = q.type === "multi";
    const sel = multi ? new Set(response || []) : response;
    const list = h("div", { class: "choices", role: multi ? "group" : "radiogroup", "aria-label": "Answer choices" });
    q.choices.forEach((c, i) => {
      const chosen = multi ? sel.has(i) : sel === i;
      const right = multi ? q.answer.includes(i) : q.answer === i;
      let cls = "choice";
      let mark = null;
      if (revealed) {
        if (right) { cls += " is-correct"; mark = chosen ? "✓ Your answer" : "✓ Correct answer"; }
        else if (chosen) { cls += " is-wrong"; mark = "✗ Your answer"; }
      }
      const btn = h("button", {
        type: "button",
        class: cls,
        role: multi ? "checkbox" : "radio",
        "aria-checked": String(Boolean(chosen)),
        disabled: revealed,
        dataset: { index: i },
        onclick: () => {
          if (revealed) return;
          if (multi) {
            const next = new Set(sel);
            next.has(i) ? next.delete(i) : next.add(i);
            onChange([...next].sort((a, b) => a - b));
          } else onChange(i);
        },
      }, h("span", { class: "letter", "aria-hidden": "true" }, LETTERS[i]), h("span", { class: "visually-hidden" }, `Choice ${LETTERS[i]}: `), h("span", { class: "ctext" }, sanitize(c)), mark ? h("span", { class: "mark" }, mark) : null);
      list.append(btn);
    });
    parts.push(list);
  } else if (q.type === "number") {
    const ok = revealed ? isCorrect(q, response) : null;
    const input = h("input", {
      type: "text",
      inputmode: "decimal",
      autocomplete: "off",
      "aria-label": "Your answer",
      placeholder: "Type your answer",
      value: response ?? "",
      disabled: revealed,
      oninput: (e) => onChange(e.target.value, { silent: true }),
    });
    parts.push(h("div", { class: "numeric" + (revealed ? (ok ? " is-correct" : " is-wrong") : "") }, input, q.unit ? h("span", {}, q.unit) : null,
      h("span", { class: "small muted" }, "Fractions like 3/4 and mixed numbers like 1 1/2 are fine.")));
  } else if (q.type === "dropdown") {
    // q.html contains [[1]], [[2]] … placeholders where each drop-down goes.
    const resp = Array.isArray(response) ? response.slice() : q.blanks.map(() => null);
    const stem = h("div", { class: "stem dropdown-stem" });
    const tmp = sanitize(q.html.replace(/\[\[(\d+)\]\]/g, '<span class="blank">$1</span>'));
    stem.append(tmp);
    stem.querySelectorAll("span.blank").forEach((sp) => {
      const k = Number(sp.textContent) - 1;
      const b = q.blanks[k];
      if (!b) return;
      let cls = "";
      if (revealed) cls = resp[k] === b.answer ? "is-correct" : "is-wrong";
      const sel = h("select", {
        "aria-label": `Blank ${k + 1}`,
        class: cls,
        disabled: revealed,
        onchange: (e) => {
          const v = e.target.value === "" ? null : Number(e.target.value);
          resp[k] = v;
          onChange(resp.slice());
        },
      }, h("option", { value: "" }, "Select…"), b.options.map((o, i) => h("option", { value: i, selected: resp[k] === i }, o)));
      sp.replaceWith(sel);
    });
    parts.unshift(stem);
  }
  const vocabulary = [["Question", q.html.replace(/\[\[\d+\]\]/g, " ____ ")]];
  q.choices?.forEach((choice, i) => vocabulary.push([`Choice ${LETTERS[i]}`, choice]));
  q.blanks?.forEach((blank, i) => {
    blank.options.forEach((option) => vocabulary.push([`Blank ${i + 1} option`, option, true]));
  });
  return h("div", { class: "qbody" }, wordHelp(test, q, vocabulary), parts);
}

export function renderFeedback(test, q, response, { compact = false } = {}) {
  const answered = isAnswered(q, response);
  const ok = isCorrect(q, response);
  const kids = [];
  kids.push(h("div", { class: "verdict" }, ok ? "✓ Correct!" : answered ? "✗ Not quite." : "— No answer given."));
  if (!ok) {
    if (q.type === "choice" || q.type === "multi") {
      const idx = q.type === "multi" ? q.answer : [q.answer];
      kids.push(h("div", {}, h("b", {}, `Correct answer: ${answerLabel(q)}. `), ...idx.map((i) => h("span", { class: "ctext" }, sanitize(q.choices[i])))));
    } else kids.push(h("div", {}, h("b", {}, "Correct answer: "), answerLabel(q)));
  }
  const explanations = q.explanation ? [[ok ? "Why it’s right" : "Why that’s the answer", q.explanation]] : [];
  if (!ok && answered) {
    explanations.push(...wrongNotes(q, response).map(([letter, html]) => [`Why ${letter} is wrong`, html]));
  }
  for (const [label, html] of explanations) kids.push(h("div", { class: "why" }, h("b", {}, label), sanitize(html)));
  if (!compact && q.source && q.source.label) kids.push(h("div", { class: "source-note" }, "Source: " + q.source.label));
  return h("div", { class: "feedback " + (ok ? "good" : "bad") },
    h("div", { role: "status" }, kids),
    wordHelp(test, q, explanations, { response }),
    !ok ? followupHelp(test, q, response) : null);
}

export function questionSummaryText(q) {
  const d = document.createElement("div");
  d.append(sanitize(q.type === "dropdown" ? q.html.replace(/\[\[\d+\]\]/g, "____") : q.html));
  d.querySelectorAll("img").forEach((i) => i.replaceWith(i.alt ? ` [${i.alt.slice(0, 60)}] ` : " [figure] "));
  d.querySelectorAll("p, div, li, br, tr, td, th, h3, h4, h5, blockquote").forEach((e) => e.after(" "));
  return d.textContent.replace(/\s+/g, " ").trim();
}

export function sourceLine(test, q) {
  if (q.source && q.source.acknowledgment) return h("p", { class: "source-note" }, q.source.acknowledgment, q.source.extraCredit ? " " + q.source.extraCredit : "");
  if (test.kind === "generated") return h("p", { class: "source-note" }, `AI-generated practice question${test.generatedBy ? " (" + test.generatedBy + ")" : ""}. Modeled on GED question types; not an official GED item.`);
  return null;
}
