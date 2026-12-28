import type { Lang } from './logic/constants.ts';

// ── i18n: the figure editor ─────────────────────────────────────────────────
// Split out of i18n.ts for the same reason as helpText.ts: only the figure
// editor reads these, so they load with its chunk instead of on the critical
// path. What the top bar shows (the Figures button, the drop hint) stays there.

/** What is wrong with an export, in numbers. */
export interface ExportGaps {
  missing: string[];
  unknown: string[];
  loose: number;
}

const en = {
  emptyTitle: 'Put the reference signs on your figures',
  emptyBody:
    'Drop a PDF or images here, paste a screenshot, or choose files. Everything stays on your computer.',
  emptySteps: [
    'Add the drawings',
    'Click an element — its number is placed beside it with a leader line, and the next sign is ready',
    'Export the finished figures as a PDF',
  ],
  choose: 'Choose PDF or images',
  loading: 'Reading the file…',
  addMore: 'Add figures',
  addFlow: 'Method flowchart',
  addFlowHint:
    'Adds a sheet with the steps of a method: a box for each Roman numeral of the text, joined by arrows or lines, with a figure number of its own',
  emptyFlow: 'or start with a method flowchart',
  flowLbl: 'METHOD STEPS',
  flowHow:
    'Each step follows the one above it. For a branch or a repetition, say what it follows instead.',
  flowJoin: 'Connect with',
  flowArrows: 'Arrows',
  flowLines: 'Lines',
  flowAdd: 'Step',
  flowStep: 'Step',
  flowAfter: 'follows',
  flowSign: (s: string) => `Numeral of step ${s}`,
  flowSignHint:
    'Counted by itself. Type another, e.g. V or II.1, to count on from there; empty it to undo that',
  flowAfterAria: (s: string) => `Step ${s} follows`,
  flowAfterHint:
    'Empty: the step above. “I”: another step, “I, IV”: more than one, “–”: none. A later step makes a loop back',
  flowInsert: (s: string) => `Insert a step after ${s}`,
  flowRemove: (s: string) => `Remove step ${s}`,
  flowTake: (s: string[]) => `Add from the text: ${s.join(', ')}`,
  flowTakeHint: 'These numerals are in the text, but on no figure yet',
  flowUnknown: (s: string[]) => `Not in the text yet: ${s.join(', ')}`,
  flowTwice: (s: string[]) => `Used for more than one step: ${s.join(', ')}`,
  flowCrowded:
    'Too many steps for one sheet at this size, so the numerals were made smaller. Carry on in a second flowchart.',
  flowHint: 'Click a box to change what it follows · A arrows, L lines · ←/→ turn the sheet',
  sheetsLbl: 'Sheets',
  signsLbl: 'SIGNS TO PLACE',
  fig: (f: string) => `Fig. ${f}`,
  sheet: (n: number) => `Sheet ${n}`,
  figsLbl: 'Fig.',
  figsHint:
    'The figure numbers on this sheet, e.g. "1" or "2a, 2b". Decides which signs the text describes here.',
  removeSheet: (s: string) => `Remove ${s}`,
  progress: (n: number, total: number) => `${n} of ${total} signs placed`,
  allPlaced: 'Every sign is on a figure',
  noText:
    'There is no description yet, so the signs cannot be checked. Type any number and click where it belongs.',
  fromClaims: 'No description yet — checked against the claims',
  fromList: 'No text yet — checked against your reference list',
  typePh: 'New sign, e.g. 24 spring',
  typeHint:
    'Type a sign to place it, also one that is not in the text yet: “24” or “24 spring”. Over the figure you can just type the number, without clicking here',
  chooseAll: (s: string) => `Select all: ${s}`,
  all: 'all',
  addChosen: (n: number) => `Add ${n} selected`,
  addChosenHint:
    'Puts the selected signs around the drawing at once; then click each element in turn to connect it. Or click the elements right away: the signs are placed in the order you selected them.',
  clearChosen: 'Clear the selection (Esc)',
  newSign: 'not in the text yet',
  countedHint: 'Counted, not read — correct it if it is wrong; Enter confirms it',
  scanning: (n: number, total: number) => `Reading sheet ${n} of ${total}…`,
  scanHint:
    'Figure numbers and signs are read off the drawing on this computer; nothing is uploaded',
  scanFailed: 'The figure numbers could not be read off the scans; please check them',
  distribute: (n: number) => `Distribute ${n} around the figure`,
  distributeHint:
    'Puts all of them around the drawing at once; then click each element in turn to connect it',
  distributeAll: (n: number) => `Distribute on all ${n} figures`,
  distributeAllHint: 'Every figure gets the signs the description mentions with it',
  gHere: (f: string) => `Described with ${f}`,
  gMissing: 'On no figure yet',
  gPlaced: 'On the figures',
  gUnknown: 'Not in the description',
  gUnknownClaims: 'Not in the claims',
  gUnknownList: 'Not in the reference list',
  gSkipped: 'Not needed',
  claimsOnly: 'only in the claims',
  nowSign: (s: string) => `now ${s} in the text`,
  skip: (s: string) => `${s} is not needed in the figures`,
  unskip: (s: string) => `${s} is needed after all`,
  renumber: (s: string) => `Change ${s} on all figures`,
  goTo: (sign: string, where: string) => `Show ${sign} on ${where}`,
  printed: 'already printed in the drawing',
  leaderLbl: 'Leader line',
  leadLine: 'Line (L)',
  leadArrow: 'Arrow (A)',
  leadNone: 'No leader line (N)',
  sizeLbl: 'Size of the signs',
  smaller: 'Smaller signs',
  larger: 'Larger signs',
  tooSmall: 'Below the 3.2 mm that PCT Rule 11.13(h) and 37 CFR 1.84(p)(3) require',
  undo: 'Undo (Ctrl+Z)',
  redo: 'Redo (Ctrl+Y)',
  zoomIn: 'Zoom in (Ctrl+wheel)',
  zoomOut: 'Zoom out (Ctrl+wheel)',
  zoomFit: 'Fit the sheet',
  export: 'Export PDF',
  exporting: 'Exporting…',
  exportHint: 'All sheets with their signs, as one PDF (Ctrl+S)',
  stageAria: 'Figure with its reference signs',
  hintPlace: 'Click the element, or drag from it to where the number should go',
  hintConnect: 'Click its element to connect it',
  hintBare: 'Click where the number should stand',
  hintMore: 'Shift keeps the number · ↓ next sign · Esc stops',
  hintIdle: 'Type a number or pick one on the left · drag to move the sheet',
  hintDone: (f: string) => `${f} has all its signs`,
  hintNext: 'next sheet',
  editAria: (s: string) => `Change reference sign ${s}`,
  delete: 'Delete (Del)',
  edit: 'Change the number (Enter)',
  notInText: 'not in the text',
  failed: (names: string[]) => `Could not be read: ${names.join(', ')}`,
  failedHint: 'PDF, PNG, JPEG, WebP, GIF and SVG work; password-protected PDFs and TIFF do not.',
  proseLeft: (n: number) => `${n} page${n === 1 ? '' : 's'} of text left out`,
  proseAdd: 'Add anyway',
  saveFailed:
    'The figures could not be saved in this browser — export them before closing this tab.',
  exported: (name: string) => `Exported ${name}`,
  exportFailed: 'The PDF could not be written — nothing has been downloaded.',
  exportGaps: (g: ExportGaps) => [
    ...(g.missing.length ? [`on no figure: ${g.missing.join(', ')}`] : []),
    ...(g.unknown.length ? [`on a figure, but not in the text: ${g.unknown.join(', ')}`] : []),
    ...(g.loose ? [`${g.loose} without a leader line`] : []),
  ],
  exportRaster: (sheets: string[]) =>
    `${sheets.join(', ')}: written as an image, because the source PDF is protected`,
  askArial: 'Allow access to your fonts so that Arial can be embedded in the PDF',
  exportNoArial:
    'Arial could not be read from this computer, so the PDF uses Liberation Sans, which has the same widths. Chrome and Edge can embed Arial if you allow access to your fonts.',
};

