import type { Lang } from './constants.ts';

// ── SECTION HEADINGS ─────────────────────────────────────────────────────────
// The dictionary that drives .docx section detection. Everything here is DATA:
// adding a language means adding a key to each entry below, and adding a section
// kind means adding a row — neither touches control flow (see `matchHeading`).
//
// Detection is anchored on a *dedicated heading line*: the paragraph's entire
// text must be the heading. That is what keeps a sentence which merely mentions
// "Ansprüche" from being mistaken for the claims boundary.
//
// This module judges a line by its words alone. Some words only make a heading in
// the right place ("Description", "Claims 1-10"); those are marked `depends`, and
// docSplit.ts looks at what stands around them.
//
// The headings are those the offices ask for (37 CFR 1.77(b); PCT Administrative
// Instructions, Section 204) and those drafts use instead. The English ones were
// measured on the text of 238 US patents.

export const SECTION_KINDS = {
  DETAILED_DESC: 'detailedDesc',
  CLAIMS: 'claims',
  FIGURE_LISTING: 'figureListing',
  SIGN_LIST: 'signList',
  ABSTRACT: 'abstract',
} as const;

/** The five kinds of section this dictionary can identify. */
export type SectionKind = (typeof SECTION_KINDS)[keyof typeof SECTION_KINDS];

/** A line classified as a heading. */
export interface HeadingMatch {
  kind: SectionKind;
  lang: Lang;
  /** True for a whole-line dictionary hit, false for a pattern. */
  exact: boolean;
  /** The words alone do not settle it: it is a heading only in the right place. */
  depends: boolean;
}

/**
 * Exact whole-line headings, by kind then language.
 *
 * Note that `brief description of the drawings` (figure listing) and
 * `description of the drawings` (detailed description) are DISTINCT keys here.
 * Because matching is exact on the whole normalized line, they cannot collide —
 * the ambiguity only exists for the patterns below, which are ordered.
 */
export const HEADINGS: Record<SectionKind, Record<Lang, string[]>> = {
  [SECTION_KINDS.DETAILED_DESC]: {
    de: [
      'Detaillierte Beschreibung',
      'Detailierte Beschreibung', // frequent misspelling in real drafts
      'Detaillierte Beschreibung der Zeichnungen',
      'Detaillierte Beschreibung der Ausführungsbeispiele',
      'Detaillierte Beschreibung der Erfindung',
      'Figurenbeschreibung',
      'Beschreibung der Figuren',
      'Beschreibung der Zeichnungen',
      'Beschreibung der Ausführungsbeispiele',
      'Beschreibung bevorzugter Ausführungsformen',
      'Beschreibung der bevorzugten Ausführungsformen',
      'Ausführungsbeispiel',
      'Ausführungsbeispiele',
      'Ausführungsformen',
      'Bevorzugte Ausführungsformen',
    ],
    en: [
      'Detailed Description',
      'Detailed Description of the Invention',
      'Detailed Description of the Embodiments',
      'Detailed Description of the Preferred Embodiments',
      'Detailed Description of the Drawings',
      'Description of the Drawings',
      'Description of the Figures',
      'Description of Embodiments',
      'Description of the Embodiments',
      'Description of the Preferred Embodiments',
      'Preferred Embodiments',
    ],
  },
  [SECTION_KINDS.CLAIMS]: {
    de: ['Patentansprüche', 'Ansprüche', 'Schutzansprüche', 'Patentanspruch', 'Schutzanspruch'],
    en: [
      'Claims',
      'Claim',
      'Patent Claims',
      'Patent Claim',
      'What is claimed is',
      'What is claimed',
      'What we claim is',
      'We claim',
      'I claim',
      'The invention claimed is',
      'That which is claimed is',
      'The invention is claimed as follows',
      'The claims defining the invention are as follows',
    ],
  },
  [SECTION_KINDS.FIGURE_LISTING]: {
    de: [
      'Kurzbeschreibung der Zeichnungen',
      'Kurze Beschreibung der Zeichnungen',
      'Kurzbeschreibung der Figuren',
      'Kurze Beschreibung der Figuren',
      'Kurzdarstellung der Zeichnungen',
      'Figurenübersicht',
      'Übersicht über die Zeichnungen',
    ],
    en: [
      'Brief Description of the Drawings',
      'Brief Description of the Figures',
      'Brief Description of Drawings',
      'Brief Description of the Several Views of the Drawings',
    ],
  },
  [SECTION_KINDS.SIGN_LIST]: {
    de: ['Bezugszeichenliste', 'Liste der Bezugszeichen', 'Bezugszeichen'],
    en: [
      'Reference Numerals',
      'Reference Signs',
      'List of Reference Signs',
      'List of Reference Numerals',
      'Reference Signs List',
      'Reference Numerals List',
    ],
  },
  [SECTION_KINDS.ABSTRACT]: {
    de: ['Zusammenfassung'],
    en: ['Abstract', 'Abstract of the Disclosure', 'Summary'],
  },
};

