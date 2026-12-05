// Opt-in Glimmer AST transform that lowers plain string-href `<Link @href="..." ...attrs>...</Link>` invocations
// directly to `<a href="..." data-inertia-link ...attrs>...</a>` when `Link` is imported from `inertia-ember`.
// Eliminates per-link Glimmer component frames across SSR, hydration, and client-side visits while delegating clicks
// through the shared document click listener.

const INERTIA_LINK_IMPORT = /import\s+(?!type\b)\{([^}]*)\}\s*from\s*['"]inertia-ember['"]/g;
const SAFE_STATIC_HREF = /^(?:$|\/(?!\/)|https?:\/\/|[?#])/i;

/**
 * Finds local identifier names bound to `Link` from `'inertia-ember'` in a module source.
 * Returns an empty set if `Link` is not imported from `'inertia-ember'` or if a local declaration shadows it.
 */
export function findInertiaLinkNames(code: string): Set<string> {
  const names = new Set<string>();

  for (const match of code.matchAll(INERTIA_LINK_IMPORT)) {
    for (const raw of match[1]!.split(',')) {
      const trimmed = raw.trim();
      if (!trimmed || /^type\s+/.test(trimmed)) continue;

      const alias = /^Link\s+as\s+([A-Za-z_$][\w$]*)$/.exec(trimmed);
      const local = alias ? alias[1]! : trimmed === 'Link' ? 'Link' : null;

      if (!local) continue;

      // Bail out conservatively if a local declaration shadows the imported name.
      const shadow = new RegExp(`\\b(?:class|function|const|let|var)\\s+${local}\\b`);
      if (!shadow.test(code)) {
        names.add(local);
      }
    }
  }

  return names;
}

interface GlimmerAttr {
  type: 'AttrNode';
  name: string;
  value: { type: string; chars?: string };
}

interface GlimmerElementNode {
  type: 'ElementNode';
  tag: string;
  attributes: GlimmerAttr[];
  modifiers: unknown[];
  children: Array<{ type: string; tag?: string }>;
}

interface GlimmerBlockNode {
  blockParams?: string[];
}

interface GlimmerEnv {
  syntax: {
    builders: {
      attr(name: string, value: unknown): GlimmerAttr;
      text(chars: string): { type: 'TextNode'; chars: string };
    };
  };
}

/**
 * Returns a Glimmer AST plugin that rewrites eligible `<Link @href="...">...</Link>` elements to
 * `<a href="..." data-inertia-link>...</a>` and invokes `onInlined()` whenever at least one link is lowered.
 */
export function createInlinePlainLinksTransform(linkNames: Set<string>, onInlined: () => void) {
  return (env: GlimmerEnv) => {
    const b = env.syntax.builders;
    const shadowedDepth = new Map<string, number>();

    const isShadowed = (name: string): boolean => (shadowedDepth.get(name) ?? 0) > 0;

    return {
      name: 'inertia-ember:inline-plain-links',
      visitor: {
        Block: {
          enter(node: GlimmerBlockNode) {
            for (const param of node.blockParams ?? []) {
              if (linkNames.has(param)) {
                shadowedDepth.set(param, (shadowedDepth.get(param) ?? 0) + 1);
              }
            }
          },
          exit(node: GlimmerBlockNode) {
            for (const param of node.blockParams ?? []) {
              if (linkNames.has(param)) {
                shadowedDepth.set(param, Math.max(0, (shadowedDepth.get(param) ?? 1) - 1));
              }
            }
          },
        },
        ElementNode(node: GlimmerElementNode) {
          if (!linkNames.has(node.tag) || isShadowed(node.tag)) {
            return;
          }

          if (node.modifiers.length > 0) {
            return;
          }

          // Named blocks (`<:foo>`) are not plain default-yield anchors.
          if (node.children.some((child) => child.type === 'ElementNode' && child.tag?.startsWith(':'))) {
            return;
          }

          let hrefAttr: GlimmerAttr | null = null;
          let hasDelegatedAttr = false;

          for (const attr of node.attributes) {
            if (attr.name === '@href') {
              hrefAttr = attr;
            } else if (attr.name === 'href' || attr.name.startsWith('@')) {
              // Any other `@` arg (`@method`, `@data`, `@as`, `@replace`, `@prefetch`, callbacks, etc.) or explicit
              // HTML `href` attribute falls back to the runtime `<Link>` component.
              return;
            } else if (attr.name === 'data-inertia-link') {
              hasDelegatedAttr = true;
            }
          }

          if (!hrefAttr) {
            return;
          }

          // Only lower string-guaranteed `@href` values: static safe TextNodes or ConcatStatements (`"/items/{{id}}"`).
          // MustacheStatement (`@href={{expr}}`) may evaluate to a `{ url, method }` object at runtime.
          const val = hrefAttr.value;
          if (val.type === 'TextNode') {
            if (!SAFE_STATIC_HREF.test(val.chars ?? '')) {
              return;
            }
          } else if (val.type !== 'ConcatStatement') {
            return;
          }

          node.tag = 'a';
          hrefAttr.name = 'href';

          if (!hasDelegatedAttr) {
            node.attributes.push(b.attr('data-inertia-link', b.text('')));
          }

          onInlined();
        },
      },
    };
  };
}
