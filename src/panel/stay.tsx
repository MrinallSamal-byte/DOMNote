// Whether DOMNote is on for the page beside the panel, and what to do when it is not. Outside
// localhost, Chrome lets DOMNote onto one page at a time until the user allows the site.

import { useEffect, useState } from 'preact/hooks';
import { isLocalHost } from '../core/project';
import { Icon } from '../ui/icons';
import { act, data, message, say } from './state';

const hostOf = (origin: string): { host: string; remote: boolean } | null => {
  try {
    const url = new URL(origin);
    if (!/^https?:$/.test(url.protocol)) return null;
    return { host: url.host, remote: !isLocalHost(url.hostname) };
  } catch {
    return null;
  }
};

const DISMISSED = 'notAsked';

export function ThisPage() {
  const { tab } = data.value;
  const origin = tab?.origin ?? '';
  const site = hostOf(origin);
  const [needed, setNeeded] = useState(false);
  useEffect(() => {
    let gone = false;
    setNeeded(false);
    if (site?.remote) {
      void Promise.all([
        chrome.permissions.contains({ origins: [`${origin}/*`] }),
        chrome.storage.local.get(DISMISSED),
      ]).then(([has, stored]) => {
        const no: unknown = stored[DISMISSED];
        if (!gone) setNeeded(!has && !(Array.isArray(no) && no.includes(origin)));
      });
    }
    return () => {
      gone = true;
    };
  }, [origin]);
  if (!tab) return null;

  if (tab.problem) {
    return (
      <p class="say" role="alert">
        {tab.problem}
      </p>
    );
  }

  const allow = async () => {
    // Asking must happen straight from the click.
    if (!(await chrome.permissions.request({ origins: [`${origin}/*`] }))) {
      message.value = 'DOMNote stays on the pages where you click its icon.';
      return;
    }
    if (await act({ type: 'site/always-on', tabId: tab.id, origin, on: true })) setNeeded(false);
  };
  const later = async () => {
    setNeeded(false);
    const stored = (await chrome.storage.local.get(DISMISSED))[DISMISSED];
    const list = Array.isArray(stored) ? stored : [];
    await chrome.storage.local.set({ [DISMISSED]: [...list, origin].slice(-200) });
    say('You can allow it later in Settings.');
  };

  if (needed && tab.running) {
    return (
      <section class="say info" aria-label="Every page of this site">
        <p>
          DOMNote works on this page only. Allow <b>{site?.host}</b> once, and it comes along to
          every page of the site.
        </p>
        <div class="row">
          <button type="button" class="btn main" onClick={() => void allow()}>
            Allow this site
          </button>
          <button type="button" class="btn quiet" onClick={() => void later()}>
            Not now
          </button>
        </div>
      </section>
    );
  }
  if (!tab.running && site && data.value.project?.origins.includes(origin)) {
    return (
      <section class="say info" aria-label="This page">
        <p>DOMNote is off on the page beside this.</p>
        <div class="row">
          <button
            type="button"
            class="btn"
            onClick={() => void act({ type: 'page/start', tabId: tab.id })}
          >
            <Icon name="play" />
            Turn it on
          </button>
        </div>
      </section>
    );
  }
  return null;
}
