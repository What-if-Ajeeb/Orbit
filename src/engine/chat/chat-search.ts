/**
 * FTS5 query builder for chat search.
 *
 * User text is never passed to MATCH directly: every term is quoted so FTS
 * operators (OR, NOT, NEAR, column filters, parentheses) are treated as plain
 * text, then suffix-boosted with a prefix wildcard. The term count and length
 * are bounded so a long query cannot become an expensive scan.
 */
export function buildFtsQuery(query: string): string | null {
  const terms = query
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120)
    .split(' ')
    .filter(Boolean)
    .slice(0, 6);

  if (terms.length === 0) {
    return null;
  }

  const quoted = terms
    .map((term) => `"${term.replaceAll('"', '""')}"*`)
    .join(' AND ');

  return quoted || null;
}
