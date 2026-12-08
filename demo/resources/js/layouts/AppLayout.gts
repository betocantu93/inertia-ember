import Component from '@glimmer/component';
import { tracked } from '@glimmer/tracking';
import { registerDestructor } from '@ember/destroyable';
import type Owner from '@ember/owner';
import { on } from '@ember/modifier';
import { VERSION as emberVersion } from '@ember/version';
import { Head, type LayoutSignature, Link, page, WhenMounted } from 'inertia-ember';

interface NavItem {
  href: string;
  label: string;
  match: (url: string) => boolean;
}

const NAV: NavItem[] = [
  { href: '/', label: 'Home', match: (url) => url === '/' },
  { href: '/ideas', label: 'Ideas', match: (url) => url.startsWith('/ideas') && !url.startsWith('/ideas/new') },
  { href: '/ideas/new', label: 'New idea', match: (url) => url.startsWith('/ideas/new') },
  { href: '/dashboard', label: 'Live', match: (url) => url.startsWith('/dashboard') },
];

const eq = (a: unknown, b: unknown): boolean => a === b;

// Every page's description, unless the page's own <Head> sets one with the same head-key.
const DESCRIPTION =
  'A demo of inertia-ember, the Ember adapter for Inertia v3: Ember pages with server-side routing on Laravel Rust.';
const DOCS_URL = 'https://betocantu93.github.io/inertia-ember/';
const REPO_URL = 'https://github.com/betocantu93/inertia-ember';

class Toast extends Component {
  @tracked dismissed: string | null = null;

  // Typed by `flashDataType` in types.ts.
  get message(): string | null {
    const toast = page.flash.toast;
    return typeof toast === 'string' && toast !== this.dismissed ? toast : null;
  }

  dismiss = () => {
    this.dismissed = this.message;
  };

  <template>
    {{#if this.message}}
      <div
        role='status'
        class='fixed inset-x-4 top-4 z-50 mx-auto flex max-w-md items-center gap-3 rounded-xl bg-stone-900 px-4 py-3 text-sm text-white shadow-xl sm:inset-x-auto sm:right-6'
        data-test-toast
      >
        <span class='size-2 shrink-0 rounded-full bg-emerald-400'></span>
        <span class='flex-1'>{{this.message}}</span>
        <button
          type='button'
          class='text-stone-400 hover:text-white'
          aria-label='Dismiss'
          {{on 'click' this.dismiss}}
        >✕</button>
      </div>
    {{/if}}
  </template>
}

// Counts the seconds since the layout mounted. It lives in the layout, so it keeps counting across visits.
class Uptime extends Component {
  @tracked seconds = 0;

  constructor(owner: Owner, args: object) {
    super(owner, args);
    const timer = setInterval(() => this.seconds++, 1000);
    registerDestructor(this, () => clearInterval(timer));
  }

  get uptime(): string {
    const minutes = Math.floor(this.seconds / 60);
    return `${minutes}:${String(this.seconds % 60).padStart(2, '0')}`;
  }

  <template>
    <span class='font-mono tabular-nums text-stone-700' data-test-uptime>{{this.uptime}}</span>
  </template>
}

/**
 * The persistent layout: it stays mounted while pages change, so the clock below keeps counting
 * across visits instead of starting over. The clock only runs in the browser (`<WhenMounted>`): on the
 * server there is nothing to count.
 */
export default class AppLayout extends Component<LayoutSignature> {
  get nav(): Array<NavItem & { active: boolean }> {
    const url = page.url ?? '/';
    return NAV.map((item) => ({ ...item, active: item.match(url) }));
  }

  <template>
    <Head>
      <meta name='description' content={{DESCRIPTION}} head-key='description' />
    </Head>

    <div class='min-h-dvh bg-stone-50 text-stone-900'>
      <header class='sticky top-0 z-40 border-b border-stone-200 bg-white/90 backdrop-blur'>
        <div class='mx-auto flex max-w-5xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3'>
          <Link @href='/' class='flex items-center gap-2 font-semibold tracking-tight'>
            <svg class='size-7' viewBox='0 0 32 32' aria-hidden='true'>
              <defs>
                <linearGradient id='ie-mark' x1='0' y1='0' x2='1' y2='1'>
                  <stop offset='0' stop-color='#9553e9' />
                  <stop offset='1' stop-color='#e04e39' />
                </linearGradient>
              </defs>
              <rect width='32' height='32' rx='8' fill='url(#ie-mark)' />
              <circle cx='20.5' cy='16' r='6' fill='#fff' />
              <g stroke='#fff' stroke-width='2.6' stroke-linecap='round'>
                <path d='M6 11.5h6' opacity='.75' />
                <path d='M4.5 16h7' />
                <path d='M6 20.5h6' opacity='.75' />
              </g>
            </svg>
            <span>inertia-ember</span>
          </Link>

          <nav
            class='order-last -mx-1 flex w-full gap-1 overflow-x-auto text-sm sm:order-none sm:w-auto sm:flex-1'
            aria-label='Main'
          >
            {{#each this.nav as |item|}}
              <Link
                @href={{item.href}}
                @prefetch={{true}}
                class='shrink-0 rounded-lg px-3 py-1.5 font-medium transition
                  {{if item.active "bg-stone-900 text-white" "text-stone-600 hover:bg-stone-100 hover:text-stone-900"}}'
                aria-current={{if item.active 'page'}}
              >{{item.label}}</Link>
            {{/each}}
          </nav>

          <p class='hidden text-xs text-stone-500 md:block' title='Persistent layouts keep their state between pages'>
            Layout mounted
            <WhenMounted>
              <:default><Uptime /></:default>
              <:fallback><span class='font-mono text-stone-700'>–:––</span></:fallback>
            </WhenMounted>
            ago
          </p>

          <div class='ml-auto flex items-center gap-1 text-sm sm:ml-0' data-test-external-links>
            <a
              href={{DOCS_URL}}
              class='rounded-lg px-3 py-1.5 font-medium text-stone-600 transition hover:bg-stone-100 hover:text-stone-900'
            >Docs</a>
            <a
              href={{REPO_URL}}
              class='grid size-8 place-items-center rounded-lg text-stone-600 transition hover:bg-stone-100 hover:text-stone-900'
              aria-label='inertia-ember on GitHub'
              title='inertia-ember on GitHub'
            >
              <svg viewBox='0 0 16 16' class='size-5' fill='currentColor' aria-hidden='true'>
                <path
                  d='M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z'
                />
              </svg>
            </a>
          </div>
        </div>
      </header>

      <Toast />

      <main class='mx-auto max-w-5xl px-4 py-8 sm:py-12'>
        {{yield}}
      </main>

      <footer class='mx-auto max-w-5xl px-4 pb-10 text-xs text-stone-500'>
        {{@props.appName}}
        · Ember
        {{emberVersion}}
        · Laravel Rust
        {{@props.laravelVersion}}
        · Inertia v3
        {{#if (eq page.component 'Welcome')}}
          · Every page here is a
          <code>.gts</code>
          file in
          <code>resources/js/pages</code>
        {{/if}}
      </footer>
    </div>
  </template>
}
