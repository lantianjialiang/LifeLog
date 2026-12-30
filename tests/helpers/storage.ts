const items = new Map<string, string>();

/** Vitest 的 node 环境没有 localStorage，同步相关代码需要它。 */
export function installStorage() {
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem: (key: string) => (items.has(key) ? items.get(key)! : null),
      setItem: (key: string, value: string) => {
        items.set(key, String(value));
      },
      removeItem: (key: string) => {
        items.delete(key);
      },
      clear: () => items.clear(),
      key: (index: number) => [...items.keys()][index] ?? null,
      get length() {
        return items.size;
      },
    },
  });
}

export function clearStorage() {
  items.clear();
}
