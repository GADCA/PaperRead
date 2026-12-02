/**
 * LaTeX counter model used by the PaperRead parser.
 *
 * Article-like classes map \section -> level 1 ... \subparagraph -> level 5.
 * Chapter-like classes (report/book/memoir/ctexbook, or a document that uses
 * \chapter) map \chapter -> level 1, \section -> level 2, ...
 * `\appendix` turns the top-level counter into letters (A, B, ...) and resets it.
 */
import { toLetters } from './util.js';

const CHAPTER_CLASSES = /^(report|book|memoir|scrreprt|scrbook|ctexrep|ctexbook|extreport|extbook|tufte-book)$/i;

export function classUsesChapter(className) {
  return CHAPTER_CLASSES.test(String(className || '').trim());
}

export function headingLevels(usesChapter) {
  if (usesChapter) {
    return { chapter: 1, section: 2, subsection: 3, subsubsection: 4, paragraph: 5, subparagraph: 5 };
  }
  return { section: 1, subsection: 2, subsubsection: 3, paragraph: 4, subparagraph: 5 };
}

export function createNumbering({ usesChapter }) {
  const levels = headingLevels(usesChapter);
  const sections = [0, 0, 0, 0, 0, 0]; // index 0 unused
  let appendix = false;
  let equation = 0;
  let figure = 0;
  let table = 0;
  let algorithm = 0;
  let idSeq = 0;
  // Theorem counters are keyed by "effective counter name". A shared counter
  // (`\newtheorem{lem}[thm]{Lemma}`) stores its value under the shared name so
  // lemma/theorem share one sequence, exactly like LaTeX.
  const theoremCounters = new Map();

  function nextId(prefix) {
    idSeq += 1;
    return `${prefix}${idSeq}`;
  }

  function resetDeeper(level) {
    for (let i = level + 1; i <= 5; i += 1) sections[i] = 0;
  }

  /**
   * Compute the number for a new heading.
   * @returns {{number:string|null, level:number}}
   */
  function newSection(level, starred) {
    const lvl = Math.max(1, Math.min(5, level));
    let number = null;
    if (!starred) {
      sections[lvl] += 1;
      resetDeeper(lvl);
      const parts = [];
      for (let i = 1; i <= lvl; i += 1) {
        const value = sections[i];
        if (i === 1 && appendix) parts.push(toLetters(value));
        else parts.push(String(value));
      }
      number = parts.join('.');
    }
    return { number, level: lvl };
  }

  function startAppendix() {
    appendix = true;
    sections[1] = 0;
    resetDeeper(1);
  }

  function isAppendix() {
    return appendix;
  }

  function nextEquation() {
    equation += 1;
    return equation;
  }

  function nextFigure() {
    figure += 1;
    return figure;
  }

  function nextTable() {
    table += 1;
    return table;
  }

  function nextAlgorithm() {
    algorithm += 1;
    return algorithm;
  }

  /** Reset per-section theorem counters (called on every level-1 heading). */
  function resetTheorems() {
    theoremCounters.clear();
  }

  /**
   * Number a theorem-like environment. Numbers are keyed by the current top-level
   * section when available ("1.1", "2.3", ...), otherwise plain "1", "2", ...
   * `shared` implements `\newtheorem{lem}[thm]{Lemma}`.
   */
  function nextTheorem(envName, shared, topSectionNumber) {
    const key = shared || envName;
    const count = (theoremCounters.get(key) || 0) + 1;
    theoremCounters.set(key, count);
    if (topSectionNumber) return `${topSectionNumber}.${count}`;
    return String(count);
  }

  return {
    levels,
    nextId,
    newSection,
    startAppendix,
    isAppendix,
    nextEquation,
    nextFigure,
    nextTable,
    nextAlgorithm,
    nextTheorem,
    resetTheorems,
  };
}
