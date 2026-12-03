import { serializeBuilder } from '@glimmer/node';
import createDocument from '@simple-dom/document';
import HTMLSerializer from '@simple-dom/serializer';
import voidMap from '@simple-dom/void-map';
import type { TOC } from '@ember/component/template-only';
import { describe, expect, it } from 'vitest';

import { renderWith } from '../src/-private/renderer.ts';

if (typeof globalThis.Element === 'undefined') {
  (globalThis as { Element?: unknown }).Element = class Element {};
}

const Greeting: TOC<{ Args: { name?: string } }> = <template>
  <h1>Hola {{@name}}</h1>{{#if @name}}<p>con nombre</p>{{/if}}
</template>;

// renderWith reaches into private Ember API (`@ember/-internals/glimmer`). If an Ember release changes it, this
// test is the one that says so.
describe('renderWith (private Renderer API)', () => {
  it('serializes with rehydration markers', () => {
    const document = createDocument();
    const root = document.createElement('div');

    const result = renderWith(serializeBuilder, Greeting, {
      into: root as unknown as Element,
      args: { name: 'Beto' },
      document: document as unknown as Document,
      env: { isInteractive: false, hasDOM: false },
    });
    const html = new HTMLSerializer(voidMap).serializeChildren(root);
    result.destroy();

    // Block markers around every dynamic part: what Glimmer's rehydrationBuilder walks in the browser.
    expect(html).toBe(
      '<!--%+b:0%--><!--%+b:1%--><h1>Hola <!--%+b:2%-->Beto<!--%-b:2%--></h1>' +
        '<!--%+b:2%--><p>con nombre</p><!--%-b:2%--><!--%-b:1%--><!--%-b:0%-->',
    );
  });
});
