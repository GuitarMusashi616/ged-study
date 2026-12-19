// Settings: study preferences, and connecting an AI (Claude/ChatGPT subscription or API key) for grading.
import { h, clear, fill } from "./dom.js";
import * as api from "./api.js";
import { prefs, resetAll } from "./store.js";
import { applyTheme } from "./theme.js";
import { errorBox } from "./common.js";

const keySettings = {
  anthropic: { prefix: "sk-ant-", url: "https://platform.claude.com/settings/keys", site: "platform.claude.com" },
  openai: { prefix: "sk-", url: "https://platform.openai.com/api-keys", site: "platform.openai.com" },
  openrouter: { prefix: "sk-or-v1-", url: "https://openrouter.ai/keys", site: "openrouter.ai" },
};

let pollTimer = null;
export function teardown() {
  clearTimeout(pollTimer);
  pollTimer = null;
}

export async function settingsPage(main) {
  teardown();
  const p = prefs.get();
  const aiSlot = h("div", { class: "grid cols-2" }, h("p", { class: "muted" }, h("span", { class: "spinner" }), " Checking what's installed…"));
  fill(main, 
    h("div", { class: "page-head" }, h("h1", {}, "Settings")),
    h("section", { class: "section" },
      h("h2", {}, "Practice tests"),
      h("div", { class: "grid cols-2" },
        h("div", { class: "card" },
          h("h3", {}, "When should I see if I'm right?"),
          h("div", { class: "choice-toggle" },
            opt("fb", "instant", p.feedback === "instant", "Right after each question", "Shows right or wrong and the explanation immediately, with a running score.", () => prefs.set({ feedback: "instant" })),
            opt("fb", "end", p.feedback === "end", "Save it all for the end", "Like the real GED: answer everything first, then see your score and every explanation.", () => prefs.set({ feedback: "end" }))),
          h("p", { class: "small muted", style: { marginTop: ".6rem" } }, "This is the default; you can also switch it when you start each test.")),
        h("div", { class: "card stack" },
          h("h3", {}, "Other"),
          h("label", { class: "switch" }, h("input", { type: "checkbox", checked: p.timer, onchange: (e) => prefs.set({ timer: e.target.checked }) }), "Show a countdown timer by default"),
          h("label", { class: "field" }, h("span", {}, "Color theme"),
            h("select", { onchange: (e) => { prefs.set({ theme: e.target.value }); applyTheme(); } },
              ["auto", "light", "dark"].map((t) => h("option", { value: t, selected: p.theme === t }, t === "auto" ? "Match my device" : t[0].toUpperCase() + t.slice(1))))),
          h("button", { class: "btn danger small", onclick: () => { if (confirm("Erase all saved progress, results and written drafts in this browser? AI connection settings are kept.")) { resetAll(); applyTheme(); alert("Progress erased."); } } }, "Reset all progress")))),
    h("section", { class: "section" },
      h("h2", {}, "AI grading for written answers"),
      h("p", { class: "muted", style: { maxWidth: "75ch" } }, "Written-answer and essay questions are graded by an AI that compares your answer with the scoring guide and model answer.", api.STATIC
        ? " Pick one. With a Claude or ChatGPT subscription, the site opens Claude or ChatGPT with your answer and the scoring guide ready to send, and you paste the reply back here. It counts against your plan's usage, not a separate bill. With an API key, grading happens right on this page using a fast, light model by default (you can change it)."
        : " Connect one of these options. Subscriptions use the Claude Code or Codex app installed on this computer, so grading counts against your plan's usage, not a separate bill. A fast, light model is used by default; you can change it below."),
      aiSlot,
      h("p", { class: "small muted", style: { maxWidth: "75ch", marginTop: "1rem" } }, api.STATIC
        ? "An API key you save here stays in this browser and is sent only to the API provider you choose. On a shared or public computer, untick “Remember on this device” so the key is forgotten when you close the tab, and set a monthly spending limit on your API account. Only the question, the scoring guide and your answer are sent to the AI."
        : "API keys are stored only on this computer, in data/settings.json, and are never sent to the web page. Only the question, the scoring guide and your answer are sent to the AI provider you choose.")));
  await drawAi(aiSlot);
}

function opt(name, value, checked, title, desc, onpick) {
  return h("label", {}, h("input", { type: "radio", name, value, checked, onchange: onpick }), h("span", {}, h("b", {}, title), h("small", {}, desc)));
}

async function drawAi(slot, st) {
  teardown();
  try {
    st = st || (await api.ai.status());
  } catch (e) {
    fill(slot, errorBox(e));
    return;
  }
  clear(slot);
  const order = st.static ? ["claude-chat", "chatgpt-chat", "anthropic", "openai", "openrouter"] : ["claude-cli", "codex-cli", "anthropic", "openai"];
  for (const id of order) slot.append(providerCard(id, st.providers[id], st, slot));
  if (st.login && ["starting", "waiting", "verifying"].includes(st.login.state)) pollLogin(slot);
}

