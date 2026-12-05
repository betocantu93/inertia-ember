// Opt-in SSR-only template-to-JS compiler for `ember({ experimental: { compileSsr: true } })`.
// Compiles eligible `<template>` components directly into JS string-builder functions that emit exact `fastSsr()`
// (`<!--%+i:0%-->...<!--%-i:0%-->`) hydration markup with zero Glimmer VM opcodes. Any unsupported construct
// (`...attributes`, named blocks, custom helpers, non-plain `<Link>`, uncompiled child components, etc.) bails out
// cleanly to Glimmer's standard `StreamSerializeBuilder` / VM without errors.
import { parseSync, type PluginObj, type types as BabelTypes } from '@babel/core';

const VOID_ELEMENTS = new Set([
  'area',
  'base',
  'br',
  'col',
  'embed',
  'hr',
  'img',
  'input',
  'link',
  'meta',
  'param',
  'source',
  'track',
  'wbr',
]);

const URI_TAGS = new Set(['A', 'AREA', 'BODY', 'LINK', 'IMG', 'IFRAME', 'BASE', 'FORM', 'BUTTON', 'INPUT']);
const URI_ATTRS = new Set(['href', 'src', 'background', 'action', 'formaction', 'xlink:href']);
const DATA_PROTOCOL_TAGS = new Set(['IFRAME', 'OBJECT']);
const TABLE_SECTION_TAGS = new Set(['thead', 'tbody', 'tfoot', 'caption', 'colgroup']);
const SAFE_STATIC_PREFIX = /^(?:\/(?!\/)|https?:\/\/|[?#])/i;

const HTML_ESCAPES: Record<string, string> = {
  '"': '&quot;',
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
};
const escapeMatch = (ch: string): string => HTML_ESCAPES[ch]!;
const escapeAttrStatic = (value: string): string =>
  value.includes('&') || value.includes('"') ? value.replace(/[&"]/g, escapeMatch) : value;
const escapeTextStatic = (value: string): string =>
  value.includes('&') || value.includes('<') || value.includes('>') ? value.replace(/[&<>]/g, escapeMatch) : value;

export interface ModuleSsrImports {
  links: Set<string>;
  heads: Set<string>;
  helpers: Map<string, string>;
}

const PURE_EMBER_HELPERS = new Set(['concat', 'and', 'or', 'not', 'eq', 'neq', 'gt', 'gte', 'lt', 'lte']);

function findNamedImports(code: string, specifier: string): Map<string, string> {
  const result = new Map<string, string>();
  const escaped = specifier.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`import\\s+(?!type\\b)\\{([^}]*)\\}\\s*from\\s*['"]${escaped}['"]`, 'g');

  for (const match of code.matchAll(re)) {
    for (const raw of match[1]!.split(',')) {
      const trimmed = raw.trim();
      if (!trimmed || /^type\s+/.test(trimmed)) continue;

      const alias = /^([A-Za-z_$][\w$]*)\s+as\s+([A-Za-z_$][\w$]*)$/.exec(trimmed);
      const imported = alias ? alias[1]! : trimmed;
      const local = alias ? alias[2]! : trimmed;

      if (!/^[A-Za-z_$][\w$]*$/.test(local)) continue;

      const shadow = new RegExp(`\\b(?:class|function|const|let|var)\\s+${local}\\b`);
      if (!shadow.test(code)) {
        result.set(local, imported);
      }
    }
  }

  return result;
}

export function findSsrModuleImports(code: string): ModuleSsrImports {
  const inertia = findNamedImports(code, 'inertia-ember');
  const emberHelper = findNamedImports(code, '@ember/helper');

  const links = new Set<string>();
  const heads = new Set<string>();
  const helpers = new Map<string, string>();

  for (const [local, imported] of inertia) {
    if (imported === 'Link') links.add(local);
    if (imported === 'Head') heads.add(local);
  }

  for (const [local, imported] of emberHelper) {
    if (PURE_EMBER_HELPERS.has(imported)) {
      helpers.set(local, imported);
    }
  }

  return { links, heads, helpers };
}

interface AstHead {
  type: 'ThisHead' | 'AtHead' | 'VarHead';
  name?: string;
  original: string;
}

interface AstPath {
  type: 'PathExpression';
  head: AstHead;
  tail: string[];
  original: string;
}

interface AstHashPair {
  key: string;
  value: AstExpr;
}

interface AstHash {
  pairs: AstHashPair[];
}

type AstExpr =
  | AstPath
  | { type: 'StringLiteral'; value: string }
  | { type: 'NumberLiteral'; value: number }
  | { type: 'BooleanLiteral'; value: boolean }
  | { type: 'NullLiteral' }
  | { type: 'UndefinedLiteral' }
  | { type: 'SubExpression'; path: AstPath; params: AstExpr[]; hash: AstHash };

interface AstAttr {
  type: 'AttrNode';
  name: string;
  value:
    | { type: 'TextNode'; chars: string }
    | AstMustache
    | { type: 'ConcatStatement'; parts: Array<{ type: 'TextNode'; chars: string } | AstMustache> };
}

interface AstMustache {
  type: 'MustacheStatement';
  path: AstExpr;
  params: AstExpr[];
  hash: AstHash;
  trusting?: boolean;
}

interface AstBlock {
  type: 'Block';
  body: AstNode[];
  blockParams: string[];
}

interface AstBlockStatement {
  type: 'BlockStatement';
  path: AstPath;
  params: AstExpr[];
  hash: AstHash;
  program: AstBlock;
  inverse: AstBlock | null;
}

interface AstElement {
  type: 'ElementNode';
  tag: string;
  attributes: AstAttr[];
  modifiers: unknown[];
  children: AstNode[];
  blockParams: string[];
}

type AstNode =
  | { type: 'TextNode'; chars: string }
  | { type: 'CommentStatement'; value: string }
  | { type: 'MustacheCommentStatement' }
  | AstMustache
  | AstBlockStatement
  | AstElement;

interface AstTemplate {
  type: 'Template';
  body: AstNode[];
}

const RAW_NONE = 0;
const RAW_TITLE = 1;
const RAW_SCRIPT_OR_STYLE = 2;

// Text state known statically at a given point in the current element:
// 0 = definitely not preceded by text, 1 = definitely preceded by non-empty text, -1 = dynamic (check `__out.t`).
type TextState = 0 | 1 | -1;

class BailoutError extends Error {}

function bail(): never {
  throw new BailoutError();
}

function isSimpleIdent(name: string): boolean {
  return /^[A-Za-z_$][\w$]*$/.test(name);
}

function memberAccess(base: string, tail: string[]): string {
  let expr = base;

  for (const part of tail) {
    if (isSimpleIdent(part)) {
      expr = `${expr}?.${part}`;
    } else {
      expr = `${expr}?.[${JSON.stringify(part)}]`;
    }
  }

  return expr;
}

function isUriSensitive(tagUpper: string, attrName: string): boolean {
  const lower = attrName.toLowerCase();

  if (URI_TAGS.has(tagUpper) && URI_ATTRS.has(lower)) return true;
  if (DATA_PROTOCOL_TAGS.has(tagUpper) && (lower === 'src' || lower === 'data')) return true;
  if (tagUpper === 'EMBED' && lower === 'src') return true;

  return false;
}

function hasUnsafeTableChildren(nodes: AstNode[]): boolean {
  for (const node of nodes) {
    if (node.type === 'ElementNode') {
      const tag = node.tag;
      if (!/^[a-z]/.test(tag)) return true;
      const lower = tag.toLowerCase();
      if (!TABLE_SECTION_TAGS.has(lower)) return true;
    } else if (node.type === 'BlockStatement') {
      if (hasUnsafeTableChildren(node.program.body)) return true;
      if (node.inverse && hasUnsafeTableChildren(node.inverse.body)) return true;
    } else if (node.type === 'MustacheStatement') {
      if (node.path.type === 'PathExpression' && node.path.head.type === 'VarHead' && node.path.head.name === 'yield') {
        return true;
      }
    }
  }

  return false;
}

class TemplateSsrCompiler {
  readonly imports: ModuleSsrImports;
  readonly blockParams = new Map<string, number>();
  readonly stmts: string[] = [];
  exprParts: string[] = [];
  staticBuf = '';
  varCounter = 0;

  constructor(imports: ModuleSsrImports) {
    this.imports = imports;
  }

  nextVar(prefix: string): string {
    return `__${prefix}${this.varCounter++}`;
  }

  isShadowed(name: string): boolean {
    return (this.blockParams.get(name) ?? 0) > 0;
  }

  pushBlockParams(params: string[]): void {
    for (const p of params) {
      this.blockParams.set(p, (this.blockParams.get(p) ?? 0) + 1);
    }
  }

  popBlockParams(params: string[]): void {
    for (const p of params) {
      const next = (this.blockParams.get(p) ?? 1) - 1;
      if (next <= 0) this.blockParams.delete(p);
      else this.blockParams.set(p, next);
    }
  }

  pushStatic(str: string): void {
    if (str.length > 0) {
      this.staticBuf += str;
    }
  }

  pushExpr(expr: string): void {
    if (this.staticBuf.length > 0) {
      this.exprParts.push(JSON.stringify(this.staticBuf));
      this.staticBuf = '';
    }
    this.exprParts.push(expr);
  }

  flush(): void {
    if (this.staticBuf.length > 0) {
      this.exprParts.push(JSON.stringify(this.staticBuf));
      this.staticBuf = '';
    }

    if (this.exprParts.length > 0) {
      this.stmts.push(`__out.h += ${this.exprParts.join(' + ')};`);
      this.exprParts = [];
    }
  }

  emitStmt(stmt: string): void {
    this.flush();
    this.stmts.push(stmt);
  }

  compileExpr(expr: AstExpr): string {
    switch (expr.type) {
      case 'StringLiteral':
        return JSON.stringify(expr.value);
      case 'NumberLiteral':
        return String(expr.value);
      case 'BooleanLiteral':
        return expr.value ? 'true' : 'false';
      case 'NullLiteral':
        return 'null';
      case 'UndefinedLiteral':
        return 'undefined';
      case 'PathExpression':
        return this.compilePath(expr);
      case 'SubExpression':
        return this.compileHelperCall(expr.path, expr.params, expr.hash);
      default:
        bail();
    }
  }

  compilePath(path: AstPath): string {
    if (path.head.type === 'ThisHead') {
      return path.tail.length === 0 ? '__ctx' : memberAccess('__ctx', path.tail);
    }

    if (path.head.type === 'AtHead') {
      const argName = path.head.name!.slice(1);
      const base = isSimpleIdent(argName) ? `__args?.${argName}` : `__args?.[${JSON.stringify(argName)}]`;
      return path.tail.length === 0 ? base : memberAccess(base, path.tail);
    }

    // VarHead (block param or lexical module variable)
    const name = path.head.name!;
    if (!isSimpleIdent(name)) {
      bail();
    }

    return path.tail.length === 0 ? name : memberAccess(name, path.tail);
  }

  compileHelperCall(path: AstPath, params: AstExpr[], hash: AstHash): string {
    if (hash.pairs.length > 0 || path.head.type !== 'VarHead' || path.tail.length > 0) {
      bail();
    }

    const localName = path.head.name!;
    if (this.isShadowed(localName)) {
      bail();
    }

    // Built-in Glimmer keywords (`if`, `unless`, `concat`) or imported pure `@ember/helper` helpers.
    const kind =
      localName === 'if' || localName === 'unless' || localName === 'concat'
        ? localName
        : this.imports.helpers.get(localName);

    if (!kind) {
      bail();
    }

    switch (kind) {
      case 'if': {
        if (params.length < 2 || params.length > 3) bail();
        const cond = this.compileExpr(params[0]!);
        const truthy = this.compileExpr(params[1]!);
        const falsy = params.length === 3 ? this.compileExpr(params[2]!) : 'undefined';
        return `(__inertiaSsr.bool(${cond}) ? (${truthy}) : (${falsy}))`;
      }
      case 'unless': {
        if (params.length < 2 || params.length > 3) bail();
        const cond = this.compileExpr(params[0]!);
        const falsy = this.compileExpr(params[1]!);
        const truthy = params.length === 3 ? this.compileExpr(params[2]!) : 'undefined';
        return `(!__inertiaSsr.bool(${cond}) ? (${falsy}) : (${truthy}))`;
      }
      case 'concat': {
        if (params.length === 0) return '""';
        const parts = params.map((p) => `((${this.compileExpr(p)}) ?? "")`);
        return `("" + ${parts.join(' + ')})`;
      }
      case 'not': {
        if (params.length !== 1) bail();
        return `(!__inertiaSsr.bool(${this.compileExpr(params[0]!)}))`;
      }
      case 'and': {
        if (params.length === 0) bail();
        return `(${params.map((p, i) => (i < params.length - 1 ? `__inertiaSsr.bool(${this.compileExpr(p)})` : `(${this.compileExpr(p)})`)).join(' && ')})`;
      }
      case 'or': {
        if (params.length === 0) bail();
        if (params.length === 1) return `(${this.compileExpr(params[0]!)})`;
        // Preserve Ember `or` value semantics: return first Ember-truthy value or the last value.
        bail();
      }
      case 'eq':
      case 'neq':
      case 'gt':
      case 'gte':
      case 'lt':
      case 'lte': {
        if (params.length !== 2) bail();
        const op = { eq: '===', neq: '!==', gt: '>', gte: '>=', lt: '<', lte: '<=' }[kind];
        return `((${this.compileExpr(params[0]!)}) ${op} (${this.compileExpr(params[1]!)}))`;
      }
      default:
        bail();
    }
  }

  compileMustacheExpr(node: AstMustache): string {
    if (node.trusting) {
      bail();
    }

    if (node.params.length > 0 || node.hash.pairs.length > 0) {
      if (node.path.type !== 'PathExpression') bail();
      return this.compileHelperCall(node.path, node.params, node.hash);
    }

    return this.compileExpr(node.path);
  }

  compileAttr(tagUpper: string, attr: AstAttr): void {
    const { name, value } = attr;

    if (name === '...attributes' || name.startsWith('@')) {
      bail();
    }

    if (value.type === 'TextNode') {
      this.pushStatic(value.chars ? ` ${name}="${escapeAttrStatic(value.chars)}"` : ` ${name}`);
      return;
    }

    if (value.type === 'MustacheStatement') {
      const expr = this.compileMustacheExpr(value);
      this.pushExpr(`__inertiaSsr.attr(${JSON.stringify(tagUpper)}, ${JSON.stringify(name)}, ${expr})`);
      return;
    }

    if (value.type === 'ConcatStatement') {
      const firstPart = value.parts[0];
      const safePrefix =
        !isUriSensitive(tagUpper, name) || (firstPart?.type === 'TextNode' && SAFE_STATIC_PREFIX.test(firstPart.chars));

      if (safePrefix) {
        this.pushStatic(` ${name}="`);

        for (const part of value.parts) {
          if (part.type === 'TextNode') {
            this.pushStatic(escapeAttrStatic(part.chars));
          } else {
            const expr = this.compileMustacheExpr(part);
            this.pushExpr(`__inertiaSsr.ea(${expr})`);
          }
        }

        this.pushStatic('"');
      } else {
        const concatParts = value.parts.map((part) =>
          part.type === 'TextNode' ? JSON.stringify(part.chars) : `((${this.compileMustacheExpr(part)}) ?? "")`,
        );
        const combined = concatParts.length > 0 ? `("" + ${concatParts.join(' + ')})` : '""';
        this.pushExpr(`__inertiaSsr.attr(${JSON.stringify(tagUpper)}, ${JSON.stringify(name)}, ${combined})`);
      }

      return;
    }

    bail();
  }

  compileNodes(
    nodes: AstNode[],
    svg: boolean,
    rawMode: number,
    inTable: boolean,
    initialText: TextState,
    headTagsVar: string | null = null,
  ): TextState {
    let textState: TextState = initialText;

    for (let i = 0; i < nodes.length; i++) {
      const node = nodes[i]!;
      const nextNode = nodes[i + 1];

      switch (node.type) {
        case 'MustacheCommentStatement':
          break;

        case 'CommentStatement':
          if (rawMode === RAW_NONE) {
            this.pushStatic(`<!--${node.value}-->`);
            textState = 0;
          }
          break;

        case 'TextNode': {
          const chars = node.chars;

          if (rawMode === RAW_SCRIPT_OR_STYLE) {
            this.pushStatic(chars);
          } else if (rawMode === RAW_TITLE) {
            this.pushStatic(escapeTextStatic(chars));
          } else if (chars === '') {
            this.pushStatic('<!--% %-->');
            textState = 0;
          } else {
            const escaped = escapeTextStatic(chars);

            if (textState === 0) {
              this.pushStatic(escaped);
            } else if (textState === 1) {
              this.pushStatic(`<!--%|%-->${escaped}`);
            } else {
              this.pushExpr(`(__out.t ? ${JSON.stringify(`<!--%|%-->${escaped}`)} : ${JSON.stringify(escaped)})`);
            }

            textState = 1;
          }

          break;
        }

        case 'MustacheStatement': {
          if (
            node.path.type === 'PathExpression' &&
            node.path.head.type === 'VarHead' &&
            node.path.head.name === 'yield' &&
            node.path.tail.length === 0
          ) {
            if (node.params.length > 0 || node.hash.pairs.length > 0) {
              bail();
            }

            if (textState !== -1) {
              this.emitStmt(`__out.t = ${textState};`);
            }

            this.emitStmt('if (__blocks?.default) __blocks.default(__out);');
            textState = -1;
            break;
          }

          const expr = this.compileMustacheExpr(node);

          if (rawMode === RAW_SCRIPT_OR_STYLE) {
            this.emitStmt(`__inertiaSsr.tRaw(__out, ${expr});`);
          } else if (rawMode === RAW_TITLE) {
            this.emitStmt(`__inertiaSsr.tTitle(__out, ${expr});`);
          } else if (inTable) {
            if (textState !== -1) this.emitStmt(`__out.t = ${textState};`);
            this.emitStmt(`__inertiaSsr.tTable(__out, ${expr});`);
            textState = -1;
          } else {
            // Fast inline path when statically preceded by non-text AND followed by end-of-element or non-text element!
            const nextIsNonText = !nextNode || (nextNode.type === 'ElementNode' && /^[a-z]/.test(nextNode.tag));

            if (textState === 0 && nextIsNonText) {
              this.pushExpr(`__inertiaSsr.tv(${expr})`);
              textState = 0;
            } else {
              if (textState !== -1) {
                this.emitStmt(`__out.t = ${textState};`);
              }
              this.emitStmt(`__inertiaSsr.t(__out, ${expr});`);
              textState = -1;
            }
          }

          break;
        }

        case 'ElementNode': {
          textState = this.compileElement(node, svg, rawMode, textState, headTagsVar);
          break;
        }

        case 'BlockStatement': {
          if (headTagsVar !== null) {
            bail();
          }
          textState = this.compileBlockStatement(node, svg, rawMode, inTable, textState);
          break;
        }

        default:
          bail();
      }
    }

    return textState;
  }

  compileElement(
    node: AstElement,
    parentSvg: boolean,
    parentRawMode: number,
    textState: TextState,
    headTagsVar: string | null,
  ): TextState {
    const tag = node.tag;

    // Named block (`<:foo>`) is never valid standalone here.
    if (tag.startsWith(':')) {
      bail();
    }

    // Component invocation (uppercase, `@...`, or `this...`).
    if (!/^[a-z]/.test(tag)) {
      if (headTagsVar !== null) {
        bail();
      }
      return this.compileComponent(node, parentSvg, parentRawMode, textState);
    }

    if (node.blockParams.length > 0) {
      bail();
    }

    const isSvg = parentSvg || tag === 'svg';
    const tagLower = tag.toLowerCase();
    const emittedTag = isSvg ? tag : tagLower;
    const tagUpper = isSvg ? tag : tag.toUpperCase();
    const isVoid = !isSvg && VOID_ELEMENTS.has(tagLower);
    const childSvg = isSvg && tag !== 'foreignObject' && tag !== 'desc' && tag !== 'title';
    const childRawMode = isSvg
      ? RAW_NONE
      : tagLower === 'title'
        ? RAW_TITLE
        : tagLower === 'script' || tagLower === 'style'
          ? RAW_SCRIPT_OR_STYLE
          : RAW_NONE;
    const isTable = !isSvg && tagLower === 'table';

    if (isTable && hasUnsafeTableChildren(node.children)) {
      bail();
    }

    // Inside `<Head>`, capture each direct child element's HTML slice + `head-key`/`data-inertia` metadata.
    let headStartVar: string | null = null;
    let headKeyExpr = 'null';
    let hasInertiaExpr = 'false';

    if (headTagsVar !== null) {
      headStartVar = this.nextVar('hs');
      this.emitStmt(`const ${headStartVar} = __out.h.length;`);

      for (const attr of node.attributes) {
        if (attr.name === 'data-inertia') {
          if (attr.value.type === 'TextNode') {
            hasInertiaExpr = 'true';
          } else {
            bail();
          }
        } else if (attr.name === 'head-key') {
          if (attr.value.type === 'TextNode') {
            headKeyExpr = JSON.stringify(attr.value.chars);
          } else if (attr.value.type === 'MustacheStatement') {
            headKeyExpr = `((${this.compileMustacheExpr(attr.value)}) ?? null)`;
          } else {
            bail();
          }
        }
      }
    }

    this.pushStatic(`<${emittedTag}`);

    const deferType = !isSvg && (tagLower === 'button' || tagLower === 'input');
    let deferredTypeAttr: AstAttr | null = null;

    for (const attr of node.attributes) {
      if (deferType && attr.name === 'type') {
        deferredTypeAttr = attr;
        continue;
      }

      this.compileAttr(tagUpper, attr);
    }

    if (deferredTypeAttr) {
      this.compileAttr(tagUpper, deferredTypeAttr);
    }

    this.pushStatic('>');

    if (!isVoid) {
      this.compileNodes(node.children, childSvg, childRawMode, isTable, 0, null);
      this.pushStatic(`</${emittedTag}>`);
    }

    if (headTagsVar !== null && headStartVar !== null) {
      this.emitStmt(
        `__inertiaSsr.headChild(${headTagsVar}, __out.h.slice(${headStartVar}), ${headKeyExpr}, ${hasInertiaExpr});`,
      );
    }

    return 0;
  }

  compileComponent(node: AstElement, parentSvg: boolean, parentRawMode: number, textState: TextState): TextState {
    const tag = node.tag;

    // Bail on named blocks (`<:foo>`) or block params (`as |x|`) or dynamic component tags (`@Foo`, `this.Foo`).
    if (
      node.blockParams.length > 0 ||
      !isSimpleIdent(tag) ||
      node.children.some((c) => c.type === 'ElementNode' && c.tag.startsWith(':'))
    ) {
      bail();
    }

    // Fast path 1: `<Link @href="...">...</Link>` from `'inertia-ember'`.
    if (this.imports.links.has(tag) && !this.isShadowed(tag)) {
      return this.compileInertiaLink(node, parentSvg, parentRawMode);
    }

    // Fast path 2: `<Head @title=...>...</Head>` from `'inertia-ember'`.
    if (this.imports.heads.has(tag) && !this.isShadowed(tag)) {
      return this.compileInertiaHead(node);
    }

    // General compiled child component invocation (`<Row @item={{item}} />`):
    // Only `@`-args allowed (HTML attributes require `...attributes` forwarding).
    const argPairs: string[] = [];

    for (const attr of node.attributes) {
      if (!attr.name.startsWith('@')) {
        bail();
      }

      const key = attr.name.slice(1);
      const keyCode = isSimpleIdent(key) ? key : JSON.stringify(key);
      let valCode: string;

      if (attr.value.type === 'TextNode') {
        valCode = JSON.stringify(attr.value.chars);
      } else if (attr.value.type === 'MustacheStatement') {
        valCode = this.compileMustacheExpr(attr.value);
      } else if (attr.value.type === 'ConcatStatement') {
        const parts = attr.value.parts.map((part) =>
          part.type === 'TextNode' ? JSON.stringify(part.chars) : `((${this.compileMustacheExpr(part)}) ?? "")`,
        );
        valCode = parts.length > 0 ? `("" + ${parts.join(' + ')})` : '""';
      } else {
        bail();
      }

      argPairs.push(`${keyCode}: ${valCode}`);
    }

    const argsExpr = `{ ${argPairs.join(', ')} }`;

    if (textState !== -1) {
      this.emitStmt(`__out.t = ${textState};`);
    }

    if (node.children.length > 0) {
      const sub = new TemplateSsrCompiler(this.imports);
      for (const [k, v] of this.blockParams) sub.blockParams.set(k, v);
      sub.varCounter = this.varCounter;
      const endState = sub.compileNodes(node.children, parentSvg, parentRawMode, false, -1, null);
      if (endState !== -1) sub.emitStmt(`__out.t = ${endState};`);
      sub.flush();
      this.varCounter = sub.varCounter;

      this.emitStmt(
        `__inertiaSsr.invoke(${tag}, ${argsExpr}, __out, __owner, (__out) => {\n${sub.stmts.join('\n')}\n});`,
      );
    } else {
      this.emitStmt(`__inertiaSsr.invoke(${tag}, ${argsExpr}, __out, __owner);`);
    }

    return -1;
  }

  compileInertiaLink(node: AstElement, parentSvg: boolean, parentRawMode: number): TextState {
    let hrefAttr: AstAttr | null = null;
    const htmlAttrs: AstAttr[] = [];
    let hasDelegated = false;

    for (const attr of node.attributes) {
      if (attr.name === '@href') {
        hrefAttr = attr;
      } else if (attr.name === 'href' || attr.name === '...attributes' || attr.name.startsWith('@')) {
        bail();
      } else {
        if (attr.name === 'data-inertia-link') hasDelegated = true;
        htmlAttrs.push(attr);
      }
    }

    this.pushStatic('<a');

    if (!hrefAttr) {
      this.pushStatic(' href');
    } else if (hrefAttr.value.type === 'TextNode') {
      const chars = hrefAttr.value.chars;
      if (chars === '') {
        this.pushStatic(' href');
      } else if (SAFE_STATIC_PREFIX.test(chars)) {
        this.pushStatic(` href="${escapeAttrStatic(chars)}"`);
      } else {
        this.pushExpr(`__inertiaSsr.attr("A", "href", ${JSON.stringify(chars)})`);
      }
    } else if (hrefAttr.value.type === 'ConcatStatement') {
      this.compileAttr('A', { type: 'AttrNode', name: 'href', value: hrefAttr.value });
    } else if (hrefAttr.value.type === 'MustacheStatement') {
      const expr = this.compileMustacheExpr(hrefAttr.value);
      this.pushExpr(`__inertiaSsr.linkHref(${expr})`);
    } else {
      bail();
    }

    if (!hasDelegated) {
      this.pushStatic(' data-inertia-link');
    }

    for (const attr of htmlAttrs) {
      this.compileAttr('A', attr);
    }

    this.pushStatic('>');
    this.compileNodes(node.children, parentSvg, parentRawMode, false, 0, null);
    this.pushStatic('</a>');

    return 0;
  }

  compileInertiaHead(node: AstElement): TextState {
    let titleExpr = 'undefined';

    for (const attr of node.attributes) {
      if (attr.name === '@title') {
        if (attr.value.type === 'TextNode') {
          titleExpr = JSON.stringify(attr.value.chars);
        } else if (attr.value.type === 'MustacheStatement') {
          titleExpr = this.compileMustacheExpr(attr.value);
        } else if (attr.value.type === 'ConcatStatement') {
          const parts = attr.value.parts.map((part) =>
            part.type === 'TextNode' ? JSON.stringify(part.chars) : `((${this.compileMustacheExpr(part)}) ?? "")`,
          );
          titleExpr = parts.length > 0 ? `("" + ${parts.join(' + ')})` : '""';
        } else {
          bail();
        }
      } else {
        bail();
      }
    }

    if (node.children.length === 0) {
      this.emitStmt(`__inertiaSsr.head(__out, ${titleExpr});`);
      return 0;
    }

    const tagsVar = this.nextVar('ht');
    const sub = new TemplateSsrCompiler(this.imports);
    for (const [k, v] of this.blockParams) sub.blockParams.set(k, v);
    sub.varCounter = this.varCounter;
    sub.compileNodes(node.children, false, RAW_NONE, false, 0, tagsVar);
    sub.flush();
    this.varCounter = sub.varCounter;

    this.emitStmt(`__inertiaSsr.head(__out, ${titleExpr}, (${tagsVar}) => {\n${sub.stmts.join('\n')}\n});`);
    return 0;
  }

  compileBlockStatement(
    node: AstBlockStatement,
    svg: boolean,
    rawMode: number,
    inTable: boolean,
    textState: TextState,
  ): TextState {
    if (node.path.head.type !== 'VarHead' || node.path.tail.length > 0) {
      bail();
    }

    const name = node.path.head.name!;

    if (name === 'if' || name === 'unless') {
      if (node.params.length !== 1 || node.hash.pairs.length > 0) bail();
      const condExpr = this.compileExpr(node.params[0]!);
      const test = name === 'if' ? `__inertiaSsr.bool(${condExpr})` : `!__inertiaSsr.bool(${condExpr})`;

      if (textState !== -1) this.emitStmt(`__out.t = ${textState};`);
      const startVar = rawMode === RAW_NONE ? this.nextVar('s') : null;
      if (startVar) this.emitStmt(`const ${startVar} = __out.h.length;`);

      const thenSub = new TemplateSsrCompiler(this.imports);
      for (const [k, v] of this.blockParams) thenSub.blockParams.set(k, v);
      thenSub.varCounter = this.varCounter;
      const thenEnd = thenSub.compileNodes(node.program.body, svg, rawMode, inTable, -1, null);
      if (thenEnd !== -1) thenSub.emitStmt(`__out.t = ${thenEnd};`);
      thenSub.flush();
      this.varCounter = thenSub.varCounter;

      if (node.inverse) {
        const elseSub = new TemplateSsrCompiler(this.imports);
        for (const [k, v] of this.blockParams) elseSub.blockParams.set(k, v);
        elseSub.varCounter = this.varCounter;
        const elseEnd = elseSub.compileNodes(node.inverse.body, svg, rawMode, inTable, -1, null);
        if (elseEnd !== -1) elseSub.emitStmt(`__out.t = ${elseEnd};`);
        elseSub.flush();
        this.varCounter = elseSub.varCounter;

        this.emitStmt(`if (${test}) {\n${thenSub.stmts.join('\n')}\n} else {\n${elseSub.stmts.join('\n')}\n}`);
      } else {
        this.emitStmt(`if (${test}) {\n${thenSub.stmts.join('\n')}\n}`);
      }

      if (startVar) {
        this.emitStmt(`if (__out.h.length === ${startVar}) { __out.h += "<!---->"; __out.t = 0; }`);
      }

      return -1;
    }

    if (name === 'each') {
      if (node.params.length !== 1) bail();
      // Only `key` hash pair is standard for `#each`.
      for (const pair of node.hash.pairs) {
        if (pair.key !== 'key') bail();
      }
      const blockParams = node.program.blockParams;
      if (blockParams.length > 2) bail();
      for (const p of blockParams) {
        if (!isSimpleIdent(p)) bail();
      }

      const listExpr = this.compileExpr(node.params[0]!);
      const arrVar = this.nextVar('e');
      const idxVar = this.nextVar('i');
      const lenVar = this.nextVar('l');

      if (textState !== -1) this.emitStmt(`__out.t = ${textState};`);

      const itemSub = new TemplateSsrCompiler(this.imports);
      for (const [k, v] of this.blockParams) itemSub.blockParams.set(k, v);
      itemSub.pushBlockParams(blockParams);
      itemSub.varCounter = this.varCounter;

      const firstNode = node.program.body[0];
      const lastNode = node.program.body[node.program.body.length - 1];
      const bodyStartsWithStaticElement = Boolean(
        firstNode && firstNode.type === 'ElementNode' && /^[a-z]/.test(firstNode.tag),
      );
      const bodyEndsWithStaticElement = Boolean(
        lastNode && lastNode.type === 'ElementNode' && /^[a-z]/.test(lastNode.tag),
      );

      if (blockParams.length >= 1) {
        itemSub.stmts.push(`const ${blockParams[0]} = ${arrVar}[${idxVar}];`);
      }
      if (blockParams.length === 2) {
        itemSub.stmts.push(`const ${blockParams[1]} = ${idxVar};`);
      }

      const itemStartVar = rawMode === RAW_NONE && !bodyStartsWithStaticElement ? itemSub.nextVar('is') : null;
      if (itemStartVar) itemSub.stmts.push(`const ${itemStartVar} = __out.h.length;`);

      const itemInitialText: TextState = bodyStartsWithStaticElement ? 0 : -1;
      const itemEnd = itemSub.compileNodes(node.program.body, svg, rawMode, inTable, itemInitialText, null);
      if (itemEnd !== -1 && !bodyEndsWithStaticElement) itemSub.emitStmt(`__out.t = ${itemEnd};`);
      itemSub.flush();
      if (itemStartVar) {
        itemSub.stmts.push(`if (__out.h.length === ${itemStartVar}) { __out.h += "<!---->"; __out.t = 0; }`);
      }
      this.varCounter = itemSub.varCounter;

      let emptyBranch: string;
      if (node.inverse) {
        const elseSub = new TemplateSsrCompiler(this.imports);
        for (const [k, v] of this.blockParams) elseSub.blockParams.set(k, v);
        elseSub.varCounter = this.varCounter;
        const startVar = rawMode === RAW_NONE ? elseSub.nextVar('es') : null;
        if (startVar) elseSub.stmts.push(`const ${startVar} = __out.h.length;`);
        const elseEnd = elseSub.compileNodes(node.inverse.body, svg, rawMode, inTable, -1, null);
        if (elseEnd !== -1) elseSub.emitStmt(`__out.t = ${elseEnd};`);
        elseSub.flush();
        if (startVar) {
          elseSub.stmts.push(`if (__out.h.length === ${startVar}) { __out.h += "<!---->"; __out.t = 0; }`);
        }
        this.varCounter = elseSub.varCounter;
        emptyBranch = elseSub.stmts.join('\n');
      } else {
        emptyBranch = rawMode === RAW_NONE ? '__out.h += "<!---->"; __out.t = 0;' : '';
      }

      const loopTail = bodyEndsWithStaticElement ? '__out.t = 0;' : '';
      this.emitStmt(
        `const ${arrVar} = __inertiaSsr.each(${listExpr});\n` +
          `if (${arrVar}.length === 0) {\n${emptyBranch}\n} else {\n` +
          `for (let ${idxVar} = 0, ${lenVar} = ${arrVar}.length; ${idxVar} < ${lenVar}; ${idxVar}++) {\n${itemSub.stmts.join('\n')}\n}\n${loopTail}\n}`,
      );

      return bodyEndsWithStaticElement && !node.inverse ? 0 : -1;
    }

    if (name === 'let') {
      if (node.hash.pairs.length > 0 || node.inverse) bail();
      const blockParams = node.program.blockParams;
      for (const p of blockParams) {
        if (!isSimpleIdent(p)) bail();
      }

      if (textState !== -1) this.emitStmt(`__out.t = ${textState};`);
      const startVar = rawMode === RAW_NONE ? this.nextVar('ls') : null;
      if (startVar) this.emitStmt(`const ${startVar} = __out.h.length;`);

      const sub = new TemplateSsrCompiler(this.imports);
      for (const [k, v] of this.blockParams) sub.blockParams.set(k, v);
      sub.varCounter = this.varCounter;

      const decls: string[] = [];
      for (let i = 0; i < blockParams.length; i++) {
        const val = i < node.params.length ? this.compileExpr(node.params[i]!) : 'undefined';
        decls.push(`const ${blockParams[i]} = ${val};`);
      }

      sub.pushBlockParams(blockParams);
      sub.stmts.push(...decls);
      const endState = sub.compileNodes(node.program.body, svg, rawMode, inTable, -1, null);
      if (endState !== -1) sub.emitStmt(`__out.t = ${endState};`);
      sub.flush();
      this.varCounter = sub.varCounter;

      this.emitStmt(`{\n${sub.stmts.join('\n')}\n}`);
      if (startVar) {
        this.emitStmt(`if (__out.h.length === ${startVar}) { __out.h += "<!---->"; __out.t = 0; }`);
      }

      return -1;
    }

    bail();
  }
}

/**
 * Compiles a Glimmer `Template` AST node into the JS body of `(__ctx, __args, __out, __owner, __blocks) => { ... }`.
 * Returns `null` if any unsupported construct is encountered so the component falls back cleanly to Glimmer VM.
 */
export function compileTemplateAstToSsrJs(template: AstTemplate, imports: ModuleSsrImports): string | null {
  try {
    const compiler = new TemplateSsrCompiler(imports);
    const endState = compiler.compileNodes(template.body, false, RAW_NONE, false, -1, null);

    if (endState !== -1) {
      compiler.emitStmt(`__out.t = ${endState};`);
    } else {
      compiler.flush();
    }

    return `(__ctx, __args, __out, __owner, __blocks) => {\n${compiler.stmts.join('\n')}\n}`;
  } catch (error) {
    if (error instanceof BailoutError) {
      return null;
    }

    throw error;
  }
}

/**
 * Glimmer AST transform plugin that observes every compiled `<template>` AST (after whitespace condensation and
 * other transforms) and records its AOT SSR function expression (or `null` on bailout) in `compiledFns`.
 */
export function createCompileSsrAstPlugin(imports: ModuleSsrImports, compiledFns: Array<string | null>) {
  return () => ({
    name: 'inertia-ember:compile-ssr',
    visitor: {
      Template: {
        exit(node: AstTemplate) {
          compiledFns.push(compileTemplateAstToSsrJs(node, imports));
        },
      },
    },
  });
}

/**
 * Babel plugin (run after `babel-plugin-ember-template-compilation`) that wraps each eligible
 * `setComponentTemplate(tpl, target)` call with `__inertiaSsr.attach(..., kind, renderFn)`.
 */
export function createAttachSsrBabelPlugin(
  compiledFns: Array<string | null>,
  onAttached: () => void,
): (api: { types: typeof BabelTypes }) => PluginObj {
  let cursor = 0;

  return ({ types: t }) => ({
    name: 'inertia-ember:attach-compiled-ssr',
    visitor: {
      CallExpression: {
        exit(path) {
          const callee = path.node.callee;
          if (!t.isIdentifier(callee) || !callee.name.includes('setComponentTemplate')) {
            return;
          }

          if (path.node.arguments.length !== 2) {
            return;
          }

          // Skip calls we already wrapped in `__inertiaSsr.attach(...)`.
          if (
            t.isCallExpression(path.parent) &&
            t.isMemberExpression(path.parent.callee) &&
            t.isIdentifier(path.parent.callee.object, { name: '__inertiaSsr' })
          ) {
            return;
          }

          const fnSource = compiledFns[cursor++];
          if (!fnSource) {
            return;
          }

          const target = path.node.arguments[1]!;
          let kind: 'class' | 'toc' | null = null;

          if (t.isThisExpression(target)) {
            kind = 'class';
          } else if (t.isCallExpression(target)) {
            kind = 'toc';
          }

          if (!kind) {
            return;
          }

          const parsed = parseSync(`(${fnSource})`, {
            babelrc: false,
            configFile: false,
            sourceType: 'module',
          });
          const stmt = parsed?.program.body[0];

          if (!stmt || !t.isExpressionStatement(stmt)) {
            return;
          }

          const wrapped = t.callExpression(t.memberExpression(t.identifier('__inertiaSsr'), t.identifier('attach')), [
            path.node,
            t.stringLiteral(kind),
            stmt.expression,
          ]);

          path.replaceWith(wrapped);
          onAttached();
        },
      },
    },
  });
}
