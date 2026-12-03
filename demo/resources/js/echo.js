import Echo from 'laravel-echo';
import Pusher from 'pusher-js';

// Reverb speaks the Pusher protocol. The browser only gets the app key, never the secret.
const scheme = import.meta.env.VITE_REVERB_SCHEME ?? 'http';

export default new Echo({
  broadcaster: 'reverb',
  Pusher,
  key: import.meta.env.VITE_REVERB_APP_KEY,
  wsHost: import.meta.env.VITE_REVERB_HOST ?? window.location.hostname,
  wsPort: Number(import.meta.env.VITE_REVERB_PORT ?? 8080),
  wssPort: Number(import.meta.env.VITE_REVERB_PORT ?? 443),
  forceTLS: scheme === 'https',
  enabledTransports: ['ws', 'wss'],
  // Laravel Rust names events after their struct, with no `App.Events` prefix.
  namespace: false,
});
