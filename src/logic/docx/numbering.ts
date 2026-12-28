// ── LIST NUMBERING ───────────────────────────────────────────────────────────
// Which number, if any, Word shows in front of a paragraph. The text does not have
// it, and the paragraph only names a list: whether that shows "3.", "c)" or a
// bullet, and where its counting stands, follows from word/numbering.xml, from the
// paragraph's style in word/styles.xml, and from every list item before it.
//
//   w:num           what a paragraph points to (`numId`): an abstractNum, perhaps
//                   with another start for some levels
//   w:abstractNum   the levels: number format, label text, start. All w:num on the
//                   same one count together, unless an override restarts them
//   w:style         can put its paragraphs into a list without a word about it in
//                   the paragraph itself. numId 0 there takes one out again

import type { Para } from './read.ts';

/** What Word shows in front of a paragraph in a list. */
export interface ListItem {
  /** The list level that counts it: `n` runs on among items with the same one. */
  list: string;
  n: number;
  /**
   * 'number': its own number and nothing else ("3.", "3)", "Claim 3:");
   * 'mark': a bullet, or nothing at all; 'other': "1.2.", "c)", "IV."
   */
  label: 'number' | 'mark' | 'other';
}

interface Level {
  start: number;
  format: string;
  text: string;
  /** The paragraph style that belongs to this level. */
  style: string;
  /** False when the count runs on past an item of a higher level. */
  restarts: boolean;
}

interface Num {
  abstract: string;
  /** Levels defined anew for this num only. */
  levels: Map<number, Level>;
  /** Levels that start afresh where this num is first used, and at what. */
  starts: Map<number, number>;
}

interface Style {
  basedOn: string;
  numId: number | null;
  ilvl: number;
}

/** The lists a document defines, and the styles that use them. */
export interface Numbering {
  abstracts: Map<string, Map<number, Level>>;
  nums: Map<number, Num>;
  styles: Map<string, Style>;
  defaultStyle: string;
}

/** The elements `name` in some markup, as [opening tag, content]. */
function* elements(xml: string, name: string): Generator<[tag: string, inner: string]> {
  const re = new RegExp(`(<${name}\\b[^>]*)(?:\\/>|(?<!\\/)>([\\s\\S]*?)<\\/${name}>)`, 'g');
  for (const [, tag = '', inner = ''] of xml.matchAll(re)) yield [tag, inner];
}

const attr = (tag: string, name: string): string =>
  new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1] ?? '';

/** The `w:val` of the first element `name`, or null when there is none. */
function val(xml: string, name: string): string | null {
  const tag = new RegExp(`<${name}\\b[^>]*>`).exec(xml)?.[0];
  return tag === undefined ? null : attr(tag, 'w:val');
}

function readLevels(xml: string): Map<number, Level> {
  const levels = new Map<number, Level>();
  for (const [tag, inner] of elements(xml, 'w:lvl'))
    levels.set(Number(attr(tag, 'w:ilvl')), {
      start: Number(val(inner, 'w:start') ?? 0),
      format: val(inner, 'w:numFmt') ?? 'decimal',
      text: val(inner, 'w:lvlText') ?? '',
      style: val(inner, 'w:pStyle') ?? '',
      restarts: val(inner, 'w:lvlRestart') !== '0',
    });
  return levels;
}

