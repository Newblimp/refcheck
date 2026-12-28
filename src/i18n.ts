import type { Lang } from './logic/constants.ts';

// ── i18n ───────────────────────────────────────────────────────────────────
//
// EN is the reference table and DE is declared against its type, so a missing
// key, a spare key, or a formatter whose arity or parameter types have drifted
// is a compile error rather than something i18n.test.ts has to notice at run
// time. (That test still runs — it also checks the value KINDS agree, and it
// costs nothing.)

/** What `expDiffAt` needs to know about a failed export verification. */
export interface ExportDiffSummary {
  section: 'description' | 'claims' | 'signList';
  /** 1-based line number within that section. */
  line: number;
  expected: string;
  actual: string;
}

/** What `expRenumbered` needs: a claim's number in the buffer and in Word. */
export interface RenumberedClaim {
  typed: number;
  word: number;
}

const en = {
  modeDesc: 'Description',
  modeClaims: 'Claims',
  modeFigs: 'Figures',
  editorLbl: 'INPUT TEXT',
  ovLbl: 'REFERENCE SIGNS',
  placeholder_desc: `Paste your patent description here…\n\nExample: The device 10 comprises a housing 12 and a cover 14. The housing 12 is made of aluminium. The cover 14 is secured to the housing 12 by screws 18. The first bearing 20 supports the shaft 22. The second bearing 21 is at the opposite end of the shaft 22.`,
  placeholder_claims: `Paste your claims here…\n\nSigns should be in parentheses:\n1. A device (10) comprising a housing (12) and a cover (14), wherein the housing (12) is made of aluminium.`,
  searchPh: 'Filter signs…',
  searchHint: 'Filter the reference signs and findings (Ctrl+Shift+F)',
  findPh: 'Find in text…',
  // `capped` marks a result the highlight cap truncated, so a floor never poses
  // as a total — see MAX_MATCHES in logic/findText.ts.
  findCount: (i: number, n: number, capped: boolean) => `${i} / ${n}${capped ? '+' : ''}`,
  findNone: 'No matches',
  findNext: 'Next match (Enter)',
  findPrev: 'Previous match (Shift+Enter)',
  findClose: 'Close find (Esc)',
  errLbl: 'Errors',
  artLbl: 'Articles',
  okLbl: 'OK',
  totalLbl: 'Total',
  gErr: 'Inconsistencies',
  gArt: 'Article Errors',
  gOk: 'Consistent',
  gDis: 'Dismissed',
  occ: (n: number) => `${n}×`,
  emptyTitle: 'No reference signs detected',
  emptyBody: 'Paste your patent text on the left. Reference signs (like 10, 12a) will appear here.',
  charCount: (n: number) => `${n} chars`,
  claimsNote: 'Claims: signs must be in ( )',
  allConsistent: 'All consistent',
  conflictTS: (term: string, signs: string[]) => `"${term}" also with: ${signs.join(', ')}`,
  conflictST: (terms: string[]) => `also: ${terms.map((t) => `"${t}"`).join(', ')}`,
  claimsBad: (n: number) => `${n} occurrence${n > 1 ? 's' : ''} not in ( )`,
  artFD: (a: string) => `"${a}" — first mention should use "a"/"an"`,
  artRI: (a: string) => `"${a}" — later mention should use "the"`,
  artGender: (a: string, b: string) => `"${a}" conflicts with "${b}" (gender)`,
  navLabel: (i: number, n: number) => `${i} / ${n}`,
  disCt: (n: number) => `${n} dismissed`,
  restoreAll: 'Restore all',
  extendTerm: (n: number) => `Extend term (${n} word${n !== 1 ? 's' : ''})`,
  reduceTerm: 'Reduce term',
  disSign: (s: string) => `Dismiss errors for "${s}"`,
  disArt: (t: string) => `Dismiss article errors for "${t}"`,
  disBare: (t: string) => `Dismiss missing-sign errors for "${t}"`,
  disAll: 'Dismiss all errors',
  ctxTermLbl: (t: string) => `Term: "${t}"`,
  insertSign: (s: string) => `Insert reference sign ${s} here`,
  fixSign: (from: string, to: string, n: number) =>
    `Correct reference sign ${from} → ${to} (${n}× elsewhere)`,
  wdCt: (n: number) => `${n}w`,
  jumpTerm: (term: string) => `Jump to "${term}"`,
  gBare: 'Missing Signs',
  bareLbl: 'Missing',
  bareTerm: (term: string, signs: string[]) => `"${term}" — missing sign (${signs.join(', ')})`,
  resetAll: 'Reset all',
  crossRefLbl: 'Cross-reference',
  missingInDesc: 'in claims, not in description',
  missingInClaims: 'in description, not in claims',
  crossSignConflict: (dT: string, cT: string) => `"${dT}" (desc) · "${cT}" (claims)`,
  crossTermConflict: (dS: string, cS: string) => `sign ${dS} (desc) · ${cS} (claims)`,
  numberingLbl: 'Claim numbering',
  numberingErr: (value: number, expected: number) => `claim "${value}" — expected ${expected}`,
  depLbl: 'Dependencies',
  gDep: 'Claim Dependencies',
  depMissing: (c: number, r: number) => `claim ${c} refers to nonexistent claim ${r}`,
  depForward: (c: number, r: number) => `claim ${c} refers to later claim ${r}`,
  depSelf: (c: number) => `claim ${c} refers to itself`,
  notIntroducedInDesc: 'in claims; appears in description without a term',
  refListLbl: 'Reference list',
  refListCopy: 'Copy',
  refListCopied: 'Copied',
  refListColSign: 'Sign',
  refListColTerm: 'Term',
  refListColCount: 'Count',
  resetConfirm: 'Clear all text, figures and settings?',
  themeLight: 'Light',
  themeSystem: 'System',
  themeDark: 'Dark',
  impBtn: 'Import .docx',
  impFigs: 'Add PDF or images',
  impDropTitle: 'Drop to import',
  impDropHint: 'Word document (.docx) for the text, PDF or images for the figures',
  impDone: 'Imported',
  impDesc: (n: number) => `description ${n.toLocaleString()} chars`,
  impClaims: (n: number) => `claims ${n.toLocaleString()} chars`,
  impUndo: 'Undo',
  impNoDesc: 'No “Detailed description” heading found — imported the whole document',
  impNoClaims: 'No claims heading found — claims buffer left empty',
  impRenumbered: (n: number) =>
    `${n} claim number${n === 1 ? '' : 's'} taken from Word’s own numbering`,
  impUnusualNum:
    'Some claims have no plain number in Word (but “1.2.” or “IV.”, say) — please check them',
  impConfirm: 'Replace the current description and claims text?',
  impErrLegacy: 'Legacy .doc files cannot be read. Please save as .docx and try again.',
  impErrUnsupported: 'Only .docx files (text), PDFs and images (figures) can be opened.',
  impErrRead: 'This file could not be read as a Word document.',
  // The strings INSIDE the help screen live in helpText.ts, so they load with
  // the dialog rather than on the critical path. This one labels the top
  // bar's button, which paints immediately, so it stays here.
  helpBtn: 'Help and keyboard shortcuts',
  refPaneLbl: 'REFERENCE LIST',
  paneTabsLbl: 'Panes',
  paneHideRef: 'Hide the reference list',
  paneShowRef: 'Show the reference list',
  paneHideSigns: 'Hide the reference signs',
  paneShowSigns: 'Show the reference signs',
  expBtn: 'Export .docx',
  expFresh: 'Export .docx (new file)',
  expTitleRound:
    'Writes your edits back into the imported file; everything else in it stays as it is',
  expTitleFresh: 'No imported file in this session — generates a new .docx from the two buffers',
  expRefNoSection:
    'Exported — but your reference list was not written back: the imported file has no reference-sign section to update.',
  expRefAmbiguous:
    'Exported — but your reference list was not written back: it could not be told apart from the description in the imported file.',
  expRefTable:
    'Exported — but your reference list was not written back: it is a table in the imported file, and editing it as text would move entries between cells.',
  expErrFailed:
    'The export could not be written safely and was cancelled — nothing has been downloaded.',
  expErrUnverified:
    'The exported file was downloaded, but reading it back did not reproduce your text exactly. Please check it before filing.',
  expDiffAt: (d: ExportDiffSummary) =>
    `${d.section === 'claims' ? 'Claims' : d.section === 'signList' ? 'Reference list' : 'Description'} line ${d.line}: expected “${d.expected}”, file has “${d.actual}”`,
  expTouched: 'Something you did not edit was changed as well.',
  expRenumbered: (r: RenumberedClaim) =>
    `Exported — but Word numbers these claims itself: your claim ${r.typed} is claim ${r.word} there. Please check the references to it.`,
  expNotesLost: (n: number) =>
    `Exported — ${n} footnote${n === 1 ? '' : 's'} or comment${n === 1 ? '' : 's'} went with paragraphs you deleted.`,
  storageFull:
    'This text is too large to save in the browser — it will not survive a refresh. Export to .docx to keep it.',
  dismiss: 'Dismiss',
  dismissOne: 'Dismiss this error',
  restoreOne: 'Restore this error',
  navPrev: 'Previous error (Ctrl+↑)',
  navNext: 'Next error (Ctrl+↓)',
  editorAria: 'Patent text',
  reconcileLbl: 'Reference list check',
  reconcilePh:
    'Paste your list of reference signs here (e.g. "10 housing") to check it against the text…',
  reconcileOk: (n: number) => `${n} entries match the text`,
  listedNotUsed: 'listed, never used in the text',
  usedNotListed: 'used in the text, not listed',
  refTermMismatch: (l: string, t: string) => `list: "${l}" · text: "${t}"`,
  refDuplicate: (terms: string[]) => `listed twice: ${terms.map((x) => `"${x}"`).join(' · ')}`,
  mwApplied: (n: number) => `${n} multi-word term${n === 1 ? '' : 's'} taken from the list`,
  mwAppliedHint:
    'Terms your list spells out with more than one word are matched in the text and extended automatically. Right-click one in the text to reduce it again.',
  claimStatsLbl: 'Claim set',
  csTotal: 'Count',
  csIndep: 'Independent',
  csDepend: 'Dependent',
  csDepth: 'Max depth',
  csMultiple: (nums: number[]) =>
    `multiple dependency: claim${nums.length > 1 ? 's' : ''} ${nums.join(', ')}`,
  csOnMultiple: (nums: number[]) => `depends on a multiply-dependent claim: ${nums.join(', ')}`,
  csDpmaExcess: (n: number) => `${n} claims — DPMA claim fees apply from the 11th`,
  csEpoExcess: (n: number) => `${n} claims — EPO claim fees apply from the 16th`,
  csEpoHighExcess: (n: number) => `${n} claims — the higher EPO rate applies from the 51st`,
  ctLbl: 'Claim tree',
  ctNode: (n: number, parents: string) =>
    parents ? `claim ${n}, depends on ${parents}` : `claim ${n}, independent`,
  ctIndep: 'independent',
  ctDep: 'dependent',
  ctMulti: 'multiple dependency',
  ctBad: 'invalid reference',
  ctRun: 'any one of a range',
  beeSays: "§ 961 BGB! I'm free!!",
};

