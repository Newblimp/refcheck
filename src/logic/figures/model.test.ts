import { describe, it, expect } from 'vitest';
import {
  addChart,
  addFlow,
  addLabels,
  addSheets,
  amend,
  applyReading,
  commit,
  editSteps,
  isLoose,
  patchLabels,
  redo,
  removeChart,
  removeLabel,
  removeSheet,
  renumber,
  setArrows,
  setFigs,
  startHistory,
  toggleSkip,
  undo,
} from './model.ts';
import { docOf, labelOf, sheetOf } from './fixture.ts';
import { insertAfter, stepSigns } from './flow.ts';
import type { FigDoc, Sheet } from './model.ts';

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
    let h = commit(startHistory(a), removeSheet(a, 1));
    h = undo(h);
    expect(h.now).toBe(a);
    expect(redo(h).now.sheets).toHaveLength(1);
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
const reading = (figs: string[], signs: string[] = []) => ({ figs, signs, prose: false });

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
    expect(figs(removeSheet(d, 1))).toEqual(['5', '6']);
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
    d = addFlow(setArrows(d, d.sheets[0].id, false), []);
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

describe('amend', () => {
  it('does not take two states of a flowchart for one', () => {
    const start = addFlow(docOf({ unread: true }), []);
    const id = start.sheets[1].id;
    let h = commit(startHistory(start), setArrows(start, id, false));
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
