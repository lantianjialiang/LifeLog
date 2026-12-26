export type Theme = "light" | "dark";
const key = "lifelog-theme";
const store = () => {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
};
function prefersDark() {
  return (
    typeof window !== "undefined" &&
    !!window.matchMedia &&
    window.matchMedia("(prefers-color-scheme: dark)").matches
  );
}
/**
 * 没有明确选择过时跟随系统外观；一旦选了浅色或深色就以选择为准。
 * 旧版本存过的「system」按未选择处理。
 */
export function theme(): Theme {
  const value = store()?.getItem(key);
  if (value === "light" || value === "dark") return value;
  return prefersDark() ? "dark" : "light";
}
export function isDark(value: Theme = theme()) {
  return value === "dark";
}
export function applyTheme(value: Theme = theme()) {
  if (typeof document === "undefined") return;
  const dark = isDark(value);
  const root = document.documentElement;
  root.dataset.theme = dark ? "dark" : "light";
  root.style.colorScheme = dark ? "dark" : "light";
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute("content", dark ? "#111318" : "#F5F6FA");
  // On iOS standalone PWAs, the default status bar turns into a black strip when
  // the device is in Dark Mode. Translucent dark content matches the app background.
  document
    .querySelector('meta[name="apple-mobile-web-app-status-bar-style"]')
    ?.setAttribute("content", dark ? "black-translucent" : "default");
}
export function setTheme(value: Theme) {
  store()?.setItem(key, value);
  applyTheme(value);
}
/** 只有在用户还没有明确选择外观时，系统外观变化才自动生效。 */
export function watchTheme() {
  if (typeof window === "undefined" || !window.matchMedia)
    return () => undefined;
  const media = window.matchMedia("(prefers-color-scheme: dark)");
  const change = () => {
    const saved = store()?.getItem(key);
    if (saved !== "light" && saved !== "dark") applyTheme();
  };
  media.addEventListener("change", change);
  return () => media.removeEventListener("change", change);
}
