import { describe, it, expect } from 'vitest';
import { patchAt, patchText } from './relabel.ts';
import {
  addChart,
  addFlow,
  addLabels,
  addSheets,
  amend,
  applyReading,
  commit,
  dropOff,
  editPatch,
  editSteps,
  glue,
  isLoose,
  kept,
  moveSheet,
  overPrinted,
  patchFor,
  patchLabels,
  redo,
  removeChart,
  removeLabel,
  renumber,
  renumberFigs,
  setJoin,
  setFigs,
  setOff,
  startHistory,
  toggleSkip,
  undo,
  writePatch,
} from './model.ts';
import { docOf, labelOf, sheetOf } from './fixture.ts';
import { insertAfter, stepSigns } from './flow.ts';
import type { FigDoc, Sheet } from './model.ts';
import type { Caption } from './relabel.ts';

describe('figure document', () => {
  it('hands out ids that are unique across sheets and labels', () => {
    let doc = docOf({}, {});
    doc = addLabels(doc, 1, [labelOf(), labelOf()]);
    doc = addLabels(doc, 2, [labelOf()]);
    const ids = doc.sheets.flatMap((s) => [s.id, ...s.labels.map((l) => l.id)]);
    expect(new Set(ids).size).toBe(5);
  });

  it('never reuses the id of something deleted', () => {
    let doc = addLabels(docOf({}), 1, [labelOf()]);
    const id = doc.sheets[0].labels[0].id;
    doc = addLabels(removeLabel(doc, 1, id), 1, [labelOf()]);
    expect(doc.sheets[0].labels[0].id).not.toBe(id);
  });

  it('leaves the sheets an edit did not touch identical, so they do not redraw', () => {
    const doc = addLabels(docOf({}, {}), 2, [labelOf()]);
    const id = doc.sheets[1].labels[0].id;
    const next = patchLabels(doc, 2, new Map([[id, { x: 5 }]]));
    expect(next.sheets[0]).toBe(doc.sheets[0]);
    expect(next.sheets[1].labels[0].x).toBe(5);
    expect(renumber(doc, '99', '1', '').sheets[1]).toBe(doc.sheets[1]);
  });

  it('renumbers a sign on every sheet', () => {
    let doc = addLabels(docOf({}, {}), 1, [labelOf({ sign: '12' }), labelOf({ sign: '14' })]);
    doc = addLabels(doc, 2, [labelOf({ sign: '12' })]);
    const next = renumber(doc, '12', '112', 'housing');
    expect(next.sheets.flatMap((s) => s.labels.map((l) => l.sign))).toEqual(['112', '14', '112']);
  });

  it('counts a sign as loose only while a line is still expected', () => {
    expect(isLoose(labelOf())).toBe(true);
    expect(isLoose(labelOf({ leader: 'none' }))).toBe(false);
    expect(isLoose(labelOf({ tips: [{ x: 1, y: 1 }] }))).toBe(false);
  });

  it('undoes and redoes, and drops the redo branch on a new edit', () => {
    const a = docOf({}, {});
    let h = commit(startHistory(a), setOff(a, [1], true));
    h = undo(h);
    expect(h.now).toBe(a);
    expect(kept(redo(h).now).sheets).toHaveLength(1);
    h = commit(h, toggleSkip(h.now, '10'));
    expect(redo(h)).toBe(h);
    expect(undo(undo(h)).now).toBe(a);
  });

  it('records no step for an edit that changed nothing', () => {
    const h = startHistory(docOf({}));
    expect(commit(h, h.now)).toBe(h);
  });
});

const figs = (d: FigDoc | Sheet[]) => ('sheets' in d ? d.sheets : d).map((s) => s.figs);
const reading = (figs: string[], signs: string[] = []) => ({
  figs,
  signs,
  captions: [],
  prose: false,
});

