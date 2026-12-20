import type { JsonSchema } from '@/engine/ai/types';

const MAX_DEPTH = 8;
const MAX_PROPERTIES = 100;

function typeMatches(value: unknown, expected: string): boolean {
  if (expected === 'integer') return typeof value === 'number' && Number.isInteger(value);
  if (expected === 'number') return typeof value === 'number' && Number.isFinite(value);
  if (expected === 'object')
    return typeof value === 'object' && value !== null && !Array.isArray(value);
  if (expected === 'array') return Array.isArray(value);
  if (expected === 'null') return value === null;
  return typeof value === expected;
}

/**
 * Bounded JSON-schema check shared by the controller and the raw registry.
 * Supports required, type, enum, additionalProperties, nested objects/arrays,
 * string length and numeric bounds. Unknown keywords are ignored.
 */
export function validateToolArguments(
  args: Record<string, unknown>,
  schema?: JsonSchema,
  depth = 0
): string | null {
  if (!schema) return null;
  if (depth > MAX_DEPTH) return 'Arguments are nested too deeply.';

  const properties = schema.properties ?? {};

  if (Object.keys(properties).length > MAX_PROPERTIES) {
    return 'Tool schema declares too many properties.';
  }

  for (const key of schema.required ?? []) {
    if (!(key in args)) return `Missing required argument: ${key}.`;
  }

  if (schema.additionalProperties === false) {
    for (const key of Object.keys(args)) {
      if (!(key in properties)) return `Unexpected argument: ${key}.`;
    }
  }

  for (const [key, value] of Object.entries(args)) {
    const raw = properties[key];

    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
    const property = raw as Record<string, unknown>;
    const expected = property.type;

    if (typeof expected === 'string' && !typeMatches(value, expected)) {
      return `Argument ${key} must be ${expected === 'integer' ? 'an integer' : `a ${expected}`}.`;
    }

    if (Array.isArray(property.enum) && !property.enum.some((entry) => entry === value)) {
      return `Argument ${key} must be one of: ${property.enum.join(', ')}.`;
    }

    if (typeof value === 'string') {
      if (typeof property.minLength === 'number' && value.length < property.minLength) {
        return `Argument ${key} is too short.`;
      }
      if (typeof property.maxLength === 'number' && value.length > property.maxLength) {
        return `Argument ${key} is too long.`;
      }
    }

    if (typeof value === 'number') {
      if (typeof property.minimum === 'number' && value < property.minimum) {
        return `Argument ${key} must be at least ${property.minimum}.`;
      }
      if (typeof property.maximum === 'number' && value > property.maximum) {
        return `Argument ${key} must be at most ${property.maximum}.`;
      }
    }

    if (typeMatches(value, 'object')) {
      const nested = validateToolArguments(
        value as Record<string, unknown>,
        property as JsonSchema,
        depth + 1
      );
      if (nested) return `${key}: ${nested}`;
    }

    if (Array.isArray(value) && property.items && typeof property.items === 'object') {
      for (const [index, entry] of value.entries()) {
        if (typeof entry === 'object' && entry !== null && !Array.isArray(entry)) {
          const nested = validateToolArguments(
            entry as Record<string, unknown>,
            property.items as JsonSchema,
            depth + 1
          );
          if (nested) return `${key}[${index}]: ${nested}`;
        }
      }
    }
  }

  return null;
}