/** Read word/numbering.xml and word/styles.xml ('' for a part the file does not have). */
export function parseNumbering(numberingXml: string, stylesXml: string): Numbering {
  const abstracts = new Map<string, Map<number, Level>>();
  // A list style is one abstractNum that holds the levels and others that only name
  // the style.
  const styleLinks = new Map<string, string>();
  const linkedTo = new Map<string, string>();
  for (const [tag, inner] of elements(numberingXml, 'w:abstractNum')) {
    const id = attr(tag, 'w:abstractNumId');
    abstracts.set(id, readLevels(inner));
    const has = val(inner, 'w:styleLink');
    const uses = val(inner, 'w:numStyleLink');
    if (has) styleLinks.set(has, id);
    if (uses) linkedTo.set(id, uses);
  }

  const nums = new Map<number, Num>();
  for (const [tag, inner] of elements(numberingXml, 'w:num')) {
    const levels = new Map<number, Level>();
    const starts = new Map<number, number>();
    for (const [over, content] of elements(inner, 'w:lvlOverride')) {
      const start = val(content, 'w:startOverride');
      if (start !== null) starts.set(Number(attr(over, 'w:ilvl')), Number(start));
      for (const [i, level] of readLevels(content)) levels.set(i, level);
    }
    const id = val(inner, 'w:abstractNumId') ?? '';
    const abstract = styleLinks.get(linkedTo.get(id) ?? '') ?? id;
    nums.set(Number(attr(tag, 'w:numId')), { abstract, levels, starts });
  }

  const styles = new Map<string, Style>();
  let defaultStyle = '';
  for (const [tag, inner] of elements(stylesXml, 'w:style')) {
    const id = attr(tag, 'w:styleId');
    const numId = val(inner, 'w:numId');
    styles.set(id, {
      basedOn: val(inner, 'w:basedOn') ?? '',
      numId: numId === null ? null : Number(numId),
      ilvl: Number(val(inner, 'w:ilvl') ?? 0),
    });
    if (attr(tag, 'w:type') === 'paragraph' && /^(1|true|on)$/.test(attr(tag, 'w:default')))
      defaultStyle = id;
  }
  return { abstracts, nums, styles, defaultStyle };
}

/** "3.", "3)", "3" or "Claim 3:", for the level that counts it. */
const ownNumber = (level: Level, ilvl: number): boolean =>
  level.format === 'decimal' &&
  new RegExp(`^(?:\\p{L}+\\s+)?%${ilvl + 1}\\s*[.):]?\\s*$`, 'u').test(level.text);

/** Work out the list item each paragraph is, over the whole document in order. */
export function numberParagraphs(paras: Para[], numbering: Numbering): void {
  const { abstracts, nums, styles, defaultStyle } = numbering;
  const counters = new Map<string, (number | undefined)[]>();
  const used = new Set<number>();

  /** The styles a paragraph takes its properties from, its own first. */
  const chain = (id: string): string[] => {
    const out: string[] = [];
    for (let s = id || defaultStyle; styles.has(s) && !out.includes(s);)
      s = styles.get(out[out.push(s) - 1] ?? '')?.basedOn ?? '';
    return out;
  };

  for (const p of paras) {
    const from = chain(p.style);
    const styled = from.map((s) => styles.get(s)).find((s) => s?.numId != null);
    p.styleListed = !!styled?.numId;
    const numId = p.numId ?? styled?.numId ?? 0;
    const num = nums.get(numId);
    // numId 0 takes a paragraph out of its style's list. One that names a list
    // nobody defined has no number either.
    if (!numId || !num) continue;
    // Deleted as a tracked change: not there any more, so it does not count.
    if (!p.text && /<w:(?:del|moveFrom)\b/.test(p.src.pPrXml)) continue;

    const levels = new Map([...(abstracts.get(num.abstract) ?? []), ...num.levels]);
    // In a style the level is not the one it names but the one that names it.
    const own = [...levels].find(([, l]) => l.style && from.includes(l.style))?.[0];
    const ilvl = p.ilvl ?? (p.numId === null ? (own ?? styled?.ilvl ?? 0) : 0);
    const level = levels.get(ilvl);
    if (!level) continue;

    let count = counters.get(num.abstract);
    if (!count) counters.set(num.abstract, (count = []));
    if (!used.has(numId)) {
      used.add(numId);
      for (const [i, start] of num.starts) count[i] = start - 1;
    }
    const n = (count[ilvl] ?? (num.starts.get(ilvl) ?? level.start) - 1) + 1;
    count[ilvl] = n;
    for (let i = ilvl + 1; i < count.length; i++)
      if (levels.get(i)?.restarts !== false) count[i] = undefined;

    const mark = level.format === 'bullet' || level.format === 'none' || !level.text.includes('%');
    p.item = {
      list: `${num.abstract}/${ilvl}`,
      n,
      label: mark ? 'mark' : ownNumber(level, ilvl) ? 'number' : 'other',
    };
  }
}