/** How a pattern row reads: what to look for in the normalized (lowercase) line. */
type Pattern = [re: RegExp, kind: SectionKind, lang: Lang, depends?: 'depends'];

// The long tail ("Detailed Description of the Presently Preferred Embodiments of
// the Invention"). ORDER MATTERS: the figure listing comes first, or its "kurze
// Beschreibung der Zeichnungen" would read as a description of the drawings. None of
// them applies to a line that reads as a sentence (see `isSentence`).
const PATTERNS: Pattern[] = [
  [
    /^(?:brief|short) (?:description|explanation|introduction|summary)\b.*\b(?:drawing|figure|view|photograph)s?\b/,
    SECTION_KINDS.FIGURE_LISTING,
    'en',
  ],
  [/^(?:list of (?:the )?(?:drawing|figure)s)$/, SECTION_KINDS.FIGURE_LISTING, 'en'],
  [
    /^kurz(?=.*(?:beschreibung|darstellung|erläuterung)).*(?:zeichnung|figur|abbildung)/,
    SECTION_KINDS.FIGURE_LISTING,
    'de',
  ],
  [
    /^(?:figuren|zeichnungs|abbildungs)(?:übersicht|liste|verzeichnis)\b/,
    SECTION_KINDS.FIGURE_LISTING,
    'de',
  ],

  // "…of the related art" is about something else.
  [
    /^(?!.*\bart$)(?:more )?detail(?:ed)? (?:description|discussion|explanation|disclosure)\b/,
    SECTION_KINDS.DETAILED_DESC,
    'en',
  ],
  [
    /^(?:description|discussion|explanation) of (?:(?:the|an?|one|some|various|several|certain|specific|particular|present|presently|currently|preferred|exemplary|illustrative|illustrated|example|working) )*(?:embodiment|example|drawing|figure|mode)s?\b/,
    SECTION_KINDS.DETAILED_DESC,
    'en',
  ],
  [
    /^(?:(?:the|presently|currently) )*(?:preferred|exemplary|illustrative|example|specific) embodiments?\b/,
    SECTION_KINDS.DETAILED_DESC,
    'en',
  ],
  // PCT: "Best Mode for…", "Mode(s) for Carrying out the Invention".
  [
    /^(?:the )?(?:(?:best|preferred|specific) )?(?:mode|way)s?(?:\(s\))? (?:for|of|to) (?:carry(?:ing)? out|implement(?:ing)?|practi[cs](?:e|ing)|perform(?:ing)?|work(?:ing)?|reali[sz](?:e|ing))\b/,
    SECTION_KINDS.DETAILED_DESC,
    'en',
  ],
  [/^best mode$/, SECTION_KINDS.DETAILED_DESC, 'en'],
  [
    /^(?:description(?: of (?:the )?(?:present )?invention)?|embodiments?(?: of the (?:present )?invention)?)$/,
    SECTION_KINDS.DETAILED_DESC,
    'en',
    'depends',
  ],
  [
    /^(?:ausführliche|detaill?ierte|nähere|eingehende|genaue) (?:figuren|zeichnungs)?(?:beschreibung|darstellung|erläuterung)\b/,
    SECTION_KINDS.DETAILED_DESC,
    'de',
  ],
  [/^(?:figuren|zeichnungs)beschreibung\b/, SECTION_KINDS.DETAILED_DESC, 'de'],
  [
    /^(?:beschreibung|darstellung|erläuterung) (?:[a-zäöüß]+ ){0,6}(?:ausführungs|zeichnung|figur|abbildung)/,
    SECTION_KINDS.DETAILED_DESC,
    'de',
  ],
  [
    /^(?:(?:bevorzugte|beispielhafte|konkrete)[nrs]? )?ausführungs(?:beispiel|form)(?:e|en|s)?\b/,
    SECTION_KINDS.DETAILED_DESC,
    'de',
  ],
  // PCT: "Weg(e) zur Ausführung der Erfindung", "Bester Weg…".
  [
    /^(?:beste[rn]? )?(?:weg(?:e|\(e\))?|art(?:en)?) (?:zur|der) (?:ausführung|durchführung) der erfindung\b/,
    SECTION_KINDS.DETAILED_DESC,
    'de',
  ],
  [
    /^beschreibung(?: der (?:vorliegenden )?erfindung)?$/,
    SECTION_KINDS.DETAILED_DESC,
    'de',
    'depends',
  ],

  // "Claims (amended)", "Claims of the invention", but not "Claim of priority".
  [
    /^(?!.*\b(?:priority|benefit)\b)(?:(?:patent|amended|new|pending|current|proposed|original) )*claims(?: (?:of|for|as|under) \D+| \([^)]*\))?$/,
    SECTION_KINDS.CLAIMS,
    'en',
  ],
  [
    /^(?:complete |current )?(?:listing|set|amendments?) (?:of|to) (?:the )?(?:(?:amended|pending) )?claims$/,
    SECTION_KINDS.CLAIMS,
    'en',
  ],
  [
    /^(?:(?:neue|geänderte|ursprüngliche|weitere)[nr]? )?(?:patent|schutz)?ansprüche(?: (?:für|gemäß|nach|zu[mr]?|des|der) .+| \([^)]*\))?$/,
    SECTION_KINDS.CLAIMS,
    'de',
  ],
  // Anything that announces claims, as long as a claim follows: "Having thus
  // described the invention, it is claimed:", "Claims 1-10".
  [
    /\bclaim(?:s|ed)?\b.*:$|^what .*\bclaim(?:ed)?\b.*\b(?:is|are)$|^claims \d[\d ,–-]*$/,
    SECTION_KINDS.CLAIMS,
    'en',
    'depends',
  ],
  [
    /(?:beansprucht|anspr(?:uch|üche)\b).*:$|ansprüche \d[\d ,–-]*$|^ansprüche \d+ bis \d+$/,
    SECTION_KINDS.CLAIMS,
    'de',
    'depends',
  ],

  [
    /^(?:(?:list|description|explanation|table|key) (?:of|to) (?:the )?(?:(?:main|principal) )?)?reference (?:sign|numeral|number|character|symbol)s?\b/,
    SECTION_KINDS.SIGN_LIST,
    'en',
  ],
  [
    /^(?:(?:liste|verzeichnis|aufstellung|übersicht|erläuterung) der (?:verwendeten )?)?bezugs(?:zeichen|ziffern)(?:liste|verzeichnis|aufstellung|tabelle|übersicht)?\b/,
    SECTION_KINDS.SIGN_LIST,
    'de',
  ],

  [/^zusammenfassung\b/, SECTION_KINDS.ABSTRACT, 'de'],
  [/^abstract(?: (?:of|for) .+| \([^)]*\))?$/, SECTION_KINDS.ABSTRACT, 'en'],
];

