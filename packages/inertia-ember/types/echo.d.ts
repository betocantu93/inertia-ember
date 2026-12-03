import type { LiveOptions } from '@inertiajs/core';
import type { EchoInstance, EchoOptions } from '@inertiajs/core/echo';

/**
 * Live props over Laravel Echo (Reverb, Pusher, Ably…): `createInertiaApp({ live: echo(instance) })`.
 * Pass the Echo instance, or a function that returns it once it's ready.
 */
export function echo(
  instance: EchoInstance | (() => EchoInstance | null | undefined),
  options?: EchoOptions,
): LiveOptions;
