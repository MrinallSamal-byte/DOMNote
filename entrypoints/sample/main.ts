// Extensions cannot inject scripts into their own pages, so the sample page runs the overlay
// itself. The background reaches it with a message that names this tab.
import { holdNames, readSettings } from '../../src/core/settings';
import { createOverlay } from '../../src/page/overlay';

// The page says which keys, so it has to say the ones that were chosen.
void chrome.storage.local.get('settings').then(({ settings }) => {
  const keys = document.getElementById('keys');
  const names = holdNames(readSettings(settings).hold, /Mac/.test(navigator.platform));
  keys?.replaceChildren(
    ...names.flatMap((name, i) => {
      const key = document.createElement('kbd');
      key.textContent = name;
      return i ? [' ', key] : [key];
    }),
  );
});

void chrome.tabs.getCurrent().then(async (tab) => {
  const overlay = createOverlay();
  overlay.listen((raw) => {
    const wrapped = raw as { forTab?: unknown; message?: unknown } | null;
    return wrapped?.forTab === tab?.id ? wrapped?.message : null;
  });
  await overlay.start();
});
