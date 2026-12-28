import type { Lang } from './logic/constants.ts';

// ── i18n: the help screen ───────────────────────────────────────────────────
// Split out of i18n.ts, and the split is a loading decision rather than an
// organisational one: these strings are only ever read by HelpDialog, which is
// reached by an explicit click, so shipping them in the eager chunk put ~2.7 KB
// of text (both languages, as always) on the critical path for a screen most
// sessions never open. They ride in the dialog's own chunk instead — the same
// treatment the .docx pipeline and the bee get, precache obligation included.
//
// `helpBtn` deliberately stays in i18n.ts: it labels the top bar's button, which
// renders on first paint. Everything here is inside the dialog.
//
// EN/DE key parity is asserted by i18n.test.ts alongside T, because a help
// screen with an untranslated row is exactly as broken as a missing UI string.

const en = {
  helpTitle: 'RefSign Checker',
  helpGuideTitle: 'In short',
  helpGuide: [
    'Paste your text, or drop a .docx anywhere on the window.',
    'Description mode checks sign/term consistency; Claims mode also checks brackets, numbering, dependencies and antecedent basis.',
    "The right pane lists what it found. Click a card to jump to it in the text and again for the next occurrence; click one of a card's term chips to step through that term alone.",
    'In Claims mode the claim tree draws every dependency: point at a claim to light what it rests on and what rests on it, click it to jump there.',
    'Right-click a highlighted sign or term in the text to extend the term, write in a missing sign, or dismiss it.',
    'Ctrl+F searches the draft itself; Ctrl+Shift+F filters the findings listed beside it.',
    'Dismiss anything that does not apply — dismissals are remembered.',
    'The left pane holds the reference list: the signs found in the text, and your own list to check against it — multi-word terms in that list are applied to the text automatically.',
    'Export writes your edits back into the imported .docx, changing only the paragraphs you touched.',
    'Figures puts the signs on your drawings: drop a PDF or images, then click each element — its number is placed beside it with a leader line and the next sign is ready. The list shows what is still missing and what the text does not know; select signs in it to add just those. A sign that is not in the text yet is simply typed, with its term if you like: 24 spring. Figure numbers are read off scanned or handwritten drawings too, on your computer. Direction arrow draws an arrow, or with a click two at right angles, for axial and radial or x and y, with a letter, a sign with its leader line, or nothing. Method flowchart adds a sheet with a box per step, holding its Roman numeral: say which step follows which, and choose arrows or lines. Sub-steps such as I.1 and I.2 go inside the box of their step (↳), as mere boxes or connected as well. Two flowcharts can share a sheet. Export writes one PDF.',
    'Several PDFs become one: drop them together, click the pages to leave out or take in, and drag them into order. Renumber the figures then counts them 1, 2, 3 … and glues a white label over every printed one that no longer fits; Replace label does that for a single figure. The old label is covered, not deleted: a text search in the PDF still finds it.',
  ],
  helpKeysTitle: 'Keyboard',
  helpFigKeysTitle: 'Keyboard and mouse in Figures',
  helpClick: 'click',
  helpClose: 'Close',
  keyNextErr: 'Next error',
  keyPrevErr: 'Previous error',
  keyNextTerm: 'Next error for the same term',
  keyPrevTerm: 'Previous error for the same term',
  keyFind: 'Find text in the draft',
  keySearch: 'Filter the signs and findings beside it',
  keyMode: 'Switch Description / Claims / Figures',
  keyRefPane: 'Show or hide the reference list',
  keySignPane: 'Show or hide the reference signs',
  keyImport: 'Import a .docx, PDF or images',
  keyExport: 'Export a .docx, or the figures as a PDF',
  keyHelp: 'This screen',
  keyEsc: 'Close this screen or the context menu',
  figType: 'Place this sign next — a new one, or one already used',
  figStep: 'Next or previous sign',
  figTurn: 'Previous or next figure',
  figKeep: 'Place the sign and keep it for the next click',
  figLink: 'One more leader line for the last or selected number',
  figBare: 'Place the number without a leader line',
  figStyle: 'Leader as a line, an arrow, or none',
  figArrow: 'Draw an arrow that shows a direction',
  figEdit: 'Change the selected number, or delete it',
  figUndo: 'Undo',
  figStop: 'Stop placing; dragging then moves the sheet',
};

/** The help screen's strings. Derived from English, like T in i18n.ts. */
export type HelpStrings = typeof en;