describe('figure numbers', () => {
  it('counts on from the sheet before where the file does not say', () => {
    expect(figs(docOf({}, {}))).toEqual(['1', '2']);
    expect(figs(docOf({ figs: '3a, 3b' }, {}, {}))).toEqual(['3a, 3b', '4', '5']);
  });

  it('gives no number twice', () => {
    expect(figs(docOf({ figs: '1' }, {}, { figs: '2' }, {}))).toEqual(['1', '', '2', '3']);
  });

  it('counts anew around a number the drafter sets, and leaves that alone', () => {
    let d = setFigs(docOf({}, {}, {}), 2, '5');
    expect(figs(d)).toEqual(['1', '5', '6']);
    expect(figs(kept(setOff(d, [1], true)))).toEqual(['5', '6']);
    d = { ...d, sheets: applyReading(d.sheets, 2, reading(['7'])) };
    expect(figs(d)).toEqual(['1', '5', '6']);
  });

  it('takes a number that was read, and lets the others follow', () => {
    const d = docOf({ unread: true }, { unread: true }, {});
    const read = applyReading(d.sheets, 1, reading(['4'], ['10', '12']));
    expect(figs(read)).toEqual(['4', '5', '6']);
    expect(read[0]).toMatchObject({ from: 'scan', printed: ['10', '12'] });
    expect(read[0]).not.toHaveProperty('unread');
    expect(read[1].unread).toBe(true);
  });

  it('keeps counting where nothing could be read', () => {
    const d = docOf({ unread: true }, {});
    expect(figs(applyReading(d.sheets, 1, null))).toEqual(['1', '2']);
    expect(applyReading(d.sheets, 1, reading([]))[0]).toMatchObject({ from: 'count' });
  });

  it('prefers its own reading to the hidden text of a scanner, if it has one', () => {
    const d = docOf({ figs: '56', from: 'scan', unread: true }, {});
    expect(figs(d)).toEqual(['56', '57']);
    expect(figs(applyReading(d.sheets, 1, reading(['5c'])))[0]).toBe('5c');
    expect(figs(applyReading(d.sheets, 1, reading([])))).toEqual(['56', '57']);
  });

  it('comes to the same numbers in whatever order the sheets are read', () => {
    const texts = [['1e', '1f'], ['1g'], ['2']];
    for (const order of [
      [0, 1, 2],
      [2, 1, 0],
      [1, 2, 0],
    ]) {
      let { sheets } = docOf({ unread: true }, { unread: true }, { unread: true });
      for (const i of order) sheets = applyReading(sheets, i + 1, reading(texts[i]));
      expect(figs(sheets)).toEqual(['1e, 1f', '1g', '2']);
    }
  });

  it('corrects one reading by the next', () => {
    const d = docOf({ unread: true }, { unread: true });
    const one = applyReading(d.sheets, 1, reading(['14']));
    expect(figs(one)).toEqual(['14', '15']);
    expect(figs(applyReading(one, 2, reading(['1b'])))).toEqual(['1a', '1b']);
  });
});

