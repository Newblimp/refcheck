// ── ARIAL, FROM THE DRAFTER'S OWN COMPUTER ───────────────────────────────────
// The signs are set in Arial. The screen simply asks for it by name; a PDF has
// to carry the font, and Arial is not ours to ship with the app. But nearly
// every computer has it, the file itself says that it may be embedded in
// documents (ttf.ts checks), and the Local Font Access API hands it over once the
// user has agreed. Nothing leaves the machine. Where that is not possible —
// Firefox and Safari have no such API — the export falls back on
// assets/refsign-sans.ttf, which has Arial's widths, and says so.

interface LocalFont {
  postscriptName: string;
  blob(): Promise<Blob>;
}
type WithLocalFonts = {
  queryLocalFonts?: (opts: { postscriptNames: string[] }) => Promise<LocalFont[]>;
};

let arial: Uint8Array | null = null;

/** How long an export waits for an answer to the browser's question. Unanswered
 *  it would wait for ever, and the drafter would have no PDF at all. */
export const PATIENCE = 60_000;

async function read(): Promise<Uint8Array | null> {
  const fonts = await (window as WithLocalFonts).queryLocalFonts?.({
    postscriptNames: ['ArialMT'],
  });
  const blob = await fonts?.[0]?.blob();
  if (blob) arial = new Uint8Array(await blob.arrayBuffer());
  return arial;
}

/**
 * Arial Regular, or null. Has to be called straight from the click that wants
 * it: the browser only asks for permission in answer to one.
 */
export async function localArial(): Promise<Uint8Array | null> {
  if (arial) return arial;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((done) => (timer = setTimeout(done, PATIENCE, null)));
  try {
    return await Promise.race([read(), late]);
  } catch {
    // Refused, now or for good. The export says so and carries on.
    return null;
  } finally {
    clearTimeout(timer);
  }
}
