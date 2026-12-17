import { prefs } from "./store.js";

export function applyTheme() {
  const t = prefs.get().theme;
  const dark = t === "dark" || (t === "auto" && matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
}

export function toggleTheme() {
  const cur = document.documentElement.dataset.theme;
  prefs.set({ theme: cur === "dark" ? "light" : "dark" });
  applyTheme();
}

matchMedia("(prefers-color-scheme: dark)").addEventListener("change", applyTheme);
