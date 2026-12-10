// Tag matching of the shared data client (sf.data 1.0.0, SPEC §12.2): which
// tag a stored read holds is made stale by an invalidated one.

/** Whether a tag a read holds is made stale by an invalidated tag. */
export function tagMatches(held, invalidated) {
  if (held === invalidated) return true;
  // rec:<source>/* drops every rec: tag of the source (B6).
  const star = /^rec:([^/]+)\/\*$/u.exec(String(invalidated));
  return Boolean(star && String(held).startsWith(`rec:${star[1]}/`));
}