/**
 * The full set of UI strings. Derived from the English table rather than
 * hand-written, so the two can never describe different things.
 */
export type Strings = typeof en;

const de: Strings = {
  modeDesc: 'Beschreibung',
  modeClaims: 'Ansprüche',
  modeFigs: 'Figuren',
  editorLbl: 'EINGABETEXT',
  ovLbl: 'BEZUGSZEICHEN',
  placeholder_desc: `Patentbeschreibung hier einfügen…\n\nBeispiel: Die Vorrichtung 10 umfasst ein Gehäuse 12 und einen Deckel 14. Das Gehäuse 12 besteht aus Aluminium. Der Deckel 14 ist am Gehäuse 12 durch Schrauben 18 befestigt. Das erste Lager 20 stützt die Welle 22. Das zweite Lager 21 befindet sich am anderen Ende der Welle 22.`,
  placeholder_claims: `Patentansprüche hier einfügen…\n\n1. Vorrichtung (10), umfassend ein Gehäuse (12) und einen Deckel (14), wobei das Gehäuse (12) aus Aluminium besteht.`,
  searchPh: 'Zeichen filtern…',
  searchHint: 'Bezugszeichen und Funde filtern (Strg+Umschalt+F)',
  findPh: 'Im Text suchen…',
  findCount: (i, n, capped) => `${i} / ${n}${capped ? '+' : ''}`,
  findNone: 'Keine Treffer',
  findNext: 'Nächster Treffer (Eingabe)',
  findPrev: 'Vorheriger Treffer (Umschalt+Eingabe)',
  findClose: 'Suche schließen (Esc)',
  errLbl: 'Fehler',
  artLbl: 'Artikel',
  okLbl: 'OK',
  totalLbl: 'Gesamt',
  gErr: 'Inkonsistenzen',
  gArt: 'Artikelfehler',
  gOk: 'Konsistent',
  gDis: 'Ausgeblendet',
  occ: (n) => `${n}×`,
  emptyTitle: 'Keine Bezugszeichen erkannt',
  emptyBody: 'Fügen Sie links Ihren Patenttext ein. Bezugszeichen wie 10, 12a erscheinen hier.',
  charCount: (n) => `${n} Zeichen`,
  claimsNote: 'Ansprüche: Zeichen in ( ) erforderlich',
  allConsistent: 'Alles konsistent',
  conflictTS: (term, signs) => `„${term}" auch bei: ${signs.join(', ')}`,
  conflictST: (terms) => `auch: ${terms.map((t) => `„${t}"`).join(', ')}`,
  claimsBad: (n) => `${n} Vorkommen nicht in Klammern`,
  artFD: (a) => `„${a}" — Erstnennung: unbestimmter Artikel erforderlich`,
  artRI: (a) => `„${a}" — Folgeerwähnung: bestimmter Artikel erforderlich`,
  artGender: (a, b) => `„${a}" und „${b}" widersprüchlich (Genus)`,
  navLabel: (i, n) => `${i} / ${n}`,
  disCt: (n) => `${n} ausgeblendet`,
  restoreAll: 'Alle wiederherstellen',
  extendTerm: (n) => `Begriff erweitern (${n} Wort${n !== 1 ? 'e' : ''})`,
  reduceTerm: 'Begriff kürzen',
  disSign: (s) => `Fehler für „${s}" ausblenden`,
  disArt: (t) => `Artikelfehler für „${t}" ausblenden`,
  disBare: (t) => `Fehlende Bezugszeichen für „${t}" ausblenden`,
  disAll: 'Alle Fehler ausblenden',
  ctxTermLbl: (t) => `Begriff: „${t}"`,
  insertSign: (s) => `Bezugszeichen ${s} hier einfügen`,
  fixSign: (from, to, n) => `Bezugszeichen ${from} → ${to} korrigieren (sonst ${n}×)`,
  wdCt: (n) => `${n}W`,
  jumpTerm: (term) => `Zu „${term}" springen`,
  gBare: 'Fehlende Zeichen',
  bareLbl: 'Fehlend',
  bareTerm: (term, signs) => `„${term}" — fehlendes Bezugszeichen (${signs.join(', ')})`,
  resetAll: 'Zurücksetzen',
  crossRefLbl: 'Quervergleich',
  missingInDesc: 'in Ansprüchen, nicht in Beschreibung',
  missingInClaims: 'in Beschreibung, nicht in Ansprüchen',
  crossSignConflict: (dT, cT) => `„${dT}" (Beschr.) · „${cT}" (Anspr.)`,
  crossTermConflict: (dS, cS) => `Zeichen ${dS} (Beschr.) · ${cS} (Anspr.)`,
  numberingLbl: 'Nummerierung',
  numberingErr: (value, expected) => `Anspruch „${value}" — erwartet ${expected}`,
  depLbl: 'Rückbezüge',
  gDep: 'Anspruchsrückbezüge',
  depMissing: (c, r) => `Anspruch ${c} verweist auf nicht existierenden Anspruch ${r}`,
  depForward: (c, r) => `Anspruch ${c} verweist auf späteren Anspruch ${r}`,
  depSelf: (c) => `Anspruch ${c} verweist auf sich selbst`,
  notIntroducedInDesc: 'in Ansprüchen; in Beschreibung ohne Begriff',
  refListLbl: 'Bezugszeichenliste',
  refListCopy: 'Kopieren',
  refListCopied: 'Kopiert',
  refListColSign: 'Zeichen',
  refListColTerm: 'Begriff',
  refListColCount: 'Anzahl',
  resetConfirm: 'Allen Text, alle Figuren und Einstellungen löschen?',
  themeLight: 'Hell',
  themeSystem: 'System',
  themeDark: 'Dunkel',
  impBtn: '.docx importieren',
  impFigs: 'PDF oder Bilder hinzufügen',
  impDropTitle: 'Zum Importieren loslassen',
  impDropHint: 'Word-Dokument (.docx) für den Text, PDF oder Bilder für die Figuren',
  impDone: 'Importiert',
  impDesc: (n) => `Beschreibung ${n.toLocaleString()} Zeichen`,
  impClaims: (n) => `Ansprüche ${n.toLocaleString()} Zeichen`,
  impUndo: 'Rückgängig',
  impNoDesc:
    'Keine Überschrift „Detaillierte Beschreibung“ gefunden — gesamtes Dokument importiert',
  impNoClaims: 'Keine Anspruchsüberschrift gefunden — Anspruchsfeld bleibt leer',
  impRenumbered: (n) =>
    `${n} Anspruchsnummer${n === 1 ? '' : 'n'} aus der Nummerierung von Word übernommen`,
  impUnusualNum:
    'Einige Ansprüche haben in Word keine einfache Nummer (sondern etwa „1.2.“ oder „IV.“) — bitte prüfen',
  impConfirm: 'Vorhandenen Text in Beschreibung und Ansprüchen ersetzen?',
  impErrLegacy: 'Alte .doc-Dateien können nicht gelesen werden. Bitte als .docx speichern.',
  impErrUnsupported:
    'Es können nur .docx-Dateien (Text) sowie PDFs und Bilder (Figuren) geöffnet werden.',
  impErrRead: 'Diese Datei konnte nicht als Word-Dokument gelesen werden.',
  helpBtn: 'Hilfe und Tastenkürzel',
  refPaneLbl: 'BEZUGSZEICHENLISTE',
  paneTabsLbl: 'Bereiche',
  paneHideRef: 'Bezugszeichenliste ausblenden',
  paneShowRef: 'Bezugszeichenliste einblenden',
  paneHideSigns: 'Bezugszeichen ausblenden',
  paneShowSigns: 'Bezugszeichen einblenden',
  expBtn: '.docx exportieren',
  expFresh: '.docx exportieren (neue Datei)',
  expTitleRound:
    'Schreibt die Änderungen in die importierte Datei zurück; alles Übrige darin bleibt, wie es ist',
  expTitleFresh:
    'Keine importierte Datei in dieser Sitzung — erzeugt eine neue .docx aus beiden Feldern',
  expRefNoSection:
    'Exportiert — die Bezugszeichenliste wurde jedoch nicht zurückgeschrieben: die importierte Datei enthält keinen Bezugszeichen-Abschnitt.',
  expRefAmbiguous:
    'Exportiert — die Bezugszeichenliste wurde jedoch nicht zurückgeschrieben: sie ließ sich in der importierten Datei nicht von der Beschreibung trennen.',
  expRefTable:
    'Exportiert — die Bezugszeichenliste wurde jedoch nicht zurückgeschrieben: sie ist in der importierten Datei eine Tabelle, und eine Bearbeitung als Text würde Einträge zwischen Zellen verschieben.',
  expErrFailed:
    'Der Export konnte nicht sicher geschrieben werden und wurde abgebrochen — es wurde nichts heruntergeladen.',
  expErrUnverified:
    'Die Datei wurde heruntergeladen, beim erneuten Einlesen ergab sich jedoch nicht exakt Ihr Text. Bitte vor der Einreichung prüfen.',
  expDiffAt: (d) =>
    `${d.section === 'claims' ? 'Ansprüche' : d.section === 'signList' ? 'Bezugszeichenliste' : 'Beschreibung'}, Zeile ${d.line}: erwartet „${d.expected}“, Datei enthält „${d.actual}“`,
  expTouched: 'Dabei wurde auch etwas geändert, das Sie nicht bearbeitet haben.',
  expRenumbered: (r) =>
    `Exportiert — Word nummeriert diese Ansprüche jedoch selbst: Ihr Anspruch ${r.typed} ist dort Anspruch ${r.word}. Bitte die Rückbezüge darauf prüfen.`,
  expNotesLost: (n) =>
    `Exportiert — mit gelöschten Absätzen ${n === 1 ? 'entfiel eine Fußnote oder ein Kommentar' : `entfielen ${n} Fußnoten oder Kommentare`}.`,
  storageFull:
    'Dieser Text ist zu groß zum Speichern im Browser — er überlebt keinen Neuladen. Zum Sichern als .docx exportieren.',
  dismiss: 'Schließen',
  dismissOne: 'Diesen Fehler ausblenden',
  restoreOne: 'Diesen Fehler wiederherstellen',
  navPrev: 'Vorheriger Fehler (Strg+↑)',
  navNext: 'Nächster Fehler (Strg+↓)',
  editorAria: 'Patenttext',
  reconcileLbl: 'Bezugszeichenliste prüfen',
  reconcilePh:
    'Bezugszeichenliste hier einfügen (z. B. „10 Gehäuse“), um sie mit dem Text abzugleichen…',
  reconcileOk: (n) => `${n} Einträge stimmen mit dem Text überein`,
  listedNotUsed: 'in der Liste, im Text nicht verwendet',
  usedNotListed: 'im Text verwendet, nicht in der Liste',
  refTermMismatch: (l, t) => `Liste: „${l}“ · Text: „${t}“`,
  refDuplicate: (terms) => `doppelt gelistet: ${terms.map((x) => `„${x}“`).join(' · ')}`,
  mwApplied: (n) =>
    `${n} mehrteilige${n === 1 ? 'r' : ''} Begriff${n === 1 ? '' : 'e'} aus der Liste übernommen`,
  mwAppliedHint:
    'Mehrteilige Begriffe aus Ihrer Liste werden im Text erkannt und automatisch erweitert. Zum Kürzen im Text rechtsklicken.',
  claimStatsLbl: 'Anspruchssatz',
  csTotal: 'Anzahl',
  csIndep: 'Unabhängig',
  csDepend: 'Abhängig',
  csDepth: 'Max. Tiefe',
  csMultiple: (nums) => `Mehrfachabhängigkeit: Anspruch ${nums.join(', ')}`,
  csOnMultiple: (nums) => `hängt von mehrfach abhängigem Anspruch ab: ${nums.join(', ')}`,
  csDpmaExcess: (n) => `${n} Ansprüche — DPMA-Anspruchsgebühren ab dem 11.`,
  csEpoExcess: (n) => `${n} Ansprüche — EPA-Anspruchsgebühren ab dem 16.`,
  csEpoHighExcess: (n) => `${n} Ansprüche — höherer EPA-Satz ab dem 51.`,
  ctLbl: 'Anspruchsbaum',
  ctNode: (n, parents) =>
    parents ? `Anspruch ${n}, rückbezogen auf ${parents}` : `Anspruch ${n}, unabhängig`,
  ctIndep: 'unabhängig',
  ctDep: 'abhängig',
  ctMulti: 'Mehrfachabhängigkeit',
  ctBad: 'fehlerhafter Rückbezug',
  ctRun: 'einer aus einem Bereich',
  beeSays: '§ 961 BGB! Ich bin frei!!',
};

export const T: Record<Lang, Strings> = { en, de };

/**
 * The keys whose value is a plain string rather than a formatter.
 *
 * Anywhere a key is stored to be rendered directly — a section header, a
 * status-bar chip, a button label — this is the type to use. `keyof Strings`
 * would also admit `artFD`, whose value is a function, and the mistake would
 * surface as "[object Function]" in the UI rather than as an error.
 */
export type PlainStringKey = {
  [K in keyof Strings]: Strings[K] extends string ? K : never;
}[keyof Strings];
