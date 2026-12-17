// Progress and preferences live in this browser's localStorage. Nothing about the student's
// answers is sent to the server except a typed answer submitted for AI grading.
const P = "ged.";

function read(key, fallback) {
  try {
    const v = localStorage.getItem(P + key);
    return v == null ? fallback : JSON.parse(v);
  } catch {
    return fallback;
  }
}

function write(key, value) {
  try {
    if (value === undefined) localStorage.removeItem(P + key);
    else localStorage.setItem(P + key, JSON.stringify(value));
  } catch (err) {
    console.warn("Could not save progress", err);
  }
}

const DEFAULT_PREFS = { feedback: "instant", timer: true, theme: "auto", learnShuffleChoices: false };

export const prefs = {
  get() {
    return { ...DEFAULT_PREFS, ...read("prefs", {}) };
  },
  set(patch) {
    const next = { ...this.get(), ...patch };
    write("prefs", next);
    return next;
  },
};

export const testKey = (t) => `${t.kind}.${t.subject}.${t.id}`;

export const sessions = {
  get: (t) => read("session." + testKey(t), null),
  set: (t, s) => write("session." + testKey(t), s),
  clear: (t) => write("session." + testKey(t), undefined),
};

export const learn = {
  get: (t) => read("learn." + testKey(t), null),
  set: (t, s) => write("learn." + testKey(t), s),
  clear: (t) => write("learn." + testKey(t), undefined),
};

export const results = {
  all: () => read("results", []),
  add(r) {
    const list = [r, ...this.all()].slice(0, 300);
    write("results", list);
  },
  forTest(t) {
    return this.all().filter((r) => r.kind === t.kind && r.subject === t.subject && r.id === t.id);
  },
  best(t) {
    const rs = this.forTest(t);
    return rs.length ? rs.reduce((a, b) => (b.pct > a.pct ? b : a)) : null;
  },
  get(stamp) {
    return this.all().find((r) => r.stamp === stamp) || null;
  },
};

export const written = {
  get: (subject, testId, qid) => read(`written.${subject}.${testId}.${qid}`, { draft: "", attempts: [] }),
  set: (subject, testId, qid, v) => write(`written.${subject}.${testId}.${qid}`, v),
};

export function resetAll() {
  const keys = [];
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k && k.startsWith(P)) keys.push(k);
  }
  keys.forEach((k) => localStorage.removeItem(k));
}
