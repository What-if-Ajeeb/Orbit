import { describe, expect, it, vi } from 'vitest';

import { darkColors, lightColors } from './theme';

vi.mock('react-native', () => ({
  Platform: {
    OS: 'ios',
    select: (options: Record<string, unknown>) => options.ios,
  },
}));

/**
 * WCAG contrast guard for the token pairs the app renders as text or as
 * meaningful graphics. Translucent tokens are composited over the surface they
 * actually sit on before measuring.
 *
 * Known non-AA cases in shared components (documented, not asserted):
 * - light `warning` on `warningSoft` = 4.34 (StatusPill label, 12px)
 * - light `accent` on `surfaceAlt` = 4.35 (not used by the Tasks UI)
 */

type Rgb = [number, number, number];

function parse(value: string): { rgb: Rgb; alpha: number } {
  if (value.startsWith('#')) {
    const hex = value.slice(1);
    return {
      rgb: [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb,
      alpha: 1,
    };
  }

  const match = value.match(/rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?\)/);

  if (!match) {
    throw new Error(`Unsupported color: ${value}`);
  }

  return {
    rgb: [Number(match[1]), Number(match[2]), Number(match[3])],
    alpha: match[4] === undefined ? 1 : Number(match[4]),
  };
}

function composite(color: string, base: string): Rgb {
  const top = parse(color);
  const under = parse(base).rgb;

  return top.rgb.map((channel, index) =>
    Math.round(channel * top.alpha + under[index] * (1 - top.alpha))
  ) as Rgb;
}

function luminance([r, g, b]: Rgb): number {
  const [rl, gl, bl] = [r, g, b].map((channel) => {
    const value = channel / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });

  return 0.2126 * rl + 0.7152 * gl + 0.0722 * bl;
}

/** foreground over background (both may be translucent over `base`). */
export function contrastRatio(foreground: string, background: string, base: string): number {
  const bg = composite(background, base);
  const fg = composite(foreground, `rgb(${bg.join(',')})`);
  const [high, low] = [luminance(fg), luminance(bg)].sort((a, b) => b - a);

  return (high + 0.05) / (low + 0.05);
}

type Pair = {
  fg: keyof typeof darkColors;
  bg: keyof typeof darkColors;
  base: keyof typeof darkColors;
  min: number;
  label: string;
};

const TEXT_PAIRS: Pair[] = [
  { fg: 'text', bg: 'background', base: 'background', min: 4.5, label: 'body on page' },
  { fg: 'text', bg: 'surface', base: 'background', min: 4.5, label: 'body on card' },
  { fg: 'textMuted', bg: 'background', base: 'background', min: 4.5, label: 'muted on page' },
  { fg: 'textMuted', bg: 'surface', base: 'background', min: 4.5, label: 'muted on card' },
  { fg: 'text', bg: 'accentSoft', base: 'background', min: 4.5, label: 'selected row text' },
  { fg: 'danger', bg: 'dangerSoft', base: 'surface', min: 4.5, label: 'error text' },
  { fg: 'onInverse', bg: 'inverse', base: 'background', min: 4.5, label: 'primary button' },
  { fg: 'accent', bg: 'background', base: 'background', min: 4.5, label: 'accent action text' },
  { fg: 'warning', bg: 'background', base: 'background', min: 4.5, label: 'status text' },
  { fg: 'success', bg: 'background', base: 'background', min: 4.5, label: 'status text' },
  { fg: 'danger', bg: 'background', base: 'background', min: 4.5, label: 'status text' },
  { fg: 'blue', bg: 'surface', base: 'background', min: 4.5, label: 'status text' },
];

const GRAPHIC_PAIRS: Pair[] = [
  { fg: 'accent', bg: 'background', base: 'background', min: 3, label: 'tab underline' },
  { fg: 'onInverse', bg: 'accent', base: 'background', min: 3, label: 'bell badge' },
  { fg: 'success', bg: 'successSoft', base: 'surface', min: 3, label: 'success icon' },
  { fg: 'warning', bg: 'warningSoft', base: 'surface', min: 3, label: 'warning icon' },
];

describe.each([
  ['dark', darkColors],
  ['light', lightColors],
] as const)('%s theme contrast', (_name, colors) => {
  it.each(TEXT_PAIRS)('$label meets WCAG AA', ({ fg, bg, base, min }) => {
    const ratio = contrastRatio(colors[fg], colors[bg], colors[base]);

    expect(ratio).toBeGreaterThanOrEqual(min);
  });

  it.each(GRAPHIC_PAIRS)('$label meets WCAG 1.4.11 (graphics)', ({ fg, bg, base, min }) => {
    const ratio = contrastRatio(colors[fg], colors[bg], colors[base]);

    expect(ratio).toBeGreaterThanOrEqual(min);
  });
});
