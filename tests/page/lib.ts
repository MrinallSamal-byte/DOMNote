// Parts of the page code, bundled so that tests can call them inside a fixture page.
export { COVER_COLOUR, composeShot, OUTLINE_COLOUR } from '../../src/background/compose';
export { createAttacher } from '../../src/page/attach';
export { queryDeep } from '../../src/page/dom';
export { fingerprint, selectorFor } from '../../src/page/fingerprint';
