import { echoLive } from '@inertiajs/core/echo';

/**
 * A live-props transport over Laravel Echo (Reverb, Pusher, Ably…):
 *
 *   import Echo from 'laravel-echo';
 *   import { echo } from 'inertia-ember/echo';
 *
 *   const instance = new Echo({ broadcaster: 'reverb', key: …, namespace: false });
 *   createInertiaApp({ live: echo(instance) });
 *
 * Pass the Echo instance, or a function that returns it once it's ready. Other options (such as `throttle`)
 * go to Inertia's live props.
 */
export function echo(instance, options = {}) {
  const resolve = typeof instance === 'function' ? instance : () => instance;
  return echoLive({ echo: resolve, echoIsConfigured: () => resolve() != null }, options);
}
