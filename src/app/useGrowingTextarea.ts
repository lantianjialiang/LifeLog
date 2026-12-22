import { useLayoutEffect, useRef } from "react";

// Older WebKit versions lack field-sizing: content.
export function useGrowingTextarea(value: string) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const input = ref.current;
    if (!input || CSS.supports("field-sizing", "content")) return;
    let width = input.clientWidth;
    function fit(el: HTMLTextAreaElement) {
      const borders = el.offsetHeight - el.clientHeight;
      el.style.height = "auto";
      el.style.height = el.scrollHeight + borders + "px";
    }
    fit(input);
    const observer = new ResizeObserver(() => {
      if (width === input.clientWidth) return;
      width = input.clientWidth;
      fit(input);
    });
    observer.observe(input);
    return () => observer.disconnect();
  }, [value]);
  return ref;
}
