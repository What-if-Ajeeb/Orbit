/**
 * UTF-8 byte length of a string, counting code points so astral characters
 * (emoji, surrogate pairs) count as four bytes. Shared by storage quotas, local
 * file limits and iCalendar line folding; Hermes has no TextEncoder everywhere.
 */
export function utf8ByteLength(value: string): number {
  let bytes = 0;

  for (const character of value) {
    const code = character.codePointAt(0) ?? 0;
    bytes += code <= 0x7f ? 1 : code <= 0x7ff ? 2 : code <= 0xffff ? 3 : 4;
  }

  return bytes;
}
