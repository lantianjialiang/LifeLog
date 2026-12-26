const editors = new Set<() => Promise<void>>();
export function registerEditor(flush: () => Promise<void>) {
  editors.add(flush);
  return () => editors.delete(flush);
}
export async function flushEditors() {
  await Promise.all(Array.from(editors, (flush) => flush()));
}
