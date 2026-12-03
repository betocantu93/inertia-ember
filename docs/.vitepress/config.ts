import { defineConfig } from 'vitepress';

import { DEMO_URL } from './demo';

const REPO = 'https://github.com/betocantu93/inertia-ember';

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
  head: [['link', { rel: 'icon', type: 'image/svg+xml', href: '/inertia-ember/logo.svg' }]],
  themeConfig: {
    logo: '/logo.svg',
    nav: [
      { text: 'Guide', link: '/guide/introduction', activeMatch: '/guide/' },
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