describe('flowcharts', () => {
  const steps = (d: FigDoc, i: number, c = 0) => stepSigns(d.sheets[i].flow!.charts[c]);

  it('come last, on A4, with the next figure number', () => {
    const d = addFlow(docOf({ figs: '1' }, { figs: '2a, 2b' }), ['I', 'II', 'IV']);
    expect(figs(d)).toEqual(['1', '2a, 2b', '3']);
    expect(d.sheets[2]).toMatchObject({ w: 595.28, h: 841.89, src: '', labels: [] });
    expect(steps(d, 2)).toEqual(['I', 'II', 'IV']);
    const ids = d.sheets.flatMap((s) => [s.id, ...(s.flow?.charts.flat() ?? []).map((x) => x.id)]);
    expect(new Set(ids).size).toBe(ids.length);
    expect(Math.max(...ids)).toBe(d.seq);
  });

  it('carry the numerals on where the text has none, and the choice of lines', () => {
    let d = addFlow(docOf(), []);
    expect(steps(d, 0)).toEqual(['I', 'II', 'III']);
    d = addFlow(setJoin(d, d.sheets[0].id, { arrows: false }), []);
    expect(steps(d, 1)).toEqual(['IV', 'V', 'VI']);
    expect(d.sheets[1].flow?.arrows).toBe(false);
  });

  it('always have a number, as their caption is ours to write', () => {
    let d = addFlow(docOf({ figs: '2' }), []);
    d = addSheets(setFigs(d, 1, '1'), [sheetOf({ figs: '2' }), sheetOf({ figs: '5' })]);
    expect(figs(d)).toEqual(['1', '6', '2', '5']);
  });

  it('follow the drawings that are added after them, unless numbered by hand', () => {
    const d = addFlow(docOf(), []);
    const later = addSheets(d, [sheetOf(), sheetOf()]);
    expect(later.sheets.map((s) => !!s.flow)).toEqual([false, false, true]);
    expect(figs(later)).toEqual(['1', '2', '3']);
    const fixed = addSheets(setFigs(d, d.sheets[0].id, '1'), [sheetOf()]);
    expect(fixed.sheets.map((s) => !!s.flow)).toEqual([true, false]);
  });

  it('join their sub-steps only when told to, and then the next flowchart does too', () => {
    const d = addFlow(docOf(), ['I', 'I.1']);
    expect(d.sheets[0].flow!.linked).toBeFalsy();
    const next = addFlow(setJoin(d, d.sheets[0].id, { linked: true }), []);
    expect(next.sheets.map((s) => s.flow?.linked)).toEqual([true, true]);
    expect(next.sheets[1].flow!.arrows).toBe(true);
  });

  it('take sub-steps of the text into the box of their step', () => {
    const d = addFlow(docOf(), ['I', 'I.1', 'I.2', 'II']);
    const [chart] = d.sheets[0].flow!.charts;
    expect(chart.map((s) => !!s.sub)).toEqual([false, true, true, false]);
    expect(steps(d, 0)).toEqual(['I', 'I.1', 'I.2', 'II']);
    expect(d.seq).toBe(Math.max(...chart.map((s) => s.id)));
    expect(steps(renumber(d, 'I', 'III', ''), 0)).toEqual(['III', 'III.1', 'III.2', 'II']);
    // A further one carries on after the step, not after its sub-steps.
    expect(steps(addFlow(addFlow(docOf(), ['I', 'I.1']), []), 1)).toEqual(['II', 'III', 'IV']);
  });

  it('take new steps with ids of their own', () => {
    let d = addFlow(docOf({}), []);
    d = editSteps(d, d.sheets[1].id, 0, (all, newId) => insertAfter(all, null, [{ id: newId() }]));
    expect(steps(d, 1)).toEqual(['I', 'II', 'III', 'IV']);
    expect(d.sheets[1].flow?.charts[0][3].id).toBe(d.seq);
    // A sheet without steps has none to edit.
    expect(editSteps(d, 1, 0, () => []).sheets[0].flow).toBeUndefined();
  });

  it('follow a numeral that changes in the text, the other steps staying what they are', () => {
    const d = renumber(addFlow(docOf({}), ['I', 'II', 'III']), 'II', 'IX', '');
    expect(steps(d, 1)).toEqual(['I', 'IX', 'III']);
  });

  it('share a sheet, each with a number, and the sheets behind count on from there', () => {
    let d = addFlow(addFlow(docOf({ figs: '1' }), []), []);
    const id = d.sheets[1].id;
    d = addChart(d, id, []);
    expect(figs(d)).toEqual(['1', '2, 3', '4']);
    expect(steps(d, 1)).toEqual(['I', 'II', 'III']);
    expect(steps(d, 1, 1)).toEqual(['VII', 'VIII', 'IX']);
    const ids = d.sheets.flatMap((s) => [s.id, ...(s.flow?.charts.flat() ?? []).map((x) => x.id)]);
    expect(new Set(ids).size).toBe(ids.length);
    expect(Math.max(...ids)).toBe(d.seq);
    // Editing one leaves the other alone.
    const e = editSteps(d, id, 1, (all) => all.slice(0, 1));
    expect(e.sheets[1].flow?.charts[0]).toBe(d.sheets[1].flow?.charts[0]);
    expect(steps(e, 1, 1)).toEqual(['VII']);
    expect(figs(removeChart(d, id, 0))).toEqual(['1', '2', '3']);
    expect(steps(removeChart(d, id, 0), 1)).toEqual(['VII', 'VIII', 'IX']);
  });

  it('share a sheet numbered by hand', () => {
    let d = addFlow(docOf({ figs: '1' }, { figs: '8' }), []);
    const id = d.sheets[2].id;
    // 8 is another drawing.
    d = addChart(setFigs(d, id, '7'), id, []);
    expect(figs(d)[2]).toBe('7, 9');
    expect(figs(removeChart(d, id, 0))[2]).toBe('9');
    expect(figs(setFigs(d, id, '5a'))[2]).toBe('5a, 5b');
    expect(figs(setFigs(d, id, '5-6'))[2]).toBe('5, 6');
  });

  it('follow a renumbered step in both charts of a sheet', () => {
    let d = addFlow(docOf(), ['I', 'II']);
    d = addChart(d, d.sheets[0].id, ['II', 'III']);
    d = renumber(d, 'II', 'V', '');
    expect([steps(d, 0), steps(d, 0, 1)]).toEqual([
      ['I', 'V'],
      ['V', 'III'],
    ]);
  });
});

