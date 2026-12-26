import { createOverlay } from '../src/page/overlay';

export default defineUnlistedScript(() => {
  const global = window as unknown as { __domnoteOverlay?: boolean };
  // Injected again on every start: only the first one listens.
  if (global.__domnoteOverlay) return;
  global.__domnoteOverlay = true;
  createOverlay().listen();
});
