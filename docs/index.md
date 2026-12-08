---
layout: home

hero:
  name: inertia-ember
  text: Ember pages, server-side routing
  tagline: An Inertia.js v3 adapter for Ember 7. Your server keeps its routes and controllers; Ember renders the page. No ember-cli, no router, no API.
  image:
    src: /hero.webp
    alt: The inertia-ember demo app, an ideas list and an idea page, next to the page component that renders it
  actions:
    - theme: brand
      text: Get started
      link: /guide/introduction
    - theme: alt
      text: See the examples
      link: /examples/
    - theme: alt
      text: GitHub
      link: https://github.com/betocantu93/inertia-ember

features:
  - title: Strict-mode .gts pages
    details: Each page is a component that gets its props as @props. Persistent layouts stay mounted between visits.
  - title: The whole Inertia v3 API
    details: Links, useForm and the Form component, Precognition, useHttp, deferred and optional props, infinite scroll, polling, prefetching.
  - title: Typed end to end
    details: Written in TypeScript. Glint checks your templates against the props your server sends, through InertiaConfig.
  - title: Server-side rendering
    details: Pages render in Node and the browser hydrates them, keeping what the user typed before the JavaScript loaded.
  - title: Live props
    details: A prop the server marks as live reloads when its broadcast arrives, over Laravel Echo with Reverb, Pusher or Ably.
  - title: Ember services
    details: createOwner builds an owner from your service modules, so @service works in pages and layouts, with no ember-cli.
---
