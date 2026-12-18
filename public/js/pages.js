// Home, subject, AI-tests, progress and resources pages.
import { h, clear, fmtDate, fill } from "./dom.js";
import * as api from "./api.js";
import { results, sessions, learn } from "./store.js";
import { SUBJECT_INFO, SUBJECT_ORDER, subjectName, kindTag } from "./common.js";

export async function homePage(main) {
  const cat = await api.catalog();
  const all = results.all();
  fill(main, 
    h("div", { class: "page-head" },
      h("h1", {}, "Get ready for the GED"),
      h("p", {}, "Practice all four GED tests with real released exam questions and AI-generated tests. See right away why an answer is right or wrong (or save the feedback for the end), drill the ones you miss in Learn mode, and get typed answers graded by AI.")),
    h("div", { class: "grid cols-2" }, SUBJECT_ORDER.map((s) => {
      const info = SUBJECT_INFO[s];
      const tests = cat.tests.filter((t) => t.subject === s);
      const done = all.filter((r) => r.subject === s && r.mode === "test");
      const best = done.length ? Math.max(...done.map((r) => r.pct)) : null;
      return h("a", { class: "card subject-card", href: `#/subject/${s}`, dataset: { subject: s } },
        h("div", { class: "subject-icon", "aria-hidden": "true" }, info.icon),
        h("h2", {}, info.name),
        h("p", {}, info.blurb),
        h("div", { class: "stat-row" },
          h("span", {}, h("b", {}, tests.filter((t) => t.kind === "practice").length), "real tests"),
          h("span", {}, h("b", {}, tests.filter((t) => t.kind === "generated").length), "AI tests"),
          h("span", {}, h("b", {}, tests.filter((t) => t.kind !== "written").reduce((a, t) => a + t.count, 0)), "questions"),
          h("span", {}, h("b", {}, best == null ? "—" : best + "%"), "best score")));
    })),
    h("section", { class: "section grid cols-3" },
      modeCard("📝", "Practice tests", "Timed or untimed tests with a running score. Choose instant feedback or save it for the end, like the real test."),
      modeCard("🤖", "AI-generated tests", "New tests built from the GED question-type blueprint, modeled on real and published practice questions.", "#/generated"),
      modeCard("🔁", "Learn mode", "Random order; anything you miss comes back next round until you've gotten every question right."),
      modeCard("✍️", "Written answers", "Type short answers and full essays; your Claude or ChatGPT subscription (or an API key) grades them against a model answer.", "#/written")),
    h("p", { class: "small muted" }, "The GED has four tests, each scored 100–200; 145 passes. This site is a free study tool and isn't affiliated with GED Testing Service. ", h("a", { href: "#/resources" }, "About the questions and official resources.")));
}

function modeCard(icon, title, text, href) {
  const inner = [h("div", { style: { fontSize: "1.6rem" }, "aria-hidden": "true" }, icon), h("h3", {}, title), h("p", {}, text)];
  return href ? h("a", { class: "card subject-card", href }, inner) : h("div", { class: "card" }, inner);
}

function testCard(t) {
  const best = results.best(t);
  const inProgress = sessions.get(t);
  const ls = learn.get(t);
  const learned = ls && Array.isArray(ls.pool) ? `${ls.mastered.length}/${ls.pool.length} learned` : null;
  const typeList = Object.entries(t.types || {}).filter(([k]) => k !== "choice").map(([k, v]) => `${v} ${k === "multi" ? "select-all" : k === "number" ? "fill-in" : k === "dropdown" ? "drop-down" : k}`);
  return h("article", { class: "card flex" },
    h("div", { class: "row" }, kindTag(t.kind), t.difficulty ? h("span", { class: "tag" }, t.difficulty) : null),
    h("h3", { style: { marginTop: ".5rem" } }, t.title),
    h("div", { class: "meta" },
      h("span", {}, `${t.count} questions`),
      t.timeMinutes ? h("span", {}, `${t.timeMinutes} min`) : null,
      typeList.length ? h("span", {}, "incl. " + typeList.join(", ")) : null,
      t.kind === "generated" && t.createdAt ? h("span", {}, "made " + fmtDate(t.createdAt)) : null,
      best ? h("span", {}, `best ${best.pct}%`) : null,
      learned ? h("span", {}, learned) : null),
    t.error ? h("p", { class: "small", style: { color: "var(--bad)" } }, t.error) : h("p", {}, t.description),
    t.error ? null : h("div", { class: "actions" },
      h("a", { class: "btn primary", href: `#/test/${t.kind}/${t.subject}/${t.id}` }, inProgress && !inProgress.finished ? "Resume test" : "Practice test"),
      h("a", { class: "btn", href: `#/learn/${t.kind}/${t.subject}/${t.id}` }, "Learn mode")));
}

