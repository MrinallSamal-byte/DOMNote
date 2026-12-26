import './style.css';
import { render } from 'preact';
import { App } from '../../src/panel/app';
import { start } from '../../src/panel/state';

const root = document.getElementById('app');
if (root) {
  void start().then(() => render(<App />, root));
}
