import { h } from "./dom.js";

export const SUBJECT_INFO = {
  math: {
    name: "Mathematical Reasoning",
    short: "Math",
    icon: "∑",
    minutes: 115,
    blurb: "Quantitative problem solving (about 45%) and algebraic problem solving (about 55%). There are two parts; the first doesn't allow a calculator. You get an on-screen TI-30XS calculator and a formula sheet.",
  },
  rla: {
    name: "Reasoning Through Language Arts",
    short: "RLA",
    icon: "¶",
    minutes: 150,
    blurb: "Reading for meaning (about 75% informational texts, 25% literature), identifying and creating arguments, and grammar and language. Includes one 45-minute extended-response essay.",
  },
  science: {
    name: "Science",
    short: "Science",
    icon: "⚗",
    minutes: 90,
    blurb: "Life science (about 40%), physical science (about 40%), and Earth and space science (about 20%), focused on reading data, experiments, and scientific reasoning.",
  },
  "social-studies": {
    name: "Social Studies",
    short: "Social Studies",
    icon: "⚖",
    minutes: 70,
    blurb: "Civics and government (about 50%), U.S. history (about 20%), economics (about 15%), and geography and the world (about 15%), with an emphasis on reading sources, maps, and graphs.",
  },
};

export const SUBJECT_ORDER = ["math", "rla", "science", "social-studies"];

export function subjectName(s) {
  return SUBJECT_INFO[s]?.name || s;
}

export function kindTag(kind) {
  if (kind === "practice") return h("span", { class: "tag real", title: "Real questions released from the National Assessment of Educational Progress, matched to the GED blueprint" }, "Real released questions");
  if (kind === "generated") return h("span", { class: "tag ai" }, "AI-generated");
  if (kind === "written") return h("span", { class: "tag" }, "Written answers");
  return null;
}

export function go(hash) {
  if (location.hash === hash) window.dispatchEvent(new HashChangeEvent("hashchange"));
  else location.hash = hash;
}

export function errorBox(err) {
  return h("div", { class: "callout bad" }, h("p", {}, h("b", {}, "Something went wrong. "), err.message || String(err)));
}
