/**
 * The page a loroai://open/<path> link opens inside the phone app (tests now, notifications later).
 * Only a path on Loro's own site: never another site, never a protocol-relative "//host".
 */
export function appLinkPath(url: string): string | null {
  const m = /^loroai:\/\/open(\/[^\s#]*)?$/i.exec(url.trim());
  if (!m) return null;
  const path = m[1] || "/";
  if (path.startsWith("//") || /[\\]/.test(path) || /^\/[a-z]+:/i.test(path)) return null;
  return path;
}
