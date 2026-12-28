import { describe, it, expect, beforeEach, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/preact';
import { extractData } from '../../logic/extract.ts';
import { docOf, inkOf, labelOf, sheetOf } from '../../logic/figures/fixture.ts';
import { maybe, q } from '../../test/helpers.ts';
import { Figures } from './Figures.tsx';
import * as store from './store.ts';
import type { ComponentProps } from 'preact';
import type { FigDoc } from '../../logic/figures/model.ts';
import type { SheetReading } from '../../logic/figures/readSheet.ts';
import type { ReadSheet } from './engine.ts';

// The figure editor end to end, minus what jsdom cannot do: PDF.js and the
// canvas (engine.ts) and IndexedDB (store.ts) are replaced, everything between
// the pointer and the document is real. What the export writes is covered by
// logic/figures/exportPdf.test.ts, so here only the call is checked.

/** File name → the sheets it contains. */
const files: Record<string, ReadSheet[]> = {};
vi.mock('./engine.ts', () => ({
  readSource: vi.fn(async (src: { id: string; name: string }) => {
    const read = files[src.name];
    if (!read) throw new Error('unreadable');
    return read.map((r) => ({ ...r, sheet: { ...r.sheet, src: src.id } }));
  }),
  renderSheet: vi.fn(async () => document.createElement('canvas')),
  greySheet: vi.fn(async () => ({ data: new Uint8Array(1), w: 1, h: 1 })),
  inkMap: vi.fn(async () => inkOf([{ x0: 200, y0: 300, x1: 400, y1: 500 }])),
  rasterFor: vi.fn(),
}));
/** What the reader makes of the sheets it is given, in turn; a function to throw. */
const readings: (Partial<SheetReading> | Error)[] = [];
const openReader = vi.hoisted(() => vi.fn());
vi.mock('./ocr.ts', () => ({ openReader }));
vi.mock('./store.ts', () => ({
  loadFigures: vi.fn(async () => null),
  saveDoc: vi.fn(async () => {}),
  saveSources: vi.fn(async () => {}),
}));
const exportFigures = vi.hoisted(() =>
  vi.fn(async (_job: { doc: FigDoc; arial: Uint8Array | null }) => ({
    bytes: new Uint8Array(4),
    rasterized: [],
    arial: !!_job.arial,
  }))
);
vi.mock('../../logic/figures/exportPdf.ts', () => ({ exportFigures }));

const TEXT = [
  'Fig. 1 shows a device 10 with a housing 12 and a cover 14.',
  'Fig. 2 shows the cover 14 with a seal 16.',
].join('\n');

const page = (figs: string, chars = 20): ReadSheet => ({ chars, sheet: sheetOf({ figs }) });

/** What jsdom's unlaid-out pane (800×600) makes of an A4 sheet. */
const Z = (600 - 32) / 842;

const setup = async (over: Partial<ComponentProps<typeof Figures>> = {}) => {
  const props = {
    lang: 'en' as const,
    active: true,
    desc: extractData(TEXT, 'en', {}, true, false),
    descText: TEXT,
    claims: null,
    refList: '',
    incoming: [new File(['x'], 'drawings.pdf')] as File[] | null,
    onTaken: vi.fn(),
    onChoose: vi.fn(),
    onCount: vi.fn(),
    ...over,
  };
  const view = render(<Figures {...props} />);
  // The app clears `incoming` as soon as it is told the files were taken.
  if (props.incoming) view.rerender(<Figures {...props} incoming={null} />);
  if (props.incoming) await screen.findByLabelText('Sheets');
  // The ink map settles, so that proposals are the real ones.
  await act(async () => {});
  return { ...view, props };
};

const svg = () => q<SVGSVGElement>(document, '.fig-page svg');
const point = (x: number, y: number) => ({ clientX: x * Z, clientY: y * Z, pointerId: 1 });
const click = (x: number, y: number, keys: object = {}, on: Element = svg()) => {
  fireEvent.pointerDown(on, { ...point(x, y), button: 0, ...keys });
  fireEvent.pointerUp(svg(), { ...point(x, y), button: 0, ...keys });
};
const drag = (from: [number, number], to: [number, number], on: Element = svg()) => {
  fireEvent.pointerDown(on, { ...point(...from), button: 0 });
  fireEvent.pointerMove(svg(), point(...to));
  fireEvent.pointerUp(svg(), { ...point(...to), button: 0 });
};
const key = (k: string, mods: object = {}) => fireEvent.keyDown(document.body, { key: k, ...mods });
const type = (s: string) => [...s].forEach((c) => key(c));

/** The labels on the sheet as "sign:lines", in the order they were added. */
const onSheet = () =>
  [...document.querySelectorAll('.fig-page .fl:not(.ghost)')].map(
    (g) => `${g.querySelector('text')?.textContent}:${g.querySelectorAll('.fl-ink').length}`
  );
const labelBoxOf = (sign: string) => {
  const g = [...document.querySelectorAll('.fig-page .fl:not(.ghost)')].find(
    (x) => x.querySelector('text')?.textContent === sign
  );
  if (!g) throw new Error(`no label ${sign}`);
  return q<SVGElement>(g, '.fl-box');
};
const next = () => q(document, '.fig-hint b').textContent;
const list = () => within(q(document, '.fig-list'));

beforeEach(() => {
  vi.clearAllMocks();
  readings.length = 0;
  openReader.mockImplementation(async () => ({
    read: async () => {
      const r = readings.shift();
      if (r instanceof Error) throw r;
      return { figs: [], signs: [], prose: false, ...r };
    },
    close: () => {},
  }));
  for (const k of Object.keys(files)) delete files[k];
  files['drawings.pdf'] = [page('1'), page('2')];
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => ({ arrayBuffer: async () => new ArrayBuffer(8) }))
  );
});

