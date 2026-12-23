export type Language = "zh" | "en";
const key = "lifelog-language";
const store = () => {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
};
export function language(): Language {
  return store()?.getItem(key) === "en" ? "en" : "zh";
}
export function setLanguage(value: Language) {
  store()?.setItem(key, value);
  if (typeof document !== "undefined")
    document.documentElement.lang = value === "en" ? "en" : "zh-CN";
}
export function t(chinese: string, english: string) {
  return language() === "en" ? english : chinese;
}
export function locale() {
  return language() === "en" ? "en-US" : "zh-CN";
}
