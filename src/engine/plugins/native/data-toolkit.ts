/**
 * orbit.data-toolkit (P01) - pure, local data transforms.
 *
 * Four reviewed tools (`json_transform`, `table_summarize`, `dedupe_compare`,
 * `date_time_math`) that only ever touch the arguments they are given. There is
 * no `eval`, no `new Function`, no script field, no shell and no interpreter:
 * every operation is a hand-written parser over data. All input is bounded and
 * every failure is thrown as a short error, which the native tool wrapper turns
 * into `{ ok: false, error }` instead of an exception.
 */
import { seedPluginManifest } from '@/engine/plugins/manifest-seed';
import type {
  PluginImplementation,
  PluginManifest,
} from '@/engine/plugins/types';
import {
  nativeHostTool,
  nativeOutputSchema,
  objectSchema,
  readEnum,
  readNumber,
  readString,
  registerPluginTools,
} from '@/engine/plugins/native/helpers';

import { calculate } from './calculator';
import { hashEncode } from './hashEncode';
import { extractText } from './textExtract';

export const DATA_TOOLKIT_PLUGIN_ID = 'orbit.builtin.data-toolkit';

const MAX_JSON_INPUT = 256 * 1024;
const MAX_TOOLKIT_OUTPUT = 160 * 1024;
const MAX_JSON_DEPTH = 32;
const MAX_JSON_NODES = 50_000;
const MAX_JSON_ARRAY = 10_000;
const MAX_JSON_KEYS = 2_000;
const MAX_KEY_LENGTH = 128;
const MAX_STRING_LENGTH = MAX_JSON_INPUT;
const MAX_PATH_LENGTH = 256;
const MAX_PATH_SEGMENTS = 16;
const MAX_JSON_OPERATIONS = 16;
const MAX_JSON_PATHS = 64;
const MAX_RESHAPE_FIELDS = 64;

const MAX_TABLE_INPUT = 256 * 1024;
const MAX_TABLE_ROWS = 5_000;
const MAX_TABLE_COLUMNS = 32;
const MAX_TABLE_CELL = 4_096;
const MAX_TABLE_GROUPS = 500;
const MAX_TOP_N = 1_000;

const MAX_COMPARE_INPUT = 128 * 1024;
const MAX_COMPARE_ITEMS = 5_000;
const MAX_KEY_FIELDS = 8;

const MAX_DATE_INPUT = 64;
const MIN_EPOCH = -62_135_596_800_000; // 0001-01-01T00:00:00.000Z
const MAX_EPOCH = 253_402_300_799_999; // 9999-12-31T23:59:59.999Z
const MS_PER_DAY = 86_400_000;

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export const dataToolkitManifest: PluginManifest = seedPluginManifest({
  pluginId: DATA_TOOLKIT_PLUGIN_ID,
  name: 'ORBIT Data Toolkit',
  version: '1.0.0',
  description:
    'Pure local data transforms over JSON, tables, lists and dates. It runs no code, reads no files, uses no network and writes nothing.',
  category: 'tool',
  icon: 'analytics-outline',
  minimumOrbitVersion: '1.0.0',
  platformSupport: ['android', 'ios', 'web'],
  entryPoint: { kind: 'builtin', moduleId: 'orbit-native-data-toolkit' },
  permissions: ['ai.invoke'],
  capabilities: ['tools.ai'],
  dependencies: [{ pluginId: 'orbit.core.tools', version: '^1.0.0' }],
  lifecycleHooks: ['onStart', 'onStop', 'onError'],
  dataSchemaVersion: 1,
});

// ---------------------------------------------------------------------------
// Shared bounded parsing helpers
// ---------------------------------------------------------------------------

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function stringifyJson(value: unknown): string {
  try {
    const text = JSON.stringify(value);

    if (typeof text !== 'string') {
      throw new Error('not JSON');
    }

    return text;
  } catch {
    throw new Error('Value is not JSON-serializable.');
  }
}

function shortPath(where: string): string {
  return where.length > 120 ? `${where.slice(0, 117)}...` : where;
}

type JsonBounds = {
  maxDepth: number;
  maxNodes: number;
  maxString: number;
};

const INPUT_JSON_BOUNDS: JsonBounds = {
  maxDepth: MAX_JSON_DEPTH,
  maxNodes: MAX_JSON_NODES,
  maxString: MAX_STRING_LENGTH,
};

/**
 * Walks a JSON value and rejects everything that is not plain JSON: cycles are
 * impossible from JSON args, but non-finite numbers, undefined, functions,
 * oversized strings/arrays/objects and prototype-pollution keys are not.
 */
function validateJsonValue(
  value: unknown,
  bounds: JsonBounds = INPUT_JSON_BOUNDS
): void {
  let nodes = 0;

  const visit = (current: unknown, depth: number, where: string): void => {
    nodes += 1;

    if (nodes > bounds.maxNodes) {
      throw new Error(`JSON exceeds ${bounds.maxNodes} values.`);
    }

    if (depth > bounds.maxDepth) {
      throw new Error(`JSON nests deeper than ${bounds.maxDepth} levels.`);
    }

    if (current === null) {
      return;
    }

    switch (typeof current) {
      case 'string':
        if (current.length > bounds.maxString) {
          throw new Error(
            `A string${where ? ` at ${shortPath(where)}` : ''} exceeds ${bounds.maxString} characters.`
          );
        }
        return;
      case 'number':
        if (!Number.isFinite(current)) {
          throw new Error(
            `JSON contains a non-finite number${where ? ` at ${shortPath(where)}` : ''}.`
          );
        }
        return;
      case 'boolean':
        return;
      case 'object': {
        if (Array.isArray(current)) {
          if (current.length > MAX_JSON_ARRAY) {
            throw new Error(`An array exceeds ${MAX_JSON_ARRAY} items.`);
          }

          current.forEach((entry, index) =>
            visit(entry, depth + 1, `${where}[${index}]`)
          );
          return;
        }

        const record = current as Record<string, unknown>;
        const keys = Object.keys(record);

        if (keys.length > MAX_JSON_KEYS) {
          throw new Error(`An object exceeds ${MAX_JSON_KEYS} keys.`);
        }

        for (const key of keys) {
          if (FORBIDDEN_KEYS.has(key)) {
            throw new Error(`JSON contains the forbidden key "${key}".`);
          }

          if (key.length > MAX_KEY_LENGTH) {
            throw new Error(`A key exceeds ${MAX_KEY_LENGTH} characters.`);
          }

          visit(record[key], depth + 1, where ? `${where}.${key}` : key);
        }
        return;
      }
      default:
        throw new Error(`JSON contains an unsupported ${typeof current} value.`);
    }
  };

  visit(value, 0, '');
}

function assertSafeKey(key: string, label: string): void {
  if (!key) {
    throw new Error(`${label} must not be empty.`);
  }

  if (key.length > MAX_KEY_LENGTH) {
    throw new Error(`${label} must be at most ${MAX_KEY_LENGTH} characters.`);
  }

  if (FORBIDDEN_KEYS.has(key)) {
    throw new Error(`${label} uses the forbidden key "${key}".`);
  }
}

function assertOutputSize(value: unknown, label: string): number {
  const text = stringifyJson(value);

  if (text.length > MAX_TOOLKIT_OUTPUT) {
    throw new Error(
      `${label} output exceeds ${MAX_TOOLKIT_OUTPUT} characters; reduce the input.`
    );
  }

  return text.length;
}

function readStringList(
  args: Record<string, unknown>,
  key: string,
  maxItems: number
): string[] {
  const raw = args[key];

  if (raw === undefined) {
    return [];
  }

  if (!Array.isArray(raw)) {
    throw new Error(`${key} must be an array of strings.`);
  }

  if (raw.length > maxItems) {
    throw new Error(`${key} allows at most ${maxItems} entries.`);
  }

  const values: string[] = [];

  for (const entry of raw) {
    if (typeof entry !== 'string' || !entry.trim()) {
      throw new Error(`${key} must contain non-empty strings.`);
    }

    values.push(entry.trim());
  }

  return values;
}

