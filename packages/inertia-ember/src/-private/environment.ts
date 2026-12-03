// Whether the current render runs on the server (SSR), where there is no window and modifiers don't run.
let serverRendering = false;

export function isServerRendering(): boolean {
  return serverRendering;
}

export function setServerRendering(value: boolean): void {
  serverRendering = value;
}
