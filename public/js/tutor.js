import { tutor } from "./api.js";
import { fill, h, textOf } from "./dom.js";
import { parseJsonLoose } from "./grade-core.js";
import { QUESTION_LIMIT, TERM_LIMIT, TURN_LIMIT, tutorReply } from "./tutor-core.js";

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

export function wordHelp(test, q, sources, feedback) {
  const groups = sources.map(([label, content, plain]) => {
    const text = plain ? content : textOf(content);
    return { label, text, words: [...wordsIn(text)].filter(([word]) => word.length <= TERM_LIMIT) };
  }).filter(({ words }) => words.length);
  if (!groups.length) return null;

  const vocabulary = new Map();
  const trigger = h("button", {
    class: "btn small vocab-trigger", type: "button", "aria-haspopup": "dialog",
    "aria-label": feedback ? "Look up a word in the explanation" : "Look up a word in the question",
    onclick: () => open(),
  }, "Look up a word");

  function open() {
    const lifetime = new AbortController();
    const title = h("h2", { id: "word-help-title" }, "Look up a word");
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

    const list = h("div", { class: "vocab-groups" }, h("p", { class: "muted" }, "Choose a word to see what it means here."));
    for (const { label, text, words } of groups) {
      const tokens = [];
      let cursor = 0;
      for (const match of words) {
        const [word] = match;
        const { index } = match;
        tokens.push(text.slice(cursor, index), h("button", {
          class: "vocab-word", type: "button", onclick: (e) => explain(text, word, index, e.currentTarget),
        }, word));
        cursor = index + word.length;
      }
      list.append(h("section", {}, h("h3", {}, label), h("div", { class: "vocab-text" }, tokens, text.slice(cursor))));
    }

    function explain(text, word, index, selected) {
      const start = Math.max(0, index - 150);
      const end = Math.min(text.length, index + word.length + 150);
      const before = (start ? "…" : "") + text.slice(start, index);
      const after = text.slice(index + word.length, end) + (end < text.length ? "…" : "");
      const excerpt = before + word + after;
      let lookup;
      const back = h("button", { class: "btn", type: "button", onclick: () => {
        lookup?.abort();
        fill(body, list);
        selected.focus();
      } }, "Choose another word");
      const heading = h("h3", { tabindex: "-1" }, word);
      const result = h("div", { class: "vocab-result" });
      const status = h("div", { role: "status" });
      const action = h("div");
      fill(body, back, heading, h("p", { class: "muted" }, before, h("mark", {}, word), after), status, result, action);
      heading.focus();
      const key = JSON.stringify([word, excerpt]);

      async function load() {
        lookup = new AbortController();
        const signal = AbortSignal.any([lifetime.signal, lookup.signal]);
        fill(action);
        fill(status, "Looking up the meaning…");
        try {
          const reply = vocabulary.get(key) ?? await requestReply(test, q, {
            task: "word", term: word, excerpt, fromFeedback: Boolean(feedback), response: feedback?.response,
          }, action, status, signal);
          if (signal.aborted) return;
          fill(action);
          fill(status);
          if (!reply) {
            fill(action, h("button", { class: "btn", type: "button", onclick: load }, "Try again"));
            return;
          }
          vocabulary.set(key, reply);
          const translation = h("p", { lang: "vi", hidden: true }, reply.vietnamese);
          const toggle = h("button", {
            class: "btn", type: "button", "aria-expanded": "false", onclick: () => {
              translation.hidden = !translation.hidden;
              toggle.setAttribute("aria-expanded", String(!translation.hidden));
            },
          }, "Vietnamese / ", h("span", { lang: "vi" }, "Tiếng Việt"));
          fill(result, h("p", { lang: "en" }, reply.english),
            h("div", { class: "vocab-translation" }, toggle, translation));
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

export function followupHelp(test, q, response) {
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
      const reply = await requestReply(test, q, { task: "followup", response, ask, history }, action, status);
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
      showError(status, error);
    } finally {
      submit.disabled = input.readOnly = false;
    }
  } }, input, submit);
  return h("details", { class: "tutor-followup" },
    h("summary", {}, "Ask a follow-up"), messages, status, action, form);
}
