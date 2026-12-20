import type { JsonSchema, LlmToolDefinition } from '@/engine/ai/types';

export const SKILL_MANIFEST_VERSION = 1;
export const WEB_SEARCH_SKILL_ID = 'skill_web_search';
export const WEB_SEARCH_CAPABILITY = 'search_web';
export const WEB_SEARCH_TOOL_NAME = `${WEB_SEARCH_SKILL_ID}_${WEB_SEARCH_CAPABILITY}`;

/** Fields that would allow a manifest to turn into guest-code execution. */
const FORBIDDEN_FIELDS = new Set([
  'code',
  'script',
  'execute',
  'exec',
  'executable',
  'program',
  'handler',
  'callback',
  'function',
  'functions',
  'javascript',
  'js',
  'python',
  'wasm',
  'webassembly',
  'shell',
  'bash',
  'command',
  'commands',
  'node',
  'module',
  'import',
  'require',
  'eval',
]);

const FORBIDDEN_VALUES = /^\s*(?:function|class|=>|=>\s*\{|(?:async\s+)?function\s*\()/;

export type SkillToolStep = {
  tool: string;
  args?: Record<string, unknown>;
  /** Maps an output argument to a dot path in the capability input. */
  map?: Record<string, string>;
  optional?: boolean;
};

/**
 * Host-side model synthesis over earlier step results. It cannot execute code:
 * the executor sends a bounded prompt and validates the returned citations.
 */
export type SkillSynthesisStep = {
  synthesize: {
    instructions: string;
    /** Dot path to the sources; defaults to all earlier steps. */
    sources?: string;
    maxSources?: number;
  };
};

export type SkillStep = SkillToolStep | SkillSynthesisStep;

export type SkillCapabilityManifest = {
  name: string;
  description: string;
  inputSchema: JsonSchema;
  /** Data-only output contract, checked with the limited validator in executor.ts. */
  outputSchema?: Record<string, unknown>;
  steps: SkillStep[];
};

export type SkillManifest = {
  schemaVersion: 1;
  id: string;
  name: string;
  description: string;
  version: string;
  enabled: boolean;
  autoLoad: boolean;
  /** Hide this skill when any listed toolset is already available. */
  fallbackForToolsets?: string[];
  /** Hide this skill when any listed tool is already available. */
  fallbackForTools?: string[];
  capabilities: SkillCapabilityManifest[];
};

export function assertNoCodeFields(value: unknown, path: string): void {
  if (Array.isArray(value)) {
    value.forEach((entry, index) => assertNoCodeFields(entry, `${path}[${index}]`));
    return;
  }

  if (!value || typeof value !== 'object') {
    if (typeof value === 'string' && FORBIDDEN_VALUES.test(value)) {
      throw new Error(`${path} contains an execution-shaped string.`);
    }
    return;
  }

  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    if (FORBIDDEN_FIELDS.has(key.toLowerCase())) {
      throw new Error(`${path}.${key} is not allowed in a declarative skill manifest.`);
    }
    assertNoCodeFields(entry, `${path}.${key}`);
  }
}

export function asObject(value: unknown, field: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`${field} must be an object.`);
  }
  return value as Record<string, unknown>;
}

export function asString(value: unknown, field: string, max = 500): string {
  if (typeof value !== 'string' || !value.trim()) {
    throw new Error(`${field} must be a non-empty string.`);
  }
  return value.trim().slice(0, max);
}

function asStringList(value: unknown, field: string): string[] {
  if (!Array.isArray(value) || value.length === 0 || value.length > 8) {
    throw new Error(`${field} must contain between 1 and 8 identifiers.`);
  }
  const entries = value.map((entry, index) => {
    const text = asString(entry, `${field}[${index}]`, 120);
    if (!/^[a-zA-Z0-9_.-]+$/.test(text)) {
      throw new Error(`Invalid identifier in ${field}: ${text}`);
    }
    return text;
  });
  if (new Set(entries).size !== entries.length) {
    throw new Error(`${field} cannot contain duplicate identifiers.`);
  }
  return entries;
}

