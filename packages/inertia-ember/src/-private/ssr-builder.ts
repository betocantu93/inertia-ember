import type { Builder } from './renderer.ts';

export interface SsrTarget {
  html: string;
  heads: string[][];
}

const HTML_NS = 'http://www.w3.org/1999/xhtml';
const SVG_NS = 'http://www.w3.org/2000/svg';

export const VOID_ELEMENTS: Record<string, true> = Object.assign(Object.create(null), {
  area: true,
  base: true,
  br: true,
  col: true,
  embed: true,
  hr: true,
  img: true,
  input: true,
  link: true,
  meta: true,
  param: true,
  source: true,
  track: true,
  wbr: true,
});

const TABLE_SECTION_TAGS: Record<string, true> = Object.assign(Object.create(null), {
  THEAD: true,
  TBODY: true,
  TFOOT: true,
  CAPTION: true,
  COLGROUP: true,
});

const URI_TAGS: Record<string, true> = Object.assign(Object.create(null), {
  A: true,
  AREA: true,
  BODY: true,
  LINK: true,
  IMG: true,
  IFRAME: true,
  BASE: true,
  FORM: true,
  BUTTON: true,
  INPUT: true,
});

const URI_ATTRS: Record<string, true> = Object.assign(Object.create(null), {
  href: true,
  src: true,
  background: true,
  action: true,
  formaction: true,
  'xlink:href': true,
});

const DATA_PROTOCOL_TAGS: Record<string, true> = Object.assign(Object.create(null), {
  IFRAME: true,
  OBJECT: true,
});

const BAD_PROTOCOLS: Record<string, true> = Object.assign(Object.create(null), {
  'javascript:': true,
  'vbscript:': true,
});

