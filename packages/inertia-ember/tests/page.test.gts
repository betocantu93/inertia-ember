import Component from '@glimmer/component';
import type { TOC } from '@ember/component/template-only';
import { renderComponent } from '@ember/renderer';
import { run } from '@ember/runloop';
import { createCache, getValue } from '@glimmer/tracking/primitives/cache';
import { type FlashData, type Page, router } from '@inertiajs/core';
import createDocument from '@simple-dom/document';
import HTMLSerializer from '@simple-dom/serializer';
import voidMap from '@simple-dom/void-map';
import { isPlainObject } from 'es-toolkit';
import { afterEach, describe, expect, it, vi } from 'vitest';

import App, { type InertiaAppSignature } from '../src/components/app.gts';
import { resetLayoutProps, setLayoutProps } from '../src/layout-props.ts';
import { page, setFlash, setPage } from '../src/page.ts';
import { renderToString } from '../src/server.ts';

afterEach(() => {
  vi.restoreAllMocks();
  resetLayoutProps();
});

const makePage = (overrides: Partial<Page> = {}): Page =>
  ({
    component: 'Ideas/Index',
    props: { errors: {} },
    url: '/ideas',
    version: '1',
    clearHistory: false,
    encryptHistory: false,
    flash: {},
    rescuedProps: [],
    ...overrides,
  }) as unknown as Page;

const strip = (html: string): string => html.replace(/<!--%[^%]*%-->/g, '').trim();

describe('granular page tracking', () => {
  it('tracks page fields, page.props, and page.flash per key', () => {
    const auth = { user: { name: 'Beto' } };
    const comments1 = ['first'];
    const comments2 = ['first', 'second'];

    setPage(makePage({ url: '/ideas', props: { errors: {}, auth, comments: comments1 }, flash: {} }));

    let authReads = 0;
    let commentsReads = 0;
    let urlReads = 0;
    let toastReads = 0;
    let deferredReads = 0;
    let keysReads = 0;

    const authCache = createCache(() => {
      authReads++;
      return (page.props as Record<string, unknown>).auth;
    });
    const commentsCache = createCache(() => {
      commentsReads++;
      return (page.props as Record<string, unknown>).comments;
    });
    const urlCache = createCache(() => {
      urlReads++;
      return page.url;
    });
    const toastCache = createCache(() => {
      toastReads++;
      return (page.flash as Record<string, unknown>).toast;
    });
    const deferredCache = createCache(() => {
      deferredReads++;
      return (page.props as Record<string, unknown>).stats;
    });
    const keysCache = createCache(() => {
      keysReads++;
      return Object.keys(page.props);
    });

    expect(getValue(authCache)).toBe(auth);
    expect(getValue(commentsCache)).toBe(comments1);
    expect(getValue(urlCache)).toBe('/ideas');
    expect(getValue(toastCache)).toBeUndefined();
    expect(getValue(deferredCache)).toBeUndefined();
    expect(getValue(keysCache)).toEqual(['errors', 'auth', 'comments']);

    // Partial reload: only `comments` changes; `auth`, `url`, `flash`, and `stats` stay untouched.
    setPage(makePage({ url: '/ideas', props: { errors: {}, auth, comments: comments2 }, flash: {} }));

    expect(getValue(authCache)).toBe(auth);
    expect(getValue(commentsCache)).toBe(comments2);
    expect(getValue(urlCache)).toBe('/ideas');
    expect(getValue(toastCache)).toBeUndefined();
    expect(getValue(deferredCache)).toBeUndefined();

    expect(authReads).toBe(1);
    expect(commentsReads).toBe(2);
    expect(urlReads).toBe(1);
    expect(toastReads).toBe(1);
    expect(deferredReads).toBe(1);

    // Flash update: only `flash.toast` invalidates.
    setFlash({ toast: 'Saved!' });

    expect(getValue(toastCache)).toBe('Saved!');
    expect(getValue(authCache)).toBe(auth);
    expect(getValue(commentsCache)).toBe(comments2);
    expect(getValue(urlCache)).toBe('/ideas');

    expect(toastReads).toBe(2);
    expect(authReads).toBe(1);
    expect(commentsReads).toBe(2);
    expect(urlReads).toBe(1);

    // Deferred prop arrives and an old prop is removed on navigation.
    setPage(
      makePage({ url: '/ideas/1', props: { errors: {}, auth, stats: { count: 5 } }, flash: { toast: 'Saved!' } }),
    );

    expect(getValue(authCache)).toBe(auth);
    expect(getValue(commentsCache)).toBeUndefined();
    expect('comments' in page.props).toBe(false);
    expect(getValue(urlCache)).toBe('/ideas/1');
    expect(getValue(toastCache)).toBe('Saved!');
    expect(getValue(deferredCache)).toEqual({ count: 5 });
    expect(getValue(keysCache)).toEqual(['errors', 'auth', 'stats']);

    expect(authReads).toBe(1);
    expect(commentsReads).toBe(3);
    expect(urlReads).toBe(2);
    expect(toastReads).toBe(2);
    expect(deferredReads).toBe(2);
    expect(keysReads).toBeGreaterThan(1);
  });

  it('keeps page, page.props, and page.flash read-only and plain-object compatible', () => {
    setPage(makePage({ props: { errors: {}, count: 1 }, flash: { notice: 'hi' } }));

    expect(isPlainObject(page.props)).toBe(true);
    expect({ ...page.props }).toEqual({ errors: {}, count: 1 });
    expect(JSON.stringify(page.props)).toBe('{"errors":{},"count":1}');

    expect(() => {
      (page as unknown as Record<string, unknown>).url = '/other';
    }).toThrow('[inertia-ember] The page is read-only');
    expect(() => {
      (page.props as Record<string, unknown>).count = 2;
    }).toThrow('[inertia-ember] The page is read-only');
    expect(() => {
      delete (page.props as Record<string, unknown>).count;
    }).toThrow('[inertia-ember] The page is read-only');
    expect(() => {
      (page.flash as Record<string, unknown>).notice = 'bye';
    }).toThrow('[inertia-ember] The page is read-only');
  });
});

