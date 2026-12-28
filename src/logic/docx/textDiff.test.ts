import { describe, it, expect } from 'vitest';
import { textEdits } from './textDiff.ts';

/** The edits, shown as [what goes, what comes]. */
const edits = (was: string, now: string) =>
  textEdits(was, now).map((e) => [was.slice(e.from, e.to), e.text]);

const apply = (was: string, now: string) =>
  textEdits(was, now).reduceRight((s, e) => s.slice(0, e.from) + e.text + s.slice(e.to), was);

describe('textEdits', () => {
  it('finds nothing in equal texts', () => {
    expect(edits('The housing 12.', 'The housing 12.')).toEqual([]);
  });
  it('names the characters that changed, not the words around them', () => {
    expect(edits('The housing (12) is', 'The housing (14) is')).toEqual([['2', '4']]);
    expect(edits('the cover', 'a cover')).toEqual([['the', 'a']]);
  });
  it('keeps two changes apart, and what stands between them out of it', () => {
    expect(
      edits('The housing 12 and the shaft 14 turn.', 'The casing 12 and the axle 14 turn.')
    ).toEqual([
      ['hou', 'ca'],
      ['shaft', 'axle'],
    ]);
  });
  it('takes neighbouring words one by one, as long as there are as many', () => {
    expect(edits('The housing 12 is', 'The casing 22 is')).toEqual([
      ['hou', 'ca'],
      ['1', '2'],
    ]);
    expect(edits('The housing 12 is', 'The big casing 22 is')).toEqual([
      ['housing 1', 'big casing 2'],
    ]);
  });
  it('sees text added or deleted at either end and in the middle', () => {
    expect(edits('A cover.', 'New. A cover.')).toEqual([['', 'New. ']]);
    expect(edits('A cover.', 'A cover. New.')).toEqual([['', ' New.']]);
    expect(edits('A big red cover.', 'A red cover.')).toEqual([['big ', '']]);
    expect(edits('', 'New.')).toEqual([['', 'New.']]);
    expect(edits('Old.', '')).toEqual([['Old.', '']]);
  });
  it('takes a text written anew as one change, whatever small words it shares', () => {
    const was = 'Example 1: The housing 10 is made of aluminium and the cover 12 is not.';
    const now = 'In the second embodiment there is no frame.';
    expect(textEdits(was, now)).toHaveLength(1);
  });
  it.each([
    ['a b c d', 'a c b d'],
    ['  leading', 'leading  '],
    ['one\ntwo', 'one two'],
    ['aaa aaa aaa', 'aaa aaa'],
    ['x 😀 y', 'x 😁 y'],
  ])('turns %j into %j when applied', (was, now) => {
    expect(apply(was, now)).toBe(now);
  });
});
