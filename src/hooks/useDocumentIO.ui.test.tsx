import { it, expect, vi } from 'vitest';
import { renderHook, act } from '@testing-library/preact';
import { useDocumentIO } from './useDocumentIO.ts';
import { T } from '../i18n.ts';

// The .docx code is a chunk of its own, and after a deploy the one an open tab
// asks for is gone.
vi.mock('../logic/importDoc.ts', () => ({
  get exportPatentDoc() {
    throw new Error('Failed to fetch dynamically imported module');
  },
}));

it('says so when the export code could not be loaded', async () => {
  const buffers = { description: 'The device 10.', claims: '', refList: '' };
  const { result } = renderHook(() =>
    useDocumentIO({ t: T.en, lang: 'en', buffers, apply: () => {}, onFigures: () => {} })
  );
  await act(() => result.current.doExport());
  expect(result.current.report).toMatchObject({ kind: 'error', messageKey: 'expErrFailed' });
});