function readInteger(
  args: Record<string, unknown>,
  key: string,
  options: { min?: number; max?: number; required?: boolean } = {}
): number | undefined {
  const value = readNumber(args, key, options);

  if (value !== undefined && !Number.isInteger(value)) {
    throw new Error(`${key} must be an integer.`);
  }

  return value;
}

// ---------------------------------------------------------------------------
// T17 json_transform
// ---------------------------------------------------------------------------

type JsonPathSegment = { kind: 'key'; key: string } | { kind: 'index'; index: number };

type FilterCondition = {
  path: JsonPathSegment[];
  op: 'eq' | 'ne' | 'gt' | 'gte' | 'lt' | 'lte' | 'in';
  value: unknown;
};

type JsonOperation =
  | { op: 'pick'; paths: string[] }
  | { op: 'rename'; from: string; to: string }
  | { op: 'filter'; path: string; where: FilterCondition }
  | { op: 'reshape'; path: string; fields: { output: string; source: string }[] };

const FILTER_OPERATORS = ['eq', 'ne', 'gt', 'gte', 'lt', 'lte', 'in'] as const;

function parseJsonPath(raw: string, label: string): JsonPathSegment[] {
  const text = raw.trim();

  if (!text) {
    throw new Error(`${label} must not be empty.`);
  }

  if (text.length > MAX_PATH_LENGTH) {
    throw new Error(`${label} must be at most ${MAX_PATH_LENGTH} characters.`);
  }

  const segments: JsonPathSegment[] = [];

  for (const part of text.split('.')) {
    if (!part) {
      throw new Error(`${label} "${text}" has an empty segment.`);
    }

    const match = /^([^[\]]*)((?:\[\d+\])*)$/.exec(part);

    if (!match) {
      throw new Error(`${label} "${text}" is not a path expression.`);
    }

    const key = match[1];

    if (key) {
      assertSafeKey(key, label);
      segments.push({ kind: 'key', key });
    }

    for (const bracket of match[2].matchAll(/\[(\d+)\]/g)) {
      const index = Number(bracket[1]);

      if (!Number.isSafeInteger(index) || index >= MAX_JSON_ARRAY) {
        throw new Error(`${label} "${text}" has an invalid array index.`);
      }

      segments.push({ kind: 'index', index });
    }

    if (!key && !match[2]) {
      throw new Error(`${label} "${text}" has an empty segment.`);
    }

    if (segments.length > MAX_PATH_SEGMENTS) {
      throw new Error(`${label} has more than ${MAX_PATH_SEGMENTS} segments.`);
    }
  }

  return segments;
}

function readAtPath(
  root: unknown,
  segments: JsonPathSegment[]
): { found: boolean; value?: unknown } {
  let current = root;

  for (const segment of segments) {
    if (segment.kind === 'key') {
      if (
        !isRecord(current) ||
        !Object.prototype.hasOwnProperty.call(current, segment.key)
      ) {
        return { found: false };
      }

      current = current[segment.key];
      continue;
    }

    if (!Array.isArray(current) || segment.index >= current.length) {
      return { found: false };
    }

    current = current[segment.index];
  }

  return { found: true, value: current };
}

function requireAtPath(
  root: unknown,
  segments: JsonPathSegment[],
  label: string
): unknown {
  const result = readAtPath(root, segments);

  if (!result.found) {
    throw new Error(`${label} was not found.`);
  }

  return result.value;
}

function isContainer(value: unknown): value is Record<string, unknown> | unknown[] {
  return Array.isArray(value) || isRecord(value);
}

function setAtPath(
  root: Record<string, unknown> | unknown[],
  segments: JsonPathSegment[],
  value: unknown
): void {
  let current: Record<string, unknown> | unknown[] = root;

  for (let index = 0; index < segments.length; index += 1) {
    const segment = segments[index];
    const last = index === segments.length - 1;

    if (segment.kind === 'key') {
      if (Array.isArray(current)) {
        throw new Error('A path mixes an array with an object key.');
      }

      if (last) {
        current[segment.key] = value;
        return;
      }

      const next = current[segment.key];

      if (next === undefined) {
        current[segment.key] =
          segments[index + 1].kind === 'index' ? [] : {};
      } else if (!isContainer(next)) {
        throw new Error('A path passes through a non-container value.');
      }

      current = current[segment.key] as Record<string, unknown> | unknown[];
      continue;
    }

    if (!Array.isArray(current)) {
      throw new Error('A path uses an array index on a non-array value.');
    }

    while (current.length < segment.index) {
      current.push(null);
    }

    if (last) {
      current[segment.index] = value;
      return;
    }

    const next = current[segment.index];

    if (next === undefined || next === null) {
      current[segment.index] = segments[index + 1].kind === 'index' ? [] : {};
    } else if (!isContainer(next)) {
      throw new Error('A path passes through a non-container value.');
    }

    current = current[segment.index] as Record<string, unknown> | unknown[];
  }
}

function deleteAtPath(root: unknown, segments: JsonPathSegment[]): void {
  const last = segments[segments.length - 1];

  if (!last || last.kind === 'index') {
    throw new Error('rename supports object keys only, not array indexes.');
  }

  let current = root;

  for (let index = 0; index < segments.length - 1; index += 1) {
    const segment = segments[index];

    if (segment.kind === 'key') {
      if (
        !isRecord(current) ||
        !Object.prototype.hasOwnProperty.call(current, segment.key)
      ) {
        throw new Error('rename source path was not found.');
      }

      current = current[segment.key];
      continue;
    }

    if (!Array.isArray(current) || segment.index >= current.length) {
      throw new Error('rename source path was not found.');
    }

    current = current[segment.index];
  }

  if (!isRecord(current)) {
    throw new Error('rename source path was not found.');
  }

  delete current[last.key];
}

function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map(canonicalJson).join(',')}]`;
  }

  if (isRecord(value)) {
    return `{${Object.keys(value)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`)
      .join(',')}}`;
  }

  return JSON.stringify(value) ?? 'null';
}

function compareOrdered(left: unknown, right: unknown): number {
  if (typeof left === 'number' && typeof right === 'number') {
    return left < right ? -1 : left > right ? 1 : 0;
  }

  if (typeof left === 'string' && typeof right === 'string') {
    return left < right ? -1 : left > right ? 1 : 0;
  }

  throw new Error('gt/gte/lt/lte need two numbers or two strings.');
}

function matchesCondition(candidate: unknown, condition: FilterCondition): boolean {
  const result = readAtPath(candidate, condition.path);

  if (!result.found) {
    return false;
  }

  const actual = result.value;

  switch (condition.op) {
    case 'eq':
      return canonicalJson(actual) === canonicalJson(condition.value);
    case 'ne':
      return canonicalJson(actual) !== canonicalJson(condition.value);
    case 'gt':
      return compareOrdered(actual, condition.value) > 0;
    case 'gte':
      return compareOrdered(actual, condition.value) >= 0;
    case 'lt':
      return compareOrdered(actual, condition.value) < 0;
    case 'lte':
      return compareOrdered(actual, condition.value) <= 0;
    case 'in': {
      if (!Array.isArray(condition.value)) {
        throw new Error('The "in" operator needs an array value.');
      }

      const actualKey = canonicalJson(actual);
      return condition.value.some((entry) => canonicalJson(entry) === actualKey);
    }
  }
}

function assertAllowedKeys(
  entry: Record<string, unknown>,
  allowed: readonly string[],
  label: string
): void {
  for (const key of Object.keys(entry)) {
    if (!allowed.includes(key)) {
      throw new Error(`${label} does not support "${key}".`);
    }
  }
}