/** Strictly validates a declarative, data-only skill manifest. */
export function parseSkillManifest(raw: unknown): SkillManifest {
  assertNoCodeFields(raw, 'manifest');
  const root = asObject(raw, 'manifest');

  if (root.schemaVersion !== SKILL_MANIFEST_VERSION) {
    throw new Error(`Unsupported skill manifest version: ${String(root.schemaVersion)}`);
  }

  const allowedRoot = new Set([
    'schemaVersion',
    'id',
    'name',
    'description',
    'version',
    'enabled',
    'autoLoad',
    'fallbackForToolsets',
    'fallbackForTools',
    'capabilities',
  ]);

  for (const key of Object.keys(root)) {
    if (!allowedRoot.has(key)) throw new Error(`Unknown skill manifest field: ${key}`);
  }

  if (!Array.isArray(root.capabilities) || root.capabilities.length === 0) {
    throw new Error('A skill needs at least one capability.');
  }
  if (root.capabilities.length > 20) {
    throw new Error('A skill cannot declare more than 20 capabilities.');
  }

  const capabilities: SkillCapabilityManifest[] = root.capabilities.map((entry, index) => {
    const cap = asObject(entry, `capabilities[${index}]`);
    const allowedCap = new Set(['name', 'description', 'inputSchema', 'outputSchema', 'steps']);
    for (const key of Object.keys(cap)) {
      if (!allowedCap.has(key)) {
        throw new Error(`Unknown capability field: ${key}`);
      }
    }
    if (!Array.isArray(cap.steps) || cap.steps.length === 0) {
      throw new Error(`Capability ${String(cap.name)} must declare at least one tool step.`);
    }
    if (cap.steps.length > 8) {
      throw new Error(`Capability ${String(cap.name)} cannot declare more than 8 steps.`);
    }

    const steps: SkillStep[] = cap.steps.map((stepEntry, stepIndex) => {
      const step = asObject(stepEntry, `steps[${stepIndex}]`);

      if ('synthesize' in step) {
        if (Object.keys(step).length !== 1) {
          throw new Error(`Unknown step field beside synthesize`);
        }
        const synthesis = asObject(step.synthesize, `steps[${stepIndex}].synthesize`);
        const allowed = new Set(['instructions', 'sources', 'maxSources']);
        for (const key of Object.keys(synthesis)) {
          if (!allowed.has(key)) throw new Error(`Unknown synthesis field: ${key}`);
        }
        const maxSources = synthesis.maxSources;
        if (
          maxSources !== undefined &&
          (typeof maxSources !== 'number' || !Number.isInteger(maxSources) || maxSources < 1 || maxSources > 8)
        ) {
          throw new Error('synthesis.maxSources must be an integer from 1 to 8.');
        }
        return {
          synthesize: {
            instructions: asString(synthesis.instructions, 'synthesis.instructions', 2_000),
            ...(synthesis.sources
              ? { sources: asString(synthesis.sources, 'synthesis.sources', 120) }
              : {}),
            ...(maxSources !== undefined ? { maxSources } : {}),
          },
        };
      }

      const allowedStep = new Set(['tool', 'args', 'map', 'optional']);
      for (const key of Object.keys(step)) {
        if (!allowedStep.has(key)) throw new Error(`Unknown step field: ${key}`);
      }
      const tool = asString(step.tool, 'step.tool', 200);
      if (!/^[a-zA-Z0-9_.-]+$/.test(tool)) {
        throw new Error(`Invalid tool name in skill step: ${tool}`);
      }
      return {
        tool,
        ...(step.args ? { args: asObject(step.args, 'step.args') } : {}),
        ...(step.map
          ? {
              map: Object.fromEntries(
                Object.entries(asObject(step.map, 'step.map')).map(([key, value]) => [
                  key,
                  asString(value, `step.map.${key}`, 120),
                ])
              ),
            }
          : {}),
        ...(step.optional === true ? { optional: true } : {}),
      };
    });

    return {
      name: asString(cap.name, 'capability.name', 80),
      description: asString(cap.description, 'capability.description', 500),
      inputSchema: asObject(cap.inputSchema, 'capability.inputSchema') as JsonSchema,
      ...(cap.outputSchema
        ? { outputSchema: asObject(cap.outputSchema, 'capability.outputSchema') }
        : {}),
      steps,
    };
  });

  return {
    schemaVersion: SKILL_MANIFEST_VERSION,
    id: asString(root.id, 'id', 120),
    name: asString(root.name, 'name', 120),
    description: asString(root.description, 'description', 1000),
    version: asString(root.version, 'version', 32),
    enabled: root.enabled !== false,
    autoLoad: root.autoLoad === true,
    ...(root.fallbackForToolsets
      ? { fallbackForToolsets: asStringList(root.fallbackForToolsets, 'fallbackForToolsets') }
      : {}),
    ...(root.fallbackForTools
      ? { fallbackForTools: asStringList(root.fallbackForTools, 'fallbackForTools') }
      : {}),
    capabilities,
  };
}