const SAFE_URL_PREFIX = /^(?:\/(?!\/)|https?:\/\/|[?#])/i;

const LOWER_CACHE: Record<string, string> = Object.create(null);
const UPPER_CACHE: Record<string, string> = Object.create(null);

function lower(value: string): string {
  return LOWER_CACHE[value] ?? (LOWER_CACHE[value] = value.toLowerCase());
}

function upper(value: string): string {
  return UPPER_CACHE[value] ?? (UPPER_CACHE[value] = value.toUpperCase());
}

const HTML_ESCAPES: Record<string, string> = {
  '"': '&quot;',
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
};
const escapeMatch = (char: string): string => HTML_ESCAPES[char]!;

export function escapeAttr(value: string): string {
  return value.indexOf('&') !== -1 || value.indexOf('"') !== -1 ? value.replace(/[&"]/g, escapeMatch) : value;
}

export function escapeText(value: string): string {
  return value.indexOf('&') !== -1 || value.indexOf('<') !== -1 || value.indexOf('>') !== -1
    ? value.replace(/[&<>]/g, escapeMatch)
    : value;
}

export function escapeHead(value: string): string {
  return value.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
}

function protocolOf(url: string): string {
  if (SAFE_URL_PREFIX.test(url)) {
    return ':';
  }

  try {
    return new URL(url).protocol;
  } catch {
    return ':';
  }
}

export function isSafeString(value: unknown): value is { toHTML(): string } {
  return typeof value === 'object' && value !== null && typeof (value as { toHTML?: unknown }).toHTML === 'function';
}

export function sanitizeValue(tagUpper: string, name: string, value: unknown, trusting: boolean): string | null {
  if (value === false || value === undefined || value === null || typeof value === 'function') {
    return null;
  }

  if (value === true) {
    return '';
  }

  if (isSafeString(value)) {
    return value.toHTML();
  }

  const str = String(value);

  if (trusting) {
    return str;
  }

  const attrLower = lower(name);

  if (URI_TAGS[tagUpper] && URI_ATTRS[attrLower]) {
    const protocol = protocolOf(str);
    if (BAD_PROTOCOLS[protocol]) {
      return `unsafe:${str}`;
    }
  }

  if (DATA_PROTOCOL_TAGS[tagUpper] && (attrLower === 'src' || attrLower === 'data')) {
    const protocol = protocolOf(str);
    if (protocol === 'data:' || BAD_PROTOCOLS[protocol]) {
      return `unsafe:${str}`;
    }
  }

  if (tagUpper === 'EMBED' && attrLower === 'src') {
    return `unsafe:${str}`;
  }

  return str;
}

// Single shared no-op objects so SSR allocates zero per-block bounds, text nodes, or dynamic attribute updaters.
const NOOP_NODE = Object.freeze({ nextSibling: null });
const NOOP_PARENT = Object.freeze({ removeChild() {} });
const NOOP_BOUNDS = Object.freeze({
  parentElement: () => NOOP_PARENT,
  firstNode: () => NOOP_NODE,
  lastNode: () => NOOP_NODE,
});
const NOOP_ATTR = Object.freeze({
  update() {},
});

// Raw-text mode for elements whose children are not parsed as normal HTML markup.
const RAW_NONE = 0;
const RAW_TITLE = 1;
const RAW_SCRIPT_OR_STYLE = 2;

function rawModeFor(tagLower: string): number {
  if (tagLower === 'title') return RAW_TITLE;
  if (tagLower === 'script' || tagLower === 'style') return RAW_SCRIPT_OR_STYLE;
  return RAW_NONE;
}

/**
 * Direct-to-string Glimmer TreeBuilder for server-side rendering.
 *
 * Writes HTML directly into a string buffer instead of constructing a `simple-dom` tree and walking it a second time,
 * and uses our compact hydration format: a single root marker pair (`<!--%+b:0%-->...<!--%-b:0%-->`) plus minimal
 * structural markers only where the HTML parser would otherwise lose boundaries (adjacent text nodes, empty text,
 * empty blocks, and dynamic raw HTML).
 */
class StreamSerializeBuilder {
  env: unknown;
  #target: SsrTarget;
  #html = '';

  // Element stack (parallel flat arrays avoid per-element frame object allocations).
  #elemTag: string[] = ['div'];
  #elemUpper: string[] = ['DIV'];
  #elemNs: number[] = [0]; // 0 = HTML, 1 = SVG
  #elemLastText: number[] = [0];
  #elemRaw: number[] = [RAW_NONE];
  #elemExtraClose: number[] = [0];
  #elemTop = 1;

  // Currently constructing element (between openElement and flushElement).
  #constructingTag = '';
  #constructingUpper = '';
  #constructingNs = 0;
  #constructingExtraClose = false;
  #isConstructing = false;
  #constructingProxy = { tagName: '', namespaceURI: HTML_NS };
  #elementProxy = { tagName: 'DIV', namespaceURI: HTML_NS };

  // Block stack (1 = block emitted at least one node/child block, 0 = empty so far).
  #blockHasContent: number[] = [];
  #blockTop = 0;

  // <inertia-head> capture state (collects head tags in a single pass with zero tree walking).
  #headNesting = 0;
  #headTags: string[] | null = null;
  #headTitle: string | undefined = undefined;
  #headChildStart = 0;
  #headChildKey: string | null = null;
  #headChildHasInertia = false;

  // Remote element (`{{#in-element}}`) nesting counter.
  #remoteDepth = 0;

  constructor(env: unknown, target: SsrTarget) {
    this.env = env;
    this.#target = target;
  }

  initialize(): this {
    this.pushAppendingBlock();
    return this;
  }

  get constructing(): { tagName: string; namespaceURI: string } | null {
    if (!this.#isConstructing) {
      return null;
    }

    this.#constructingProxy.tagName = this.#constructingUpper;
    this.#constructingProxy.namespaceURI = this.#constructingNs === 1 ? SVG_NS : HTML_NS;
    return this.#constructingProxy;
  }

  get element(): { tagName: string; namespaceURI: string } {
    const top = this.#elemTop - 1;
    this.#elementProxy.tagName = this.#elemUpper[top]!;
    this.#elementProxy.namespaceURI = this.#elemNs[top] === 1 ? SVG_NS : HTML_NS;
    return this.#elementProxy;
  }

  get hasBlocks(): boolean {
    return this.#blockTop > 0;
  }

  #markBlockContent(): void {
    if (this.#blockTop > 0) {
      this.#blockHasContent[this.#blockTop - 1] = 1;
    }
  }

  pushAppendingBlock(): unknown {
    this.#markBlockContent();

    if (this.#blockTop === 0) {
      this.#html += '<!--%+i:0%-->';
    }

    this.#blockHasContent[this.#blockTop++] = 0;
    return NOOP_BOUNDS;
  }

  pushResettableBlock(): unknown {
    return this.pushAppendingBlock();
  }

  pushBlockList(): unknown {
    this.#markBlockContent();
    // Glimmer's AppendingBlockList only enters for non-empty lists and never emits an empty comment.
    this.#blockHasContent[this.#blockTop++] = 1;
    return NOOP_BOUNDS;
  }

  popBlock(): unknown {
    const top = --this.#blockTop;

    if (this.#blockHasContent[top] === 0 && this.#elemRaw[this.#elemTop - 1] === RAW_NONE && this.#remoteDepth === 0) {
      this.#html += '<!---->';
      this.#elemLastText[this.#elemTop - 1] = 0;
    }

    if (top === 0) {
      this.#html += '<!--%-i:0%-->';
      this.#target.html = this.#html;
    }

    return NOOP_BOUNDS;
  }

  openElement(tag: string): unknown {
    const parentTop = this.#elemTop - 1;
    const parentNs = this.#elemNs[parentTop]!;
    const parentUpper = this.#elemUpper[parentTop]!;

    // Close an auto-inserted <tbody> before a sibling table section (<thead>, <tfoot>, <tbody>, <caption>, <colgroup>).
    if (parentNs === 0 && this.#elemExtraClose[parentTop] === 1 && TABLE_SECTION_TAGS[upper(tag)] === true) {
      this.#elemExtraClose[parentTop] = 0;
      this.closeElement();
    }

    // Auto-insert a single <tbody> when <tr> is opened directly inside <table>; mark extraClose on the <tbody>
    // (not the <tr>) so sibling rows share that <tbody> until <table> closes (matches HTML5 & Glimmer SerializeBuilder).
    if (
      parentNs === 0 &&
      (tag === 'tr' || tag === 'TR') &&
      parentUpper !== 'TBODY' &&
      parentUpper !== 'THEAD' &&
      parentUpper !== 'TFOOT'
    ) {
      this.openElement('tbody');
      this.#constructingExtraClose = true;
      this.flushElement(null);
    }

    const curParentTop = this.#elemTop - 1;
    const curParentNs = this.#elemNs[curParentTop]!;
    const curParentTag = this.#elemTag[curParentTop]!;
    const isSvg =
      (curParentNs === 1 && curParentTag !== 'foreignObject' && curParentTag !== 'desc' && curParentTag !== 'title') ||
      tag === 'svg';

    const emittedTag = isSvg ? tag : lower(tag);
    const tagUpper = isSvg ? tag : upper(tag);

    this.#constructingTag = emittedTag;
    this.#constructingUpper = tagUpper;
    this.#constructingNs = isSvg ? 1 : 0;
    this.#constructingExtraClose = false;
    this.#isConstructing = true;

    if (this.#remoteDepth === 0) {
      if (this.#headNesting === 0 && emittedTag === 'inertia-head') {
        this.#headTags = [];
        this.#headTitle = undefined;
      } else if (this.#headNesting === 1) {
        this.#headChildStart = this.#html.length;
        this.#headChildKey = null;
        this.#headChildHasInertia = false;
      }

      this.#html += `<${emittedTag}`;
    }

    return this.constructing;
  }

  setStaticAttribute(name: string, value: string): void {
    if (this.#remoteDepth > 0) {
      return;
    }

    this.#captureHeadAttr(name, value);
    this.#html += value ? ` ${name}="${escapeAttr(value)}"` : ` ${name}`;
  }

  setDynamicAttribute(name: string, value: unknown, trusting: boolean): unknown {
    if (this.#remoteDepth > 0) {
      return NOOP_ATTR;
    }

    const normalized = sanitizeValue(this.#constructingUpper, name, value, trusting);

    if (normalized !== null) {
      this.#captureHeadAttr(name, normalized);
      this.#html += normalized ? ` ${name}="${escapeAttr(normalized)}"` : ` ${name}`;
    }

    return NOOP_ATTR;
  }

  #captureHeadAttr(name: string, value: string): void {
    if (this.#headNesting === 0 && this.#constructingTag === 'inertia-head') {
      if (name === 'data-title') {
        this.#headTitle = value;
      }
    } else if (this.#headNesting === 1) {
      if (name === 'data-inertia') {
        this.#headChildHasInertia = true;
      } else if (name === 'head-key') {
        this.#headChildKey = value;
      }
    }
  }

  flushElement(_modifiers: unknown): void {
    this.#isConstructing = false;

    if (this.#remoteDepth === 0) {
      this.#html += '>';
      this.#elemLastText[this.#elemTop - 1] = 0;
      this.#markBlockContent();
    }

    const top = this.#elemTop++;
    const tag = this.#constructingTag;
    this.#elemTag[top] = tag;
    this.#elemUpper[top] = this.#constructingUpper;
    this.#elemNs[top] = this.#constructingNs;
    this.#elemLastText[top] = 0;
    this.#elemRaw[top] = this.#constructingNs === 0 ? rawModeFor(tag) : RAW_NONE;
    this.#elemExtraClose[top] = this.#constructingExtraClose ? 1 : 0;

    if (this.#remoteDepth === 0) {
      if (this.#headNesting > 0) {
        this.#headNesting++;
      } else if (tag === 'inertia-head') {
        this.#headNesting = 1;
      }
    }
  }

  closeElement(): null {
    const top = --this.#elemTop;
    const tag = this.#elemTag[top]!;
    const ns = this.#elemNs[top]!;
    const extraClose = this.#elemExtraClose[top] === 1;

    if (this.#remoteDepth === 0) {
      if (ns !== 0 || VOID_ELEMENTS[tag] !== true) {
        this.#html += `</${tag}>`;
      }

      if (this.#headNesting > 0) {
        this.#headNesting--;

        if (this.#headNesting === 1) {
          this.#recordHeadChild(this.#html.slice(this.#headChildStart));
        } else if (this.#headNesting === 0 && this.#headTags !== null) {
          const tags = this.#headTags;

          if (this.#headTitle && !tags.some((item) => item.startsWith('<title'))) {
            tags.push(`<title data-inertia="">${escapeHead(this.#headTitle)}</title>`);
          }

          this.#target.heads.push(tags);
          this.#headTags = null;
          this.#headTitle = undefined;
        }
      }
    }

    if (extraClose) {
      this.closeElement();
    }

    return null;
  }

  #recordHeadChild(rawHtml: string): void {
    if (!this.#headTags) {
      return;
    }

    if (this.#headChildHasInertia) {
      this.#headTags.push(rawHtml);
      return;
    }

    const closeIdx = rawHtml.indexOf('>');
    const opening = rawHtml.slice(0, closeIdx);
    const rest = rawHtml.slice(closeIdx);
    const attribute = ` data-inertia="${escapeHead(this.#headChildKey ?? '')}"`;
    const withoutKey = this.#headChildKey === null ? opening : opening.replace(/ head-key(?:="[^"]*")?/, '');

    this.#headTags.push(
      withoutKey.endsWith('/') ? `${withoutKey.slice(0, -1)}${attribute}/${rest}` : `${withoutKey}${attribute}${rest}`,
    );
  }

  appendText(string: string): unknown {
    this.#markBlockContent();

    if (this.#remoteDepth > 0) {
      return NOOP_NODE;
    }

    const top = this.#elemTop - 1;
    const rawMode = this.#elemRaw[top]!;

    if (rawMode === RAW_SCRIPT_OR_STYLE) {
      this.#html += string;
      return NOOP_NODE;
    }

    if (rawMode === RAW_TITLE) {
      this.#html += escapeText(string);
      return NOOP_NODE;
    }

    if (string === '') {
      this.#html += '<!--% %-->';
      this.#elemLastText[top] = 0;
      return NOOP_NODE;
    }

    if (this.#elemLastText[top] === 1) {
      this.#html += '<!--%|%-->';
    }

    this.#html += escapeText(string);
    this.#elemLastText[top] = 1;
    return NOOP_NODE;
  }

  appendDynamicText(value: string): unknown {
    return this.appendText(value);
  }

  appendComment(string: string): unknown {
    this.#markBlockContent();

    if (this.#remoteDepth > 0 || this.#elemRaw[this.#elemTop - 1] !== RAW_NONE) {
      return NOOP_NODE;
    }

    this.#html += `<!--${string}-->`;
    this.#elemLastText[this.#elemTop - 1] = 0;
    return NOOP_NODE;
  }

  appendDynamicHTML(html: string): void {
    this.#markBlockContent();

    if (this.#remoteDepth > 0) {
      return;
    }

    const top = this.#elemTop - 1;

    if (this.#elemRaw[top] !== RAW_NONE) {
      this.#html += html;
      return;
    }

    let content = html;

    if (this.#elemUpper[top] === 'TABLE') {
      const openIndex = content.indexOf('<');
      if (openIndex > -1 && content.slice(openIndex + 1, openIndex + 3).toLowerCase() === 'tr') {
        content = `<tbody>${content}</tbody>`;
      }
    }

    this.#html += content === '' ? '<!--%glmr%--><!--% %--><!--%glmr%-->' : `<!--%glmr%-->${content}<!--%glmr%-->`;
    this.#elemLastText[top] = 0;
  }

  appendDynamicFragment(): void {
    this.#markBlockContent();
  }

  appendDynamicNode(): void {
    this.#markBlockContent();
  }

  pushRemoteElement(): unknown {
    this.#remoteDepth++;
    this.#blockHasContent[this.#blockTop++] = 1;
    return NOOP_BOUNDS;
  }

  popRemoteElement(): unknown {
    this.#blockTop--;
    this.#remoteDepth--;
    return NOOP_BOUNDS;
  }
}

export const ssrBuilder = ((env: unknown, cursor: { element: unknown }) =>
  new StreamSerializeBuilder(env, cursor.element as SsrTarget).initialize()) as unknown as Builder;
