export const HARD_LIMIT: number;
export const DEFAULT_ROOT: string;
export const DEFAULT_BASELINE: string;

export function evaluateFileSizes(
  files: Record<string, number>,
  baseline: Record<string, number>
): { failures: string[]; notes: string[]; ok: boolean };

export function checkDirectorySizes(options: {
  root: string;
  baseline: Record<string, number>;
}): {
  failures: string[];
  notes: string[];
  ok: boolean;
  files: Record<string, number>;
};