function parseJsonOperation(entry: unknown, index: number): JsonOperation {
  const label = `operations[${index}]`;

  if (!isRecord(entry)) {
    throw new Error(`${label} must be an object.`);
  }

  const op = entry.op;

  if (op === 'pick') {
    assertAllowedKeys(entry, ['op', 'paths'], label);
    const raw = entry.paths;

    if (!Array.isArray(raw) || raw.length === 0) {
      throw new Error(`${label}.paths must be a non-empty array.`);
    }

    if (raw.length > MAX_JSON_PATHS) {
      throw new Error(`${label}.paths allows at most ${MAX_JSON_PATHS} entries.`);
    }

    const paths = raw.map((path) => {
      if (typeof path !== 'string') {
        throw new Error(`${label}.paths must contain strings.`);
      }

      parseJsonPath(path, `${label}.paths`);
      return path.trim();
    });

    return { op, paths };
  }

  if (op === 'rename') {
    assertAllowedKeys(entry, ['op', 'from', 'to'], label);
    const from = entry.from;
    const to = entry.to;

    if (typeof from !== 'string' || typeof to !== 'string') {
      throw new Error(`${label} needs string "from" and "to".`);
    }

    parseJsonPath(from, `${label}.from`);
    parseJsonPath(to, `${label}.to`);
    return { op, from: from.trim(), to: to.trim() };
  }

  if (op === 'filter') {
    assertAllowedKeys(entry, ['op', 'path', 'where'], label);
    const path = entry.path;

    if (typeof path !== 'string') {
      throw new Error(`${label}.path must be a string.`);
    }

    parseJsonPath(path, `${label}.path`);

    if (!isRecord(entry.where)) {
      throw new Error(`${label}.where must be an object.`);
    }

    assertAllowedKeys(entry.where, ['path', 'op', 'value'], `${label}.where`);

    if (typeof entry.where.path !== 'string') {
      throw new Error(`${label}.where.path must be a string.`);
    }

    if (!('value' in entry.where)) {
      throw new Error(`${label}.where.value is required.`);
    }

    const whereOp =
      entry.where.op === undefined
        ? 'eq'
        : readEnum(entry.where, 'op', FILTER_OPERATORS, { required: true })!;

    validateJsonValue(entry.where.value);

    return {
      op,
      path: path.trim(),
      where: {
        path: parseJsonPath(entry.where.path, `${label}.where.path`),
        op: whereOp,
        value: entry.where.value,
      },
    };
  }

  if (op === 'reshape') {
    assertAllowedKeys(entry, ['op', 'path', 'fields'], label);
    const path = entry.path;

    if (typeof path !== 'string') {
      throw new Error(`${label}.path must be a string.`);
    }

    parseJsonPath(path, `${label}.path`);

    if (!isRecord(entry.fields)) {
      throw new Error(`${label}.fields must be an object of output key to source path.`);
    }

    const pairs = Object.entries(entry.fields);

    if (pairs.length === 0) {
      throw new Error(`${label}.fields must not be empty.`);
    }

    if (pairs.length > MAX_RESHAPE_FIELDS) {
      throw new Error(`${label}.fields allows at most ${MAX_RESHAPE_FIELDS} entries.`);
    }

    const fields = pairs.map(([output, source]) => {
      assertSafeKey(output, `${label}.fields key`);

      if (typeof source !== 'string') {
        throw new Error(`${label}.fields values must be path strings.`);
      }

      parseJsonPath(source, `${label}.fields.${output}`);
      return { output, source: source.trim() };
    });

    return { op, path: path.trim(), fields };
  }

  throw new Error(`${label}.op must be one of: pick, rename, filter, reshape.`);
}

function applyJsonOperation(document: unknown, operation: JsonOperation): unknown {
  if (operation.op === 'pick') {
    const first = parseJsonPath(operation.paths[0], 'paths[0]');
    const root: Record<string, unknown> | unknown[] =
      first[0].kind === 'index' ? [] : {};

    for (const path of operation.paths) {
      const segments = parseJsonPath(path, 'paths');
      const value = requireAtPath(document, segments, `Path "${path}"`);
      setAtPath(root, segments, value);
    }

    return root;
  }

  if (operation.op === 'rename') {
    const from = parseJsonPath(operation.from, 'from');
    const to = parseJsonPath(operation.to, 'to');
    const value = requireAtPath(document, from, `Path "${operation.from}"`);

    deleteAtPath(document, from);
    if (!isContainer(document)) {
      throw new Error('rename needs an object or array document.');
    }

    setAtPath(document, to, value);
    return document;
  }

  if (operation.op === 'filter') {
    const segments = parseJsonPath(operation.path, 'path');
    const target = requireAtPath(document, segments, `Path "${operation.path}"`);

    if (!Array.isArray(target)) {
      throw new Error(`Path "${operation.path}" must point at an array.`);
    }

    return document === target
      ? target.filter((entry) => matchesCondition(entry, operation.where))
      : (() => {
          const filtered = target.filter((entry) =>
            matchesCondition(entry, operation.where)
          );
          // Replace the array in place through its parent path.
          if (segments.length === 0) {
            return filtered;
          }

          const parentSegments = segments.slice(0, -1);
          const last = segments[segments.length - 1];
          const parent = requireAtPath(document, parentSegments, 'Parent path');

          if (last.kind === 'key' && isRecord(parent)) {
            parent[last.key] = filtered;
          } else if (last.kind === 'index' && Array.isArray(parent)) {
            parent[last.index] = filtered;
          } else {
            throw new Error('filter path cannot be replaced.');
          }

          return document;
        })();
  }

  const segments = parseJsonPath(operation.path, 'path');
  const target = requireAtPath(document, segments, `Path "${operation.path}"`);

  if (!Array.isArray(target)) {
    throw new Error(`Path "${operation.path}" must point at an array.`);
  }

  const reshaped = target.map((entry) => {
    const output: Record<string, unknown> = {};

    for (const field of operation.fields) {
      const source = parseJsonPath(field.source, `fields.${field.output}`);
      const result = readAtPath(entry, source);
      output[field.output] = result.found ? result.value : null;
    }

    return output;
  });

  if (document === target) {
    return reshaped;
  }

  const parentSegments = segments.slice(0, -1);
  const last = segments[segments.length - 1];
  const parent = requireAtPath(document, parentSegments, 'Parent path');

  if (last.kind === 'key' && isRecord(parent)) {
    parent[last.key] = reshaped;
  } else if (last.kind === 'index' && Array.isArray(parent)) {
    parent[last.index] = reshaped;
  } else {
    throw new Error('reshape path cannot be replaced.');
  }

  return document;
}

function readJsonDocument(args: Record<string, unknown>): unknown {
  const raw = args.json;

  if (raw === undefined) {
    throw new Error('Missing required argument: json.');
  }

  if (typeof raw === 'string') {
    if (raw.length > MAX_JSON_INPUT) {
      throw new Error(`json must be at most ${MAX_JSON_INPUT} characters.`);
    }

    let parsed: unknown;

    try {
      parsed = JSON.parse(raw) as unknown;
    } catch {
      throw new Error('json must be valid JSON text.');
    }

    validateJsonValue(parsed);
    return parsed;
  }

  validateJsonValue(raw);

  if (stringifyJson(raw).length > MAX_JSON_INPUT) {
    throw new Error(`json must be at most ${MAX_JSON_INPUT} characters.`);
  }

  return raw;
}

const JSON_OPERATION_SCHEMA = {
  type: 'object',
  properties: {
    op: { type: 'string', enum: ['pick', 'rename', 'filter', 'reshape'] },
    paths: { type: 'array', items: { type: 'string' }, maxItems: MAX_JSON_PATHS },
    from: { type: 'string' },
    to: { type: 'string' },
    path: { type: 'string' },
    where: {
      type: 'object',
      properties: {
        path: { type: 'string' },
        op: { type: 'string', enum: [...FILTER_OPERATORS] },
        value: {},
      },
      additionalProperties: false,
    },
    fields: {
      type: 'object',
      additionalProperties: { type: 'string' },
    },
  },
  additionalProperties: false,
};