export async function subjectPage(main, subject) {
  const info = SUBJECT_INFO[subject];
  if (!info) throw new Error("Unknown subject");
  const cat = await api.catalog();
  const tests = cat.tests.filter((t) => t.subject === subject);
  const real = tests.filter((t) => t.kind === "practice");
  const gen = tests.filter((t) => t.kind === "generated");
  const wr = tests.filter((t) => t.kind === "written");
  const history = results.all().filter((r) => r.subject === subject).slice(0, 6);
  fill(main, 
    h("div", { class: "crumbs" }, h("a", { href: "#/" }, "Subjects"), " › ", info.name),
    h("div", { class: "page-head" }, h("h1", {}, info.name), h("p", {}, info.blurb), h("p", { class: "small muted" }, `Real test: about ${info.minutes} minutes.`)),
    h("section", { class: "section" },
      h("h2", {}, "Practice tests ", h("span", { class: "tag real" }, "real released questions")),
      h("p", { class: "muted small", style: { maxWidth: "80ch" } }, "Questions publicly released from the National Assessment of Educational Progress (the \"Nation's Report Card\"), the federal exam for high school seniors, chosen to match this GED test's content areas and question style, with the official answer keys."),
      real.length ? h("div", { class: "grid cols-2" }, real.map(testCard)) : h("div", { class: "empty" }, "No practice tests yet.")),
    h("section", { class: "section" },
      h("h2", {}, "AI-generated tests ", h("span", { class: "tag ai" }, "new questions")),
      h("p", { class: "muted small", style: { maxWidth: "80ch" } }, "Original questions written by AI from a template of GED question types and modeled on real and published practice questions. Each one is saved as its own file in the generated-tests folder."),
      gen.length ? h("div", { class: "grid cols-2" }, gen.map(testCard)) : h("div", { class: "empty" }, "No AI-generated tests for this subject yet. See generated-tests/README.md to have Claude write more.")),
    wr.length ? h("section", { class: "section" },
      h("h2", {}, "Written answers ", h("span", { class: "tag" }, "AI graded")),
      h("div", { class: "grid cols-2" }, wr.map((t) => h("article", { class: "card flex" },
        h("h3", {}, t.title), h("div", { class: "meta" }, h("span", {}, `${t.count} prompts`), t.types.essay ? h("span", {}, `${t.types.essay} essays`) : null), h("p", {}, t.description),
        h("div", { class: "actions" }, h("a", { class: "btn primary", href: `#/written/${t.subject}/${t.id}` }, "Open")))))) : null,
    history.length ? h("section", { class: "section" }, h("h2", {}, "Recent results"), resultsTable(history)) : null);
}

export async function generatedPage(main) {
  const cat = await api.catalog();
  const gen = cat.tests.filter((t) => t.kind === "generated");
  fill(main, 
    h("div", { class: "page-head" },
      h("h1", {}, "AI-generated practice tests"),
      h("p", {}, "These tests were written by AI (Claude) from a blueprint of the question types and content areas on each GED test, modeled on real released questions and official practice material. Each test is a JSON file in the ", h("code", {}, "generated-tests/"), " folder; pick any one to practice with. To add more, ask Claude to generate a new test; see ", h("code", {}, "generated-tests/README.md"), ".")),
    ...(gen.length
      ? SUBJECT_ORDER.map((s) => {
        const list = gen.filter((t) => t.subject === s);
        return list.length ? h("section", { class: "section" }, h("h2", {}, subjectName(s)), h("div", { class: "grid cols-2" }, list.map(testCard))) : null;
      }).filter(Boolean)
      : [h("div", { class: "empty" }, "No AI-generated tests yet.")]));
}

function resultsTable(list) {
  return h("div", { class: "qlist" }, list.map((r) => h("a", { href: r.mode === "test" ? `#/results/${r.stamp}` : `#/learn/${r.kind}/${r.subject}/${r.id}` },
    h("span", { class: "qtitle" }, r.title, h("small", {}, `${fmtDate(r.date)} · ${r.mode === "learn" ? `Learn mode, finished in ${r.rounds} round${r.rounds === 1 ? "" : "s"}` : `${r.feedback === "end" ? "feedback at end" : "instant feedback"}`}`)),
    r.mode === "test" ? h("span", { class: "tag " + (r.scaled >= 145 ? "real" : "bad") }, `${r.pct}% · ≈${r.scaled}`) : h("span", { class: "tag real" }, "All learned"))));
}