describe('Figures: taking files in', () => {
  it('opens on the first figure with the first sign it is described with', async () => {
    const { props } = await setup();
    expect(document.querySelectorAll('.fig-thumb')).toHaveLength(2);
    expect(next()).toBe('10');
    expect(props.onTaken).toHaveBeenCalled();
    await waitFor(() => expect(props.onCount).toHaveBeenLastCalledWith(2));
  });

  it('leaves the text pages of a whole application out, and adds them on request', async () => {
    files['drawings.pdf'] = [page('', 3000), page('1')];
    await setup();
    expect(document.querySelectorAll('.fig-thumb')).toHaveLength(1);
    fireEvent.click(screen.getByText('Add anyway'));
    expect(document.querySelectorAll('.fig-thumb')).toHaveLength(2);
  });

  it('numbers the sheets itself when the files do not say', async () => {
    files['drawings.pdf'] = [page(''), page('')];
    await setup();
    expect(q(document, '.fig-strip').textContent).toMatch(/Fig\. 1.*Fig\. 2/);
  });

  it('says which file could not be read, and keeps the others', async () => {
    await setup({ incoming: [new File(['x'], 'drawings.pdf'), new File(['x'], 'scan.tiff')] });
    expect(screen.getByRole('alert').textContent).toContain('scan.tiff');
    expect(document.querySelectorAll('.fig-thumb')).toHaveLength(2);
  });

  it('takes a picture from the clipboard', async () => {
    files['image.png'] = [page('')];
    await setup();
    const paste = Object.assign(new Event('paste', { cancelable: true }), {
      clipboardData: { files: [new File(['x'], 'image.png', { type: 'image/png' })] },
    });
    fireEvent(window, paste);
    await waitFor(() => expect(document.querySelectorAll('.fig-thumb')).toHaveLength(3));
  });

  it('brings back what was saved', async () => {
    const saved = docOf({ src: 's', figs: '1' });
    saved.sheets[0].labels.push(labelOf({ sign: '12', tips: [{ x: 1, y: 1 }] }));
    vi.mocked(store.loadFigures).mockResolvedValueOnce({
      doc: saved,
      sources: [{ id: 's', kind: 'pdf', name: 'a.pdf', blob: new Blob() }],
    });
    await setup({ incoming: null });
    await waitFor(() => expect(onSheet()).toEqual(['12:1']));
    // Nothing has changed, so nothing is written.
    expect(store.saveDoc).not.toHaveBeenCalled();
  });
});