const jsonTransformTool = nativeHostTool('json_transform', {
  name: 'json_transform',
  description:
    'Pick, rename, filter and reshape a JSON document with path expressions. Operations run in order: pick {paths}, rename {from,to}, filter {path, where:{path,op,value}}, reshape {path, fields}. Paths use dots and [index] only - never JavaScript. Input is capped at 256 KiB; prototype-pollution keys are rejected.',
  parameters: objectSchema(
    {
      json: {
        description:
          'JSON text (strictly parsed) or an already-parsed JSON value. Strings are parsed as JSON text.',
      },
      operations: {
        type: 'array',
        minItems: 1,
        maxItems: MAX_JSON_OPERATIONS,
        items: JSON_OPERATION_SCHEMA,
      },
    },
    ['json', 'operations']
  ),
  outputSchema: nativeOutputSchema({
    result: {},
    operationsApplied: { type: 'integer' },
    bytes: { type: 'integer' },
  }),
  execute(args) {
    const input = readJsonDocument(args);
    validateJsonValue(input);
    const document = JSON.parse(stringifyJson(input)) as unknown;

    const rawOperations = args.operations;

    if (!Array.isArray(rawOperations) || rawOperations.length === 0) {
      throw new Error('operations must be a non-empty array.');
    }

    if (rawOperations.length > MAX_JSON_OPERATIONS) {
      throw new Error(`operations allows at most ${MAX_JSON_OPERATIONS} entries.`);
    }

    const operations = rawOperations.map((entry, index) =>
      parseJsonOperation(entry, index)
    );
    let result = document;

    for (const operation of operations) {
      result = applyJsonOperation(result, operation);
      validateJsonValue(result);
    }

    const bytes = assertOutputSize(result, 'json_transform');

    return { result, operationsApplied: operations.length, bytes };
  },
});

// ---------------------------------------------------------------------------
// T18 table_summarize
// ---------------------------------------------------------------------------

type TableCell = string | number | boolean | null;
type TableRow = Record<string, TableCell>;
type Table = { columns: string[]; rows: TableRow[] };

function parseCsvTable(text: string): Table {
  if (text.length > MAX_TABLE_INPUT) {
    throw new Error(`data must be at most ${MAX_TABLE_INPUT} characters.`);
  }

  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  let index = 0;

  while (index < text.length) {
    const character = text[index];

    if (quoted) {
      if (character === '"') {
        if (text[index + 1] === '"') {
          field += '"';
          index += 2;
          continue;
        }

        quoted = false;
        index += 1;
        continue;
      }

      field += character;

      if (field.length > MAX_TABLE_CELL) {
        throw new Error(`A CSV field exceeds ${MAX_TABLE_CELL} characters.`);
      }

      index += 1;
      continue;
    }

    if (character === '"') {
      if (field.length > 0) {
        throw new Error(`Unexpected quote in CSV row ${rows.length + 1}.`);
      }

      quoted = true;
      index += 1;
      continue;
    }

    if (character === ',') {
      row.push(field);
      field = '';
      index += 1;

      if (row.length > MAX_TABLE_COLUMNS) {
        throw new Error(`CSV exceeds ${MAX_TABLE_COLUMNS} columns.`);
      }

      continue;
    }

    if (character === '\n' || character === '\r') {
      row.push(field);
      field = '';
      rows.push(row);
      row = [];
      index += character === '\r' && text[index + 1] === '\n' ? 2 : 1;

      if (rows.length > MAX_TABLE_ROWS + 1) {
        throw new Error(`CSV exceeds ${MAX_TABLE_ROWS} data rows.`);
      }

      continue;
    }

    field += character;

    if (field.length > MAX_TABLE_CELL) {
      throw new Error(`A CSV field exceeds ${MAX_TABLE_CELL} characters.`);
    }

    index += 1;
  }

  if (quoted) {
    throw new Error('CSV ends inside a quoted field.');
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  while (rows.length > 0 && rows[rows.length - 1].every((cell) => cell === '')) {
    rows.pop();
  }

  if (rows.length === 0) {
    throw new Error('CSV data is empty.');
  }

  if (rows.length - 1 > MAX_TABLE_ROWS) {
    throw new Error(`CSV exceeds ${MAX_TABLE_ROWS} data rows.`);
  }

  const headers = rows[0].map((header) => header.trim());

  if (headers.length > MAX_TABLE_COLUMNS) {
    throw new Error(`CSV exceeds ${MAX_TABLE_COLUMNS} columns.`);
  }

  const seen = new Set<string>();

  for (const header of headers) {
    assertSafeKey(header, 'CSV header');
    if (seen.has(header)) {
      throw new Error(`CSV header "${header}" is duplicated.`);
    }
    seen.add(header);
  }

  const tableRows: TableRow[] = [];

  for (let rowIndex = 1; rowIndex < rows.length; rowIndex += 1) {
    const cells = rows[rowIndex];

    if (cells.length !== headers.length) {
      throw new Error(
        `CSV row ${rowIndex + 1} has ${cells.length} cells; expected ${headers.length}.`
      );
    }

    const tableRow: TableRow = {};

    headers.forEach((header, columnIndex) => {
      tableRow[header] = cells[columnIndex];
    });

    tableRows.push(tableRow);
  }

  return { columns: headers, rows: tableRows };
}

function parseJsonTable(data: unknown): Table {
  validateJsonValue(data, {
    maxDepth: 8,
    maxNodes: 250_000,
    maxString: MAX_TABLE_CELL,
  });

  if (!Array.isArray(data)) {
    throw new Error('JSON table data must be an array of row objects.');
  }

  if (data.length > MAX_TABLE_ROWS) {
    throw new Error(`Table exceeds ${MAX_TABLE_ROWS} rows.`);
  }

  const columns: string[] = [];
  const columnSet = new Set<string>();

  const rows = data.map((entry, rowIndex) => {
    if (!isRecord(entry)) {
      throw new Error(`Row ${rowIndex + 1} must be an object.`);
    }

    const row: TableRow = {};

    for (const [key, value] of Object.entries(entry)) {
      assertSafeKey(key, `Row ${rowIndex + 1} column`);

      if (!columnSet.has(key)) {
        if (columns.length >= MAX_TABLE_COLUMNS) {
          throw new Error(`Table exceeds ${MAX_TABLE_COLUMNS} columns.`);
        }

        columnSet.add(key);
        columns.push(key);
      }

      if (
        value !== null &&
        typeof value !== 'string' &&
        typeof value !== 'number' &&
        typeof value !== 'boolean'
      ) {
        throw new Error(
          `Row ${rowIndex + 1} column "${key}" must be a string, number, boolean or null.`
        );
      }

      if (typeof value === 'number' && !Number.isFinite(value)) {
        throw new Error(`Row ${rowIndex + 1} column "${key}" is not finite.`);
      }

      if (typeof value === 'string' && value.length > MAX_TABLE_CELL) {
        throw new Error(
          `Row ${rowIndex + 1} column "${key}" exceeds ${MAX_TABLE_CELL} characters.`
        );
      }

      row[key] = value;
    }

    return row;
  });

  return { columns, rows };
}

function readTable(args: Record<string, unknown>): Table {
  if (args.data === undefined) {
    throw new Error('Missing required argument: data.');
  }

  const format = readEnum(args, 'format', ['csv', 'json'] as const);

  if (typeof args.data === 'string') {
    if (format === 'json') {
      throw new Error('format "json" needs an array of row objects, not CSV text.');
    }

    return parseCsvTable(args.data);
  }

  if (format === 'csv') {
    throw new Error('format "csv" needs CSV text.');
  }

  return parseJsonTable(args.data);
}

function readColumn(
  table: Table,
  column: string,
  label: string,
  required: boolean
): boolean {
  const exists = table.columns.includes(column);

  if (required && !exists) {
    throw new Error(`${label} "${column}" is not a table column.`);
  }

  return exists;
}

function numericCell(row: TableRow, column: string, rowIndex: number): number {
  const value = row[column];

  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      throw new Error(`Row ${rowIndex + 1} column "${column}" is not finite.`);
    }

    return value;
  }

  if (typeof value === 'string') {
    const text = value.trim();

    if (!/^-?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(text)) {
      throw new Error(`Row ${rowIndex + 1} column "${column}" is not numeric.`);
    }

    const parsed = Number(text);

    if (!Number.isFinite(parsed)) {
      throw new Error(`Row ${rowIndex + 1} column "${column}" is not finite.`);
    }

    return parsed;
  }

  throw new Error(`Row ${rowIndex + 1} column "${column}" is not numeric.`);
}

