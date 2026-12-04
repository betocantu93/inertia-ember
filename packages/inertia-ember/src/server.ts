// Server-side rendering: Ember renders the page into a simple-dom document (no browser, no modifiers), with
// Glimmer's rehydration markers, so the browser attaches to this markup instead of rendering it again.
import { registerDestructor } from '@ember/destroyable';
import { run } from '@ember/runloop';
import { NodeDOMTreeConstruction, serializeBuilder } from '@glimmer/node';
import createDocument from '@simple-dom/document';
import voidMap from '@simple-dom/void-map';
import createServer from '@inertiajs/core/server';

import { hasServerHead, setServerRendering } from './-private/environment.ts';
import { createRenderer, type ReusableRenderer } from './-private/renderer.ts';

interface SimpleAttr {
  name: string;
  value: string;
  specified: boolean;
}

/** A simple-dom node: the parts of the DOM the server reads. */
interface SimpleNode {
  nodeType: number;
  nodeName: string;
  nodeValue: string | null;
  tagName: string;
  namespaceURI?: string;
  attributes?: readonly SimpleAttr[];
  firstChild: SimpleNode | null;
  nextSibling: SimpleNode | null;
  getAttribute(name: string): string | null;
}

export interface RenderedComponent {
  /** The component's markup, with Glimmer's rehydration markers. */
  body: string;
  /** The tags each `<Head>` asked for, as HTML strings. */
  heads: string[][];
}

export interface RenderToStringOptions {
  args?: Record<string, unknown>;
  owner?: object | undefined;
}

export default createServer;

const HTML_NS = 'http://www.w3.org/1999/xhtml';
const LOWER_TAGS: Record<string, string> = Object.create(null);
const HTML_ESCAPES: Record<string, string> = {
  '"': '&quot;',
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
};
const escapeMatch = (char: string): string => HTML_ESCAPES[char]!;

function lowerTag(name: string): string {
  return LOWER_TAGS[name] ?? (LOWER_TAGS[name] = name.toLowerCase());
}

