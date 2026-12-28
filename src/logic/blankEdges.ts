/**
 * How many blank lines sit at the start and end of `lines`.
 * @returns counts of blank lines at each edge
 */
export function blankEdges(lines: string[]): { head: number; tail: number } {
  let head = 0;
  while (head < lines.length && !lines[head]?.trim()) head++;
  let tail = 0;
  while (tail < lines.length - head && !lines[lines.length - 1 - tail]?.trim()) tail++;
  return { head, tail };
}

/** The text a run of paragraphs puts in a buffer. */
export interface BufferLines {
  lines: string[];
  /** lines[i] came from paragraph owner[i]. */
  owner: number[];
  /** Blank lines trimmed off the start of the first visible paragraph. */
  before: string[];
  /** Blank lines trimmed off the end of the last visible paragraph. */
  after: string[];
}

/**
 * Lay paragraphs out as buffer lines, without the blank edges.
 *
 * This one rule has three consumers that must agree exactly:
 *   • docSplit.toText  — assembles a buffer from a .docx
 *   • docx/write.planEdits — must rebuild the identical line array to diff against
 *   • docx/verify — must know which paragraph a line of the file belongs to
 *
 * toText once trimmed whole paragraphs while planEdits trimmed lines. The two
 * differ when a paragraph at the edge holds a break of its own (a page break
 * after the last claim), and then exporting an untouched document changed it.
 */
export function bufferLines(paras: { text: string }[]): BufferLines {
  const all: string[] = [];
  const owners: number[] = [];
  paras.forEach((p, pi) => {
    for (const line of p.text.split('\n')) {
      all.push(line);
      owners.push(pi);
    }
  });
  const { head, tail } = blankEdges(all);
  const end = all.length - tail;
  const lines = all.slice(head, end);
  const owner = owners.slice(head, end);
  return {
    lines,
    owner,
    before: all.slice(0, head).filter((_, i) => owners[i] === owner[0]),
    after: all.slice(end).filter((_, i) => owners[end + i] === owner[owner.length - 1]),
  };
}