const de: HelpStrings = {
  helpTitle: 'BezZeichen-Prüfer',
  helpGuideTitle: 'Kurz gefasst',
  helpGuide: [
    'Text einfügen oder eine .docx irgendwo ins Fenster ziehen.',
    'Der Beschreibungsmodus prüft Zeichen und Begriffe; der Anspruchsmodus zusätzlich Klammern, Nummerierung, Rückbezüge und Bezugsgrundlage.',
    'Der rechte Bereich listet die Funde. Ein Klick auf eine Karte springt in den Text, ein weiterer zum nächsten Vorkommen; ein Klick auf einen Begriffs-Chip der Karte geht nur die Vorkommen dieses Begriffs durch.',
    'Im Anspruchsmodus zeigt der Anspruchsbaum jeden Rückbezug: Zeigen auf einen Anspruch hebt hervor, worauf er sich stützt und was sich auf ihn stützt; ein Klick springt zu ihm.',
    'Ein Rechtsklick auf ein hervorgehobenes Bezugszeichen oder einen Begriff im Text erweitert den Begriff, ergänzt ein fehlendes Bezugszeichen oder blendet den Fehler aus.',
    'Strg+F durchsucht den Entwurf selbst; Strg+Umschalt+F filtert die Funde daneben.',
    'Nicht Zutreffendes ausblenden — Ausblendungen werden gespeichert.',
    'Der linke Bereich zeigt die Bezugszeichenliste: die im Text gefundenen Zeichen und Ihre eigene Liste zum Abgleich — mehrteilige Begriffe aus dieser Liste werden im Text automatisch übernommen.',
    'Der Export schreibt Ihre Änderungen in die importierte .docx zurück und ändert nur die bearbeiteten Absätze.',
    'Figuren setzt die Bezugszeichen auf Ihre Zeichnungen: PDF oder Bilder hineinziehen, dann jedes Element anklicken — die Zahl steht mit Bezugslinie daneben und das nächste Zeichen ist bereit. Die Liste zeigt, was noch fehlt und was der Text nicht kennt; dort ausgewählte Zeichen lassen sich gemeinsam hinzufügen. Ein Zeichen, das noch nicht im Text steht, wird einfach getippt, auf Wunsch mit Begriff: 24 Feder. Figurennummern werden auch aus gescannten oder handschriftlichen Zeichnungen gelesen, auf Ihrem Rechner. Richtungspfeil zeichnet einen Pfeil, per Klick zwei im rechten Winkel, etwa für axial und radial oder x und y, mit Buchstabe, Bezugszeichen samt Bezugslinie oder ohne beides. Ablaufdiagramm fügt ein Blatt mit einem Kasten je Verfahrensschritt und dessen römischer Ziffer hinzu: angeben, welcher Schritt auf welchen folgt, und Pfeile oder Linien wählen. Teilschritte wie I.1 und I.2 kommen in den Kasten ihres Schritts (↳), als bloße Kästen oder ebenfalls verbunden. Zwei Ablaufdiagramme passen auf ein Blatt. Der Export schreibt ein PDF.',
    'Mehrere PDFs werden eines: gemeinsam hineinziehen, Seiten per Klick weglassen oder aufnehmen und in die gewünschte Reihenfolge ziehen. Figuren neu nummerieren zählt sie dann 1, 2, 3 … und klebt eine weiße Beschriftung über jede gedruckte, die nicht mehr passt; Beschriftung ersetzen macht das für eine einzelne Figur. Die alte Beschriftung wird überdeckt, nicht gelöscht: Die Textsuche im PDF findet sie weiterhin.',
  ],
  helpKeysTitle: 'Tastatur',
  helpFigKeysTitle: 'Tastatur und Maus in Figuren',
  helpClick: 'Klick',
  helpClose: 'Schließen',
  keyNextErr: 'Nächster Fehler',
  keyPrevErr: 'Vorheriger Fehler',
  keyNextTerm: 'Nächster Fehler zum selben Begriff',
  keyPrevTerm: 'Vorheriger Fehler zum selben Begriff',
  keyFind: 'Text im Entwurf suchen',
  keySearch: 'Bezugszeichen und Funde daneben filtern',
  keyMode: 'Beschreibung / Ansprüche / Figuren wechseln',
  keyRefPane: 'Bezugszeichenliste ein- oder ausblenden',
  keySignPane: 'Bezugszeichen ein- oder ausblenden',
  keyImport: '.docx, PDF oder Bilder importieren',
  keyExport: '.docx exportieren, oder die Figuren als PDF',
  keyHelp: 'Dieses Fenster',
  keyEsc: 'Dieses Fenster oder das Kontextmenü schließen',
  figType: 'Dieses Zeichen als nächstes setzen — ein neues oder ein schon verwendetes',
  figStep: 'Nächstes oder voriges Zeichen',
  figTurn: 'Vorige oder nächste Figur',
  figKeep: 'Zeichen setzen und für den nächsten Klick behalten',
  figLink: 'Eine weitere Bezugslinie für die letzte oder gewählte Zahl',
  figBare: 'Zahl ohne Bezugslinie setzen',
  figStyle: 'Bezugslinie als Linie, als Pfeil oder keine',
  figArrow: 'Einen Richtungspfeil zeichnen',
  figEdit: 'Gewählte Zahl ändern oder löschen',
  figUndo: 'Rückgängig',
  figStop: 'Setzen beenden; Ziehen verschiebt dann das Blatt',
};

export const HELP: Record<Lang, HelpStrings> = { en, de };

/** The help keys whose value is a plain string — `helpGuide` is an array. */
export type PlainHelpKey = {
  [K in keyof HelpStrings]: HelpStrings[K] extends string ? K : never;
}[keyof HelpStrings];
