import { Link } from 'inertia-ember';

const FEATURES = [
  {
    title: 'Infinite scroll and filters',
    href: '/ideas',
    body: 'The list loads 12 ideas at a time as you scroll. Search and category chips change the query with partial reloads, and the grid or list choice survives the back button.',
    uses: ['<InfiniteScroll>', 'router.get', 'useRemember', '<Link @only>'],
  },
  {
    title: 'Deferred and lazy props',
    href: '/ideas/1',
    body: 'An idea renders at once. Similar ideas arrive a moment later, and comments load only when you scroll down to them.',
    uses: ['<Deferred>', '<WhenVisible>', 'inertia::defer', 'inertia::optional'],
  },
  {
    title: 'Forms and validation',
    href: '/ideas/new',
    body: 'Submit an empty form to see Laravel Rust’s errors land on each field. A good one redirects with a toast.',
    uses: ['<Form>', 'useForm', '{{bind}}', 'flash'],
  },
  {
    title: 'Polling',
    href: '/dashboard',
    body: 'The numbers refresh every two seconds with a partial reload that only asks for stats. The tab title follows the votes.',
    uses: ['usePoll', '<Head>', 'inertia::lazy'],
  },
];

<template>
  <section class='mb-14 grid gap-10 lg:grid-cols-[1.2fr_1fr] lg:items-center'>
    <div>
      <p
        class='mb-3 inline-flex items-center gap-2 rounded-full bg-white px-3 py-1 text-xs font-medium text-stone-600 shadow-sm ring-1 ring-stone-200'
      >
        <span class='size-1.5 rounded-full bg-[#e04e39]'></span>
        The Ember adapter for Inertia v3
      </p>
      <h1 class='text-4xl font-semibold tracking-tight text-balance sm:text-5xl'>
        Ember pages,
        <span class='font-serif font-normal text-[#e04e39] italic'>server-side</span>
        routing.
      </h1>
      <p class='mt-4 max-w-xl text-lg text-stone-600'>
        This demo runs on Laravel Rust. Each handler returns a page name and its props, and inertia-ember renders a
        <code class='rounded bg-stone-100 px-1 text-base'>.gjs</code>
        component with them. No API, no client router, no store.
      </p>
      <div class='mt-6 flex flex-wrap gap-3'>
        <Link
          @href='/ideas'
          @prefetch='mount'
          class='inline-flex items-center gap-2 rounded-lg bg-stone-900 px-4 py-2.5 text-sm font-medium text-white shadow-sm hover:bg-stone-700'
        >Browse {{@props.ideas}} ideas →</Link>
        <Link
          @href='/ideas/new'
          class='inline-flex items-center gap-2 rounded-lg border border-stone-300 bg-white px-4 py-2.5 text-sm font-medium shadow-sm hover:bg-stone-50'
        >Post one</Link>
      </div>
    </div>

    <figure class='overflow-hidden rounded-2xl bg-stone-900 text-sm text-stone-100 shadow-xl'>
      <figcaption class='border-b border-white/10 px-4 py-2 font-mono text-xs text-stone-400'>
        resources/js/pages/Ideas/Show.gjs
      </figcaption>
      <pre class='overflow-x-auto p-4 font-mono text-[13px] leading-relaxed'><code>&lt;template&gt;
          &lt;h1&gt;&#123;&#123;@props.idea.title&#125;&#125;&lt;/h1&gt; &lt;Deferred @data="similar"&gt;
          &lt;:default&gt;…&lt;/:default&gt; &lt;:fallback&gt;&lt;Skeleton /&gt;&lt;/:fallback&gt; &lt;/Deferred&gt;
          &lt;Link @href=&#123;&#123;this.voteUrl&#125;&#125; @method="post"
          @preserveScroll=&#123;&#123;true&#125;&#125;&gt; Vote &lt;/Link&gt; &lt;/template&gt;</code></pre>
    </figure>
  </section>

  <section>
    <h2 class='mb-4 text-sm font-semibold tracking-wider text-stone-500 uppercase'>Try each feature</h2>
    <div class='grid gap-4 sm:grid-cols-2'>
      {{#each FEATURES as |feature|}}
        <Link
          @href={{feature.href}}
          @prefetch={{true}}
          class='group rounded-2xl bg-white p-5 shadow-sm ring-1 ring-stone-200 transition hover:-translate-y-0.5 hover:shadow-md'
        >
          <h3 class='flex items-center justify-between font-semibold'>
            {{feature.title}}
            <span class='text-stone-400 transition group-hover:translate-x-1 group-hover:text-stone-900'>→</span>
          </h3>
          <p class='mt-2 text-sm text-stone-600'>{{feature.body}}</p>
          <ul class='mt-4 flex flex-wrap gap-1.5'>
            {{#each feature.uses as |use|}}
              <li class='rounded-md bg-stone-100 px-1.5 py-0.5 font-mono text-xs text-stone-700'>{{use}}</li>
            {{/each}}
          </ul>
        </Link>
      {{/each}}
    </div>
  </section>

  <p class='mt-10 text-sm text-stone-500'>
    {{@props.ideas}}
    ideas and
    {{@props.comments}}
    comments in this SQLite database. The layout above stays mounted while you move between pages; its clock proves it.
  </p>
</template>
