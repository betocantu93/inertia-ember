# Owner and services

Pages are rendered with no Ember owner unless you pass one. `createOwner` builds one from your service modules, the
way Ember's strict resolver reads them, with no ember-cli or ember-resolver:

```ts
import { createInertiaApp, createOwner } from 'inertia-ember';

createInertiaApp({
  // ./services/cart.ts becomes `service:cart`, for `@service cart` in any page or layout.
  owner: () => createOwner(import.meta.glob('./services/*.ts', { eager: true })),
});
```

A service lives as long as the owner, so its state carries across Inertia visits.

Pass a function, not an owner. In the browser it's called once; on the server it's called once per page, so one
visitor's service state never reaches the next.

The demo keeps the ideas you save in a `saved` service, and the Ideas page lists them first:

<<< @/../demo/resources/js/services/saved.ts