type SummaryGroup = {
  key: Record<string, TableCell>;
  count: number;
  sums: Record<string, number>;
  order: number;
};

function compareSortValues(left: unknown, right: unknown): number {
  if (typeof left === 'number' && typeof right === 'number') {
    return left < right ? -1 : left > right ? 1 : 0;
  }

  if (typeof left === 'string' && typeof right === 'string') {
    return left < right ? -1 : left > right ? 1 : 0;
  }

  if (typeof left === 'boolean' && typeof right === 'boolean') {
    return Number(left) - Number(right);
  }

  if (left === right) {
    return 0;
  }

  const rank = (value: unknown): number => {
    if (value === null) return 3;
    if (typeof value === 'boolean') return 0;
    if (typeof value === 'number') return 1;
    if (typeof value === 'string') return 2;
    return 4;
  };

  const rankDiff = rank(left) - rank(right);

  if (rankDiff !== 0) {
    return rankDiff;
  }

  const leftText = canonicalJson(left);
  const rightText = canonicalJson(right);
  return leftText < rightText ? -1 : leftText > rightText ? 1 : 0;
}

const tableSummarizeTool = nativeHostTool('table_summarize', {
  name: 'table_summarize',
  description:
    'Group, sum, sort and top-N over CSV text or an array of JSON row objects. groupBy names up to 4 columns, sum names up to 8 numeric columns, sortBy accepts count, key.<column>, sum.<column> or a plain column, and topN caps the returned groups. Rows and columns are bounded and numeric cells are validated.',
  parameters: objectSchema(
    {
      data: {
        anyOf: [
          { type: 'string', maxLength: MAX_TABLE_INPUT },
          { type: 'array', maxItems: MAX_TABLE_ROWS },
        ],
        description: 'CSV text with a header row, or an array of row objects.',
      },
      format: { type: 'string', enum: ['csv', 'json'] },
      groupBy: {
        type: 'array',
        items: { type: 'string' },
        maxItems: 4,
      },
      sum: {
        type: 'array',
        items: { type: 'string' },
        maxItems: 8,
      },
      sortBy: { type: 'string', maxLength: MAX_KEY_LENGTH },
      order: { type: 'string', enum: ['asc', 'desc'] },
      topN: { type: 'integer', minimum: 1, maximum: MAX_TOP_N },
    },
    ['data']
  ),
  outputSchema: nativeOutputSchema({
    groups: { type: 'array' },
    groupCount: { type: 'integer' },
    rowCount: { type: 'integer' },
    truncated: { type: 'boolean' },
    columns: { type: 'array', items: { type: 'string' } },
  }),
  execute(args) {
    const table = readTable(args);
    const groupColumns = readStringList(args, 'groupBy', 4);
    const sumColumns = readStringList(args, 'sum', 8);

    for (const column of groupColumns) {
      readColumn(table, column, 'groupBy column', true);
    }

    for (const column of sumColumns) {
      readColumn(table, column, 'sum column', true);
    }

    const order = readEnum(args, 'order', ['asc', 'desc'] as const) ?? 'asc';
    const topN = readInteger(args, 'topN', { min: 1, max: MAX_TOP_N });
    const sortBy = args.sortBy;

    if (sortBy !== undefined && typeof sortBy !== 'string') {
      throw new Error('sortBy must be a string.');
    }

    const groups = new Map<string, SummaryGroup>();

    table.rows.forEach((row, rowIndex) => {
      const key: Record<string, TableCell> = {};

      for (const column of groupColumns) {
        key[column] = row[column] ?? null;
      }

      const keyText = canonicalJson(key);
      let group = groups.get(keyText);

      if (!group) {
        group = { key, count: 0, sums: {}, order: groups.size };
        groups.set(keyText, group);
      }

      group.count += 1;

      for (const column of sumColumns) {
        const value = numericCell(row, column, rowIndex);
        const next = (group.sums[column] ?? 0) + value;

        if (!Number.isFinite(next)) {
          throw new Error(`Sum for column "${column}" overflowed.`);
        }

        group.sums[column] = next;
      }
    });

    const all = Array.from(groups.values());

    if (sortBy !== undefined) {
      const accessor = (group: SummaryGroup): unknown => {
        if (sortBy === 'count') {
          return group.count;
        }

        if (sortBy.startsWith('key.')) {
          const column = sortBy.slice('key.'.length);
          readColumn(table, column, 'sortBy key column', true);

          if (!groupColumns.includes(column)) {
            throw new Error(`sortBy key column "${column}" is not grouped.`);
          }

          return group.key[column] ?? null;
        }

        if (sortBy.startsWith('sum.')) {
          const column = sortBy.slice('sum.'.length);

          if (!sumColumns.includes(column)) {
            throw new Error(`sortBy sum column "${column}" is not being summed.`);
          }

          return group.sums[column] ?? 0;
        }

        if (groupColumns.includes(sortBy)) {
          return group.key[sortBy] ?? null;
        }

        if (sumColumns.includes(sortBy)) {
          return group.sums[sortBy] ?? 0;
        }

        throw new Error(`sortBy "${sortBy}" is not count, a grouped column or a summed column.`);
      };

      // Decorate-sort-undecorate keeps equal values in first-seen order.
      all
        .map((group, index) => ({ group, index, value: accessor(group) }))
        .sort((left, right) => {
          const compared = compareSortValues(left.value, right.value);
          if (compared !== 0) {
            return order === 'desc' ? -compared : compared;
          }
          return left.index - right.index;
        })
        .forEach((entry, index) => {
          all[index] = entry.group;
        });
    }

    const limit = topN ?? MAX_TABLE_GROUPS;
    const returned = all.slice(0, limit);
    const output = {
      groups: returned.map((group) => ({
        key: group.key,
        count: group.count,
        sums: group.sums,
      })),
      groupCount: all.length,
      rowCount: table.rows.length,
      truncated: all.length > returned.length,
      columns: table.columns,
    };

    assertOutputSize(output, 'table_summarize');
    return output;
  },
});

// ---------------------------------------------------------------------------
// T19 dedupe_compare
// ---------------------------------------------------------------------------

function readKeyFields(args: Record<string, unknown>): string[] {
  const raw = args.key;

  if (raw === undefined) {
    return [];
  }

  const fields =
    typeof raw === 'string' ? [raw] : Array.isArray(raw) ? raw : null;

  if (!fields || fields.length === 0 || fields.length > MAX_KEY_FIELDS) {
    throw new Error(`key must be a string or an array of 1-${MAX_KEY_FIELDS} strings.`);
  }

  const seen = new Set<string>();

  return fields.map((field) => {
    if (typeof field !== 'string' || !field.trim()) {
      throw new Error('key fields must be non-empty strings.');
    }

    const key = field.trim();
    assertSafeKey(key, 'key field');

    if (seen.has(key)) {
      throw new Error(`key field "${key}" is duplicated.`);
    }

    seen.add(key);
    return key;
  });
}

function validateCompareList(value: unknown, label: string): unknown[] {
  if (value === undefined) {
    throw new Error(`${label} is required for this mode.`);
  }

  if (!Array.isArray(value)) {
    throw new Error(`${label} must be an array.`);
  }

  if (value.length > MAX_COMPARE_ITEMS) {
    throw new Error(`${label} allows at most ${MAX_COMPARE_ITEMS} items.`);
  }

  validateJsonValue(value, {
    maxDepth: 8,
    maxNodes: 250_000,
    maxString: MAX_TABLE_CELL,
  });

  if (stringifyJson(value).length > MAX_COMPARE_INPUT) {
    throw new Error(`${label} must be at most ${MAX_COMPARE_INPUT} characters of JSON.`);
  }

  return value;
}

function identityOf(item: unknown, keys: string[]): string {
  if (keys.length === 0) {
    return canonicalJson(item);
  }

  if (!isRecord(item)) {
    throw new Error('A key can only be used with object items.');
  }

  const values = keys.map((key) => {
    if (!Object.prototype.hasOwnProperty.call(item, key)) {
      throw new Error(`An item is missing key "${key}".`);
    }

    return item[key];
  });

  return canonicalJson(values);
}

