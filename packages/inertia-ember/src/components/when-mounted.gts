import Component from '@glimmer/component';

import { isServerRendering } from '../-private/environment.ts';

/**
 * Content that only renders in the browser, such as a chart or anything that reads `window`. During server
 * rendering the `<:fallback>` block renders instead:
 *
 *   <WhenMounted>
 *     <:default><Chart @data={{@props.sales}} /></:default>
 *     <:fallback><Skeleton /></:fallback>
 *   </WhenMounted>
 */
export interface WhenMountedSignature {
  Blocks: { default: []; fallback: [] };
}

export default class WhenMounted extends Component<WhenMountedSignature> {
  mounted = !isServerRendering();

  <template>
    {{#if this.mounted}}
      {{yield}}
    {{else}}
      {{yield to='fallback'}}
    {{/if}}
  </template>
}