describe('Figures: one click per sign', () => {
  it('places the signs of the figure in turn, each with its line', async () => {
    await setup();
    click(250, 300);
    expect(next()).toBe('12');
    click(200, 400);
    click(400, 400);
    expect(onSheet()).toEqual(['10:1', '12:1', '14:1']);
    expect(q(document, '.fig-done').textContent).toContain('Fig. 1 has all its signs');
    expect(list().getByText(/ON NO FIGURE YET \(1\)/i)).toBeInTheDocument();
  });

  it('puts the number where a drag from the element ends', async () => {
    await setup();
    drag([250, 300], [100, 120]);
    const text = q(document, '.fig-page .fl text');
    expect(Number(text.getAttribute('x'))).toBeCloseTo(100, 0);
    expect(onSheet()).toEqual(['10:1']);
  });

  it('adds a line to a number the drag ends on, and with Ctrl+click', async () => {
    await setup();
    drag([250, 300], [100, 120]);
    drag([300, 300], [100, 120]);
    expect(onSheet()).toEqual(['10:2']);
    click(350, 300, { ctrlKey: true });
    expect(onSheet()).toEqual(['10:3']);
    expect(next()).toBe('12');
  });

  it('adds a line with Ctrl+click after the last sign as well', async () => {
    await setup();
    for (const x of [220, 280, 340]) click(x, 300);
    expect(maybe(document, '.fig-hint b')).toBeNull();
    click(390, 300, { ctrlKey: true });
    expect(onSheet()).toEqual(['10:1', '12:1', '14:2']);
  });

  it('keeps the sign with Shift, and leaves the line out with Alt', async () => {
    await setup();
    click(250, 300, { shiftKey: true });
    expect(next()).toBe('10');
    click(350, 300, { altKey: true });
    expect(onSheet()).toEqual(['10:1', '10:0']);
  });

  it('shows what the click would do before it is made', async () => {
    await setup();
    fireEvent.pointerMove(svg(), { ...point(250, 300), pointerType: 'mouse' });
    await waitFor(() => expect(maybe(document, '.fl.ghost text')?.textContent).toBe('10'));
    expect(onSheet()).toEqual([]);
  });

  it('draws arrows from the next sign on, without touching the ones before', async () => {
    await setup();
    key('a');
    click(250, 300);
    key('l');
    click(200, 400);
    expect(document.querySelectorAll('.fig-page .fl-head')).toHaveLength(1);
    // Picking a number out by hand is what restyles it.
    click(0, 0, {}, labelBoxOf('10'));
    key('l');
    expect(document.querySelectorAll('.fig-page .fl-head')).toHaveLength(0);
  });
});

