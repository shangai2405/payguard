import type { DiffLine, FileDiff, Hunk } from './types';

const HUNK_HEADER = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/;

function stripPrefix(p: string): string {
  if (p === '/dev/null') return p;
  return p.replace(/^[ab]\//, '');
}

/**
 * Parses a unified git diff (the format Bitbucket returns for a pull request)
 * into files, hunks and lines with new-side line numbers.
 */
export function parseUnifiedDiff(diff: string): FileDiff[] {
  const files: FileDiff[] = [];
  let file: FileDiff | undefined;
  let hunk: Hunk | undefined;
  let newLine = 0;

  const lines = diff.replace(/\r\n/g, '\n').split('\n');

  for (const raw of lines) {
    if (raw.startsWith('diff --git ')) {
      const m = /^diff --git a\/(.+?) b\/(.+)$/.exec(raw);
      file = {
        path: m ? m[2] : raw.slice('diff --git '.length),
        oldPath: m ? m[1] : undefined,
        status: 'modified',
        binary: false,
        hunks: [],
      };
      files.push(file);
      hunk = undefined;
      continue;
    }
    if (!file) continue;

    if (!hunk) {
      if (raw.startsWith('new file mode')) file.status = 'added';
      else if (raw.startsWith('deleted file mode')) file.status = 'deleted';
      else if (raw.startsWith('rename from ')) file.status = 'renamed';
      else if (raw.startsWith('Binary files ') || raw.startsWith('GIT binary patch')) file.binary = true;
      else if (raw.startsWith('--- ')) {
        const p = stripPrefix(raw.slice(4).trim());
        if (p !== '/dev/null') file.oldPath = p;
        else file.status = 'added';
      } else if (raw.startsWith('+++ ')) {
        const p = stripPrefix(raw.slice(4).trim());
        if (p === '/dev/null') file.status = 'deleted';
        else file.path = p;
      }
    }

    const h = HUNK_HEADER.exec(raw);
    if (h) {
      hunk = { header: raw, lines: [] };
      file.hunks.push(hunk);
      newLine = Number(h[3]);
      continue;
    }
    if (!hunk) continue;

    let line: DiffLine | undefined;
    if (raw.startsWith('+')) {
      line = { type: 'add', content: raw.slice(1), newLine: newLine++ };
    } else if (raw.startsWith('-')) {
      line = { type: 'del', content: raw.slice(1) };
    } else if (raw.startsWith(' ')) {
      line = { type: 'context', content: raw.slice(1), newLine: newLine++ };
    } else if (raw === '') {
      // Trailing empty line at the end of the diff output; ignore.
      continue;
    }
    // "\ No newline at end of file" and anything unexpected is skipped.
    if (line) hunk.lines.push(line);
  }

  return files;
}

/** One view of a file's new-side text that is visible in the diff. */
export interface NewSideView {
  text: string;
  /** Character offset at which each line of `text` starts. */
  lineStarts: number[];
  /** New-side line number for each line of `text`. */
  lineNumbers: number[];
  /** Whether each line of `text` was added by this change. */
  added: boolean[];
}

/**
 * Builds the new-side text of every hunk in a file (context + added lines),
 * hunks separated by a blank line, so multi-line patterns can be matched and
 * mapped back to real line numbers.
 */
export function newSideView(file: FileDiff): NewSideView {
  const parts: string[] = [];
  const lineStarts: number[] = [];
  const lineNumbers: number[] = [];
  const added: boolean[] = [];
  let offset = 0;

  for (const hunk of file.hunks) {
    for (const l of hunk.lines) {
      if (l.type === 'del' || l.newLine === undefined) continue;
      lineStarts.push(offset);
      lineNumbers.push(l.newLine);
      added.push(l.type === 'add');
      parts.push(l.content);
      offset += l.content.length + 1;
    }
    // Hunk separator so patterns do not run across unrelated code.
    lineStarts.push(offset);
    lineNumbers.push(-1);
    added.push(false);
    parts.push('');
    offset += 1;
  }

  return { text: parts.join('\n'), lineStarts, lineNumbers, added };
}

/** Index into the view's line arrays for a character offset. */
export function lineIndexAt(view: NewSideView, offset: number): number {
  let lo = 0;
  let hi = view.lineStarts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (view.lineStarts[mid] <= offset) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

export function addedLines(file: FileDiff): DiffLine[] {
  return file.hunks.flatMap((h) => h.lines.filter((l) => l.type === 'add'));
}
