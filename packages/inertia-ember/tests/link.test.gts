import { array, hash } from '@ember/helper';
import { router } from '@inertiajs/core';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { Link, WhenVisible } from '../src/index.ts';
import inertia, { linkModifier } from '../src/modifiers/inertia.ts';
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