// A heading is a short line. The longest one in practice is Canada's: "The
// embodiments of the invention in which an exclusive property or privilege is
// claimed are defined as follows:".
const MAX_HEADING_LEN = 140;

// What a sentence has and a heading does not. "Claims 1 to 10 remain pending." and
// "Reference numerals in the claims are not limiting" begin like headings.
const VERBS = new Set(
  (
    'is are was were be been has have had will shall may can could would should must do does show ' +
    'shows relate relates refer refers denote denotes indicate indicates designate designates remain ' +
    'remains comprise comprises include includes describe describes ' +
    'ist sind war waren wird werden wurde wurden hat haben kann können soll sollen zeigt zeigen ' +
    'betrifft betreffen bezieht beziehen bezeichnet bezeichnen umfasst umfassen weist weisen bleibt ' +
    'bleiben dient dienen'
  ).split(' ')
);

/** Does a line read as (part of) a sentence? */
const isSentence = (line: string, norm: string): boolean =>
  /[.;,]\s*$/.test(line) || norm.split(/[^\p{L}]+/u).some((word) => VERBS.has(word));

// An entry in a table of contents: the page it is on, after a tab or dots.
const TOC_ENTRY_RE = /(?:\t|[.·…_]{3,}|(?:\. ){3,}|\s{4,})[\s.]*\d{1,4}\s*$/;

