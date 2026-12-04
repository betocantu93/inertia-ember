import { array, hash } from '@ember/helper';
import { router } from '@inertiajs/core';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { Link, WhenVisible } from '../src/index.ts';
import inertia, {
  anchorLinkManager,
  ensureDocumentDelegatedClick,
  linkModifier,
  type LinkOptions,
} from '../src/modifiers/inertia.ts';
import { renderToString } from '../src/server.ts';

afterEach(() => vi.restoreAllMocks());

const strip = (html: string): string => html.replace(/<!--%[^%]*%-->/g, '');
const render = (component: object): string => strip(renderToString(component, {}).body);

describe('<Link> on the server', () => {
  it('puts a GET link’s @data in the href', () => {
    const body = render(
      <template>
        <Link @href='/ideas' @data={{hash page=2 tags=(array 'a' 'b')}} class='nav'>Next</Link>
      </template>,
    );

    expect(body).toContain('<a href="/ideas?page=2&amp;tags[]=a&amp;tags[]=b" class="nav">Next</a>');
  });

  it('renders a <button> for other methods and any other tag in @as as a link', () => {
    const body = render(
      <template>
        <Link @href='/logout' @method='post'>Log out</Link>
        <Link @href='/ideas/1' @as='li' class='row'>One</Link>
        <Link @href='/ideas' @as='button'>Ideas</Link>
      </template>,
    );

    expect(body).toContain('<button type="button">Log out</button>');
    expect(body).toContain('<li role="link" tabindex="0" class="row">One</li>');
    expect(body).toContain('<button type="button">Ideas</button>');
  });

  it('skips URL parsing for safe relative hrefs', () => {
    const original = globalThis.URL;
    let parsed = 0;

    globalThis.URL = class extends original {
      constructor(...args: ConstructorParameters<typeof URL>) {
        super(...args);
        parsed++;
      }
    };

    try {
      const body = render(
        <template>
          <Link @href='/items/1'>One</Link>
          <Link @href='/items?page=2#top'>Two</Link>
        </template>,
      );

      expect(body).toContain('<a href="/items/1">One</a>');
      expect(body).toContain('<a href="/items?page=2#top">Two</a>');
      expect(parsed).toBe(0);
    } finally {
      globalThis.URL = original;
    }
  });

  it('sanitizes unsafe schemes like javascript:', () => {
    const body = render(
      <template>
        <Link @href='javascript://alert(1)'>Unsafe</Link>
      </template>,
    );

    expect(body).toContain('<a href="unsafe:javascript://alert(1)">Unsafe</a>');
  });
});

describe('<Link> in a sentence', () => {
  it('adds no whitespace around its element', () => {
    const body = render(
      <template>
        <p>Read the <Link @href='/guide'>guide</Link>.</p>
      </template>,
    );

    expect(body).toContain('<p>Read the <a href="/guide">guide</a>.</p>');
  });
});

describe('<WhenVisible>', () => {
  it('puts its attributes on the element it watches', () => {
    const body = render(
      <template>
        <ul><WhenVisible @data='more' @as='li' class='sentinel' aria-hidden='true'>more</WhenVisible></ul>
      </template>,
    );

    expect(body).toContain('<li data-inertia-when-visible class="sentinel" aria-hidden="true"></li>');
  });
});

