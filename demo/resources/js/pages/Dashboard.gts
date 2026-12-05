import Component from '@glimmer/component';
import { array } from '@ember/helper';
import { on } from '@ember/modifier';
import { Head, Link, type PageSignature, usePoll } from 'inertia-ember';

import { CategoryBadge, PageHeader, secondaryButtonClass } from '../components/ui.gts';
import type { Idea } from '../types.ts';

interface Stats {
  ideas: number;
  comments: number;
  votes: number;
  top: Idea[];
  serverTime: string;
}

const time = (value: string | undefined): string => (value ? new Date(value).toLocaleTimeString() : '—');

export default class Dashboard extends Component<PageSignature<{ stats: Stats }>> {
  // A partial reload of `stats` every two seconds, stopped when the page goes away.
  poll = usePoll(this, 2000, { only: ['stats'] });

  get stats(): Stats {
    return this.args.props.stats;
  }

  get title(): string {
    return `${this.stats.votes} votes · Live`;
  }

  toggle = () => {
    if (this.poll.polling) {
      this.poll.stop();
    } else {
      this.poll.start();
    }
  };

  <template>
    <Head @title={{this.title}}>
      <meta name='description' content='Live numbers from the ideas board' head-key='description' />
    </Head>

    <PageHeader
      @eyebrow='usePoll · <Head>'
      @title='Live'
      @lead='Refreshes every two seconds with a partial reload of one lazy prop. Watch the tab title too.'
    >
      <div class='flex flex-wrap gap-2'>
        <button type='button' class={{secondaryButtonClass}} data-test-toggle {{on 'click' this.toggle}}>
          <span
            class='size-2 rounded-full {{if this.poll.polling "animate-pulse bg-emerald-500" "bg-stone-400"}}'
          ></span>
          {{if this.poll.polling 'Polling' 'Paused'}}
        </button>
        <Link
          @href='/dashboard/simulate'
          @method='post'
          @preserveScroll={{true}}
          @only={{array 'stats'}}
          class='rounded-lg bg-[#c43f2c] px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-[#a83524]'
          data-test-simulate
        >+10 random votes</Link>
      </div>
    </PageHeader>

    <dl class='grid grid-cols-2 gap-4 lg:grid-cols-4'>
      <div class='rounded-2xl bg-white p-5 shadow-sm ring-1 ring-stone-200'>
        <dt class='text-sm text-stone-500'>Votes</dt>
        <dd class='mt-1 font-mono text-3xl font-semibold tabular-nums' data-test-stat='votes'>{{this.stats.votes}}</dd>
      </div>
      <div class='rounded-2xl bg-white p-5 shadow-sm ring-1 ring-stone-200'>
        <dt class='text-sm text-stone-500'>Ideas</dt>
        <dd class='mt-1 font-mono text-3xl font-semibold tabular-nums'>{{this.stats.ideas}}</dd>
      </div>
      <div class='rounded-2xl bg-white p-5 shadow-sm ring-1 ring-stone-200'>
        <dt class='text-sm text-stone-500'>Comments</dt>
        <dd class='mt-1 font-mono text-3xl font-semibold tabular-nums'>{{this.stats.comments}}</dd>
      </div>
      <div class='rounded-2xl bg-white p-5 shadow-sm ring-1 ring-stone-200'>
        <dt class='text-sm text-stone-500'>Server time</dt>
        <dd class='mt-1 font-mono text-xl font-semibold tabular-nums' data-test-stat='time'>{{time
            this.stats.serverTime
          }}</dd>
      </div>
    </dl>

    <section class='mt-10'>
      <h2 class='mb-4 text-sm font-semibold tracking-wider text-stone-500 uppercase'>Top ideas</h2>
      <ol class='divide-y divide-stone-200 rounded-2xl bg-white shadow-sm ring-1 ring-stone-200' data-test-top>
        {{#each this.stats.top key='id' as |idea|}}
          <li>
            <Link
              @href='/ideas/{{idea.id}}'
              @prefetch={{true}}
              class='flex items-center gap-3 px-4 py-3 hover:bg-stone-50'
            >
              <span class='w-12 shrink-0 font-mono text-sm font-semibold tabular-nums text-[#c43f2c]'>▲
                {{idea.votes}}</span>
              <span class='min-w-0 flex-1 truncate first-letter:uppercase'>{{idea.title}}</span>
              <CategoryBadge @category={{idea.category}} />
            </Link>
          </li>
        {{/each}}
      </ol>
    </section>
  </template>
}