export function progressPage(main) {
  const all = results.all();
  const tests = all.filter((r) => r.mode === "test");
  fill(main, 
    h("div", { class: "page-head" }, h("h1", {}, "Your progress"), h("p", {}, "Saved in this browser. Estimated scores are rough readiness guides, not official GED scores.")),
    h("div", { class: "grid cols-2" }, SUBJECT_ORDER.map((s) => {
      const rs = tests.filter((r) => r.subject === s);
      const last = rs[0];
      const best = rs.length ? rs.reduce((a, b) => (b.pct > a.pct ? b : a)) : null;
      return h("a", { class: "card subject-card", href: `#/subject/${s}`, dataset: { subject: s } },
        h("div", { class: "subject-icon", "aria-hidden": "true" }, SUBJECT_INFO[s].icon),
        h("h3", {}, SUBJECT_INFO[s].name),
        h("div", { class: "stat-row" },
          h("span", {}, h("b", {}, rs.length), "tests taken"),
          h("span", {}, h("b", {}, best ? best.pct + "%" : "—"), "best"),
          h("span", {}, h("b", {}, last ? "≈" + last.scaled : "—"), "latest estimate")));
    })),
    h("section", { class: "section" }, h("h2", {}, "History"), all.length ? resultsTable(all.slice(0, 50)) : h("div", { class: "empty" }, "No results yet. Take a practice test to see your progress here.")));
}

export function resourcesPage(main) {
  const link = (href, text) => h("a", { href, target: "_blank", rel: "noopener noreferrer" }, text);
  fill(main, 
    h("div", { class: "page-head" }, h("h1", {}, "About the questions & official resources")),
    h("div", { class: "grid cols-2" },
      h("section", { class: "card" },
        h("h2", {}, "Where the practice-test questions come from"),
        h("p", {}, "Real GED test questions are secure and never released, and the GED's own sample questions are copyrighted, so they can't be copied here. Instead, the \"real released questions\" tests use questions released to the public from the ", h("b", {}, "National Assessment of Educational Progress (NAEP)"), ", the U.S. Department of Education's national exam for 8th and 12th graders. They're real, field-tested exam questions with official answer keys, and they're in the public domain."),
        h("p", {}, "Questions were chosen to match each GED test's content areas and percentages (for example, Social Studies is about 50% civics) and its skills: reading graphs, documents and data, and reasoning about experiments. Every explanation was written for this site."),
        h("p", { class: "small muted" }, "SOURCE: U.S. Department of Education, Institute of Education Sciences, National Center for Education Statistics, National Assessment of Educational Progress (NAEP), various years. Each question shows its own year and subject.")),
      h("section", { class: "card" },
        h("h2", {}, "Official GED practice (free)"),
        h("p", {}, "Use these too. They are the real GED's own materials:"),
        h("ul", { class: "tight" },
          h("li", {}, link("https://www.ged.com/study/free-online-ged-test.html", "Free official GED test previews"), " (sample questions for all four subjects)"),
          h("li", {}, link("https://www.ged.com/study/practice-questions.html", "Free official GED practice questions")),
          h("li", {}, link("https://www.ged.com/about-test/test-subjects.html", "What's on each test")),
          h("li", {}, link("https://www.ged.com/study/ged-ready.html", "GED Ready®"), ", the official paid practice test that predicts whether you're likely to pass"),
          h("li", {}, link("https://www.ged.com/content/dam/websites/ged/resources/en/math-formula-sheet.pdf", "Math formula sheet (PDF)")),
          h("li", {}, link("https://www.ged.com/content/dam/websites/ged/post/calculator-sheet.pdf", "TI-30XS calculator reference sheet (PDF)")),
          h("li", {}, link("https://www.nationsreportcard.gov/nqt/", "NAEP Questions Tool"), ", thousands more released questions"))),
      h("section", { class: "card" },
        h("h2", {}, "GED at a glance"),
        h("ul", { class: "tight" },
          h("li", {}, h("b", {}, "Math"), ": 115 min; part 1 without a calculator; formula sheet provided."),
          h("li", {}, h("b", {}, "RLA"), ": 150 min, including a 45-minute essay; reading, grammar and argument analysis."),
          h("li", {}, h("b", {}, "Science"), ": 90 min; life 40%, physical 40%, Earth and space 20%."),
          h("li", {}, h("b", {}, "Social Studies"), ": 70 min; civics 50%, U.S. history 20%, economics 15%, geography 15%."),
          h("li", {}, "Scores run 100–200. ", h("b", {}, "145"), " passes, 165–174 is College Ready, and 175+ is College Ready + Credit."),
          h("li", {}, "Question types: multiple choice, select-all, fill-in-the-blank, drop-down, drag-and-drop and hot spot. There's no penalty for guessing."))),
      h("section", { class: "card" },
        h("h2", {}, "AI-generated tests & AI grading"),
        h("p", {}, "AI-generated tests are original questions written by Claude, following a blueprint of GED question types (", h("code", {}, "content/blueprint.json"), "). They're checked by a validator, but AI can still make mistakes; if an answer looks wrong, trust the explanation's reasoning and the official materials."),
        h("p", {}, "Written answers are graded by the AI you connect in Settings. Grading is a study aid, not an official score."))));
}
