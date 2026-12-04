// Whether the current render runs on the server (SSR), where there is no window and modifiers don't run.
let serverRendering = false;
// Whether the current SSR render rendered any `<Head>`, so `server.ts` can skip walking the DOM when none ran.
let serverRenderedHead = false;

export function isServerRendering(): boolean {
  return serverRendering;
}

export function setServerRendering(value: boolean): void {
  serverRendering = value;

  if (value) {
    serverRenderedHead = false;
  }
}

export function markServerHead(): void {
  serverRenderedHead = true;
}

export function hasServerHead(): boolean {
  return serverRenderedHead;
}
