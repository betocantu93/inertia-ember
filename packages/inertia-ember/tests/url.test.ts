import { mergeDataIntoQueryString as core } from '@inertiajs/core';
import { describe, expect, it } from 'vitest';

import { mergeDataIntoQueryString } from '../src/-private/url.ts';

const HREFS = [
  // Plain paths, which skip parsing.
  '/',
  '/items/1',
  '/items/1/',
  '/a-b_c.d~e',
  '/items?page=2',
  '/items?page=2&sort=-votes',
  '/items?filter[tag]=a',
  '/items#top',
  '/items?page=2#top',
  '/%E2%9C%93',
  '/a:b@c!$&()*+,;=',
  '/items?q=a/b?c',
  "/items#it's",
  // Ones that `new URL()` changes, which must still go through it.
  '',
  '//example.com/a',
  'https://example.com/a?b=1#c',
  'items/1',
  './items',
  '../items',
  '?page=2',
  '#top',
  '/a/./b',
  '/a/../b',
  '/a/.',
  '/a/..',
  '/a b',
  '/a"b',
  '/a<b>',
  '/a`b',
  '/a{b}',
  '/a|b',
  '/a^b',
  '/a[b]',
  '/a\\b',
  '/ä',
  '/a%',
  '/a%zz',
  '/a%2',
  '/items?',
  '/items#',
  '/items?#',
  "/items?q=it's",
  '/items?q=a b',
  '/items?q=a"b',
  '/items?q=<b>',
  '/items#a b',
  '/items#a`b',
  '/a?b#c#d',
  '/a\tb',
  '/a\nb',
  ' /a',
  '/a ',
];

describe('mergeDataIntoQueryString', () => {
  for (const href of HREFS) {
    it(`gives what Inertia gives for ${JSON.stringify(href)}`, () => {
      for (const method of ['get', 'post'] as const) {
        expect(mergeDataIntoQueryString(method, href, {})).toEqual(core(method, href, {}));
        expect(mergeDataIntoQueryString(method, href, { page: 3, tags: ['a', 'b'] })).toEqual(
          core(method, href, { page: 3, tags: ['a', 'b'] }),
        );
        expect(mergeDataIntoQueryString(method, href, { tags: ['a'] }, 'indices')).toEqual(
          core(method, href, { tags: ['a'] }, 'indices'),
        );
      }
    });
  }

  it("doesn't parse a plain path", () => {
    const original = globalThis.URL;
    let parsed = 0;
    globalThis.URL = class extends original {
      constructor(...args: ConstructorParameters<typeof URL>) {
        super(...args);
        parsed++;
      }
    };
    try {
      mergeDataIntoQueryString('get', '/items/1', {});
      mergeDataIntoQueryString('get', '/items?page=2#top', {});
      mergeDataIntoQueryString('post', '/items', { title: 'x' });
      expect(parsed).toBe(0);
      mergeDataIntoQueryString('get', '/items', { page: 2 });
      mergeDataIntoQueryString('get', '/a/../b', {});
      expect(parsed).toBe(2);
    } finally {
      globalThis.URL = original;
    }
  });

  it('returns the data object itself when it merges nothing', () => {
    const data = { title: 'x' };
    expect(mergeDataIntoQueryString('post', '/items', data)[1]).toBe(data);
    expect(mergeDataIntoQueryString('post', '/items', data)[1]).toBe(core('post', '/items', data)[1]);
  });

  it('leaves FormData out of the query string', () => {
    const data = new FormData();
    data.append('a', '1');
    expect(mergeDataIntoQueryString('get', '/items', data)).toEqual(core('get', '/items', data));
  });
});
