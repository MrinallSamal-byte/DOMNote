import { describe, expect, it } from 'vitest';
import { contentMark } from '../../src/page/visible';

const element = (text: string) =>
  ({ textContent: text, getAttribute: () => null }) as unknown as Element;

describe('telling whether an element still shows the same', () => {
  const long = 'Words that fill the section to its brim. '.repeat(20);

  it('lets numbers in it change, however long they get', () => {
    expect(contentMark(element(`9:59 ${long}`))).toBe(contentMark(element(`10:00:01.25 ${long}`)));
  });

  it('notices other words', () => {
    expect(contentMark(element('Blue dancer 1'))).not.toBe(contentMark(element('Red dancer 1')));
  });
});
