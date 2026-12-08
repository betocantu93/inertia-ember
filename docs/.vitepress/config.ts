import { defineConfig } from 'vitepress';

import { DEMO_URL } from './demo';

const REPO = 'https://github.com/betocantu93/inertia-ember';
// Social cards need an absolute URL.
const SITE = 'https://betocantu93.github.io/inertia-ember/';

export default defineConfig({
  title: 'inertia-ember',
  description: 'Ember pages with server-side routing: an Inertia.js v3 adapter for Ember 7.',
  // GitHub Pages serves the site from /inertia-ember/.
  base: '/inertia-ember/',
  cleanUrls: true,
  lastUpdated: true,
  markdown: {
    // Glimmer templates use {{…}} too: keep Vue from reading it in inline code (code blocks are already left alone).
    config(md) {
      const codeInline = md.renderer.rules.code_inline!;
      md.renderer.rules.code_inline = (...args) => codeInline(...args).replace('<code', '<code v-pre');
    },
  },
  head: [
    ['link', { rel: 'icon', type: 'image/svg+xml', href: '/inertia-ember/favicon.svg' }],
    ['meta', { name: 'theme-color', content: '#e04e39' }],
    ['meta', { property: 'og:type', content: 'website' }],
    ['meta', { property: 'og:site_name', content: 'inertia-ember' }],
    ['meta', { property: 'og:title', content: 'inertia-ember: Ember pages, server-side routing' }],
    ['meta', { property: 'og:description', content: 'An Inertia.js v3 adapter for Ember 7.' }],
    ['meta', { property: 'og:image', content: `${SITE}og.png` }],
    ['meta', { name: 'twitter:card', content: 'summary_large_image' }],
  ],
  themeConfig: {
    logo: '/favicon.svg',
    nav: [
      { text: 'Guide', link: '/guide/introduction', activeMatch: '/guide/' },
      { text: 'API', link: '/api/', activeMatch: '/api/' },
      { text: 'Examples', link: '/examples/', activeMatch: '/examples/' },
      { text: 'Live demo', link: DEMO_URL },
    ],
    sidebar: {
      '/guide/': [
        {
          text: 'Getting started',
          items: [
            { text: 'Introduction', link: '/guide/introduction' },
            { text: 'Installation', link: '/guide/installation' },
          ],
        },
        {
          text: 'Essentials',
          items: [
            { text: 'Pages and layouts', link: '/guide/pages' },
            { text: 'TypeScript and Glint', link: '/guide/typescript' },
            { text: 'Links', link: '/guide/links' },
            { text: 'Forms', link: '/guide/forms' },
            { text: 'Precognition', link: '/guide/precognition' },
            { text: 'useHttp', link: '/guide/http' },
          ],
        },
        {
          text: 'Data',
          items: [
            { text: 'Props that arrive later', link: '/guide/data-loading' },
            { text: 'Live props', link: '/guide/live-props' },
            { text: 'Hooks', link: '/guide/hooks' },
          ],
        },
        {
          text: 'Advanced',
          items: [
            { text: 'Owner and services', link: '/guide/services' },
            { text: 'Server-side rendering', link: '/guide/ssr' },
            { text: 'Compared to other adapters', link: '/guide/differences' },
          ],
        },
      ],
      '/api/': [
        { text: 'Overview', link: '/api/' },
        {
          // Sidebar labels are HTML, so the angle brackets are escaped.
          text: 'Components',
          items: [
            { text: '&lt;Link&gt;', link: '/api/link' },
            { text: '&lt;Form&gt;', link: '/api/form' },
            { text: '&lt;Head&gt;', link: '/api/head' },
            { text: '&lt;Deferred&gt;', link: '/api/deferred' },
            { text: '&lt;WhenVisible&gt;', link: '/api/when-visible' },
            { text: '&lt;WhenMounted&gt;', link: '/api/when-mounted' },
            { text: '&lt;InfiniteScroll&gt;', link: '/api/infinite-scroll' },
          ],
        },
        {
          text: 'Forms and requests',
          items: [
            { text: 'useForm', link: '/api/use-form' },
            { text: 'useHttp', link: '/api/use-http' },
            { text: '{{bind}}', link: '/api/bind' },
          ],
        },
        {
          text: 'Visits',
          items: [
            { text: 'router', link: '/api/router' },
            { text: '{{inertia}}', link: '/api/inertia-modifier' },
          ],
        },
        {
          text: 'Page and hooks',
          items: [
            { text: 'usePage and layout props', link: '/api/page' },
            { text: 'usePoll, useRemember…', link: '/api/hooks' },
          ],
        },
        {
          text: 'Setup',
          items: [
            { text: 'createInertiaApp', link: '/api/create-inertia-app' },
            { text: 'Types', link: '/api/types' },
          ],
        },
      ],
      '/examples/': [
        {
          text: 'The demo app',
          items: [
            { text: 'Overview', link: '/examples/' },
            { text: 'Home: useHttp', link: '/examples/home' },
            { text: 'Ideas: infinite scroll', link: '/examples/ideas' },
            { text: 'Idea: deferred and live', link: '/examples/idea' },
            { text: 'New idea: Form', link: '/examples/new-idea' },
            { text: 'Edit: useForm', link: '/examples/edit' },
            { text: 'Live: polling', link: '/examples/live' },
            { text: 'Layout', link: '/examples/layout' },
          ],
        },
      ],
    },
    socialLinks: [{ icon: 'github', link: REPO }],
    editLink: { pattern: `${REPO}/edit/main/docs/:path`, text: 'Edit this page on GitHub' },
    search: { provider: 'local' },
    outline: [2, 3],
    footer: { message: 'Released under the MIT License.' },
  },
});
