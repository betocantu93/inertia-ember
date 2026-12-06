// A plain Ember component, compiled by the plugin under Vitest and rendered to HTML on the server: no ember-cli, no
// Inertia.
import Component from '@glimmer/component';
import { tracked } from '@glimmer/tracking';
import { renderComponent } from '@ember/renderer';
import createDocument from '@simple-dom/document';
import Serializer from '@simple-dom/serializer';
import voidMap from '@simple-dom/void-map';
import { describe, expect, it } from 'vitest';

class Counter extends Component<{ Args: { label: string } }> {
  @tracked count = 1;

  get double() {
    return this.count * 2;
  }

  <template>
    <p class='counter'>
      {{@label}}:
      {{this.count}}
      ×2 =
      {{this.double}}
    </p>
    <pre>  keep
    this</pre>
  </template>
}

// renderComponent checks `into instanceof Element`, a global Node doesn't have.
globalThis.Element ??= class {} as never;

function render(component: object, args: Record<string, unknown>) {
  const document = createDocument();
  const root = document.createElement('div');
  const result = renderComponent(component, {
    into: root as never,
    args,
    env: { isInteractive: false, hasDOM: false, document },
  });
  const html = new Serializer(voidMap).serializeChildren(root);
  result.destroy();
  return html;
}

describe('compiled .gts', () => {
  it('renders a component with decorators and a getter', () => {
    expect(render(Counter, { label: 'Clicks' })).toContain('Clicks: 1 ×2 = 2');
  });

  it('condenses indentation between lines and keeps <pre> as written', () => {
    const html = render(Counter, { label: 'x' });
    expect(html).not.toMatch(/\n\s+x:/);
    // content-tag dedents the whole <template> first; the condense pass leaves <pre> alone after that.
    expect(html).toContain('<pre>  keep\nthis</pre>');
    expect(html).toContain('<p class="counter">x: 1 ×2 = 2</p>');
  });
});