describe('InertiaApp granular updates', () => {
  it('avoids invalidating unchanged layout/page props on partial reload and flash', async () => {
    const auth = { user: { name: 'Beto' } };
    let layoutAuthEvaluations = 0;
    let layoutTitleEvaluations = 0;
    let pageCommentsEvaluations = 0;
    let pageMounts = 0;
    let flashEvaluations = 0;

    class Layout extends Component<{
      Args: { props: Record<string, unknown>; name?: string };
      Blocks: { default: [] };
    }> {
      get userName(): string {
        layoutAuthEvaluations++;
        return (this.args.props.auth as { user: { name: string } }).user.name;
      }

      get title(): string {
        layoutTitleEvaluations++;
        return String(this.args.props.title ?? '');
      }

      get toast(): string {
        flashEvaluations++;
        return String((page.flash as Record<string, unknown>).toast ?? '');
      }

      <template>
        <main data-user={{this.userName}} data-title={{this.title}} data-toast={{this.toast}}>{{yield}}</main>
      </template>
    }

    class IdeasPage extends Component<{ Args: { props: Record<string, unknown> } }> {
      static layout = Layout;

      constructor(owner: never, args: { props: Record<string, unknown> }) {
        super(owner, args);
        pageMounts++;
      }

      get commentCount(): number {
        pageCommentsEvaluations++;
        return (this.args.props.comments as string[]).length;
      }

      <template>
        <p>{{this.commentCount}}</p>
      </template>
    }

    let capturedSwap:
      ((params: { component: unknown; page: Page; preserveState: boolean }) => Promise<void>) | undefined;
    let capturedOnFlash: ((flash: FlashData) => void) | undefined;

    vi.spyOn(router, 'init').mockImplementation(({ swapComponent, onFlash }) => {
      capturedSwap = swapComponent as typeof capturedSwap;
      capturedOnFlash = onFlash;
    });

    const doc = createDocument();
    const root = doc.createElement('div');
    const serializer = new HTMLSerializer(voidMap);
    const initialPage = makePage({ props: { errors: {}, auth, title: 'Initial', comments: ['a'] } });

    const rendered = run(() =>
      renderComponent(App, {
        into: root as never,
        env: { isInteractive: false, document: doc },
        args: {
          initialPage,
          initialComponent: IdeasPage,
          resolveComponent: () => IdeasPage,
        } satisfies InertiaAppSignature['Args'],
      }),
    );

    try {
      expect(serializer.serializeChildren(root)).toContain('data-user="Beto"');
      expect(serializer.serializeChildren(root)).toContain('data-title="Initial"');
      expect(serializer.serializeChildren(root)).toContain('<p>1</p>');
      expect(pageMounts).toBe(1);
      expect(layoutAuthEvaluations).toBe(1);
      expect(layoutTitleEvaluations).toBe(1);
      expect(pageCommentsEvaluations).toBe(1);
      expect(flashEvaluations).toBe(1);

      // Partial reload (`preserveState: true`, same component): only `comments` updates.
      await run(async () => {
        await capturedSwap!({
          component: IdeasPage,
          page: makePage({ props: { errors: {}, auth, title: 'Initial', comments: ['a', 'b'] } }),
          preserveState: true,
        });
      });

      expect(serializer.serializeChildren(root)).toContain('<p>2</p>');
      expect(pageMounts).toBe(1);
      expect(layoutAuthEvaluations).toBe(1);
      expect(layoutTitleEvaluations).toBe(1);
      expect(pageCommentsEvaluations).toBe(2);
      expect(flashEvaluations).toBe(1);

      // `onFlash`: only `page.flash.toast` updates.
      run(() => capturedOnFlash!({ toast: 'Updated' } as FlashData));

      expect(serializer.serializeChildren(root)).toContain('data-toast="Updated"');
      expect(layoutAuthEvaluations).toBe(1);
      expect(layoutTitleEvaluations).toBe(1);
      expect(pageCommentsEvaluations).toBe(2);
      expect(flashEvaluations).toBe(2);

      // `setLayoutProps`: updates layout's `@props.title` without remounting or touching `auth`/`comments`.
      setLayoutProps({ title: 'Override' } as never);
      await Promise.resolve();
      run(() => {});

      expect(serializer.serializeChildren(root)).toContain('data-title="Override"');
      expect(pageMounts).toBe(1);
      expect(layoutAuthEvaluations).toBe(1);
      expect(layoutTitleEvaluations).toBe(2);
      expect(pageCommentsEvaluations).toBe(2);

      // Full navigation (`preserveState: false`): remounts page component and resets layout props.
      await run(async () => {
        await capturedSwap!({
          component: IdeasPage,
          page: makePage({ url: '/ideas/2', props: { errors: {}, auth, title: 'Second', comments: ['c'] } }),
          preserveState: false,
        });
      });

      expect(serializer.serializeChildren(root)).toContain('data-title="Second"');
      expect(serializer.serializeChildren(root)).toContain('<p>1</p>');
      expect(pageMounts).toBe(2);
    } finally {
      run(() => rendered.destroy());
    }
  });

  it('does not leak props between back-to-back SSR renders', () => {
    const Show: TOC<{ Args: { props: { greeting: string; secret?: string } } }> = <template>
      <p>{{@props.greeting}}|{{@props.secret}}|{{page.url}}</p>
    </template>;

    const first = strip(
      renderToString(App, {
        args: {
          initialPage: makePage({ url: '/one', props: { errors: {}, greeting: 'Hola', secret: 'leaked' } }),
          initialComponent: Show,
          resolveComponent: () => Show,
        },
      }).body,
    );

    const second = strip(
      renderToString(App, {
        args: {
          initialPage: makePage({ url: '/two', props: { errors: {}, greeting: 'Adios' } }),
          initialComponent: Show,
          resolveComponent: () => Show,
        },
      }).body,
    );

    expect(first).toBe('<p>Hola|leaked|/one</p>');
    expect(second).toBe('<p>Adios||/two</p>');
  });
});
