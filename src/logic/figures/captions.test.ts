import { describe, it, expect } from 'vitest';
import { isCaption, readCaption, settle } from './captions.ts';

describe('readCaption', () => {
  it.each([
    ['FIG. 1', ['1']],
    ['Fig.12A', ['12a']],
    ['Figur 3', ['3']],
    ['Figure 3', ['3']],
    ['Figuren 3 und 4', ['3', '4']],
    ['Abb. 4', ['4']],
    ['Figs. 2 and 3', ['2', '3']],
    ['Fig. 4a, 4b', ['4a', '4b']],
    ['FIG. 138', ['13b']],
  ])('%s', (text, figs) => expect(readCaption(text)).toEqual(figs));

  it.each(['Fic.1', 'Eig. 1', 'ig.1', 'Flg 1'])('by hand: %s', (text) =>
    expect(readCaption(text)).toEqual(['1'])
  );

  it('reads a letter in the place of the number as the digit it looks like', () => {
    expect(readCaption('Fig. I', '119. 1')).toEqual(['1']);
    expect(readCaption('Fig. 1I', '119. 11')).toEqual(['11']);
  });

  it('takes a leaning stroke for a one, whatever digit the reader fancied', () => {
    expect(readCaption('FIG. /', '211. 2')).toEqual(['1']);
    expect(readCaption('Fig. n', '911. 1')).toEqual(['11']);
  });

  it.each(['169', '168,', 'YES', 'File 220', 'First Name', 'Fig. 3B2', 'digital', 'FIG.', '12a'])(
    'is not taken in by %s',
    (text) => expect(readCaption(text)).toEqual([])
  );

  it('knows the word without its number, so that more of the row can be read', () => {
    expect(isCaption('FIG.')).toBe(true);
    expect(isCaption('168')).toBe(false);
  });
});

describe('settle', () => {
  it('reads a number by its neighbours', () => {
    expect(settle([['14'], ['1b']])).toEqual([['1a'], ['1b']]);
    expect(settle([['15'], ['1g']])).toEqual([['15'], ['16']]);
  });
  it('drops a stroke too many', () => {
    expect(settle([['3'], ['44', '5']])).toEqual([['3'], ['4', '5']]);
    // Two replacement sheets are no evidence.
    expect(settle([['2'], ['12']])).toEqual([['2'], ['12']]);
  });
  it('leaves what is plausible as it is', () => {
    const plain = [['13'], ['14'], ['15'], ['2a', '2b']];
    expect(settle(plain)).toEqual(plain);
    expect(settle([['1a'], ['1b'], ['14']])).toEqual([['1a'], ['1b'], ['14']]);
  });
});
