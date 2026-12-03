import type { TOC } from '@ember/component/template-only';
import { Link, type PageSignature } from 'inertia-ember';

type Props = { error: { status: number; message: string } };

export default <template>
  <div class='mx-auto max-w-md py-16 text-center'>
    <p class='font-mono text-6xl font-semibold text-[#e04e39]' data-test-status>{{@props.error.status}}</p>
    <h1 class='mt-4 text-2xl font-semibold'>{{@props.error.message}}</h1>
    <p class='mt-2 text-stone-600'>Laravel Rust rendered this error through the Inertia <code>Error</code> page.</p>
    <Link @href='/' class='mt-8 inline-block rounded-lg bg-stone-900 px-4 py-2 text-sm font-medium text-white'>Back home</Link>
  </div>
</template> satisfies TOC<PageSignature<Props>>;
