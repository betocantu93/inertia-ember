import { array, hash } from '@ember/helper';
import { router } from '@inertiajs/core';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { Link, WhenVisible } from '../src/index.ts';
import inertia from '../src/modifiers/inertia.ts';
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
});
