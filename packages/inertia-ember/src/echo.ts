import type { LiveOptions } from '@inertiajs/core';
import { type EchoInstance, type EchoOptions, echoLive } from '@inertiajs/core/echo';

export type { EchoInstance, EchoOptions };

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
export function echo(
  instance: EchoInstance | (() => EchoInstance | null | undefined),
  options: EchoOptions = {},
): LiveOptions {
  const resolve = typeof instance === 'function' ? instance : () => instance;
  return echoLive({ echo: resolve as () => EchoInstance, echoIsConfigured: () => resolve() != null }, options);
}
