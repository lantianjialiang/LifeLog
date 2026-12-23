export type Language = "zh" | "en";
const key = "lifelog-language";
export function language(): Language {
  return localStorage.getItem(key) === "en" ? "en" : "zh";
}
export function setLanguage(value: Language) {
  localStorage.setItem(key, value);
  document.documentElement.lang = value === "en" ? "en" : "zh-CN";
}
export function t(chinese: string, english: string) {
  return language() === "en" ? english : chinese;
}
