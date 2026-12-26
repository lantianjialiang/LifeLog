export type Theme = "light" | "dark";
export type InterfaceStyle = "plain" | "colorful";

const themeKey = "lifelog-theme";
const styleKey = "lifelog-style";

function read(key: string) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // The current session can still use the selection.
  }
}

export function theme(): Theme {
  return read(themeKey) === "dark" ? "dark" : "light";
}

export function isDark(value: Theme = theme()) {
  return value === "dark";
}

export function applyTheme(value: Theme = theme()) {
  if (typeof document === "undefined") return;
  const dark = isDark(value);
  const root = document.documentElement;
  root.dataset.theme = value;
  root.style.colorScheme = value;
  document
    .querySelector('meta[name="color-scheme"]')
    ?.setAttribute("content", value);
  document
    .querySelector('meta[name="color-scheme"]')
    ?.setAttribute("content", value);
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute("content", dark ? "#111318" : "#F5F6FA");
  document
    .querySelector('meta[name="apple-mobile-web-app-status-bar-style"]')
    ?.setAttribute("content", dark ? "black-translucent" : "default");
}

export function setTheme(value: Theme) {
  write(themeKey, value);
  applyTheme(value);
}

export function interfaceStyle(): InterfaceStyle {
  return read(styleKey) === "plain" ? "plain" : "colorful";
}

export function applyStyle(value: InterfaceStyle = interfaceStyle()) {
  if (typeof document !== "undefined")
    document.documentElement.dataset.style = value;
}

export function setStyle(value: InterfaceStyle) {
  write(styleKey, value);
  applyStyle(value);
}
