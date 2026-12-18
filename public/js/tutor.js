import { tutor } from "./api.js";
import { fill, h, textOf } from "./dom.js";
import { parseJsonLoose } from "./grade-core.js";
import { QUESTION_LIMIT, TERM_LIMIT, TURN_LIMIT, phraseRange, tutorReply } from "./tutor-core.js";

function showError(slot, error) {
  fill(slot, h("p", { class: "tutor-error" }, error.message),
    error.status === 401 || error.status === 409 ? h("a", { href: "#/settings" }, "Open AI Settings") : null);
}

async function requestReply(test, question, input, slot, status, signal) {
  const result = await tutor(test, question, input);
  if (!result.handoff) return result;
  if (signal?.aborted) return null;
  const { handoff, schema } = result;
  fill(status);
  return new Promise((resolve) => {
    const paste = h("textarea", { rows: 3, "aria-label": "Paste the AI reply", placeholder: "Paste the AI reply here" });
    const error = h("div", { role: "alert" });
    fill(slot, h("div", { class: "tutor-handoff" },
      h("p", {}, handoff.prefilled ? `Send the prepared prompt in ${handoff.app}, then paste its reply below.` :
        `Copy the prompt into ${handoff.app}, send it, then paste its reply below.`),
      h("details", { open: !handoff.prefilled }, h("summary", {}, "Show prompt"),
        h("textarea", { rows: 4, readonly: true, "aria-label": "Prompt to copy" }, handoff.prompt)),
      h("a", { class: "btn", href: handoff.url, target: "_blank", rel: "noopener noreferrer" }, `Open ${handoff.app}`),
      paste,
      h("div", { class: "row" },
        h("button", { class: "btn primary", type: "button", onclick: () => {
          try {
            resolve(tutorReply(schema, parseJsonLoose(paste.value)));
          } catch {
            fill(error, "Paste the full JSON reply from the AI to continue.");
          }
        } }, "Use reply"),
        h("button", { class: "btn", type: "button", onclick: () => resolve(null) }, "Cancel")),
      error));
    signal?.addEventListener("abort", () => resolve(null), { once: true });
  });
}