describe('{{inertia}}', () => {
  const element = () =>
    ({
      tagName: 'A',
      getAttribute: () => null,
      setAttribute: () => {},
      removeAttribute: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => true,
    }) as unknown as HTMLElement;

  it('passes onBeforeUpdate to the visit', () => {
    const visit = vi.spyOn(router, 'visit').mockImplementation(() => {});
    const onBeforeUpdate = vi.fn();
    const modifier = new (
      inertia as unknown as new () => {
        install(element: HTMLElement, positional: unknown[], named: object): void;
        visit(): void;
      }
    )();

    modifier.install(element(), [], { href: '/ideas', onBeforeUpdate });
    modifier.visit();
    const options = visit.mock.calls[0]![1] as { onBeforeUpdate: (page: unknown) => void };
    options.onBeforeUpdate({ component: 'Ideas' });

    expect(onBeforeUpdate).toHaveBeenCalledWith({ component: 'Ideas' }, undefined);
  });

  it('skips an update whose arguments are all the same, and applies one that changes', () => {
    const target = element();
    const setAttribute = vi.spyOn(target, 'setAttribute');
    const onSuccess = vi.fn();
    const modifier = new (
      inertia as unknown as new () => {
        install(element: HTMLElement, positional: unknown[], named: object): void;
        update(positional: unknown[], named: object): void;
      }
    )();

    modifier.install(target, [], { href: '/ideas/1', onSuccess });
    // What a list row gets when its item is a new object with the same values.
    modifier.update([], { href: '/ideas/1', onSuccess });
    expect(setAttribute).toHaveBeenCalledTimes(1);

    modifier.update([], { href: '/ideas/2', onSuccess });
    expect(setAttribute).toHaveBeenLastCalledWith('href', '/ideas/2');
  });

  it('builds the visit options from the latest arguments when the link is used', () => {
    const visit = vi.spyOn(router, 'visit').mockImplementation(() => {});
    const first = vi.fn();
    const second = vi.fn();
    const modifier = new (
      inertia as unknown as new () => {
        install(element: HTMLElement, positional: unknown[], named: object): void;
        update(positional: unknown[], named: object): void;
        visit(): void;
      }
    )();

    modifier.install(element(), [], { href: '/ideas/1', method: 'POST', data: { a: 1 }, onSuccess: first });
    modifier.update([], { href: '/ideas/2', method: 'PATCH', data: { b: 2 }, onSuccess: second });
    modifier.visit();

    const [href, options] = visit.mock.calls[0]! as [
      string,
      { method: string; data: object; onSuccess: (page: unknown) => void },
    ];
    options.onSuccess({ component: 'Ideas' });

    expect(href).toBe('/ideas/2');
    expect(options.method).toBe('patch');
    expect(options.data).toEqual({ b: 2 });
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledWith({ component: 'Ideas' }, undefined);
  });
});

describe('<Link>’s modifier', () => {
  it('takes the link’s arguments as one object', () => {
    const visit = vi.spyOn(router, 'visit').mockImplementation(() => {});
    const setAttribute = vi.fn();
    const target = {
      tagName: 'A',
      getAttribute: () => null,
      setAttribute,
      removeAttribute: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => true,
    } as unknown as HTMLElement;
    const modifier = new (
      linkModifier as unknown as new () => {
        install(element: HTMLElement, positional: unknown[], named: object): void;
        update(positional: unknown[], named: object): void;
        visit(): void;
      }
    )();

    modifier.install(target, [{ href: '/ideas', data: { page: 2 }, preserveScroll: true }], {});
    expect(setAttribute).toHaveBeenLastCalledWith('href', '/ideas?page=2');

    modifier.update([{ href: '/ideas', data: { page: 3 }, preserveScroll: true }], {});
    expect(setAttribute).toHaveBeenLastCalledWith('href', '/ideas?page=3');

    modifier.visit();
    const [href, options] = visit.mock.calls[0]! as [string, { preserveScroll: boolean }];
    expect(href).toBe('/ideas?page=3');
    expect(options.preserveScroll).toBe(true);
  });
});

