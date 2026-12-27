import { describe, it, expect, beforeEach, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/preact';
import { App } from './App.tsx';
import { must, q } from '../test/helpers.ts';
import type { FiguresProps } from './figures/Figures.tsx';

// How the app and the figure editor share the window: which files go where, what
// the editor is told about the text, and that the text survives the visit. The
// editor itself is tested in figures/Figures.ui.test.tsx and stands in here as a
// probe that records its props.
let seen: FiguresProps | null = null;
vi.mock('./LazyFigures.tsx', () => ({
  preloadFigures: vi.fn(),
  LazyFigures: (props: FiguresProps) => {
    seen = props;
    return <div data-testid="figures" />;
  },
}));

const editor = () => q<HTMLTextAreaElement>(document, '.editor-ta');
const main = () => q(document, 'main.main');
const dropFiles = (...files: File[]) =>
  fireEvent.drop(window, { dataTransfer: { types: ['Files'], files } });
const pdf = new File(['x'], 'drawings.pdf', { type: 'application/pdf' });
const png = new File(['x'], 'fig1.png', { type: 'image/png' });
const ctrlM = () => fireEvent.keyDown(window, { key: 'm', ctrlKey: true });

beforeEach(() => {
  localStorage.clear();
  seen = null;
});

describe('App: the figures view', () => {
  it('costs nothing until it is opened', () => {
    render(<App />);
    expect(screen.queryByTestId('figures')).toBeNull();
  });

  it('opens with the files when drawings are dropped anywhere', () => {
    render(<App />);
    dropFiles(pdf, png);
    expect(must(seen).incoming).toEqual([pdf, png]);
    expect(must(seen).active).toBe(true);
    expect(main()).not.toBeVisible();
    act(() => must(seen).onTaken());
    expect(must(seen).incoming).toBeNull();
  });

  it('is told the signs of the description', async () => {
    render(<App />);
    fireEvent.change(editor(), { target: { value: 'Fig. 1 shows a housing 12.' } });
    fireEvent.click(screen.getByText('Figures'));
    await waitFor(() => expect(must(seen).desc?.signData).toHaveProperty('12'));
    expect(must(seen).descText).toContain('Fig. 1');
  });

  it('stays mounted behind the text, and the text behind it', () => {
    render(<App />);
    const ta = editor();
    fireEvent.click(screen.getByText('Figures'));
    expect(editor()).toBe(ta);
    fireEvent.click(screen.getByText('Description'));
    expect(must(seen).active).toBe(false);
    expect(screen.getByTestId('figures')).toBeInTheDocument();
    expect(main()).toBeVisible();
  });

  it('is part of the Ctrl+M round only once there are figures', () => {
    render(<App />);
    const active = () => q(document, '.pill-toggle .active').textContent;
    ctrlM();
    ctrlM();
    expect(active()).toBe('Description');
    dropFiles(pdf);
    act(() => must(seen).onCount(2));
    ctrlM();
    expect(active()).toBe('Description');
    ctrlM();
    ctrlM();
    expect(active()).toBe('Figures');
  });

  it('starts afresh after Reset all', () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const deleteDatabase = vi.fn();
    vi.stubGlobal('indexedDB', { deleteDatabase });
    render(<App />);
    dropFiles(pdf);
    act(() => must(seen).onCount(1));
    const before = screen.getByTestId('figures');
    fireEvent.click(screen.getByText('Reset all'));
    expect(deleteDatabase).toHaveBeenCalledWith('refcheck-figures');
    expect(screen.getByTestId('figures')).not.toBe(before);
    vi.unstubAllGlobals();
  });

  it('leaves Ctrl+S and Ctrl+F to the editor while it is on screen', () => {
    render(<App />);
    fireEvent.change(editor(), { target: { value: 'A housing 12.' } });
    dropFiles(pdf);
    fireEvent.keyDown(window, { key: 'f', ctrlKey: true });
    expect(document.querySelector('.find-bar')).toBeNull();
  });
});