const dedupeCompareTool = nativeHostTool('dedupe_compare', {
  name: 'dedupe_compare',
  description:
    'Remove duplicates from one list or diff two lists. mode "dedupe" keeps the first occurrence of items by key (or the full row when key is omitted) and returns the duplicates it removed. mode "diff" compares left against right as multisets and returns added, removed and unchangedCount. Input is bounded and items are validated JSON values.',
  parameters: objectSchema(
    {
      mode: { type: 'string', enum: ['dedupe', 'diff'] },
      items: { type: 'array', maxItems: MAX_COMPARE_ITEMS },
      left: { type: 'array', maxItems: MAX_COMPARE_ITEMS },
      right: { type: 'array', maxItems: MAX_COMPARE_ITEMS },
      key: {
        anyOf: [
          { type: 'string' },
          { type: 'array', items: { type: 'string' }, maxItems: MAX_KEY_FIELDS },
        ],
      },
    },
    ['mode']
  ),
  outputSchema: nativeOutputSchema({
    mode: { type: 'string' },
    unique: { type: 'array' },
    duplicates: { type: 'array' },
    removedCount: { type: 'integer' },
    inputCount: { type: 'integer' },
    added: { type: 'array' },
    removed: { type: 'array' },
    unchangedCount: { type: 'integer' },
    leftCount: { type: 'integer' },
    rightCount: { type: 'integer' },
  }),
  execute(args) {
    const mode = readEnum(args, 'mode', ['dedupe', 'diff'] as const, {
      required: true,
    })!;
    const keys = readKeyFields(args);

    if (mode === 'dedupe') {
      const items = validateCompareList(args.items, 'items');
      const seen = new Set<string>();
      const unique: unknown[] = [];
      const duplicates: unknown[] = [];

      for (const item of items) {
        const identity = identityOf(item, keys);

        if (seen.has(identity)) {
          duplicates.push(item);
        } else {
          seen.add(identity);
          unique.push(item);
        }
      }

      const output = {
        mode,
        unique,
        duplicates,
        removedCount: duplicates.length,
        inputCount: items.length,
      };

      assertOutputSize(output, 'dedupe_compare');
      return output;
    }

    const left = validateCompareList(args.left, 'left');
    const right = validateCompareList(args.right, 'right');
    const rightCounts = new Map<string, number>();

    for (const item of right) {
      const identity = identityOf(item, keys);
      rightCounts.set(identity, (rightCounts.get(identity) ?? 0) + 1);
    }

    const removed: unknown[] = [];

    for (const item of left) {
      const identity = identityOf(item, keys);
      const remaining = rightCounts.get(identity) ?? 0;

      if (remaining > 0) {
        rightCounts.set(identity, remaining - 1);
      } else {
        removed.push(item);
      }
    }

    const leftCounts = new Map<string, number>();

    for (const item of left) {
      const identity = identityOf(item, keys);
      leftCounts.set(identity, (leftCounts.get(identity) ?? 0) + 1);
    }

    const added: unknown[] = [];

    for (const item of right) {
      const identity = identityOf(item, keys);
      const remaining = leftCounts.get(identity) ?? 0;

      if (remaining > 0) {
        leftCounts.set(identity, remaining - 1);
      } else {
        added.push(item);
      }
    }

    const output = {
      mode,
      added,
      removed,
      unchangedCount: left.length - removed.length,
      leftCount: left.length,
      rightCount: right.length,
    };

    assertOutputSize(output, 'dedupe_compare');
    return output;
  },
});

// ---------------------------------------------------------------------------
// T20 date_time_math
// ---------------------------------------------------------------------------

type WallParts = {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  millisecond: number;
};

const WEEKDAYS = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
];

function pad(value: number, length = 2): string {
  return String(value).padStart(length, '0');
}

function daysInMonth(year: number, month: number): number {
  if (month === 2) {
    const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
    return leap ? 29 : 28;
  }

  return [31, 0, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];
}

/** Builds an epoch from UTC parts without Date.UTC's 0-99 year remapping. */
function utcFromParts(parts: WallParts): number {
  const date = new Date(0);
  date.setUTCFullYear(parts.year, parts.month - 1, parts.day);
  date.setUTCHours(parts.hour, parts.minute, parts.second, parts.millisecond);
  return date.getTime();
}

function utcParts(instant: number): WallParts {
  const date = new Date(instant);

  return {
    year: date.getUTCFullYear(),
    month: date.getUTCMonth() + 1,
    day: date.getUTCDate(),
    hour: date.getUTCHours(),
    minute: date.getUTCMinutes(),
    second: date.getUTCSeconds(),
    millisecond: date.getUTCMilliseconds(),
  };
}

function hasIntl(): boolean {
  return (
    typeof Intl !== 'undefined' && typeof Intl.DateTimeFormat === 'function'
  );
}

function assertTimeZone(timeZone: string): void {
  if (!timeZone) {
    throw new Error('timeZone must not be empty.');
  }

  if (timeZone.length > 64) {
    throw new Error('timeZone must be at most 64 characters.');
  }

  if (!hasIntl()) {
    if (timeZone !== 'UTC') {
      throw new Error(
        'IANA time zones are unavailable in this runtime; only UTC is supported.'
      );
    }

    return;
  }

  try {
    new Intl.DateTimeFormat('en-US', { timeZone });
  } catch {
    throw new Error(`Unknown time zone "${timeZone}".`);
  }
}

function zoneParts(instant: number, timeZone: string): WallParts {
  if (timeZone === 'UTC') {
    return utcParts(instant);
  }

  if (!hasIntl()) {
    throw new Error(
      'IANA time zones are unavailable in this runtime; only UTC is supported.'
    );
  }

  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  const values: Record<string, string> = {};

  for (const part of formatter.formatToParts(new Date(instant))) {
    if (part.type !== 'literal') {
      values[part.type] = part.value;
    }
  }

  return {
    year: Number(values.year),
    month: Number(values.month),
    day: Number(values.day),
    hour: Number(values.hour) % 24,
    minute: Number(values.minute),
    second: Number(values.second),
    millisecond: ((instant % 1000) + 1000) % 1000,
  };
}

/** Exact offset of a zone at an instant, to the second. */
function offsetAt(instant: number, timeZone: string): number {
  if (timeZone === 'UTC') {
    return 0;
  }

  const parts = zoneParts(instant, timeZone);
  const asUtc = utcFromParts({ ...parts, millisecond: 0 });
  const wholeSecond = Math.floor(instant / 1000) * 1000;
  return asUtc - wholeSecond;
}

function sameWall(left: WallParts, right: WallParts): boolean {
  return (
    left.year === right.year &&
    left.month === right.month &&
    left.day === right.day &&
    left.hour === right.hour &&
    left.minute === right.minute &&
    left.second === right.second &&
    left.millisecond === right.millisecond
  );
}

/**
 * Resolves wall-clock parts in a zone. A nonexistent time (DST gap) is an
 * error; an ambiguous time (DST overlap) deterministically resolves to the
 * earlier instant.
 */
function instantFromWall(wall: WallParts, timeZone: string): number {
  const wallAsUtc = utcFromParts(wall);

  if (timeZone === 'UTC') {
    return wallAsUtc;
  }

  const offsets = new Set<number>([
    offsetAt(wallAsUtc - MS_PER_DAY, timeZone),
    offsetAt(wallAsUtc, timeZone),
    offsetAt(wallAsUtc + MS_PER_DAY, timeZone),
  ]);
  const candidates: number[] = [];

  for (const offset of offsets) {
    const instant = wallAsUtc - offset;

    if (sameWall(zoneParts(instant, timeZone), wall)) {
      candidates.push(instant);
    }
  }

  if (candidates.length === 0) {
    throw new Error(
      `The local time ${formatWall(wall)} does not exist in ${timeZone} (daylight-saving gap).`
    );
  }

  return Math.min(...candidates);
}

function formatWall(parts: WallParts): string {
  return `${pad(parts.year, 4)}-${pad(parts.month)}-${pad(parts.day)}T${pad(parts.hour)}:${pad(parts.minute)}:${pad(parts.second)}`;
}

