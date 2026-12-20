export type PatchEdit = { old: string; new: string };

export type PatchResult = {
  next: string;
  diff: string;
  editsApplied: number;
};

const MAX_EDITS = 20;
const MAX_EDIT_CHARS = 20_000;
const MAX_TEXT_CHARS = 200_000;

function occurrences(haystack: string, needle: string): number {
  let count = 0;
  let index = haystack.indexOf(needle);

  while (index >= 0) {
    count += 1;
    index = haystack.indexOf(needle, index + needle.length);
  }

  return count;
}

/** Line preview with common prefix/suffix and a bounded changed block. */
export function patchPreview(before: string, after: string, maxLines = 40): string {
  if (before === after) return 'No changes.';

  const oldLines = before.split('\n');
  const newLines = after.split('\n');
  let prefix = 0;

  while (
    prefix < oldLines.length &&
    prefix < newLines.length &&
    oldLines[prefix] === newLines[prefix]
  ) {
    prefix += 1;
  }

  let suffix = 0;
  while (
    suffix < oldLines.length - prefix &&
    suffix < newLines.length - prefix &&
    oldLines[oldLines.length - 1 - suffix] === newLines[newLines.length - 1 - suffix]
  ) {
    suffix += 1;
  }

  const removed = oldLines.slice(prefix, oldLines.length - suffix);
  const added = newLines.slice(prefix, newLines.length - suffix);
  const lines = [
    `@@ -${prefix + 1},${removed.length} +${prefix + 1},${added.length} @@`,
    ...removed.slice(0, maxLines).map((line) => `-${line}`),
    ...added.slice(0, maxLines).map((line) => `+${line}`),
  ];

  if (removed.length + added.length > maxLines) {
    lines.push(`... ${removed.length + added.length - maxLines} more changed lines`);
  }

  return lines.join('\n');
}

/** Every `old` must occur exactly once, so a patch can never edit the wrong text. */
export function applyPatch(original: string, edits: readonly PatchEdit[]): PatchResult {
  if (original.length > MAX_TEXT_CHARS) {
    throw new Error('The file is too large to patch.');
  }
  if (edits.length === 0 || edits.length > MAX_EDITS) {
    throw new Error(`edits must contain 1-${MAX_EDITS} entries.`);
  }

  let next = original;

  edits.forEach((edit, index) => {
    if (!edit.old) {
      throw new Error(`edits[${index}].old must not be empty.`);
    }
    if (edit.old.length > MAX_EDIT_CHARS || edit.new.length > MAX_EDIT_CHARS) {
      throw new Error(`edits[${index}] is too large.`);
    }

    const count = occurrences(next, edit.old);
    if (count !== 1) {
      throw new Error(
        `edits[${index}].old occurs ${count} times; it must occur exactly once.`
      );
    }

    next = next.replace(edit.old, edit.new);
  });

  return { next, diff: patchPreview(original, next), editsApplied: edits.length };
}