export type FigStrings = typeof en;

const de: FigStrings = {
  emptyTitle: 'Bezugszeichen auf Ihre Figuren setzen',
  emptyBody:
    'PDF oder Bilder hierher ziehen, einen Screenshot einfügen oder Dateien wählen. Alles bleibt auf Ihrem Rechner.',
  emptySteps: [
    'Zeichnungen hinzufügen',
    'Auf ein Element klicken — sein Bezugszeichen erscheint daneben mit Bezugslinie, das nächste ist bereit',
    'Fertige Figuren als PDF exportieren',
  ],
  choose: 'PDF oder Bilder wählen',
  loading: 'Datei wird gelesen…',
  addMore: 'Figuren hinzufügen',
  addFlow: 'Ablaufdiagramm',
  addFlowHint:
    'Fügt ein Blatt mit den Schritten eines Verfahrens hinzu: ein Kasten je römischer Ziffer im Text, verbunden mit Pfeilen oder Linien, mit eigener Figurennummer',
  emptyFlow: 'oder mit dem Ablaufdiagramm eines Verfahrens beginnen',
  flowLbl: 'VERFAHRENSSCHRITTE',
  flowHow:
    'Jeder Schritt folgt auf den darüber. Für eine Verzweigung oder Wiederholung angeben, worauf er stattdessen folgt.',
  flowJoin: 'Verbinden mit',
  flowArrows: 'Pfeilen',
  flowLines: 'Linien',
  flowAdd: 'Schritt',
  flowStep: 'Schritt',
  flowAfter: 'folgt auf',
  flowSign: (s) => `Ziffer von Schritt ${s}`,
  flowSignHint:
    'Wird gezählt. Eine andere eingeben, z. B. V oder II.1, um von dort weiterzuzählen; leeren hebt das auf',
  flowAfterAria: (s) => `Schritt ${s} folgt auf`,
  flowAfterHint:
    'Leer: der Schritt darüber. „I“: ein anderer, „I, IV“: mehrere, „–“: keiner. Ein späterer Schritt ergibt eine Schleife zurück',
  flowInsert: (s) => `Schritt nach ${s} einfügen`,
  flowRemove: (s) => `Schritt ${s} entfernen`,
  flowTake: (s) => `Aus dem Text übernehmen: ${s.join(', ')}`,
  flowTakeHint: 'Diese Ziffern stehen im Text, aber noch auf keiner Figur',
  flowUnknown: (s) => `Noch nicht im Text: ${s.join(', ')}`,
  flowTwice: (s) => `Für mehr als einen Schritt verwendet: ${s.join(', ')}`,
  flowCrowded:
    'Zu viele Schritte für ein Blatt in dieser Größe, daher wurden die Ziffern verkleinert. In einem zweiten Ablaufdiagramm fortsetzen.',
  flowHint: 'Kasten anklicken, um seinen Vorgänger zu ändern · A Pfeile, L Linien · ←/→ blättert',
  sheetsLbl: 'Blätter',
  signsLbl: 'ZU SETZENDE ZEICHEN',
  fig: (f) => `Fig. ${f}`,
  sheet: (n) => `Blatt ${n}`,
  figsLbl: 'Fig.',
  figsHint:
    'Die Figurennummern auf diesem Blatt, z. B. „1“ oder „2a, 2b“. Bestimmt, welche Zeichen der Text hier beschreibt.',
  removeSheet: (s) => `${s} entfernen`,
  progress: (n, total) => `${n} von ${total} Zeichen gesetzt`,
  allPlaced: 'Alle Zeichen sind auf den Figuren',
  noText:
    'Noch keine Beschreibung vorhanden, die Zeichen können nicht geprüft werden. Beliebige Nummer tippen und an die Stelle klicken.',
  fromClaims: 'Noch keine Beschreibung — geprüft gegen die Ansprüche',
  fromList: 'Noch kein Text — geprüft gegen Ihre Bezugszeichenliste',
  typePh: 'Neues Zeichen, z. B. 24 Feder',
  typeHint:
    'Zeichen tippen, um es zu setzen, auch eines, das noch nicht im Text steht: „24“ oder „24 Feder“. Über der Figur genügt es, die Zahl zu tippen',
  chooseAll: (s) => `Alle auswählen: ${s}`,
  all: 'alle',
  addChosen: (n) => `${n} ausgewählte hinzufügen`,
  addChosenHint:
    'Setzt die ausgewählten Zeichen auf einmal um die Zeichnung; danach der Reihe nach die Elemente anklicken. Oder gleich auf die Elemente klicken: Die Zeichen folgen in der Reihenfolge der Auswahl.',
  clearChosen: 'Auswahl aufheben (Esc)',
  newSign: 'noch nicht im Text',
  countedHint: 'Gezählt, nicht gelesen — bei Bedarf korrigieren; Eingabe bestätigt',
  scanning: (n, total) => `Blatt ${n} von ${total} wird gelesen…`,
  scanHint:
    'Figurennummern und Zeichen werden auf diesem Rechner aus der Zeichnung gelesen; nichts wird hochgeladen',
  scanFailed: 'Die Figurennummern konnten nicht aus den Scans gelesen werden; bitte prüfen',
  distribute: (n) => `${n} um die Figur verteilen`,
  distributeHint:
    'Setzt alle auf einmal um die Zeichnung; danach der Reihe nach die Elemente anklicken',
  distributeAll: (n) => `Auf alle ${n} Figuren verteilen`,
  distributeAllHint: 'Jede Figur erhält die Zeichen, die die Beschreibung zu ihr nennt',
  gHere: (f) => `Beschrieben zu ${f}`,
  gMissing: 'Noch auf keiner Figur',
  gPlaced: 'Auf den Figuren',
  gUnknown: 'Nicht in der Beschreibung',
  gUnknownClaims: 'Nicht in den Ansprüchen',
  gUnknownList: 'Nicht in der Bezugszeichenliste',
  gSkipped: 'Nicht benötigt',
  claimsOnly: 'nur in den Ansprüchen',
  nowSign: (s) => `im Text jetzt ${s}`,
  skip: (s) => `${s} wird in den Figuren nicht benötigt`,
  unskip: (s) => `${s} wird doch benötigt`,
  renumber: (s) => `${s} auf allen Figuren ändern`,
  goTo: (sign, where) => `${sign} auf ${where} zeigen`,
  printed: 'bereits in der Zeichnung enthalten',
  leaderLbl: 'Bezugslinie',
  leadLine: 'Linie (L)',
  leadArrow: 'Pfeil (A)',
  leadNone: 'Keine Bezugslinie (N)',
  sizeLbl: 'Größe der Zeichen',
  smaller: 'Kleinere Zeichen',
  larger: 'Größere Zeichen',
  tooSmall: 'Unter den 3,2 mm nach Regel 11.13 h) PCT und 37 CFR 1.84(p)(3)',
  undo: 'Rückgängig (Strg+Z)',
  redo: 'Wiederholen (Strg+Y)',
  zoomIn: 'Vergrößern (Strg+Mausrad)',
  zoomOut: 'Verkleinern (Strg+Mausrad)',
  zoomFit: 'Blatt einpassen',
  export: 'PDF exportieren',
  exporting: 'Wird exportiert…',
  exportHint: 'Alle Blätter mit ihren Zeichen als eine PDF-Datei (Strg+S)',
  stageAria: 'Figur mit ihren Bezugszeichen',
  hintPlace: 'Element anklicken — oder von ihm dorthin ziehen, wo die Zahl stehen soll',
  hintConnect: 'Zugehöriges Element anklicken, um es zu verbinden',
  hintBare: 'Dorthin klicken, wo die Zahl stehen soll',
  hintMore: 'Umschalt behält die Zahl · ↓ nächstes Zeichen · Esc beendet',
  hintIdle: 'Zahl tippen oder links wählen · Ziehen verschiebt das Blatt',
  hintDone: (f) => `${f} hat alle Zeichen`,
  hintNext: 'nächstes Blatt',
  editAria: (s) => `Bezugszeichen ${s} ändern`,
  delete: 'Löschen (Entf)',
  edit: 'Zahl ändern (Eingabe)',
  notInText: 'nicht im Text',
  failed: (names) => `Nicht lesbar: ${names.join(', ')}`,
  failedHint:
    'Möglich sind PDF, PNG, JPEG, WebP, GIF und SVG; nicht passwortgeschützte PDFs und TIFF.',
  proseLeft: (n) => `${n} Textseite${n === 1 ? '' : 'n'} ausgelassen`,
  proseAdd: 'Trotzdem hinzufügen',
  saveFailed:
    'Die Figuren konnten in diesem Browser nicht gespeichert werden — vor dem Schließen des Tabs exportieren.',
  exported: (name) => `${name} exportiert`,
  exportFailed: 'Die PDF-Datei konnte nicht geschrieben werden — es wurde nichts heruntergeladen.',
  exportGaps: (g) => [
    ...(g.missing.length ? [`auf keiner Figur: ${g.missing.join(', ')}`] : []),
    ...(g.unknown.length ? [`auf einer Figur, aber nicht im Text: ${g.unknown.join(', ')}`] : []),
    ...(g.loose ? [`${g.loose} ohne Bezugslinie`] : []),
  ],
  exportRaster: (sheets) =>
    `${sheets.join(', ')}: als Bild geschrieben, weil die Quell-PDF geschützt ist`,
  askArial: 'Zugriff auf Ihre Schriftarten erlauben, damit Arial ins PDF eingebettet werden kann',
  exportNoArial:
    'Arial konnte auf diesem Computer nicht gelesen werden, daher verwendet das PDF Liberation Sans mit denselben Zeichenbreiten. Chrome und Edge können Arial einbetten, wenn Sie den Zugriff auf Ihre Schriftarten erlauben.',
};

export const FIG: Record<Lang, FigStrings> = { en, de };
