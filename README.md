<img src="assets/icon.svg" width="64" height="64" alt="">

# GED Study

A study site for all four GED® tests: **Mathematical Reasoning**, **Reasoning Through Language Arts (RLA)**, **Science**, and **Social Studies**.

**Live site: https://guitarmusashi616.github.io/ged-study/**

Everything works on the website, including AI grading of typed answers. Use your Claude or ChatGPT subscription, or your own API key (see [AI grading on the website](#ai-grading-on-the-website)). You can also [run it on your own computer](#run-it-on-your-computer).

## Features

- **Practice tests from real released exam questions.** 253 multiple-choice questions from public-domain NAEP (Nation's Report Card) assessments, grouped into GED-style tests. Every answer has an explanation.
- **AI-generated practice tests.** Original tests written by Claude from a blueprint of the GED's question types and content weights (`content/blueprint.json`). They are modeled on the real released questions and on official GED sample material. Each test is its own file in [`generated-tests/`](generated-tests/), and you pick which one to take.
- **Instant feedback or feedback at the end.** By default you see right away whether you got a question right and why. If you miss one, you see the correct answer and why it's correct. You can switch to "save it all for the end" (like the real test). Your score is kept as you go, and the results page shows an estimated GED score band, a breakdown by topic, and a review of every question.
- **Learn mode (Quizlet-style).** Questions come in random order. Anything you miss comes back in the next round until you get it right.
- **Real test tools.** Choice, select-all, fill-in, drop-down and graph questions, an on-screen calculator modeled on the TI-30XS, the math formula sheet, a timer, flag-for-review, and keyboard shortcuts (A–E to answer, Enter to check or continue).
- **Typed answers graded by AI.** Short constructed-response prompts in every subject plus full RLA extended-response essays. The AI compares your answer with a scoring guide and a model answer, then gives you a score, what you did well, and what was missing. You can connect:
  - your **Claude** subscription, or
  - your **ChatGPT** subscription, or
  - an **Anthropic**, **OpenAI**, or **OpenRouter API key** (OpenRouter is available on the website).

  A fast, light model is used by default, and you can pick another in Settings.
- **Works on phones.** On a phone you get a bottom tab bar, a compact test header that stays at the top, and Check/Next buttons that stay within thumb reach. Reading passages and questions get their own tabs instead of a cramped split screen. The calculator and formula sheet slide up from the bottom. You can add the site to your home screen and it opens like an app.
- Progress, results and drafts are saved in your browser. There are no accounts, and there's a dark mode.

## AI grading on the website

Open **Settings** on the [live site](https://guitarmusashi616.github.io/ged-study/#/settings) and choose one option:

| Option | How it works | Billing |
|---|---|---|
| Claude subscription | When you submit an answer, Claude opens in a new tab with your answer and the scoring guide filled in (it's also copied, so you can paste it). Send it, copy Claude's reply, and paste it back on the site to see and save your score. | Counts against your Claude plan |
| ChatGPT subscription | Same as Claude, but in ChatGPT. | Counts against your ChatGPT plan |
| Anthropic API key | Paste a key from [platform.claude.com](https://platform.claude.com/settings/keys). Answers are graded right on the page. | Pay-as-you-go |
| OpenAI API key | Paste a key from [platform.openai.com](https://platform.openai.com/api-keys). Answers are graded right on the page. | Pay-as-you-go |
| OpenRouter API key | Paste a key from [openrouter.ai](https://openrouter.ai/keys), click **Save key**, then click **Test connection**. GPT-4.1 Mini is the default. Use **Load compatible models** to choose another. | OpenRouter credits |

Why is there no "Sign in with Claude/ChatGPT" button? Anthropic and OpenAI don't let ordinary websites sign in to your subscription and use it for you. So the site hands the grading request to the Claude or ChatGPT app you're already signed in to. On your own computer, the app can sign in through Claude Code or Codex instead (see below).

Visitors can try grading with the shared OpenRouter demo while credits last. Personal API keys are stored in your browser and sent directly to your chosen API provider. Each visitor can save their own key in Settings. On a shared computer, untick **Remember on this device** so the key is forgotten when you close the tab, and set a spending limit on your API account.

### Optional shared demo on GitHub Pages

The Pages build accepts only the public HTTPS address of a Cloudflare Worker. The Worker keeps the OpenRouter credential, builds prompts from a bundled copy of the study content, and sends answers and tutoring input to OpenRouter. Personal keys still connect directly.

1. Revoke any previously published demo key and remove the obsolete `OPENROUTER_DEMO_API_KEY` Actions secret. Create a dedicated OpenRouter key with a low spending cap. The proxy is public. Its origin check and approximate 10 requests per minute per IP limit cannot guarantee a spending ceiling.
2. Run `npm ci` in the project root, then from `worker/` run `npx wrangler@4.176.0 login` and `npx wrangler@4.176.0 deploy`. For a fork, update the allowed Pages origin in `proxy.js` first.
3. From that directory run `npx wrangler@4.176.0 secret put OPENROUTER_API_KEY` and enter the new key at the prompt. The Worker rejects requests until configured.
4. Set the GitHub Actions repository **variable** `GED_DEMO_PROXY_URL` to the Worker's HTTPS origin and run “Deploy to GitHub Pages”. Use Settings → Test connection to verify. Remove the variable and rebuild to hide the demo. Disable the Worker or revoke its key to stop usage.

Redeploy the Worker after changing study content or shared grading and tutoring logic. Wrangler regenerates the catalog on each deployment.

## Run it on your computer

You need [Node.js](https://nodejs.org/) 22.18 or newer.

```bash
git clone https://github.com/GuitarMusashi616/ged-study.git
cd ged-study
npm install
npm start
```

Then open **http://localhost:5178**.

### Turning on AI grading (local app)

When you run it yourself, Settings can sign in to your subscriptions directly through the Claude Code and Codex command-line tools:

| Option | What you need | Billing |
|---|---|---|
| Claude subscription | [Claude Code](https://claude.com/claude-code) installed. Click **Sign in** in Settings, or run `claude` once yourself. | Counts against your Claude plan |
| ChatGPT subscription | The [Codex CLI](https://github.com/openai/codex) installed. Click **Sign in** in Settings, or run `codex login`. | Counts against your ChatGPT plan |
| Anthropic API key | A key from [platform.claude.com](https://platform.claude.com/settings/keys) | Pay-as-you-go |
| OpenAI API key | A key from [platform.openai.com](https://platform.openai.com/api-keys) | Pay-as-you-go |

API keys are saved only on your computer, in `data/settings.json` (git-ignored, file mode 600), and are never sent to the browser. Only the question, its scoring guide and your answer are sent to the AI provider you pick.

## Getting more AI-generated tests

The tests in `generated-tests/` were written by Claude, not generated by the site at runtime. To add more, ask Claude (for example, in Claude Code inside this folder):

> Generate a new GED Science practice test (about 30 questions) and save it in generated-tests/science. Follow content/blueprint.json and generated-tests/_template.json, then run `npm run validate`.

See [`generated-tests/README.md`](generated-tests/README.md) for the file format and the rules generators follow.

## Where the questions come from

- **Released questions:** public-domain items from the U.S. Department of Education's National Assessment of Educational Progress, via the [NAEP Questions Tool](https://www.nationsreportcard.gov/nqt/). They were chosen to match GED skills (180 from grade 12 assessments, 73 from grade 8). Explanations were written for this project. NAEP items are not GED items, but they test the same skills in a similar format.
- **Written prompts:** NAEP constructed-response items with their official scoring guides, plus two original RLA extended-response essay prompts.
- **AI-generated tests:** original questions and passages written by Claude. Quoted historical documents (the Constitution, the Declaration of Independence, *Federalist No. 51*, Susan B. Anthony's 1873 speech, and others) are public domain.
- No copyrighted GED®, Kaplan, Mometrix or other commercial test-prep questions are included. For official GED practice, see the links on the site's **Resources** page (ged.com's free test previews and practice questions, and the GED Ready® practice test).

**Caveats.** The estimated GED score on the results page is a rough guide, not an official conversion, because these aren't GED questions. AI grading is a study aid and can make mistakes, so compare its feedback with the model answer. GED® is a registered trademark of the American Council on Education and is used here only to describe the test. This project is not affiliated with or endorsed by ACE or GED Testing Service.

## Project layout

```
public/            the web app (vanilla JS, no build step)
server/            local Node server: test files, AI sign-in and grading
content/practice/  released-question practice tests (built by tools/naep)
content/written/   typed-answer prompts with scoring guides and model answers
content/blueprint.json   GED content weights and question-type templates
generated-tests/   AI-generated practice tests, one JSON file per test
tools/             validator, static-site builder, NAEP content pipeline
test/              automated tests (node --test)
```

| Command | What it does |
|---|---|
| `npm start` | Run the app at http://localhost:5178 |
| `npm run dev` | Same, restarting when server files change |
| `npm run validate` | Check every test file (structure, answer keys, HTML safety) |
| `npm test` | Run the automated tests |
| `npm run build` | Build the static site into `dist/` (what GitHub Pages serves) |

The live site is rebuilt and deployed by GitHub Actions (`.github/workflows/pages.yml`) on every push to `main`.

Created in [T3 Code](https://t3.codes).
