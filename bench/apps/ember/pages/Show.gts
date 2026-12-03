import type { TOC } from '@ember/component/template-only';
import { Link, type PageSignature } from 'inertia-ember';

import type { ShowProps } from '../../shared/types.ts';
import { mounted } from '../mounted.ts';

const Show: TOC<PageSignature<ShowProps>> = <template>
  <main {{mounted}}>
    <h1 id='show-title'>{{@props.item.title}}</h1>
    <p>{{@props.item.category}} · {{@props.item.votes}} votes</p>
    <Link id='back' @href={{@props.back}}>Back</Link>
  </main>
</template>;

export default Show;
