// Glimmer template AST transforms: whitespace condensing (the default) and, for server builds with
// `experimental.nonTrackingSsr`, dropping element modifiers, which never run on the server.

const PRESERVE_WHITESPACE_TAGS = new Set(['pre', 'textarea', 'script', 'style']);
const HTML_WS_ONLY = /^[ \t\r\n\f]*$/;
const HAS_NEWLINE = /[\r\n]/;
const LEADING_WS = /^[ \t\r\n\f]+/;
const LEADING_NEWLINE_WS = /^[ \t\f]*[\r\n][ \t\r\n\f]*/;
const TRAILING_NEWLINE_WS = /[ \t\r\n\f]*[\r\n][ \t\f]*$/;
const HTML_WS_RUN = /[ \t\r\n\f]+/g;

interface AstLocation {
  start: { line: number; column: number };
}

interface AstNode {
  type: string;
  chars?: string;
  loc?: AstLocation;
}

const isComment = (node: AstNode): boolean =>
  node.type === 'CommentStatement' || node.type === 'MustacheCommentStatement';

const startsLine = (node: AstNode): boolean =>
  Boolean(node.loc && node.loc.start.line > 1 && node.loc.start.column === 0);

function condenseNodes(nodes: AstNode[], isBlock = false): void {
  const originalLength = nodes.length;
  let write = 0;

  for (let i = 0; i < originalLength; i++) {
    const node = nodes[i]!;

    if (node.type === 'TextNode') {
      const chars = node.chars ?? '';

      if (HTML_WS_ONLY.test(chars)) {
        const isBoundary = i === 0 || i === originalLength - 1;

        if (HAS_NEWLINE.test(chars) || startsLine(node) || (isBoundary && (!isBlock || originalLength > 1))) {
          continue;
        }

        node.chars = chars.length > 0 ? ' ' : '';
      }
    }

    nodes[write++] = node;
  }

  nodes.length = write;

  let first = 0;
  while (first < nodes.length && isComment(nodes[first]!)) {
    first++;
  }

  let last = nodes.length - 1;
  while (last >= 0 && isComment(nodes[last]!)) {
    last--;
  }

  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i]!;

    if (node.type !== 'TextNode') {
      continue;
    }

    let chars = node.chars ?? '';

    if (i === first) {
      chars = startsLine(node) ? chars.replace(LEADING_WS, '') : chars.replace(LEADING_NEWLINE_WS, '');
    }

    if (i === last) {
      chars = chars.replace(TRAILING_NEWLINE_WS, '');
    }

    node.chars = chars.replace(HTML_WS_RUN, ' ');
  }
}

export function condenseWhitespace() {
  let preserveDepth = 0;

  return {
    name: 'ember-gts:condense-whitespace',
    visitor: {
      Template(node: { body: AstNode[] }) {
        condenseNodes(node.body);
      },
      Block(node: { body: AstNode[] }) {
        if (preserveDepth === 0) {
          condenseNodes(node.body, true);
        }
      },
      ElementNode: {
        enter(node: { tag: string; children: AstNode[] }) {
          if (PRESERVE_WHITESPACE_TAGS.has(node.tag.toLowerCase())) {
            preserveDepth++;
          } else if (preserveDepth === 0) {
            condenseNodes(node.children);
          }
        },
        exit(node: { tag: string }) {
          if (PRESERVE_WHITESPACE_TAGS.has(node.tag.toLowerCase())) {
            preserveDepth--;
          }
        },
      },
    },
  };
}

export function stripSsrModifiers() {
  return {
    name: 'ember-gts:strip-ssr-modifiers',
    visitor: {
      ElementNode(node: { modifiers?: unknown[] }) {
        if (node.modifiers && node.modifiers.length > 0) {
          node.modifiers.length = 0;
        }
      },
    },
  };
}
