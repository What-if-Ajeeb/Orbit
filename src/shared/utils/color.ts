/**
 * Returns a token color with an alpha channel, without introducing a new color.
 * Non-hex tokens (e.g. rgba strings) are returned unchanged.
 */
export function withAlpha(color: string, alpha: number): string {
  if (color.startsWith('#') && color.length === 7) {
    const channel = Math.round(alpha * 255)
      .toString(16)
      .padStart(2, '0');
    return `${color}${channel}`;
  }

  return color;
}
