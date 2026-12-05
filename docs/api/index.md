# API reference

Everything `inertia-ember` exports, for an app whose server speaks Inertia. Each page has the signature, the options
and standalone examples; the [Guide](/guide/introduction) explains the ideas behind them.

```ts
import { createInertiaApp, Link, page, router, useForm } from 'inertia-ember';
```

## Components

| Export                                         | Description                                                                                        |
| ---------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| [`Link`](/api/link)                            | A link that makes an Inertia visit instead of a full page load. Non-GET links render a `<button>`. |
| [`Head`](/api/head)                            | Sets the document title and head tags, on the server too.                                          |
| [`Deferred`](/api/deferred)                    | Shows a fallback until deferred props arrive.                                                      |
| [`WhenVisible`](/api/when-visible)             | Loads props when an element scrolls into view.                                                     |
| [`WhenMounted`](/api/when-mounted)             | Renders its block only in the browser; server rendering shows the fallback.                        |
| [`InfiniteScroll`](/api/infinite-scroll)       | Loads the next or previous page of a paginated prop as you scroll.                                 |
| [`Form`](/api/form)                            | A form that sends its fields as an Inertia visit, reading them from the DOM by `name`.             |
| [`App`](/api/create-inertia-app#app-component) | The root component `createInertiaApp` renders. You don't render it yourself.                       |

## Forms and HTTP

| Export                         | Description                                                                                    |
| ------------------------------ | ---------------------------------------------------------------------------------------------- |
| [`useForm`](/api/use-form)     | A form with tracked fields, errors and state, sent as an Inertia visit. Optional Precognition. |
| [`useHttp`](/api/use-http)     | The same fields, errors and state for plain JSON requests: the page stays put.                 |
| [`createForm`](/api/form)      | Returns `<Form>` typed by its fields.                                                          |
| [`useFormContext`](/api/form)  | The API of the `<Form>` around an element, for components inside it.                           |
| [`InertiaForm`](/api/use-form) | The class behind `useForm`'s forms.                                                            |
| [`InertiaHttp`](/api/use-http) | The class behind `useHttp`'s clients.                                                          |

## Modifiers

| Export                             | Description                                                                     |
| ---------------------------------- | ------------------------------------------------------------------------------- |
| [`bind`](/api/bind)                | `{{bind form 'field'}}` connects an input, select or textarea to a form field.  |
| [`inertia`](/api/inertia-modifier) | `{{inertia}}` turns any element into a link, with the same options as `<Link>`. |

## Hooks

Reactive helpers for a page's data. Most take the component that owns them and clean up when it's destroyed.

| Export                                           | Description                                                           |
| ------------------------------------------------ | --------------------------------------------------------------------- |
| [`usePoll`](/api/hooks#usepoll)                  | Reloads the page, or some props, on an interval.                      |
| [`usePrefetch`](/api/hooks#useprefetch)          | Whether the current page came from the prefetch cache, and `flush()`. |
| [`useProp`](/api/hooks#useprop)                  | One prop with its loading state.                                      |
| [`useRemember`](/api/hooks#useremember)          | A tracked object that survives back and forward navigation.           |
| [`page`](/api/page#page)                         | The current page: props, URL, flash data. Tracked and read-only.      |
| [`usePage`](/api/page#usepage)                   | The current page, with its props typed.                               |
| [`setLayoutProps`](/api/page#setlayoutprops)     | Hands props from a page up to its layouts.                            |
| [`resetLayoutProps`](/api/page#resetlayoutprops) | Clears the props `setLayoutProps` set.                                |

## Setup

| Export                                                         | Description                                                                      |
| -------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| [`createInertiaApp`](/api/create-inertia-app#createinertiaapp) | Boots the app in the browser, or returns the page renderer for server rendering. |
| [`createOwner`](/api/create-inertia-app#createowner)           | Builds an Ember owner from your services, for `@service` in pages.               |
| [`config`](/api/create-inertia-app#config)                     | Inertia's global config: form and prefetch defaults, `visitOptions`.             |

## Router and core re-exports

`@inertiajs/core`'s own objects, re-exported. The full reference is at [inertiajs.com](https://inertiajs.com/).

| Export                             | Description                                                                                          |
| ---------------------------------- | ---------------------------------------------------------------------------------------------------- |
| [`router`](/api/router#router)     | Visits, reloads, events, prefetching and client-side prop changes from code.                         |
| [`progress`](/api/router#progress) | The progress bar: start, set and finish it yourself.                                                 |
| [`http`](/api/router#http)         | The HTTP client behind every request: request, response and error handlers, or a client of your own. |
| [`socketId`](/api/router#socketid) | Sends this tab's websocket id with each request, so broadcasts can skip it.                          |

## Types

| Export                                                                                                                                                                                                                                                        | Description                                                       |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| [`PageSignature`](/api/types#pagesignature)                                                                                                                                                                                                                   | A page component's signature: typed `@props` for Glint.           |
| [`LayoutSignature`](/api/types#layoutsignature)                                                                                                                                                                                                               | A layout's signature: `@props`, `@name` and a block for the page. |
| [`PagePropsOf`](/api/types#pagepropsof)                                                                                                                                                                                                                       | Your props plus the shared props and `errors`.                    |
| [`SharedPageProps`](/api/types#sharedpageprops-and-inertiaconfig)                                                                                                                                                                                             | The shared props, from your `InertiaConfig`.                      |
| [`Page`, `PageProps`, `Method`, `UrlMethodPair`, `FormDataConvertible`](/api/types#other-exported-types)                                                                                                                                                      | Core types, re-exported from `@inertiajs/core`.                   |
| [`LinkSignature`, `HeadSignature`, `DeferredSignature`, `WhenVisibleSignature`, `WhenMountedSignature`, `InfiniteScrollSignature`, `FormSignature`, `InertiaAppSignature`, `BindSignature`, `InertiaSignature`](/api/types#component-and-modifier-signatures) | The Glint signature of each component and modifier.               |
| [`CreateInertiaAppOptions`, `AppOwner`, `PageRenderer`, `PageComponent`, `ResolvedPage`, `Modules`](/api/types#other-exported-types)                                                                                                                          | Setup types.                                                      |
| [`Poll`, `Prefetch`, `Prop`](/api/types#other-exported-types)                                                                                                                                                                                                 | What the hooks return.                                            |
| [`UseForm`, `FormSubmitOptions`, `UseHttp`, `HttpSubmitOptions`, `HttpOptimisticCallback`, `FormField`, `FormDataShape`, `OptimisticCallback`, `FormApi`, `LinkOptions`](/api/types#other-exported-types)                                                     | Form, HTTP and link types.                                        |

## Other entry points

| Import                              | Exports                          | Description                                                                                                                                   |
| ----------------------------------- | -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `inertia-ember/server`              | `renderToString`, `createServer` | Server-side rendering. See [On the server](/api/create-inertia-app#on-the-server).                                                            |
| `inertia-ember/vite`                | `ember` (default), `framework`   | The Vite plugin for `.gts` files, and the page finder for `@inertiajs/vite`. See [Installation](/guide/installation).                         |
| `inertia-ember/echo`                | `echo`                           | A live-props transport over Laravel Echo (Reverb, Pusher, Ably). See [Live props](/guide/live-props).                                         |
| `inertia-ember/experimental`        | `fastHydration`                  | Experimental, opt-in: hydrates server HTML without `Attr` nodes. See [Experimental fast SSR](/guide/ssr#experimental-fast-ssr-and-hydration). |
| `inertia-ember/experimental/server` | `fastSsr`, `renderToString`      | Experimental, opt-in: server rendering straight to a string. See [Experimental fast SSR](/guide/ssr#experimental-fast-ssr-and-hydration).     |