function formatOffset(minutes: number): string {
  if (minutes === 0) {
    return 'Z';
  }

  const sign = minutes < 0 ? '-' : '+';
  const absolute = Math.abs(minutes);
  return `${sign}${pad(Math.floor(absolute / 60))}:${pad(absolute % 60)}`;
}

function formatLocal(parts: WallParts, offsetMinutes: number): string {
  return `${formatWall(parts)}${formatOffset(offsetMinutes)}`;
}

function componentsOf(parts: WallParts): Record<string, unknown> {
  const weekday = new Date(
    utcFromParts({
      year: parts.year,
      month: parts.month,
      day: parts.day,
      hour: 0,
      minute: 0,
      second: 0,
      millisecond: 0,
    })
  ).getUTCDay();

  return {
    year: parts.year,
    month: parts.month,
    day: parts.day,
    hour: parts.hour,
    minute: parts.minute,
    second: parts.second,
    weekday: WEEKDAYS[weekday],
  };
}

function assertEpochRange(instant: number): void {
  if (!Number.isFinite(instant) || instant < MIN_EPOCH || instant > MAX_EPOCH) {
    throw new Error('The date is outside the supported year range (0001-9999).');
  }
}

const ISO_PATTERN =
  /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,9}))?)?)?(?:([Zz])|([+-])(\d{2}):?(\d{2}))?$/;

function parseIsoDate(text: string): { wall: WallParts; offsetMinutes: number | null } {
  const match = ISO_PATTERN.exec(text);

  if (!match) {
    throw new Error('date must be ISO 8601, for example 2026-03-29T12:30:00Z.');
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);

  if (year < 1 || year > 9999) {
    throw new Error('date year must be between 0001 and 9999.');
  }

  if (month < 1 || month > 12) {
    throw new Error('date month must be between 01 and 12.');
  }

  if (day < 1 || day > daysInMonth(year, month)) {
    throw new Error('date day is not valid for that month.');
  }

  const hasTime = match[4] !== undefined;
  const hour = hasTime ? Number(match[4]) : 0;
  const minute = hasTime ? Number(match[5]) : 0;
  const second = hasTime && match[6] !== undefined ? Number(match[6]) : 0;

  if (hour > 23 || minute > 59 || second > 59) {
    throw new Error('date time must be a valid 24-hour time.');
  }

  if (!hasTime && (match[8] !== undefined || match[9] !== undefined)) {
    throw new Error('date needs a time before an offset.');
  }

  let offsetMinutes: number | null = null;

  if (match[8] !== undefined) {
    offsetMinutes = 0;
  } else if (match[9] !== undefined) {
    const offsetHours = Number(match[10]);
    const offsetMins = Number(match[11]);

    if (offsetHours > 14 || offsetMins > 59 || (offsetHours === 14 && offsetMins !== 0)) {
      throw new Error('date offset must be between -14:00 and +14:00.');
    }

    offsetMinutes =
      (match[9] === '-' ? -1 : 1) * (offsetHours * 60 + offsetMins);
  }

  const fraction = match[7] ?? '';
  const millisecond = fraction
    ? Number(`${fraction}00`.slice(0, 3))
    : 0;

  return {
    wall: { year, month, day, hour, minute, second, millisecond },
    offsetMinutes,
  };
}

function readTimeZone(
  args: Record<string, unknown>,
  key: string,
  fallback: string
): string {
  const raw = args[key];

  if (raw === undefined) {
    return fallback;
  }

  if (typeof raw !== 'string') {
    throw new Error(`${key} must be a string.`);
  }

  const zone = raw.trim();
  assertTimeZone(zone);
  return zone;
}

function readInstant(
  args: Record<string, unknown>,
  key: string,
  defaultZone: string,
  required: boolean
): number | undefined {
  const raw = args[key];

  if (raw === undefined) {
    if (required) {
      throw new Error(`Missing required argument: ${key}.`);
    }

    return undefined;
  }

  if (typeof raw === 'number') {
    if (!Number.isInteger(raw)) {
      throw new Error(`${key} epoch milliseconds must be an integer.`);
    }

    assertEpochRange(raw);
    return raw;
  }

  if (typeof raw === 'string') {
    if (raw.length > MAX_DATE_INPUT) {
      throw new Error(`${key} must be at most ${MAX_DATE_INPUT} characters.`);
    }

    const parsed = parseIsoDate(raw.trim());
    const instant =
      parsed.offsetMinutes === null
        ? instantFromWall(parsed.wall, defaultZone)
        : utcFromParts(parsed.wall) - parsed.offsetMinutes * 60_000;

    assertEpochRange(instant);
    return instant;
  }

  throw new Error(`${key} must be an ISO 8601 date string or epoch milliseconds.`);
}

type ParsedDuration = {
  years: number;
  months: number;
  weeks: number;
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
};

const DURATION_KEYS = [
  'years',
  'months',
  'weeks',
  'days',
  'hours',
  'minutes',
  'seconds',
] as const;

function readDuration(args: Record<string, unknown>): ParsedDuration {
  const raw = args.duration;

  if (!isRecord(raw)) {
    throw new Error('duration must be an object for the add operation.');
  }

  for (const key of Object.keys(raw)) {
    if (!(DURATION_KEYS as readonly string[]).includes(key)) {
      throw new Error(`duration.${key} is not supported.`);
    }
  }

  const values = {} as ParsedDuration;

  for (const key of DURATION_KEYS) {
    const value = readInteger(raw, key, { min: -1_000_000, max: 1_000_000 });
    values[key] = value ?? 0;
  }

  if (DURATION_KEYS.every((key) => values[key] === 0)) {
    throw new Error('duration needs at least one non-zero field.');
  }

  return values;
}

function decomposeDuration(milliseconds: number): Record<string, unknown> {
  const absolute = Math.abs(milliseconds);
  const totalSeconds = Math.floor(absolute / 1000);
  const days = Math.floor(totalSeconds / 86_400);
  const hours = Math.floor((totalSeconds % 86_400) / 3_600);
  const minutes = Math.floor((totalSeconds % 3_600) / 60);
  const seconds = totalSeconds % 60;

  return {
    milliseconds: absolute,
    negative: milliseconds < 0,
    days,
    hours,
    minutes,
    seconds,
    iso: `${milliseconds < 0 ? '-' : ''}P${days}DT${hours}H${minutes}M${seconds}S`,
  };
}

