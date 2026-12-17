import { h, clear, fill, focusMode } from "./dom.js";
import { applyTheme, toggleTheme } from "./theme.js";
import { homePage, subjectPage, generatedPage, progressPage, resourcesPage } from "./pages.js";
import * as practice from "./practice.js";
import * as learn from "./learn.js";
import * as written from "./written.js";
import * as settings from "./settings.js";
import { errorBox } from "./common.js";

applyTheme();

const main = document.getElementById("main");
const SEG = /^[a-z0-9-]+$/;

const routes = [
  [/^#?\/?$/, "home", () => homePage(main)],
  [/^#\/subject\/([a-z-]+)$/, "home", (s) => subjectPage(main, s)],
  [/^#\/generated$/, "generated", () => generatedPage(main)],
  [/^#\/test\/(practice|generated)\/([a-z-]+)\/([a-z0-9-]+)$/, "home", (kind, subject, id) => practice.practicePage(main, { kind, subject, id })],
  [/^#\/learn\/(practice|generated)\/([a-z-]+)\/([a-z0-9-]+)$/, "home", (kind, subject, id) => learn.learnPage(main, { kind, subject, id })],
  [/^#\/results\/([a-z0-9]+)$/, "progress", (stamp) => practice.resultsPage(main, stamp)],
  [/^#\/written$/, "written", () => written.writtenHome(main)],
  [/^#\/written\/([a-z-]+)\/([a-z0-9-]+)$/, "written", (subject, id) => written.writtenSet(main, { subject, id })],
  [/^#\/written\/([a-z-]+)\/([a-z0-9-]+)\/([a-z0-9-]+)$/, "written", (subject, id, qid) => written.writtenQuestion(main, { subject, id, qid })],
  [/^#\/progress$/, "progress", () => progressPage(main)],
  [/^#\/resources$/, "resources", () => resourcesPage(main)],
  [/^#\/settings$/, "settings", () => settings.settingsPage(main)],
];

let navToken = 0;
async function route() {
  const token = ++navToken;
  practice.teardown();
  learn.teardown();
  written.teardown();
  settings.teardown();
  focusMode(false);
  const hash = location.hash || "#/";
  for (const [re, nav, fn] of routes) {
    const m = hash.match(re);
    if (!m) continue;
    const args = m.slice(1);
    if (!args.every((a) => SEG.test(a))) break;
    document.querySelectorAll("[data-nav]").forEach((a) => a.removeAttribute("aria-current"));
    document.querySelectorAll(`[data-nav="${nav}"]`).forEach((a) => a.setAttribute("aria-current", "page"));
    fill(main, h("p", { class: "loading" }, "Loading…"));
    try {
      await fn(...args);
    } catch (err) {
      if (token !== navToken) return;
      console.error(err);
      fill(main, errorBox(err), h("p", {}, h("a", { href: "#/" }, "← Back to subjects")));
    }
    if (token === navToken) {
      window.scrollTo({ top: 0 });
      const h1 = main.querySelector("h1");
      document.title = h1 ? `${h1.textContent} · GED Study` : "GED Study";
      main.focus({ preventScroll: true });
    }
    return;
  }
  fill(main, h("div", { class: "empty" }, h("p", {}, "Page not found."), h("a", { class: "btn", href: "#/" }, "Go home")));
}

window.addEventListener("hashchange", route);
document.getElementById("theme-toggle").addEventListener("click", toggleTheme);
route();
