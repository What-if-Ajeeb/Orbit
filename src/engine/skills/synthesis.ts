export type SynthesisSource = {
  id: string;
  content: string;
};

export type SynthesisRequest = {
  instructions: string;
  sources: SynthesisSource[];
  signal?: AbortSignal;
};

export type SynthesisCitation = {
  id: string;
  quote?: string;
};

export type SynthesisClaim = {
  claim: string;
  sources: string[];
};

export type SynthesisResult = {
  text: string;
  citations: SynthesisCitation[];
  claims: SynthesisClaim[];
  uncertainty: string;
};

export type Synthesizer = (request: SynthesisRequest) => Promise<SynthesisResult>;

const MAX_SOURCE_CHARS = 4_000;
const URL = /https?:\/\/[^\s"'<>]+/g;

function strings(value: unknown, out: string[] = []): string[] {
  if (typeof value === 'string') {
    out.push(value);
  } else if (Array.isArray(value)) {
    value.forEach((entry) => strings(entry, out));
  } else if (value && typeof value === 'object') {
    Object.values(value as Record<string, unknown>).forEach((entry) => strings(entry, out));
  }

  return out;
}

/**
 * Keeps provenance for the synthesis step: one source per prior result plus
 * every URL found inside it. The model may cite only these ids.
 */
export function collectSynthesisSources(
  value: unknown,
  maxSources = 6
): SynthesisSource[] {
  const entries = Array.isArray(value) ? value : value === undefined ? [] : [value];
  const sources: SynthesisSource[] = [];
  const seen = new Set<string>();

  const add = (id: string, content: string) => {
    if (seen.has(id) || sources.length >= maxSources) return;
    seen.add(id);
    sources.push({ id, content: content.slice(0, MAX_SOURCE_CHARS) });
  };

  entries.forEach((entry, index) => {
    let json = '';
    try {
      json = JSON.stringify(entry);
    } catch {
      json = String(entry);
    }
    add(`step:${index}`, json);

    for (const text of strings(entry)) {
      for (const match of text.matchAll(URL)) {
        add(`url:${match[0]}`, `URL: ${match[0]}`);
      }
    }
  });

  return sources;
}

export function buildSynthesisPrompt(request: SynthesisRequest): {
  system: string;
  user: string;
} {
  const sourceText = request.sources
    .map((source) => `[${source.id}]\n${source.content}`)
    .join('\n\n');

  return {
    system: [
      'You are Orbit’s grounded synthesis step.',
      'Use ONLY the provided sources. Never invent a citation or a source id.',
      'Every factual claim must list the source ids that support it.',
      'If sources disagree or do not answer the question, say so in uncertainty.',
      'Return strict JSON with keys: text, citations, claims, uncertainty.',
      'citations: [{ "id": string, "quote"?: string }].',
      'claims: [{ "claim": string, "sources": string[] }].',
      'No markdown fences, no code, no tool calls.',
    ].join(' '),
    user: `Instructions:\n${request.instructions}\n\nSources:\n${sourceText}`,
  };
}

export function parseSynthesisResponse(raw: string): SynthesisResult {
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');

  if (start < 0 || end <= start) {
    throw new Error('The synthesis response was not JSON.');
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw.slice(start, end + 1));
  } catch {
    throw new Error('The synthesis response was not valid JSON.');
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('The synthesis response must be an object.');
  }

  const record = parsed as Record<string, unknown>;
  const text = typeof record.text === 'string' ? record.text.trim() : '';
  const uncertainty =
    typeof record.uncertainty === 'string' ? record.uncertainty.trim() : '';
  const citations = Array.isArray(record.citations)
    ? record.citations
        .map((entry) => {
          const item = entry as Record<string, unknown>;
          return typeof item?.id === 'string'
            ? {
                id: item.id,
                ...(typeof item.quote === 'string' ? { quote: item.quote } : {}),
              }
            : null;
        })
        .filter((entry): entry is SynthesisCitation => entry !== null)
    : [];
  const claims = Array.isArray(record.claims)
    ? record.claims
        .map((entry) => {
          const item = entry as Record<string, unknown>;
          const sources = Array.isArray(item?.sources)
            ? item.sources.filter((source): source is string => typeof source === 'string')
            : [];
          return typeof item?.claim === 'string' ? { claim: item.claim, sources } : null;
        })
        .filter((entry): entry is SynthesisClaim => entry !== null)
    : [];

  if (!text) throw new Error('The synthesis response has no text.');
  if (!uncertainty) throw new Error('The synthesis response has no uncertainty note.');

  return { text, citations, claims, uncertainty };
}

/** Rejects fabricated citations and unsupported claims. */
export function validateSynthesis(
  result: SynthesisResult,
  sourceIds: readonly string[]
): string[] {
  const known = new Set(sourceIds);
  const issues: string[] = [];

  for (const citation of result.citations) {
    if (!known.has(citation.id)) {
      issues.push(`unknown citation ${citation.id}`);
    }
  }

  for (const claim of result.claims) {
    if (claim.sources.length === 0) {
      issues.push(`claim has no source: ${claim.claim.slice(0, 60)}`);
    }
    for (const source of claim.sources) {
      if (!known.has(source)) {
        issues.push(`claim cites unknown source ${source}`);
      }
    }
  }

  return issues;
}
