// The overlay's look: the shared colours, then its own rules, as one text for the shadow root.
import tokens from '../ui/tokens.css?inline';
import rules from './overlay.css?inline';

export const CSS_TEXT = `${tokens}\n${rules}`;