describe('Figures: other signs than the text has in mind', () => {
  it('places any number that is typed, and warns when the text does not have it', async () => {
    await setup();
    type('99');
    expect(q(document, '.fig-hint').textContent).toContain('not in the text');
    click(250, 300);
    expect(onSheet()).toEqual(['99:1']);
    expect(list().getByText(/NOT IN THE DESCRIPTION \(1\)/i)).toBeInTheDocument();
    expect(maybe(document, '.fl.bad text')?.textContent).toBe('99');
    // … and the queue goes on where it was.
    expect(next()).toBe('10');
  });

  it('uses a sign again', async () => {
    await setup();
    click(250, 300);
    type('10');
    click(350, 300);
    expect(onSheet()).toEqual(['10:1', '10:1']);
  });

  it('corrects a number in place', async () => {
    await setup();
    click(250, 300);
    const box = labelBoxOf('10');
    click(0, 0, {}, box);
    click(0, 0, {}, box);
    const input = q<HTMLInputElement>(document, '.fig-edit');
    fireEvent.input(input, { target: { value: '12' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onSheet()).toEqual(['12:1']);
    expect(maybe(document, '.fl.bad')).toBeNull();
  });

  it('follows a sign that was renumbered in the text', async () => {
    const { rerender, props } = await setup();
    click(250, 300);
    click(200, 400);
    const text = TEXT.replace('housing 12', 'housing 22');
    const desc = extractData(text, 'en', {}, true, false);
    rerender(<Figures {...props} incoming={null} desc={desc} descText={text} />);
    expect(list().getByText(/now 22 in the text/)).toBeInTheDocument();
    fireEvent.click(screen.getByText('12 → 22'));
    expect(onSheet()).toEqual(['10:1', '22:1']);
    expect(list().queryByText(/NOT IN THE DESCRIPTION/i)).toBeNull();
  });

  it('takes a sign off the list when the figures do not need it', async () => {
    await setup();
    expect(q(document, '.fig-progress').textContent).toContain('0 of 4');
    fireEvent.click(screen.getByLabelText('10 is not needed in the figures'));
    expect(q(document, '.fig-progress').textContent).toContain('0 of 3');
    expect(next()).toBe('12');
  });
});

describe('Figures: signs selected from the list', () => {
  const pickRow = (sign: string, keys: object = {}) => {
    const row = [...document.querySelectorAll('.fig-row')].find(
      (r) => r.querySelector('.sign-n')?.textContent === sign
    );
    fireEvent.click(row as Element, keys);
  };
  const chosen = () =>
    [...document.querySelectorAll('.fig-row[aria-pressed="true"] .sign-n')].map(
      (n) => n.textContent
    );

  it('puts all of them around the figure with one button, then connects each', async () => {
    await setup();
    pickRow('14');
    pickRow('10');
    expect(chosen()).toEqual(['10', '14']);
    fireEvent.click(screen.getByText('Add 2 selected'));
    expect([...onSheet()].sort()).toEqual(['10:0', '14:0']);
    expect(chosen()).toEqual([]);
    expect(next()).toBe('10');
    click(250, 300);
    click(350, 300);
    expect([...onSheet()].sort()).toEqual(['10:1', '14:1']);
    expect(next()).toBe('12');
    // One step back undoes one step.
    key('z', { ctrlKey: true });
    key('z', { ctrlKey: true });
    key('z', { ctrlKey: true });
    expect(onSheet()).toEqual([]);
  });

  it('or places them click by click, in the order they were selected', async () => {
    await setup();
    pickRow('14');
    pickRow('12');
    expect(next()).toBe('14');
    click(250, 300);
    expect(chosen()).toEqual(['12']);
    expect(next()).toBe('12');
    click(350, 300);
    expect(onSheet()).toEqual(['14:1', '12:1']);
    expect(screen.queryByText(/selected/)).toBeNull();
    expect(next()).toBe('10');
  });

  it('selects a range with Shift, a whole section with "all", and lets go again', async () => {
    await setup();
    pickRow('10');
    pickRow('14', { shiftKey: true });
    expect(chosen()).toEqual(['10', '12', '14']);
    pickRow('12');
    expect(chosen()).toEqual(['10', '14']);
    const all = screen.getByLabelText('Select all: Described with Fig. 1');
    fireEvent.click(all);
    expect(chosen()).toEqual(['10', '12', '14']);
    fireEvent.click(all);
    expect(chosen()).toEqual([]);
    pickRow('10');
    key('Escape');
    expect(chosen()).toEqual([]);
    pickRow('10');
    fireEvent.click(screen.getByLabelText(/^Clear the selection/));
    expect(chosen()).toEqual([]);
  });

  it('keeps the selection for another sheet, and steps through it alone', async () => {
    await setup();
    pickRow('12');
    pickRow('16');
    key('ArrowRight');
    expect(next()).toBe('12');
    key('ArrowDown');
    expect(next()).toBe('16');
    key('ArrowDown');
    expect(next()).toBe('12');
    fireEvent.click(screen.getByText('Add 2 selected'));
    expect(onSheet()).toEqual(['12:0', '16:0']);
  });

  it('takes a sign the text does not have yet, with its term', async () => {
    await setup();
    const box = q<HTMLInputElement>(document, '.fig-type');
    fireEvent.input(box, { target: { value: '24 spring' } });
    expect(screen.getByText('not in the text yet')).toBeInTheDocument();
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(next()).toBe('24');
    click(250, 300);
    expect(onSheet()).toEqual(['24:1']);
    const row = list().getByText('24').closest('.fig-row');
    expect(row?.textContent).toContain('spring');
    // Once the text has it, it is a sign like any other.
    fireEvent.input(box, { target: { value: '12' } });
    expect(screen.queryByText('not in the text yet')).toBeNull();
  });
});

describe('Figures: reading scans', () => {
  const scan = (patch = {}): ReadSheet => ({
    chars: 0,
    sheet: sheetOf({ unread: true, ...patch }),
  });
  const thumbs = () =>
    [...document.querySelectorAll('.fig-thumb-open')].map((b) => b.getAttribute('aria-label'));

  it('replaces the counted numbers by the ones it reads, and finds the signs', async () => {
    files['drawings.pdf'] = [scan(), scan()];
    readings.push({ figs: ['2'], signs: ['14'] }, { figs: ['5'] });
    await setup();
    await waitFor(() => expect(thumbs()).toEqual(['Fig. 2', 'Fig. 5']));
    // Fig. 2 shows 14, which is already printed there, and 16.
    expect(next()).toBe('16');
    expect(q<HTMLInputElement>(document, '.fig-name input').value).toBe('2');
    // Nothing the drafter did, so nothing to undo beyond adding the sheets.
    key('z', { ctrlKey: true });
    expect(maybe(document, '.fig-thumb')).toBeNull();
  });

  it('marks a number that is only counted until it is confirmed', async () => {
    files['drawings.pdf'] = [scan(), page('')];
    readings.push({});
    await setup();
    await waitFor(() => expect(screen.queryByText(/^Reading sheet/)).toBeNull());
    expect(thumbs()).toEqual(['Fig. 1?', 'Fig. 2?']);
    fireEvent.keyDown(q(document, '.fig-name input'), { key: 'Enter' });
    expect(thumbs()).toEqual(['Fig. 1', 'Fig. 2?']);
  });

  it('starts nothing for files that say their numbers', async () => {
    await setup();
    expect(openReader).not.toHaveBeenCalled();
  });

  it('takes pages of text out again, but not one that has been worked on', async () => {
    files['drawings.pdf'] = [scan(), scan(), scan()];
    let go = () => {};
    const wait = new Promise<void>((ok) => (go = ok));
    openReader.mockImplementation(async () => {
      await wait;
      return { read: async () => readings.shift(), close: () => {} };
    });
    const prose = { figs: [], signs: [], prose: true };
    readings.push(prose, { figs: ['1'], signs: [], prose: false }, prose);
    await setup();
    type('10');
    click(250, 300);
    await act(async () => go());
    await waitFor(() => expect(thumbs()).toHaveLength(2));
    expect(onSheet()).toEqual(['10:1']);
    fireEvent.click(screen.getByText('Add anyway'));
    expect(thumbs()).toHaveLength(3);
  });

  it('goes on after a sheet it cannot read, and says when it cannot read at all', async () => {
    files['drawings.pdf'] = [scan(), scan()];
    readings.push(new Error('no'), { figs: ['3'] });
    const { unmount } = await setup();
    await waitFor(() => expect(thumbs()).toEqual(['Fig. 1?', 'Fig. 3']));
    unmount();
    openReader.mockRejectedValue(new Error('offline'));
    await setup();
    expect(await screen.findByText(/could not be read off the scans/)).toBeInTheDocument();
    expect(thumbs()).toEqual(['Fig. 1?', 'Fig. 2?']);
  });
});

describe('Figures: distributing', () => {
  it('parks the signs of the figure at once; each click then connects one', async () => {
    await setup();
    fireEvent.click(screen.getByText('Distribute 3 around the figure'));
    expect(onSheet()).toEqual(['10:0', '12:0', '14:0']);
    expect(document.querySelectorAll('.fl.loose')).toHaveLength(3);
    for (const n of ['10', '12', '14']) {
      expect(next()).toBe(n);
      click(250 + Number(n), 300);
    }
    expect(onSheet()).toEqual(['10:1', '12:1', '14:1']);
  });

  it('fills every figure with the signs the description gives it — one undo step', async () => {
    await setup();
    await act(async () => void fireEvent.click(screen.getByText('Distribute on all 2 figures')));
    await waitFor(() => expect(onSheet()).toHaveLength(3));
    expect(q(document, '.fig-progress').textContent).toContain('Every sign is on a figure');
    key('ArrowRight');
    expect(onSheet()).toEqual(['14:0', '16:0']);
    key('z', { ctrlKey: true });
    expect(onSheet()).toEqual([]);
    key('ArrowLeft');
    expect(onSheet()).toEqual([]);
  });

  it('connects a parked number that is picked first', async () => {
    await setup();
    fireEvent.click(screen.getByText('Distribute 3 around the figure'));
    click(0, 0, {}, labelBoxOf('14'));
    expect(next()).toBe('14');
    click(300, 300);
    expect(onSheet()).toEqual(['10:0', '12:0', '14:1']);
  });
});

describe('Figures: undo, saving and export', () => {
  it('takes back and restores each step', async () => {
    await setup();
    click(250, 300);
    click(200, 400);
    key('z', { ctrlKey: true });
    expect(onSheet()).toEqual(['10:1']);
    expect(next()).toBe('12');
    key('y', { ctrlKey: true });
    expect(onSheet()).toEqual(['10:1', '12:1']);
    key('Delete');
    expect(onSheet()).toHaveLength(2); // nothing is selected after an undo
  });

  it('offers the sign it took back, even out of turn', async () => {
    await setup();
    type('14');
    click(250, 300);
    key('z', { ctrlKey: true });
    expect(next()).toBe('14');
  });

  it('turns to the sheet the change was on', async () => {
    await setup();
    click(250, 300);
    key('ArrowRight');
    key('z', { ctrlKey: true });
    expect(q<HTMLInputElement>(document, '.fig-name input').value).toBe('1');
    expect(next()).toBe('10');
  });

  it('writes every change at once, so that closing the tab loses nothing', async () => {
    await setup();
    vi.mocked(store.saveDoc).mockClear();
    click(250, 300);
    await waitFor(() => expect(store.saveDoc).toHaveBeenCalled());
    const calls = vi.mocked(store.saveDoc).mock.calls;
    expect(calls[calls.length - 1][0].sheets[0].labels).toHaveLength(1);
  });

  it('says so when the browser will not keep them', async () => {
    vi.mocked(store.saveDoc).mockRejectedValueOnce(new Error('quota'));
    await setup();
    expect((await screen.findByRole('alert')).textContent).toContain('could not be saved');
  });

  it('exports with Ctrl+S and names what is still missing or unknown', async () => {
    await setup();
    click(250, 300);
    type('99');
    click(200, 400);
    key('s', { ctrlKey: true });
    const banner = await screen.findByText('Exported drawings-signs.pdf');
    expect(exportFigures.mock.calls[0][0].doc.sheets[0].labels).toHaveLength(2);
    const said = banner.closest('.imp-banner')?.textContent;
    expect(said).toContain('on no figure: 12, 14, 16');
    expect(said).toContain('not in the text: 99');
  });

  it('embeds Arial where the browser hands it over, and says when it could not', async () => {
    await setup();
    fireEvent.click(screen.getByText('Export PDF'));
    const note = /Arial could not be read/;
    expect(await screen.findByText(note)).toBeInTheDocument();
    const blob = async () => ({ arrayBuffer: async () => new ArrayBuffer(8) });
    vi.stubGlobal('queryLocalFonts', async () => [{ postscriptName: 'ArialMT', blob }]);
    fireEvent.click(screen.getByText('Export PDF'));
    await waitFor(() => expect(screen.queryByText(note)).toBeNull());
    expect(exportFigures.mock.lastCall?.[0].arial).toHaveLength(8);
    vi.unstubAllGlobals();
  });

  it('reports a failed export and can try again', async () => {
    await setup();
    exportFigures.mockRejectedValueOnce(new Error('broken'));
    fireEvent.click(screen.getByText('Export PDF'));
    expect((await screen.findByRole('alert')).textContent).toContain('could not be written');
    fireEvent.click(screen.getByText('Export PDF'));
    expect(await screen.findByText('Exported drawings-signs.pdf')).toBeInTheDocument();
  });

  it('lets go of the keyboard while the text is on screen', async () => {
    const { rerender, props } = await setup();
    rerender(<Figures {...props} incoming={null} active={false} />);
    type('99');
    rerender(<Figures {...props} incoming={null} />);
    expect(next()).toBe('10');
  });
});

describe('Figures: a method flowchart', () => {
  const METHOD = [
    'Fig. 1 shows a wire 10. Fig. 3 shows a method comprising',
    'providing I the wire 10, heating II the wire 10 and cooling III the wire 10.',
  ].join('\n');
  const method = {
    desc: extractData(METHOD, 'en', {}, true, false),
    descText: METHOD,
  };
  const add = () => fireEvent.click(screen.getByText('+ Method flowchart'));
  const inFlow = () =>
    [...document.querySelectorAll('.fig-page .flow text')].map((x) => x.textContent);
  const heads = () => document.querySelectorAll('.fig-page .flow polygon').length;
  const field = (label: string) => screen.getByLabelText<HTMLInputElement>(label);
  const enter = (el: HTMLInputElement, value: string) => {
    el.focus();
    fireEvent.input(el, { target: { value } });
    act(() => el.blur());
  };

  it('adds a page with the steps of the text, and the next figure number', async () => {
    await setup(method);
    add();
    expect(inFlow()).toEqual(['I', 'II', 'III', 'Fig. 3']);
    expect(heads()).toBe(2);
    expect(screen.getByLabelText('Sheets').textContent).toContain('Fig. 3');
    // Its steps are on a figure now, so nothing asks for them.
    expect(screen.queryByText(/Add from the text/)).toBeNull();
    expect(screen.queryByText(/Not in the text yet/)).toBeNull();
  });

  it('follows a change of its figure number', async () => {
    await setup(method);
    add();
    enter(q<HTMLInputElement>(document, '.fig-name input'), '7');
    expect(inFlow().pop()).toBe('Fig. 7');
  });

  it('describes a branch and a repetition by what a step follows', async () => {
    await setup(method);
    add();
    expect(field('Step III follows').placeholder).toBe('II');
    enter(field('Step III follows'), 'I');
    fireEvent.click(screen.getByText('+ Step'));
    enter(field('Step IV follows'), 'ii, iii');
    expect(field('Step IV follows').value).toBe('II, III');
    expect(heads()).toBe(4);
    enter(field('Step II follows'), 'I, IV');
    expect(heads()).toBe(5);
    expect(screen.getByText(/Not in the text yet: IV/)).toBeInTheDocument();
  });

  it('marks what names no step, and does not keep it', async () => {
    await setup(method);
    add();
    const el = field('Step III follows');
    el.focus();
    fireEvent.input(el, { target: { value: 'XX' } });
    expect(el).toHaveAttribute('aria-invalid', 'true');
    act(() => el.blur());
    expect(el.value).toBe('');
    expect(heads()).toBe(2);
  });

  it('has plain lines instead of arrows, by button or key, and undoes it', async () => {
    await setup(method);
    add();
    fireEvent.click(screen.getByText('Lines'));
    expect(heads()).toBe(0);
    key('a');
    expect(heads()).toBe(2);
    key('l');
    key('z', { ctrlKey: true });
    expect(heads()).toBe(2);
  });

  it('inserts and removes steps, the numerals counting on', async () => {
    await setup(method);
    add();
    fireEvent.click(screen.getByLabelText('Insert a step after I'));
    expect(inFlow()).toEqual(['I', 'II', 'III', 'IV', 'Fig. 3']);
    fireEvent.click(screen.getByLabelText('Remove step II'));
    fireEvent.click(screen.getByLabelText('Remove step I'));
    expect(inFlow()).toEqual(['I', 'II', 'Fig. 3']);
  });

  it('offers the numerals that come into the text later', async () => {
    const { rerender, props } = await setup(method);
    add();
    const descText = `${METHOD} In step IV it is tested.`;
    const desc = extractData(descText, 'en', {}, true, false);
    rerender(<Figures {...props} incoming={null} desc={desc} descText={descText} />);
    fireEvent.click(screen.getByText('Add from the text: IV'));
    expect(inFlow()).toEqual(['I', 'II', 'III', 'IV', 'Fig. 3']);
  });

  it('goes to the row of a box that is clicked, and places no sign on the sheet', async () => {
    await setup(method);
    add();
    const box = q(document, '.fig-page [data-step]:nth-of-type(2) rect');
    click(300, 400, {}, box);
    await waitFor(() => expect(document.activeElement).toBe(field('Step II follows')));
    field('Step II follows').blur();
    click(100, 100);
    type('99');
    expect(onSheet()).toEqual([]);
  });

  it('puts a second one on the same sheet, and takes either off again', async () => {
    await setup(method);
    add();
    fireEvent.click(screen.getByText('+ Second flowchart on this sheet'));
    expect(document.querySelectorAll('.fig-thumb')).toHaveLength(3);
    expect(inFlow()).toEqual(['I', 'II', 'III', 'IV', 'V', 'VI', 'Fig. 3', 'Fig. 4']);
    expect(q<HTMLInputElement>(document, '.fig-name input').value).toBe('3, 4');
    // Two is as many as fit.
    expect(screen.queryByText('+ Second flowchart on this sheet')).toBeNull();
    // Each is described by itself.
    const lower = within(screen.getByRole('region', { name: 'Fig. 4' }));
    fireEvent.click(lower.getByText('+ Step'));
    enter(lower.getByLabelText('Step VII follows'), 'V');
    expect(inFlow().slice(0, 7)).toEqual(['I', 'II', 'III', 'IV', 'V', 'VI', 'VII']);
    expect(heads()).toBe(5);
    fireEvent.click(screen.getByLabelText('Remove Fig. 3 from this sheet'));
    expect(inFlow()).toEqual(['IV', 'V', 'VI', 'VII', 'Fig. 3']);
    key('z', { ctrlKey: true });
    expect(inFlow()).toHaveLength(9);
  });

  it('can be the only figure, and is exported', async () => {
    await setup({ ...method, incoming: null });
    fireEvent.click(await screen.findByText('or start with a method flowchart'));
    expect(inFlow()).toEqual(['I', 'II', 'III', 'Fig. 1']);
    key('s', { ctrlKey: true });
    await waitFor(() => expect(exportFigures).toHaveBeenCalled());
    expect(exportFigures.mock.calls[0][0].doc.sheets[0].flow?.charts[0]).toHaveLength(3);
    expect(store.saveDoc).toHaveBeenCalled();
  });
});
