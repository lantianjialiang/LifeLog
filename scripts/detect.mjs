export function sensitive(content) {
  return /(?:gh[pousr]_|github_pat_|sk-|AKIA)[\w-]{16,}|-----BEGIN (?:[A-Z ]+ )?PRIVATE KEY-----|(?:api[_-]?key|password|token|secret)["']?\s*[:=]\s*["']?[\w./+=-]{12,}/i.test(
    content.replace(/\bpassword=\w+\.rawPassword=null(?=[,;)])/g, ""),
  );
}
