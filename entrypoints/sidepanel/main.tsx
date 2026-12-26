import './style.css';
import { render } from 'preact';
import { App } from '../../src/panel/app';
import { message, start } from '../../src/panel/state';

const root = document.getElementById('app');
if (root) {
  void start()
    .catch(() => {
      // Better a reason than an empty panel.
      message.value =
        'DOMNote could not open your notes. Close this panel and open it again. If that does not help, restart Chrome: the notes themselves are not touched.';
    })
    .then(() => render(<App />, root));
}
