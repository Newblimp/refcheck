import { describe, it, expect } from 'vitest';
import { asEntry, asSign, typeKey, TYPE_GAP_MS } from './typeSign.ts';
import type { Typed } from './typeSign.ts';

const type = (keys: string, gap = 50): string | null => {
  let b: Typed | null = null;
  let t = 0;
  for (const k of keys) b = typeKey(b, k, (t += gap));
  return b && b.text;
};

describe('typeKey', () => {
  it('collects digits, a letter and a prime into one sign', () => {
    expect(type('12')).toBe('12');
    expect(type('12a')).toBe('12a');
    expect(type("12a'")).toBe("12a'");
  });

  it('starts over after a pause', () => {
    expect(type('12', TYPE_GAP_MS + 1)).toBe('2');
  });

  it('still takes a letter after a pause: "12", then "a", can only mean 12a', () => {
    expect(typeKey({ text: '12', at: 0 }, 'a', 60_000)?.text).toBe('12a');
  });

  it('leaves a letter alone when there is no number for it, so it can be a shortcut', () => {
    expect(typeKey(null, 'a', 0)).toBeNull();
    expect(typeKey({ text: '12a', at: 0 }, 'b', 10)).toBeNull();
  });

  it('takes Roman steps and their substeps', () => {
    expect(type('XIV')).toBe('XIV');
    expect(type('II.12')).toBe('II.12');
  });

  it('never grows past what a sign can be', () => {
    expect(type('123456')).toBe('6');
  });
});

describe('asSign', () => {
  it('accepts signs and nothing else', () => {
    expect(asSign(' 12a ')).toBe('12a');
    expect(asSign('I.1')).toBe('I.1');
    expect(asSign('housing')).toBeNull();
    expect(asSign('')).toBeNull();
  });
});

describe('asEntry', () => {
  it('takes a sign alone or with its term, however the two are separated', () => {
    expect(asEntry('24')).toEqual({ sign: '24' });
    expect(asEntry(' 24 spring ')).toEqual({ sign: '24', term: 'spring' });
    expect(asEntry('24a: return spring')).toEqual({ sign: '24a', term: 'return spring' });
    expect(asEntry('spring')).toBeNull();
    expect(asEntry('')).toBeNull();
  });
});
