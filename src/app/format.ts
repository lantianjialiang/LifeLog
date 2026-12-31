import { language } from "./language";

/**
 * 大数字压缩显示：中文用「万 / 亿」，英文用 Intl 的紧凑写法。
 * 小于一万保持原样，方便精确比较。
 */
export function compactNumber(n: number) {
  if (n < 10000) return String(n);
  if (language() === "en")
    return new Intl.NumberFormat("en", {
      notation: "compact",
      maximumFractionDigits: 1,
    }).format(n);
  if (n >= 100000000) return Number((n / 100000000).toFixed(1)) + "亿";
  return Number((n / 10000).toFixed(1)) + "万";
}
