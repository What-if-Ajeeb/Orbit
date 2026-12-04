import type { JsonSchema } from '../ai/types';
import type { CapabilityPlanCall } from '../agent-runtime/types';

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
    const toolName = call?.toolName;

    if (!isValidToolName(toolName) || !hasValidToolName(validToolNames, toolName)) {
      return {
        call,
        skipped: {
          error: isValidToolName(toolName)
            ? `Invalid tool: ${toolName}. It is not enabled for this session.`
            : 'Invalid tool name.',
          errorCode: 'TOOL_VALIDATION_FAILED' as const,
        },
      };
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

    return { call: { toolName, args } };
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