function escapeAttr(value: string): string {
  return value.indexOf('&') !== -1 || value.indexOf('"') !== -1 ? value.replace(/[&"]/g, escapeMatch) : value;
}

function escapeText(value: string): string {
  return value.indexOf('&') !== -1 || value.indexOf('<') !== -1 || value.indexOf('>') !== -1
    ? value.replace(/[&<>]/g, escapeMatch)
    : value;
}

function serializeElement(element: SimpleNode): string {
  const tag = element.namespaceURI === HTML_NS ? lowerTag(element.nodeName) : element.nodeName;
  let html = `<${tag}`;
  const attrs = element.attributes;

  if (attrs) {
    for (let i = 0; i < attrs.length; i++) {
      const attr = attrs[i]!;

      if (!attr.specified) {
        continue;
      }

      html += attr.value ? ` ${attr.name}="${escapeAttr(attr.value)}"` : ` ${attr.name}`;
    }
  }

  html += '>';

  if (voidMap[element.nodeName as keyof typeof voidMap] === true) {
    return html;
  }

  if (element.firstChild !== null) {
    html += serializeChildren(element);
  }

  return `${html}</${tag}>`;
}

function serializeChildren(parent: SimpleNode): string {
  let html = '';

  for (let node = parent.firstChild; node !== null; node = node.nextSibling) {
    switch (node.nodeType) {
      case 1:
        html += serializeElement(node);
        break;
      case 3:
        html += escapeText(node.nodeValue ?? '');
        break;
      case 8:
        html += `<!--${node.nodeValue ?? ''}-->`;
        break;
      case -1:
        html += node.nodeValue ?? '';
        break;
    }
  }

  return html;
}

// Ember checks `into instanceof Element` before rendering, a global that Node doesn't have.
if (typeof globalThis.Element === 'undefined') {
  (globalThis as { Element?: unknown }).Element = class Element {};
}

const escape = (value: unknown): string => String(value).replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);

const childElements = (node: SimpleNode): SimpleNode[] => {
  const children: SimpleNode[] = [];

  for (let child = node.firstChild; child; child = child.nextSibling) {
    if (child.nodeType === 1) {
      children.push(child);
    }
  }

  return children;
};

// Every <Head> renders its tags into a hidden <inertia-head>.
function findHeads(root: SimpleNode): SimpleNode[] {
  const heads: SimpleNode[] = [];
  const visit = (node: SimpleNode): void => {
    for (let child = node.firstChild; child; child = child.nextSibling) {
      if (child.nodeType === 1 && child.tagName.toLowerCase() === 'inertia-head') {
        heads.push(child);
      } else {
        visit(child);
      }
    }
  };

  visit(root);

  return heads;
}

// Turn each <inertia-head> into head tags, the way the browser-side <Head> does with its MutationObserver.
function headTags(heads: SimpleNode[]): string[][] {
  return heads.map((head) => {
    const tags = childElements(head).map((element) => {
      const html = serializeElement(element);

      if (element.getAttribute('data-inertia') !== null) {
        return html;
      }

      // `head-key` becomes `data-inertia`, which is how Inertia (and the server) tell head tags apart.
      const key = element.getAttribute('head-key');
      const opening = html.slice(0, html.indexOf('>'));
      const rest = html.slice(opening.length);
      const attribute = ` data-inertia="${escape(key ?? '')}"`;
      const withoutKey = key === null ? opening : opening.replace(/ head-key="[^"]*"/, '');

      return withoutKey.endsWith('/')
        ? `${withoutKey.slice(0, -1)}${attribute}/${rest}`
        : `${withoutKey}${attribute}${rest}`;
    });

    const title = head.getAttribute('data-title');
    const hasTitle = tags.some((tag) => tag.startsWith('<title'));

    return title && !hasTitle ? [...tags, `<title data-inertia="">${escape(title)}</title>`] : tags;
  });
}

// Pages rendered without an owner share this one, and with it a renderer.
const SHARED_OWNER = {};

type ServerDocument = ReturnType<typeof createDocument>;

// One renderer per owner, kept for the next render: making one compiles every template it renders again and sets
// aside a 4 MB program heap, which made each render several times slower. An owner made for one request takes its
// renderer with it when it's destroyed; the shared one keeps its renderer for as long as the process runs.
const renderers = new WeakMap<object, { document: ServerDocument; renderer: ReusableRenderer }>();

function rendererFor(owner: object): { document: ServerDocument; renderer: ReusableRenderer } {
  let entry = renderers.get(owner);

  if (!entry) {
    const document = createDocument();
    const renderer = createRenderer(serializeBuilder, {
      owner,
      document: document as unknown as Document,
      env: { isInteractive: false, hasDOM: false },
      appendOperations: new NodeDOMTreeConstruction(document as never),
    });

    entry = { document, renderer };
    renderers.set(owner, entry);

    if (owner !== SHARED_OWNER) {
      registerDestructor(owner, () => {
        renderers.delete(owner);
        renderer.destroy();
      });
    }
  }

  return entry;
}

/**
 * Renders a component to HTML: `{ body, heads }`, where `heads` lists the tags each `<Head>` asked for. The body
 * keeps the hidden `<inertia-head>` elements, so it matches what the browser renders when it rehydrates.
 * `createInertiaApp` calls this on the server; you rarely need it yourself.
 */
export function renderToString(
  component: object,
  { args = {}, owner = SHARED_OWNER }: RenderToStringOptions = {},
): RenderedComponent {
  const { document, renderer } = rendererFor(owner);
  const root = document.createElement('div');

  // In a run loop, so that destroying the render at the end happens before this returns. Outside one, Ember
  // schedules it for a later turn of the event loop, and renders that come back to back pile up until then.
  return run(() => {
    setServerRendering(true);

    let result;

    try {
      result = renderer.render(component, { into: root as unknown as Element, args });
    } finally {
      setServerRendering(false);
    }

    try {
      const rootNode = root as unknown as SimpleNode;
      const heads = hasServerHead() ? headTags(findHeads(rootNode)) : [];
      return { body: serializeChildren(rootNode), heads };
    } finally {
      result.destroy();
    }
  });
}
