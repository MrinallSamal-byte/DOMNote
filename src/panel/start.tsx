// What a new user sees: what it is for, and the one thing to do first.

import { useEffect, useState } from 'preact/hooks';
import { holdNames, readSettings } from '../core/settings';
import { Icon } from '../ui/icons';
import { ImportButton } from './settings';
import { data } from './state';

/** The keys that switch picking on, as chosen in Settings. */
export function Keys() {
  const [names, setNames] = useState<string[]>([]);
  useEffect(() => {
    void chrome.storage.local
      .get('settings')
      .then((v) =>
        setNames(holdNames(readSettings(v.settings).hold, /Mac/.test(navigator.platform))),
      );
  }, []);
  return (
    <>
      {names.map((name, i) => (
        <>
          {i > 0 && ' '}
          <kbd>{name}</kbd>
        </>
      ))}
    </>
  );
}

/** A page with one part marked, drawn in the panel's own colours. */
const Scene = () => (
  <svg class="scene" viewBox="0 0 360 150" aria-hidden="true">
    <rect width="360" height="150" fill="var(--well)" />
    <g fill="var(--paper)" stroke="var(--line)">
      <rect x="28" y="22" width="304" height="140" rx="7" />
    </g>
    <g fill="var(--edge)">
      <rect x="48" y="42" width="112" height="13" rx="2" />
      <rect x="48" y="62" width="84" height="13" rx="2" />
      <rect x="48" y="88" width="104" height="5" rx="2" />
      <rect x="48" y="99" width="90" height="5" rx="2" />
      <rect x="198" y="44" width="112" height="94" rx="4" opacity=".55" />
    </g>
    <rect x="48" y="117" width="62" height="20" rx="4" fill="var(--ink)" />
    <rect x="42" y="111" width="74" height="32" fill="none" stroke="#1f55d9" stroke-width="2" />
    <path d="M42 111v-16a4 4 0 014-4h18a4 4 0 014 4v12a4 4 0 01-4 4z" fill="#1f55d9" />
    <text x="55" y="105.500" fill="#fff" font-size="12" font-weight="700" text-anchor="middle">
      1
    </text>
    <path
      d="M100 128l5 17 4-6 7-1z"
      fill="var(--ink)"
      stroke="var(--paper)"
      stroke-width="1.5"
      stroke-linejoin="round"
    />
  </svg>
);

export function FirstRun() {
  const { tab } = data.value;
  return (
    <div class="start">
      <Scene />
      <h2>Point at it. Say what should change.</h2>
      <ol class="steps">
        <li>
          <span>
            On your website, hold <Keys /> and click any part of the page. Write a note and save.
          </span>
        </li>
        <li>
          <span>
            Go on, over as many pages and days as you like. Let go of the keys and the page works as
            usual.
          </span>
        </li>
        <li>
          <span>
            Copy one brief with all your notes and paste it into the AI that has your code.
          </span>
        </li>
      </ol>
      {tab?.running ? (
        <p class="say good" role="status">
          DOMNote is ready on the page beside this. Hold the keys and click something.
        </p>
      ) : (
        <p class="say info">
          To start on your own site, open it in a tab and click the DOMNote icon in Chrome's
          toolbar.
        </p>
      )}
      <button
        type="button"
        class={tab?.running ? 'btn' : 'btn main'}
        onClick={() => void chrome.tabs.create({ url: chrome.runtime.getURL('sample.html') })}
      >
        Try it on a sample page
      </button>
      <ImportButton />
      <p class="small row">
        <Icon name="shield" />
        <span class="grow">
          Notes stay in this browser until you copy or save them. No account, nothing sent anywhere.
        </span>
      </p>
    </div>
  );
}
