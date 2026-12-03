// Called once the first page has mounted (React's effect, Vue's onMounted, an Ember modifier): after hydration has
// attached the event handlers, so the page is interactive. run.mjs reads the time.
declare global {
  interface Window {
    __benchMounted?: number;
  }
}

export function markMounted(): void {
  if (window.__benchMounted === undefined) {
    window.__benchMounted = performance.now();
    performance.mark('bench:mounted');
  }
}
