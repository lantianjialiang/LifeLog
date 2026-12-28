import { flushSync } from "react-dom";

export function openAtCaret(
  open: () => void,
  input: { current: HTMLTextAreaElement | null },
  offset: number,
) {
  // iOS needs the focus call inside the tap that opens the editor.
  flushSync(open);
  const field = input.current;
  if (!field || field.readOnly) return;
  const caret = Math.min(offset, field.value.length);
  field.setSelectionRange(caret, caret);
  field.focus({ preventScroll: true });
  if (caret === 0) return;

  // Measure the wrapped line at the caret, leaving room below it for typing
  // after the keyboard reduces the height of the textarea.
  const style = getComputedStyle(field);
  const mirror = document.createElement("div");
  Object.assign(mirror.style, {
    position: "fixed",
    top: "0",
    left: "0",
    visibility: "hidden",
    pointerEvents: "none",
    width: field.clientWidth + "px",
    boxSizing: "border-box",
    padding: style.padding,
    font: style.font,
    lineHeight: style.lineHeight,
    letterSpacing: style.letterSpacing,
    wordSpacing: style.wordSpacing,
    tabSize: style.tabSize,
    whiteSpace: "pre-wrap",
    overflowWrap: "break-word",
  });
  const marker = document.createElement("span");
  marker.textContent = field.value.slice(caret) || "\u200b";
  mirror.append(field.value.slice(0, caret), marker);
  document.body.append(mirror);
  const lineTop = marker.getClientRects()[0]?.top ?? 0;
  field.scrollTop = Math.max(0, lineTop - (parseFloat(style.lineHeight) || 24));
  mirror.remove();
}
