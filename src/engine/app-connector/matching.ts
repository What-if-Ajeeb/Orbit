import type { AppMatch, AppMatchResult, RegisteredApp } from './types';

/** Lowercase, strip accents and punctuation so "Aabb" and "aabb" match. */
export function normalizeAppQuery(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function compact(value: string): string {
  return value.replace(/\s+/g, '');
}

/** Bounded Levenshtein distance; two short app names are all this ever sees. */
function editDistance(left: string, right: string): number {
  if (left === right) return 0;
  if (!left.length) return right.length;
  if (!right.length) return left.length;

  let previous = Array.from({ length: right.length + 1 }, (_, index) => index);

  for (let row = 1; row <= left.length; row += 1) {
    const current = [row];

    for (let column = 1; column <= right.length; column += 1) {
      const cost = left[row - 1] === right[column - 1] ? 0 : 1;
      current[column] = Math.min(
        current[column - 1] + 1,
        previous[column] + 1,
        previous[column - 1] + cost
      );
    }

    previous = current;
  }

  return previous[right.length];
}

function similarity(query: string, candidate: string): number {
  const longest = Math.max(query.length, candidate.length);
  if (longest === 0) return 0;

  return 1 - editDistance(query, candidate) / longest;
}

function scoreText(query: string, candidate: string): number {
  if (!query || !candidate) return 0;

  const normalized = normalizeAppQuery(candidate);
  if (!normalized) return 0;

  if (normalized === query) return 1;
  if (compact(normalized) === compact(query)) return 0.99;

  const queryTokens = query.split(' ').filter(Boolean);
  const candidateTokens = normalized.split(' ').filter(Boolean);

  if (normalized.startsWith(query)) return 0.92;

  if (
    queryTokens.length > 0 &&
    queryTokens.every((token) =>
      candidateTokens.some((candidateToken) => candidateToken.startsWith(token))
    )
  ) {
    return 0.88;
  }

  if (normalized.includes(query)) return 0.82;

  const fuzzy = similarity(query, normalized);
  return fuzzy >= 0.6 ? 0.6 + fuzzy * 0.25 : 0;
}

function scoreApp(query: string, app: RegisteredApp): AppMatch | null {
  let best: AppMatch | null = null;

  const consider = (value: string, matchedOn: AppMatch['matchedOn']) => {
    const score = scoreText(query, value);

    if (score > 0 && (!best || score > best.score)) {
      best = { app, score, matchedOn };
    }
  };

  consider(app.appName, 'name');
  for (const alias of app.aliases) {
    consider(alias, 'alias');
  }
  consider(app.packageName, 'package');
  consider(app.packageName.split('.').pop() ?? '', 'package');

  return best;
}

/**
 * Ranks apps for a natural-language query. It never enables an app or grants
 * an action: callers still check the allowlist and capability map.
 */
export function matchApps(query: string, apps: readonly RegisteredApp[]): AppMatchResult {
  const normalized = normalizeAppQuery(query);

  if (!normalized) {
    return { best: null, candidates: [], needsDisambiguation: false };
  }

  const candidates = apps
    .map((app) => scoreApp(normalized, app))
    .filter((match): match is AppMatch => match !== null && match.score >= 0.5)
    .sort((left, right) => right.score - left.score || left.app.appName.localeCompare(right.app.appName))
    .slice(0, 5);

  const bestMatch = candidates[0] ?? null;
  const second = candidates[1] ?? null;
  const needsDisambiguation = Boolean(
    bestMatch &&
      ((second && second.score >= 0.85 && bestMatch.score - second.score < 0.12) ||
        bestMatch.score < 0.85)
  );

  return { best: bestMatch, candidates, needsDisambiguation };
}
