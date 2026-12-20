import type { SkillToolStep } from './manifest';

export function valueAtPath(input: Record<string, unknown>, path: string): unknown {
  let current: unknown = input;

  for (const part of path.split('.')) {
    if (!current || typeof current !== 'object') return undefined;
    current = (current as Record<string, unknown>)[part];
  }

  return current;
}

/**
 * Builds one step's arguments. `map` paths resolve from the capability input
 * first, then from previous results as `steps.<index>.result.<field>`.
 */
export function stepArguments(
  step: SkillToolStep,
  input: Record<string, unknown>,
  stepResults: readonly Record<string, unknown>[] = []
): Record<string, unknown> {
  const args: Record<string, unknown> = { ...(step.args ?? {}) };
  const scope = { steps: stepResults };

  for (const [argName, inputPath] of Object.entries(step.map ?? {})) {
    const value = valueAtPath(input, inputPath) ?? valueAtPath(scope, inputPath);

    if (value !== undefined) {
      args[argName] = value;
    }
  }

  return args;
}
