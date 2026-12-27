import { describe, it, expect } from 'vitest';
import {
  addLabels,
  commit,
  isLoose,
  patchLabels,
  redo,
  removeLabel,
  removeSheet,
  renumber,
  startHistory,
  toggleSkip,
  undo,
} from './model.ts';
import { docOf, labelOf } from './fixture.ts';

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
