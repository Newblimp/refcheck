// Filename classification, kept apart from importDoc.ts on purpose.
//
// importDoc.ts pulls in the .docx readers/writers and, through them, fflate —
// tens of kilobytes that most sessions never need, since plenty of users just
// paste text. App.tsx needs to classify a dropped file *before* deciding whether
// to load any of that, so these tiny pure functions live on their own and stay
// in the main bundle while the rest is imported on demand.

const ACCEPTED = /\.(docx|docm)$/i;
const PDF = /\.pdf$/i;
const IMAGE = /\.(png|jpe?g|webp|gif|bmp|avif|svg|tiff?)$/i;

/** Which of the two a file for the figure editor is; null when it is neither.
 *  A picture pasted from the clipboard may only have a type to go by. */
export function figureFileKind(name: string, type = ''): 'pdf' | 'image' | null {
  if (PDF.test(name) || type === 'application/pdf') return 'pdf';
  return IMAGE.test(name) || type.startsWith('image/') ? 'image' : null;
}

/** A document with macros keeps them on export, and Word opens it under no other name. */
export const wordExt = (name: string | null | undefined): '.docx' | '.docm' =>
  /\.docm$/i.test(name ?? '') ? '.docm' : '.docx';

/** What kind of file the user handed us. */
export type FileKind = 'ok' | 'figure' | 'legacyDoc' | 'unsupported';

/** Classify a file before we bother reading it. */
export function fileKind(name: string | null | undefined, type = ''): FileKind {
  const n = String(name || '');
  if (ACCEPTED.test(n)) return 'ok';
  if (/\.doc$/i.test(n)) return 'legacyDoc'; // binary OLE — not readable in-browser
  return figureFileKind(n, type) ? 'figure' : 'unsupported';
}
