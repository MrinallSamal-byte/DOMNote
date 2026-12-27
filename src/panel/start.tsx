// What a new user sees: what it is for, and the one thing to do first.

import { useEffect, useState } from 'preact/hooks';
import { holdLabel, readSettings } from '../core/settings';
import { ImportButton } from './settings';
import { data } from './state';

/** The keys that switch picking on, as chosen in Settings. */
export function Keys() {
  const [keys, setKeys] = useState('');
  useEffect(() => {
    void chrome.storage.local
      .get('settings')
      .then((v) =>
        setKeys(holdLabel(readSettings(v.settings).hold, /Mac/.test(navigator.platform))),
      );
  }, []);
  return <b class="keys">{keys}</b>;
}

export function FirstRun() {
  const { tab } = data.value;
  const sample = (
    <button
      type="button"
      class={tab?.running ? 'btn soft' : 'btn main'}
      onClick={() => void chrome.tabs.create({ url: chrome.runtime.getURL('sample.html') })}
    >
      Try it on a sample page
    </button>
  );
  return (
    <div class="first">
      <h2>Point at it. Say what should change.</h2>
      <p class="lead" role="status">
        {tab?.running
          ? 'DOMNote is on. A short guide on the page beside this shows you how.'
          : "Open your site and click the DOMNote icon in Chrome's toolbar. A short guide on the page shows you the rest."}
      </p>
      {sample}
      <ImportButton />
      <p class="small">Notes stay in this browser until you copy or save them.</p>
    </div>
  );
}
