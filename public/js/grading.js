// Pure answer-checking and scoring helpers. No DOM, so tests can import this from Node.

// Parse what a student typed into a number: "1,250", "$3.50", "-2", "3/4", "1 1/2", "45%", "0.5".
export function parseNumber(input) {
  if (input == null) return null;
  let s = String(input).trim().toLowerCase();
  if (!s) return null;
  s = s.replace(/[−–—]/g, "-").replace(/[$€£]/g, "").replace(/(\d),(?=\d{3}(\D|$))/g, "$1").trim();
  // drop trailing units or words: "12 square feet", "45 %", "3.5 hrs."
  const unit = s.match(/^([-+]?[\d.\/ ]*\d)\s*(%|[a-z°][a-z°.\s²³]*)$/);
  if (unit) s = unit[1].trim();
  s = s.replace(/%$/, "").trim();
  let m = s.match(/^(-?)(\d+)\s+(\d+)\/(\d+)$/); // mixed number
  if (m) {
    const v = Number(m[2]) + Number(m[3]) / Number(m[4]);
    return m[1] ? -v : v;
  }
  m = s.match(/^(-?\d*\.?\d+)\/(-?\d*\.?\d+)$/);
  if (m) {
    const d = Number(m[2]);
    return d === 0 ? null : Number(m[1]) / d;
  }
  if (/^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/.test(s)) return Number(s);
  return null;
}

export function isAnswered(q, response) {
  if (response == null) return false;
  switch (q.type) {
    case "choice": return Number.isInteger(response);
    case "multi": return Array.isArray(response) && response.length > 0;
    case "number": return String(response).trim() !== "";
    case "dropdown": return Array.isArray(response) && response.length === q.blanks.length && response.every((x) => Number.isInteger(x));
    default: return false;
  }
}

export function isCorrect(q, response) {
  if (!isAnswered(q, response)) return false;
  switch (q.type) {
    case "choice":
      return response === q.answer;
    case "multi": {
      const want = [...q.answer].sort((a, b) => a - b);
      const got = [...new Set(response)].sort((a, b) => a - b);
      return want.length === got.length && want.every((v, i) => v === got[i]);
    }
    case "number": {
      const v = parseNumber(response);
      if (v == null) return false;
      const answers = Array.isArray(q.answer) ? q.answer : [q.answer];
      const tol = Number(q.tolerance) || 1e-9;
      return answers.some((a) => Math.abs(v - Number(a)) <= tol + 1e-9 * Math.abs(Number(a)));
    }
    case "dropdown":
      return q.blanks.every((b, i) => response[i] === b.answer);
    default:
      return false;
  }
}

// Human-readable correct answer (plain text; choice HTML is rendered separately).
export function answerLabel(q) {
  const L = "ABCDEFGH";
  switch (q.type) {
    case "choice": return L[q.answer];
    case "multi": return q.answer.map((i) => L[i]).join(", ");
    case "number": return (Array.isArray(q.answer) ? q.answer[0] : q.answer) + (q.unit ? " " + q.unit : "");
    case "dropdown": return q.blanks.map((b) => b.options[b.answer]).join(" / ");
    default: return "";
  }
}

export function responseLabel(q, r) {
  const L = "ABCDEFGH";
  if (!isAnswered(q, r)) return "No answer";
  switch (q.type) {
    case "choice": return L[r];
    case "multi": return [...r].sort((a, b) => a - b).map((i) => L[i]).join(", ");
    case "number": return String(r);
    case "dropdown": return q.blanks.map((b, i) => b.options[r[i]]).join(" / ");
    default: return "";
  }
}

// Rough mapping from percent correct to the GED's 100-200 scale. The GED doesn't publish a
// conversion, and these questions aren't GED questions, so this is only a readiness estimate.
const BANDS = [[0, 100], [40, 125], [62, 145], [80, 165], [90, 175], [100, 200]];
export function estimateScaled(pct) {
  const p = Math.max(0, Math.min(100, pct));
  for (let i = 1; i < BANDS.length; i++) {
    const [p0, s0] = BANDS[i - 1], [p1, s1] = BANDS[i];
    if (p <= p1) return Math.round(s0 + ((p - p0) / (p1 - p0)) * (s1 - s0));
  }
  return 200;
}

export function scoreBand(scaled) {
  if (scaled >= 175) return { key: "cr", label: "College Ready + Credit range (175+)" };
  if (scaled >= 165) return { key: "cr", label: "College Ready range (165–174)" };
  if (scaled >= 145) return { key: "pass", label: "Passing range (145–164)" };
  return { key: "fail", label: "Below passing (under 145)" };
}

export function summarize(questions, responses) {
  let correct = 0;
  const byTopic = {};
  const missed = [];
  for (const q of questions) {
    const ok = isCorrect(q, responses[q.id]);
    const t = q.topic || "Other";
    byTopic[t] ??= { correct: 0, total: 0 };
    byTopic[t].total++;
    if (ok) {
      correct++;
      byTopic[t].correct++;
    } else missed.push(q.id);
  }
  const total = questions.length;
  const pct = total ? Math.round((correct / total) * 1000) / 10 : 0;
  return { correct, total, pct, byTopic, missed, scaled: estimateScaled(pct) };
}
