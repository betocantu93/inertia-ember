import type { TOC } from '@ember/component/template-only';

const COLORS: Record<string, string> = {
  frontend: 'bg-orange-100 text-orange-800',
  backend: 'bg-sky-100 text-sky-800',
  dx: 'bg-violet-100 text-violet-800',
  community: 'bg-emerald-100 text-emerald-800',
};

const colorFor = (category: string): string => COLORS[category] ?? 'bg-stone-100 text-stone-700';

export const CategoryBadge: TOC<{ Args: { category: string } }> = <template>
  <span class='inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium {{colorFor @category}}'>
    {{@category}}
  </span>
</template>;

export const Skeleton: TOC<object> = <template>
  <div class='animate-pulse space-y-2' aria-hidden='true' data-test-skeleton>
    <div class='h-4 w-2/3 rounded bg-stone-200'></div>
    <div class='h-3 w-full rounded bg-stone-200'></div>
    <div class='h-3 w-5/6 rounded bg-stone-200'></div>
  </div>
</template>;

export const FieldError: TOC<{ Args: { field: string; message: string | undefined } }> = <template>
  {{#if @message}}
    <p class='mt-1 text-sm text-red-600' data-test-error={{@field}}>{{@message}}</p>
  {{/if}}
</template>;

export const PageHeader: TOC<{
  Args: { eyebrow?: string; title: string; lead?: string };
  Blocks: { default: [] };
}> = <template>
  <div class='mb-8 flex flex-wrap items-end justify-between gap-4'>
    <div>
      {{#if @eyebrow}}
        <p class='mb-1 text-xs font-semibold tracking-wider text-[#c43f2c] uppercase'>{{@eyebrow}}</p>
      {{/if}}
      <h1 class='text-3xl font-semibold tracking-tight text-balance sm:text-4xl'>{{@title}}</h1>
      {{#if @lead}}
        <p class='mt-2 max-w-2xl text-stone-600'>{{@lead}}</p>
      {{/if}}
    </div>
    {{yield}}
  </div>
</template>;

export const inputClass =
  'block w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-base shadow-sm focus:border-stone-900 focus:ring-2 focus:ring-stone-900/10 focus:outline-none sm:text-sm';

export const buttonClass =
  'inline-flex items-center justify-center gap-2 rounded-lg bg-stone-900 px-4 py-2 text-sm font-medium text-white shadow-sm transition hover:bg-stone-700 disabled:cursor-not-allowed disabled:opacity-50';

export const secondaryButtonClass =
  'inline-flex items-center justify-center gap-2 rounded-lg border border-stone-300 bg-white px-4 py-2 text-sm font-medium text-stone-700 shadow-sm transition hover:bg-stone-50 disabled:opacity-50';

// A field's Precognition state: a check once the server accepted it.
export const ValidMark: TOC<{ Args: { field: string; valid: boolean } }> = <template>
  {{#if @valid}}
    <span class='text-xs font-medium text-emerald-700' data-test-valid={{@field}}>✓ Looks good</span>
  {{/if}}
</template>;
