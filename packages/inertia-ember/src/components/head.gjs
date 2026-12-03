import Component from '@glimmer/component';
import { registerDestructor } from '@ember/destroyable';

import { isServerRendering } from '../-private/environment.js';
import { defineModifier } from '../-private/modifier.js';
import { getHeadManager } from '../head-manager.js';

function escape(value) {
  return String(value).replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
}

function serialize(container) {
  return [...container.children].map((element) => {
    const clone = element.cloneNode(true);

    if (!clone.hasAttribute('data-inertia')) {
      const key = clone.getAttribute('head-key');
      clone.removeAttribute('head-key');
      clone.setAttribute('data-inertia', key ?? '');
    }

    return clone.outerHTML;
  });
}

class Collect {
  install(element, [receive, title]) {
    this.element = element;
    this.receive = receive;
    this.observer = new MutationObserver(() => this.receive(serialize(element), this.title));
    this.observer.observe(element, { childList: true, subtree: true, attributes: true, characterData: true });
    this.update([receive, title]);
  }

  // Runs again when @title changes.
  update([receive, title]) {
    this.receive = receive;
    this.title = title;
    receive(serialize(this.element), title);
  }

  teardown() {
    this.observer?.disconnect();
  }
}

const collect = defineModifier(Collect);

/**
 * Sets the page's `<title>` and other head tags while the page is shown:
 *
 *   <Head @title="Posts">
 *     <meta name="description" content="Everything we wrote" head-key="description" />
 *   </Head>
 *
 * Tags with the same `head-key` replace each other, so a page can override what a layout set.
 */
export default class Head extends Component {
  // On the server the tags are read from the rendered markup instead (see inertia-ember/server).
  provider = isServerRendering() ? null : getHeadManager().createProvider();

  constructor(owner, args) {
    super(owner, args);
    registerDestructor(this, () => this.provider?.disconnect());
  }

  receive = (elements, title) => {
    const hasTitle = elements.some((element) => element.startsWith('<title'));
    const titleElement = title && !hasTitle ? [`<title data-inertia="">${escape(title)}</title>`] : [];
    this.provider.update([...elements, ...titleElement]);
  };

  <template>
    <inertia-head hidden data-title={{@title}} {{collect this.receive @title}}>{{yield}}</inertia-head>
  </template>
}