describe('anchorLinkManager', () => {
  const createMockDocument = () => {
    const listeners = new Map<string, Array<(event: Event) => void>>();
    const addEventListener = vi.fn((type: string, handler: (event: Event) => void) => {
      const list = listeners.get(type) ?? [];
      list.push(handler);
      listeners.set(type, list);
    });

    return {
      addEventListener,
      dispatch(type: string, event: object) {
        for (const handler of listeners.get(type) ?? []) {
          handler(event as Event);
        }
      },
    };
  };

  const createAnchor = (ownerDocument: object, target = '') =>
    ({
      nodeType: 1,
      tagName: 'A',
      target,
      ownerDocument,
      parentElement: null,
      getAttribute: () => null,
      setAttribute: vi.fn(),
      removeAttribute: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: () => true,
    }) as unknown as HTMLElement & {
      setAttribute: ReturnType<typeof vi.fn>;
      addEventListener: ReturnType<typeof vi.fn>;
    };

  it('delegates non-prefetch clicks through a single document listener and syncs latest args on click', () => {
    const originalHTMLElement = globalThis.HTMLElement;

    if (typeof globalThis.HTMLElement === 'undefined') {
      (globalThis as { HTMLElement?: unknown }).HTMLElement = class HTMLElement {};
    }

    try {
      const visit = vi.spyOn(router, 'visit').mockImplementation(() => {});
      const doc = createMockDocument();
      const first = createAnchor(doc);
      const second = createAnchor(doc, '_blank');
      const source1: { args: LinkOptions } = { args: { href: '/ideas/1', preserveScroll: false } };
      const source2: { args: LinkOptions } = { args: { href: '/external' } };

      const state1 = anchorLinkManager.createModifier(null, { positional: [source1, undefined], named: {} });
      anchorLinkManager.installModifier(state1, first, { positional: [source1, undefined], named: {} });

      const state2 = anchorLinkManager.createModifier(null, { positional: [source2, undefined], named: {} });
      anchorLinkManager.installModifier(state2, second, { positional: [source2, undefined], named: {} });

      // One click listener on document, zero per-link listeners, zero redundant href writes.
      expect(doc.addEventListener).toHaveBeenCalledTimes(1);
      expect(doc.addEventListener).toHaveBeenCalledWith('click', expect.any(Function));
      expect(first.addEventListener).not.toHaveBeenCalled();
      expect(second.addEventListener).not.toHaveBeenCalled();
      expect(first.setAttribute).not.toHaveBeenCalled();

      // Clicking a nested child inside the anchor bubbles up and intercepts.
      const child = { nodeType: 1, tagName: 'SPAN', parentElement: first };
      const preventDefault = vi.fn();
      doc.dispatch('click', { target: child, defaultPrevented: false, button: 0, preventDefault });

      expect(preventDefault).toHaveBeenCalledTimes(1);
      expect(visit).toHaveBeenCalledTimes(1);
      expect(visit.mock.calls[0]![0]).toBe('/ideas/1');

      // Updating source.args without calling updateModifier picks up the latest args on the next click.
      source1.args = { href: '/ideas/2', preserveScroll: true };
      const preventDefault2 = vi.fn();
      doc.dispatch('click', { target: first, defaultPrevented: false, button: 0, preventDefault: preventDefault2 });

      expect(preventDefault2).toHaveBeenCalledTimes(1);
      expect(visit).toHaveBeenCalledTimes(2);
      expect(visit.mock.calls[1]![0]).toBe('/ideas/2');
      expect((visit.mock.calls[1]![1] as { preserveScroll: boolean }).preserveScroll).toBe(true);

      // Modifier keys, non-primary button, defaultPrevented, and target="_blank" are not intercepted.
      const skippedPrevent = vi.fn();
      doc.dispatch('click', {
        target: first,
        defaultPrevented: false,
        metaKey: true,
        button: 0,
        preventDefault: skippedPrevent,
      });
      doc.dispatch('click', { target: first, defaultPrevented: false, button: 1, preventDefault: skippedPrevent });
      doc.dispatch('click', { target: first, defaultPrevented: true, button: 0, preventDefault: skippedPrevent });
      doc.dispatch('click', { target: second, defaultPrevented: false, button: 0, preventDefault: skippedPrevent });

      expect(skippedPrevent).not.toHaveBeenCalled();
      expect(visit).toHaveBeenCalledTimes(2);

      // Destroying the modifier unregisters the element from delegation.
      anchorLinkManager.destroyModifier(state1);
      anchorLinkManager.destroyModifier(state2);

      const afterDestroyPrevent = vi.fn();
      doc.dispatch('click', { target: first, defaultPrevented: false, button: 0, preventDefault: afterDestroyPrevent });

      expect(afterDestroyPrevent).not.toHaveBeenCalled();
      expect(visit).toHaveBeenCalledTimes(2);
    } finally {
      (globalThis as { HTMLElement?: unknown }).HTMLElement = originalHTMLElement;
    }
  });

  it('delegates plain {{inertia}} clicks through the same document listener and skips redundant href writes', () => {
    const originalHTMLElement = globalThis.HTMLElement;

    if (typeof globalThis.HTMLElement === 'undefined') {
      (globalThis as { HTMLElement?: unknown }).HTMLElement = class HTMLElement {};
    }

    try {
      const visit = vi.spyOn(router, 'visit').mockImplementation(() => {});
      const doc = createMockDocument();
      const target = {
        ...createAnchor(doc),
        getAttribute: (name: string) => (name === 'href' ? '/ideas/9' : null),
      } as unknown as HTMLElement & {
        setAttribute: ReturnType<typeof vi.fn>;
        addEventListener: ReturnType<typeof vi.fn>;
      };

      const modifier = new (
        inertia as unknown as new () => {
          install(element: HTMLElement, positional: unknown[], named: object): void;
          teardown(): void;
        }
      )();

      modifier.install(target, [], {});

      expect(doc.addEventListener).toHaveBeenCalledTimes(1);
      expect(target.addEventListener).not.toHaveBeenCalled();
      expect(target.setAttribute).not.toHaveBeenCalled();

      const preventDefault = vi.fn();
      doc.dispatch('click', { target, defaultPrevented: false, button: 0, preventDefault });

      expect(preventDefault).toHaveBeenCalledTimes(1);
      expect(visit).toHaveBeenCalledTimes(1);
      expect(visit.mock.calls[0]![0]).toBe('/ideas/9');

      modifier.teardown();

      const afterTeardownPrevent = vi.fn();
      doc.dispatch('click', { target, defaultPrevented: false, button: 0, preventDefault: afterTeardownPrevent });

      expect(afterTeardownPrevent).not.toHaveBeenCalled();
      expect(visit).toHaveBeenCalledTimes(1);
    } finally {
      (globalThis as { HTMLElement?: unknown }).HTMLElement = originalHTMLElement;
    }
  });

  it('delegates plain data-inertia-link anchors without any modifier and tracks href changes', () => {
    const originalHTMLElement = globalThis.HTMLElement;

    if (typeof globalThis.HTMLElement === 'undefined') {
      (globalThis as { HTMLElement?: unknown }).HTMLElement = class HTMLElement {};
    }

    try {
      const visit = vi.spyOn(router, 'visit').mockImplementation(() => {});
      const doc = createMockDocument();
      let href = '/items/10';
      const anchor = {
        ...createAnchor(doc),
        hasAttribute: (name: string) => name === 'data-inertia-link' || name === 'href',
        getAttribute: (name: string) => (name === 'href' ? href : name === 'data-inertia-link' ? '' : null),
      } as unknown as HTMLElement;

      expect(ensureDocumentDelegatedClick(doc as unknown as Document)).toBe(true);
      expect(doc.addEventListener).toHaveBeenCalledTimes(1);

      const prevent1 = vi.fn();
      doc.dispatch('click', { target: anchor, defaultPrevented: false, button: 0, preventDefault: prevent1 });
      expect(prevent1).toHaveBeenCalledTimes(1);
      expect(visit).toHaveBeenCalledTimes(1);
      expect(visit.mock.calls[0]![0]).toBe('/items/10');

      // Dynamic href updates on the same element are picked up on the next click.
      href = '/items/20';
      const prevent2 = vi.fn();
      doc.dispatch('click', { target: anchor, defaultPrevented: false, button: 0, preventDefault: prevent2 });
      expect(prevent2).toHaveBeenCalledTimes(1);
      expect(visit).toHaveBeenCalledTimes(2);
      expect(visit.mock.calls[1]![0]).toBe('/items/20');

      // Cmd/Ctrl-click still falls through to browser default.
      const skipped = vi.fn();
      doc.dispatch('click', {
        target: anchor,
        defaultPrevented: false,
        button: 0,
        metaKey: true,
        preventDefault: skipped,
      });
      expect(skipped).not.toHaveBeenCalled();
      expect(visit).toHaveBeenCalledTimes(2);
    } finally {
      (globalThis as { HTMLElement?: unknown }).HTMLElement = originalHTMLElement;
    }
  });
});