const dateTimeMathTool = nativeHostTool('date_time_math', {
  name: 'date_time_math',
  description:
    'Date arithmetic, time zones and durations. operation "add" applies duration {years,months,weeks,days,hours,minutes,seconds} to date; "diff" returns the exact duration between date and date2; "convert" renders date in another IANA zone. fromTimeZone (default timeZone) interprets dates that carry no offset. Calendar units are applied in timeZone (DST-aware); hours/minutes/seconds are exact elapsed time. Ambiguous local times resolve to the earlier instant and nonexistent times are an error.',
  parameters: {
    ...objectSchema(
      {
        operation: { type: 'string', enum: ['add', 'diff', 'convert'] },
        date: { type: ['string', 'number'] },
        date2: { type: ['string', 'number'] },
        timeZone: { type: 'string', maxLength: 64 },
        fromTimeZone: { type: 'string', maxLength: 64 },
        duration: {
          type: 'object',
          properties: {
            years: { type: 'integer', minimum: -1_000_000, maximum: 1_000_000 },
            months: { type: 'integer', minimum: -1_000_000, maximum: 1_000_000 },
            weeks: { type: 'integer', minimum: -1_000_000, maximum: 1_000_000 },
            days: { type: 'integer', minimum: -1_000_000, maximum: 1_000_000 },
            hours: { type: 'integer', minimum: -1_000_000, maximum: 1_000_000 },
            minutes: { type: 'integer', minimum: -1_000_000, maximum: 1_000_000 },
            seconds: { type: 'integer', minimum: -1_000_000, maximum: 1_000_000 },
          },
          additionalProperties: false,
        },
      },
      ['operation', 'date']
    ),
    anyOf: [
      {
        type: 'object',
        properties: { operation: { enum: ['add'] } },
        required: ['operation', 'date', 'duration'],
      },
      {
        type: 'object',
        properties: { operation: { enum: ['diff'] } },
        required: ['operation', 'date', 'date2'],
      },
      {
        type: 'object',
        properties: { operation: { enum: ['convert'] } },
        required: ['operation', 'date'],
      },
    ],
  },
  outputSchema: nativeOutputSchema({
    operation: { type: 'string' },
    epochMs: { type: 'integer' },
    iso: { type: 'string' },
    local: { type: 'string' },
    timeZone: { type: 'string' },
    offsetMinutes: { type: 'integer' },
    components: { type: 'object' },
    duration: { type: 'object' },
    clampedDay: { type: 'boolean' },
  }),
  execute(args) {
    const operation = readEnum(
      args,
      'operation',
      ['add', 'diff', 'convert'] as const,
      { required: true }
    )!;
    const timeZone = readTimeZone(args, 'timeZone', 'UTC');

    if (operation === 'diff') {
      const start = readInstant(args, 'date', timeZone, true)!;
      const end = readInstant(args, 'date2', timeZone, true)!;
      const duration = decomposeDuration(end - start);

      assertOutputSize(duration, 'date_time_math');
      return { operation, duration };
    }

    const fromTimeZone = readTimeZone(args, 'fromTimeZone', timeZone);

    if (operation === 'convert') {
      const instant = readInstant(args, 'date', fromTimeZone, true)!;
      const parts = zoneParts(instant, timeZone);
      const offsetMinutes = Math.round(offsetAt(instant, timeZone) / 60_000);
      const output = {
        operation,
        epochMs: instant,
        iso: new Date(instant).toISOString(),
        local: formatLocal(parts, offsetMinutes),
        timeZone,
        offsetMinutes,
        components: componentsOf(parts),
      };

      assertOutputSize(output, 'date_time_math');
      return output;
    }

    const instant = readInstant(args, 'date', fromTimeZone, true)!;
    const duration = readDuration(args);
    const wall = zoneParts(instant, timeZone);
    let target = wall;
    let clampedDay = false;

    if (duration.years !== 0 || duration.months !== 0) {
      const totalMonths =
        wall.year * 12 + (wall.month - 1) + duration.years * 12 + duration.months;
      const year = Math.floor(totalMonths / 12);
      const month = (totalMonths % 12) + 1;

      if (year < 1 || year > 9999) {
        throw new Error('The result is outside the supported year range (0001-9999).');
      }

      const day = Math.min(wall.day, daysInMonth(year, month));
      clampedDay = day !== wall.day;
      target = { ...wall, year, month, day };
    }

    const calendarDays = duration.weeks * 7 + duration.days;

    if (calendarDays !== 0) {
      const shifted = new Date(utcFromParts(target) + calendarDays * MS_PER_DAY);
      target = {
        year: shifted.getUTCFullYear(),
        month: shifted.getUTCMonth() + 1,
        day: shifted.getUTCDate(),
        hour: target.hour,
        minute: target.minute,
        second: target.second,
        millisecond: target.millisecond,
      };
    }

    let result = instantFromWall(target, timeZone);
    result +=
      ((duration.hours * 60 + duration.minutes) * 60 + duration.seconds) * 1000;
    assertEpochRange(result);

    const parts = zoneParts(result, timeZone);
    const offsetMinutes = Math.round(offsetAt(result, timeZone) / 60_000);
    const output = {
      operation,
      epochMs: result,
      iso: new Date(result).toISOString(),
      local: formatLocal(parts, offsetMinutes),
      timeZone,
      offsetMinutes,
      components: componentsOf(parts),
      clampedDay,
    };

    assertOutputSize(output, 'date_time_math');
    return output;
  },
});

// ---------------------------------------------------------------------------
// Plugin implementation
// ---------------------------------------------------------------------------

const textExtractTool = nativeHostTool('text_extract', {
  name: 'text_extract',
  description:
    'Extract readable text, links and tables from bounded HTML, XML or Markdown. It parses data only: no code, no file or network access.',
  parameters: objectSchema(
    {
      content: { type: 'string' },
      format: { type: 'string', enum: ['auto', 'html', 'xml', 'markdown'] },
      maxChars: { type: 'integer', minimum: 1_000, maximum: 20_000 },
    },
    ['content']
  ),
  outputSchema: nativeOutputSchema({
    format: { type: 'string' },
    text: { type: 'string' },
    truncated: { type: 'boolean' },
    links: { type: 'array', items: { type: 'string' } },
    tables: {
      type: 'array',
      items: { type: 'array', items: { type: 'array', items: { type: 'string' } } },
    },
  }),
  execute(args) {
    const content = readString(args, 'content', { required: true, maxLength: 50_000 })!;
    const format =
      readEnum(args, 'format', ['auto', 'html', 'xml', 'markdown'] as const, {
        defaultValue: 'auto',
      }) ?? 'auto';
    const maxChars = readNumber(args, 'maxChars', { min: 1_000, max: 20_000 }) ?? 10_000;
    return extractText(content, format, maxChars);
  },
});

const hashEncodeTool = nativeHostTool('hash_encode', {
  name: 'hash_encode',
  description:
    'Hash text with SHA-256/SHA-512, compute an HMAC, generate a UUID, or encode/decode base64. Standard libraries only; the key is never echoed.',
  parameters: objectSchema({
    action: {
      type: 'string',
      enum: ['hash', 'hmac', 'uuid', 'base64_encode', 'base64_decode'],
    },
    value: { type: 'string' },
    key: { type: 'string' },
    algorithm: { type: 'string', enum: ['sha256', 'sha512'] },
  }),
  outputSchema: nativeOutputSchema({
    action: { type: 'string' },
    algorithm: { type: 'string' },
    result: { type: 'string' },
  }),
  async execute(args) {
    const action =
      readEnum(
        args,
        'action',
        ['hash', 'hmac', 'uuid', 'base64_encode', 'base64_decode'] as const,
        { defaultValue: 'hash' }
      ) ?? 'hash';
    const algorithm =
      readEnum(args, 'algorithm', ['sha256', 'sha512'] as const, {
        defaultValue: 'sha256',
      }) ?? 'sha256';
    const value = readString(args, 'value', { maxLength: 10_000 });
    const key = readString(args, 'key', { maxLength: 512 });
    const result = await hashEncode({ action, value, key, algorithm });

    return { action, algorithm, result };
  },
});

const calculateTool = nativeHostTool('calculate', {
  name: 'calculate',
  description:
    'Evaluate a bounded arithmetic expression (numbers, + - * / % ^, parentheses, pi/e, sqrt/abs/round/floor/ceil/min/max). A hand-written parser, never eval or Function.',
  parameters: objectSchema({ expression: { type: 'string' } }, ['expression']),
  outputSchema: nativeOutputSchema({
    expression: { type: 'string' },
    value: { type: 'number' },
  }),
  execute(args) {
    const expression = readString(args, 'expression', { required: true, maxLength: 500 })!;
    return { expression, value: calculate(expression) };
  },
});

export const dataToolkitImplementation: PluginImplementation = {
  hooks: {
    onStart() {
      console.log('[plugin:orbit.builtin.data-toolkit] data toolkit started');
    },
    onStop() {
      console.log('[plugin:orbit.builtin.data-toolkit] data toolkit stopped');
    },
    onError() {
      console.warn('[plugin:orbit.builtin.data-toolkit] data toolkit reported an error');
    },
  },
  async activate(sdk) {
    await registerPluginTools(sdk, [
      jsonTransformTool,
      tableSummarizeTool,
      dedupeCompareTool,
      dateTimeMathTool,
      textExtractTool,
      hashEncodeTool,
      calculateTool,
    ]);
  },
};

export const DATA_TOOLKIT_TOOL_NAMES = [
  'json_transform',
  'table_summarize',
  'dedupe_compare',
  'date_time_math',
  'text_extract',
  'hash_encode',
  'calculate',
] as const;
