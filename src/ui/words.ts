// Small words both the page and the side panel use, so that they say the same thing.

import type { Kind } from '../core/schema';

export const KIND_LABELS: Record<Kind, string> = { change: 'Change', fix: 'Fix', ask: 'Ask' };

export const KIND_HINTS: Record<Kind, string> = {
  change: 'Make it different',
  fix: 'Something is broken',
  ask: 'A question. No code is changed',
};

export const KIND_PLACEHOLDER: Record<Kind, string> = {
  change: 'What should change here?',
  fix: 'What is going wrong here?',
  ask: 'What do you want to know?',
};

/** `"Buy Pro" button` as a name and what it is a name of. */
export function nameParts(label: string): { name: string; kind: string } {
  const parts = /^"([\s\S]*)" ([^"]+)$/.exec(label);
  const upper = (text: string) => (text[0]?.toUpperCase() ?? '') + text.slice(1);
  return parts
    ? { name: parts[1] ?? '', kind: upper(parts[2] ?? '') }
    : { name: upper(label), kind: '' };
}

/** What a box is called where there is only room for one word. */
export const KIND_WORDS_SHORT: Record<string, string> = {
  a: 'Link',
  article: 'Card',
  aside: 'Aside',
  button: 'Button',
  div: 'Block',
  dialog: 'Dialog',
  figure: 'Figure',
  footer: 'Footer',
  form: 'Form',
  header: 'Header',
  iframe: 'Frame',
  img: 'Image',
  input: 'Field',
  label: 'Label',
  li: 'Item',
  main: 'Main',
  nav: 'Navigation',
  ol: 'List',
  p: 'Paragraph',
  picture: 'Image',
  section: 'Section',
  select: 'Dropdown',
  span: 'Text',
  strong: 'Text',
  em: 'Text',
  b: 'Text',
  i: 'Text',
  svg: 'Icon',
  table: 'Table',
  td: 'Cell',
  textarea: 'Text box',
  tr: 'Row',
  ul: 'List',
  video: 'Video',
};