function wordsIn(text) {
  return text.matchAll(/\p{L}[\p{L}\p{M}\p{N}]*(?:[’'\-][\p{L}\p{M}\p{N}]+)*/gu);
}

function wordGroup(label, text) {
  return { label, text, words: [...wordsIn(text)]
    .map((match) => ({ word: match[0], index: match.index }))
    .filter(({ word }) => word.length <= TERM_LIMIT) };
}

function wordPicker(groups, select) {
  const instructions = h("p", { class: "muted", role: "status" }, "Tap a word to look it up.");
  const phraseMode = h("input", { type: "checkbox", onchange: reset });
  const lookup = h("button", { class: "btn primary", type: "button", hidden: true, onclick: () => {
    select(range.group.text, range.selection, lookup);
  } }, "Look up phrase");
  const clear = h("button", { class: "btn", type: "button", hidden: true, onclick: () => {
    reset();
    phraseMode.focus();
  } }, "Clear selection");
  const tokens = [];
  let first;
  let range;

  function showSelection() {
    for (const { button, group, match } of tokens) {
      const active = phraseMode.checked && (range
        ? range.group === group && match.index >= range.selection.start && match.index < range.selection.end
        : first?.match === match);
      if (phraseMode.checked) button.setAttribute("aria-pressed", String(active));
      else button.removeAttribute("aria-pressed");
    }
    lookup.hidden = !range;
    clear.hidden = !first;
  }

  function reset() {
    first = range = null;
    instructions.textContent = phraseMode.checked
      ? "Tap the first word of the phrase."
      : "Tap a word to look it up.";
    showSelection();
  }

  function pick(group, match, button) {
    if (!phraseMode.checked) {
      select(group.text, phraseRange(group.text, match, match), button);
      return;
    }
    if (!first || range || first.group !== group) {
      first = { group, match };
      range = null;
      instructions.textContent = "Now tap the last word of the phrase in the same section.";
    } else {
      const selection = phraseRange(group.text, first.match, match);
      if (selection) {
        range = { group, selection };
        instructions.textContent = `Selected: ${selection.term}`;
      } else {
        instructions.textContent = "That selection is too long. Tap a closer word.";
      }
    }
    showSelection();
  }

  return h("div", { class: "vocab-groups" },
    h("div", { class: "vocab-picker-tools" },
      h("div", { class: "row" },
        h("label", { class: "vocab-phrase-mode" }, phraseMode, "Select a phrase"), lookup, clear),
      instructions),
    groups.filter(({ words }) => words.length).map((group) => {
      const { label, text, words } = group;
      const content = [];
      let cursor = 0;
      for (const match of words) {
        const { word, index } = match;
        const button = h("button", { class: "vocab-word", type: "button", onclick: () => pick(group, match, button) }, word);
        tokens.push({ group, match, button });
        content.push(text.slice(cursor, index), button);
        cursor = index + word.length;
      }
      return h("section", {}, h("h3", {}, label), h("div", { class: "vocab-text", lang: "en" }, content, text.slice(cursor)));
    }));
}

export function wordHelp(test, q, sources, feedback, location = "question") {
  const groups = sources.map(([label, content, plain]) => wordGroup(label, plain ? content : textOf(content)));
  if (groups.every(({ words }) => !words.length)) return null;

  const vocabulary = new Map();
  const context = { fromFeedback: Boolean(feedback), response: feedback?.response };
  const trigger = h("button", {
    class: "btn small vocab-trigger", type: "button", "aria-haspopup": "dialog",
    "aria-label": feedback ? "Look up a word or phrase in the explanation" : `Look up a word or phrase in the ${location}`,
    onclick: () => open(),
  }, "Look up a word or phrase");

  function open() {
    const lifetime = new AbortController();
    const title = h("h2", { id: "word-help-title" }, "Look up a word or phrase");
    const body = h("div", { class: "sheet-body" });
    const dialog = h("dialog", { class: "sheet vocab-dialog", "aria-labelledby": title.id },
      h("div", { class: "sheet-head" }, title,
        h("button", { class: "icon-btn", type: "button", "aria-label": "Close word help", onclick: () => dialog.close() }, "✕")),
      body);
    dialog.addEventListener("close", () => {
      lifetime.abort();
      dialog.remove();
      if (trigger.isConnected) trigger.focus({ preventScroll: true });
    }, { once: true });

    const list = wordPicker(groups, (text, selection, selected) => explain(text, selection, selected, list));

    function explain(text, { term, start, end }, selected, parent, sourceLookup) {
      const excerptStart = Math.max(0, start - 150);
      const excerptEnd = Math.min(text.length, end + 150);
      const before = (excerptStart ? "…" : "") + text.slice(excerptStart, start);
      const after = text.slice(end, excerptEnd) + (excerptEnd < text.length ? "…" : "");
      const excerpt = before + term + after;
      const lookup = new AbortController();
      const signal = AbortSignal.any([lifetime.signal, lookup.signal]);
      const back = h("button", { class: "btn", type: "button", onclick: () => {
        lookup.abort();
        fill(body, parent);
        selected.focus();
      } }, sourceLookup ? "Back to previous explanation" : "Back to word list");
      const heading = h("h3", { tabindex: "-1" }, term);
      const result = h("div", { class: "vocab-result" });
      const status = h("div", { role: "status" });
      const action = h("div");
      const view = h("div", { class: "vocab-view" },
        back, heading, h("p", { class: "muted" }, before, h("mark", {}, term), after), status, result, action);
      fill(body, view);
      dialog.scrollTop = 0;
      heading.focus({ preventScroll: true });
      const key = JSON.stringify([term, excerpt, sourceLookup]);

      async function load() {
        fill(action);
        fill(status, "Looking up the meaning…");
        try {
          const reply = vocabulary.get(key) ?? await requestReply(test, q, {
            task: "word", ...context, term, excerpt, sourceLookup,
          }, action, status, signal);
          if (signal.aborted) return;
          fill(action);
          fill(status);
          if (!reply) {
            fill(action, h("button", { class: "btn", type: "button", onclick: load }, "Try again"));
            return;
          }
          vocabulary.set(key, reply);
          const currentLookup = { term, excerpt, ...reply };
          const nested = (text, selection, selected) => explain(text, selection, selected, view, currentLookup);
          const lookupHere = h("details", { class: "vocab-lookup-here" },
            h("summary", {}, "Look up a word here"),
            wordPicker([wordGroup("English explanation", reply.english)], nested));
          const translation = h("p", { lang: "vi", hidden: true }, reply.vietnamese);
          const toggle = h("button", {
            class: "btn", type: "button", "aria-expanded": "false", onclick: () => {
              translation.hidden = !translation.hidden;
              toggle.setAttribute("aria-expanded", String(!translation.hidden));
            },
          }, "Vietnamese / ", h("span", { lang: "vi" }, "Tiếng Việt"));
          fill(result, h("p", { lang: "en" }, reply.english),
            h("div", { class: "vocab-translation" }, toggle, translation),
            lookupHere,
            tutorConversation(test, q, { task: "word-followup", ...context, lookup: currentLookup, sourceLookup }, signal));
          fill(status, h("span", { class: "visually-hidden" }, "Word meaning ready."));
        } catch (error) {
          if (signal.aborted) return;
          showError(status, error);
          fill(action, h("button", { class: "btn", type: "button", onclick: load }, "Try again"));
        }
      }
      load();
    }

    fill(body, list);
    trigger.after(dialog);
    dialog.showModal();
  }
  return trigger;
}

export function contextHelp(test, q, label, html) {
  return h("div", { class: "context-help" },
    wordHelp(test, q, [[label, html]], undefined, label.toLowerCase()),
    tutorConversation(test, q, { task: "context-followup" }));
}

export function writtenFeedbackHelp(test, q, grade, answer) {
  const sections = [
    ["Score", [`${grade.score}/${grade.maxScore}`, grade.level].filter(Boolean).join(" ")],
    ["Feedback", grade.feedback],
    ...(grade.traits || []).map((t) => [`Trait ${t.trait}`, `${t.name} (${t.score}/2) — ${t.comment}`]),
    ["What you did well", grade.strengths?.join("\n")],
    ["Missing or incorrect", grade.missing?.join("\n")],
    ["How to improve", grade.improvements?.join("\n")],
  ].filter(([, text]) => text);
  return h("div", { class: "context-help" },
    wordHelp(test, q, sections.map(([label, text]) => [label, text, true]), undefined, "feedback"),
    tutorConversation(test, q, {
      task: "written-followup", answer,
      feedback: sections.map(([label, text]) => `${label}: ${text}`).join("\n"),
    }));
}

export function followupHelp(test, q, response) {
  return tutorConversation(test, q, { task: "followup", response });
}

function tutorConversation(test, q, request, signal) {
  const history = [];
  const messages = h("div", { class: "tutor-messages", role: "log", "aria-label": "Tutor conversation" });
  const status = h("div", { role: "status" });
  const action = h("div");
  const input = h("textarea", {
    rows: 2, maxlength: QUESTION_LIMIT, "aria-label": "Follow-up question", placeholder: "What would you like explained?",
  });
  const submit = h("button", { type: "submit", class: "btn primary" }, "Ask");
  const form = h("form", { class: "tutor-form", onsubmit: async (event) => {
    event.preventDefault();
    const ask = input.value.trim();
    if (!ask || submit.disabled) return;
    submit.disabled = input.readOnly = true;
    fill(status, "Getting an answer…");
    try {
      const reply = await requestReply(test, q, { ...request, ask, history }, action, status, signal);
      if (signal?.aborted) return;
      fill(action);
      fill(status);
      if (!reply) return;
      history.push({ ask, answer: reply.answer });
      messages.append(
        h("div", { class: "tutor-turn" }, h("strong", {}, "You"), h("p", {}, ask)),
        h("div", { class: "tutor-turn" }, h("strong", {}, "GED tutor"), h("p", {}, reply.answer)));
      input.value = "";
      if (history.length === TURN_LIMIT) {
        form.hidden = true;
        fill(status, "You’ve reached the limit for this conversation.");
      }
    } catch (error) {
      if (!signal?.aborted) showError(status, error);
    } finally {
      submit.disabled = input.readOnly = false;
    }
  } }, input, submit);
  return h("details", { class: "tutor-followup" },
    h("summary", {}, "Ask a follow-up"), messages, status, action, form);
}