describe('which pages, and in which order', () => {
  it('leaves a page out without losing its place or what is on it', () => {
    const doc = addLabels(docOf({ figs: '1' }, { figs: '2' }, { figs: '3' }), 2, [labelOf()]);
    const out = setOff(doc, [2], true);
    expect(figs(kept(out))).toEqual(['1', '3']);
    expect(figs(out)).toEqual(['1', '2', '3']);
    const back = kept(setOff(out, [2], false));
    expect(back.sheets[1].labels).toHaveLength(1);
    expect(figs(back)).toEqual(['1', '2', '3']);
  });

  it('is the document itself while nothing is left out', () => {
    const doc = docOf({}, {});
    expect(kept(doc)).toBe(doc);
  });

  it('counts past a page that is left out, and past a page of text', () => {
    const doc = docOf({}, {}, { prose: true }, {});
    expect(figs(doc)).toEqual(['1', '2', '', '3']);
    expect(figs(setOff(doc, [1], true))).toEqual(['', '1', '', '2']);
    expect(figs(setOff(setOff(doc, [1], true), [1], false))).toEqual(['1', '2', '', '3']);
  });

  it('gives the number of a page that is left out to another', () => {
    const doc = setOff(docOf({ figs: '1' }, {}), [1], true);
    expect(figs(kept(doc))).toEqual(['1']);
  });

  it('moves a page in front of another, or to the end', () => {
    const doc = docOf({ figs: '1' }, { figs: '2' }, { figs: '3' });
    expect(figs(moveSheet(doc, 3, 1))).toEqual(['3', '1', '2']);
    expect(figs(moveSheet(doc, 1, null))).toEqual(['2', '3', '1']);
  });

  it('counts anew after a move, and takes one that changes nothing for none', () => {
    const doc = docOf({ page: 0 }, { page: 1 }, { page: 2 });
    const moved = moveSheet(doc, 3, 1);
    expect(moved.sheets.map((s) => [s.page, s.figs])).toEqual([
      [2, '1'],
      [0, '2'],
      [1, '3'],
    ]);
    expect(moveSheet(doc, 2, 3)).toBe(doc);
    expect(moveSheet(doc, 3, null)).toBe(doc);
    expect(moveSheet(doc, 2, 2)).toBe(doc);
  });

  it('forgets what was left out', () => {
    expect(dropOff(setOff(docOf({}, {}), [1], true)).sheets).toHaveLength(1);
  });

  it('takes a page that turns out to be text out, in every state there is to go back to', () => {
    const start = docOf({ unread: true }, {});
    let h = commit(startHistory(start), toggleSkip(start, '10'));
    h = amend(h, (s) => applyReading(s, 1, { ...reading([]), prose: true }));
    for (const d of [h.now, undo(h).now]) {
      expect(figs(kept(d))).toEqual(['1']);
      expect(d.sheets[0]).toMatchObject({ off: true, prose: true });
    }
  });

  it('settles what was read file by file', () => {
    // "14" beside a 1b is a 1a, but not when the 1b is in another file.
    const d = docOf({ src: 'a', unread: true }, { src: 'b', unread: true });
    const one = applyReading(d.sheets, 1, reading(['14']));
    expect(figs(applyReading(one, 2, reading(['1b'])))).toEqual(['14', '1b']);
  });
});

