import Component from '@glimmer/component';
import type Owner from '@ember/owner';
import { registerDestructor } from '@ember/destroyable';

import { isServerRendering, markServerHead } from '../-private/environment.ts';
import type { AttrValue, ModifierLike } from '@glint/template';

import { defineModifier } from '../-private/modifier.ts';
import { getHeadManager } from '../head-manager.ts';

declare global {
  // `head-key` marks tags in <Head> that replace each other (a page's description over the layout's).
  interface GlobalHTMLAttributes {
    ['head-key']: AttrValue;
  }
}

type Receive = (elements: string[], title: string | undefined) => void;

function escape(value: unknown): string {
  return String(value).replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
}

function serialize(container: Element): string[] {
  return [...container.children].map((element) => {
    const clone = element.cloneNode(true) as Element;

    if (!clone.hasAttribute('data-inertia')) {
      const key = clone.getAttribute('head-key');
      clone.removeAttribute('head-key');
      clone.setAttribute('data-inertia', key ?? '');
    }

    return clone.outerHTML;
  });
}

class Collect {
  element!: Element;
  receive!: Receive;
  title: string | undefined;
  observer: MutationObserver | undefined;

  install(element: Element, positional: unknown[]): void {
    const [receive, title] = positional as [Receive, string | undefined];
    this.element = element;
    this.receive = receive;
    this.observer = new MutationObserver(() => this.receive(serialize(element), this.title));
    this.observer.observe(element, { childList: true, subtree: true, attributes: true, characterData: true });
    this.update([receive, title]);
  }

  // Runs again when @title changes.
  update(positional: unknown[]): void {
    const [receive, title] = positional as [Receive, string | undefined];
    this.receive = receive;
    this.title = title;
    receive(serialize(this.element), title);
  }

  teardown(): void {
    this.observer?.disconnect();
  }
}

const collect = defineModifier(Collect) as unknown as ModifierLike<{
  Element: Element;
  Args: { Positional: [receive: Receive, title: string | undefined] };
}>;

/**
 * Sets the page's `<title>` and other head tags while the page is shown:
 *
 *   <Head @title="Posts">
 *     <meta name="description" content="Everything we wrote" head-key="description" />
 *   </Head>
 *
 * Tags with the same `head-key` replace each other, so a page can override what a layout set.
 */
export interface HeadSignature {
  Args: {
    /** The page's `<title>`, run through `createInertiaApp`'s `title` callback. */
    title?: string;
  };
  Blocks: { default: [] };
}

export default class Head extends Component<HeadSignature> {
  // On the server the tags are read from the rendered markup instead (see inertia-ember/server).
  provider = isServerRendering() ? null : getHeadManager().createProvider();

  constructor(owner: Owner, args: HeadSignature['Args']) {
    super(owner, args);

    if (isServerRendering()) {
      markServerHead();
    } else {
      registerDestructor(this, () => this.provider?.disconnect());
    }
  }

  receive = (elements: string[], title: string | undefined): void => {
    const hasTitle = elements.some((element) => element.startsWith('<title'));
    const titleElement = title && !hasTitle ? [`<title data-inertia="">${escape(title)}</title>`] : [];
    this.provider?.update([...elements, ...titleElement]);
  };

  <template>
    <inertia-head hidden data-title={{@title}} {{collect this.receive @title}}>{{yield}}</inertia-head>
  </template>
}
