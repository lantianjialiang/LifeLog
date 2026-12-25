export type Theme = "system" | "light" | "dark";
const key = "lifelog-theme";
const store = () => {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
};
export function theme(): Theme {
  const value = store()?.getItem(key);
  return value === "light" || value === "dark" || value === "system"
    ? value
    : "system";
}
export function isDark(value: Theme = theme()) {
  return (
    value === "dark" ||
    (value === "system" &&
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-color-scheme: dark)").matches)
  );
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
export function watchTheme() {
  if (typeof window === "undefined" || !window.matchMedia)
    return () => undefined;
  const media = window.matchMedia("(prefers-color-scheme: dark)");
  const change = () => {
    if (theme() === "system") applyTheme("system");
  };
  media.addEventListener("change", change);
  return () => media.removeEventListener("change", change);
}