export function builtinSkillManifests(): SkillManifest[] {
  return [
    {
      schemaVersion: SKILL_MANIFEST_VERSION,
      id: 'skill_file_reader',
      name: 'File Reader',
      description: 'Read files from ORBIT-managed local storage through the Android sandbox.',
      version: '2.0.0',
      enabled: true,
      autoLoad: false,
      capabilities: [
        {
          name: 'read_file',
          description: 'Read a file from ORBIT’s document folder after sandbox approval.',
          inputSchema: {
            type: 'object',
            properties: { path: { type: 'string' } },
            required: ['path'],
            additionalProperties: false,
          },
          steps: [{ tool: 'sandbox_read_file', map: { path: 'path' } }],
        },
      ],
    },
    {
      schemaVersion: SKILL_MANIFEST_VERSION,
      id: WEB_SEARCH_SKILL_ID,
      name: 'Web Search',
      description: 'Search the web through an explicitly connected search tool.',
      version: '2.0.0',
      enabled: true,
      autoLoad: false,
      capabilities: [
        {
          name: WEB_SEARCH_CAPABILITY,
          description: 'Search the internet using a connected, allowlisted search tool.',
          inputSchema: {
            type: 'object',
            properties: { query: { type: 'string' } },
            required: ['query'],
            additionalProperties: false,
          },
          // No bundled search provider exists. The declarative executor reports
          // this honestly instead of fabricating results.
          steps: [{ tool: 'web_search', map: { query: 'query' } }],
        },
      ],
    },
    {
      schemaVersion: SKILL_MANIFEST_VERSION,
      id: 'skill_deep_research',
      name: 'Deep Research',
      description: 'Search the web and synthesize a cited answer from the returned sources.',
      version: '1.0.0',
      enabled: true,
      autoLoad: false,
      capabilities: [
        {
          name: 'research',
          description: 'Research one topic with grounded citations and uncertainty.',
          inputSchema: {
            type: 'object',
            properties: { topic: { type: 'string' } },
            required: ['topic'],
            additionalProperties: false,
          },
          steps: [
            { tool: 'web_search', map: { query: 'topic' } },
            {
              synthesize: {
                instructions:
                  'Research the topic using only the sources. Summarize what is supported, cite source ids for every factual claim, preserve source provenance, and state uncertainty or disagreement.',
                sources: 'steps.0.result',
                maxSources: 6,
              },
            },
          ],
        },
      ],
    },
    {
      schemaVersion: SKILL_MANIFEST_VERSION,
      id: 'skill_source_verify',
      name: 'Source Verify',
      description: 'Check one claim against search results and separate support from contradiction.',
      version: '1.0.0',
      enabled: true,
      autoLoad: false,
      capabilities: [
        {
          name: 'verify_claim',
          description: 'Verify a claim with cited support, contradiction and uncertainty.',
          inputSchema: {
            type: 'object',
            properties: { claim: { type: 'string' } },
            required: ['claim'],
            additionalProperties: false,
          },
          steps: [
            { tool: 'web_search', map: { query: 'claim' } },
            {
              synthesize: {
                instructions:
                  'Verify the claim using only the sources. Say whether each source supports, contradicts or does not address it. Cite source ids for every conclusion, preserve provenance, and report uncertainty instead of guessing.',
                sources: 'steps.0.result',
                maxSources: 6,
              },
            },
          ],
        },
      ],
    },
    {
      schemaVersion: SKILL_MANIFEST_VERSION,
      id: 'skill_database_query',
      name: 'Database Query',
      description: 'Query an explicitly connected database tool.',
      version: '2.0.0',
      enabled: false,
      autoLoad: false,
      capabilities: [
        {
          name: 'query_db',
          description: 'Run a read-only query through a connected database tool.',
          inputSchema: {
            type: 'object',
            properties: { query: { type: 'string' } },
            required: ['query'],
            additionalProperties: false,
          },
          steps: [{ tool: 'database_query', map: { query: 'query' } }],
        },
      ],
    },
  ];
}

