// Outside localhost, Chrome lets DOMNote onto one page at a time until the user allows the
// site. This asks once, so that holding the keys works on every page of it.

import { useEffect, useState } from 'preact/hooks';
import { isLocalHost } from '../core/project';
import { act, data, message } from './state';

const remote = (origin: string): boolean => {
  try {
    const url = new URL(origin);
    return /^https?:$/.test(url.protocol) && !isLocalHost(url.hostname);
  } catch {
    return false;
  }
};

export function StayOn() {
  const { tab } = data.value;
  const origin = tab?.origin ?? '';
  const [needed, setNeeded] = useState(false);
  useEffect(() => {
    let gone = false;
    setNeeded(false);
    if (remote(origin)) {
      void chrome.permissions.contains({ origins: [`${origin}/*`] }).then((has) => {
        if (!gone) setNeeded(!has);
      });
    }
    return () => {
      gone = true;
    };
  }, [origin]);
  if (!tab || !needed) return null;

  const allow = async () => {
    // Asking must happen straight from the click.
    if (!(await chrome.permissions.request({ origins: [`${origin}/*`] }))) {
      message.value = 'DOMNote stays on the pages where you click its icon.';
      return;
    }
    if (await act({ type: 'site/always-on', tabId: tab.id, origin, on: true })) setNeeded(false);
  };
  return (
    <section class="card" aria-label="Every page of this site">
      <p>
        So far DOMNote works on this page only. Allow {origin} once to hold the keys on every page
        of it.
      </p>
      <div class="row">
        <button type="button" class="primary" onClick={() => void allow()}>
          Allow this site
        </button>
      </div>
    </section>
  );
}