// Leading section label: "III.", "B)", "2.", "5.1" — stripped before matching. The
// delimiter is required, so the "I" of "I claim" is never eaten.
const LEAD_LABEL_RE = /^(?:\d{1,3}(?:\.\d{1,3})+\.?|(?:\d{1,3}|[IVXLCDM]{1,6}|[A-Za-z])[.)])\s+/;

// "P a t e n t a n s p r ü c h e": letters set apart for emphasis.
const SPACED_RE = /^(?:\p{L} ){3,}\p{L}\W*$/u;

/** Unify whitespace (Word emits plenty of non-breaking spaces), drop a leading
 *  section label and any dashes around the line, lowercase. */
function normalize(line: string | null | undefined): string {
  let s = String(line ?? '')
    .replace(/\s+/g, ' ')
    .trim();
  if (SPACED_RE.test(s)) s = s.replace(/ /g, '');
  return s
    .replace(/^[-–—*]+\s*/, '')
    .replace(LEAD_LABEL_RE, '')
    .replace(/[-–—*\s]+$/, '')
    .toLowerCase();
}

/** Normalize a line for heading comparison, without its trailing punctuation. */
export const normalizeHeading = (line: string | null | undefined): string =>
  normalize(line).replace(/[:.–—\-\s]+$/, '');

// Exact lookup: normalized heading → {kind, lang}. Built once at module load.
const EXACT = new Map<string, { kind: SectionKind; lang: Lang }>();
for (const kind of Object.keys(HEADINGS) as SectionKind[]) {
  const byLang = HEADINGS[kind];
  for (const lang of Object.keys(byLang) as Lang[]) {
    for (const h of byLang[lang]) {
      const k = normalizeHeading(h);
      if (k && !EXACT.has(k)) EXACT.set(k, { kind, lang });
    }
  }
}

/**
 * Classify a single line as a section heading.
 * @param line The paragraph's full text.
 */
export function matchHeading(line: string): HeadingMatch | null {
  const norm = normalizeHeading(line);
  if (!norm || norm.length > MAX_HEADING_LEN || TOC_ENTRY_RE.test(line)) return null;
  const hit = EXACT.get(norm);
  if (hit) return { ...hit, exact: true, depends: false };
  const sentence = isSentence(line, norm);
  const full = normalize(line);
  for (const [re, kind, lang, depends] of PATTERNS) {
    // What announces the claims is a sentence: "What is claimed as new is:".
    if (sentence && !depends) continue;
    if (re.test(depends ? full : norm)) return { kind, lang, exact: false, depends: !!depends };
  }
  return null;
}