function providerCard(id, p, st, slot) {
  const active = st.active === id;
  const card = h("section", { class: "card provider" + (active ? " is-active" : "") });
  const ready = p.ready;
  const statusText = p.kind === "chat" ? "Nothing to install. Grading opens in a new tab"
    : id.endsWith("-cli")
    ? !p.installed ? "Not installed on this computer" : p.loggedIn ? `Signed in${p.method ? " (" + p.method + (p.plan ? ", " + p.plan : "") + ")" : ""}` : "Installed, not signed in"
    : p.keySet ? `Key saved${st.static ? (p.remembered ? " in this browser" : " until you close this tab") : ""} (${p.keyHint})` : p.demo ? "Shared demo available" : "No key saved";
  card.append(
    h("div", { class: "provider-head" },
      h("span", { class: "status-dot " + (ready ? "ok" : "off"), "aria-hidden": "true" }),
      h("h3", {}, p.label),
      active ? h("span", { class: "tag real" }, "In use") : null),
    h("p", { class: "small muted", style: { margin: 0 } }, `${p.via} · ${statusText}`));

  if (p.kind === "chat") {
    card.append(h("p", { class: "small", style: { margin: 0 } }, `Uses the ${p.app === "Claude" ? "Claude Pro or Max" : "ChatGPT Plus or Pro"} plan you're already signed in to. When you submit an answer, ${p.app} opens with the grading request ready to send (it's also copied, so you can paste it if the box is empty). Send it, copy ${p.app}'s reply, and paste it back here to see your score.`),
      h("p", { class: "small muted", style: { margin: 0 } }, `Why not a sign-in button? ${p.app === "Claude" ? "Anthropic" : "OpenAI"} doesn't let websites like this one sign in to your subscription for you, so the site hands the work to the ${p.app} app instead. Your login stays between you and ${p.app}.`));
  } else if (id === "claude-cli" && !p.installed) {
    card.append(h("p", { class: "small" }, "Install Claude Code (", h("a", { href: "https://claude.com/claude-code", target: "_blank", rel: "noopener" }, "claude.com/claude-code"), "), then come back and sign in with your Claude Pro or Max account."));
  } else if (id === "codex-cli" && !p.installed) {
    card.append(h("p", { class: "small" }, "Install the Codex CLI (", h("span", { class: "kbd" }, "npm i -g @openai/codex"), "), then come back and sign in with your ChatGPT account."));
  }

  if (id.endsWith("-cli") && p.installed && !p.loggedIn) {
    card.append(h("button", { class: "btn accent", onclick: () => startLogin(id, slot) }, id === "claude-cli" ? "Sign in with Claude" : "Sign in with ChatGPT"));
  }
  if (st.login && st.login.provider === id) card.append(loginBox(st.login, slot));

  const keySetting = keySettings[id];
  if (keySetting) {
    if (p.demo) card.append(h("p", { class: "small", style: { margin: 0 } }, "The shared demo sends your answers and tutoring requests through the GED Study server to OpenRouter. Save your own key below to connect directly."));
    const input = h("input", { type: "password", autocomplete: "off", spellcheck: "false", placeholder: (p.keyPrefix || keySetting.prefix) + "…", "aria-label": `${p.label}` });
    const msg = h("span", { class: "small" });
    const remember = st.static ? h("input", { type: "checkbox", checked: p.keySet ? p.remembered : true }) : null;
    card.append(h("div", { class: "row" }, input,
      h("button", { class: "btn", onclick: async () => {
        try { msg.textContent = ""; const ns = await api.ai.setKey(id, input.value, { remember: remember ? remember.checked : true }); input.value = ""; drawAi(slot, ns); }
        catch (e) { msg.textContent = e.message; msg.style.color = "var(--bad)"; }
      } }, "Save key"),
      p.keySet ? h("button", { class: "btn ghost small danger", onclick: async () => drawAi(slot, await api.ai.setKey(id, "")) }, "Remove") : null), msg,
      remember ? h("label", { class: "switch small" }, remember, "Remember on this device") : null,
      h("p", { class: "small muted", style: { margin: 0 } }, "Create a key at ",
        h("a", { href: keySetting.url, target: "_blank", rel: "noopener" }, keySetting.site), ". Uses pay-as-you-go API billing."));
  }

  if (ready && p.kind === "chat") {
    card.append(h("div", { class: "row" },
      active ? h("button", { class: "btn ghost small", onclick: async () => drawAi(slot, await api.ai.configure(null)) }, "Turn off")
        : h("button", { class: "btn primary", onclick: async () => drawAi(slot, await api.ai.configure(id)) }, "Use for grading")));
  } else if (ready) {
    const sel = h("select", { "aria-label": "Model", onchange: async (e) => drawAi(slot, await api.ai.configure(id, e.target.value)) },
      modelOptions(p));
    const row = h("div", { class: "row" }, h("label", { class: "field", style: { margin: 0, flex: "1" } }, h("span", {}, "Model"), sel));
    sel.disabled = Boolean(p.demo);
    if (keySetting && !p.demo) {
      row.append(h("button", { class: "btn small ghost", onclick: async (e) => {
        e.target.disabled = true;
        try { const { models } = await api.ai.models(id); fill(sel, modelOptions({ ...p, models })); }
        catch (err) { alert(err.message); }
        finally { e.target.disabled = false; }
      } }, id === "openrouter" ? "Load compatible models" : "Load all models"));
    }
    card.append(row);
    const testMsg = h("span", { class: "small" });
    card.append(h("div", { class: "row" },
      active ? null : h("button", { class: "btn primary", onclick: async () => drawAi(slot, await api.ai.configure(id)) }, "Use for grading"),
      active ? h("button", { class: "btn", onclick: async (e) => {
        e.target.disabled = true;
        testMsg.style.color = "";
        testMsg.replaceChildren(h("span", { class: "spinner" }), " Testing…");
        try { const r = await api.ai.test(); testMsg.textContent = r.ok ? `✓ Works (${(r.ms / 1000).toFixed(1)}s with ${r.model})` : "Connected, but the reply was unexpected."; testMsg.style.color = r.ok ? "var(--good)" : "var(--warn)"; }
        catch (err) { testMsg.textContent = "✗ " + err.message; testMsg.style.color = "var(--bad)"; }
        finally { e.target.disabled = false; }
      } }, "Test connection") : null,
      active ? h("button", { class: "btn ghost small", onclick: async () => drawAi(slot, await api.ai.configure(null)) }, "Turn off") : null,
      testMsg));
  }
  return card;
}

