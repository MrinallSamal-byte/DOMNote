// Extensions cannot inject scripts into their own pages, so the sample page runs the overlay
// itself. The background reaches it with a message that names this tab.
import { createOverlay } from '../../src/page/overlay';

void chrome.tabs.getCurrent().then(async (tab) => {
  const overlay = createOverlay();
  overlay.listen((raw) => {
    const wrapped = raw as { forTab?: unknown; message?: unknown } | null;
    return wrapped?.forTab === tab?.id ? wrapped?.message : null;
  });
  await overlay.start();
});