export function skillToolName(manifest: SkillManifest, capability: SkillCapabilityManifest): string {
  return `${manifest.id}_${capability.name}`;
}

export function declarativeToolDefinitions(manifest: SkillManifest): LlmToolDefinition[] {
  return manifest.capabilities.map((capability) => ({
    name: skillToolName(manifest, capability),
    description: capability.description,
    parameters: capability.inputSchema,
  }));
}

export function findSkillTool(
  toolName: string,
  manifests: SkillManifest[]
): { manifest: SkillManifest; capability: SkillCapabilityManifest } | null {
  for (const manifest of manifests) {
    for (const capability of manifest.capabilities) {
      if (skillToolName(manifest, capability) === toolName) return { manifest, capability };
    }
  }
  return null;
}

export type SkillManifestWarningCode =
  | 'auto_load'
  | 'duplicate_capability'
  | 'id_prefix'
  | 'large_manifest'
  | 'long_description'
  | 'many_capabilities'
  | 'many_steps';

export type SkillManifestWarning = {
  code: SkillManifestWarningCode;
  message: string;
};

/**
 * Advisory checks in the spirit of Hermes' skill linter. They never block a
 * manifest; the proposal UI shows them so a human can decide whether the skill
 * is too large or too eager to auto-load. No check executes anything.
 */
export function lintSkillManifest(manifest: SkillManifest): SkillManifestWarning[] {
  const warnings: SkillManifestWarning[] = [];

  if (!manifest.id.startsWith('skill_')) {
    warnings.push({
      code: 'id_prefix',
      message: 'Skill ids should start with "skill_" so the declarative namespace stays unambiguous.',
    });
  }
  if (manifest.autoLoad) {
    warnings.push({
      code: 'auto_load',
      message: 'Auto-loaded skills consume prompt space every turn; prefer explicit activation.',
    });
  }
  if (manifest.capabilities.length > 12) {
    warnings.push({
      code: 'many_capabilities',
      message: `This skill declares ${manifest.capabilities.length} capabilities; split it into smaller skills above 12.`,
    });
  }
  if (manifest.description.length > 400) {
    warnings.push({
      code: 'long_description',
      message: 'The skill description is longer than 400 characters; keep the index entry short.',
    });
  }
  if (JSON.stringify(manifest).length > 16_000) {
    warnings.push({
      code: 'large_manifest',
      message: 'The manifest is larger than 16 KB; move reference material out of the executable contract.',
    });
  }

  const seen = new Set<string>();
  for (const capability of manifest.capabilities) {
    if (seen.has(capability.name)) {
      warnings.push({
        code: 'duplicate_capability',
        message: `Capability "${capability.name}" is declared more than once.`,
      });
    }
    seen.add(capability.name);

    if (capability.steps.length > 6) {
      warnings.push({
        code: 'many_steps',
        message: `Capability "${capability.name}" has ${capability.steps.length} steps; keep workflows under 6 steps.`,
      });
    }
    if (capability.description.length > 400) {
      warnings.push({
        code: 'long_description',
        message: `Capability "${capability.name}" has a description longer than 400 characters.`,
      });
    }
  }

  return warnings;
}
