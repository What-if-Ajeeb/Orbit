import type { JsonSchema } from '@/engine/ai/types';
import type { CapabilityPlanCall } from '@/engine/agent-runtime/types';

/** Tool names this session is allowed to call. */
export type ValidToolNames = ReadonlySet<string> | readonly string[];

function isValidToolName(name: unknown): name is string {
  return typeof name === 'string' && name.trim().length > 0 && /^[a-zA-Z0-9_.-]+$/.test(name);
}

function hasValidToolName(validToolNames: ValidToolNames, name: string): boolean {
  if (Array.isArray(validToolNames)) {
    return (validToolNames as readonly string[]).includes(name);
  }
  return (validToolNames as ReadonlySet<string>).has(name);
}

function validNameList(validToolNames: ValidToolNames): readonly string[] {
  return Array.isArray(validToolNames)
    ? (validToolNames as readonly string[])
    : Array.from(validToolNames as ReadonlySet<string>);
}

function normalizeToolName(name: string): string {
  return name.toLowerCase().replace(/[-\s]+/g, '_');
}

function camelToSnake(name: string): string {
  return name.replace(/(?<!^)(?=[A-Z])/g, '_').toLowerCase();
}

function stripToolSuffix(name: string): string | null {
  const lower = name.toLowerCase();

  for (const suffix of ['_tool', '-tool', 'tool']) {
    if (lower.endsWith(suffix) && name.length > suffix.length) {
      return name.slice(0, -suffix.length).replace(/[_-]+$/, '');
    }
  }

  return null;
}

/**
 * Repair a mismatched tool name — case, separators, CamelCase, a repeated
 * `_tool` suffix — before giving up. Only spellings of the SAME name resolve:
 * a merely similar name is never repaired, because it can name a different or
 * opposite operation. Callers surface a "Did you mean" hint instead.
 *
 * Ported from Hermes `repair_tool_call()`; a weak local model emitting
 * `Create_Task` or `calendar-create` used to fail the whole round.
 */
