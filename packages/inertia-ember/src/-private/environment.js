// Whether the current render runs on the server (SSR), where there is no window and modifiers don't run.
let serverRendering = false;

export function isServerRendering() {
  return serverRendering;
}

export function setServerRendering(value) {
  serverRendering = value;
}