const caption = (y: number, of = [0], text = 'FIG. #'): Caption => ({
  box: { x0: 200, y0: y, x1: 260, y1: y + 20 },
  turn: 0,
  text,
  of,
});
/** What the glued labels say, sheet by sheet. */
const glued = (d: FigDoc) => d.sheets.map((s) => s.patches?.map((p) => patchText(s.figs, p)) ?? []);

describe('figure labels glued over the printed ones', () => {
  it('follow the number of their sheet', () => {
    let doc = docOf({ figs: '3', captions: [caption(700)] });
    doc = glue(doc, 1, overPrinted(doc.sheets[0]));
    expect(glued(doc)).toEqual([['FIG. 3']]);
    expect(glued(setFigs(doc, 1, '5a'))).toEqual([['FIG. 5A']]);
    expect(overPrinted(doc.sheets[0])).toEqual([]);
  });

  it('give one number each where a sheet has several', () => {
    let doc = docOf({ figs: '2a, 2b', captions: [caption(300, [1]), caption(700, [0])] });
    doc = glue(doc, 1, overPrinted(doc.sheets[0]));
    expect(glued(doc)).toEqual([['FIG. 2B', 'FIG. 2A']]);
  });

  it('set the number of their sheet when one is written on them', () => {
    let doc = docOf({ figs: '2a, 2b', captions: [caption(300, [1]), caption(700, [0])] }, {});
    doc = glue(doc, 1, overPrinted(doc.sheets[0]));
    const [b] = doc.sheets[0].patches!;
    doc = writePatch(doc, 1, b.id, 'Fig. 4 (Prior Art)');
    expect(figs(doc)).toEqual(['2a, 4', '5']);
    expect(glued(doc)[0]).toEqual(['Fig. 4 (Prior Art)', 'FIG. 2A']);
    doc = writePatch(doc, 1, b.id, 'Prior Art');
    expect(figs(doc)[0]).toBe('2a, 4');
    expect(glued(doc)[0][0]).toBe('Prior Art');
  });

  it('put by hand are worded like the others, one number after the other, then blank', () => {
    let doc = docOf({ figs: '1', captions: [caption(700, [0], 'Figur # (X)')] }, { figs: '2, 3' });
    const put = () => {
      doc = glue(doc, 2, [patchFor(doc, doc.sheets[1], { x: 300, y: 700 }, 14)]);
    };
    put();
    put();
    put();
    expect(glued(doc)[1]).toEqual(['Figur 2', 'Figur 3', '']);
    expect(
      patchFor(docOf({ figs: '1' }), docOf({ figs: '1' }).sheets[0], { x: 1, y: 1 }, 14)
    ).toEqual(expect.objectContaining({ text: 'Fig. #' }));
  });

  it('are changed and taken off again', () => {
    let doc = glue(docOf({ figs: '1' }), 1, [patchAt({ x: 100, y: 100 }, 14, 'Fig. #')]);
    const [{ id }] = doc.sheets[0].patches!;
    doc = editPatch(doc, 1, id, { turn: 90 });
    expect(doc.sheets[0].patches).toEqual([expect.objectContaining({ id, turn: 90 })]);
    expect(removeLabel(doc, 1, id).sheets[0].patches).toEqual([]);
  });

  it('are where they belong on the sheet that was read', () => {
    const d = docOf({ unread: true });
    const c = { ...caption(0), box: { x0: 0.5, y0: 0.5, x1: 0.6, y1: 0.55 } };
    const [s] = applyReading(d.sheets, 1, { ...reading(['3']), captions: [c] });
    expect(s.captions?.[0].box).toEqual({ x0: 297.5, y0: 421, x1: 357, y1: 463.1 });
  });
});