export function repairToolName(name: unknown, validToolNames: ValidToolNames): string | null {
  if (typeof name !== 'string') return null;

  let cleaned = name.trim();

  // Some providers leak XML attribute fragments into the name. Tool names never
  // start or end with these characters, so strip them at the edges first, then
  // trim at the first unambiguous inner separator. Never split on whitespace,
  // because a legitimate "write file" must still normalize to `write_file`.
  cleaned = cleaned.replace(/^[<"']+/, '').replace(/[>"']+$/, '');

  for (const separator of ['"', "'", '<', '>']) {
    const index = cleaned.indexOf(separator);
    if (index > 0) cleaned = cleaned.slice(0, index);
  }

  cleaned = cleaned.trim();
  if (!cleaned) return null;
  if (hasValidToolName(validToolNames, cleaned)) return cleaned;

  const candidates = new Set<string>([
    cleaned.toLowerCase(),
    normalizeToolName(cleaned),
    camelToSnake(cleaned),
  ]);

  // Strip a trailing tool suffix twice so `TodoTool_tool` reduces completely.
  for (let pass = 0; pass < 2; pass += 1) {
    const extra = new Set<string>();

    for (const candidate of candidates) {
      const stripped = stripToolSuffix(candidate);
      if (stripped) {
        extra.add(stripped);
        extra.add(normalizeToolName(stripped));
        extra.add(camelToSnake(stripped));
      }
    }

    if (extra.size === 0) break;
    for (const value of extra) candidates.add(value);
  }

  for (const candidate of candidates) {
    if (candidate && hasValidToolName(validToolNames, candidate)) return candidate;
  }

  return null;
}

function editDistanceWithin(a: string, b: string, limit: number): number {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > limit) return limit + 1;

  let previous = Array.from({ length: b.length + 1 }, (_, index) => index);

  for (let row = 1; row <= a.length; row += 1) {
    const current = [row];
    let rowMinimum = row;

    for (let column = 1; column <= b.length; column += 1) {
      const cost = a[row - 1] === b[column - 1] ? 0 : 1;
      const value = Math.min(previous[column] + 1, current[column - 1] + 1, previous[column - 1] + cost);
      current.push(value);
      if (value < rowMinimum) rowMinimum = value;
    }

    if (rowMinimum > limit) return limit + 1;
    previous = current;
  }

  return previous[b.length];
}

/**
 * Closest enabled tool name, for the error message only — never executed on
 * the model's behalf.
 */
export function suggestToolName(name: unknown, validToolNames: ValidToolNames): string | null {
  if (typeof name !== 'string' || !name.trim()) return null;

  const target = normalizeToolName(name.trim());
  const maxDistance = target.length >= 12 ? 3 : 2;
  let best: string | null = null;
  let bestDistance = maxDistance + 1;

  for (const candidate of validNameList(validToolNames)) {
    const distance = editDistanceWithin(target, normalizeToolName(candidate), maxDistance);

    if (distance < bestDistance) {
      bestDistance = distance;
      best = candidate;
      if (distance === 0) break;
    }
  }

  return bestDistance <= maxDistance ? best : null;
}


export type ToolCallValidation =
  | { ok: true; call: CapabilityPlanCall }
  | { ok: false; call: CapabilityPlanCall; error: string; errorCode: 'TOOL_VALIDATION_FAILED' };

/** Validate shape + known tool + args object. Does not execute anything. */
export function validateToolCall(
  call: CapabilityPlanCall,
  validToolNames: ValidToolNames
): ToolCallValidation {
  const toolName = call?.toolName;

  if (!isValidToolName(toolName)) {
    return { ok: false, call, error: 'Invalid tool name.', errorCode: 'TOOL_VALIDATION_FAILED' };
  }

  if (!hasValidToolName(validToolNames, toolName)) {
    return {
      ok: false,
      call,
      error: `Invalid tool: ${toolName}. It is not enabled for this session.`,
      errorCode: 'TOOL_VALIDATION_FAILED',
    };
  }

  const args = call.args ?? {};

  if (typeof args !== 'object' || args === null || Array.isArray(args)) {
    return {
      ok: false,
      call: { toolName, args: {} },
      error: 'Tool arguments must be an object.',
      errorCode: 'TOOL_VALIDATION_FAILED',
    };
  }

  return { ok: true, call: { toolName, args } };
}

/** Keep first occurrence; drop duplicate toolName+args. */
export function dedupeToolCalls(calls: CapabilityPlanCall[]): CapabilityPlanCall[] {
  const seen = new Set<string>();
  const out: CapabilityPlanCall[] = [];

  for (const call of calls) {
    const key = `${call.toolName}::${JSON.stringify(call.args ?? {})}`;

    if (seen.has(key)) continue;

    seen.add(key);
    out.push(call);
  }

  return out;
}

export const MAX_DELEGATE_TASK_CALLS = 8;

/** Cap delegation like Hermes `_cap_delegate_task_calls`. */
export function capDelegateTaskCalls(calls: CapabilityPlanCall[]): CapabilityPlanCall[] {
  let count = 0;

  return calls.filter((call) => {
    if (call.toolName !== 'delegate_task') return true;

    count += 1;
    return count <= MAX_DELEGATE_TASK_CALLS;
  });
}

/**
 * Conservative argument check: required keys and simple primitive types only.
 * Unknown/complex schema features are ignored rather than false-rejected.
 */
export function validateToolArguments(
  args: Record<string, unknown>,
  schema?: JsonSchema
): string | null {
  if (!schema) return null;

  for (const key of schema.required ?? []) {
    if (!(key in args)) return `Missing required argument: ${key}.`;
  }

  for (const [key, value] of Object.entries(args)) {
    const property = schema.properties[key];

    if (!property || typeof property !== 'object' || Array.isArray(property)) continue;

    const expected = (property as { type?: unknown }).type;
    if (typeof expected !== 'string') continue;

    if (expected === 'integer' && !Number.isInteger(value)) {
      return `Argument ${key} must be an integer.`;
    }
    if (expected === 'number' && (typeof value !== 'number' || !Number.isFinite(value))) {
      return `Argument ${key} must be a number.`;
    }
    if (expected === 'string' && typeof value !== 'string') {
      return `Argument ${key} must be a string.`;
    }
    if (expected === 'boolean' && typeof value !== 'boolean') {
      return `Argument ${key} must be a boolean.`;
    }
    if (
      expected === 'object' &&
      (typeof value !== 'object' || value === null || Array.isArray(value))
    ) {
      return `Argument ${key} must be an object.`;
    }
    if (expected === 'array' && !Array.isArray(value)) {
      return `Argument ${key} must be an array.`;
    }
  }

  return null;
}

export type PreparedToolCall = {
  call: CapabilityPlanCall;
  /** Set when the model's spelling was repaired to reach an enabled tool. */
  repairedFrom?: string;
  /** Present when the call must not execute but still needs a paired result. */
  skipped?: {
    error: string;
    errorCode: 'TOOL_VALIDATION_FAILED' | 'DUPLICATE_TOOL_CALL' | 'TOOL_CALL_CAP';
  };
};

/**
 * Validate, dedupe, and cap one model tool round. Every emitted call keeps its
 * position so the caller can append a paired tool result even when skipped.
 */
export function prepareToolRound(
  calls: CapabilityPlanCall[],
  validToolNames: ValidToolNames,
  schemas?: ReadonlyMap<string, JsonSchema>
): PreparedToolCall[] {
  const seen = new Set<string>();
  let delegateCalls = 0;

  return calls.map((call) => {
    const rawName = call?.toolName;
    const toolName = repairToolName(rawName, validToolNames);
    let repairedFrom: string | undefined;

    if (!toolName) {
      if (!isValidToolName(rawName)) {
        return {
          call,
          skipped: {
            error: 'Invalid tool name.',
            errorCode: 'TOOL_VALIDATION_FAILED' as const,
          },
        };
      }

      const suggestion = suggestToolName(rawName, validToolNames);

      return {
        call,
        skipped: {
          error: suggestion
            ? `Invalid tool: ${rawName}. It is not enabled for this session. Did you mean ${suggestion}?`
            : `Invalid tool: ${rawName}. It is not enabled for this session.`,
          errorCode: 'TOOL_VALIDATION_FAILED' as const,
        },
      };
    }

    if (toolName !== rawName) {
      repairedFrom = String(rawName);
    }

    const args = call.args ?? {};

    if (typeof args !== 'object' || args === null || Array.isArray(args)) {
      return {
        call: { toolName, args: {} },
        skipped: { error: 'Tool arguments must be an object.', errorCode: 'TOOL_VALIDATION_FAILED' as const },
      };
    }

    const schemaError = validateToolArguments(args, schemas?.get(toolName));

    if (schemaError) {
      return {
        call: { toolName, args },
        skipped: { error: schemaError, errorCode: 'TOOL_VALIDATION_FAILED' as const },
      };
    }

    const key = `${toolName}::${JSON.stringify(args)}`;

    if (seen.has(key)) {
      return {
        call,
        skipped: { error: 'Duplicate tool call skipped.', errorCode: 'DUPLICATE_TOOL_CALL' as const },
      };
    }

    seen.add(key);

    if (toolName === 'delegate_task') {
      delegateCalls += 1;

      if (delegateCalls > MAX_DELEGATE_TASK_CALLS) {
        return {
          call,
          skipped: {
            error: `At most ${MAX_DELEGATE_TASK_CALLS} delegate_task calls are allowed per round.`,
            errorCode: 'TOOL_CALL_CAP' as const,
          },
        };
      }
    }

    return repairedFrom
      ? { call: { toolName, args }, repairedFrom }
      : { call: { toolName, args } };
  });
}

/** Mixed batch: keep every emitted call for result pairing; return invalid subset. */
export function splitMixedInvalidBatch(
  calls: CapabilityPlanCall[],
  validToolNames: ValidToolNames
): { valid: CapabilityPlanCall[]; invalid: CapabilityPlanCall[] } {
  const valid: CapabilityPlanCall[] = [];
  const invalid: CapabilityPlanCall[] = [];

  for (const call of calls) {
    if (isValidToolName(call.toolName) && hasValidToolName(validToolNames, call.toolName)) {
      valid.push(call);
    } else {
      invalid.push(call);
    }
  }

  return { valid, invalid };
}
