/**
 * LaTeX `.aux` / `.bbl` fallback support.
 *
 * A compiled paper ships authoritative cross-reference data in `<main>.aux`:
 *   \newlabel{key}{{number}{page}{}{section.3}{}}
 *   \bibcite{key}{{number}{}{{}}{{}}}
 * When the parser cannot see a label (e.g. it lives in a construct we keep raw, or
 * the label numbering differs from the sequential model) the aux registry resolves
 * `\ref`/`\eqref`. When a citation key is absent from the project `.bib`, the aux
 * `\bibcite` number and/or the `.bbl` `\bibitem` text is used as a fallback so the
 * rendered reader shows "[n]" instead of "[??]".
 *
 * This module is pure (no fs): callers pass file contents in.
 */
import { readCommandName, readArg, readOptionalArg, readBalanced, splitOnCommand } from './util.js';
import { parseInline } from './inline.js';

/** Map a LaTeX anchor like `equation.1` / `figure.2` to a contract label kind. */
export function anchorKind(anchor) {
  const raw = String(anchor || '').trim();
  if (!raw) return 'ref';
  const head = raw.includes('.') ? raw.slice(0, raw.lastIndexOf('.')) : raw;
  switch (head) {
    case 'equation':
      return 'equation';
    case 'figure':
      return 'figure';
    case 'table':
      return 'table';
    case 'algorithm':
      return 'algorithm';
    case 'section':
    case 'subsection':
    case 'subsubsection':
    case 'paragraph':
    case 'subparagraph':
    case 'chapter':
    case 'part':
      return 'section';
    case 'theorem':
    case 'lemma':
    case 'corollary':
    case 'proposition':
    case 'definition':
    case 'remark':
    case 'example':
    case 'assumption':
    case 'claim':
    case 'conjecture':
    case 'observation':
    case 'property':
    case 'notation':
      return 'theorem';
    default:
      return 'ref';
  }
}

/** Split a value like `{1}{1}{}{equation.1}{}` into its braced groups. */
function innerGroups(value) {
  const groups = [];
  let i = 0;
  const text = String(value ?? '');
  while (i < text.length) {
    if (text[i] === '{') {
      const group = readBalanced(text, i);
      groups.push(group.value);
      i = group.end;
      continue;
    }
    i += 1;
  }
  return groups;
}

/**
 * Parse the `\newlabel` / `\bibcite` / `\@input` lines of one .aux file.
 * @param {string} text
 * @returns {{labels: Map<string,{number:string,page:string,kind:string}>,
 *            bibcites: Map<string,{number:string}>,
 *            inputs: string[]}}
 */
export function parseAux(text) {
  const source = String(text ?? '');
  const labels = new Map();
  const bibcites = new Map();
  const inputs = [];
  let i = 0;
  while (i < source.length) {
    const idx = source.indexOf('\\', i);
    if (idx < 0) break;
    const cmd = readCommandName(source, idx);
    let pos = cmd.end;
    let handled = false;
    if (cmd.name === 'newlabel') {
      const key = readArg(source, pos);
      if (key.found) {
        pos = key.end;
        const outer = readArg(source, pos);
        if (outer.found) {
          pos = outer.end;
          const groups = innerGroups(outer.value);
          const number = String(groups[0] ?? '').trim();
          const page = String(groups[1] ?? '').trim();
          const anchor = groups.length >= 4 ? String(groups[3] ?? '') : '';
          if (key.value.trim()) {
            labels.set(key.value.trim(), { number, page, kind: anchorKind(anchor) });
          }
          handled = true;
        }
      }
    } else if (cmd.name === 'bibcite') {
      const key = readArg(source, pos);
      if (key.found) {
        pos = key.end;
        const outer = readArg(source, pos);
        if (outer.found) {
          pos = outer.end;
          const groups = innerGroups(outer.value);
          const number = String(groups[0] ?? '').trim();
          if (key.value.trim()) bibcites.set(key.value.trim(), { number });
          handled = true;
        }
      }
    } else if (cmd.name === '@input' || cmd.name === 'input') {
      const arg = readArg(source, pos);
      if (arg.found) {
        const name = arg.value.trim();
        if (name) inputs.push(name);
        pos = arg.end;
        handled = true;
      }
    }
    i = handled ? Math.max(pos, idx + 1) : Math.max(cmd.end, idx + 1);
  }
  return { labels, bibcites, inputs };
}

/**
 * Parse a `.bbl` file into reference items usable as bibliography fallback.
 * @param {string} text
 * @param {object} inlineCtx parser inline context (warnings/footnotes/resolveImage)
 * @returns {{key:string, number:string|null, runs:object[]}[]}
 */
export function parseBblItems(text, inlineCtx) {
  const source = String(text ?? '');
  const beginToken = '\\begin{thebibliography}';
  const endToken = '\\end{thebibliography}';
  const begin = source.indexOf(beginToken);
  let content;
  if (begin >= 0) {
    const end = source.indexOf(endToken, begin + beginToken.length);
    content = source.slice(begin + beginToken.length, end < 0 ? source.length : end);
  } else {
    content = source;
  }
  const widest = readArg(content, 0);
  if (widest.found) content = content.slice(widest.end);
  const pieces = splitOnCommand(content, 'bibitem');
  const items = [];
  for (let index = 1; index < pieces.length; index += 1) {
    let piece = pieces[index].text;
    const opt = readOptionalArg(piece);
    let label = null;
    if (opt.found) {
      label = opt.value.trim();
      piece = piece.slice(opt.end);
    }
    const keyArg = readArg(piece, 0);
    if (!keyArg.found) continue;
    const key = keyArg.value.trim();
    const rest = piece.slice(keyArg.end).replace(/\\newblock\b/g, ' ');
    let runs = [];
    try {
      runs = parseInline(rest, inlineCtx);
    } catch {
      runs = [{ k: 'raw', v: rest.slice(0, 2000) }];
    }
    items.push({ key, number: label, runs });
  }
  return items;
}
