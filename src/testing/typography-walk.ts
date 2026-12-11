/**
 * Test helper: walk a rendered tree and report every Text/TextInput that has
 * no explicit fontFamily. Used by the Home and Tasks render tests so a raw
 * react-native Text cannot silently fall back to the phone's system font.
 */

type RenderedNode =
  | string
  | number
  | null
  | undefined
  | {
      type: string;
      props?: Record<string, unknown>;
      children?: RenderedNode[] | null;
    }
  | RenderedNode[];

export function flattenStyle(style: unknown): Record<string, unknown> {
  if (typeof style === 'function') {
    return flattenStyle((style as (state: { pressed: boolean }) => unknown)({ pressed: false }));
  }

  if (Array.isArray(style)) {
    return style.reduce<Record<string, unknown>>(
      (accumulator, entry) => ({ ...accumulator, ...flattenStyle(entry) }),
      {}
    );
  }

  return style && typeof style === 'object' ? (style as Record<string, unknown>) : {};
}

/** Human-readable list of offenders; empty means every text has a family. */
export function findTextWithoutFontFamily(tree: unknown): string[] {
  const offenders: string[] = [];

  const walk = (node: RenderedNode): void => {
    if (!node) {
      return;
    }

    if (Array.isArray(node)) {
      node.forEach(walk);
      return;
    }

    if (typeof node !== 'object') {
      return;
    }

    if (node.type === 'Text' || node.type === 'TextInput') {
      const style = flattenStyle(node.props?.style);

      if (!style.fontFamily) {
        offenders.push(`${node.type}: ${JSON.stringify(node.children)}`);
      }
    }

    (node.children ?? []).forEach(walk);
  };

  walk(tree as RenderedNode);

  return offenders;
}