function modelOptions(p) {
  const list = p.models.slice();
  if (p.model && !list.some((m) => m.id === p.model)) list.unshift({ id: p.model, label: p.model });
  return list.map((m) => h("option", { value: m.id, selected: m.id === p.model }, m.label));
}

async function startLogin(id, slot) {
  try {
    const { login } = await api.ai.loginStart(id);
    const st = await api.ai.status();
    st.login = login;
    await drawAi(slot, st);
    pollLogin(slot);
  } catch (e) {
    alert(e.message);
  }
}

function loginBox(l, slot) {
  const box = h("div", { class: "login-box", role: "status", dataset: { state: l.state } });
  if (l.state === "starting") box.append(h("p", {}, h("span", { class: "spinner" }), " Starting sign-in…"));
  if (l.url && ["waiting", "verifying", "starting"].includes(l.state)) {
    box.append(h("p", { style: { margin: 0 } }, h("b", {}, "1. "), "Open the sign-in page and approve access:"),
      h("a", { class: "btn accent", href: l.url, target: "_blank", rel: "noopener noreferrer" }, "Open sign-in page ↗"));
    if (l.code) box.append(h("p", { style: { margin: 0 } }, h("b", {}, "2. "), "Enter this one-time code on that page:"), h("div", { class: "code-display" }, l.code));
    if (l.needsCode) {
      const input = h("input", { type: "text", autocomplete: "off", placeholder: "Paste the code here", "aria-label": "Sign-in code" });
      box.append(h("p", { style: { margin: 0 } }, h("b", {}, "2. "), "If the page shows a code, paste it here. If it says you're signed in, just wait a moment."),
        h("div", { class: "row" }, input, h("button", { class: "btn", onclick: async () => { try { await api.ai.loginCode(input.value); pollLogin(slot); } catch (e) { alert(e.message); } } }, "Submit code")));
    }
    box.append(h("p", { class: "small muted", style: { margin: 0 } }, h("span", { class: "spinner" }), " Waiting for you to finish signing in…"));
  }
  if (l.state === "verifying") box.append(h("p", {}, h("span", { class: "spinner" }), " Checking the code…"));
  if (l.state === "done") box.append(h("p", { style: { color: "var(--good)", margin: 0 } }, "✓ Signed in. You're ready to grade."));
  if (l.state === "error" || l.state === "cancelled") box.append(h("p", { style: { color: "var(--bad)", margin: 0 } }, l.message || "Sign-in didn't finish."));
  if (["starting", "waiting", "verifying"].includes(l.state)) box.append(h("button", { class: "btn ghost small", onclick: async () => { await api.ai.loginCancel(); drawAi(slot); } }, "Cancel"));
  return box;
}

function pollLogin(slot) {
  clearTimeout(pollTimer);
  pollTimer = setTimeout(async () => {
    if (!slot.isConnected) return;
    try {
      const { login } = await api.ai.loginState();
      if (!login) return;
      if (["done", "error", "cancelled"].includes(login.state)) {
        const st = await api.ai.status();
        st.login = login;
        return drawAi(slot, st);
      }
      const box = slot.querySelector(".login-box");
      if (box && box.dataset.state !== login.state) {
        const st = await api.ai.status();
        st.login = login;
        await drawAi(slot, st);
      }
      pollLogin(slot);
    } catch {
      pollLogin(slot);
    }
  }, 2000);
}