describe('renumberFigs', () => {
  const printed = { captions: [caption(700)] };
  it('numbers the figures as they stand and relabels only what changes', () => {
    const doc = docOf(
      { figs: '1', ...printed },
      { figs: '3', ...printed },
      { figs: '2', ...printed }
    );
    const next = renumberFigs(doc);
    expect(figs(next)).toEqual(['1', '2', '3']);
    expect(glued(next)).toEqual([[], ['FIG. 2'], ['FIG. 3']]);
    expect(renumberFigs(next)).toBe(next);
  });

  it('keeps the views of a figure together, and takes other files for other figures', () => {
    const doc = docOf(
      { src: 'b', figs: '1' },
      { src: 'a', figs: '1a' },
      { src: 'a', figs: '1b, 2' },
      { src: 'b', figs: '2' }
    );
    expect(figs(renumberFigs(doc))).toEqual(['1', '2a', '2b, 3', '4']);
  });

  it('letters the views in their new order, and drops the letter of a single one', () => {
    const doc = docOf(
      { figs: '5b' },
      { figs: '5a' },
      { figs: '7c' },
      { figs: '8' },
      { figs: '8a' }
    );
    expect(figs(renumberFigs(doc))).toEqual(['1a', '1b', '2', '3', '3a']);
  });

  it('passes over text and what is left out, and leaves counted ones to be counted', () => {
    let doc = docOf({ figs: '9' }, { prose: true }, {}, { figs: '4' }, { figs: '5' });
    doc = setOff(doc, [1], true);
    const next = kept(renumberFigs(doc));
    expect(figs(next)).toEqual(['', '1', '2', '3']);
    expect(next.sheets.map((s) => s.from)).toEqual([undefined, 'count', 'drafter', 'drafter']);
  });

  it('leaves a flowchart its turn', () => {
    const doc = addFlow(docOf({ figs: '2' }, { figs: '1' }), ['I', 'II']);
    const flow = doc.sheets[2].id;
    expect(figs(renumberFigs(moveSheet(doc, flow, 2)))).toEqual(['1', '2', '3']);
  });

  it('does nothing to figures that are in order', () => {
    const doc = docOf({ figs: '1a, 1b' }, { figs: '2' }, {});
    expect(renumberFigs(doc)).toBe(doc);
  });
});

describe('amend', () => {
  it('does not take two states of a glued label, or a page left out, for one', () => {
    const start = glue(docOf({ figs: '1' }, { unread: true }), 1, [
      patchAt({ x: 9, y: 9 }, 14, 'Fig. #'),
    ]);
    const [{ id }] = start.sheets[0].patches!;
    let h = commit(startHistory(start), editPatch(start, 1, id, { turn: 90 }));
    h = commit(h, setOff(h.now, [1], true));
    h = amend(h, (s) => applyReading(s, 2, null));
    expect(h.now.sheets[0].off).toBe(true);
    expect(undo(h).now.sheets[0].off).toBeUndefined();
    expect(undo(undo(h)).now.sheets[0].patches?.[0].turn).toBe(0);
  });

  it('does not take two states of a flowchart for one', () => {
    const start = addFlow(docOf({ unread: true }), []);
    const id = start.sheets[1].id;
    let h = commit(startHistory(start), setJoin(start, id, { arrows: false }));
    h = amend(h, (all) => applyReading(all, 1, reading(['4'])));
    expect(figs(h.now)).toEqual(['4', '5']);
    expect(h.now.sheets[1].flow?.arrows).toBe(false);
    expect(undo(h).now.sheets[1].flow?.arrows).toBe(true);
  });

  it('reaches every state, takes no undo step, and keeps shared sheets shared', () => {
    const start = docOf({ unread: true }, {});
    let h = startHistory(start);
    h = commit(h, addLabels(h.now, 2, [labelOf()]));
    h = commit(h, addSheets(h.now, [sheetOf()]));
    h = undo(h);
    h = amend(h, (all) => applyReading(all, 1, reading(['4'])));
    expect(h.past).toHaveLength(1);
    expect(figs(h.now)).toEqual(['4', '5']);
    const before = undo(h).now;
    expect(figs(before)).toEqual(['4', '5']);
    // Sheet 1 is the same in both: undo tells by that which sheet it changed.
    expect(before.sheets[0]).toBe(h.now.sheets[0]);
    expect(before.sheets[1]).not.toBe(h.now.sheets[1]);
    expect(figs(redo(h).now)).toEqual(['4', '5', '6']);
  });
});
